// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional check for mojibake control bytes
const RE_CONTROL_OR_REPLACEMENT = /[\u0000-\u001f\u007f-\u009f\ufffd]/;
const RE_QUESTION_RUN = /\?{2,}/;
const RE_LATIN1_RUN = /[\u00c0-\u00ff]{3,}/;
const RE_MIXED_CASE_LATIN1 = /[a-z\u00df-\u00ff][\u00c0-\u00de]/;
const RE_UPPER_LATIN1_PUNCT = /[\u00c0-\u00de][[`{}]/;
const RE_MAC_SYMBOL = /[A-Za-z\u00c0-\u00ff][\u20ac\u2020\u2021\u2030\u2039\u203a\u00b1\u00b6\u2022\u2260\u221e\u2264\u2265\u2202\u2211\u220f\u222b\u221a\u2248\u2206\u25ca\uf8ff]/;
const RE_UTF8_AS_LATIN1 = /\u00c3[\u0080-\u00bf]|\u00c2[\u0080-\u00bf]/;
export function isMojibakeName(name) {
    return (RE_CONTROL_OR_REPLACEMENT.test(name) ||
        RE_QUESTION_RUN.test(name) ||
        RE_LATIN1_RUN.test(name) ||
        RE_MIXED_CASE_LATIN1.test(name) ||
        RE_UPPER_LATIN1_PUNCT.test(name) ||
        RE_MAC_SYMBOL.test(name) ||
        RE_UTF8_AS_LATIN1.test(name));
}
export function findMojibakeNames(names) {
    const out = [];
    for (const name of names) {
        if (isMojibakeName(name) && !out.includes(name))
            out.push(name);
    }
    return out;
}
function asciiLower(name) {
    const end = name.indexOf('\0');
    const s = end < 0 ? name : name.slice(0, end);
    return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x20));
}
export function collectDuplicates(faces) {
    const byHash = new Map();
    const bySelection = new Map();
    for (const face of faces) {
        const ref = {
            url: face.url,
            faceIndex: face.faceIndex,
            sha256: face.sha256,
        };
        const hashKey = `${face.sha256}#${face.faceIndex}`;
        const hashList = byHash.get(hashKey);
        if (hashList)
            hashList.push(ref);
        else
            byHash.set(hashKey, [ref]);
        const seenKeys = new Set();
        for (const family of face.families) {
            const selKey = `${asciiLower(family)}|${face.weight}|${face.italic ? 1 : 0}|${face.bold ? 1 : 0}`;
            if (seenKeys.has(selKey))
                continue;
            seenKeys.add(selKey);
            const selList = bySelection.get(selKey);
            if (selList)
                selList.push(ref);
            else
                bySelection.set(selKey, [ref]);
        }
    }
    const out = [];
    for (const [key, list] of byHash) {
        if (list.length > 1) {
            out.push({ reason: 'sha256', key: key.split('#')[0] ?? key, faces: list });
        }
    }
    for (const [key, list] of bySelection) {
        if (list.length <= 1)
            continue;
        const distinctContents = new Set(list.map((r) => `${r.sha256}#${r.faceIndex}`));
        if (distinctContents.size > 1) {
            out.push({ reason: 'selection', key, faces: list });
        }
    }
    return out;
}
export function formatReportSummary(report, stats) {
    const lines = [];
    if (stats) {
        const parts = [`faces: ${stats.faceCount}`, `shards: ${stats.shardCount}`];
        if (stats.indexedFiles !== undefined)
            parts.push(`indexed files: ${stats.indexedFiles}`);
        if (stats.reusedFiles !== undefined && stats.reusedFiles > 0) {
            parts.push(`reused files: ${stats.reusedFiles}`);
        }
        lines.push(parts.join(', '));
    }
    lines.push(`report: ${report.mojibake.length} mojibake, ${report.missingMicrosoftNames.length} missing MS names, ${report.duplicates.length} duplicate groups, ${report.unhinted.length} unhinted faces, ${report.skippedFaces.length} skipped faces`);
    return lines.join('\n');
}
