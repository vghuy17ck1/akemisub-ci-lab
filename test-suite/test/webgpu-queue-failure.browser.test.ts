// A WebGPU queue that reports a failed submission gives the tier up: `auto` moves to WebGL2 and a
// named WebGPU reports an error. The worker here is made to fail every wait on the queue after the
// first, which the device makes while it starts.
import {
  type EngineOptions,
  endParkedWorkers,
  SubtitleEngine,
  type WorkerLike,
} from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readShown } from '../src/browser-engine.ts';
import { webglInWorker, webgpuBroken, webgpuWorks } from '../src/gpu-features.ts';
import { loadSource } from '../src/video-fixture.ts';

const supported =
  'transferControlToOffscreen' in HTMLCanvasElement.prototype &&
  (await webglInWorker('webgl2')) &&
  ((await webgpuWorks()) || (await webgpuBroken()));

const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;
const WORKER_URL = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;
const CHANNEL = 'webgpu-queue-failure';

const SCRIPT = `[Script Info]
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderSty
Style: Default,Lato,36,&H00FFFFFF,&H00FFFFFF,&H000000FF,&H80000000,0,0,0,0,100,100,0,0,1,2,2,5,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:01:00.00,Default,,0,0,0,,Queue
`;

const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];
const unhandled: string[] = [];
const channel = new BroadcastChannel(CHANNEL);
channel.onmessage = (event) => unhandled.push(String(event.data));

// The first wait on the queue is the warm-up of the device, and the ones after it are frames
function failingQueueWorker(): WorkerLike {
  const shim = URL.createObjectURL(
    new Blob(
      [
        `globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };
        const report = new BroadcastChannel(${JSON.stringify(CHANNEL)});
        addEventListener('unhandledrejection', (e) => report.postMessage(String(e.reason)));
        const wait = GPUQueue.prototype.onSubmittedWorkDone;
        let calls = 0;
        GPUQueue.prototype.onSubmittedWorkDone = function () {
          calls++;
          if (calls === 1) return wait.call(this);
          return Promise.reject(
            new DOMException('A valid external Instance reference no longer exists.', 'OperationError'),
          );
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
  const worker = new Worker(boot, { type: 'module' });
  workers.push(worker);
  return worker as unknown as WorkerLike;
}

async function show(backend: NonNullable<EngineOptions['backend']>) {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  const video = document.createElement('video');
  video.muted = true;
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  container.append(video);
  document.body.append(container);
  elements.push(container);
  await loadSource(video);
  const engine = await SubtitleEngine.create({
    video,
    container,
    backend,
    createWorker: failingQueueWorker,
    defaultFamily: 'Lato',
    fonts: {
      fonts: [{ name: 'Lato', data: new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer()) }],
    },
  });
  engines.push(engine);
  const errors: string[] = [];
  engine.on('error', (e) => errors.push(`${e.error.code}: ${e.error.message}`));
  await engine.select(await engine.load({ text: SCRIPT }));
  return { engine, errors, canvases: () => [...container.querySelectorAll('canvas')] };
}

beforeEach(endParkedWorkers);

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of workers.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
  unhandled.length = 0;
});

describe.runIf(supported)('a WebGPU queue that fails', () => {
  it('auto: moves on to WebGL2 and shows the track', async () => {
    const t = await show('auto');
    await expect.poll(() => t.engine.stats().backend, { timeout: 15_000 }).toBe('webgl2');
    // the first worker gave up on WebGPU and a second one started without it
    expect(workers.length).toBeGreaterThan(1);
    const lit = async (): Promise<boolean> => {
      const [canvas] = t.canvases();
      return !!canvas && (await readShown(canvas)).rgba.some((v, i) => i % 4 === 3 && v !== 0);
    };
    await expect.poll(lit, { timeout: 8000 }).toBe(true);
    expect(t.canvases()).toHaveLength(1);
    expect(unhandled).toEqual([]);
  });

  it('a named WebGPU: reports an error and stops', async () => {
    const t = await show('webgpu');
    await expect
      .poll(() => t.errors.filter((e) => e.startsWith('not-supported')), { timeout: 15_000 })
      .toHaveLength(1);
    expect(t.errors.find((e) => e.startsWith('not-supported'))).toMatch(
      /webgpu: the WebGPU queue failed/,
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(t.engine.stats().backend).toBeUndefined();
    expect(t.canvases()).toHaveLength(0);
    expect(unhandled).toEqual([]);
  });
});
