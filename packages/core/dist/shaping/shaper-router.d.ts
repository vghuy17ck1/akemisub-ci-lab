import { type ShapeRun, type Shaper } from '@akemisub/text';
import type { ShapingUnverifiedEvent } from '../errors/events.js';
export declare class ShaperRouter {
    readonly own: Shaper;
    /** Changes when the shaper for some scripts changes, which makes kept shaping results stale. */
    version: number;
    private extra;
    private readonly ownScripts;
    private extraScripts;
    private readonly warned;
    private readonly emit;
    constructor(emit: (event: ShapingUnverifiedEvent) => void, own?: Shaper);
    /** Registers the shaper for scripts the own shaper is not verified for; null removes it. */
    setShaper(shaper: Shaper | null): void;
    /** Starts a new track, so each unverified script is reported again. */
    reset(): void;
    /** Shaper for a run in `script`, an ISO 15924 tag as uint32. */
    shaperFor(script: number): Shaper;
    /** Loads what the shaper for this run needs; await it before the shaper's shape(). */
    prepare(run: ShapeRun): Promise<void>;
    private static scriptTags;
}
