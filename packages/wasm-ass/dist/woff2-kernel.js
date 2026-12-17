// The WOFF2 decoder of the module (c/woff2.c): the Brotli decoder and the glyf and loca rebuild,
// behind the `Woff2Kernel` interface of @akemisub/text. It runs in an instance of its own, so the
// memory it needs for a large font does not touch the mask region of the first one. Every method
// that cannot finish says so and the TypeScript decoder does the work.
const ERR_DICTIONARY = 1;
const ERR_OUTPUT = 4;
/** Size of the RFC 7932 static dictionary. */
const DICTIONARY_BYTES = 122784;
/** The memory of the instance is dropped after a font when it grew beyond this. */
const KEEP_MEMORY_BYTES = 64 * 1024 * 1024;
/** The largest glyf table asked for, so a bad directory entry cannot ask for the whole memory. */
const MAX_GLYF_BYTES = 256 * 1024 * 1024;
export class WasmAssWoff2Kernel {
    module;
    exports = null;
    failed = false;
    // streams being decoded: the memory of one is not released while another needs it
    decoding = 0;
    chain = Promise.resolve();
    constructor(module) {
        this.module = module;
    }
    /** Bytes the memory of the instance holds now, 0 before the first use. */
    get memoryBytes() {
        return this.exports?.memory.buffer.byteLength ?? 0;
    }
    async brotli(compressed, out, dictionary, pause, pauseMs) {
        // one stream at a time: the decoder keeps its state in the module
        const turn = this.chain.then(() => this.decode(compressed, out, dictionary, pause, pauseMs));
        this.chain = turn.catch(() => undefined);
        return turn;
    }
    glyf(table, locaLength, glyfLength) {
        const e = this.open();
        if (!e || !(glyfLength >= 0) || glyfLength > MAX_GLYF_BYTES)
            return null;
        const data = e.alloc(table.length);
        if (!data)
            return null;
        new Uint8Array(e.memory.buffer, data, table.length).set(table);
        // the directory gives the size of the rebuilt table; a wrong one costs a second try
        let capacity = glyfLength + 4096;
        for (let attempt = 0; attempt < 4; attempt++) {
            const status = e.glyf(data, table.length, locaLength, capacity);
            if (status === 0)
                break;
            if (status !== ERR_OUTPUT || capacity > MAX_GLYF_BYTES)
                return null;
            capacity *= 2;
            if (attempt === 3)
                return null;
        }
        const buffer = e.memory.buffer;
        const numGlyphs = e.glyfResult(4);
        return {
            glyf: new Uint8Array(buffer, e.glyfResult(0), e.glyfResult(1)),
            offsets: new Uint32Array(buffer, e.glyfResult(2), numGlyphs + 1).slice(),
            xMins: new Int16Array(buffer, e.glyfResult(3), numGlyphs).slice(),
            numGlyphs,
            indexFormat: e.glyfResult(5),
        };
    }
    release() {
        if (this.decoding > 0 || !this.exports)
            return;
        this.exports.release();
        if (this.exports.memory.buffer.byteLength > KEEP_MEMORY_BYTES)
            this.exports = null;
    }
    async decode(compressed, out, dictionary, pause, pauseMs) {
        const e = this.open();
        if (!e)
            return false;
        this.decoding++;
        try {
            const input = e.alloc(compressed.length);
            const output = e.alloc(out.length);
            if (!input || !output)
                return false;
            new Uint8Array(e.memory.buffer, input, compressed.length).set(compressed);
            let dictionaryPtr = 0;
            let status = e.brotliBegin(input, compressed.length, output, out.length, 0);
            let since = Date.now();
            while (status === 0) {
                const step = e.brotliStep();
                if (step === 1) {
                    if (Date.now() - since >= pauseMs) {
                        await pause();
                        since = Date.now();
                    }
                }
                else if (step === 0) {
                    // the output is read after the last step: the memory may have grown during it
                    out.set(new Uint8Array(e.memory.buffer, output, out.length));
                    return true;
                }
                else if (-step === ERR_DICTIONARY && dictionaryPtr === 0) {
                    // the stream uses the static dictionary: give it and decode from the start
                    const words = await dictionary();
                    if (words.length !== DICTIONARY_BYTES)
                        return false;
                    dictionaryPtr = e.alloc(DICTIONARY_BYTES);
                    if (!dictionaryPtr)
                        return false;
                    new Uint8Array(e.memory.buffer, dictionaryPtr, DICTIONARY_BYTES).set(words);
                    status = e.brotliBegin(input, compressed.length, output, out.length, dictionaryPtr);
                    since = Date.now();
                }
                else {
                    return false;
                }
            }
            return false;
        }
        finally {
            this.decoding--;
            this.release();
        }
    }
    open() {
        if (!this.exports && !this.failed) {
            try {
                const x = new WebAssembly.Instance(this.module).exports;
                const fn = (name) => x[name];
                this.exports = {
                    memory: x['memory'],
                    alloc: fn('wasm_ass_woff2_alloc'),
                    release: fn('wasm_ass_woff2_release'),
                    brotliBegin: fn('wasm_ass_brotli_begin'),
                    brotliStep: fn('wasm_ass_brotli_step'),
                    glyf: fn('wasm_ass_glyf'),
                    glyfResult: fn('wasm_ass_glyf_result'),
                };
            }
            catch {
                this.failed = true; // no memory for it: TypeScript decodes
            }
        }
        return this.exports;
    }
}
