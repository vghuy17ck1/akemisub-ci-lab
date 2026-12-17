import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AkemiSubError, FONT_COVERAGE_FORMAT, FONT_INDEX_FORMAT, FONT_INDEX_VERSION, parseCoverageShard, parseFontIndex, } from '@akemisub/core';
import { encodeUrlPath, joinBaseUrl, writeShardsAndIndex, } from './output.js';
import { collectDuplicates, findMojibakeNames } from './report.js';
import { coverageShardPath } from './shards.js';
const VALID_FORMATS = new Set(['woff2', 'ttf', 'otf', 'ttc', 'woff']);
export function guessSubFamilyStyle(subFamily) {
    const s = subFamily.trim();
    const italic = /italic|oblique|\bita\b|medita|mediumita|kursiv|slanted/i.test(s);
    let weight = 400;
    const wMatch = /\bw([1-9])\b/i.exec(s);
    if (/extra[\s_-]?light|ultra[\s_-]?light|\bxlight\b/i.test(s))
        weight = 200;
    else if (/\b(?:thin|hairline)\b/i.test(s))
        weight = 100;
    else if (/light/i.test(s))
        weight = 300;
    else if (/extra[\s_-]?bold|ultra[\s_-]?bold/i.test(s))
        weight = 800;
    else if (/(?:demi|semi)[\s_-]?bold|\bsembd\b|\bdemi(?=$|oblique|italic|roman|\s)/i.test(s)) {
        weight = 600;
    }
    else if (/\b(?:black|heavy)\b|condensedheavy/i.test(s))
        weight = 900;
    else if (wMatch)
        weight = Number(wMatch[1]) * 100;
    else if (/bold/i.test(s))
        weight = 700;
    else if (/\bmed(?:ium)?(?=\b|ita)/i.test(s))
        weight = 500;
    return { weight, bold: weight >= 700, italic };
}
function pickFormatAndPath(pathObj, at) {
    if (typeof pathObj !== 'object' || pathObj === null) {
        throw new AkemiSubError('font-index-invalid', `${at}: path must be an object`);
    }
    const rec = pathObj;
    for (const format of VALID_FORMATS) {
        const val = rec[format];
        if (typeof val === 'string' && val.length > 0)
            return { format, rawPath: val };
    }
    throw new AkemiSubError('font-index-invalid', `${at}: path has no supported font file entry`);
}
export function importFontsJson(json, source, options = {}) {
    if (!Array.isArray(json)) {
        throw new AkemiSubError('font-index-invalid', `${source}: expected a JSON array`);
    }
    const faces = [];
    const mojibake = [];
    const hasFaces = json.length > 0;
    const shardFaces = {};
    for (let i = 0; i < json.length; i++) {
        const entry = json[i];
        const at = `${source}[${i}]`;
        if (typeof entry !== 'object' || entry === null) {
            throw new AkemiSubError('font-index-invalid', `${at}: expected an object`);
        }
        if (typeof entry.family !== 'string' || entry.family === '') {
            throw new AkemiSubError('font-index-invalid', `${at}: missing family`);
        }
        if (typeof entry.size !== 'number' || !Number.isInteger(entry.size) || entry.size < 0) {
            throw new AkemiSubError('font-index-invalid', `${at}: invalid size`);
        }
        const { format, rawPath } = pickFormatAndPath(entry.path, at);
        const subFamily = typeof entry.subFamily === 'string' ? entry.subFamily : '';
        const style = guessSubFamilyStyle(subFamily);
        const subTrimmed = subFamily.trim();
        const fullName = typeof entry.fullName === 'string' && entry.fullName !== ''
            ? entry.fullName
            : subTrimmed === '' || /^regular$/i.test(subTrimmed)
                ? entry.family
                : `${entry.family} ${subTrimmed}`;
        const postScriptName = typeof entry.postScriptName === 'string' && entry.postScriptName !== ''
            ? entry.postScriptName
            : null;
        const uniqueKey = typeof entry.uniqueSubFamily === 'string' ? entry.uniqueSubFamily : '';
        const sha256 = createHash('sha256')
            .update(`degraded\0${rawPath}\0${entry.size}\0${entry.family}\0${subFamily}\0${uniqueKey}`)
            .digest('hex');
        const url = joinBaseUrl(options.baseUrl, encodeUrlPath(rawPath));
        const families = [entry.family];
        const fullNames = [fullName];
        shardFaces[String(i)] = [];
        const face = {
            url,
            size: entry.size,
            sha256,
            format,
            faceIndex: 0,
            families,
            fullNames,
            postScriptName,
            isPostScript: format === 'otf',
            weight: style.weight,
            italic: style.italic,
            bold: style.bold,
            coverage: 0,
        };
        faces.push(face);
        const badNames = findMojibakeNames([
            ...families,
            ...fullNames,
            ...(postScriptName ? [postScriptName] : []),
        ]);
        if (badNames.length > 0)
            mojibake.push({ url, faceIndex: 0, names: badNames });
    }
    const shard = { format: FONT_COVERAGE_FORMAT, version: 1, faces: shardFaces };
    const shardPath = coverageShardPath(shard);
    const coverageShards = hasFaces ? [shardPath] : [];
    const index = {
        format: FONT_INDEX_FORMAT,
        version: FONT_INDEX_VERSION,
        degraded: true,
        faces,
        coverageShards,
    };
    const shards = new Map();
    if (hasFaces)
        shards.set(shardPath, parseCoverageShard(shard, shardPath));
    return {
        index: parseFontIndex(index, source),
        shards,
        report: {
            mojibake,
            missingMicrosoftNames: [],
            duplicates: collectDuplicates(faces),
            unhinted: [],
            skippedFaces: [],
        },
    };
}
export function writeImportedFontsJson(filePath, options) {
    let rawText;
    try {
        rawText = readFileSync(filePath, 'utf8');
    }
    catch (cause) {
        throw new AkemiSubError('font-load-failed', `${filePath}: failed to read file`, {
            cause,
            details: { file: filePath },
        });
    }
    let parsed;
    try {
        parsed = JSON.parse(rawText);
    }
    catch (cause) {
        throw new AkemiSubError('font-index-invalid', `${filePath}: not valid JSON`, {
            cause,
            details: { file: filePath },
        });
    }
    const built = importFontsJson(parsed, filePath, options.baseUrl !== undefined ? { baseUrl: options.baseUrl } : {});
    const written = writeShardsAndIndex(options.outDir, built.index, built.shards);
    return {
        ...built,
        outDir: options.outDir,
        indexPath: written.indexPath,
        indexBytes: written.indexBytes,
        shardBytes: written.shardBytes,
        indexedFiles: built.index.faces.length,
        reusedFiles: 0,
    };
}
