/**
 * Value for `glyph` in an AAT lookup table at `offset` (formats 0, 2, 4, 6, 8, 10), or -1.
 * `valueSize` is 2 or 4 bytes for formats 0 to 6; `end` bounds format 0.
 */
export declare function aatLookup(view: DataView, offset: number, end: number, glyph: number, valueSize?: number): number;
/** A morx chain: flags, feature entries and the absolute offset of its first subtable. */
export interface MorxChain {
    readonly offset: number;
    readonly defaultFlags: number;
    readonly length: number;
    readonly featureCount: number;
    readonly subtableCount: number;
    /** Absolute offset of the feature entries (type, setting, enableFlags, disableFlags). */
    readonly features: number;
    readonly firstSubtable: number;
}
export interface MorxSubtable {
    readonly offset: number;
    readonly length: number;
    readonly coverage: number;
    /** coverage & 0xff: 0 rearrangement, 1 contextual, 2 ligature, 4 noncontextual, 5 insertion. */
    readonly type: number;
    readonly subFeatureFlags: number;
    /** Absolute offset of the subtable body after its 12-byte header. */
    readonly body: number;
}
export declare function readMorxChains(view: DataView, offset: number, length: number): MorxChain[];
/** Chains of the legacy mort table: 16-bit feature and subtable counts, 8-byte subtable headers. */
export declare function readMortChains(view: DataView, offset: number, length: number): MorxChain[];
export declare function readMorxSubtables(view: DataView, chain: MorxChain): MorxSubtable[];
export interface KerxSubtable {
    readonly offset: number;
    readonly length: number;
    readonly coverage: number;
    /** coverage & 0xff: formats 0, 1, 2, 4 and 6. */
    readonly format: number;
    readonly tupleCount: number;
    /** Absolute offset of the subtable body after its 12-byte header. */
    readonly body: number;
}
export declare function readKerxSubtables(view: DataView, offset: number, length: number): KerxSubtable[];
export interface AatFeature {
    readonly type: number;
    readonly flags: number;
    readonly nameIndex: number;
    /** Absolute offsets of the (setting, nameIndex) pairs. */
    readonly settings: number;
    readonly settingCount: number;
}
export declare function readFeat(view: DataView, offset: number, length: number): AatFeature[];
/** trak data for one direction: tracks and sizes, values per (track, size). */
export interface TrackData {
    /** Absolute offset of the trak table; per-size values are offsets from it. */
    readonly base: number;
    readonly trackCount: number;
    readonly sizeCount: number;
    /** Absolute offset of the Fixed size array. */
    readonly sizes: number;
    /** Absolute offset of the track entries (track Fixed, nameIndex, Offset16 to values). */
    readonly tracks: number;
}
export interface Trak {
    readonly horizontal: TrackData | undefined;
    readonly vertical: TrackData | undefined;
}
export declare function readTrak(view: DataView, offset: number, length: number): Trak;
