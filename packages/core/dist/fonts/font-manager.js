import { STYLE_BOLD, STYLE_ITALIC } from '@akemisub/text';
import { AkemiSubError, isAkemiSubError } from '../errors/akemisub-error.js';
import { FallbackChain, parseFallbackEntries, } from './font-fallback.js';
import { FontFetcher } from './font-fetcher.js';
import { FontSelector } from './font-selector.js';
import { FontSet, MAX_FACES } from './font-set.js';
import { FontStore } from './font-store.js';
import { fontDescKey } from './font-uses.js';
const DEFAULT_BUDGET = 128 * 1024 * 1024;
export class FontManager {
    store;
    selector;
    options;
    fetcher;
    sets = new Map();
    catalogRecords = new Map();
    /** Catalog face per record uid. */
    catalogFaces = new Map();
    candidates = new Map();
    // one load per requested name, kept after it settles so a name is looked up once
    nameLoads = new Map();
    pendingNames = 0;
    loads = new Map();
    failed = new Set();
    reported = new Set();
    /** Evictable records, least recently used first. */
    lru = new Map();
    protectedUids = new Set();
    localFonts;
    coverageLoad;
    allCoverage = false;
    listener;
    chain;
    preparing = new Set();
    loadCount = 0;
    constructor(options) {
        this.options = options;
        this.store = new FontStore(options.strictFonts ?? false, (source, faceIndex) => this.options.onEvent?.({
            type: 'font-warning',
            source,
            faceIndex,
            code: 'font-maxp-truncated',
            message: `${source}: maxp runs past the end of the file, its glyphs are used anyway`,
        }), options.woff2Kernel, options.unpackFont);
        this.fetcher = new FontFetcher(options);
        this.chain = new FallbackChain({
            records: () => this.store.db.records,
            registerName: (name) => this.matchCatalog(name),
            catalogFaces: (codepoint) => this.catalogCandidates(codepoint),
            settled: () => !this.hasPending() && !(this.options.catalog && !this.allCoverage),
        }, options.searchLoadedFonts !== false);
        const provider = {
            matchFonts: (name) => this.matchCatalog(name),
            // A face without a glyph check (code point 0) has no use for a fallback chain.
            fallbackFamily: (family, codepoint, bold, italic, language) => codepoint === 0
                ? this.catalogCandidates(codepoint)[0]?.families[0]
                : this.chain.find(family, codepoint, bold, italic, language),
        };
        const { defaultFamily } = options;
        this.selector = new FontSelector(this.store.db, {
            ...(defaultFamily !== undefined && { defaultFamily }),
            provider,
        });
        this.listener = {
            selected: (set, selection, codepoint) => {
                if (codepoint === 0 && selection?.match !== 'name')
                    this.reportMissing(set.desc, selection?.record);
                if (codepoint !== 0 && selection)
                    this.reportFallback(set.desc, selection, codepoint);
            },
            pending: (_set, record) => {
                void this.load(record, Number.POSITIVE_INFINITY).then(() => this.options.onFontsChanged?.(), () => { });
            },
            glyphMissing: (set, codepoint) => this.reportGlyph(set.desc, codepoint),
        };
    }
    /** Loads the default font, when given, and returns the manager. */
    static async create(options = {}) {
        const manager = new FontManager(options);
        if (options.fallbackFamilies)
            manager.setFallbackFamilies(options.fallbackFamilies);
        const input = options.defaultFont;
        if (input !== undefined) {
            const name = inputName(input);
            try {
                const data = await inputBytes(input, manager.fetcher);
                manager.selector.defaultFont = await manager.store.addUnlisted(data, 'default', name);
            }
            catch (error) {
                manager.reportLoadFailed(name, error);
            }
        }
        return manager;
    }
    /** Replaces the script's `[Fonts]` faces. Starts a new track: events are sent again. */
    async setScriptFonts(fonts) {
        this.store.removeOrigin('embedded');
        this.reported.clear();
        for (const font of fonts) {
            try {
                await this.store.addFile(font.bytes, 'embedded', font.name);
            }
            catch (error) {
                this.reportLoadFailed(font.name, error);
            }
        }
        this.invalidate();
    }
    /**
     * Sets the families tried first for a glyph the requested family lacks, in list order. A family
     * the app has not loaded yet is looked up in the catalog or the lazy and local fonts, and the
     * frame renders again when its data arrives.
     */
    setFallbackFamilies(families) {
        const entries = parseFallbackEntries(families);
        this.chain.setFamilies(entries);
        this.invalidate();
        const preparing = Promise.all(entries.map((e) => this.prepareName(e.family))).then(() => {
            this.invalidate();
            this.options.onFontsChanged?.();
        }, () => { });
        this.preparing.add(preparing);
        void preparing.finally(() => this.preparing.delete(preparing));
    }
    /**
     * Changes the default family, the lazy font map or the catalog after creation. A new catalog
     * replaces the old one's faces. Names the new lazy map lists are looked up again.
     */
    configure(update) {
        const { defaultFamily, lazyFonts, catalog } = update;
        this.options = {
            ...this.options,
            ...(lazyFonts !== undefined && { lazyFonts }),
            ...(catalog !== undefined && { catalog }),
        };
        if ('defaultFamily' in update)
            this.selector.setDefaultFamily(defaultFamily);
        if (lazyFonts)
            for (const name of Object.keys(lazyFonts))
                this.nameLoads.delete(name.toLowerCase());
        if (catalog) {
            this.store.removeOrigin('catalog');
            this.catalogRecords.clear();
            this.catalogFaces.clear();
            this.candidates.clear();
            this.allCoverage = false;
            this.nameLoads.clear();
        }
        this.invalidate();
        this.options.onFontsChanged?.();
    }
    /** Uses one loaded face of another manager as the default font. False when it has none. */
    borrowDefaultFont(from) {
        // a face with Latin letters, since the sample is in English
        const record = from.selector.defaultFont ??
            from.store.db.records.find((r) => from.store.isLoaded(r) && r.coverage.hasGlyph(0x61));
        const face = record && from.store.open(record);
        if (!record || !face)
            return false;
        this.selector.defaultFont = this.store.borrow(record, face, from.store.bytes(record));
        return true;
    }
    /** Adds app fonts (engine.setFonts). Failed fonts are reported and skipped. */
    async addFonts(inputs) {
        for (const input of inputs)
            await this.addInput(input, 'app');
        this.invalidate();
    }
    loadedFace(desc) {
        const { family, bold, italic } = desc;
        const record = this.selector.loaded(family, bold, italic);
        return record && this.store.open(record);
    }
    /**
     * The faces for a font description, as libass's font cache returns them. Undefined when nothing
     * matches; faces whose data is still loading are left out until it arrives.
     */
    fontSet(desc) {
        const key = fontDescKey(desc);
        let set = this.sets.get(key);
        if (set === undefined) {
            set = FontSet.create(desc, this.selector, this.store, this.listener) ?? null;
            // A set waiting for data is rebuilt once the data arrives.
            if (set && !set.records.some((r) => !this.store.isLoaded(r)))
                this.sets.set(key, set);
            else if (!set && !this.hasPending())
                this.sets.set(key, null);
        }
        if (set)
            for (const r of set.records)
                this.touch(r);
        return set ?? undefined;
    }
    /**
     * Loads every face the uses overlapping [fromMs, toMs) need, earliest first, and keeps them
     * safe from eviction until the next prefetch. Resolves when done; failures are reported.
     */
    async prefetch(uses, fromMs = 0, toMs = Number.POSITIVE_INFINITY) {
        const window = uses.filter((u) => u.endMs > fromMs && u.startMs < toMs);
        // Protect the new window while it loads, so its own downloads do not evict each other.
        const needed = new Set();
        this.protectedUids = needed;
        const before = this.loadCount;
        await Promise.all(window.map((use) => this.resolveUse(use, needed)));
        this.invalidate();
        this.evict();
        if (this.loadCount !== before)
            this.options.onFontsChanged?.();
    }
    /**
     * Resolves when the faces the uses need are loaded, or after `timeoutMs`. Unlike `whenLoaded`
     * it ignores loads for other uses, so fonts a later event needs do not hold up this frame.
     * True when every face is there.
     */
    async waitForUses(uses, timeoutMs) {
        const waits = [];
        for (const use of uses) {
            const name = this.nameLoads.get(use.desc.family.toLowerCase());
            if (name)
                waits.push(name);
            const listener = {
                pending: (_set, record) => waits.push(this.load(record, use.startMs)),
            };
            const set = FontSet.create(use.desc, this.selector, this.store, listener);
            if (set)
                for (const cp of use.codepoints)
                    set.glyphIndex(cp);
        }
        if (waits.length === 0)
            return true;
        let timer;
        const timeout = new Promise((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
        });
        const all = Promise.allSettled(waits).then(() => true);
        return Promise.race([all, timeout]).finally(() => clearTimeout(timer));
    }
    /** True when a font could still arrive: a catalog, lazy fonts or the local fonts are set. */
    canFetch() {
        const { catalog, lazyFonts, queryLocalFonts } = this.options;
        return (catalog !== undefined ||
            queryLocalFonts !== undefined ||
            (lazyFonts !== undefined && Object.keys(lazyFonts).length > 0));
    }
    /** True while font data or catalog coverage is loading. @frameLoop */
    isLoading() {
        return this.hasPending();
    }
    /** Resolves when no font data is loading, or after `timeoutMs`. True when nothing is pending. */
    async whenLoaded(timeoutMs) {
        const pending = [...this.loads.values(), ...this.preparing];
        if (this.coverageLoad)
            pending.push(this.coverageLoad);
        const all = Promise.allSettled(pending).then(() => true);
        let timer;
        const timeout = new Promise((resolve) => {
            timer = setTimeout(() => resolve(false), timeoutMs);
        });
        return Promise.race([all, timeout]).finally(() => clearTimeout(timer));
    }
    // Forgets font sets and fallback results, for any change in which faces exist.
    invalidate() {
        this.sets.clear();
        this.chain.clear();
    }
    /** @frameLoop */
    hasPending() {
        return (this.loads.size > 0 ||
            this.preparing.size > 0 ||
            this.pendingNames > 0 ||
            this.coverageLoad !== undefined);
    }
    // Selects like the renderer will, loading data and coverage until no face is missing.
    async resolveUse(use, needed) {
        await this.prepareName(use.desc.family);
        for (let round = 0; round <= MAX_FACES; round++) {
            const waits = [];
            const listener = {
                pending: (_set, record) => waits.push(this.load(record, use.startMs)),
            };
            const set = FontSet.create(use.desc, this.selector, this.store, listener);
            if (set) {
                for (const cp of use.codepoints)
                    set.glyphIndex(cp);
                for (const r of set.records)
                    needed.add(r.uid);
            }
            if (this.coverageLoad)
                waits.push(this.coverageLoad);
            if (waits.length === 0)
                return;
            await Promise.allSettled(waits);
        }
    }
    // Explicit fonts come before the catalog: a lazy font or local font named like the request is
    // loaded before selection, as if the app had passed it.
    prepareName(name) {
        const key = name.toLowerCase();
        let load = this.nameLoads.get(key);
        if (!load) {
            this.pendingNames++;
            load = this.loadName(name).finally(() => this.pendingNames--);
            this.nameLoads.set(key, load);
        }
        return load;
    }
    async loadName(name) {
        const key = name.toLowerCase();
        const url = this.options.lazyFonts?.[key] ?? this.options.lazyFonts?.[name];
        if (url !== undefined) {
            await this.addInput(url, 'app');
            return;
        }
        if (this.options.catalog?.lookup(name).length)
            return;
        const query = this.options.queryLocalFonts;
        if (!query)
            return;
        this.localFonts ??= query().catch((error) => {
            this.reportLoadFailed('local', error);
            return [];
        });
        const lower = name.toLowerCase();
        for (const font of await this.localFonts) {
            const names = [font.family, font.fullName, font.postscriptName];
            if (!names.some((n) => n.toLowerCase() === lower))
                continue;
            try {
                const data = new Uint8Array(await (await font.blob()).arrayBuffer());
                const added = await this.store.addFile(data, 'local', font.postscriptName);
                this.loadCount++;
                for (const r of added.records)
                    this.lru.set(r.uid, r);
            }
            catch (error) {
                this.reportLoadFailed(`local:${font.postscriptName}`, error);
            }
        }
    }
    // match_fonts for the catalog: register its faces by metadata, data loads on selection.
    matchCatalog(name) {
        const catalog = this.options.catalog;
        if (!catalog)
            return;
        for (const face of catalog.lookup(name)) {
            if (this.catalogRecords.has(face.id))
                continue;
            const record = this.store.addRecord(catalogInfo(face), { origin: 'catalog', name: face.href, faceIndex: face.faceIndex }, this.catalogCoverage(catalog, face));
            this.catalogRecords.set(face.id, record);
            this.catalogFaces.set(record.uid, face);
        }
    }
    catalogCoverage(catalog, face) {
        return {
            hasGlyph: (codepoint) => {
                const has = catalog.hasGlyph(face, codepoint);
                if (has !== undefined)
                    return has;
                this.loadCoverage([face]);
                return false;
            },
        };
    }
    // Catalog faces with the code point, for the chain to rank. libass then selects the family.
    catalogCandidates(codepoint) {
        const catalog = this.options.catalog;
        if (!catalog)
            return [];
        const faces = catalog.fallbackFaces(codepoint);
        if (faces.length === 0 && !this.allCoverage)
            this.loadCoverage();
        return faces.map((face) => this.catalogCandidate(catalog, face));
    }
    catalogCandidate(catalog, face) {
        let candidate = this.candidates.get(face.id);
        if (!candidate) {
            candidate = {
                families: face.families,
                weight: face.weight,
                styleFlags: (face.italic ? STYLE_ITALIC : 0) | (face.bold ? STYLE_BOLD : 0),
                fontClass: face.fontClass,
                codePages: face.codePages,
                coverage: { hasGlyph: (cp) => catalog.hasGlyph(face, cp) === true },
            };
            this.candidates.set(face.id, candidate);
        }
        return candidate;
    }
    loadCoverage(faces) {
        const catalog = this.options.catalog;
        if (!catalog || this.coverageLoad)
            return;
        this.coverageLoad = catalog
            .loadCoverage(faces)
            .then(() => {
            if (!faces)
                this.allCoverage = true;
            this.invalidate();
            this.options.onFontsChanged?.();
        }, (error) => {
            // Report once; fallback then works without the catalog.
            if (!faces)
                this.allCoverage = true;
            this.reportLoadFailed('coverage', error);
        })
            .finally(() => {
            this.coverageLoad = undefined;
        });
    }
    // Downloads and attaches a catalog face's data, once.
    load(record, priority) {
        if (this.store.isLoaded(record) || this.failed.has(record.uid))
            return Promise.resolve();
        let load = this.loads.get(record.uid);
        if (!load) {
            load = this.fetcher
                .load(record.source.name, priority, this.catalogFaces.get(record.uid)?.size)
                .then((data) => this.store.attach(record, data))
                .then(() => {
                this.loadCount++;
                this.lru.set(record.uid, record);
                this.invalidate();
                this.evict();
            }, (error) => {
                this.failed.add(record.uid);
                this.reportLoadFailed(record.source.name, error);
            })
                .finally(() => this.loads.delete(record.uid));
            this.loads.set(record.uid, load);
        }
        return load;
    }
    touch(record) {
        if (!this.lru.has(record.uid))
            return;
        this.lru.delete(record.uid);
        this.lru.set(record.uid, record);
    }
    // Frees least recently used catalog and local data over the budget, except faces the current
    // prefetch window needs.
    evict() {
        const budget = this.options.byteBudget ?? DEFAULT_BUDGET;
        let total = 0;
        for (const r of this.lru.values())
            total += this.store.bytes(r);
        for (const [uid, record] of this.lru) {
            if (total <= budget)
                break;
            if (this.protectedUids.has(uid))
                continue;
            total -= this.store.bytes(record);
            this.store.detach(record);
            this.lru.delete(uid);
        }
        this.invalidate();
    }
    async addInput(input, origin) {
        const name = inputName(input);
        try {
            const data = await inputBytes(input, this.fetcher);
            const records = [...(await this.store.addFile(data, origin, name)).records];
            this.loadCount++;
            return records;
        }
        catch (error) {
            this.reportLoadFailed(name, error);
            return [];
        }
    }
    reportMissing(desc, used) {
        const key = `m\n${fontDescKey(desc)}`;
        if (this.reported.has(key))
            return;
        this.reported.add(key);
        this.options.onEvent?.({
            type: 'font-missing',
            family: desc.family,
            bold: desc.bold,
            italic: desc.italic,
            usedInstead: used ? (used.postScriptName ?? used.families[0]) : undefined,
        });
    }
    reportFallback(desc, selection, codepoint) {
        const { record, match } = selection;
        if (match === 'name' || match === 'default-family')
            return;
        const key = `f\n${fontDescKey(desc)}\n${record.uid}\n${match}`;
        if (this.reported.has(key))
            return;
        this.reported.add(key);
        this.options.onEvent?.({
            type: 'font-fallback',
            family: desc.family,
            bold: desc.bold,
            italic: desc.italic,
            codepoint,
            usedFace: record.postScriptName ?? record.families[0] ?? '',
            match,
        });
    }
    reportGlyph(desc, codepoint) {
        // A catalog face may still cover it once coverage arrives.
        if (this.coverageLoad)
            return;
        const key = `g\n${fontDescKey(desc)}\n${codepoint}`;
        if (this.reported.has(key))
            return;
        this.reported.add(key);
        this.options.onEvent?.({
            type: 'glyph-missing',
            family: desc.family,
            bold: desc.bold,
            italic: desc.italic,
            codepoint,
        });
    }
    reportLoadFailed(source, error) {
        const st = isAkemiSubError(error)
            ? error
            : new AkemiSubError('font-load-failed', `${source}: ${String(error)}`, { cause: error });
        this.options.onEvent?.({ type: 'font-load-failed', source, error: st });
    }
}
function catalogInfo(face) {
    return {
        families: face.families,
        fullNames: face.fullNames,
        postScriptName: face.postScriptName ?? undefined,
        isPostScript: face.isPostScript,
        weight: face.weight,
        styleFlags: (face.italic ? STYLE_ITALIC : 0) | (face.bold ? STYLE_BOLD : 0),
        fontClass: face.fontClass,
        codePages: face.codePages ?? 0,
    };
}
function inputName(input) {
    if (typeof input === 'string')
        return input;
    if (input instanceof URL)
        return input.href;
    if (input instanceof ArrayBuffer || input instanceof Uint8Array)
        return 'buffer';
    return input.name;
}
async function inputBytes(input, fetcher) {
    if (typeof input === 'string')
        return fetcher.load(input);
    if (input instanceof URL)
        return fetcher.load(input.href);
    if (input instanceof ArrayBuffer)
        return new Uint8Array(input);
    if (input instanceof Uint8Array)
        return input;
    return input.data instanceof Uint8Array ? input.data : new Uint8Array(input.data);
}
