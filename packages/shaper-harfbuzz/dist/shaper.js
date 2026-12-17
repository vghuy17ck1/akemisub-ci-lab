import { DIRECTION_INVALID, DIRECTION_LTR, unicodeScripts, } from '@akemisub/text';
export class HarfBuzzShaper {
    id = '@akemisub/shaper-harfbuzz';
    verifiedScripts = new Set(unicodeScripts());
    hb;
    buffer;
    funcs;
    // font_data passed to the callbacks is an index here; WeakRefs let fonts be collected.
    slots = [];
    fonts = new WeakMap();
    released;
    languages = new Map();
    box = new Int32Array(4);
    origin = new Int32Array(2);
    scratch = 0; // malloc'd text and feature arrays
    scratchSize = 0;
    constructor(hb) {
        this.hb = hb;
        const x = hb.exports;
        this.buffer = x.hb_buffer_create();
        this.released = new FinalizationRegistry(({ slot, font }) => {
            x.hb_font_destroy(font);
            this.slots[slot] = undefined;
        });
        const funcs = x.hb_font_funcs_create();
        // Callbacks as libass sets them: everything comes from the ShapeFont's current funcs.
        x.hb_font_funcs_set_nominal_glyph_func(funcs, hb.addFunction((_f, data, unicode, glyph) => {
            const g = this.font(data).funcs.nominalGlyph(unicode);
            if (g === 0)
                return 0;
            this.hb.u32[glyph >>> 2] = g;
            return 1;
        }, 5), 0, 0);
        x.hb_font_funcs_set_variation_glyph_func(funcs, hb.addFunction((_f, data, unicode, selector, glyph) => {
            const g = this.font(data).funcs.variationGlyph(unicode, selector);
            if (g === 0)
                return 0;
            this.hb.u32[glyph >>> 2] = g;
            return 1;
        }, 6), 0, 0);
        x.hb_font_funcs_set_glyph_h_advance_func(funcs, hb.addFunction((_f, data, glyph) => this.font(data).funcs.hAdvance(glyph), 4), 0, 0);
        x.hb_font_funcs_set_glyph_v_advance_func(funcs, hb.addFunction((_f, data, glyph) => this.font(data).funcs.vAdvance(glyph), 4), 0, 0);
        // HarfBuzz zeroes x and y before calling; libass leaves them at 0.
        x.hb_font_funcs_set_glyph_h_origin_func(funcs, hb.addFunction(() => 1, 6), 0, 0);
        x.hb_font_funcs_set_glyph_v_origin_func(funcs, hb.addFunction((_f, data, glyph, px, py) => {
            this.font(data).funcs.vOrigin(glyph, this.origin);
            const i32 = this.hb.i32;
            i32[px >>> 2] = this.origin[0];
            i32[py >>> 2] = this.origin[1];
            return 1;
        }, 6), 0, 0);
        x.hb_font_funcs_set_glyph_extents_func(funcs, hb.addFunction((_f, data, glyph, extents) => {
            if (!this.font(data).funcs.extents(glyph, this.box))
                return 0;
            this.hb.i32.set(this.box, extents >>> 2);
            return 1;
        }, 5), 0, 0);
        this.funcs = funcs;
    }
    shape(run, out) {
        const font = run.font;
        if (!font)
            throw new TypeError('HarfBuzzShaper: run.font is not set');
        const x = this.hb.exports;
        const hbFont = this.hbFont(font);
        // libass update_hb_size. The WASM build has no hb_font_set_ppem, so Device tables do not apply.
        x.hb_font_set_scale(hbFont, font.xScale, font.yScale);
        const count = run.end - run.start;
        const features = run.features;
        const text = this.reserve((count + features.length * 4) * 4);
        const u32 = this.hb.u32;
        u32.set(run.text.subarray(run.start, run.end), text >>> 2);
        const feature = text + count * 4;
        for (let i = 0; i < features.length; i++) {
            const f = features[i];
            const p = (feature >>> 2) + i * 4; // hb_feature_t: tag, value, start, end
            u32[p] = f.tag;
            u32[p + 1] = f.value;
            u32[p + 2] = f.start;
            u32[p + 3] = f.end;
        }
        const b = this.buffer;
        x.hb_buffer_reset(b);
        x.hb_buffer_add_codepoints(b, text, count, run.offset - run.start, run.length);
        x.hb_buffer_set_direction(b, run.direction === DIRECTION_INVALID ? DIRECTION_LTR : run.direction);
        if (run.script !== 0)
            x.hb_buffer_set_script(b, run.script);
        if (run.language !== '')
            x.hb_buffer_set_language(b, this.language(run.language));
        x.hb_shape(hbFont, b, feature, features.length);
        const len = x.hb_buffer_get_length(b);
        const infos = x.hb_buffer_get_glyph_infos(b, 0) >>> 2;
        const positions = x.hb_buffer_get_glyph_positions(b, 0) >>> 2;
        const info = this.hb.u32;
        const pos = this.hb.i32;
        out.reserve(len);
        out.len = len;
        for (let i = 0; i < len; i++) {
            const g = infos + i * 5; // hb_glyph_info_t: codepoint, mask, cluster, var1, var2
            const p = positions + i * 5; // hb_glyph_position_t: x/y advance, x/y offset, var
            out.glyph[i] = info[g];
            out.cluster[i] = info[g + 2] + run.start;
            out.xAdvance[i] = pos[p];
            out.yAdvance[i] = pos[p + 1];
            out.xOffset[i] = pos[p + 2];
            out.yOffset[i] = pos[p + 3];
        }
    }
    font(slot) {
        const font = this.slots[slot]?.deref();
        if (!font)
            throw new Error(`HarfBuzzShaper: font ${slot} was released`);
        return font;
    }
    hbFont(font) {
        const cached = this.fonts.get(font);
        if (cached !== undefined)
            return cached;
        const x = this.hb.exports;
        const data = font.face.sfntData();
        const copy = x.malloc(data.length);
        this.hb.u8.set(data, copy);
        const blob = x.hb_blob_create(copy, data.length, HarfBuzzShaper.MEMORY_MODE_DUPLICATE, 0, 0);
        x.free(copy);
        const face = x.hb_face_create(blob, font.face.index);
        x.hb_blob_destroy(blob);
        const hbFont = x.hb_font_create(face);
        x.hb_face_destroy(face);
        let slot = this.slots.indexOf(undefined);
        if (slot < 0)
            slot = this.slots.length;
        this.slots[slot] = new WeakRef(font);
        x.hb_font_set_funcs(hbFont, this.funcs, slot, 0);
        this.fonts.set(font, hbFont);
        this.released.register(font, { slot, font: hbFont });
        return hbFont;
    }
    language(tag) {
        let language = this.languages.get(tag);
        if (language === undefined) {
            language = this.hb.language(tag);
            this.languages.set(tag, language);
        }
        return language;
    }
    /** Pointer to at least `size` bytes of scratch memory. */
    reserve(size) {
        if (size > this.scratchSize) {
            const x = this.hb.exports;
            if (this.scratch !== 0)
                x.free(this.scratch);
            this.scratchSize = Math.max(size, this.scratchSize * 2, 1024);
            this.scratch = x.malloc(this.scratchSize);
        }
        return this.scratch;
    }
    static MEMORY_MODE_DUPLICATE = 0;
}
