import { readFontClass } from './font-class.js';
export const STYLE_ITALIC = 1;
export const STYLE_BOLD = 2;
const NAME_FAMILY = 1;
const NAME_FULL = 4;
const NAME_POSTSCRIPT = 6;
const NAME_TYPOGRAPHIC_FAMILY = 16;
// libass decodes names into a 1024-byte buffer and stops when fewer than 5 bytes are left.
const NAME_BUFFER = 1024;
const MAX_NAMES = 100;
/** libass get_font_info, or undefined when libass skips the face (no outlines or no family name). */
export function readFontInfo(face) {
    if (!isScalable(face))
        return undefined;
    const names = face.names();
    const families = [];
    const fullNames = [];
    for (const r of names) {
        if (r.platformId !== 3)
            continue;
        if (r.nameId === NAME_FULL && fullNames.length < MAX_NAMES)
            fullNames.push(libassName(r.bytes));
        if (r.nameId === NAME_FAMILY && families.length < MAX_NAMES)
            families.push(libassName(r.bytes));
    }
    if (families.length === 0) {
        const family = freetypeFamilyName(names);
        if (family === undefined)
            return undefined;
        families.push(family);
    }
    return {
        families,
        fullNames,
        postScriptName: postScriptName(face),
        isPostScript: isPostScript(face),
        weight: libassWeight(face),
        styleFlags: libassStyleFlags(face),
        fontClass: readFontClass(face.os2),
        codePages: face.os2?.ulCodePageRange[0] ?? 0,
    };
}
/** FT_FACE_FLAG_SCALABLE for sfnt faces. */
export function isScalable(face) {
    // FreeType ignores outlines when an sbix table is present (checked against the oracle).
    if (face.hasTable('sbix'))
        return false;
    return face.hasTable('glyf') || face.outlineFormat !== 'none';
}
// FreeType's TrueType driver rejects 'OTTO' fonts, and the CFF driver takes them; it also takes
// TrueType-flavoured fonts that have CFF but no glyf/loca. Only the CFF driver has PS font info.
function isPostScript(face) {
    if (!face.hasTable('CFF '))
        return false;
    if (face.sfntVersion === 0x4f54544f)
        return true;
    return !(face.hasTable('glyf') && face.hasTable('loca'));
}
/** ass_face_get_weight. */
export function libassWeight(face) {
    const weight = face.os2?.usWeightClass ?? 0;
    switch (weight) {
        case 0:
            return libassStyleFlags(face) & STYLE_BOLD ? 700 : 400;
        case 1:
            return 100;
        case 2:
            return 200;
        case 3:
            return 300;
        case 4:
            return 350;
        case 5:
            return 400;
        case 6:
            return 600;
        case 7:
            return 700;
        case 8:
            return 800;
        case 9:
            return 900;
        default:
            return weight;
    }
}
/** ass_face_get_style_flags: OS/2 fsSelection, else FreeType's flags from head.macStyle. */
export function libassStyleFlags(face) {
    const os2 = face.os2;
    const bits = os2 ? os2.fsSelection : face.head.macStyle;
    const italic = os2 ? bits & 1 : bits & 2;
    const bold = os2 ? bits & 0x20 : bits & 1;
    return (italic ? STYLE_ITALIC : 0) | (bold ? STYLE_BOLD : 0);
}
/**
 * ass_utf16be_to_utf8 into libass's 1024-byte buffer: unpaired surrogates become U+FFFD and the
 * name ends at the first U+0000.
 */
export function libassName(bytes) {
    let out = '';
    let room = NAME_BUFFER;
    let i = 0;
    while (i < bytes.length) {
        let cp;
        if (bytes.length - i < 2) {
            cp = 0xfffd;
            i = bytes.length;
        }
        else {
            cp = (bytes[i] << 8) | bytes[i + 1];
            i += 2;
            if (cp >= 0xd800 && cp <= 0xdbff) {
                if (bytes.length - i < 2) {
                    cp = 0xfffd;
                    i = bytes.length;
                }
                else {
                    const low = (bytes[i] << 8) | bytes[i + 1];
                    if (low < 0xdc00 || low > 0xdfff)
                        cp = 0xfffd;
                    else {
                        i += 2;
                        cp = 0x10000 + ((cp - 0xd800) << 10) + (low - 0xdc00);
                    }
                }
            }
            else if (cp >= 0xdc00 && cp <= 0xdfff) {
                cp = 0xfffd;
            }
        }
        if (room < 5)
            break;
        if (cp === 0)
            break;
        out += String.fromCodePoint(cp);
        room -= cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    }
    return out;
}
/** FT_Get_Postscript_Name for a face without variations (sfnt_get_ps_name). */
export function postScriptName(face) {
    let win;
    let apple;
    for (const r of face.names()) {
        if (r.nameId !== NAME_POSTSCRIPT || r.bytes.length === 0)
            continue;
        if (r.platformId === 3 && (r.encodingId === 0 || r.encodingId === 1)) {
            if (r.languageId === 0x409 || !win)
                win = r;
        }
        if (r.platformId === 1 && r.encodingId === 0) {
            if (r.languageId === 0 || !apple)
                apple = r;
        }
    }
    let name;
    if (win) {
        const b = win.bytes;
        let s = '';
        for (let i = 0; i + 1 < b.length; i += 2) {
            if (b[i] === 0 && isPostScriptChar(b[i + 1]))
                s += String.fromCharCode(b[i + 1]);
        }
        name = s || undefined;
    }
    if (name === undefined && apple) {
        let s = '';
        for (const c of apple.bytes)
            if (isPostScriptChar(c))
                s += String.fromCharCode(c);
        name = s || undefined;
    }
    return name;
}
// sfnt_is_postscript: printable ASCII without whitespace and PostScript delimiters.
function isPostScriptChar(c) {
    if (c < 33 || c > 126)
        return false;
    switch (c) {
        case 0x28: // (
        case 0x29: // )
        case 0x5b: // [
        case 0x5d: // ]
        case 0x7b: // {
        case 0x7d: // }
        case 0x3c: // <
        case 0x3e: // >
        case 0x2f: // /
        case 0x25: // %
            return false;
        default:
            return true;
    }
}
/** FreeType's face->family_name: typographic family, else family, through tt_face_get_name. */
function freetypeFamilyName(names) {
    return freetypeName(names, NAME_TYPOGRAPHIC_FAMILY) ?? freetypeName(names, NAME_FAMILY);
}
// tt_face_get_name: an English Microsoft record, else Apple, else Unicode, as 7-bit ASCII.
function freetypeName(names, nameId) {
    let unicode;
    let appleRoman;
    let appleEnglish;
    let win;
    let isEnglish = false;
    for (const r of names) {
        if (r.nameId !== nameId || r.bytes.length === 0)
            continue;
        switch (r.platformId) {
            case 0:
            case 2:
                unicode = r;
                break;
            case 1:
                if (r.languageId === 0)
                    appleEnglish = r;
                else if (r.encodingId === 0)
                    appleRoman = r;
                break;
            case 3:
                if (!win || (r.languageId & 0x3ff) === 0x009) {
                    if (r.encodingId === 0 || r.encodingId === 1 || r.encodingId === 10) {
                        isEnglish = (r.languageId & 0x3ff) === 0x009;
                        win = r;
                    }
                }
                break;
        }
    }
    const apple = appleEnglish ?? appleRoman;
    if (win && !(apple && !isEnglish))
        return asciiFromUtf16(win.bytes);
    if (apple)
        return asciiFromBytes(apple.bytes);
    if (unicode)
        return asciiFromUtf16(unicode.bytes);
    return undefined;
}
// tt_name_ascii_from_utf16 and tt_name_ascii_from_other: stop at 0, '?' outside 32..127.
function asciiFromUtf16(b) {
    let s = '';
    for (let i = 0; i + 1 < b.length; i += 2) {
        const c = (b[i] << 8) | b[i + 1];
        if (c === 0)
            break;
        s += c < 32 || c > 127 ? '?' : String.fromCharCode(c);
    }
    return s;
}
function asciiFromBytes(b) {
    let s = '';
    for (const c of b) {
        if (c === 0)
            break;
        s += c < 32 || c > 127 ? '?' : String.fromCharCode(c);
    }
    return s;
}
/**
 * Subtable index libass selects with ass_charmap_magic: the first Microsoft UCS-4 subtable, else
 * the first Microsoft BMP one, else the first Microsoft one, else FreeType's default, else the
 * first subtable. -1 when the face has no cmap.
 */
export function libassCharmap(face) {
    const subtables = face.cmap.subtables;
    let ms = -1;
    let msUnicode = -1;
    for (let i = 0; i < subtables.length; i++) {
        const s = subtables[i];
        if (s.platformId !== 3)
            continue;
        if (s.encodingId === 10)
            return i;
        if (s.encodingId === 1) {
            if (msUnicode < 0)
                msUnicode = ms = i;
        }
        else if (ms < 0) {
            ms = i;
        }
    }
    if (ms >= 0)
        return ms;
    if (face.cmap.unicodeIndex >= 0)
        return face.cmap.unicodeIndex;
    return subtables.length > 0 ? 0 : -1;
}
