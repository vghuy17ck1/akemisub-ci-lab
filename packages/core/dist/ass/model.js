import { TimeIndex } from '../timing/time-index.js';
export const ASS_TRACK_TYPE_UNKNOWN = 0;
export const ASS_TRACK_TYPE_ASS = 1;
export const ASS_TRACK_TYPE_SSA = 2;
export const YCBCR_DEFAULT = 0;
export const YCBCR_UNKNOWN = 1;
export const YCBCR_NONE = 2;
export const YCBCR_BT601_TV = 3;
export const YCBCR_BT601_PC = 4;
export const YCBCR_BT709_TV = 5;
export const YCBCR_BT709_PC = 6;
export const YCBCR_SMPTE240M_TV = 7;
export const YCBCR_SMPTE240M_PC = 8;
export const YCBCR_FCC_TV = 9;
export const YCBCR_FCC_PC = 10;
export const SINFO_LANGUAGE = 1 << 0;
export const SINFO_PLAYRESX = 1 << 1;
export const SINFO_PLAYRESY = 1 << 2;
export const SINFO_TIMER = 1 << 3;
export const SINFO_WRAPSTYLE = 1 << 4;
export const SINFO_SCALEDBORDER = 1 << 5;
export const SINFO_COLOURMATRIX = 1 << 6;
export const SINFO_KERNING = 1 << 7;
export const SINFO_SCRIPTTYPE = 1 << 8;
export const SINFO_LAYOUTRESX = 1 << 9;
export const SINFO_LAYOUTRESY = 1 << 10;
export const GENBY_FFMPEG = 1 << 14;
export const VALIGN_SUB = 0;
export const VALIGN_CENTER = 8;
export const VALIGN_TOP = 4;
export const HALIGN_LEFT = 1;
export const HALIGN_CENTER = 2;
export const HALIGN_RIGHT = 3;
export const ASS_JUSTIFY_AUTO = 0;
export const ASS_JUSTIFY_LEFT = 1;
export const ASS_JUSTIFY_CENTER = 2;
export const ASS_JUSTIFY_RIGHT = 3;
// Longer strings get an id of their own without a lookup. V8 hashes them by length alone, so
// lines of drawings of one length all collide and are compared in full.
export const MAX_INTERNED_LENGTH = 16383;
export class AssStringTable {
    strings = [''];
    indexByString = new Map([['', 0]]);
    // A slice of the script would keep all of it in memory.
    static ownCopy(value) {
        return JSON.parse(JSON.stringify(value));
    }
    intern(value) {
        const short = value.length <= MAX_INTERNED_LENGTH;
        const existing = short ? this.indexByString.get(value) : undefined;
        if (existing !== undefined)
            return existing;
        const id = this.strings.length;
        this.strings.push(short ? value : AssStringTable.ownCopy(value));
        if (short)
            this.indexByString.set(value, id);
        return id;
    }
    get(id) {
        return this.strings[id] ?? '';
    }
    /** An id of its own, whose string `put` can replace. */
    reserve() {
        return this.strings.push('') - 1;
    }
    put(id, value) {
        this.strings[id] = value;
    }
    get size() {
        return this.strings.length;
    }
}
export class AssStyleArena {
    count;
    nameId;
    fontNameId;
    fontSize;
    primaryColour;
    secondaryColour;
    outlineColour;
    backColour;
    bold;
    italic;
    underline;
    strikeOut;
    scaleX;
    scaleY;
    spacing;
    angle;
    borderStyle;
    outline;
    shadow;
    alignment;
    marginL;
    marginR;
    marginV;
    encoding;
    treatFontnameAsPattern;
    blur;
    justify;
    strings;
    constructor(count, strings) {
        this.count = count;
        this.strings = strings;
        this.nameId = new Int32Array(count);
        this.fontNameId = new Int32Array(count);
        this.fontSize = new Float64Array(count);
        this.primaryColour = new Uint32Array(count);
        this.secondaryColour = new Uint32Array(count);
        this.outlineColour = new Uint32Array(count);
        this.backColour = new Uint32Array(count);
        this.bold = new Int32Array(count);
        this.italic = new Int32Array(count);
        this.underline = new Int32Array(count);
        this.strikeOut = new Int32Array(count);
        this.scaleX = new Float64Array(count);
        this.scaleY = new Float64Array(count);
        this.spacing = new Float64Array(count);
        this.angle = new Float64Array(count);
        this.borderStyle = new Int32Array(count);
        this.outline = new Float64Array(count);
        this.shadow = new Float64Array(count);
        this.alignment = new Int32Array(count);
        this.marginL = new Int32Array(count);
        this.marginR = new Int32Array(count);
        this.marginV = new Int32Array(count);
        this.encoding = new Int32Array(count);
        this.treatFontnameAsPattern = new Int32Array(count);
        this.blur = new Float64Array(count);
        this.justify = new Int32Array(count);
    }
    set(index, s) {
        this.nameId[index] = this.strings.intern(s.Name);
        this.fontNameId[index] = this.strings.intern(s.FontName);
        this.fontSize[index] = s.FontSize;
        this.primaryColour[index] = s.PrimaryColour;
        this.secondaryColour[index] = s.SecondaryColour;
        this.outlineColour[index] = s.OutlineColour;
        this.backColour[index] = s.BackColour;
        this.bold[index] = s.Bold;
        this.italic[index] = s.Italic;
        this.underline[index] = s.Underline;
        this.strikeOut[index] = s.StrikeOut;
        this.scaleX[index] = s.ScaleX;
        this.scaleY[index] = s.ScaleY;
        this.spacing[index] = s.Spacing;
        this.angle[index] = s.Angle;
        this.borderStyle[index] = s.BorderStyle;
        this.outline[index] = s.Outline;
        this.shadow[index] = s.Shadow;
        this.alignment[index] = s.Alignment;
        this.marginL[index] = s.MarginL;
        this.marginR[index] = s.MarginR;
        this.marginV[index] = s.MarginV;
        this.encoding[index] = s.Encoding;
        this.treatFontnameAsPattern[index] = s.treat_fontname_as_pattern;
        this.blur[index] = s.Blur;
        this.justify[index] = s.Justify;
    }
    getRecord(index) {
        return {
            Name: this.strings.get(this.nameId[index]),
            FontName: this.strings.get(this.fontNameId[index]),
            FontSize: this.fontSize[index],
            PrimaryColour: this.primaryColour[index],
            SecondaryColour: this.secondaryColour[index],
            OutlineColour: this.outlineColour[index],
            BackColour: this.backColour[index],
            Bold: this.bold[index],
            Italic: this.italic[index],
            Underline: this.underline[index],
            StrikeOut: this.strikeOut[index],
            ScaleX: this.scaleX[index],
            ScaleY: this.scaleY[index],
            Spacing: this.spacing[index],
            Angle: this.angle[index],
            BorderStyle: this.borderStyle[index],
            Outline: this.outline[index],
            Shadow: this.shadow[index],
            Alignment: this.alignment[index],
            MarginL: this.marginL[index],
            MarginR: this.marginR[index],
            MarginV: this.marginV[index],
            Encoding: this.encoding[index],
            treat_fontname_as_pattern: this.treatFontnameAsPattern[index],
            Blur: this.blur[index],
            Justify: this.justify[index],
        };
    }
    toArray() {
        const out = [];
        for (let i = 0; i < this.count; i++) {
            out.push(this.getRecord(i));
        }
        return out;
    }
}
export class AssEventArena {
    count;
    start;
    duration;
    end;
    readOrder;
    layer;
    style;
    nameId;
    marginL;
    marginR;
    marginV;
    effectId;
    textId;
    strings;
    constructor(count, strings) {
        this.count = count;
        this.strings = strings;
        this.start = new Float64Array(count);
        this.duration = new Float64Array(count);
        this.end = new Float64Array(count);
        this.readOrder = new Int32Array(count);
        this.layer = new Int32Array(count);
        this.style = new Int32Array(count);
        this.nameId = new Int32Array(count);
        this.marginL = new Int32Array(count);
        this.marginR = new Int32Array(count);
        this.marginV = new Int32Array(count);
        this.effectId = new Int32Array(count);
        this.textId = new Int32Array(count);
    }
    /** The text of an event, without building its record. */
    textOf(index) {
        return this.strings.get(this.textId[index]);
    }
    getRecord(index, unsignedTime = false) {
        const startVal = this.start[index];
        const durationVal = this.duration[index];
        return {
            Start: unsignedTime ? startVal >>> 0 : startVal,
            Duration: unsignedTime ? durationVal >>> 0 : durationVal,
            ReadOrder: this.readOrder[index],
            Layer: this.layer[index],
            Style: this.style[index],
            Name: this.strings.get(this.nameId[index]),
            MarginL: this.marginL[index],
            MarginR: this.marginR[index],
            MarginV: this.marginV[index],
            Effect: this.strings.get(this.effectId[index]),
            Text: this.strings.get(this.textId[index]),
        };
    }
    toArray(unsignedTime = false) {
        const out = [];
        for (let i = 0; i < this.count; i++) {
            out.push(this.getRecord(i, unsignedTime));
        }
        return out;
    }
}
// Ported from libass/ass.c:ass_lazy_track_init.
export function resolvePlayRes(playResX, playResY, onWarning) {
    if (playResX > 0 && playResY > 0) {
        return { x: playResX, y: playResY };
    }
    if (playResX <= 0 && playResY <= 0) {
        onWarning?.('ass-missing-playres', 'Neither PlayResX nor PlayResY defined. Assuming 384x288');
        return { x: 384, y: 288 };
    }
    if (playResY <= 0 && playResX === 1280) {
        onWarning?.('ass-missing-playres-y', 'PlayResY undefined, setting to 1024');
        return { x: playResX, y: 1024 };
    }
    if (playResY <= 0) {
        const xm1 = (playResX - 1) >>> 0;
        const y = Math.max(1, (xm1 - Math.trunc(xm1 / 4)) | 0);
        onWarning?.('ass-missing-playres-y', `PlayResY undefined, setting to ${y}`);
        return { x: playResX, y };
    }
    if (playResX <= 0 && playResY === 1024) {
        onWarning?.('ass-missing-playres-x', 'PlayResX undefined, setting to 1280');
        return { x: 1280, y: playResY };
    }
    const yu = playResY >>> 0;
    const x = Math.min(yu + Math.trunc(yu / 3), 0x7fffffff) | 0;
    onWarning?.('ass-missing-playres-x', `PlayResX undefined, setting to ${x}`);
    return { x, y: playResY };
}
export class AssTrack {
    info;
    styles;
    events;
    strings;
    fonts;
    defaultStyle;
    styleFormat;
    eventFormat;
    timeIndex;
    /** Event rank by `(Layer, ReadOrder)`, libass `cmp_event_layer`. */
    layerRank;
    constructor(init) {
        this.info = init.info;
        this.styles = init.styles;
        this.events = init.events;
        this.strings = init.strings;
        this.fonts = init.fonts;
        this.defaultStyle = init.defaultStyle;
        this.styleFormat = init.styleFormat;
        this.eventFormat = init.eventFormat;
        this.timeIndex = new TimeIndex(init.events.start, init.events.end);
        this.layerRank = TimeIndex.rankBy(init.events.layer, init.events.readOrder);
    }
    /** Writes active event indices at `timeMs` into `out` ordered by `(Layer, ReadOrder)`. */
    /** @frameLoop */
    queryActiveEvents(timeMs, out) {
        return this.timeIndex.queryRanked(timeMs, this.layerRank, out);
    }
}
