// A worker that loads the HarfBuzz shaper and its WASM, for the browser test of lazy loading in a worker.
import { createHarfBuzzShaper } from '@akemisub/shaper-harfbuzz';

self.addEventListener('message', async (event: MessageEvent<{ wasm: string }>) => {
  try {
    const shaper = await createHarfBuzzShaper({ wasm: event.data.wasm });
    (self as unknown as Worker).postMessage({
      id: shaper.id,
      scripts: shaper.verifiedScripts.size,
    });
  } catch (error) {
    (self as unknown as Worker).postMessage({ error: String(error) });
  }
});
