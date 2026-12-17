/** The HarfBuzz C functions this package calls. Pointers are byte offsets into `memory`. */
export interface HarfBuzzExports {
    readonly memory: WebAssembly.Memory;
    readonly __indirect_function_table: WebAssembly.Table;
    __wasm_call_ctors(): void;
    malloc(size: number): number;
    free(ptr: number): void;
    hb_blob_create(data: number, length: number, mode: number, user: number, destroy: number): number;
    hb_blob_destroy(blob: number): void;
    hb_face_create(blob: number, index: number): number;
    hb_face_destroy(face: number): void;
    hb_font_create(face: number): number;
    hb_font_destroy(font: number): void;
    hb_font_set_scale(font: number, x: number, y: number): void;
    hb_font_set_funcs(font: number, funcs: number, data: number, destroy: number): void;
    hb_font_funcs_create(): number;
    hb_font_funcs_set_nominal_glyph_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_font_funcs_set_variation_glyph_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_font_funcs_set_glyph_h_advance_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_font_funcs_set_glyph_v_advance_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_font_funcs_set_glyph_h_origin_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_font_funcs_set_glyph_v_origin_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_font_funcs_set_glyph_extents_func(funcs: number, f: number, user: number, destroy: number): void;
    hb_buffer_create(): number;
    hb_buffer_reset(buffer: number): void;
    hb_buffer_add_codepoints(buffer: number, text: number, length: number, offset: number, itemLength: number): void;
    hb_buffer_set_direction(buffer: number, direction: number): void;
    hb_buffer_set_script(buffer: number, script: number): void;
    hb_buffer_set_language(buffer: number, language: number): void;
    hb_buffer_get_length(buffer: number): number;
    hb_buffer_get_glyph_infos(buffer: number, length: number): number;
    hb_buffer_get_glyph_positions(buffer: number, length: number): number;
    hb_language_from_string(text: number, length: number): number;
    hb_shape(font: number, buffer: number, features: number, count: number): void;
}
/** Where harfbuzz.wasm comes from: a URL to fetch, its bytes, or a compiled module. */
export type WasmSource = string | URL | BufferSource | WebAssembly.Module;
export declare class HarfBuzz {
    readonly exports: HarfBuzzExports;
    private heap;
    private u8View;
    private i32View;
    private u32View;
    private constructor();
    static load(source: WasmSource): Promise<HarfBuzz>;
    /** Memory views, renewed when the heap has grown. */
    get u8(): Uint8Array;
    get i32(): Int32Array;
    get u32(): Uint32Array;
    /** Table index of a callback taking `params` i32 arguments and returning i32. */
    addFunction(fn: (...args: number[]) => number, params: number): number;
    /** Interned HarfBuzz language for a BCP 47 tag. */
    language(tag: string): number;
    private renewViews;
}
