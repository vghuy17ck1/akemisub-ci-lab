// Copies of a font manager's sets for a renderer in another thread. The manager's side alone picks
// faces; the copy gets the faces and sets as they come, and asks for nothing.
import { LibassCharmap, loadCodePage, loadFontFile, openFace } from '@akemisub/text';
import { FontNeededError, FontSet } from './font-set.js';
import { fontDescKey } from './font-uses.js';
/**
 * The font files in shared memory, one copy for every mirror. Made by the manager's side: a file
 * is copied into shared memory once, and sending it then shares that copy.
 */
export class SharedFaceFiles {
    files = new Map();
    /** `file` of the record `uid`, in shared memory. */
    share(uid, file) {
        const kept = this.files.get(uid);
        if (kept?.source === file)
            return kept.shared;
        const memory = new SharedArrayBuffer(file.data.byteLength);
        const data = new Uint8Array(memory);
        data.set(file.data);
        const shared = { ...file, data };
        this.files.set(uid, { source: file, shared });
        return shared;
    }
    /** The record's data is gone, so is its copy. */
    forget(uid) {
        this.files.delete(uid);
    }
    /** Drops the copies of the records `has` no longer holds. */
    prune(has) {
        for (const uid of this.files.keys())
            if (!has(uid))
                this.files.delete(uid);
    }
}
/** The manager's side, one for each mirror. */
export class FontFeed {
    store;
    sent = new Set();
    versions = new Map();
    epoch = -1;
    shared;
    constructor(store, shared) {
        this.store = store;
        this.shared = shared;
    }
    /** The update that brings the mirror up to `sets`. */
    next(epoch, sets) {
        if (epoch !== this.epoch) {
            this.epoch = epoch;
            this.versions.clear();
        }
        const files = [];
        const dropped = [];
        const copies = [];
        for (const uid of this.sent) {
            if (this.store.file(uid))
                continue;
            this.sent.delete(uid);
            this.shared?.forget(uid);
            dropped.push(uid);
        }
        for (const set of sets) {
            if (this.versions.get(set) === set.version)
                continue;
            // a face whose data was evicted cannot be sent, so the mirror does without the set
            if (!set.records.every((r) => this.sent.has(r.uid) || this.store.file(r.uid)))
                continue;
            for (const { uid } of set.records) {
                if (this.sent.has(uid))
                    continue;
                this.sent.add(uid);
                const file = this.store.file(uid);
                files.push([uid, this.shared ? this.shared.share(uid, file) : file]);
            }
            this.versions.set(set, set.version);
            copies.push({
                desc: set.desc,
                faces: set.records.map((r, i) => [r.uid, set.charmaps[i].charmap]),
                misses: [...set.misses],
            });
        }
        return { epoch, files, dropped, sets: copies };
    }
}
/** The fonts of a renderer that draws events for another. */
export class FontMirror {
    sets = new Map();
    faces = new Map();
    epoch = -1;
    fontSet(desc) {
        const set = this.sets.get(fontDescKey(desc));
        if (!set)
            throw new FontNeededError();
        return set;
    }
    /** One of the mirrored sets, for a sample that can be drawn with any font. */
    anySet() {
        return this.sets.values().next().value;
    }
    /** Applies an update. True when the renderer has to drop its fonts (`fontsChanged`). */
    async apply(update) {
        const changed = update.epoch !== this.epoch;
        if (changed) {
            this.epoch = update.epoch;
            this.sets.clear();
        }
        for (const uid of update.dropped)
            this.faces.delete(uid);
        for (const [uid, file] of update.files)
            this.faces.set(uid, await FontMirror.open(file));
        for (const copy of update.sets) {
            const key = fontDescKey(copy.desc);
            let set = this.sets.get(key);
            if (!set) {
                set = FontSet.mirror(copy.desc);
                this.sets.set(key, set);
            }
            const faces = copy.faces.map(([uid, charmap]) => {
                const face = this.faces.get(uid);
                // layout reads only the uid of a record
                return { record: { uid }, face, charmap };
            });
            set.sync(faces, copy.misses);
        }
        return changed;
    }
    static async open({ data, faceIndex, strict }) {
        const file = await loadFontFile(data, { strict, lazyGlyf: true });
        const face = await openFace(file, faceIndex);
        for (const page of new LibassCharmap(face).codePages())
            await loadCodePage(page);
        return face;
    }
}
