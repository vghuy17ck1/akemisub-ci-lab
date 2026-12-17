// Scripts a fallback glyph can belong to, with a few sample code points per script.
// A face that has the samples covers the script better than one that has only the glyph.
const SCRIPTS = [
    {
        name: 'Han',
        ranges: [
            [0x3400, 0x4dbf],
            [0x4e00, 0x9fff],
            [0xf900, 0xfaff],
            [0x20000, 0x2ffff],
        ],
        probes: [0x4e00, 0x4e2d, 0x4eba, 0x65e5, 0x672c, 0x6f22, 0x8a9e, 0x9f8d],
    },
    { name: 'Hiragana', ranges: [[0x3041, 0x309f]], probes: [0x3042, 0x3093, 0x304b, 0x3071] },
    {
        name: 'Katakana',
        ranges: [
            [0x30a0, 0x30ff],
            [0x31f0, 0x31ff],
        ],
        probes: [0x30a2, 0x30f3, 0x30ab, 0x30d1],
    },
    {
        name: 'Hangul',
        ranges: [
            [0x1100, 0x11ff],
            [0x3130, 0x318f],
            [0xac00, 0xd7af],
        ],
        probes: [0xac00, 0xd55c, 0xae00, 0xc704],
    },
    { name: 'Cyrillic', ranges: [[0x400, 0x52f]], probes: [0x410, 0x44f, 0x401] },
    { name: 'Greek', ranges: [[0x370, 0x3ff]], probes: [0x391, 0x3c9, 0x3b1] },
    { name: 'Arabic', ranges: [[0x600, 0x6ff]], probes: [0x627, 0x628, 0x645, 0x64a] },
    { name: 'Hebrew', ranges: [[0x590, 0x5ff]], probes: [0x5d0, 0x5d1, 0x5ea] },
    { name: 'Thai', ranges: [[0xe01, 0xe5b]], probes: [0xe01, 0xe2d, 0xe32] },
    { name: 'Devanagari', ranges: [[0x900, 0x97f]], probes: [0x905, 0x915, 0x93e] },
];
export const SCRIPT_NAMES = SCRIPTS.map((s) => s.name);
/** The script of a code point, or undefined when it is in none of the listed scripts. */
export function scriptOf(codepoint) {
    for (const script of SCRIPTS) {
        for (const [from, to] of script.ranges)
            if (codepoint >= from && codepoint <= to)
                return script;
    }
    return undefined;
}
