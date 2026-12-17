// Port of libass ass_font.c ASS_Font: the faces chosen for one font description, with
// per-codepoint fallback (add_face, ass_font_get_index).
import { LibassCharmap } from '@akemisub/text';
/** ASS_FONT_MAX_FACES */
export const MAX_FACES = 10;
const PENDING = -2;
/** A mirrored set cannot answer: only the manager's own sets add faces. */
export class FontNeededError extends Error {
    constructor() {
        super('the font set is not mirrored here');
    }
}
export class FontSet {
    desc;
    records = [];
    charmaps = [];
    /** Face index of the last glyphIndex call. */
    face = 0;
    /** Counts up when a face, a charmap choice or a missing code point is added. */
    version = 0;
    /** Code points no face has, with the face libass draws the missing glyph from. */
    misses = new Map();
    // a copy of another set, which does not select faces
    mirrored = false;
    selector;
    source;
    listener;
    constructor(desc, selector, source, listener) {
        this.desc = desc;
        this.selector = selector;
        this.source = source;
        this.listener = listener;
    }
    /** ass_font_construct: undefined when no face can be selected for the description. */
    static create(desc, selector, source, listener) {
        const set = new FontSet(desc, selector, source, listener);
        return set.addFace(0) < 0 ? undefined : set;
    }
    /** A set that holds what `sync` gives it, and throws `FontNeededError` for the rest. */
    static mirror(desc) {
        const none = { select: () => undefined };
        const set = new FontSet(desc, none, { open: () => undefined }, undefined);
        set.mirrored = true;
        return set;
    }
    /** Takes the faces and misses of the set this one mirrors. Faces are only appended. */
    sync(faces, misses) {
        for (let i = 0; i < faces.length; i++) {
            const { record, face, charmap } = faces[i];
            let own = this.charmaps[i];
            if (!own) {
                own = new LibassCharmap(face);
                this.records.push(record);
                this.charmaps.push(own);
            }
            if (own.charmap !== charmap)
                own.setCharmap(charmap);
        }
        for (const [codepoint, face] of misses)
            this.misses.set(codepoint, face);
    }
    get faceCount() {
        return this.charmaps.length;
    }
    /**
     * ass_font_get_index: the glyph for a code point, adding a fallback face when no face has it.
     * Sets `face`. Returns 0 when the glyph is missing.
     */
    glyphIndex(codepoint) {
        this.face = 0;
        if (codepoint < 0x20 || this.charmaps.length === 0)
            return 0;
        let index = 0;
        for (let i = 0; i < this.charmaps.length && index === 0; i++) {
            index = this.charmaps[i].glyphIndex(codepoint);
            if (index)
                this.face = i;
        }
        if (index !== 0)
            return index;
        if (this.mirrored)
            return this.mirroredMiss(codepoint);
        const added = this.addFace(codepoint);
        this.face = Math.max(added, 0);
        if (added === PENDING)
            return 0;
        if (added < 0) {
            this.listener?.glyphMissing?.(this, codepoint);
            this.addMiss(codepoint);
            return 0;
        }
        const charmap = this.charmaps[added];
        index = charmap.glyphIndex(codepoint);
        const subtables = charmap.face.cmap.subtables.length;
        if (index === 0 && subtables > 0) {
            // libass: "broken font? Trying all charmaps". The last charmap tried stays selected.
            for (let i = 0; i < subtables; i++) {
                charmap.setCharmap(i);
                index = charmap.glyphIndex(codepoint);
                if (index)
                    break;
            }
            this.version++;
        }
        if (index === 0) {
            this.listener?.glyphMissing?.(this, codepoint);
            this.addMiss(codepoint);
        }
        return index;
    }
    addMiss(codepoint) {
        if (this.misses.get(codepoint) === this.face)
            return;
        this.misses.set(codepoint, this.face);
        this.version++;
    }
    mirroredMiss(codepoint) {
        const face = this.misses.get(codepoint);
        if (face === undefined)
            throw new FontNeededError();
        this.face = face;
        return 0;
    }
    // add_face: index of the face in the set, -1 when nothing was added, PENDING while the selected
    // face's data loads.
    addFace(codepoint) {
        if (this.charmaps.length === MAX_FACES)
            return -1;
        const { family, bold, italic, language } = this.desc;
        const selection = this.selector.select(family, bold, italic, codepoint, language);
        this.listener?.selected?.(this, selection, codepoint);
        if (!selection)
            return -1;
        const uid = selection.record.uid;
        for (let i = 0; i < this.records.length; i++) {
            if (this.records[i].uid === uid)
                return i;
        }
        const face = this.source.open(selection.record);
        if (!face) {
            this.listener?.pending?.(this, selection.record);
            return PENDING;
        }
        this.records.push(selection.record);
        this.charmaps.push(new LibassCharmap(face));
        this.version++;
        return this.charmaps.length - 1;
    }
}
