// The wasmKernels option: each worker loads the kernels once and reports it, and a worker that
// cannot load them keeps rendering in TypeScript without an error.

import {
  type EngineOptions,
  endParkedWorkers,
  type KernelSource,
  SubtitleEngine,
  type WorkerLike,
} from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const HEADER = `[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,12,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,1,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

// Enough composites in one frame to start the raster workers, which with kernels needs 8,000,000 px
const SCRIPT =
  HEADER +
  Array.from(
    { length: 100 },
    (_, i) =>
      `Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,${(i % 8) * 20},,{\\q2\\fs80\\bord3}Line ${i} of the signs and a few more words to make a long line`,
  ).join('\n');

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const KERNELS_URL = new URL('../../packages/wasm-ass/dist/kernels.js', import.meta.url).href;
const CORE_WORKER_URL = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;
const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
).href;
const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

// Vitest rewrites a dynamic import() to a call on a global that only its own pages define. The
// workers here are made by the engine, so a wrapper module defines it before the worker module runs.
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

function createWorker(): WorkerLike {
  const worker = new Worker(shimmed(CORE_WORKER_URL), { type: 'module' });
  workers.push(worker);
  return worker as unknown as WorkerLike;
}

async function start(extra: Partial<EngineOptions>) {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  elements.push(container);
  const video = document.createElement('video');
  Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
  const errors: unknown[] = [];
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker,
    defaultFamily: 'Lato',
    backend: 'canvas2d',
    rasterWorkers: 2,
    rasterWorkerUrl: shimmed(RASTER_WORKER_URL),
    ...extra,
  });
  engine.on('error', (e) => errors.push(e));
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
  await engine.select(await engine.load({ text: SCRIPT }));
  return { engine, container, errors };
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

describe.runIf(supported)('wasmKernels', () => {
  it('loads the kernels once in the layout worker and in each raster worker', async () => {
    const { engine, container, errors } = await start({
      wasmKernels: { module: KERNELS_URL, bytes: wasmAssBytes() },
    });
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    await expect.poll(() => engine.stats().kernels.length, { timeout: 15_000 }).toBe(3);
    const reports = [...engine.stats().kernels].sort((a, b) =>
      `${a.thread}${a.index}`.localeCompare(`${b.thread}${b.index}`),
    );
    expect(reports.map((r) => `${r.thread}:${r.index}`)).toEqual([
      'layout:0',
      'raster:0',
      'raster:1',
    ]);
    for (const report of reports) {
      expect(report.fallbacks).toEqual([]);
      expect(report.variant).toBe('simd');
      expect(report.groups.fill).toBe(true);
      expect(report.fallbacks).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  it('reports no kernels when the option is not set', async () => {
    const { engine, container } = await start({});
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    expect(engine.stats().kernels).toEqual([]);
  });

  it('keeps rendering in TypeScript when the kernel module cannot be loaded', async () => {
    const missing: KernelSource = {
      module: new URL('./no-such-kernels.js', KERNELS_URL),
      bytes: wasmAssBytes(),
    };
    const { engine, container, errors } = await start({ wasmKernels: missing });
    await expect.poll(() => lit(container)).toBeGreaterThan(100);
    await expect.poll(() => engine.stats().kernels.length, { timeout: 15_000 }).toBe(3);
    for (const report of engine.stats().kernels) {
      expect(report.variant).toBe('none');
      expect(report.fallbacks[0]).toContain('kernel module');
      expect(Object.values(report.groups)).not.toContain(true);
    }
    expect(errors).toEqual([]);
  });

  it('rejects a package name and bad bytes', async () => {
    const container = document.createElement('div');
    const video = document.createElement('video');
    const bytes = wasmAssBytes();
    for (const bad of [
      { module: '@akemisub/wasm-ass', bytes },
      { module: KERNELS_URL, bytes: { abiVersion: 1 } },
    ]) {
      await expect(
        SubtitleEngine.create({
          video,
          container,
          createWorker,
          wasmKernels: bad as unknown as KernelSource,
        }),
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    }
  });
});
