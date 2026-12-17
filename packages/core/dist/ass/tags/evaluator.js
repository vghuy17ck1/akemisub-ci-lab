import { changeAlpha, changeColor, computeFontBold, computeFontItalic, dtoi32, interpolateAlpha, numpad2align, } from './math.js';
import { BLUR_MAX_RADIUS, DECO_ROTATE, DECO_STRIKETHROUGH, DECO_UNDERLINE, EF_KARAOKE, EF_KARAOKE_KF, EF_KARAOKE_KO, EF_NONE, EVENT_HSCROLL, EVENT_NORMAL, EVENT_POSITIONED, EVENT_VSCROLL, MAX_BE, PARSED_A, PARSED_FADE, VERTICAL_LOWER_BOUND, } from './state.js';
import { eventStyles } from './style-override.js';
import { OP_DRAWING, OP_GLYPH, OP_RESET_PWR, TAG_1A, TAG_2A, TAG_2C, TAG_3A, TAG_3C, TAG_4A, TAG_4C, TAG_A, TAG_ALPHA, TAG_AN, TAG_B, TAG_BE, TAG_BLUR, TAG_BORD, TAG_C, TAG_CLIP, TAG_FADE, TAG_FAX, TAG_FAY, TAG_FE, TAG_FN, TAG_FRX, TAG_FRY, TAG_FRZ, TAG_FS, TAG_FSC, TAG_FSCX, TAG_FSCY, TAG_FSP, TAG_I, TAG_ICLIP, TAG_K, TAG_KF, TAG_KO, TAG_KT, TAG_MOVE, TAG_ORG, TAG_P, TAG_PBO, TAG_POS, TAG_Q, TAG_R, TAG_S, TAG_SHAD, TAG_T, TAG_U, TAG_XBORD, TAG_XSHAD, TAG_YBORD, TAG_YSHAD, } from './tag-table.js';
import { EFF_BANNER, EFF_SCROLL } from './tokenizer.js';
// How far along the move a time is, from 0 to 1 (ass_parse.c, the move tag).
/** @frameLoop */
function moveFraction(t, t1, t2) {
    if (t <= t1)
        return 0.0;
    if (t >= t2)
        return 1.0;
    return ((t - t1) | 0) / ((t2 - t1) | 0);
}
/**
 * The position that the \move op `ip` gives at `timeMs`, set on `out`. Only the position changes
 * with time in an event whose one time dependent tag is the move.
 *
 * @frameLoop
 */
export function evaluateMovePosition(program, ip, eventIndex, timeMs, out) {
    const ops = program.opChunks[program.eventOpChunk[eventIndex]];
    const k = moveFraction((timeMs - program.eventStartMs[eventIndex]) | 0, ops.opI0[ip], ops.opI1[ip]);
    const x1 = ops.opF0[ip];
    const y1 = ops.opF1[ip];
    out.posX = k * (ops.opF2[ip] - x1) + x1;
    out.posY = k * (ops.opF3[ip] - y1) + y1;
}
// Ported from libass/ass_render.c:init_render_context, parse_events and libass/ass_parse.c:ass_parse_tags.
/** @frameLoop */
export function evaluateEvent(program, eventIndex, timeMs, layoutRes, out) {
    // frame-loop-ignore: tokenizes the event the first time it is drawn
    program.ensureEvent(eventIndex);
    const eventStart = program.eventStartMs[eventIndex];
    const eventStyleIdx = program.eventStyleIndex[eventIndex];
    let parsedTags = 0;
    let evtType = EVENT_NORMAL;
    let wrapStyle = program.wrapStyle;
    let posX = 0;
    let posY = 0;
    let orgX = 0;
    let orgY = 0;
    let haveOrigin = 0;
    let clipX0 = 0;
    let clipY0 = 0;
    let clipX1 = program.playResX;
    let clipY1 = program.playResY;
    let clipMode = 0;
    let clipDrawingTextId = -1;
    let clipDrawingScale = 0;
    let clipDrawingMode = 0;
    let detectCollisions = 1;
    let fade = 0;
    let drawingScale = 0;
    let pbo = 0;
    let effectType = EF_NONE;
    let effectTiming = 0;
    let effectSkipTiming = 0;
    let resetEffect = 0;
    let scrollDirection = 0;
    let scrollShift = 0;
    let scrollY0 = 0;
    let scrollY1 = 0;
    const effKind = program.eventEffectKind[eventIndex];
    if (effKind === EFF_BANNER) {
        scrollDirection = program.eventEffectScrollDir[eventIndex];
        const rawDelay = program.eventEffectDelay[eventIndex];
        const scaleX = layoutRes.x / program.playResX;
        const delay = dtoi32(Math.max(rawDelay / scaleX, 1)) * scaleX;
        scrollShift = (timeMs - eventStart) / delay;
        evtType |= EVENT_HSCROLL;
        detectCollisions = 0;
        wrapStyle = 2;
    }
    else if (effKind === EFF_SCROLL) {
        scrollDirection = program.eventEffectScrollDir[eventIndex];
        const rawDelay = program.eventEffectDelay[eventIndex];
        const scaleY = layoutRes.y / program.playResY;
        const delay = dtoi32(Math.max(rawDelay / scaleY, 1)) * scaleY;
        scrollShift = (timeMs - eventStart) / delay;
        scrollY0 = program.eventEffectY0[eventIndex];
        scrollY1 = program.eventEffectY1[eventIndex];
        evtType |= EVENT_VSCROLL;
        detectCollisions = 0;
    }
    const explicit = evtType !== EVENT_NORMAL || program.eventHasHardOverrides[eventIndex] !== 0 ? 1 : 0;
    const styles = eventStyles(program, explicit);
    let curStyle = eventStyleIdx;
    let c0 = styles.primaryColour[curStyle];
    let c1 = styles.secondaryColour[curStyle];
    let c2 = styles.outlineColour[curStyle];
    let c3 = styles.backColour[curStyle];
    let flags = styles.flags[curStyle];
    let fontSize = styles.fontSize[curStyle];
    let fontFamilyId = styles.fontFamilyId[curStyle];
    let fontVertical = styles.fontVertical[curStyle];
    let bold = styles.bold[curStyle];
    let italic = styles.italic[curStyle];
    let fontBold = styles.fontBold[curStyle];
    let fontItalic = styles.fontItalic[curStyle];
    let borderStyle = styles.borderStyle[curStyle];
    let borderX = styles.outline[curStyle];
    let borderY = styles.outline[curStyle];
    let scaleX = styles.scaleX[curStyle];
    let scaleY = styles.scaleY[curStyle];
    let hspacing = styles.spacing[curStyle];
    let be = 0;
    let blur = styles.blur[curStyle];
    let shadowX = styles.shadow[curStyle];
    let shadowY = styles.shadow[curStyle];
    let frx = 0;
    let fry = 0;
    let frz = styles.angle[curStyle];
    let fax = 0;
    let fay = 0;
    let fontEncoding = styles.encoding[curStyle];
    let alignment = styles.alignment[curStyle];
    const justify = styles.justify[curStyle];
    let pwr = 1.0;
    let glyphCount = 0;
    const opStart = program.eventOpStart[eventIndex];
    const opEnd = program.eventOpEnd[eventIndex];
    const ops = program.opChunks[program.eventOpChunk[eventIndex]];
    const opCode = ops.opCode;
    const opNargs = ops.opNargs;
    const opFlags = ops.opFlags;
    const opI0 = ops.opI0;
    const opI1 = ops.opI1;
    const opI2 = ops.opI2;
    const opI3 = ops.opI3;
    const opF0 = ops.opF0;
    const opF1 = ops.opF1;
    const opF2 = ops.opF2;
    const opF3 = ops.opF3;
    for (let ip = opStart; ip < opEnd; ip++) {
        const code = opCode[ip];
        const nargs = opNargs[ip];
        const fbits = opFlags[ip];
        const i0 = opI0[ip];
        const f0 = opF0[ip];
        switch (code) {
            case OP_GLYPH:
            case OP_DRAWING: {
                if (glyphCount < out.capacity) {
                    const g = glyphCount++;
                    let sym = 0xfffc;
                    if (code === OP_DRAWING) {
                        out.drawingTextId[g] = i0;
                        out.drawingScale[g] = drawingScale;
                        out.drawingPbo[g] = dtoi32(pbo);
                    }
                    else {
                        sym = i0 >>> 0;
                        out.drawingTextId[g] = -1;
                        out.drawingScale[g] = 0;
                        out.drawingPbo[g] = 0;
                    }
                    out.symbol[g] = sym;
                    out.fontFamilyId[g] = fontFamilyId;
                    out.fontVertical[g] = fontVertical;
                    out.fontBold[g] = fontBold;
                    out.fontItalic[g] = fontItalic;
                    out.c0[g] = c0;
                    out.c1[g] = c1;
                    out.c2[g] = c2;
                    out.c3[g] = c3;
                    out.effectType[g] = effectType;
                    out.effectTiming[g] = effectTiming;
                    out.effectSkipTiming[g] = effectSkipTiming;
                    out.resetEffect[g] = resetEffect;
                    out.fontSize[g] = Math.abs(fontSize);
                    out.be[g] = be;
                    out.blur[g] = blur;
                    out.shadowX[g] = shadowX;
                    out.shadowY[g] = shadowY;
                    out.scaleX[g] = scaleX;
                    out.scaleY[g] = scaleY;
                    out.borderStyle[g] = borderStyle;
                    out.borderX[g] = borderX;
                    out.borderY[g] = borderY;
                    out.hspacing[g] = hspacing;
                    out.bold[g] = bold >>> 0;
                    out.italic[g] = italic >>> 0;
                    out.flags[g] =
                        fontVertical !== 0 && sym >= VERTICAL_LOWER_BOUND ? flags | DECO_ROTATE : flags;
                    out.frx[g] = frx;
                    out.fry[g] = fry;
                    out.frz[g] = frz;
                    out.fax[g] = fax;
                    out.fay[g] = fay;
                    out.glyphFade[g] = fade;
                }
                effectType = EF_NONE;
                effectTiming = 0;
                effectSkipTiming = 0;
                resetEffect = 0;
                break;
            }
            case OP_RESET_PWR: {
                pwr = 1.0;
                break;
            }
            case TAG_XBORD: {
                let val;
                if (nargs > 0) {
                    val = borderX * (1 - pwr) + f0 * pwr;
                    if (val < 0)
                        val = 0;
                }
                else {
                    val = styles.outline[curStyle];
                }
                borderX = val;
                break;
            }
            case TAG_YBORD: {
                let val;
                if (nargs > 0) {
                    val = borderY * (1 - pwr) + f0 * pwr;
                    if (val < 0)
                        val = 0;
                }
                else {
                    val = styles.outline[curStyle];
                }
                borderY = val;
                break;
            }
            case TAG_XSHAD: {
                shadowX = nargs > 0 ? shadowX * (1 - pwr) + f0 * pwr : styles.shadow[curStyle];
                break;
            }
            case TAG_YSHAD: {
                shadowY = nargs > 0 ? shadowY * (1 - pwr) + f0 * pwr : styles.shadow[curStyle];
                break;
            }
            case TAG_FAX: {
                fax = nargs > 0 ? f0 * pwr + fax * (1 - pwr) : 0.0;
                break;
            }
            case TAG_FAY: {
                fay = nargs > 0 ? f0 * pwr + fay * (1 - pwr) : 0.0;
                break;
            }
            case TAG_ICLIP:
            case TAG_CLIP: {
                if (nargs === 4) {
                    const x0 = i0;
                    const y0 = opI1[ip];
                    const x1 = opI2[ip];
                    const y1 = opI3[ip];
                    clipX0 = dtoi32(clipX0 * (1 - pwr) + x0 * pwr);
                    clipX1 = dtoi32(clipX1 * (1 - pwr) + x1 * pwr);
                    clipY0 = dtoi32(clipY0 * (1 - pwr) + y0 * pwr);
                    clipY1 = dtoi32(clipY1 * (1 - pwr) + y1 * pwr);
                    clipMode = fbits;
                }
                else if (clipDrawingTextId < 0) {
                    clipDrawingScale = i0;
                    clipDrawingTextId = opI1[ip];
                    clipDrawingMode = fbits;
                }
                break;
            }
            case TAG_BLUR: {
                if (nargs > 0) {
                    let val = blur * (1 - pwr) + f0 * pwr;
                    if (val < 0)
                        val = 0;
                    if (val > BLUR_MAX_RADIUS)
                        val = BLUR_MAX_RADIUS;
                    blur = val;
                }
                else {
                    blur = 0.0;
                }
                break;
            }
            case TAG_FSCX: {
                let val;
                if (nargs > 0) {
                    val = f0 / 100;
                    val = scaleX * (1 - pwr) + val * pwr;
                    if (val < 0)
                        val = 0;
                }
                else {
                    val = styles.scaleX[curStyle];
                }
                scaleX = val;
                break;
            }
            case TAG_FSCY: {
                let val;
                if (nargs > 0) {
                    val = f0 / 100;
                    val = scaleY * (1 - pwr) + val * pwr;
                    if (val < 0)
                        val = 0;
                }
                else {
                    val = styles.scaleY[curStyle];
                }
                scaleY = val;
                break;
            }
            case TAG_FSC: {
                scaleX = styles.scaleX[curStyle];
                scaleY = styles.scaleY[curStyle];
                break;
            }
            case TAG_FSP: {
                hspacing =
                    nargs > 0 ? hspacing * (1 - pwr) + f0 * pwr : styles.spacing[curStyle];
                break;
            }
            case TAG_FS: {
                let val = 0;
                if (nargs > 0) {
                    if (fbits !== 0) {
                        val = fontSize * (1 + (pwr * f0) / 10);
                    }
                    else {
                        val = fontSize * (1 - pwr) + f0 * pwr;
                    }
                }
                if (val <= 0) {
                    val = styles.fontSize[curStyle];
                }
                fontSize = val;
                break;
            }
            case TAG_BORD: {
                let xval;
                let yval;
                if (nargs > 0) {
                    xval = borderX * (1 - pwr) + f0 * pwr;
                    yval = borderY * (1 - pwr) + f0 * pwr;
                    if (xval < 0)
                        xval = 0;
                    if (yval < 0)
                        yval = 0;
                }
                else {
                    xval = styles.outline[curStyle];
                    yval = xval;
                }
                borderX = xval;
                borderY = yval;
                break;
            }
            case TAG_MOVE: {
                const t1 = i0;
                const t2 = opI1[ip];
                const k = moveFraction((timeMs - eventStart) | 0, t1, t2);
                const x1 = f0;
                const y1 = opF1[ip];
                const x2 = opF2[ip];
                const y2 = opF3[ip];
                const x = k * (x2 - x1) + x1;
                const y = k * (y2 - y1) + y1;
                if ((evtType & EVENT_POSITIONED) === 0) {
                    posX = x;
                    posY = y;
                    detectCollisions = 0;
                    evtType |= EVENT_POSITIONED;
                }
                break;
            }
            case TAG_FRX: {
                frx = nargs > 0 ? f0 * pwr + frx * (1 - pwr) : 0.0;
                break;
            }
            case TAG_FRY: {
                fry = nargs > 0 ? f0 * pwr + fry * (1 - pwr) : 0.0;
                break;
            }
            case TAG_FRZ: {
                frz = nargs > 0 ? f0 * pwr + frz * (1 - pwr) : styles.angle[curStyle];
                break;
            }
            case TAG_FN: {
                if ((fbits & 1) !== 0) {
                    fontFamilyId = i0;
                    fontVertical = (fbits >>> 1) & 1;
                }
                else {
                    fontFamilyId = styles.fontFamilyId[curStyle];
                    fontVertical = styles.fontVertical[curStyle];
                }
                fontBold = computeFontBold(bold);
                fontItalic = computeFontItalic(italic);
                break;
            }
            case TAG_ALPHA: {
                if (nargs > 0) {
                    c0 = changeAlpha(c0, i0, pwr);
                    c1 = changeAlpha(c1, i0, pwr);
                    c2 = changeAlpha(c2, i0, pwr);
                    c3 = changeAlpha(c3, i0, pwr);
                }
                else {
                    c0 = changeAlpha(c0, styles.primaryColour[curStyle] & 0xff, 1);
                    c1 = changeAlpha(c1, styles.secondaryColour[curStyle] & 0xff, 1);
                    c2 = changeAlpha(c2, styles.outlineColour[curStyle] & 0xff, 1);
                    c3 = changeAlpha(c3, styles.backColour[curStyle] & 0xff, 1);
                }
                break;
            }
            case TAG_AN: {
                if ((parsedTags & PARSED_A) === 0) {
                    if (i0 >= 1 && i0 <= 9) {
                        alignment = numpad2align(i0);
                    }
                    else {
                        alignment = styles.alignment[curStyle];
                    }
                    parsedTags |= PARSED_A;
                }
                break;
            }
            case TAG_A: {
                if ((parsedTags & PARSED_A) === 0) {
                    if (i0 >= 1 && i0 <= 11) {
                        alignment = (i0 & 3) === 0 ? 5 : i0;
                    }
                    else {
                        alignment = styles.alignment[curStyle];
                    }
                    parsedTags |= PARSED_A;
                }
                break;
            }
            case TAG_POS: {
                if ((evtType & EVENT_POSITIONED) === 0) {
                    evtType |= EVENT_POSITIONED;
                    detectCollisions = 0;
                    posX = f0;
                    posY = opF1[ip];
                }
                break;
            }
            case TAG_FADE: {
                if ((parsedTags & PARSED_FADE) === 0) {
                    fade = interpolateAlpha(timeMs - eventStart, i0, opI1[ip], opI2[ip], opI3[ip], f0, opF1[ip], opF2[ip]);
                    parsedTags |= PARSED_FADE;
                }
                break;
            }
            case TAG_ORG: {
                if (!haveOrigin) {
                    orgX = f0;
                    orgY = opF1[ip];
                    haveOrigin = 1;
                    detectCollisions = 0;
                }
                break;
            }
            case TAG_T: {
                detectCollisions = 0;
                const t1 = i0;
                const t2 = opI1[ip];
                const deltaT = (t2 - t1) | 0;
                const t = (timeMs - eventStart) | 0;
                let k;
                if (t < t1) {
                    k = 0.0;
                }
                else if (t >= t2) {
                    k = 1.0;
                }
                else {
                    // x ** 1 is x, and most \t tags have no acceleration
                    k = f0 === 1 ? ((t - t1) | 0) / deltaT : (((t - t1) | 0) / deltaT) ** f0;
                }
                if (fbits !== 0) {
                    pwr = k;
                }
                break;
            }
            case TAG_C: {
                c0 =
                    nargs > 0
                        ? changeColor(c0, i0 >>> 0, pwr)
                        : changeColor(c0, styles.primaryColour[curStyle], 1);
                break;
            }
            case TAG_2C: {
                c1 =
                    nargs > 0
                        ? changeColor(c1, i0 >>> 0, pwr)
                        : changeColor(c1, styles.secondaryColour[curStyle], 1);
                break;
            }
            case TAG_3C: {
                c2 =
                    nargs > 0
                        ? changeColor(c2, i0 >>> 0, pwr)
                        : changeColor(c2, styles.outlineColour[curStyle], 1);
                break;
            }
            case TAG_4C: {
                c3 =
                    nargs > 0
                        ? changeColor(c3, i0 >>> 0, pwr)
                        : changeColor(c3, styles.backColour[curStyle], 1);
                break;
            }
            case TAG_1A: {
                c0 =
                    nargs > 0
                        ? changeAlpha(c0, i0, pwr)
                        : changeAlpha(c0, styles.primaryColour[curStyle] & 0xff, 1);
                break;
            }
            case TAG_2A: {
                c1 =
                    nargs > 0
                        ? changeAlpha(c1, i0, pwr)
                        : changeAlpha(c1, styles.secondaryColour[curStyle] & 0xff, 1);
                break;
            }
            case TAG_3A: {
                c2 =
                    nargs > 0
                        ? changeAlpha(c2, i0, pwr)
                        : changeAlpha(c2, styles.outlineColour[curStyle] & 0xff, 1);
                break;
            }
            case TAG_4A: {
                c3 =
                    nargs > 0
                        ? changeAlpha(c3, i0, pwr)
                        : changeAlpha(c3, styles.backColour[curStyle] & 0xff, 1);
                break;
            }
            case TAG_R: {
                curStyle = i0;
                c0 = styles.primaryColour[curStyle];
                c1 = styles.secondaryColour[curStyle];
                c2 = styles.outlineColour[curStyle];
                c3 = styles.backColour[curStyle];
                flags = styles.flags[curStyle];
                fontSize = styles.fontSize[curStyle];
                fontFamilyId = styles.fontFamilyId[curStyle];
                fontVertical = styles.fontVertical[curStyle];
                bold = styles.bold[curStyle];
                italic = styles.italic[curStyle];
                fontBold = styles.fontBold[curStyle];
                fontItalic = styles.fontItalic[curStyle];
                borderStyle = styles.borderStyle[curStyle];
                borderX = styles.outline[curStyle];
                borderY = styles.outline[curStyle];
                scaleX = styles.scaleX[curStyle];
                scaleY = styles.scaleY[curStyle];
                hspacing = styles.spacing[curStyle];
                be = 0;
                blur = styles.blur[curStyle];
                shadowX = styles.shadow[curStyle];
                shadowY = styles.shadow[curStyle];
                frx = 0.0;
                fry = 0.0;
                frz = styles.angle[curStyle];
                fax = 0.0;
                fay = 0.0;
                fontEncoding = styles.encoding[curStyle];
                break;
            }
            case TAG_BE: {
                if (nargs > 0) {
                    let val = dtoi32(be * (1 - pwr) + f0 * pwr + 0.5);
                    if (val < 0)
                        val = 0;
                    if (val > MAX_BE)
                        val = MAX_BE;
                    be = val;
                }
                else {
                    be = 0;
                }
                break;
            }
            case TAG_B: {
                let val = i0;
                if (nargs === 0 || !(val === 0 || val === 1 || val >= 100)) {
                    val = styles.bold[curStyle];
                }
                bold = val;
                fontBold = computeFontBold(bold);
                break;
            }
            case TAG_I: {
                let val = i0;
                if (nargs === 0 || !(val === 0 || val === 1)) {
                    val = styles.italic[curStyle];
                }
                italic = val;
                fontItalic = computeFontItalic(italic);
                break;
            }
            case TAG_KT: {
                const val = nargs > 0 ? f0 * 10 : 0;
                effectSkipTiming = dtoi32(val);
                effectTiming = 0;
                resetEffect = 1;
                break;
            }
            case TAG_KF: {
                const val = nargs > 0 ? f0 : 100;
                effectType = EF_KARAOKE_KF;
                effectSkipTiming = (effectSkipTiming + effectTiming) | 0;
                effectTiming = dtoi32(val * 10);
                break;
            }
            case TAG_KO: {
                const val = nargs > 0 ? f0 : 100;
                effectType = EF_KARAOKE_KO;
                effectSkipTiming = (effectSkipTiming + effectTiming) | 0;
                effectTiming = dtoi32(val * 10);
                break;
            }
            case TAG_K: {
                const val = nargs > 0 ? f0 : 100;
                effectType = EF_KARAOKE;
                effectSkipTiming = (effectSkipTiming + effectTiming) | 0;
                effectTiming = dtoi32(val * 10);
                break;
            }
            case TAG_SHAD: {
                let xval;
                let yval;
                if (nargs > 0) {
                    xval = shadowX * (1 - pwr) + f0 * pwr;
                    yval = shadowY * (1 - pwr) + f0 * pwr;
                    if (xval < 0)
                        xval = 0;
                    if (yval < 0)
                        yval = 0;
                }
                else {
                    xval = styles.shadow[curStyle];
                    yval = xval;
                }
                shadowX = xval;
                shadowY = yval;
                break;
            }
            case TAG_S: {
                let val = i0;
                if (nargs === 0 || !(val === 0 || val === 1)) {
                    val = styles.strikeOut[curStyle];
                }
                if (val) {
                    flags |= DECO_STRIKETHROUGH;
                }
                else {
                    flags &= ~DECO_STRIKETHROUGH;
                }
                break;
            }
            case TAG_U: {
                let val = i0;
                if (nargs === 0 || !(val === 0 || val === 1)) {
                    val = styles.underline[curStyle];
                }
                if (val) {
                    flags |= DECO_UNDERLINE;
                }
                else {
                    flags &= ~DECO_UNDERLINE;
                }
                break;
            }
            case TAG_PBO: {
                pbo = f0;
                break;
            }
            case TAG_P: {
                let val = i0;
                if (val < 0)
                    val = 0;
                drawingScale = val;
                break;
            }
            case TAG_Q: {
                wrapStyle = nargs > 0 && i0 >= 0 && i0 <= 3 ? i0 : program.wrapStyle;
                break;
            }
            case TAG_FE: {
                fontEncoding = nargs > 0 ? i0 : styles.encoding[curStyle];
                break;
            }
        }
    }
    out.evtType = evtType;
    out.posX = posX;
    out.posY = posY;
    out.orgX = orgX;
    out.orgY = orgY;
    out.haveOrigin = haveOrigin;
    out.clipX0 = clipX0;
    out.clipY0 = clipY0;
    out.clipX1 = clipX1;
    out.clipY1 = clipY1;
    out.clipMode = clipMode;
    out.clipDrawingTextId = clipDrawingTextId;
    out.clipDrawingScale = clipDrawingScale;
    out.clipDrawingMode = clipDrawingMode;
    out.detectCollisions = detectCollisions;
    out.alignment = alignment;
    out.justify = justify;
    out.wrapStyle = wrapStyle;
    out.fontEncoding = fontEncoding;
    out.fade = fade;
    out.endBorderStyle = borderStyle;
    out.endShadowX = shadowX;
    out.endShadowY = shadowY;
    out.endC3 = c3;
    out.scrollDirection = scrollDirection;
    out.scrollShift = scrollShift;
    out.scrollY0 = scrollY0;
    out.scrollY1 = scrollY1;
    out.explicit = explicit;
    out.styleIndex = curStyle;
    out.glyphCount = glyphCount;
    return glyphCount;
}
