export interface SubtitleLimits {
    readonly maxSubtitleBytes?: number | undefined;
    readonly maxEvents?: number | undefined;
}
/** Counts the `Dialogue:` lines of an ASS source without parsing it. */
export declare function countDialogueLines(data: string | Uint8Array): number;
/** Throws `too-large` when the source is over a limit. */
export declare function checkSubtitleSize(data: string | Uint8Array, limits: SubtitleLimits): void;
/** Throws `too-large` when a parsed track has more events than allowed. */
export declare function checkEventCount(events: number, limits: SubtitleLimits): void;
