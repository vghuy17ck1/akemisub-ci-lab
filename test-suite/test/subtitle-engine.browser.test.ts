// The engine in a browser: a real module worker, a canvas in the container, a video element whose
// time the test controls.
import {
  type EngineEventMap,
  type EngineOptions,
  endParkedWorkers,
  type FrameDone,
  SubtitleEngine,
  type SubtitleTrack,
  type WorkerLike,
} from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { webgpuBroken } from '../src/gpu-features.ts';

const SCRIPT = `[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,One
Dialogue: 0,0:00:03.00,0:00:05.00,Default,,0,0,0,,Two
`;

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

function createWorker(): WorkerLike {
  const worker = new Worker(new URL('../../packages/core/dist/worker/worker.js', import.meta.url), {
    type: 'module',
  });
  workers.push(worker);
  return worker as unknown as WorkerLike;
}

// A video with no media, whose current time the test sets.
function fakeVideo(): { video: HTMLVideoElement; seek(seconds: number): void } {
  const video = document.createElement('video');
  let time = 0;
  Object.defineProperty(video, 'currentTime', { get: () => time });
  // no frame callbacks without media: the test seeks
  Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
  return {
    video,
    seek(seconds) {
      time = seconds;
      video.dispatchEvent(new Event('seeked'));
    },
  };
}

async function start(extra: Partial<EngineOptions> = {}) {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  elements.push(container);
  const { video, seek } = fakeVideo();
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker,
    defaultFamily: 'Lato',
    backend: 'canvas2d',
    ...extra,
  });
  engines.push(engine);
  await engine.setFonts({
    fonts: [
      {
        name: 'Lato',
        data: await (
          await fetch(new URL('../fonts/files/Lato-Regular.ttf', import.meta.url))
        ).arrayBuffer(),
      },
    ],
  });
  return { engine, container, seek };
}

function lit(container: HTMLElement): number {
  const canvas = container.querySelector('canvas');
  if (!canvas) return -1;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) n++;
  return n;
}

beforeEach(endParkedWorkers);

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of workers.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

describe.runIf(!supported)('without transferControlToOffscreen', () => {
  it('rejects with not-supported instead of a TypeError', async () => {
    const container = document.createElement('div');
    await expect(
      SubtitleEngine.create({ video: document.createElement('video'), container, createWorker }),
    ).rejects.toMatchObject({ code: 'not-supported' });
  });
});

describe.runIf(supported)('subtitle engine', () => {
  it('draws the track for the video time and follows seeks', async () => {
    const { engine, container, seek } = await start();
    const track = await engine.load({ text: SCRIPT });
    expect(track).toMatchObject({ type: 'ass', events: 2 });
    await engine.select(track);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    seek(2.5);
    await expect.poll(() => lit(container)).toBe(0);
    seek(3.5);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    expect(engine.selected?.id).toBe(track.id);
    await engine.select(null);
    await expect.poll(() => lit(container)).toBe(0);
  });

  it('loads the font files given at creation', async () => {
    const container = document.createElement('div');
    container.style.cssText = 'position:relative;width:320px;height:180px';
    document.body.append(container);
    elements.push(container);
    const { video, seek } = fakeVideo();
    const data = await (
      await fetch(new URL('../fonts/files/Lato-Regular.ttf', import.meta.url))
    ).arrayBuffer();
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker,
      defaultFamily: 'Lato',
      backend: 'canvas2d',
      fonts: { fonts: [{ name: 'Lato', data }] },
    });
    engines.push(engine);
    const missing: unknown[] = [];
    engine.on('font-missing', (event) => missing.push(event));
    await engine.select(await engine.load({ text: SCRIPT }));
    seek(0.5);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    expect(missing).toHaveLength(0);
  });

  it('puts the canvas in the container and removes it on destroy', async () => {
    const { engine, container } = await start();
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    engine.destroy();
    engine.destroy();
    expect(container.querySelectorAll('canvas')).toHaveLength(0);
    await expect(engine.load({ text: SCRIPT })).rejects.toMatchObject({ code: 'invalid-state' });
  });

  it('applies the time offset and re-renders when options change', async () => {
    const { engine, container, seek } = await start();
    await engine.select(await engine.load({ text: SCRIPT }));
    seek(2.5);
    await expect.poll(() => lit(container)).toBe(0);
    // an offset of 600 ms puts the video time of 2.5 s inside the second event
    await engine.setOptions({ timeOffset: 600 });
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    await engine.setOptions({ timeOffset: 0 });
    await expect.poll(() => lit(container)).toBe(0);
    seek(1);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    const small = lit(container);
    await engine.setOptions({ fontScale: 2 });
    await expect.poll(() => lit(container)).toBeGreaterThan(small * 2);
  });

  it('rejects bad options and unknown tracks with typed errors', async () => {
    const { engine } = await start({ maxEvents: 1 });
    await expect(engine.setOptions({ fontScale: -1 })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    await expect(engine.load({ text: SCRIPT })).rejects.toMatchObject({ code: 'too-large' });
    await expect(engine.load({ text: 'hello' })).rejects.toMatchObject({
      code: 'unknown-track-type',
    });
    await expect(
      engine.load({ url: new URL('./missing.ass', location.href) }),
    ).rejects.toMatchObject({
      code: 'track-load-failed',
    });
    await expect(engine.load({})).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(engine.select({ id: 99 } as SubtitleTrack)).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    await expect(engine.setShaper({ module: '@akemisub/shaper-harfbuzz' })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('loads the HarfBuzz shaper module and its WASM inside the worker', async () => {
    const { engine } = await start();
    await engine.setShaper({
      module: new URL('../../packages/shaper-harfbuzz/dist/index.js', import.meta.url),
      wasm: new URL('../../packages/shaper-harfbuzz/dist/harfbuzz.wasm', import.meta.url),
    });
    await engine.select(await engine.load({ text: SCRIPT }));
    await engine.setShaper(null);
  });

  it('reports cueenter, cueexit, render and stats only to listeners', async () => {
    const { engine, seek } = await start({ statsIntervalMs: 50 });
    const seen: string[] = [];
    const renders: number[] = [];
    const stats: number[] = [];
    engine.on('cueenter', (e) => seen.push(`enter ${e.cue.text}`));
    engine.on('cueexit', (e) => seen.push(`exit ${e.cue.text}`));
    engine.on('render', (e) => renders.push(e.timeMs));
    engine.on('stats', (e) => stats.push(e.stats.framesRequested));
    await engine.select(await engine.load({ text: SCRIPT }));
    await expect.poll(() => seen).toEqual(['enter One']);
    seek(3.5);
    await expect.poll(() => seen).toEqual(['enter One', 'exit One', 'enter Two']);
    expect(renders.length).toBeGreaterThan(1);
    await expect.poll(() => stats.length).toBeGreaterThan(0);
    const s = engine.stats();
    expect(s).toMatchObject({ backend: 'canvas2d', workerRestarts: 0 });
    expect(s.framesRequested).toBeGreaterThan(1);
    expect(s.framesDrawn).toBeGreaterThan(0);
  });

  it('counts a busy reply as a dropped frame and leaves the render stats alone', async () => {
    const { engine } = await start();
    await engine.select(await engine.load({ text: SCRIPT }));
    await expect.poll(() => engine.stats().activeEvents).toBe(1);
    const renders: number[] = [];
    engine.on('render', (e) => renders.push(e.timeMs));
    const before = engine.stats();
    const busy: FrameDone = {
      type: 'frame',
      seq: 99,
      timeMs: 500,
      changed: false,
      busy: true,
      renderMs: 0,
      presentMs: 0,
      activeEvents: 0,
      replayedEvents: 0,
      cacheHits: 0,
      cacheMisses: 0,
      rasterJobs: 0,
    };
    (engine as unknown as { frameDone(frame: FrameDone): void }).frameDone(busy);
    const after = engine.stats();
    expect(after.framesGpuBusy).toBe(before.framesGpuBusy + 1);
    expect(after.framesDropped).toBe(before.framesDropped + 1);
    expect(after.averageRenderMs).toBe(before.averageRenderMs);
    expect(after.averagePresentMs).toBe(before.averagePresentMs);
    expect(after.activeEvents).toBe(1);
    expect(renders).toEqual([]);
  });

  it('averages the draw time over the frames it counts', async () => {
    const { engine } = await start();
    await engine.select(await engine.load({ text: SCRIPT }));
    await expect.poll(() => engine.stats().activeEvents).toBe(1);
    const internals = engine as unknown as { frameDone(frame: FrameDone): void };
    const done = (presentMs: number): FrameDone => ({
      type: 'frame',
      seq: 98,
      timeMs: 500,
      changed: presentMs > 0,
      renderMs: 2,
      presentMs,
      activeEvents: 1,
      replayedEvents: 0,
      cacheHits: 0,
      cacheMisses: 0,
      rasterJobs: 0,
    });
    const before = engine.stats();
    const frames = before.framesDrawn + before.framesUnchanged;
    const sum = before.averagePresentMs * frames;
    internals.frameDone(done(6));
    internals.frameDone(done(0));
    expect(engine.stats().averagePresentMs).toBeCloseTo((sum + 6) / (frames + 2), 9);
  });

  it('counts a frame skipped for a busy GPU once, not once per retry', async () => {
    const { engine } = await start();
    await engine.select(await engine.load({ text: SCRIPT }));
    await expect.poll(() => engine.stats().activeEvents).toBe(1);
    const internals = engine as unknown as { frameDone(frame: FrameDone): void; retrySeq: number };
    const busy = (seq: number): FrameDone => ({
      type: 'frame',
      seq,
      timeMs: 500,
      changed: false,
      busy: true,
      renderMs: 0,
      presentMs: 0,
      activeEvents: 0,
      replayedEvents: 0,
      cacheHits: 0,
      cacheMisses: 0,
      rasterJobs: 0,
    });
    const before = engine.stats();
    internals.frameDone(busy(99));
    // the retry is asked for after a short wait, and the GPU is still busy when it is drawn
    await expect.poll(() => internals.retrySeq).toBeGreaterThan(-1);
    internals.frameDone(busy(internals.retrySeq));
    const after = engine.stats();
    expect(after.framesGpuBusy).toBe(before.framesGpuBusy + 1);
    expect(after.framesDropped).toBe(before.framesDropped + 1);
    expect(after.framesRequested).toBe(before.framesRequested);
  });

  it('starts a new worker after a crash, with the fonts and the track back', async () => {
    const { engine, container, seek } = await start();
    const events: string[] = [];
    engine.on('backend-lost', () => events.push('lost'));
    engine.on('backend-selected', () => events.push('selected'));
    engine.on('backendchange', (e) => events.push(`change ${e.from}>${e.to}`));
    engine.on('error', (e) => events.push(`error ${e.error.code}`));
    await engine.select(await engine.load({ text: SCRIPT }));
    seek(1);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);

    const first = workers[0] as Worker;
    first.dispatchEvent(new Event('error'));
    await expect.poll(() => engine.stats().workerRestarts, { timeout: 10_000 }).toBe(1);
    expect(events).toEqual([
      'error worker-failed',
      'lost',
      'change canvas2d>undefined',
      'selected',
      'change undefined>canvas2d',
    ]);
    expect(workers).toHaveLength(2);
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    seek(2.5);
    await expect.poll(() => lit(container)).toBe(0);
  });

  it('starts on the next tier when the worker reports a lost backend', async (ctx) => {
    if (await webgpuBroken())
      return ctx.skip('auto picks WebGPU here, and its device cannot finish a frame');
    const { engine, container, seek } = await start({ backend: 'auto' });
    await expect.poll(() => engine.stats().backend, { timeout: 5000 }).toBeDefined();
    const changes: string[] = [];
    engine.on('backendchange', (e) => changes.push(`${e.from}>${e.to}`));
    await engine.select(await engine.load({ text: SCRIPT }));
    const first = engine.stats().backend;
    if (first === 'canvas2d') return ctx.skip();
    seek(1);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);

    (workers[0] as Worker).dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'backend-lost', reason: 'lost for the test', backend: first },
      }),
    );
    await expect.poll(() => engine.stats().workerRestarts, { timeout: 10_000 }).toBe(1);
    await expect.poll(() => engine.stats().backend, { timeout: 5000 }).toBeDefined();
    const second = engine.stats().backend;
    expect(second).not.toBe(first);
    expect(changes).toEqual([`${first}>undefined`, `undefined>${second}`]);
    expect(workers).toHaveLength(2);
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
  });

  it('passes over the tier the worker reports lost before the page knows its tier', async (ctx) => {
    const { engine } = await start({ backend: 'auto' });
    // the report of the tier comes after the first frames, so the page does not know it yet
    if (engine.stats().backend !== undefined) return ctx.skip();
    (workers[0] as Worker).dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'backend-lost', reason: 'lost for the test', backend: 'webgpu' },
      }),
    );
    await expect.poll(() => engine.stats().workerRestarts, { timeout: 10_000 }).toBe(1);
    await expect.poll(() => engine.stats().backend, { timeout: 5000 }).toBeDefined();
    expect(engine.stats().backend).not.toBe('webgpu');
  });

  it('frees the new worker when destroy runs during a restart', async () => {
    const { engine, container } = await start();
    await engine.select(await engine.load({ text: SCRIPT }));
    (workers[0] as Worker).dispatchEvent(new Event('error'));
    // the restart has made its worker and is waiting for it to start
    expect(workers).toHaveLength(2);
    let terminated = false;
    const second = workers[1] as Worker;
    const terminate = second.terminate.bind(second);
    second.terminate = () => {
      terminated = true;
      terminate();
    };
    await engine.destroy();
    // the client of the new worker ends when it is up, and parks the worker
    await expect
      .poll(
        () => {
          endParkedWorkers();
          return terminated;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    expect(container.querySelectorAll('canvas')).toHaveLength(0);
  });

  it('selects a track again after another was selected', async () => {
    const { engine, container, seek } = await start();
    const a = await engine.load({ text: SCRIPT });
    const b = await engine.load({ text: SCRIPT.replace('One', 'Other') });
    await engine.select(a);
    await engine.select(b);
    await engine.select(a);
    seek(1);
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
  });

  it('gives up after repeated crashes', async () => {
    const { engine } = await start();
    const errors: string[] = [];
    engine.on('error', (e) => errors.push(e.error.message));
    await engine.select(await engine.load({ text: SCRIPT }));
    for (let i = 0; i < 4; i++) {
      await expect.poll(() => workers.length, { timeout: 10_000 }).toBe(Math.min(i + 1, 4));
      const worker = workers[i] as Worker;
      worker.dispatchEvent(new Event('error'));
      if (i < 3) {
        await expect.poll(() => engine.stats().workerRestarts, { timeout: 10_000 }).toBe(i + 1);
      }
    }
    await expect
      .poll(() => errors.some((m) => m.includes('giving up')), { timeout: 10_000 })
      .toBe(true);
    expect(engine.stats().backend).toBeUndefined();
    await expect(engine.load({ text: SCRIPT })).rejects.toMatchObject({ code: 'worker-failed' });
    await expect(engine.setFonts({ fonts: [] })).rejects.toMatchObject({ code: 'worker-failed' });
    await expect(engine.setOptions({ fontScale: 2 })).rejects.toMatchObject({
      code: 'worker-failed',
    });
    engine.refresh();
    engine.destroy();
  });
});

// Keep the event map referenced so a renamed event fails to compile here.
const _types: keyof EngineEventMap = 'cueenter';
void _types;
