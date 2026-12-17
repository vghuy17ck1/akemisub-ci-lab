// User style override, ported from libass ass_render.c handle_selective_style_overrides and the
// ASS_OVERRIDE_* bits of ass.h. Positioned events keep their own style, so only events without
// \pos, \move, \clip, \iclip, \org, \pbo or \p and without a scroll effect use these styles.
import { AkemiSubError } from '../../errors/akemisub-error.js';
import { DEFAULT_FONT_NAME } from '../../fonts/default-font.js';
import { packStyles } from './pack-styles.js';
export const ASS_OVERRIDE_BIT_STYLE = 1 << 0;
export const ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE = 1 << 1;
export const ASS_OVERRIDE_BIT_FONT_SIZE_FIELDS = 1 << 2;
export const ASS_OVERRIDE_BIT_FONT_NAME = 1 << 3;
export const ASS_OVERRIDE_BIT_COLORS = 1 << 4;
export const ASS_OVERRIDE_BIT_ATTRIBUTES = 1 << 5;
export const ASS_OVERRIDE_BIT_BORDER = 1 << 6;
export const ASS_OVERRIDE_BIT_ALIGNMENT = 1 << 7;
export const ASS_OVERRIDE_BIT_MARGINS = 1 << 8;
export const ASS_OVERRIDE_FULL_STYLE = 1 << 9;
export const ASS_OVERRIDE_BIT_JUSTIFY = 1 << 10;
export const ASS_OVERRIDE_BIT_BLUR = 1 << 11;
const BIT_OF_FLAG = [
    ['style', ASS_OVERRIDE_BIT_STYLE],
    ['selectiveFontScale', ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE],
    ['fontSizeFields', ASS_OVERRIDE_BIT_FONT_SIZE_FIELDS],
    ['fontName', ASS_OVERRIDE_BIT_FONT_NAME],
    ['colors', ASS_OVERRIDE_BIT_COLORS],
    ['attributes', ASS_OVERRIDE_BIT_ATTRIBUTES],
    ['border', ASS_OVERRIDE_BIT_BORDER],
    ['alignment', ASS_OVERRIDE_BIT_ALIGNMENT],
    ['margins', ASS_OVERRIDE_BIT_MARGINS],
    ['fullStyle', ASS_OVERRIDE_FULL_STYLE],
    ['justify', ASS_OVERRIDE_BIT_JUSTIFY],
    ['blur', ASS_OVERRIDE_BIT_BLUR],
];
export function styleOverrideBits(flags) {
    let bits = 0;
    for (const [name, bit] of BIT_OF_FLAG) {
        const value = flags[name];
        if (value !== undefined && typeof value !== 'boolean') {
            throw new AkemiSubError('invalid-argument', `${name} must be a boolean`, {
                details: { [name]: value },
            });
        }
        if (value)
            bits |= bit;
    }
    return bits;
}
function checkNumber(name, value, fallback, integer = false) {
    const v = value ?? fallback;
    if (!Number.isFinite(v) || (integer && !Number.isInteger(v))) {
        throw new AkemiSubError('invalid-argument', `${name} must be a finite ${integer ? 'integer' : 'number'}`, {
            details: { [name]: value },
        });
    }
    return v;
}
/** Fills the fields the caller left out with a plain style and checks the rest. */
export function resolveUserStyle(style) {
    const fontName = style.fontName ?? DEFAULT_FONT_NAME;
    if (typeof fontName !== 'string') {
        throw new AkemiSubError('invalid-argument', 'fontName must be a string', {
            details: { fontName },
        });
    }
    const colour = (name, value, fallback) => {
        const v = checkNumber(name, value, fallback, true);
        if (v < 0 || v > 0xffffffff) {
            throw new AkemiSubError('invalid-argument', `${name} must be a 32 bit color`, {
                details: { [name]: value },
            });
        }
        return v;
    };
    return {
        Name: 'user',
        FontName: fontName,
        FontSize: checkNumber('fontSize', style.fontSize, 18),
        PrimaryColour: colour('primaryColour', style.primaryColour, 0xffffff00),
        SecondaryColour: colour('secondaryColour', style.secondaryColour, 0x00ffff00),
        OutlineColour: colour('outlineColour', style.outlineColour, 0x00000000),
        BackColour: colour('backColour', style.backColour, 0x00000080),
        Bold: checkNumber('bold', style.bold, 0, true),
        Italic: checkNumber('italic', style.italic, 0, true),
        Underline: checkNumber('underline', style.underline, 0, true),
        StrikeOut: checkNumber('strikeOut', style.strikeOut, 0, true),
        ScaleX: checkNumber('scaleX', style.scaleX, 1),
        ScaleY: checkNumber('scaleY', style.scaleY, 1),
        Spacing: checkNumber('spacing', style.spacing, 0),
        Angle: checkNumber('angle', style.angle, 0),
        BorderStyle: checkNumber('borderStyle', style.borderStyle, 1, true),
        Outline: checkNumber('outline', style.outline, 2),
        Shadow: checkNumber('shadow', style.shadow, 3),
        Alignment: checkNumber('alignment', style.alignment, 2, true),
        MarginL: checkNumber('marginL', style.marginL, 20, true),
        MarginR: checkNumber('marginR', style.marginR, 20, true),
        MarginV: checkNumber('marginV', style.marginV, 20, true),
        Encoding: checkNumber('encoding', style.encoding, 1, true),
        treat_fontname_as_pattern: 0,
        Blur: checkNumber('blur', style.blur, 0),
        Justify: checkNumber('justify', style.justify, 0, true),
    };
}
/** handle_selective_style_overrides for one script style on an event that is not positioned. */
function overrideOne(rstyle, user, bits, scale) {
    let requested = bits;
    if (requested & ASS_OVERRIDE_BIT_STYLE) {
        requested |=
            ASS_OVERRIDE_BIT_FONT_NAME |
                ASS_OVERRIDE_BIT_FONT_SIZE_FIELDS |
                ASS_OVERRIDE_BIT_COLORS |
                ASS_OVERRIDE_BIT_BORDER |
                ASS_OVERRIDE_BIT_ATTRIBUTES;
    }
    let out = { ...rstyle };
    if (requested & ASS_OVERRIDE_FULL_STYLE)
        out = { ...user };
    if (requested & ASS_OVERRIDE_BIT_FONT_SIZE_FIELDS) {
        out.FontSize = user.FontSize * scale;
        out.Spacing = user.Spacing * scale;
        out.ScaleX = user.ScaleX;
        out.ScaleY = user.ScaleY;
    }
    if (requested & ASS_OVERRIDE_BIT_FONT_NAME)
        out.FontName = user.FontName;
    if (requested & ASS_OVERRIDE_BIT_COLORS) {
        out.PrimaryColour = user.PrimaryColour;
        out.SecondaryColour = user.SecondaryColour;
        out.OutlineColour = user.OutlineColour;
        out.BackColour = user.BackColour;
    }
    if (requested & ASS_OVERRIDE_BIT_ATTRIBUTES) {
        out.Bold = user.Bold;
        out.Italic = user.Italic;
        out.Underline = user.Underline;
        out.StrikeOut = user.StrikeOut;
    }
    if (requested & ASS_OVERRIDE_BIT_BORDER) {
        out.BorderStyle = user.BorderStyle;
        out.Outline = user.Outline * scale;
        out.Shadow = user.Shadow * scale;
    }
    if (requested & ASS_OVERRIDE_BIT_BLUR)
        out.Blur = user.Blur * scale;
    if (requested & ASS_OVERRIDE_BIT_ALIGNMENT)
        out.Alignment = user.Alignment;
    if (requested & ASS_OVERRIDE_BIT_JUSTIFY)
        out.Justify = user.Justify;
    if (requested & ASS_OVERRIDE_BIT_MARGINS) {
        out.MarginL = user.MarginL;
        out.MarginR = user.MarginR;
        out.MarginV = user.MarginV;
    }
    if (!out.FontName)
        out.FontName = rstyle.FontName;
    return out;
}
/** The style table for events that are not positioned, or null when `bits` change no style. */
export function buildOverrideStyles(program, track, user, bits) {
    if (!(bits & ~ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE))
        return null;
    // the user style is meant for PlayResY 288
    const scale = track.info.resolvedPlayResY / 288;
    const records = [];
    for (let i = 0; i < track.styles.count; i++) {
        records.push(overrideOne(track.styles.getRecord(i), user, bits, scale));
    }
    return packStyles(records, (s) => program.internString(s));
}
/** The styles the event reads: the user override unless the event is positioned. @frameLoop */
export function eventStyles(program, explicit) {
    const override = program.overrideStyles;
    return explicit || !override ? program.styles : override;
}
