// Picks the shaper for each script run (spec 03): the own shaper when it is verified for the
// script, else the registered shaper when it is, else the own shaper with a warning event.
import { TextShaper, tag, tagName } from '@akemisub/text';
export class ShaperRouter {
    own;
    /** Changes when the shaper for some scripts changes, which makes kept shaping results stale. */
    version = 0;
    extra = null;
    ownScripts;
    extraScripts = new Set();
    warned = new Set();
    emit;
    constructor(emit, own = new TextShaper()) {
        this.emit = emit;
        this.own = own;
        this.ownScripts = ShaperRouter.scriptTags(own);
        // Runs made only of Common or Inherited characters need no script-specific shaping.
        this.ownScripts.add(tag('Zyyy'));
        this.ownScripts.add(tag('Zinh'));
        this.ownScripts.add(tag('Zzzz'));
    }
    /** Registers the shaper for scripts the own shaper is not verified for; null removes it. */
    setShaper(shaper) {
        this.extra = shaper;
        this.version++;
        this.extraScripts = shaper ? ShaperRouter.scriptTags(shaper) : new Set();
    }
    /** Starts a new track, so each unverified script is reported again. */
    reset() {
        this.warned.clear();
    }
    /** Shaper for a run in `script`, an ISO 15924 tag as uint32. */
    shaperFor(script) {
        if (this.ownScripts.has(script))
            return this.own;
        if (this.extra && this.extraScripts.has(script))
            return this.extra;
        if (!this.warned.has(script)) {
            this.warned.add(script);
            this.emit({ type: 'shaping-unverified', script: tagName(script), shaper: this.own.id });
        }
        return this.own;
    }
    /** Loads what the shaper for this run needs; await it before the shaper's shape(). */
    async prepare(run) {
        await this.shaperFor(run.script).prepare?.(run);
    }
    static scriptTags(shaper) {
        const out = new Set();
        for (const s of shaper.verifiedScripts)
            out.add(tag(s));
        return out;
    }
}
