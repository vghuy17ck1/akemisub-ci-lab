export const EF_NONE = 0;
export const EF_KARAOKE = 1;
export const EF_KARAOKE_KF = 2;
export const EF_KARAOKE_KO = 3;
export const EVENT_NORMAL = 0;
export const EVENT_POSITIONED = 1;
export const EVENT_HSCROLL = 2;
export const EVENT_VSCROLL = 4;
export const SCROLL_LR = 0;
export const SCROLL_RL = 1;
export const SCROLL_TB = 2;
export const SCROLL_BT = 3;
export const DECO_UNDERLINE = 1;
export const DECO_STRIKETHROUGH = 2;
export const DECO_ROTATE = 4;
export const VERTICAL_LOWER_BOUND = 0x02f1;
export const BLUR_MAX_RADIUS = 100.0;
export const MAX_BE = 127;
export const PARSED_FADE = 1 << 0;
export const PARSED_A = 1 << 1;
/** @frameLoop */
function cLround(x) {
    return x >= 0 ? Math.floor(x + 0.5) : Math.ceil(x - 0.5);
}
// Ported from libass/ass_render.c:ass_layout_res (lines 1008-1033).
/** @frameLoop */
export function assLayoutRes(input, out) {
    if (input.layoutResX > 0 && input.layoutResY > 0) {
        out.x = input.layoutResX | 0;
        out.y = input.layoutResY | 0;
        return out;
    }
    const sw = input.storageWidth ?? 0;
    const sh = input.storageHeight ?? 0;
    if (sw > 0 && sh > 0) {
        out.x = sw | 0;
        out.y = sh | 0;
        return out;
    }
    const par = input.par ?? 0;
    const fcw = input.frameContentWidth ?? 0;
    const fch = input.frameContentHeight ?? 0;
    if (par <= 0 || par === 1 || !fcw || !fch) {
        out.x = input.playResX | 0;
        out.y = input.playResY | 0;
        return out;
    }
    if (par > 1) {
        out.x = Math.max(1, cLround((input.playResY * fcw) / fch / par)) | 0;
        out.y = input.playResY | 0;
        return out;
    }
    out.x = input.playResX | 0;
    out.y = Math.max(1, cLround(((input.playResX * fch) / fcw) * par)) | 0;
    return out;
}
export class AssEvalBuffer {
    capacity;
    evtType = 0;
    posX = 0;
    posY = 0;
    orgX = 0;
    orgY = 0;
    haveOrigin = 0;
    clipX0 = 0;
    clipY0 = 0;
    clipX1 = 0;
    clipY1 = 0;
    clipMode = 0;
    clipDrawingTextId = -1;
    clipDrawingScale = 0;
    clipDrawingMode = 0;
    detectCollisions = 1;
    alignment = 0;
    justify = 0;
    wrapStyle = 0;
    fontEncoding = 0;
    fade = 0;
    /** State after the last tag, which libass reads for the BorderStyle 4 background. */
    endBorderStyle = 0;
    endShadowX = 0;
    endShadowY = 0;
    endC3 = 0;
    scrollDirection = 0;
    scrollShift = 0;
    scrollY0 = 0;
    scrollY1 = 0;
    explicit = 0;
    /** Style after the last `\r`, whose margins the event uses. */
    styleIndex = 0;
    glyphCount = 0;
    symbol;
    fontFamilyId;
    fontVertical;
    fontBold;
    fontItalic;
    c0;
    c1;
    c2;
    c3;
    effectType;
    effectTiming;
    effectSkipTiming;
    resetEffect;
    fontSize;
    be;
    blur;
    shadowX;
    shadowY;
    scaleX;
    scaleY;
    borderStyle;
    borderX;
    borderY;
    hspacing;
    bold;
    italic;
    flags;
    frx;
    fry;
    frz;
    fax;
    fay;
    glyphFade;
    drawingTextId;
    drawingScale;
    drawingPbo;
    constructor(capacity) {
        const cap = Math.max(capacity, 1);
        this.capacity = cap;
        this.symbol = new Uint32Array(cap);
        this.fontFamilyId = new Int32Array(cap);
        this.fontVertical = new Uint8Array(cap);
        this.fontBold = new Uint32Array(cap);
        this.fontItalic = new Uint32Array(cap);
        this.c0 = new Uint32Array(cap);
        this.c1 = new Uint32Array(cap);
        this.c2 = new Uint32Array(cap);
        this.c3 = new Uint32Array(cap);
        this.effectType = new Int32Array(cap);
        this.effectTiming = new Int32Array(cap);
        this.effectSkipTiming = new Int32Array(cap);
        this.resetEffect = new Uint8Array(cap);
        this.fontSize = new Float64Array(cap);
        this.be = new Int32Array(cap);
        this.blur = new Float64Array(cap);
        this.shadowX = new Float64Array(cap);
        this.shadowY = new Float64Array(cap);
        this.scaleX = new Float64Array(cap);
        this.scaleY = new Float64Array(cap);
        this.borderStyle = new Int32Array(cap);
        this.borderX = new Float64Array(cap);
        this.borderY = new Float64Array(cap);
        this.hspacing = new Float64Array(cap);
        this.bold = new Uint32Array(cap);
        this.italic = new Uint32Array(cap);
        this.flags = new Int32Array(cap);
        this.frx = new Float64Array(cap);
        this.fry = new Float64Array(cap);
        this.frz = new Float64Array(cap);
        this.fax = new Float64Array(cap);
        this.fay = new Float64Array(cap);
        this.glyphFade = new Int32Array(cap);
        this.drawingTextId = new Int32Array(cap);
        this.drawingScale = new Int32Array(cap);
        this.drawingPbo = new Int32Array(cap);
    }
    /** Grows the arrays that the layout arena does not share with this buffer. */
    grow(capacity) {
        const symbol = new Uint32Array(capacity);
        const fontBold = new Uint32Array(capacity);
        const fontItalic = new Uint32Array(capacity);
        const fontSize = new Float64Array(capacity);
        const scaleX = new Float64Array(capacity);
        const scaleY = new Float64Array(capacity);
        symbol.set(this.symbol);
        fontBold.set(this.fontBold);
        fontItalic.set(this.fontItalic);
        fontSize.set(this.fontSize);
        scaleX.set(this.scaleX);
        scaleY.set(this.scaleY);
        this.symbol = symbol;
        this.fontBold = fontBold;
        this.fontItalic = fontItalic;
        this.fontSize = fontSize;
        this.scaleX = scaleX;
        this.scaleY = scaleY;
        this.capacity = capacity;
    }
    getEventRecord(getString) {
        return {
            evtType: this.evtType,
            posX: this.posX,
            posY: this.posY,
            orgX: this.orgX,
            orgY: this.orgY,
            haveOrigin: this.haveOrigin,
            clipX0: this.clipX0,
            clipY0: this.clipY0,
            clipX1: this.clipX1,
            clipY1: this.clipY1,
            clipMode: this.clipMode,
            clipDrawingText: this.clipDrawingTextId >= 0 ? getString(this.clipDrawingTextId) : undefined,
            clipDrawingScale: this.clipDrawingScale,
            clipDrawingMode: this.clipDrawingMode,
            detectCollisions: this.detectCollisions,
            alignment: this.alignment,
            justify: this.justify,
            wrapStyle: this.wrapStyle,
            fontEncoding: this.fontEncoding,
            fade: this.fade,
            scrollDirection: this.scrollDirection,
            scrollShift: this.scrollShift,
            scrollY0: this.scrollY0,
            scrollY1: this.scrollY1,
            explicit: this.explicit,
        };
    }
    getGlyphRecord(index, getString) {
        const drawId = this.drawingTextId[index];
        return {
            symbol: this.symbol[index],
            fontDesc: {
                family: getString(this.fontFamilyId[index]),
                vertical: this.fontVertical[index],
                bold: this.fontBold[index],
                italic: this.fontItalic[index],
            },
            c0: this.c0[index],
            c1: this.c1[index],
            c2: this.c2[index],
            c3: this.c3[index],
            effectType: this.effectType[index],
            effectTiming: this.effectTiming[index],
            effectSkipTiming: this.effectSkipTiming[index],
            resetEffect: this.resetEffect[index] !== 0,
            fontSize: this.fontSize[index],
            be: this.be[index],
            blur: this.blur[index],
            shadowX: this.shadowX[index],
            shadowY: this.shadowY[index],
            scaleX: this.scaleX[index],
            scaleY: this.scaleY[index],
            borderStyle: this.borderStyle[index],
            borderX: this.borderX[index],
            borderY: this.borderY[index],
            hspacing: this.hspacing[index],
            bold: this.bold[index],
            italic: this.italic[index],
            flags: this.flags[index],
            frx: this.frx[index],
            fry: this.fry[index],
            frz: this.frz[index],
            fax: this.fax[index],
            fay: this.fay[index],
            fade: this.glyphFade[index],
            drawingText: drawId >= 0 ? getString(drawId) : undefined,
            drawingScale: this.drawingScale[index],
            drawingPbo: this.drawingPbo[index],
        };
    }
    getGlyphRecords(getString) {
        const out = [];
        for (let i = 0; i < this.glyphCount; i++) {
            out.push(this.getGlyphRecord(i, getString));
        }
        return out;
    }
}
