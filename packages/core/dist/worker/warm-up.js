// A short built-in script that the worker draws on a throwaway renderer while it is idle after
// start, so the code the first track needs has run once before it arrives. Nothing it makes
// reaches the page: it has its own fonts, shaper and caches, and posts no events.
import { FontManager } from '../fonts/index.js';
import { CpuRenderer } from '../render/cpu-renderer.js';
import { ShaperRouter } from '../shaping/index.js';
import { WARM_UP_HEIGHT, WARM_UP_STEP_MS, WARM_UP_WIDTH, warmUpScript } from './warm-up-script.js';
const FRAME_COUNT = 40;
// a slice ends after the frame that passes this, so a message waits for one frame at most
const SLICE_MS = 3;
export class WarmUp {
    /** Frames drawn so far. */
    frames = 0;
    /** Whether the sample has text events, which need a font. */
    withText;
    renderer;
    constructor(fonts, withText, options) {
        this.withText = withText;
        this.renderer = new CpuRenderer({
            ...options,
            fonts,
            script: warmUpScript(withText),
            width: WARM_UP_WIDTH,
            height: WARM_UP_HEIGHT,
            shapers: new ShaperRouter(() => { }),
        });
    }
    /** `source` lends a loaded face, so text events can be drawn. Without one, only drawings are. */
    static async create(source, options) {
        const fonts = await FontManager.create();
        return new WarmUp(fonts, fonts.borrowDefaultFont(source), options);
    }
    get done() {
        return this.frames >= FRAME_COUNT;
    }
    /** Draws frames for about SLICE_MS, at least one. */
    async slice() {
        const start = performance.now();
        do {
            // `render` also loads the shaper code a script needs
            await this.renderer.render(this.frames * WARM_UP_STEP_MS);
            this.frames++;
        } while (!this.done && performance.now() - start < SLICE_MS);
    }
    dispose() {
        this.renderer.dispose();
    }
}
