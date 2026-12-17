import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { AkemiSubError, decodeCoverageRanges, encodeCoverageRanges, FONT_INDEX_FORMAT, FONT_INDEX_VERSION, parseCoverageShard, parseFontIndex, } from '@akemisub/core';
import { decodeFontContainer, detectFormat, libassCharmap, loadOutlineModule, parseFontFile, readFontInfo, SFNT_OTTO, STYLE_BOLD, STYLE_ITALIC, } from '@akemisub/text';
import { encodeUrlPath, joinBaseUrl, writeShardsAndIndex, } from './output.js';
import { collectDuplicates, findMojibakeNames, } from './report.js';
import { shardCoverage } from './shards.js';
import { encodeWoff2 } from './woff2-encode.js';
const FONT_EXT_RE = /\.(ttf|otf|ttc|otc|woff|woff2)$/i;
function sha256Hex(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}
function toPosix(p) {
    return p.replace(/\\/g, '/');
}
function detectFileFormat(data, label) {
    const kind = detectFormat(data);
    if (kind === 'woff2')
        return 'woff2';
    if (kind === 'woff')
        return 'woff';
    if (kind === 'ttc')
        return 'ttc';
    if (kind === 'sfnt') {
        const view = new DataView(data.buffer, data.byteOffset, 4);
        return view.getUint32(0) === SFNT_OTTO ? 'otf' : 'ttf';
    }
    throw new AkemiSubError('font-load-failed', `${label}: unsupported or malformed font file`, {
        details: { file: label },
    });
}
function extractFaceCoverageRanges(face) {
    const subtable = libassCharmap(face);
    if (subtable < 0)
        return [];
    const raw = [];
    face.cmap.forEachSubtable(subtable, (code) => {
        if (code > 0 && code <= 0x10ffff)
            raw.push(code);
    });
    if (raw.length === 0)
        return [];
    raw.sort((a, b) => a - b);
    const unique = [];
    let prev = -1;
    for (let i = 0; i < raw.length; i++) {
        const c = raw[i];
        if (c !== prev) {
            unique.push(c);
            prev = c;
        }
    }
    return encodeCoverageRanges(unique);
}
async function resolveFileMetadata(input, emit, baseUrl) {
    const inputFormat = detectFileFormat(input.data, input.path);
    if (emit === 'keep') {
        const url = input.url ?? joinBaseUrl(baseUrl, encodeUrlPath(toPosix(input.path)));
        return {
            format: inputFormat,
            bytes: input.data,
            sha256: sha256Hex(input.data),
            url,
            emittedRelPath: undefined,
            decodedSfnt: undefined,
        };
    }
    let decodedSfnt;
    try {
        if (emit === 'ttf') {
            decodedSfnt =
                inputFormat === 'woff' || inputFormat === 'woff2'
                    ? await decodeFontContainer(input.data)
                    : input.data;
            const outFormat = detectFileFormat(decodedSfnt, input.path);
            const hash = sha256Hex(decodedSfnt);
            const rel = `files/${hash}.${outFormat}`;
            return {
                format: outFormat,
                bytes: decodedSfnt,
                sha256: hash,
                url: joinBaseUrl(baseUrl, rel),
                emittedRelPath: rel,
                decodedSfnt,
            };
        }
        let woff2Bytes;
        if (inputFormat === 'woff2') {
            woff2Bytes = input.data;
        }
        else {
            decodedSfnt = inputFormat === 'woff' ? await decodeFontContainer(input.data) : input.data;
            woff2Bytes = encodeWoff2(decodedSfnt);
        }
        const hash = sha256Hex(woff2Bytes);
        const rel = `files/${hash}.woff2`;
        return {
            format: 'woff2',
            bytes: woff2Bytes,
            sha256: hash,
            url: joinBaseUrl(baseUrl, rel),
            emittedRelPath: rel,
            decodedSfnt,
        };
    }
    catch (cause) {
        if (cause instanceof AkemiSubError)
            throw cause;
        const msg = cause instanceof Error ? cause.message : String(cause);
        throw new AkemiSubError('font-load-failed', `${input.path}: ${msg}`, {
            cause,
            details: { file: input.path },
        });
    }
}
// Reads the faces again so reports follow the same rules as a full run.
async function tryReuseCached(cached, bytes, url, decodedSfnt, items, mojibake, missingMicrosoftNames, unhinted) {
    if (!cached || cached.length === 0)
        return false;
    // Entries from an index before version 2 have no code pages, so the faces are read again.
    if (cached.some((c) => c.face.codePages === undefined))
        return false;
    let rawFaces;
    try {
        const fontFile = parseFontFile(decodedSfnt ?? (await decodeFontContainer(bytes)));
        if (fontFile.faceCount !== cached.length)
            return false;
        rawFaces = cached.map((c) => fontFile.face(c.face.faceIndex));
    }
    catch {
        return false;
    }
    for (let i = 0; i < cached.length; i++) {
        const c = cached[i];
        const { coverage: _ignored, ...rest } = c.face;
        const face = { ...rest, url };
        items.push({ face, coverageRanges: c.ranges });
        collectFaceReports(rawFaces[i], face, mojibake, missingMicrosoftNames, unhinted);
    }
    return true;
}
function collectFaceReports(rawFace, face, mojibake, missingMicrosoftNames, unhinted) {
    const names = rawFace.names();
    const hasMsFamily = names.some((r) => r.platformId === 3 && r.nameId === 1);
    const hasMsFullName = names.some((r) => r.platformId === 3 && r.nameId === 4);
    if (!hasMsFamily || !hasMsFullName) {
        const missing = [];
        if (!hasMsFamily)
            missing.push('family');
        if (!hasMsFullName)
            missing.push('fullName');
        missingMicrosoftNames.push({ url: face.url, faceIndex: face.faceIndex, missing });
    }
    const badNames = findMojibakeNames([
        ...face.families,
        ...face.fullNames,
        ...(face.postScriptName ? [face.postScriptName] : []),
    ]);
    if (badNames.length > 0)
        mojibake.push({ url: face.url, faceIndex: face.faceIndex, names: badNames });
    if (rawFace.autohinted) {
        unhinted.push({
            url: face.url,
            faceIndex: face.faceIndex,
            family: face.families[0] ?? face.postScriptName ?? face.url,
        });
    }
}
export async function buildFontIndexFromInputs(inputs, options = {}) {
    // a CFF face without maxp needs the reader to open
    await loadOutlineModule('cff');
    const emit = options.emit ?? 'keep';
    const items = [];
    const emittedFiles = new Map();
    const mojibake = [];
    const missingMicrosoftNames = [];
    const unhinted = [];
    const skippedFaces = [];
    let indexedFiles = 0;
    let reusedFiles = 0;
    for (const input of inputs) {
        const resolved = await resolveFileMetadata(input, emit, options.baseUrl);
        if (resolved.emittedRelPath !== undefined) {
            emittedFiles.set(resolved.emittedRelPath, resolved.bytes);
        }
        const cached = options.existing?.byHash.get(resolved.sha256);
        if (await tryReuseCached(cached, resolved.bytes, resolved.url, resolved.decodedSfnt, items, mojibake, missingMicrosoftNames, unhinted)) {
            reusedFiles++;
            continue;
        }
        let fontFile;
        try {
            const sfnt = resolved.decodedSfnt ?? (await decodeFontContainer(resolved.bytes));
            fontFile = parseFontFile(sfnt);
        }
        catch (cause) {
            const msg = cause instanceof Error ? cause.message : String(cause);
            throw new AkemiSubError('font-load-failed', `${input.path}: ${msg}`, {
                cause,
                details: { file: input.path },
            });
        }
        indexedFiles++;
        for (let i = 0; i < fontFile.faceCount; i++) {
            let rawFace;
            try {
                rawFace = fontFile.face(i);
            }
            catch {
                skippedFaces.push({ file: input.path, faceIndex: i });
                continue;
            }
            const info = readFontInfo(rawFace);
            if (!info) {
                skippedFaces.push({ file: input.path, faceIndex: i });
                continue;
            }
            const coverageRanges = extractFaceCoverageRanges(rawFace);
            const face = {
                url: resolved.url,
                size: resolved.bytes.length,
                sha256: resolved.sha256,
                format: resolved.format,
                faceIndex: i,
                families: info.families,
                fullNames: info.fullNames,
                postScriptName: info.postScriptName ?? null,
                isPostScript: info.isPostScript,
                weight: info.weight,
                italic: (info.styleFlags & STYLE_ITALIC) !== 0,
                bold: (info.styleFlags & STYLE_BOLD) !== 0,
                ...(info.fontClass !== undefined && { fontClass: info.fontClass }),
                codePages: info.codePages ?? 0,
            };
            items.push({ face, coverageRanges });
            collectFaceReports(rawFace, face, mojibake, missingMicrosoftNames, unhinted);
        }
    }
    const sharded = shardCoverage(items, options.maxShardBytes);
    const index = {
        format: FONT_INDEX_FORMAT,
        version: FONT_INDEX_VERSION,
        faces: sharded.faces,
        coverageShards: sharded.shardPaths,
    };
    for (const [shardPath, shard] of sharded.shards) {
        parseCoverageShard(shard, shardPath);
    }
    const validatedIndex = parseFontIndex(index, 'index.json');
    return {
        index: validatedIndex,
        shards: sharded.shards,
        emittedFiles,
        indexedFiles,
        reusedFiles,
        report: {
            mojibake,
            missingMicrosoftNames,
            duplicates: collectDuplicates(sharded.faces),
            unhinted,
            skippedFaces,
        },
    };
}
function collectFontFiles(fontDir, skipDirAbs) {
    const out = [];
    const walk = (dir) => {
        const absDir = resolve(dir);
        if (absDir === skipDirAbs)
            return;
        const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
        for (const entry of entries) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (entry.name === '.git' || entry.name === 'node_modules')
                    continue;
                walk(full);
            }
            else if (entry.isFile() && FONT_EXT_RE.test(entry.name)) {
                out.push(full);
            }
        }
    };
    walk(fontDir);
    return out;
}
function loadExistingCache(outDir) {
    const indexPath = join(outDir, 'index.json');
    if (!existsSync(indexPath))
        return undefined;
    try {
        const parsed = parseFontIndex(JSON.parse(readFileSync(indexPath, 'utf8')), indexPath);
        if (parsed.degraded)
            return undefined;
        const shardFaces = new Map();
        for (const rel of parsed.coverageShards) {
            const shardPath = join(outDir, ...rel.split('/'));
            shardFaces.set(rel, parseCoverageShard(JSON.parse(readFileSync(shardPath, 'utf8')), shardPath));
        }
        const byFileKey = new Map();
        for (let id = 0; id < parsed.faces.length; id++) {
            const face = parsed.faces[id];
            const shardRel = parsed.coverageShards[face.coverage];
            const shard = shardRel !== undefined ? shardFaces.get(shardRel) : undefined;
            const ranges = shard?.faces[String(id)];
            if (!ranges)
                return undefined;
            decodeCoverageRanges(ranges);
            const fileKey = `${face.sha256}\0${face.url}`;
            const list = byFileKey.get(fileKey);
            const item = { face, ranges };
            if (list)
                list.push(item);
            else
                byFileKey.set(fileKey, [item]);
        }
        const byHash = new Map();
        for (const [fileKey, list] of byFileKey) {
            const sha256 = fileKey.slice(0, 64);
            if (!byHash.has(sha256)) {
                list.sort((a, b) => a.face.faceIndex - b.face.faceIndex);
                byHash.set(sha256, list);
            }
        }
        return { byHash };
    }
    catch {
        return undefined;
    }
}
export async function buildFontIndex(options) {
    const fontDir = resolve(options.fontDir);
    const outDir = resolve(options.outDir);
    const emit = options.emit ?? 'keep';
    let isDir = false;
    try {
        isDir = statSync(fontDir).isDirectory();
    }
    catch (cause) {
        throw new AkemiSubError('font-load-failed', `${options.fontDir}: directory not found`, {
            cause,
            details: { fontDir: options.fontDir },
        });
    }
    if (!isDir) {
        throw new AkemiSubError('invalid-argument', `${options.fontDir}: not a directory`, {
            details: { fontDir: options.fontDir },
        });
    }
    const filePaths = collectFontFiles(fontDir, outDir);
    const inputs = [];
    for (const absPath of filePaths) {
        const relFromFonts = toPosix(relative(fontDir, absPath));
        let url;
        if (emit === 'keep') {
            if (options.baseUrl !== undefined) {
                url = joinBaseUrl(options.baseUrl, encodeUrlPath(relFromFonts));
            }
            else {
                const relFromOut = relative(outDir, absPath);
                if (isAbsolute(relFromOut)) {
                    throw new AkemiSubError('invalid-argument', 'fontDir and outDir are on different drives; specify --base-url or --emit');
                }
                url = encodeUrlPath(toPosix(relFromOut));
            }
        }
        inputs.push({
            path: relFromFonts,
            ...(url !== undefined && { url }),
            data: new Uint8Array(readFileSync(absPath)),
        });
    }
    const existing = options.incremental === false ? undefined : loadExistingCache(outDir);
    const built = await buildFontIndexFromInputs(inputs, {
        emit,
        ...(options.baseUrl !== undefined && { baseUrl: options.baseUrl }),
        ...(options.maxShardBytes !== undefined && { maxShardBytes: options.maxShardBytes }),
        ...(existing !== undefined && { existing }),
    });
    if (built.emittedFiles.size > 0) {
        mkdirSync(join(outDir, 'files'), { recursive: true });
        for (const [rel, bytes] of built.emittedFiles) {
            const dest = join(outDir, ...rel.split('/'));
            let sameOnDisk = false;
            try {
                sameOnDisk = statSync(dest).size === bytes.length;
            }
            catch {
                sameOnDisk = false;
            }
            if (!sameOnDisk)
                writeFileSync(dest, bytes);
        }
    }
    const written = writeShardsAndIndex(outDir, built.index, built.shards);
    return {
        index: built.index,
        shards: built.shards,
        report: built.report,
        outDir,
        indexPath: written.indexPath,
        indexBytes: written.indexBytes,
        shardBytes: written.shardBytes,
        indexedFiles: built.indexedFiles,
        reusedFiles: built.reusedFiles,
    };
}
