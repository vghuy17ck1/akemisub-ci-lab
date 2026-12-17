// SRT and WebVTT captions as DOM over the displayed video rect. Cues are laid out by the WebVTT
// rendering rules when the set of active cues or the size changes, and not on every frame.
import { AkemiSubError } from '../../errors/akemisub-error.js';
import { TimeIndex } from '../../timing/time-index.js';
import { BASE_CSS, ShadowStyles } from './caption-styles.js';
import { buildCueDom } from './cue-dom.js';
import { computeCueSize, computeRegionCueOffset, cueUsesRegion, placeCue, placeRegion, } from './cue-layout.js';
import { buildCueCss } from './style-scope.js';
import { checkUserStyle, USER_STYLE_PROPERTIES, userStyleValues } from './user-style.js';
export class CaptionRenderer {
    // Cue elements are kept while a cue is active, and for a few others to show again after a seek
    static MAX_BUILT = 256;
    static FONT_HEIGHT_SHARE = 0.05;
    // the height of a region line is 6% of the video height
    static REGION_LINE_SHARE = 0.06;
    static SCROLL_MS = 433;
    static invalid(message) {
        return new AkemiSubError('invalid-argument', message, { details: {} });
    }
    /** The element in the page that holds the captions. */
    element;
    host;
    dir;
    root;
    probe;
    styles;
    stops = [];
    captions;
    index;
    rank;
    active = new Int32Array(0);
    shown = new Int32Array(0);
    shownCount = 0;
    records = new Map();
    regions = new Map();
    current = [];
    layouts = 0;
    frames = 0;
    timeOffset = 0; // ms added to the media time
    useBlackBars = false;
    bottomInset = 0;
    destroyed = false;
    constructor(options) {
        this.host = options.host;
        this.dir = options.dir ?? 'ltr';
        this.timeOffset = options.timeOffset ?? 0;
        this.useBlackBars = options.useBlackBars === true;
        this.bottomInset = options.bottomInset ?? 0;
        const doc = options.host.container.ownerDocument;
        this.element = doc.createElement('div');
        this.element.setAttribute('data-akemisub-captions', '');
        this.element.setAttribute('aria-live', 'off');
        this.element.setAttribute('translate', 'yes');
        this.element.dir = this.dir;
        const shadow = this.element.attachShadow({ mode: 'open' });
        this.styles = new ShadowStyles(shadow, 2);
        this.styles.set(0, BASE_CSS);
        this.root = doc.createElement('div');
        this.root.setAttribute('data-part', 'root');
        this.probe = doc.createElement('div');
        this.probe.setAttribute('data-part', 'probe');
        this.probe.setAttribute('aria-hidden', 'true');
        this.probe.textContent = 'Xg';
        this.root.append(this.probe);
        shadow.append(this.root);
    }
    /** Throws `invalid-argument` for a missing host or captions. Needs a browser. */
    static create(options) {
        if (!options.host)
            throw CaptionRenderer.invalid('a host is required');
        if (!options.captions)
            throw CaptionRenderer.invalid('captions are required');
        if (options.userStyle)
            checkUserStyle(options.userStyle);
        const renderer = new CaptionRenderer(options);
        if (options.userStyle)
            renderer.applyUserStyle(options.userStyle);
        renderer.setCaptions(options.captions);
        renderer.host.container.append(renderer.element);
        renderer.setLanguage(options.language ?? renderer.host.state.languageTag);
        if (options.language === undefined) {
            renderer.stops.push(renderer.host.on('language', (state) => renderer.setLanguage(state.languageTag)));
        }
        renderer.placeElement();
        renderer.stops.push(renderer.host.on('rect', () => renderer.resized()), renderer.host.onFrame((ms) => renderer.onTime(ms)));
        renderer.host.requestFrame();
        return renderer;
    }
    /** Replaces the cues. */
    setCaptions(captions) {
        if (this.destroyed)
            return;
        for (const rec of this.current)
            rec.display.remove();
        for (const rec of this.regions.values())
            rec.element.remove();
        this.current = [];
        this.records.clear();
        this.regions.clear();
        this.captions = captions;
        this.styles.set(1, buildCueCss(captions.styles));
        const count = captions.cues.length;
        const starts = new Float64Array(count);
        const ends = new Float64Array(count);
        const startKey = new Int32Array(count);
        const endKey = new Int32Array(count);
        for (let i = 0; i < count; i++) {
            const cue = captions.cues[i];
            // whole ms, like the frame times
            starts[i] = Math.round(cue.start * 1000);
            ends[i] = Math.round(cue.end * 1000);
            startKey[i] = starts[i];
            // the later end ranks first, then the file order
            endKey[i] = -ends[i];
        }
        this.index = new TimeIndex(starts, ends);
        this.rank = TimeIndex.rankBy(startKey, endKey);
        this.active = new Int32Array(this.index.maxActive);
        this.shown = new Int32Array(this.index.maxActive);
        this.shownCount = 0;
        const doc = this.host.container.ownerDocument;
        for (const region of captions.regions) {
            const element = doc.createElement('div');
            element.setAttribute('data-part', 'region');
            element.setAttribute('data-id', region.id);
            element.setAttribute('data-scroll', region.scroll);
            this.regions.set(region.id, { region, element });
        }
        if (!this.destroyed)
            this.host.requestFrame();
    }
    /**
     * Sets the viewer's caption settings, replacing the earlier ones. Bad values throw
     * `invalid-argument` and change nothing. They are set as `--akemisub-caption-*` custom
     * properties on `element`.
     */
    setUserStyle(style) {
        if (this.destroyed)
            return;
        checkUserStyle(style);
        this.applyUserStyle(style);
        if (this.current.length > 0)
            this.layout();
    }
    /** Moves the cues like the engine's `timeOffset`, in ms. Positive shows them earlier. */
    setTimeOffset(ms) {
        if (this.destroyed || ms === this.timeOffset)
            return;
        this.timeOffset = ms;
        this.evaluate(Math.round(this.host.video.currentTime * 1000) + ms);
    }
    /** Moves cues with `line: auto` up by this many CSS pixels. Positioned cues stay. */
    setBottomInset(pixels) {
        if (this.destroyed || pixels === this.bottomInset)
            return;
        this.bottomInset = pixels;
        if (this.current.length > 0)
            this.layout();
    }
    /** Lays the cues out over the whole box (true) or the picture (false). */
    setUseBlackBars(on) {
        if (this.destroyed || on === this.useBlackBars)
            return;
        this.useBlackBars = on;
        this.resized();
    }
    applyUserStyle(style) {
        const values = userStyleValues(style);
        for (let i = 0; i < USER_STYLE_PROPERTIES.length; i++) {
            const name = USER_STYLE_PROPERTIES[i];
            const value = values[i];
            if (value === null || value === undefined)
                this.element.style.removeProperty(name);
            else
                this.element.style.setProperty(name, value);
        }
    }
    setLanguage(tag) {
        if (tag === undefined)
            this.element.removeAttribute('lang');
        else
            this.element.lang = tag;
    }
    stats() {
        return { activeCues: this.shownCount, layouts: this.layouts, frames: this.frames };
    }
    destroy() {
        if (this.destroyed)
            return;
        this.destroyed = true;
        for (const stop of this.stops.splice(0))
            stop();
        this.element.remove();
        this.records.clear();
        this.regions.clear();
        this.current = [];
    }
    /** @frameLoop */
    onTime = (mediaMs) => {
        if (this.destroyed)
            return;
        this.frames++;
        this.evaluate(mediaMs + this.timeOffset);
    };
    /** @frameLoop */
    evaluate(ms) {
        const n = this.index.queryRanked(ms, this.rank, this.active);
        let same = n === this.shownCount;
        for (let i = 0; same && i < n; i++) {
            if (this.active[i] !== this.shown[i])
                same = false;
        }
        if (same) {
            this.markTimestamps(ms);
            return;
        }
        for (let i = 0; i < n; i++)
            this.shown[i] = this.active[i];
        this.shownCount = n;
        // frame-loop-ignore: the active cues changed, so the DOM is rebuilt here and not on other frames
        this.showActive(ms);
    }
    /** @frameLoop */
    markTimestamps(ms) {
        const seconds = ms / 1000;
        for (let i = 0; i < this.current.length; i++) {
            const timeline = this.current[i].dom.timeline;
            if (timeline !== null)
                timeline.update(seconds);
        }
    }
    resized() {
        if (this.destroyed)
            return;
        this.placeElement();
        if (this.current.length > 0)
            this.layout();
    }
    // The cues are laid out over this. The text size follows the picture in both cases.
    area() {
        const { box, rect } = this.host.state;
        return this.useBlackBars ? box : rect;
    }
    placeElement() {
        const { rect } = this.host.state;
        const area = this.area();
        const style = this.element.style;
        style.left = `${area.x}px`;
        style.top = `${area.y}px`;
        style.width = `${area.width}px`;
        style.height = `${area.height}px`;
        this.root.style.setProperty('--akemisub-size', `${Math.max(1, rect.height * CaptionRenderer.FONT_HEIGHT_SHARE)}px`);
    }
    record(id) {
        let rec = this.records.get(id);
        if (rec)
            return rec;
        const cue = this.captions.cues[id];
        const doc = this.host.container.ownerDocument;
        const display = doc.createElement('div');
        display.setAttribute('data-part', 'cue-display');
        display.style.textAlign = cue.align;
        if (cue.vertical !== '')
            display.setAttribute('data-vertical', cue.vertical);
        const region = cueUsesRegion(cue)
            ? (this.regions.get(cue.region.id) ?? null)
            : null;
        if (region) {
            display.style.left = `${computeRegionCueOffset(cue, this.dir)}%`;
        }
        const dom = buildCueDom(doc, cue);
        display.append(dom.element);
        rec = { cue, display, dom, region };
        this.records.set(id, rec);
        return rec;
    }
    // Keeps the cues of the moment and drops the rest once there are too many
    trim() {
        if (this.records.size < CaptionRenderer.MAX_BUILT)
            return;
        const keep = new Set();
        for (let i = 0; i < this.shownCount; i++)
            keep.add(this.shown[i]);
        for (const id of this.records.keys())
            if (!keep.has(id))
                this.records.delete(id);
    }
    // The set of active cues changed: swap the elements, then lay out
    showActive(ms) {
        this.trim();
        const next = [];
        for (let i = 0; i < this.shownCount; i++)
            next.push(this.record(this.shown[i]));
        const keep = new Set(next);
        for (const rec of this.current)
            if (!keep.has(rec))
                rec.display.remove();
        const entering = [];
        for (const rec of next) {
            if (rec.display.isConnected)
                continue;
            entering.push(rec);
            if (rec.region) {
                if (!rec.region.element.isConnected)
                    this.root.append(rec.region.element);
                rec.region.element.append(rec.display);
            }
            else {
                this.root.append(rec.display);
            }
        }
        for (const region of this.regions.values()) {
            if (region.element.isConnected && region.element.children.length === 0)
                region.element.remove();
        }
        this.current = next;
        this.layout();
        for (const rec of entering)
            this.scrollUp(rec);
        this.markTimestamps(ms);
    }
    lineHeight() {
        const height = this.probe.offsetHeight;
        return height > 0 ? height : 1;
    }
    layout() {
        this.layouts++;
        const container = this.area();
        const lineHeight = this.lineHeight();
        const regionLine = container.height * CaptionRenderer.REGION_LINE_SHARE;
        // write the sizes, then read the other dimension of every cue, then write the positions
        for (const rec of this.current) {
            if (rec.region) {
                const style = rec.region.element.style;
                style.width = `${(rec.region.region.width / 100) * container.width}px`;
                style.height = `${rec.region.region.lines * regionLine}px`;
                continue;
            }
            const percent = computeCueSize(rec.cue, this.dir) / 100;
            const style = rec.display.style;
            if (rec.cue.vertical === '') {
                style.width = `${percent * container.width}px`;
                style.height = '';
            }
            else {
                style.height = `${percent * container.height}px`;
                style.width = '';
            }
        }
        const measured = [];
        for (const rec of this.current) {
            measured.push(rec.region
                ? 0
                : rec.cue.vertical === ''
                    ? rec.display.offsetHeight
                    : rec.display.offsetWidth);
        }
        const boxes = [];
        const placed = new Set();
        for (let i = 0; i < this.current.length; i++) {
            const rec = this.current[i];
            if (rec.region) {
                if (placed.has(rec.region))
                    continue;
                placed.add(rec.region);
                const box = placeRegion(container, rec.region.region, rec.region.region.lines * regionLine, boxes);
                boxes.push(box);
                rec.region.element.style.left = `${box.left}px`;
                rec.region.element.style.top = `${box.top}px`;
                continue;
            }
            // the cues that follow the bottom of the picture keep clear of the inset
            const area = rec.cue.line === 'auto' && this.bottomInset > 0
                ? { ...container, height: Math.max(1, container.height - this.bottomInset) }
                : container;
            const box = placeCue(area, rec.cue, this.dir, measured[i], lineHeight, boxes);
            boxes.push(box);
            rec.display.style.left = `${box.left}px`;
            rec.display.style.top = `${box.top}px`;
        }
    }
    // Roll-up: the lines of the region move up by the height of the cue that came in
    scrollUp(rec) {
        const region = rec.region;
        if (!region || region.region.scroll !== 'up')
            return;
        const view = this.element.ownerDocument.defaultView;
        if (!view || view.matchMedia('(prefers-reduced-motion: reduce)').matches)
            return;
        if (region.element.children.length < 2)
            return;
        const shift = rec.display.offsetHeight;
        for (const child of region.element.children) {
            if (typeof child.animate !== 'function')
                return;
            child.animate([{ transform: `translateY(${shift}px)` }, { transform: 'translateY(0)' }], {
                duration: CaptionRenderer.SCROLL_MS,
                easing: 'linear',
            });
        }
    }
}
