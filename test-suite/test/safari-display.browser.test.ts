// Lab-only probe, with no assertions. For each backend it shows what the page displays under a
// one-line ASS event (a screenshot, and how many screenshot pixels the canvas changes) and which
// ways of reading a canvas the browser allows, so a read limit can be told from a display bug.
import { SubtitleEngine } from '@akemisub/core';
import { afterEach, describe, it } from 'vitest';
import { commands, page, server } from 'vitest/browser';
import { afterFrames } from '../src/browser-engine.ts';
import {
  cleanup,
  engines,
  HEADER,
  lato,
  loadSource,
  makeContainer,
  makeVideo,
  seekTo,
  settle,
  supported,
  tracker,
} from '../src/video-fixture.ts';

const SCRIPT = `${HEADER(320, 180)}Dialogue: 0,0:00:00.00,0:00:04.00,Default,,0,0,0,,Probe line
`;
const label = (import.meta.env['VITE_LAB_LABEL'] as string | undefined) ?? 'local';

afterEach(cleanup);

type Source = HTMLCanvasElement | OffscreenCanvas;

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
const wanted = /safari|webkit/.test(label) || server.browser === 'webkit';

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
      const container = makeContainer(320, 180);
      const video = makeVideo(container, 'inset:0;width:100%;height:100%');
      await loadSource(video);
      const events: string[] = [];
      try {
        const engine = await SubtitleEngine.create({
          video,
          container,
          createWorker: tracker.create,
          backend,
          defaultFamily: 'Lato',
        });
        engines.push(engine);
        engine.on('error', (e) => events.push(`error ${e.error.code}: ${e.error.message}`));
        engine.on('backendchange', (e) => events.push(`backendchange ${e.to}`));
        await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
        await engine.select(await engine.load({ text: SCRIPT }));
        await seekTo(video, 1);
        await settle(engine);
        await afterFrames();
        log(`${backend} stats ${JSON.stringify(engine.stats())}`);
        log(`${backend} events ${JSON.stringify(events)}`);
        log(
          `${backend} video currentTime=${video.currentTime} paused=${video.paused} readyState=${video.readyState}`,
        );
        const canvases = [...container.querySelectorAll('canvas')];
        log(`${backend} canvases ${canvases.map((c) => `${c.width}x${c.height}`).join(' ')}`);
        for (const [index, canvas] of canvases.entries()) await tryReads(`${backend}#${index}`, canvas);
        await displayDiff(backend, container);
      } catch (error) {
        log(`${backend} failed: ${fail(error)} events=${JSON.stringify(events)}`);
      }
    });
  }
});
