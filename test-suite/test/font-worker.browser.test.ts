// The font worker unpacks WOFF2 files. Its bytes are those of the decoder, and the render worker
// reads a file itself when the font worker does not answer for it.

import {
  type FontWorkerHandle,
  type FromFontWorker,
  type ToFontWorker,
  WorkerClient,
  type WorkerClientOptions,
  type WorkerLike,
} from '@akemisub/core';
import { decodeFontContainer } from '@akemisub/text';
import { afterEach, describe, expect, it } from 'vitest';

const script = (family: string): string => `[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${family},20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,1,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,A line of text
`;

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const WOFF2_URL = new URL(
  '../../packages/text/test/fixtures/woff/SourceSans3-Latin.woff2',
  import.meta.url,
);
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url);
const CORE_WORKER_URL = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;
const FONT_WORKER_URL = new URL('../../packages/core/dist/worker/font-worker.js', import.meta.url)
  .href;
const clients: WorkerClient[] = [];
const workers: Worker[] = [];

// Vitest rewrites a dynamic import() to a call on a global that only its own pages define. The
// workers here are not made by vitest, so a wrapper module defines it before the worker runs.
function shimmed(href: string): string {
  const shim = URL.createObjectURL(
    new Blob(['globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };'], {
      type: 'text/javascript',
    }),
  );
  const source = `import ${JSON.stringify(shim)};
import ${JSON.stringify(href)};`;
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

function module(url: string): Worker {
  const worker = new Worker(url, { type: 'module' });
  workers.push(worker);
  return worker;
}

const bytesOf = async (url: URL): Promise<ArrayBuffer> => (await fetch(url)).arrayBuffer();

// Starts a worker, with the font files given to `create`
async function start(
  fonts: ArrayBuffer[],
  createFontWorker: WorkerClientOptions['createFontWorker'],
) {
  const events: string[] = [];
  const client = await WorkerClient.start({
    init: { width: 320, height: 180, backend: 'canvas2d' },
    createWorker: () => module(shimmed(CORE_WORKER_URL)) as unknown as WorkerLike,
    createCanvas: () => document.createElement('canvas').transferControlToOffscreen(),
    fonts: fonts.map((data) => ({ name: 'file', data })),
    ...(createFontWorker && { createFontWorker }),
    onEvent: (event) => events.push(String(event['type'])),
  });
  clients.push(client);
  return { client, events };
}

async function showLine(client: WorkerClient, family: string): Promise<void> {
  const { id } = await client.load(script(family));
  await client.select(id, 100);
}

// Starts a worker with one font file and shows a line in `family`
async function show(
  data: ArrayBuffer,
  family: string,
  createFontWorker: WorkerClientOptions['createFontWorker'],
) {
  const { client, events } = await start([data], createFontWorker);
  await showLine(client, family);
  return events;
}

// A font worker that answers every file with `data`, and counts the workers made
function standIn(data: ArrayBuffer) {
  const made = { count: 0, files: 0 };
  const create = (): FontWorkerHandle => {
    made.count++;
    return {
      postMessage: ({ port, fonts }) => {
        const answer = (id: number): void => {
          made.files++;
          port.postMessage({ id, data: data.slice(0) });
        };
        for (const font of fonts) answer(font.id);
        port.onmessage = (event: MessageEvent<{ id: number }>) => answer(event.data.id);
      },
      addEventListener: () => {},
      terminate: () => {},
    };
  };
  return { made, create };
}

afterEach(() => {
  for (const c of clients.splice(0)) c.destroy();
  for (const w of workers.splice(0)) w.terminate();
});

describe.runIf(supported)('font worker', () => {
  it('posts the bytes of the decoder, and leaves a broken file out', async () => {
    const packed = await bytesOf(WOFF2_URL);
    const expected = await decodeFontContainer(new Uint8Array(packed), { lazyGlyf: true });
    const broken = new TextEncoder().encode('wOF2 and nothing a decoder can read').buffer;
    const channel = new MessageChannel();
    const answers: FromFontWorker[] = [];
    const all = new Promise<void>((resolve) => {
      channel.port2.onmessage = (event: MessageEvent<FromFontWorker>) => {
        if (answers.push(event.data) === 3) resolve();
      };
    });
    const message: ToFontWorker = {
      port: channel.port1,
      fonts: [
        { id: 0, data: broken },
        { id: 3, data: packed.slice(0) },
      ],
    };
    module(shimmed(FONT_WORKER_URL)).postMessage(message, [channel.port1]);
    channel.port2.postMessage({ id: 7, data: packed });
    await all;
    expect(answers.map((f) => [f.id, f.data !== undefined])).toEqual([
      [0, false],
      [3, true],
      [7, true],
    ]);
    expect(new Uint8Array(answers[2]!.data!)).toEqual(expected);
  });

  it('gives the worker its fonts', async () => {
    const events = await show(await bytesOf(WOFF2_URL), 'Source Sans 3', () =>
      module(shimmed(FONT_WORKER_URL)),
    );
    expect(events).not.toContain('font-missing');
    expect(events).not.toContain('font-load-failed');
  });

  it('replaces the packed file with what the font worker answers', async () => {
    const { create } = standIn(await bytesOf(LATO_URL));
    const events = await show(await bytesOf(WOFF2_URL), 'Lato', create);
    expect(events).not.toContain('font-missing');
  });

  it('unpacks fonts added later in one font worker, made for the first', async () => {
    const { made, create } = standIn(await bytesOf(LATO_URL));
    const { client, events } = await start([], create);
    expect(made.count).toBe(0);
    await client.addFonts([WOFF2_URL.href]);
    await client.addFonts([{ name: 'again', data: await bytesOf(WOFF2_URL) }]);
    await showLine(client, 'Lato');
    expect(made).toEqual({ count: 1, files: 2 });
    expect(events).not.toContain('font-missing');
  });

  it('keeps the font worker of the start for later fonts', async () => {
    const { made, create } = standIn(await bytesOf(LATO_URL));
    const { client } = await start([await bytesOf(WOFF2_URL)], create);
    await client.addFonts([WOFF2_URL.href]);
    expect(made).toEqual({ count: 1, files: 2 });
  });

  // more than one font worker needs cores to spare
  it.runIf(navigator.hardwareConcurrency >= 4)('gives large files a font worker each', async () => {
    const large = (): ArrayBuffer => {
      const bytes = new Uint8Array(600 * 1024);
      bytes.set(new TextEncoder().encode('wOF2'));
      return bytes.buffer;
    };
    const lato = await bytesOf(LATO_URL);
    const atStart = standIn(lato);
    await start([large(), large()], atStart.create);
    expect(atStart.made).toEqual({ count: 2, files: 2 });
    const later = standIn(lato);
    const { client } = await start([], later.create);
    await client.addFonts([
      { name: 'a', data: large() },
      { name: 'b', data: large() },
      { name: 'c', data: large() },
    ]);
    expect(later.made.files).toBe(3);
  });

  it('reads a later file itself when the font worker does not load', async () => {
    const { client, events } = await start([], () => module('/no-such-font-worker.js'));
    const from = performance.now();
    await client.addFonts([WOFF2_URL.href]);
    await showLine(client, 'Source Sans 3');
    expect(events).not.toContain('font-missing');
    expect(performance.now() - from).toBeLessThan(8000);
  });

  it('reads the file itself when the font worker does not load', async () => {
    const start = performance.now();
    const events = await show(await bytesOf(WOFF2_URL), 'Source Sans 3', () =>
      module('/no-such-font-worker.js'),
    );
    expect(events).not.toContain('font-missing');
    expect(performance.now() - start).toBeLessThan(8000);
  });

  it('reports a broken font as it does without a font worker', async () => {
    const broken = () => new TextEncoder().encode('wOF2 and nothing a decoder can read').buffer;
    const without = await show(broken(), 'Lato', undefined);
    const withOne = await show(broken(), 'Lato', () => module(shimmed(FONT_WORKER_URL)));
    expect(without).toContain('font-load-failed');
    expect(withOne).toContain('font-load-failed');
  });
});
