import { assBswap32, mystrtoi32, numpad2align } from '../numbers.js';
import { PARSED_A } from './state.js';
export { assBswap32, numpad2align };
// Ported from libass/ass_parse.c:dtoi32 (lines 121-126).
/** @frameLoop */
export function dtoi32(val) {
    if (Number.isNaN(val) || val <= -2147483648 || val >= 2147483648) {
        return -2147483648;
    }
    return val | 0;
}
// Ported from libass/ass_parse.c:calc_anim (lines 128-131).
/** @frameLoop */
export function calcAnim(newVal, oldVal, pwr) {
    return (1 - pwr) * oldVal + newVal * pwr;
}
// Ported from libass/ass_parse.c:calc_anim_int32 (lines 133-136).
/** @frameLoop */
export function calcAnimInt32(newVal, oldVal, pwr) {
    return dtoi32(calcAnim(newVal >>> 0, oldVal >>> 0, pwr));
}
// Ported from libass/ass_parse.c:change_color (lines 142-152).
/** @frameLoop */
export function changeColor(oldColor, newColor, pwr) {
    const co = assBswap32(oldColor);
    const cn = assBswap32(newColor);
    const cc = ((calcAnimInt32((cn & 0xff0000) >>> 0, (co & 0xff0000) >>> 0, pwr) & 0xff0000) |
        (calcAnimInt32((cn & 0x00ff00) >>> 0, (co & 0x00ff00) >>> 0, pwr) & 0x00ff00) |
        (calcAnimInt32((cn & 0x0000ff) >>> 0, (co & 0x0000ff) >>> 0, pwr) & 0x0000ff)) >>>
        0;
    return (assBswap32(cc & 0xffffff) | (oldColor & 0xff)) >>> 0;
}
// Ported from libass/ass_parse.c:change_alpha (lines 155-158).
/** @frameLoop */
export function changeAlpha(oldColor, newAlpha, pwr) {
    return (((oldColor & 0xffffff00) | (calcAnimInt32(newAlpha >>> 0, oldColor & 0xff, pwr) & 0xff)) >>> 0);
}
// libass/ass_parse.c ass_apply_fade with mult_alpha. VSFilter applies only a positive fade.
/** @frameLoop */
export function applyFade(color, fade) {
    if (fade <= 0)
        return color;
    const a = color & 0xff;
    return changeAlpha(color, a - Math.trunc((a * fade + 0x7f) / 0xff) + fade, 1);
}
// Ported from libass/ass_parse.c:interpolate_alpha (lines 184-208).
/** @frameLoop */
export function interpolateAlpha(now, t1, t2, t3, t4, a1, a2, a3) {
    if (now < t1) {
        return a1 | 0;
    }
    if (now < t2) {
        const cf = ((now - t1) | 0) / ((t2 - t1) | 0);
        return dtoi32(a1 * (1 - cf) + a2 * cf);
    }
    if (now < t3) {
        return a2 | 0;
    }
    if (now < t4) {
        const cf = ((now - t3) | 0) / ((t4 - t3) | 0);
        return dtoi32(a2 * (1 - cf) + a3 * cf);
    }
    return a3 | 0;
}
// Ported from libass/ass_parse.c:parse_alpha_tag (lines 231-240).
export function parseAlphaTag(str, start = 0) {
    let p = start;
    while (p < str.length) {
        const ch = str.charCodeAt(p);
        if (ch !== 0x26 /* '&' */ && ch !== 0x48 /* 'H' */)
            break;
        p++;
    }
    return mystrtoi32(str, p, 16).value;
}
// Ported from libass/ass_parse.c:parse_color_tag (lines 242-251).
export function parseColorTag(str, start = 0) {
    let p = start;
    while (p < str.length) {
        const ch = str.charCodeAt(p);
        if (ch !== 0x26 /* '&' */ && ch !== 0x48 /* 'H' */)
            break;
        p++;
    }
    const color = mystrtoi32(str, p, 16).value;
    return assBswap32(color >>> 0);
}
// Ported from libass/ass_parse.c:ass_update_font (lines 83-115).
/** @frameLoop */
export function computeFontBold(bold) {
    let val = bold >>> 0;
    if (val === 1 || val === 0xffffffff) {
        val = 700;
    }
    else if (val === 0) {
        val = 400;
    }
    return val >>> 0;
}
/** @frameLoop */
export function computeFontItalic(italic) {
    let val = italic >>> 0;
    if (val === 1) {
        val = 100;
    }
    else if (val === 0) {
        val = 0;
    }
    return val >>> 0;
}
// Ported from libass/ass_parse.c:lookup_style_strict (lines 261-273).
export function lookupStyleStrict(styles, name, strings) {
    if ('count' in styles) {
        for (let i = styles.count - 1; i >= 0; i--) {
            const styleName = strings
                ? strings.get(styles.nameId[i])
                : styles.getRecord(i).Name;
            if (styleName === name) {
                return i;
            }
        }
        return -1;
    }
    for (let i = styles.length - 1; i >= 0; i--) {
        const style = styles[i];
        if (style.Name === name) {
            return i;
        }
    }
    return -1;
}
function matchLiteralAt(str, pos, end, lit) {
    if (pos + lit.length > end)
        return false;
    for (let i = 0; i < lit.length; i++) {
        if (str.charCodeAt(pos + i) !== lit.charCodeAt(i))
            return false;
    }
    return true;
}
// Ported from libass/ass_parse.c:ass_event_has_hard_overrides (lines 1156-1181).
export function assEventHasHardOverrides(text, end = text.length) {
    let i = 0;
    while (i < end) {
        const c = text.charCodeAt(i);
        if (c === 0)
            break;
        if (c === 0x5c /* '\\' */ && i + 1 < end && text.charCodeAt(i + 1) !== 0) {
            i += 2;
        }
        else if (c === 0x7b /* '{' */) {
            i++;
            while (i < end) {
                const bc = text.charCodeAt(i);
                if (bc === 0 || bc === 0x7d /* '}' */)
                    break;
                if (bc === 0x5c /* '\\' */) {
                    const p = i + 1;
                    if (matchLiteralAt(text, p, end, 'pos') ||
                        matchLiteralAt(text, p, end, 'move') ||
                        matchLiteralAt(text, p, end, 'clip') ||
                        matchLiteralAt(text, p, end, 'iclip') ||
                        matchLiteralAt(text, p, end, 'org') ||
                        matchLiteralAt(text, p, end, 'pbo') ||
                        matchLiteralAt(text, p, end, 'p')) {
                        return 1;
                    }
                }
                i++;
            }
        }
        else {
            i++;
        }
    }
    return 0;
}
export function cAtoi(str, start, end = str.length) {
    let p = start;
    while (p < end) {
        const c = str.charCodeAt(p);
        if (c === 0x20 || (c >= 0x09 && c <= 0x0d)) {
            p++;
        }
        else {
            break;
        }
    }
    let sign = 1;
    if (p < end) {
        const c = str.charCodeAt(p);
        if (c === 0x2d /* '-' */) {
            sign = -1;
            p++;
        }
        else if (c === 0x2b /* '+' */) {
            p++;
        }
    }
    let acc = 0;
    while (p < end) {
        const d = str.charCodeAt(p) - 0x30;
        if (d < 0 || d > 9)
            break;
        acc = (Math.imul(acc, 10) + d) | 0;
        p++;
    }
    return sign < 0 ? -acc | 0 : acc | 0;
}
export { PARSED_A };
