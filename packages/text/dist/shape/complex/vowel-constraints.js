// Dotted circle insertion into vowel sequences that look like another vowel. Ported from HarfRust
// harfrust/src/ot/shaper/vowel_constraints.rs (e55117d), generated there from HarfBuzz
// gen-vowel-constraints.py with data from the USE script development spec.
// https://github.com/harfbuzz/harfbuzz/issues/1019
import { tag } from '../../tag.js';
import { BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE, UPROPS_CONTINUATION } from '../buffer.js';
const DOTTED_CIRCLE = 0x25cc;
const TAG_DEVA = tag('Deva');
const TAG_BENG = tag('Beng');
const TAG_GURU = tag('Guru');
const TAG_GUJR = tag('Gujr');
const TAG_ORYA = tag('Orya');
const TAG_TAML = tag('Taml');
const TAG_TELU = tag('Telu');
const TAG_KNDA = tag('Knda');
const TAG_MLYM = tag('Mlym');
const TAG_SINH = tag('Sinh');
const TAG_BRAH = tag('Brah');
const TAG_KHOJ = tag('Khoj');
const TAG_SIND = tag('Sind');
const TAG_TIRH = tag('Tirh');
const TAG_MODI = tag('Modi');
const TAG_TAKR = tag('Takr');
/** Inserts a dotted circle where the vowel `a` is followed by a sign that would form another vowel. */
export function preprocessVowelConstraints(plan, _font, b) {
    if ((b.flags & BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE) !== 0)
        return;
    const script = plan.script;
    if (!hasConstraints(script))
        return;
    b.clearOutput();
    b.idx = 0;
    while (b.idx + 1 < b.len) {
        const a = b.glyph[b.idx];
        const next = b.glyph[b.idx + 1];
        const matched = isConstraint(script, a, next);
        if (script === TAG_DEVA && a === 0x0930 && next === 0x094d && b.idx + 2 < b.len) {
            // Ra, virama, i: the dotted circle goes after the virama.
            if (b.glyph[b.idx + 2] === 0x0907) {
                b.nextGlyph();
                b.nextGlyph();
                outputDottedCircle(b);
            }
        }
        else if (script === TAG_TAML && a === 0x0b85 && next === 0x0bc2) {
            b.nextGlyph();
            outputDottedCircle(b);
        }
        b.nextGlyph();
        if (matched) {
            outputDottedCircle(b);
            b.nextGlyph();
        }
    }
    b.sync();
}
function outputDottedCircle(b) {
    b.outputGlyph(DOTTED_CIRCLE);
    const o = b.outLen - 1;
    b.ovar2[o] = b.ovar2[o] & ~UPROPS_CONTINUATION;
}
function hasConstraints(script) {
    return (script === TAG_DEVA ||
        script === TAG_BENG ||
        script === TAG_GURU ||
        script === TAG_GUJR ||
        script === TAG_ORYA ||
        script === TAG_TAML ||
        script === TAG_TELU ||
        script === TAG_KNDA ||
        script === TAG_MLYM ||
        script === TAG_SINH ||
        script === TAG_BRAH ||
        script === TAG_KHOJ ||
        script === TAG_SIND ||
        script === TAG_TIRH ||
        script === TAG_MODI ||
        script === TAG_TAKR);
}
/** True when `a` followed by `n` is a sequence that needs a dotted circle between them. */
function isConstraint(script, a, n) {
    switch (script) {
        case TAG_DEVA:
            return devanagari(a, n);
        case TAG_BENG:
            return bengali(a, n);
        case TAG_GURU:
            return gurmukhi(a, n);
        case TAG_GUJR:
            return gujarati(a, n);
        case TAG_ORYA:
            return oriya(a, n);
        case TAG_TELU:
            return telugu(a, n);
        case TAG_KNDA:
            return kannada(a, n);
        case TAG_MLYM:
            return malayalam(a, n);
        case TAG_SINH:
            return sinhala(a, n);
        case TAG_BRAH:
            return brahmi(a, n);
        case TAG_KHOJ:
            return khojki(a, n);
        case TAG_SIND:
            return khudawadi(a, n);
        case TAG_TIRH:
            return tirhuta(a, n);
        case TAG_MODI:
            return modi(a, n);
        case TAG_TAKR:
            return takri(a, n);
        default:
            return false;
    }
}
function devanagari(a, n) {
    switch (a) {
        case 0x0905:
            switch (n) {
                case 0x093a:
                case 0x093b:
                case 0x093e:
                case 0x0945:
                case 0x0946:
                case 0x0949:
                case 0x094a:
                case 0x094b:
                case 0x094c:
                case 0x094f:
                case 0x0956:
                case 0x0957:
                    return true;
                default:
                    return false;
            }
        case 0x0906:
            switch (n) {
                case 0x093a:
                case 0x0945:
                case 0x0946:
                case 0x0947:
                case 0x0948:
                    return true;
                default:
                    return false;
            }
        case 0x0909:
            return n === 0x0941;
        case 0x090f:
            switch (n) {
                case 0x0945:
                case 0x0946:
                case 0x0947:
                    return true;
                default:
                    return false;
            }
        default:
            return false;
    }
}
function bengali(a, n) {
    switch (a) {
        case 0x0985:
            return n === 0x09be;
        case 0x098b:
            return n === 0x09c3;
        case 0x098c:
            return n === 0x09e2;
        default:
            return false;
    }
}
function gurmukhi(a, n) {
    switch (a) {
        case 0x0a05:
            return n === 0x0a3e || n === 0x0a48 || n === 0x0a4c;
        case 0x0a72:
            return n === 0x0a3f || n === 0x0a40 || n === 0x0a47;
        case 0x0a73:
            return n === 0x0a41 || n === 0x0a42 || n === 0x0a4b;
        default:
            return false;
    }
}
function gujarati(a, n) {
    switch (a) {
        case 0x0a85:
            switch (n) {
                case 0x0abe:
                case 0x0ac5:
                case 0x0ac7:
                case 0x0ac8:
                case 0x0ac9:
                case 0x0acb:
                case 0x0acc:
                    return true;
                default:
                    return false;
            }
        case 0x0ac5:
            return n === 0x0abe;
        default:
            return false;
    }
}
function oriya(a, n) {
    switch (a) {
        case 0x0b05:
            return n === 0x0b3e;
        case 0x0b0f:
        case 0x0b13:
            return n === 0x0b57;
        default:
            return false;
    }
}
function telugu(a, n) {
    switch (a) {
        case 0x0c12:
            return n === 0x0c4c || n === 0x0c55;
        case 0x0c3f:
        case 0x0c46:
        case 0x0c4a:
            return n === 0x0c55;
        default:
            return false;
    }
}
function kannada(a, n) {
    switch (a) {
        case 0x0c89:
        case 0x0c8b:
            return n === 0x0cbe;
        case 0x0c92:
            return n === 0x0ccc;
        default:
            return false;
    }
}
function malayalam(a, n) {
    switch (a) {
        case 0x0d07:
        case 0x0d09:
            return n === 0x0d57;
        case 0x0d0e:
            return n === 0x0d46;
        case 0x0d12:
            return n === 0x0d3e || n === 0x0d57;
        default:
            return false;
    }
}
function sinhala(a, n) {
    switch (a) {
        case 0x0d85:
            return n === 0x0dcf || n === 0x0dd0 || n === 0x0dd1;
        case 0x0d8b:
        case 0x0d8f:
        case 0x0d94:
            return n === 0x0ddf;
        case 0x0d8d:
            return n === 0x0dd8;
        case 0x0d91:
            switch (n) {
                case 0x0dca:
                case 0x0dd9:
                case 0x0dda:
                case 0x0ddc:
                case 0x0ddd:
                case 0x0dde:
                    return true;
                default:
                    return false;
            }
        default:
            return false;
    }
}
function brahmi(a, n) {
    switch (a) {
        case 0x11005:
            return n === 0x11038;
        case 0x1100b:
            return n === 0x1103e;
        case 0x1100f:
            return n === 0x11042;
        default:
            return false;
    }
}
function khojki(a, n) {
    switch (a) {
        case 0x11200:
            return n === 0x1122c || n === 0x11231 || n === 0x11233;
        case 0x11206:
            return n === 0x1122c;
        case 0x1122c:
            return n === 0x11230 || n === 0x11231;
        case 0x11240:
            return n === 0x1122e;
        default:
            return false;
    }
}
function khudawadi(a, n) {
    if (a !== 0x112b0)
        return false;
    switch (n) {
        case 0x112e0:
        case 0x112e5:
        case 0x112e6:
        case 0x112e7:
        case 0x112e8:
            return true;
        default:
            return false;
    }
}
function tirhuta(a, n) {
    switch (a) {
        case 0x11481:
            return n === 0x114b0;
        case 0x1148b:
        case 0x1148d:
            return n === 0x114ba;
        case 0x114aa:
            return n === 0x114b5 || n === 0x114b6;
        default:
            return false;
    }
}
function modi(a, n) {
    if (a !== 0x11600 && a !== 0x11601)
        return false;
    return n === 0x11639 || n === 0x1163a;
}
function takri(a, n) {
    switch (a) {
        case 0x11680:
            return n === 0x116ad || n === 0x116b4 || n === 0x116b5;
        case 0x11686:
            return n === 0x116b2;
        default:
            return false;
    }
}
