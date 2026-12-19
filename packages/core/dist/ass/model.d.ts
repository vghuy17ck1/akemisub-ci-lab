import type { ParseWarningCode } from '../errors/events.js';
import { TimeIndex } from '../timing/time-index.js';
import type { AssEmbeddedFont } from './uuencode.js';
export declare const ASS_TRACK_TYPE_UNKNOWN = 0;
export declare const ASS_TRACK_TYPE_ASS = 1;
export declare const ASS_TRACK_TYPE_SSA = 2;
export type AssTrackType = typeof ASS_TRACK_TYPE_UNKNOWN | typeof ASS_TRACK_TYPE_ASS | typeof ASS_TRACK_TYPE_SSA;
export declare const YCBCR_DEFAULT = 0;
export declare const YCBCR_UNKNOWN = 1;
export declare const YCBCR_NONE = 2;
export declare const YCBCR_BT601_TV = 3;
export declare const YCBCR_BT601_PC = 4;
export declare const YCBCR_BT709_TV = 5;
export declare const YCBCR_BT709_PC = 6;
export declare const YCBCR_SMPTE240M_TV = 7;
export declare const YCBCR_SMPTE240M_PC = 8;
export declare const YCBCR_FCC_TV = 9;
export declare const YCBCR_FCC_PC = 10;
export type AssYCbCrMatrix = typeof YCBCR_DEFAULT | typeof YCBCR_UNKNOWN | typeof YCBCR_NONE | typeof YCBCR_BT601_TV | typeof YCBCR_BT601_PC | typeof YCBCR_BT709_TV | typeof YCBCR_BT709_PC | typeof YCBCR_SMPTE240M_TV | typeof YCBCR_SMPTE240M_PC | typeof YCBCR_FCC_TV | typeof YCBCR_FCC_PC;
export declare const SINFO_LANGUAGE: number;
export declare const SINFO_PLAYRESX: number;
export declare const SINFO_PLAYRESY: number;
export declare const SINFO_TIMER: number;
export declare const SINFO_WRAPSTYLE: number;
export declare const SINFO_SCALEDBORDER: number;
export declare const SINFO_COLOURMATRIX: number;
export declare const SINFO_KERNING: number;
export declare const SINFO_SCRIPTTYPE: number;
export declare const SINFO_LAYOUTRESX: number;
export declare const SINFO_LAYOUTRESY: number;
export declare const GENBY_FFMPEG: number;
export declare const VALIGN_SUB = 0;
export declare const VALIGN_CENTER = 8;
export declare const VALIGN_TOP = 4;
export declare const HALIGN_LEFT = 1;
export declare const HALIGN_CENTER = 2;
export declare const HALIGN_RIGHT = 3;
export declare const ASS_JUSTIFY_AUTO = 0;
export declare const ASS_JUSTIFY_LEFT = 1;
export declare const ASS_JUSTIFY_CENTER = 2;
export declare const ASS_JUSTIFY_RIGHT = 3;
export interface AssStyleRecord {
    readonly Name: string;
    readonly FontName: string;
    readonly FontSize: number;
    readonly PrimaryColour: number;
    readonly SecondaryColour: number;
    readonly OutlineColour: number;
    readonly BackColour: number;
    readonly Bold: number;
    readonly Italic: number;
    readonly Underline: number;
    readonly StrikeOut: number;
    readonly ScaleX: number;
    readonly ScaleY: number;
    readonly Spacing: number;
    readonly Angle: number;
    readonly BorderStyle: number;
    readonly Outline: number;
    readonly Shadow: number;
    readonly Alignment: number;
    readonly MarginL: number;
    readonly MarginR: number;
    readonly MarginV: number;
    readonly Encoding: number;
    readonly treat_fontname_as_pattern: number;
    readonly Blur: number;
    readonly Justify: number;
}
export interface AssEventRecord {
    readonly Start: number;
    readonly Duration: number;
    readonly ReadOrder: number;
    readonly Layer: number;
    readonly Style: number;
    readonly Name: string;
    readonly MarginL: number;
    readonly MarginR: number;
    readonly MarginV: number;
    readonly Effect: string;
    readonly Text: string;
}
export interface AssScriptInfo {
    readonly trackType: AssTrackType;
    readonly playResX: number;
    readonly playResY: number;
    readonly resolvedPlayResX: number;
    readonly resolvedPlayResY: number;
    readonly layoutResX: number;
    readonly layoutResY: number;
    readonly timer: number;
    readonly wrapStyle: number;
    readonly scaledBorderAndShadow: number;
    readonly kerning: number;
    readonly language: string | undefined;
    readonly ycbcrMatrix: AssYCbCrMatrix;
    readonly headerFlags: number;
}
export declare const MAX_INTERNED_LENGTH = 16383;
export declare class AssStringTable {
    private readonly strings;
    private readonly indexByString;
    static ownCopy(value: string): string;
    intern(value: string): number;
    get(id: number): string;
    /** An id of its own, whose string `put` can replace. */
    reserve(): number;
    put(id: number, value: string): void;
    get size(): number;
}
export declare class AssStyleArena {
    readonly count: number;
    readonly nameId: Int32Array;
    readonly fontNameId: Int32Array;
    readonly fontSize: Float64Array;
    readonly primaryColour: Uint32Array;
    readonly secondaryColour: Uint32Array;
    readonly outlineColour: Uint32Array;
    readonly backColour: Uint32Array;
    readonly bold: Int32Array;
    readonly italic: Int32Array;
    readonly underline: Int32Array;
    readonly strikeOut: Int32Array;
    readonly scaleX: Float64Array;
    readonly scaleY: Float64Array;
    readonly spacing: Float64Array;
    readonly angle: Float64Array;
    readonly borderStyle: Int32Array;
    readonly outline: Float64Array;
    readonly shadow: Float64Array;
    readonly alignment: Int32Array;
    readonly marginL: Int32Array;
    readonly marginR: Int32Array;
    readonly marginV: Int32Array;
    readonly encoding: Int32Array;
    readonly treatFontnameAsPattern: Int32Array;
    readonly blur: Float64Array;
    readonly justify: Int32Array;
    private readonly strings;
    constructor(count: number, strings: AssStringTable);
    set(index: number, s: AssStyleRecord): void;
    getRecord(index: number): AssStyleRecord;
    toArray(): AssStyleRecord[];
}
export declare class AssEventArena {
    readonly count: number;
    readonly start: Float64Array;
    readonly duration: Float64Array;
    readonly end: Float64Array;
    readonly readOrder: Int32Array;
    readonly layer: Int32Array;
    readonly style: Int32Array;
    readonly nameId: Int32Array;
    readonly marginL: Int32Array;
    readonly marginR: Int32Array;
    readonly marginV: Int32Array;
    readonly effectId: Int32Array;
    readonly textId: Int32Array;
    private readonly strings;
    constructor(count: number, strings: AssStringTable);
    /** The text of an event, without building its record. */
    textOf(index: number): string;
    getRecord(index: number, unsignedTime?: boolean): AssEventRecord;
    toArray(unsignedTime?: boolean): AssEventRecord[];
}
export declare function resolvePlayRes(playResX: number, playResY: number, onWarning?: (code: ParseWarningCode, message: string) => void): {
    readonly x: number;
    readonly y: number;
};
export declare class AssTrack {
    readonly info: AssScriptInfo;
    readonly styles: AssStyleArena;
    readonly events: AssEventArena;
    readonly strings: AssStringTable;
    readonly fonts: readonly AssEmbeddedFont[];
    readonly defaultStyle: number;
    readonly styleFormat: string | undefined;
    readonly eventFormat: string | undefined;
    readonly timeIndex: TimeIndex;
    /** Event rank by `(Layer, ReadOrder)`, libass `cmp_event_layer`. */
    readonly layerRank: Int32Array;
    constructor(init: {
        readonly info: AssScriptInfo;
        readonly styles: AssStyleArena;
        readonly events: AssEventArena;
        readonly strings: AssStringTable;
        readonly fonts: readonly AssEmbeddedFont[];
        readonly defaultStyle: number;
        readonly styleFormat: string | undefined;
        readonly eventFormat: string | undefined;
    });
    /** Writes active event indices at `timeMs` into `out` ordered by `(Layer, ReadOrder)`. */
    /** @frameLoop */
    queryActiveEvents(timeMs: number, out: Int32Array): number;
}
