// DecompressionStream access. The package builds without DOM types, so the API is declared here.
const support = new Map();
function streamCtor() {
    return globalThis.DecompressionStream;
}
/** True when DecompressionStream accepts the format; probed once per format. */
export function hasNativeDecompression(format) {
    let ok = support.get(format);
    if (ok === undefined) {
        const Ctor = streamCtor();
        ok = false;
        if (Ctor) {
            try {
                new Ctor(format);
                ok = true;
            }
            catch {
                ok = false;
            }
        }
        support.set(format, ok);
    }
    return ok;
}
/** Decompresses into `out`, which the stream must fill exactly. */
export async function nativeDecompressInto(format, data, out) {
    const Ctor = streamCtor();
    if (!Ctor)
        throw new Error('DecompressionStream is not available');
    const stream = new Ctor(format);
    const writer = stream.writable.getWriter();
    const written = writer.write(data).then(() => writer.close());
    // A read error is the one reported; keep the write side from raising an unhandled rejection.
    written.catch(() => undefined);
    const reader = stream.readable.getReader();
    let pos = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        if (!value)
            continue;
        if (pos + value.length > out.length)
            throw new Error('output exceeds the expected size');
        out.set(value, pos);
        pos += value.length;
    }
    await written;
    if (pos !== out.length)
        throw new Error('output is shorter than expected');
}
