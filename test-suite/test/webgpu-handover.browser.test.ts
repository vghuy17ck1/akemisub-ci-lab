// WebGL2 draws on a second canvas while the WebGPU device starts, then WebGPU takes over. The
// worker's adapter request is held back here, so that WebGL2 always draws first.
import { type EngineOptions, SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { gradeFrames, readCanvas } from '../src/browser-engine.ts';

const supported =
  'transferControlToOffscreen' in HTMLCanvasElement.prototype &&
  !!(await (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    ?.requestAdapter()
    .catch(() => null));

const VIDEO_URL = new URL('../fixtures/video/playback-320x180.webm', import.meta.url).href;
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;
const WORKER_URL = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;

const SCRIPT = `[Script Info]
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,36,&H00FFFFFF,&H00FFFFFF,&H000000FF,&H80000000,0,0,0,0,100,100,0,0,1,2,2,5,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:01:00.00,Default,,0,0,0,,{\\blur2}Handover
`;

const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

// A worker whose adapter request takes `delayMs`, and then finds an adapter or not
function slowGpuWorker(delayMs: number, adapter: boolean): () => WorkerLike {
  const shim = URL.createObjectURL(
    new Blob(
      [
        `globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };
        const request = navigator.gpu.requestAdapter.bind(navigator.gpu);
        navigator.gpu.requestAdapter = async (...args) => {
          await new Promise((resolve) => setTimeout(resolve, ${delayMs}));
          return ${adapter} ? request(...args) : null;
        };`,
      ],
      { type: 'text/javascript' },
    ),
  );
  const boot = URL.createObjectURL(
    new Blob([`import ${JSON.stringify(shim)};\nimport ${JSON.stringify(WORKER_URL)};`], {
      type: 'text/javascript',
    }),
  );
  return () => {
    const worker = new Worker(boot, { type: 'module' });
    workers.push(worker);
    return worker as unknown as WorkerLike;
  };
}

async function show(options: Partial<EngineOptions>) {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  const video = document.createElement('video');
  video.muted = true;
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  container.append(video);
  document.body.append(container);
  elements.push(container);
  video.src = VIDEO_URL;
  await new Promise((resolve) => video.addEventListener('loadeddata', resolve, { once: true }));
  const engine = await SubtitleEngine.create({
    video,
    container,
    defaultFamily: 'Lato',
    fonts: {
      fonts: [{ name: 'Lato', data: new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer()) }],
    },
    ...options,
  });
  engines.push(engine);
  const events: string[] = [];
  engine.on('backendchange', (e) => events.push(`${e.to}`));
  engine.on('error', (e) => events.push(e.error.code));
  const select = async () => engine.select(await engine.load({ text: SCRIPT }));
  const canvases = () => [...container.querySelectorAll('canvas')];
  const visible = () => canvases().find((c) => c.style.visibility !== 'hidden')!;
  return { engine, events, select, canvases, visible };
}

const lit = (canvas: HTMLCanvasElement): number => {
  const { rgba } = readCanvas(canvas);
  let n = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 0) n++;
  return n;
};

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of workers.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

describe.runIf(supported)('WebGPU handover', () => {
  for (const backend of ['auto', 'webgpu'] as const) {
    it(`${backend}: keeps the picture over the switch, with no empty frame`, async () => {
      const t = await show({ backend, createWorker: slowGpuWorker(600, true) });
      expect(t.engine.stats().backend).toBeUndefined();
      expect(t.canvases()).toHaveLength(2);
      await t.select();
      await expect.poll(() => lit(t.visible()), { timeout: 5000 }).toBeGreaterThan(100);
      expect(t.engine.stats().backend).toBeUndefined();
      const before = readCanvas(t.visible());

      // read what is shown in every frame until the bootstrap canvas is gone
      let least = Number.POSITIVE_INFINITY;
      while (t.canvases().length > 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        least = Math.min(least, lit(t.visible()));
      }
      expect(least).toBeGreaterThan(100);
      expect(t.engine.stats().backend).toBe('webgpu');
      expect(t.events).toEqual(['webgpu']);
      const graded = gradeFrames(readCanvas(t.visible()), before);
      expect(['SAME', 'GOOD'], JSON.stringify(graded)).toContain(graded.grade);
    });
  }

  it('shows the main canvas at once when the device is up before the first frame', async () => {
    const t = await show({ createWorker: slowGpuWorker(0, true) });
    await expect.poll(() => t.canvases().length, { timeout: 5000 }).toBe(1);
    expect(t.engine.stats().backend).toBe('webgpu');
    await t.select();
    await expect.poll(() => lit(t.visible()), { timeout: 5000 }).toBeGreaterThan(100);
  });

  it('auto: stays with WebGL2 when there is no adapter', async () => {
    const t = await show({ createWorker: slowGpuWorker(300, false) });
    await t.select();
    await expect.poll(() => t.canvases().length, { timeout: 5000 }).toBe(1);
    expect(t.engine.stats().backend).toBe('webgl2');
    expect(t.events).toEqual(['webgl2']);
    expect(lit(t.visible())).toBeGreaterThan(100);
  });

  it('webgpu: reports an error when there is no adapter', async () => {
    const t = await show({ backend: 'webgpu', createWorker: slowGpuWorker(100, false) });
    await expect.poll(() => t.events, { timeout: 5000 }).toContain('not-supported');
    expect(t.engine.stats().backend).toBeUndefined();
  });
});
