// HarfBuzz's WebAssembly build from harfbuzzjs, loaded without harfbuzzjs's JavaScript so the
// caller picks where harfbuzz.wasm comes from.
export class HarfBuzz {
    exports;
    heap;
    u8View;
    i32View;
    u32View;
    constructor(exports) {
        this.exports = exports;
        this.heap = exports.memory.buffer;
        this.u8View = new Uint8Array(this.heap);
        this.i32View = new Int32Array(this.heap);
        this.u32View = new Uint32Array(this.heap);
    }
    static async load(source) {
        let memory;
        const abort = (what) => () => {
            throw new Error(`harfbuzz.wasm: ${what}`);
        };
        // The five host functions harfbuzzjs's Emscripten loader provides.
        const imports = {
            env: {
                _abort_js: abort('abort'),
                _emscripten_runtime_keepalive_clear: () => { },
                _setitimer_js: abort('setitimer'),
                emscripten_resize_heap: (size) => {
                    const m = memory;
                    const pages = Math.ceil((size - m.buffer.byteLength) / 65536);
                    try {
                        m.grow(pages);
                        return 1;
                    }
                    catch {
                        return 0;
                    }
                },
            },
            wasi_snapshot_preview1: { proc_exit: abort('exit') },
        };
        let instance;
        if (source instanceof WebAssembly.Module) {
            instance = await WebAssembly.instantiate(source, imports);
        }
        else if (typeof source === 'string' || source instanceof URL) {
            const response = await fetch(source);
            if (!response.ok)
                throw new Error(`harfbuzz.wasm: HTTP ${response.status} for ${source}`);
            instance = (await WebAssembly.instantiate(await response.arrayBuffer(), imports)).instance;
        }
        else {
            instance = (await WebAssembly.instantiate(source, imports)).instance;
        }
        const exports = instance.exports;
        memory = exports.memory;
        exports.__wasm_call_ctors();
        return new HarfBuzz(exports);
    }
    /** Memory views, renewed when the heap has grown. */
    get u8() {
        if (this.heap !== this.exports.memory.buffer)
            this.renewViews();
        return this.u8View;
    }
    get i32() {
        if (this.heap !== this.exports.memory.buffer)
            this.renewViews();
        return this.i32View;
    }
    get u32() {
        if (this.heap !== this.exports.memory.buffer)
            this.renewViews();
        return this.u32View;
    }
    /** Table index of a callback taking `params` i32 arguments and returning i32. */
    addFunction(fn, params) {
        // A one-function module that imports `fn` and exports it with a wasm signature, as
        // Emscripten's convertJsFunctionToWasm does; tables only hold wasm functions.
        const type = [0x01, 0x60, params, ...new Array(params).fill(0x7f), 0x01, 0x7f];
        // biome-ignore format: one module section per line
        const bytes = new Uint8Array([
            0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // magic, version
            0x01, type.length, ...type, // type section
            0x02, 0x07, 0x01, 0x01, 0x65, 0x01, 0x66, 0x00, 0x00, // import "e" "f" as function 0
            0x07, 0x05, 0x01, 0x01, 0x66, 0x00, 0x00, // export function 0 as "f"
        ]);
        const wrapped = new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: { f: fn } });
        const table = this.exports.__indirect_function_table;
        const index = table.grow(1);
        table.set(index, wrapped.exports['f']);
        return index;
    }
    /** Interned HarfBuzz language for a BCP 47 tag. */
    language(tag) {
        const bytes = new TextEncoder().encode(tag);
        const ptr = this.exports.malloc(bytes.length);
        this.u8.set(bytes, ptr);
        const language = this.exports.hb_language_from_string(ptr, bytes.length);
        this.exports.free(ptr);
        return language;
    }
    renewViews() {
        this.heap = this.exports.memory.buffer;
        this.u8View = new Uint8Array(this.heap);
        this.i32View = new Int32Array(this.heap);
        this.u32View = new Uint32Array(this.heap);
    }
}
