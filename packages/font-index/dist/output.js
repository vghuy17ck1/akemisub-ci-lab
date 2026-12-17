import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export function encodeUrlPath(relPath) {
    return relPath
        .split('/')
        .filter((s) => s.length > 0 && s !== '.')
        .map((s) => encodeURIComponent(s))
        .join('/');
}
export function joinBaseUrl(baseUrl, relUrl) {
    if (baseUrl === undefined || baseUrl === '')
        return relUrl;
    const cleanRel = relUrl.replace(/^\/+/, '');
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    return `${base}${cleanRel}`;
}
export function writeShardsAndIndex(outDir, index, shards) {
    const coverageDir = join(outDir, 'coverage');
    mkdirSync(coverageDir, { recursive: true });
    const keepNames = new Set(index.coverageShards.map((p) => p.replace(/^coverage\//, '')));
    if (existsSync(coverageDir)) {
        for (const entry of readdirSync(coverageDir)) {
            if (entry.endsWith('.json') && !keepNames.has(entry)) {
                rmSync(join(coverageDir, entry), { force: true });
            }
        }
    }
    const shardBytes = new Map();
    for (const [shardPath, shard] of shards) {
        const abs = join(outDir, ...shardPath.split('/'));
        const encoded = new TextEncoder().encode(JSON.stringify(shard));
        writeFileSync(abs, encoded);
        shardBytes.set(shardPath, encoded.length);
    }
    const indexPath = join(outDir, 'index.json');
    const encodedIndex = new TextEncoder().encode(JSON.stringify(index));
    writeFileSync(indexPath, encodedIndex);
    return { indexPath, indexBytes: encodedIndex.length, shardBytes };
}
