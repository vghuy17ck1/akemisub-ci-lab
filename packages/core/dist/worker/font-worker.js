// Entry of the font worker: unpacks WOFF and WOFF2 files so that the render worker does not stop
// drawing for them, and so that those of `create` load while the render worker starts.
import { decodeFontContainer } from '@akemisub/text/load';
import { KernelHost } from '../kernels/kernel-host.js';
async function unpack(host, port, { id, data }) {
    let answer = { id };
    try {
        const woff2Kernel = host?.handle?.woff2Kernel?.();
        const bytes = await decodeFontContainer(new Uint8Array(data), {
            lazyGlyf: true,
            ...(woff2Kernel && { woff2Kernel }),
        });
        const whole = bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
        answer = { id, data: whole.buffer };
    }
    catch {
        // the render worker reads this file itself and reports the error
    }
    port.postMessage(answer, answer.data ? [answer.data] : []);
}
function serve({ port, fonts, kernels }) {
    const loading = kernels ? KernelHost.load('layout', 0, kernels) : Promise.resolve(null);
    // one file at a time: the kernel decodes in one memory and the decoder pauses
    let last = Promise.resolve();
    const add = (font) => {
        last = last.then(async () => unpack(await loading, port, font));
    };
    for (const font of fonts)
        add(font);
    port.onmessage = (event) => add(event.data);
}
globalThis.addEventListener('message', (event) => {
    serve(event.data);
});
