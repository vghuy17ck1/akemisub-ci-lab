import { computeFontBold, computeFontItalic } from './math.js';
import { DECO_STRIKETHROUGH, DECO_UNDERLINE } from './state.js';
export function packStyles(records, internString) {
    const n = records.length;
    const packed = {
        count: n,
        primaryColour: new Uint32Array(n),
        secondaryColour: new Uint32Array(n),
        outlineColour: new Uint32Array(n),
        backColour: new Uint32Array(n),
        flags: new Int32Array(n),
        underline: new Int32Array(n),
        strikeOut: new Int32Array(n),
        fontSize: new Float64Array(n),
        fontFamilyId: new Int32Array(n),
        fontVertical: new Uint8Array(n),
        bold: new Int32Array(n),
        italic: new Int32Array(n),
        fontBold: new Uint32Array(n),
        fontItalic: new Uint32Array(n),
        borderStyle: new Int32Array(n),
        outline: new Float64Array(n),
        scaleX: new Float64Array(n),
        scaleY: new Float64Array(n),
        spacing: new Float64Array(n),
        blur: new Float64Array(n),
        shadow: new Float64Array(n),
        angle: new Float64Array(n),
        encoding: new Int32Array(n),
        alignment: new Int32Array(n),
        justify: new Int32Array(n),
        marginL: new Int32Array(n),
        marginR: new Int32Array(n),
        marginV: new Int32Array(n),
    };
    for (let i = 0; i < n; i++) {
        const s = records[i];
        packed.primaryColour[i] = s.PrimaryColour >>> 0;
        packed.secondaryColour[i] = s.SecondaryColour >>> 0;
        packed.outlineColour[i] = s.OutlineColour >>> 0;
        packed.backColour[i] = s.BackColour >>> 0;
        packed.underline[i] = s.Underline | 0;
        packed.strikeOut[i] = s.StrikeOut | 0;
        packed.flags[i] = (s.Underline ? DECO_UNDERLINE : 0) | (s.StrikeOut ? DECO_STRIKETHROUGH : 0);
        packed.fontSize[i] = s.FontSize;
        if (s.FontName.length > 0 && s.FontName.charCodeAt(0) === 0x40 /* '@' */) {
            packed.fontVertical[i] = 1;
            packed.fontFamilyId[i] = internString(s.FontName.slice(1));
        }
        else {
            packed.fontVertical[i] = 0;
            packed.fontFamilyId[i] = internString(s.FontName);
        }
        packed.bold[i] = s.Bold | 0;
        packed.italic[i] = s.Italic | 0;
        packed.fontBold[i] = computeFontBold(s.Bold);
        packed.fontItalic[i] = computeFontItalic(s.Italic);
        packed.borderStyle[i] = s.BorderStyle | 0;
        packed.outline[i] = s.Outline;
        packed.scaleX[i] = s.ScaleX;
        packed.scaleY[i] = s.ScaleY;
        packed.spacing[i] = s.Spacing;
        packed.blur[i] = s.Blur;
        packed.shadow[i] = s.Shadow;
        packed.angle[i] = s.Angle;
        packed.encoding[i] = s.Encoding | 0;
        packed.alignment[i] = s.Alignment | 0;
        packed.justify[i] = s.Justify | 0;
        packed.marginL[i] = s.MarginL | 0;
        packed.marginR[i] = s.MarginR | 0;
        packed.marginV[i] = s.MarginV | 0;
    }
    return packed;
}
