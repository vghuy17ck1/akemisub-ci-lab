// The work of a helper that draws events, apart from the worker globals so Node can run it.
import { slotTrack } from '../ass/slot-track.js';
import { AkemiSubError } from '../errors/akemisub-error.js';
import { FontMirror } from '../fonts/font-mirror.js';
import { CpuRenderer, } from '../render/cpu-renderer.js';
import { EventSender } from '../render/event-batch.js';
import { ShaperRouter } from '../shaping/index.js';
import { ClaimBlock, Claimer } from './claim-block.js';
import { loadAppShaper } from './load-shaper.js';
import { SharedEventReader } from './shared-events.js';
import { warmUpScript } from './warm-up-script.js';
// every event of the sample is on screen then
const WARM_SAMPLE_MS = 1200;
export class EventHelper {
    kernels;
    // the layout worker reports what its own router would, so this one is silent
    shapers = new ShaperRouter(() => { });
    renderer = null;
    fonts = new FontMirror();
    sender = new EventSender();
    reader = null;
    // the generation of the arena whose events the renderer holds
    generation = 0;
    claimer = null;
    claimBlock = null;
    unitSlots = new Int32Array(64);
    unitLanguages = new Uint8Array(64);
    positions = new Int32Array(64);
    constructor(kernels) {
        this.kernels = kernels;
    }
    /** The reply and what it can transfer. Call for one message at a time. */
    async handle(message) {
        switch (message.type) {
            case 'track':
                return [
                    { type: 'done', id: message.id, ...(!(await this.load(message)) && { fontsLost: true }) },
                    [],
                ];
            case 'shaper':
                this.shapers.setShaper(message.module === null ? null : await loadAppShaper(message.module, message.options));
                this.renderer?.fontsChanged();
                break;
            case 'draw':
            case 'draw-shared':
                return this.draw(message);
            case 'unload':
                this.renderer?.dispose();
                this.renderer = null;
                this.fonts = new FontMirror();
                this.sender = new EventSender();
                this.reader = null;
                this.claimer = null;
                this.claimBlock = null;
                break;
        }
        return [{ type: 'done', id: message.id }, []];
    }
    /** False when the warm-up fonts did not apply. */
    async load({ header, tileOrder, config, arena, warmUp }) {
        this.renderer?.dispose();
        this.reader = arena ? new SharedEventReader(arena, header.slots) : null;
        this.generation = 0;
        this.claimer = null;
        this.claimBlock = null;
        this.fonts = new FontMirror();
        this.sender = new EventSender();
        const k = this.kernels();
        const options = {
            width: config.width,
            height: config.height,
            tileOrder,
            shapers: this.shapers,
            lean: true,
            ...(k?.blurKernel && { blurKernel: k.blurKernel() }),
            ...(k?.maskKernel && { maskKernel: k.maskKernel() }),
            ...(k?.drawingKernel && { drawingKernel: k.drawingKernel() }),
            ...(k?.strokeKernel && { strokeKernel: k.strokeKernel() }),
            ...(k?.fillKernel && { fillKernel: k.fillKernel(tileOrder) }),
        };
        const renderer = new CpuRenderer({
            ...options,
            fonts: this.fonts,
            script: '',
            track: slotTrack(header),
        });
        renderer.applyConfig(config);
        this.renderer = renderer;
        if (!warmUp)
            return true;
        try {
            await this.fonts.apply(warmUp);
        }
        catch {
            return false;
        }
        try {
            await this.drawSample(options, config);
        }
        catch {
            // the sample only warms the code up
        }
        return true;
    }
    // Runs the draw code once so the first real frame does not pay for it; nothing is sent.
    async drawSample(options, config) {
        const set = this.fonts.anySet();
        const sample = new CpuRenderer({
            ...options,
            fonts: { fontSet: () => set },
            script: warmUpScript(set !== undefined),
        });
        sample.applyConfig(config);
        try {
            const events = Int32Array.from({ length: sample.track.events.count }, (_, i) => i);
            const drawn = await sample.renderEvents(WARM_SAMPLE_MS, events);
            new EventSender().pack(drawn, events.length);
        }
        finally {
            sample.dispose();
        }
    }
    async draw(message) {
        const { renderer, sender } = this;
        if (!renderer)
            throw new AkemiSubError('invalid-state', 'the helper has no track');
        if (message.config)
            renderer.applyConfig(message.config);
        if (await this.fonts.apply(message.fonts))
            renderer.fontsChanged();
        sender.forget(message.dropped);
        if (message.type === 'draw-shared')
            return this.drawClaimed(message);
        const { slots, languages } = message;
        renderer.loadSlots(slots, languages, message.added, message.reset);
        const drawn = await renderer.renderEvents(message.timeMs, slots);
        const batch = sender.pack(drawn, slots.length);
        const { events, images, ids, masks, bytes } = batch;
        const transfer = [events, images, ids, bytes, ...masks].map((a) => a.buffer);
        return [{ type: 'drawn', id: message.id, batch }, transfer];
    }
    // Draws the units this helper claims from the frame's block, and answers with all of them.
    async drawClaimed(message) {
        const { renderer, sender, reader } = this;
        const { claims } = message;
        if (!renderer || !reader)
            throw new AkemiSubError('invalid-state', 'the helper has no track');
        if (message.arena)
            reader.attach(message.arena);
        if (message.generation !== this.generation) {
            renderer.dropSlots();
            this.generation = message.generation;
        }
        if (claims.block) {
            this.claimBlock = new ClaimBlock(claims.block);
            this.claimer = new Claimer(this.claimBlock);
        }
        const block = this.claimBlock;
        const claimer = this.claimer;
        if (!block || !claimer)
            throw new AkemiSubError('invalid-state', 'the helper has no claim block');
        let drawn = 0;
        let count = 0;
        let list = [];
        if (claimer.begin(claims.party, claims.frame)) {
            for (let u = claimer.next(); u >= 0; u = claimer.next()) {
                const n = block.eventsOf(u);
                if (this.unitSlots.length < n) {
                    this.unitSlots = new Int32Array(2 * n);
                    this.unitLanguages = new Uint8Array(2 * n);
                }
                if (this.positions.length < count + n) {
                    const grown = new Int32Array(2 * (count + n));
                    grown.set(this.positions.subarray(0, count));
                    this.positions = grown;
                }
                const slots = this.unitSlots.subarray(0, n);
                const languages = this.unitLanguages.subarray(0, n);
                for (let k = 0; k < n; k++) {
                    const position = block.positionOf(u, k);
                    slots[k] = block.slotOf(position);
                    languages[k] = block.languageOf(position);
                    this.positions[count + k] = position;
                }
                const filled = reader.read(renderer.track, slots, message.generation);
                renderer.readSlots(reader.filled, filled);
                renderer.setLanguages(slots, languages);
                if (drawn === 0)
                    renderer.beginEvents();
                list = await renderer.renderEvents(message.timeMs, slots, true);
                drawn += n;
                count += n;
            }
        }
        if (drawn > 0)
            renderer.endEvents();
        const batch = sender.pack(list, drawn);
        const { events, images, ids, masks, bytes } = batch;
        const transfer = [events, images, ids, bytes, ...masks].map((a) => a.buffer);
        const positions = this.positions.slice(0, count);
        transfer.push(positions.buffer);
        return [{ type: 'drawn', id: message.id, batch, positions }, transfer];
    }
}
