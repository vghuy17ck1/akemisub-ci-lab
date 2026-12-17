export const TAG_XBORD = 1;
export const TAG_YBORD = 2;
export const TAG_XSHAD = 3;
export const TAG_YSHAD = 4;
export const TAG_FAX = 5;
export const TAG_FAY = 6;
export const TAG_ICLIP = 7;
export const TAG_BLUR = 8;
export const TAG_FSCX = 9;
export const TAG_FSCY = 10;
export const TAG_FSC = 11;
export const TAG_FSP = 12;
export const TAG_FS = 13;
export const TAG_BORD = 14;
export const TAG_MOVE = 15;
export const TAG_FRX = 16;
export const TAG_FRY = 17;
export const TAG_FRZ = 18;
export const TAG_FN = 19;
export const TAG_ALPHA = 20;
export const TAG_AN = 21;
export const TAG_A = 22;
export const TAG_POS = 23;
export const TAG_FADE = 24;
export const TAG_ORG = 25;
export const TAG_T = 26;
export const TAG_CLIP = 27;
export const TAG_C = 28;
export const TAG_2C = 29;
export const TAG_3C = 30;
export const TAG_4C = 31;
export const TAG_1A = 32;
export const TAG_2A = 33;
export const TAG_3A = 34;
export const TAG_4A = 35;
export const TAG_R = 36;
export const TAG_BE = 37;
export const TAG_B = 38;
export const TAG_I = 39;
export const TAG_KT = 40;
export const TAG_KF = 41;
export const TAG_KO = 42;
export const TAG_K = 43;
export const TAG_SHAD = 44;
export const TAG_S = 45;
export const TAG_U = 46;
export const TAG_PBO = 47;
export const TAG_P = 48;
export const TAG_Q = 49;
export const TAG_FE = 50;
export const OP_GLYPH = 100;
export const OP_DRAWING = 101;
export const OP_RESET_PWR = 102;
// Ported in exact prefix order from libass/ass_parse.c:ass_parse_tags (lines 355-917).
export const ASS_TAG_TABLE = [
    { name: 'xbord', id: TAG_XBORD, complex: false },
    { name: 'ybord', id: TAG_YBORD, complex: false },
    { name: 'xshad', id: TAG_XSHAD, complex: false },
    { name: 'yshad', id: TAG_YSHAD, complex: false },
    { name: 'fax', id: TAG_FAX, complex: false },
    { name: 'fay', id: TAG_FAY, complex: false },
    { name: 'iclip', id: TAG_ICLIP, complex: true },
    { name: 'blur', id: TAG_BLUR, complex: false },
    { name: 'fscx', id: TAG_FSCX, complex: false },
    { name: 'fscy', id: TAG_FSCY, complex: false },
    { name: 'fsc', id: TAG_FSC, complex: false },
    { name: 'fsp', id: TAG_FSP, complex: false },
    { name: 'fs', id: TAG_FS, complex: false },
    { name: 'bord', id: TAG_BORD, complex: false },
    { name: 'move', id: TAG_MOVE, complex: true },
    { name: 'frx', id: TAG_FRX, complex: false },
    { name: 'fry', id: TAG_FRY, complex: false },
    { name: 'frz', id: TAG_FRZ, complex: false },
    { name: 'fr', id: TAG_FRZ, complex: false },
    { name: 'fn', id: TAG_FN, complex: false },
    { name: 'alpha', id: TAG_ALPHA, complex: false },
    { name: 'an', id: TAG_AN, complex: false },
    { name: 'a', id: TAG_A, complex: false },
    { name: 'pos', id: TAG_POS, complex: true },
    { name: 'fade', id: TAG_FADE, complex: true },
    { name: 'fad', id: TAG_FADE, complex: true },
    { name: 'org', id: TAG_ORG, complex: true },
    { name: 't', id: TAG_T, complex: true },
    { name: 'clip', id: TAG_CLIP, complex: true },
    { name: 'c', id: TAG_C, complex: false },
    { name: '1c', id: TAG_C, complex: false },
    { name: '2c', id: TAG_2C, complex: false },
    { name: '3c', id: TAG_3C, complex: false },
    { name: '4c', id: TAG_4C, complex: false },
    { name: '1a', id: TAG_1A, complex: false },
    { name: '2a', id: TAG_2A, complex: false },
    { name: '3a', id: TAG_3A, complex: false },
    { name: '4a', id: TAG_4A, complex: false },
    { name: 'r', id: TAG_R, complex: false },
    { name: 'be', id: TAG_BE, complex: false },
    { name: 'b', id: TAG_B, complex: false },
    { name: 'i', id: TAG_I, complex: false },
    { name: 'kt', id: TAG_KT, complex: false },
    { name: 'kf', id: TAG_KF, complex: false },
    { name: 'K', id: TAG_KF, complex: false },
    { name: 'ko', id: TAG_KO, complex: false },
    { name: 'k', id: TAG_K, complex: false },
    { name: 'shad', id: TAG_SHAD, complex: false },
    { name: 's', id: TAG_S, complex: false },
    { name: 'u', id: TAG_U, complex: false },
    { name: 'pbo', id: TAG_PBO, complex: false },
    { name: 'p', id: TAG_P, complex: false },
    { name: 'q', id: TAG_Q, complex: false },
    { name: 'fe', id: TAG_FE, complex: false },
];
// The table entries by their first character, in table order, so a lookup tries only the tags that
// can match. The first entry that matches wins, as in the full table.
const TAGS_BY_FIRST_CHAR = [];
for (let i = 0; i < 128; i++)
    TAGS_BY_FIRST_CHAR.push([]);
for (const entry of ASS_TAG_TABLE)
    TAGS_BY_FIRST_CHAR[entry.name.charCodeAt(0)].push(entry);
// Reused by every call: the caller reads it before the next lookup
const match = { entry: ASS_TAG_TABLE[0], afterName: 0 };
export function matchAssTag(text, pos, nameEnd) {
    if (pos >= nameEnd)
        return undefined;
    const first = text.charCodeAt(pos);
    if (first >= 128)
        return undefined;
    const candidates = TAGS_BY_FIRST_CHAR[first];
    for (let i = 0; i < candidates.length; i++) {
        const entry = candidates[i];
        const name = entry.name;
        if (pos + name.length > nameEnd)
            continue;
        let same = true;
        for (let k = 1; k < name.length; k++) {
            if (text.charCodeAt(pos + k) !== name.charCodeAt(k)) {
                same = false;
                break;
            }
        }
        if (same) {
            match.entry = entry;
            match.afterName = pos + name.length;
            return match;
        }
    }
    return undefined;
}
