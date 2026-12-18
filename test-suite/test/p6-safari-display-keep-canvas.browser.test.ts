// Lab only, for the park question on Safari (p6-safari-display-keep-canvas): cleanup removes the video and keeps the page canvas. Writes test-suite/results/p6-safari-display-keep-canvas.txt.
// Original header: no assertions. For each backend it shows what the page displays under a
// one-line ASS event (a screenshot, and how many screenshot pixels the canvas changes) and which
// ways of reading a canvas the browser allows, so a read limit can be told from a display bug.
import { endParkedWorkers, SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { afterAll, afterEach, describe, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import { afterFrames } from '../src/browser-engine.ts';
import { Trace } from './p-trace.ts';
import {
  cleanup,
  engines,
  HEADER,
  lato,
  loadSource,
  makeVideo,
  releaseVideo,
  seekTo,
  settle,
  supported,
  tracker,
} from '../src/video-fixture.ts';

const SCRIPT = `${HEADER(320, 180)}Dialogue: 0,0:00:00.00,0:00:04.00,Default,,0,0,0,,Probe line
`;
const label = (import.meta.env['VITE_LAB_LABEL'] as string | undefined) ?? 'local';

const trace = new Trace('test-suite/results/p6-safari-display-keep-canvas.txt');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Not the fixture's container, so cleanup leaves it and this probe decides what goes
function ownContainer(): HTMLElement {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  return container;
}
let current: { container: HTMLElement; video: HTMLVideoElement } | undefined;
afterEach(async () => {
  trace.step('cleanup begin');
  const at = current;
  current = undefined;
  if (at) for (const c of at.container.querySelectorAll('canvas')) c.remove = () => {};
  if (at) {
    releaseVideo(at.video);
    at.video.remove();
  }
  if (at) at.container.style.visibility = 'hidden';
  await cleanup();
  trace.step('cleanup end');
  await trace.save();
});
// the worker's ticks after the last destroy
afterAll(async () => {
  await sleep(5000);
  trace.step('end of file');
  await trace.save();
});

type Source = HTMLCanvasElement | OffscreenCanvas;

// One channel for the traces of all workers of this page
const channel = new BroadcastChannel('akemisub-p2');
channel.onmessage = (event: MessageEvent<{ id: string; at: number; text: string }>) =>
  trace.stepAt(event.data.at, `worker ${event.data.id}: ${event.data.text}`);
let workerCount = 0;
trace.step(`epoch at 0 ms: ${new Date().toISOString()}`);

// The product worker with a trace module in front of it. It is one function for every engine, so
// a parked worker is taken again, as with tracker.create.
function createWorker(): WorkerLike {
  const name = `w${++workerCount}`;
  const worker = new Worker(new URL('./p6-safari-display-worker.ts', import.meta.url), {
    type: 'module',
    name,
  });
  tracker.created++;
  tracker.all.push(worker);
  trace.step(`page: made worker ${name}`);
  const post = worker.postMessage.bind(worker) as (message: { type?: string }, transfer?: Transferable[]) => void;
  worker.postMessage = ((message: { type?: string }, transfer?: Transferable[]) => {
    if (message.type !== 'frame') trace.step(`page: send ${message.type} to ${name}`);
    if (message.type === 'destroy') tracker.destroying.add(worker);
    post(message, transfer);
  }) as Worker['postMessage'];
  let received = 0;
  worker.addEventListener('message', (event) => {
    if (++received < 200) trace.step(`page: got ${(event.data as { type?: string })?.type} from ${name}`);
  });
  const terminate = worker.terminate.bind(worker);
  worker.terminate = () => {
    tracker.terminated++;
    trace.step(`page: terminate ${name}`);
    terminate();
  };
  return worker as unknown as WorkerLike;
}

const log = (text: string) => console.log(`PROBE display ${text}`);
const fail = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

function lit(data: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) n++;
  return n;
}

function domCopy(width: number, height: number): CanvasRenderingContext2D {
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  return copy.getContext('2d') as CanvasRenderingContext2D;
}

// Each way to get the pixels of a canvas, with the lit pixel count or the error it throws
const reads: [string, (source: Source) => Promise<number>][] = [
  [
    'drawImage to a page canvas',
    async (s) => {
      const ctx = domCopy(s.width, s.height);
      ctx.drawImage(s, 0, 0);
      return lit(ctx.getImageData(0, 0, s.width, s.height).data);
    },
  ],
  [
    'drawImage to an OffscreenCanvas',
    async (s) => {
      const ctx = new OffscreenCanvas(s.width, s.height).getContext('2d') as OffscreenCanvasRenderingContext2D;
      ctx.drawImage(s, 0, 0);
      return lit(ctx.getImageData(0, 0, s.width, s.height).data);
    },
  ],
  [
    'createImageBitmap',
    async (s) => {
      const bitmap = await createImageBitmap(s);
      const ctx = domCopy(s.width, s.height);
      ctx.drawImage(bitmap, 0, 0);
      return lit(ctx.getImageData(0, 0, s.width, s.height).data);
    },
  ],
  [
    'toBlob',
    async (s) => {
      if (!(s instanceof HTMLCanvasElement)) throw new Error('not a page canvas');
      const blob = await new Promise<Blob | null>((resolve) => s.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('toBlob gave nothing');
      const ctx = domCopy(s.width, s.height);
      ctx.drawImage(await createImageBitmap(blob), 0, 0);
      return lit(ctx.getImageData(0, 0, s.width, s.height).data);
    },
  ],
];

async function tryReads(name: string, source: Source): Promise<void> {
  for (const [method, read] of reads) {
    try {
      log(`${name} read ${method}: ok lit=${await read(source)}`);
    } catch (error) {
      log(`${name} read ${method}: ${fail(error)}`);
    }
  }
}

async function shotPixels(container: HTMLElement): Promise<{ png: string; data: Uint8ClampedArray }> {
  const png = await page.screenshot({ element: container, base64: true, save: false });
  const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const ctx = domCopy(bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  return { png, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
}

// How many pixels of the screenshot the engine's canvases change, shown against the same page
// with the canvases hidden
async function displayDiff(name: string, container: HTMLElement): Promise<void> {
  try {
    const shown = await shotPixels(container);
    await commands.writeFile(
      `test-suite/results/frames/display-${label}-${name}.png`,
      shown.png,
      'base64',
    );
    const canvases = [...container.querySelectorAll('canvas')];
    for (const c of canvases) c.style.visibility = 'hidden';
    await afterFrames();
    const hidden = await shotPixels(container);
    for (const c of canvases) c.style.visibility = '';
    let diff = 0;
    for (let i = 0; i < shown.data.length && i < hidden.data.length; i += 4) {
      if (
        shown.data[i] !== hidden.data[i] ||
        shown.data[i + 1] !== hidden.data[i + 1] ||
        shown.data[i + 2] !== hidden.data[i + 2]
      ) {
        diff++;
      }
    }
    log(`${name} screenshot ${shown.data.length / 4} px, ${diff} px differ with the canvases hidden`);
  } catch (error) {
    log(`${name} screenshot: ${fail(error)}`);
  }
}

// What loseContext does on a page OffscreenCanvas: the lost event and the time it takes
async function loseProbe(id: 'webgl2' | 'webgl'): Promise<void> {
  const start = performance.now();
  try {
    const canvas = new OffscreenCanvas(64, 64);
    const context = canvas.getContext(id) as WebGLRenderingContext | null;
    const extension = context?.getExtension('WEBGL_lose_context');
    if (!extension) {
      log(`lose-${id}: no context or no WEBGL_lose_context`);
      return;
    }
    const lost = new Promise<string>((resolve) => {
      canvas.addEventListener('webglcontextlost', () => resolve('lost event'), { once: true });
      setTimeout(() => resolve('no lost event in 3 s'), 3000);
    });
    extension.loseContext();
    log(`lose-${id}: ${await lost} after ${Math.round(performance.now() - start)} ms, isContextLost=${context?.isContextLost()}`);
  } catch (error) {
    log(`lose-${id}: ${fail(error)} after ${Math.round(performance.now() - start)} ms`);
  }
}

// The other browsers have no use for it
// only the Safari job of macOS 26
const wanted = /macos-26-(safari|webkit)/.test(label);

describe.runIf(wanted)('Safari display probe', () => {
  it('loses a context on a page OffscreenCanvas', { timeout: 60_000 }, async () => {
    await loseProbe('webgl2');
    await loseProbe('webgl');
  });

  it('reads plain canvases, as a control', { timeout: 60_000 }, async () => {
    const flat = document.createElement('canvas');
    flat.width = 64;
    flat.height = 64;
    (flat.getContext('2d') as CanvasRenderingContext2D).fillRect(0, 0, 64, 64);
    await tryReads('control-2d', flat);
    const gl = new OffscreenCanvas(64, 64);
    const context = gl.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!context) {
      log('control-webgl2 has no context');
      return;
    }
    context.clearColor(1, 0, 0, 1);
    context.clear(context.COLOR_BUFFER_BIT);
    await tryReads('control-webgl2-same-task', gl);
    try {
      const pixel = new Uint8Array(4);
      context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
      log(`control-webgl2 readPixels: ok ${pixel.join(',')}`);
    } catch (error) {
      log(`control-webgl2 readPixels: ${fail(error)}`);
    }
    await afterFrames();
    await tryReads('control-webgl2-later', gl);
  });

  for (const backend of ['auto', 'webgl2', 'webgl1', 'canvas2d'] as const) {
    it(`shows a line with ${backend}`, { timeout: 60_000 }, async () => {
      if (!supported) {
        log(`${backend}: no transferControlToOffscreen`);
        return;
      }
      trace.step(`${backend}: test start`);
      const container = ownContainer();
      const video = makeVideo(container, 'inset:0;width:100%;height:100%');
      current = { container, video };
      await loadSource(video);
      trace.step(`${backend}: video loaded`);
      await trace.save();
      const events: string[] = [];
      try {
        trace.step(`${backend}: SubtitleEngine.create begin`);
        const engine = await SubtitleEngine.create({
          video,
          container,
          createWorker: createWorker,
          backend,
          defaultFamily: 'Lato',
        });
        trace.step(`${backend}: SubtitleEngine.create end`);
        await trace.save();
        engines.push(engine);
        engine.on('error', (e) => events.push(`error ${e.error.code}: ${e.error.message}`));
        engine.on('backendchange', (e) => events.push(`backendchange ${e.to}`));
        await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
        trace.step(`${backend}: setFonts done`);
        const id = await engine.load({ text: SCRIPT });
        trace.step(`${backend}: load done`);
        await engine.select(id);
        trace.step(`${backend}: select done`);
        await trace.save();
        await seekTo(video, 1);
        trace.step(`${backend}: seek done`);
        await settle(engine);
        trace.step(`${backend}: settle done`);
        await afterFrames();
        trace.step(`${backend}: frames done`);
        await trace.save();
        log(`${backend} stats ${JSON.stringify(engine.stats())}`);
        log(`${backend} events ${JSON.stringify(events)}`);
        log(
          `${backend} video currentTime=${video.currentTime} paused=${video.paused} readyState=${video.readyState}`,
        );
        const canvases = [...container.querySelectorAll('canvas')];
        log(`${backend} canvases ${canvases.map((c) => `${c.width}x${c.height}`).join(' ')}`);
        for (const [index, canvas] of canvases.entries()) await tryReads(`${backend}#${index}`, canvas);
        trace.step(`${backend}: reads done`);
        await displayDiff(backend, container);
        trace.step(`${backend}: display diff done`);
      } catch (error) {
        trace.step(`${backend}: failed ${fail(error)}`);
        log(`${backend} failed: ${fail(error)} events=${JSON.stringify(events)}`);
      }
    });
  }
});
