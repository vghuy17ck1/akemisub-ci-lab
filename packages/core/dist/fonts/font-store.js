// Faces registered with the selector and the data loaded for them: libass process_fontdata for
// script and app fonts, plus catalog faces that are known by name before their data arrives.
import { LibassCharmap, loadCodePage, loadFontFile, openFace, readFontInfo, } from '@akemisub/text';
import { AkemiSubError } from '../errors/akemisub-error.js';
import { isPackedFont } from '../worker/font-signature.js';
import { FontDatabase, } from './font-database.js';
export class FontStore {
    db = new FontDatabase();
    faces = new Map();
    sizes = new Map();
    files = new Map();
    strict;
    onMaxpClipped;
    woff2Kernel;
    unpack;
    /** `strict` reads fonts exactly as FreeType does, see `FontFileOptions`. */
    constructor(strict = false, onMaxpClipped, woff2Kernel, unpack) {
        this.strict = strict;
        this.onMaxpClipped = onMaxpClipped;
        this.woff2Kernel = woff2Kernel;
        this.unpack = unpack;
    }
    /**
     * Registers every usable face of a TrueType, OpenType, TTC, WOFF or WOFF2 file, in face order.
     * Throws `font-load-failed` when the file cannot be read at all.
     */
    async addFile(data, origin, name) {
        const { file, bytes } = await this.readFile(data, name);
        const records = [];
        const skippedFaces = [];
        for (let index = 0; index < file.faceCount; index++) {
            const face = await faceOf(file, index);
            const info = face && readFontInfo(face);
            if (!face || !info) {
                skippedFaces.push(index);
                continue;
            }
            if (face.maxpClipped)
                this.onMaxpClipped?.(name, index);
            // check_glyph_ft looks up glyphs in a face of its own, with the libass charmap.
            const coverage = new LibassCharmap(face);
            for (const page of coverage.codePages())
                await loadCodePage(page);
            const record = this.db.add(info, { origin, name, faceIndex: index }, coverage);
            this.faces.set(record.uid, face);
            this.files.set(record.uid, { data: bytes, faceIndex: index, strict: this.strict });
            this.sizes.set(record.uid, data.length / file.faceCount);
            records.push(record);
        }
        return { records, skippedFaces };
    }
    /** Loads the first usable face of a file as a record outside the database (the default font). */
    async addUnlisted(data, origin, name) {
        const { file, bytes } = await this.readFile(data, name);
        for (let index = 0; index < file.faceCount; index++) {
            const face = await faceOf(file, index);
            const info = face && readFontInfo(face);
            if (!face || !info)
                continue;
            const coverage = new LibassCharmap(face);
            for (const page of coverage.codePages())
                await loadCodePage(page);
            const record = this.db.createRecord(info, { origin, name, faceIndex: index }, coverage);
            this.faces.set(record.uid, face);
            this.files.set(record.uid, { data: bytes, faceIndex: index, strict: this.strict });
            this.sizes.set(record.uid, data.length);
            return record;
        }
        throw new AkemiSubError('font-load-failed', `${name}: no usable face`, { details: { name } });
    }
    /** Registers a face another store has loaded, as a record outside the database. */
    borrow(record, face, bytes) {
        const copy = this.db.createRecord(record, record.source, record.coverage);
        this.faces.set(copy.uid, face);
        this.sizes.set(copy.uid, bytes);
        return copy;
    }
    /** Registers a face by its metadata only; its data comes later through `attach`. */
    addRecord(info, source, coverage) {
        return this.db.add(info, source, coverage);
    }
    /**
     * Loads the data of a record added with `addRecord`. Throws `font-load-failed` when the file
     * or the face is unusable.
     */
    async attach(record, data) {
        const name = record.source.name;
        const { file, bytes } = await this.readFile(data, name);
        const face = await faceOf(file, record.source.faceIndex);
        if (face?.maxpClipped)
            this.onMaxpClipped?.(name, record.source.faceIndex);
        if (!face || !readFontInfo(face)) {
            throw new AkemiSubError('font-load-failed', `${name}: face ${record.source.faceIndex} unusable`, {
                details: { name, faceIndex: record.source.faceIndex },
            });
        }
        for (const page of new LibassCharmap(face).codePages())
            await loadCodePage(page);
        this.faces.set(record.uid, face);
        const { faceIndex } = record.source;
        this.files.set(record.uid, { data: bytes, faceIndex, strict: this.strict });
        this.sizes.set(record.uid, data.length);
    }
    /** Frees a record's data; the record stays selectable and can be attached again. */
    detach(record) {
        this.faces.delete(record.uid);
        this.files.delete(record.uid);
        this.sizes.delete(record.uid);
    }
    /** Bytes of font data held for a record, 0 when not loaded. */
    bytes(record) {
        return this.sizes.get(record.uid) ?? 0;
    }
    /** Drops all faces of an origin, such as the previous script's embedded fonts. */
    removeOrigin(origin) {
        for (const r of this.db.records) {
            if (r.source.origin === origin) {
                this.faces.delete(r.uid);
                this.files.delete(r.uid);
                this.sizes.delete(r.uid);
            }
        }
        this.db.removeOrigin(origin);
    }
    /** The bytes of a loaded face, by record uid. */
    file(uid) {
        return this.files.get(uid);
    }
    async readFile(data, name) {
        const unpacked = this.unpack && isPackedFont(data) ? await this.unpack(data) : null;
        const woff2Kernel = unpacked ? null : await this.woff2Kernel?.();
        const bytes = unpacked ?? data;
        try {
            const file = await loadFontFile(bytes, {
                strict: this.strict,
                lazyGlyf: true,
                ...(woff2Kernel && { woff2Kernel }),
            });
            // decoded bytes, so a thread that reads them again has nothing to unpack
            return { file, bytes: file.data };
        }
        catch (cause) {
            throw new AkemiSubError('font-load-failed', `${name}: not a readable font file`, {
                cause,
                details: { name },
            });
        }
    }
    isLoaded(record) {
        return this.faces.has(record.uid);
    }
    open(record) {
        return this.faces.get(record.uid);
    }
}
async function faceOf(file, index) {
    try {
        return await openFace(file, index);
    }
    catch {
        return undefined;
    }
}
