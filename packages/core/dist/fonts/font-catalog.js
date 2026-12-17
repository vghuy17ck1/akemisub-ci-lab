// Font catalogs: faces the engine knows by name before it has their data.
import { AkemiSubError } from '../errors/akemisub-error.js';
import { decodeCoverageRanges, parseCoverageShard, parseFontIndex, rangesContain, } from './font-index.js';
/** The built-in catalog: an index file and its coverage shards, fetched over HTTP. */
export class UrlFontCatalog {
    index;
    faces;
    byName = new Map();
    shardUrls;
    coverage = new Map();
    shardLoads = new Map();
    fetcher;
    constructor(index, indexUrl, fetcher) {
        this.index = index;
        this.fetcher = fetcher;
        this.faces = index.faces.map((f, id) => ({ ...f, id, href: new URL(f.url, indexUrl).href }));
        this.shardUrls = index.coverageShards.map((u) => new URL(u, indexUrl).href);
        for (const face of this.faces) {
            const names = [...face.families, ...face.fullNames];
            if (face.postScriptName !== null)
                names.push(face.postScriptName);
            for (const name of names) {
                const key = nameKey(name);
                const list = this.byName.get(key);
                if (!list)
                    this.byName.set(key, [face]);
                else if (!list.includes(face))
                    list.push(face);
            }
        }
    }
    /** Fetches and checks an index. Relative URLs in it resolve against `indexUrl`. */
    static async load(indexUrl, fetcher = fetch) {
        const json = await fetchJson(fetcher, indexUrl);
        return new UrlFontCatalog(parseFontIndex(json, indexUrl), indexUrl, fetcher);
    }
    /** A catalog from an index already in memory. */
    static fromIndex(json, indexUrl, fetcher = fetch) {
        return new UrlFontCatalog(parseFontIndex(json, indexUrl), indexUrl, fetcher);
    }
    lookup(name) {
        return this.byName.get(nameKey(name)) ?? [];
    }
    hasGlyph(face, codepoint) {
        const ranges = this.coverage.get(face.id);
        return ranges ? rangesContain(ranges, codepoint) : undefined;
    }
    async loadCoverage(faces = this.faces) {
        const shards = new Set();
        for (const f of faces)
            if (!this.coverage.has(f.id))
                shards.add(f.coverage);
        await Promise.all([...shards].map((s) => this.loadShard(s)));
    }
    fallback(codepoint) {
        for (const face of this.faces)
            if (this.hasGlyph(face, codepoint))
                return face;
        return undefined;
    }
    fallbackFaces(codepoint) {
        return this.faces.filter((face) => this.hasGlyph(face, codepoint));
    }
    loadShard(shard) {
        let load = this.shardLoads.get(shard);
        if (!load) {
            const url = this.shardUrls[shard];
            load = fetchJson(this.fetcher, url).then((json) => {
                const parsed = parseCoverageShard(json, url);
                for (const [id, ranges] of Object.entries(parsed.faces)) {
                    this.coverage.set(Number(id), decodeCoverageRanges(ranges));
                }
            });
            // A failed shard can be retried later.
            load.catch(() => this.shardLoads.delete(shard));
            this.shardLoads.set(shard, load);
        }
        return load;
    }
}
// Equal keys exactly when libassStrcasecmp says the names are equal.
function nameKey(name) {
    const end = name.indexOf('\0');
    const s = end < 0 ? name : name.slice(0, end);
    return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x20));
}
async function fetchJson(fetcher, url) {
    let response;
    try {
        response = await fetcher(url);
    }
    catch (cause) {
        throw new AkemiSubError('font-load-failed', `${url}: fetch failed`, {
            cause,
            details: { url },
        });
    }
    if (!response.ok) {
        throw new AkemiSubError('font-load-failed', `${url}: HTTP ${response.status}`, {
            details: { url, status: response.status },
        });
    }
    try {
        return await response.json();
    }
    catch (cause) {
        throw new AkemiSubError('font-index-invalid', `${url}: not JSON`, { cause, details: { url } });
    }
}
