// engine.destroy() lets the worker release its GPU device before the worker is terminated. The
// worker here is booted through a shim that reports a lost WebGL context and a destroyed GPUDevice.
import {
  type EngineOptions,
  endParkedWorkers,
  SubtitleEngine,
  type WorkerLike,
} from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../../packages/core/dist/worker/protocol.js';
import { webglInWorker, webgpuBroken, webgpuWorks } from '../src/gpu-features.ts';
import { loadSource, tracker } from '../src/video-fixture.ts';

const CHANNEL = 'worker-destroy';
const WORKER_URL = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;
const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const hasWebgl2 = await webglInWorker('webgl2');
const hasWebgpu = (await webgpuWorks()) || (await webgpuBroken());

const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];
const reports: string[] = [];
const channel = new BroadcastChannel(CHANNEL);
channel.onmessage = (event) => reports.push(String(event.data));

const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;

// fetch is slow here, so the worker is still loading the font of `init` when `destroy` comes
const SHIM = `globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };
const report = new BroadcastChannel(${JSON.stringify(CHANNEL)});
const slowFetch = globalThis.fetch;
globalThis.fetch = (...args) => new Promise((resolve) => setTimeout(resolve, 300)).then(() => slowFetch(...args));
addEventListener('unhandledrejection', (e) => report.postMessage('unhandled: ' + e.reason));
for (const name of ['WebGL2RenderingContext', 'WebGLRenderingContext']) {
  const proto = globalThis[name]?.prototype;
  if (!proto) continue;
  const getExtension = proto.getExtension;
  proto.getExtension = function (extension) {
    const found = getExtension.call(this, extension);
    if (extension === 'WEBGL_lose_context' && found && !found.__reported) {
      const lose = found.loseContext.bind(found);
      found.loseContext = () => {
        report.postMessage('context-lost');
        lose();
      };
      found.__reported = true;
    }
    return found;
  };
}
if (globalThis.GPUDevice) {
  const destroy = GPUDevice.prototype.destroy;
  GPUDevice.prototype.destroy = function () {
    report.postMessage('gpu-destroy');
    return destroy.call(this);
  };
}`;

function shimmedWorker(): Worker {
  const shim = URL.createObjectURL(new Blob([SHIM], { type: 'text/javascript' }));
  const boot = URL.createObjectURL(
    new Blob([`import ${JSON.stringify(shim)};\nimport ${JSON.stringify(WORKER_URL)};`], {
      type: 'text/javascript',
    }),
  );
  const worker = new Worker(boot, { type: 'module' });
  workers.push(worker);
  return worker;
}

async function started(backend: NonNullable<EngineOptions['backend']>) {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  const video = document.createElement('video');
  video.muted = true;
  container.append(video);
  document.body.append(container);
  elements.push(container);
  await loadSource(video);
  const engine = await SubtitleEngine.create({
    video,
    container,
    backend,
    createWorker: () => shimmedWorker() as unknown as WorkerLike,
    defaultFamily: 'Lato',
  });
  engines.push(engine);
  return engine;
}

const reported = (what: string) => () => reports.includes(what);

beforeEach(endParkedWorkers);

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of workers.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
  reports.length = 0;
});

describe.runIf(supported)('a worker that is told to destroy', () => {
  it('takes a new init after destroyed, and drops what comes between', async () => {
    const worker = shimmedWorker();
    const messages: string[] = [];
    worker.addEventListener('message', (event) => messages.push(event.data.type));
    const init = (): void => {
      const canvas = document.createElement('canvas').transferControlToOffscreen();
      worker.postMessage(
        {
          type: 'init',
          version: PROTOCOL_VERSION,
          canvas,
          init: { width: 320, height: 180, backend: 'canvas2d' },
          fonts: [LATO_URL],
        },
        [canvas],
      );
    };
    init();
    await expect.poll(() => messages, { timeout: 8000 }).toContain('ready');
    worker.postMessage({ type: 'destroy' });
    // a frame request after destroy belongs to the engine that ended
    worker.postMessage({ type: 'frame', seq: 1, timeMs: 0 });
    await expect.poll(() => messages, { timeout: 5000 }).toContain('destroyed');
    messages.length = 0;
    init();
    await expect.poll(() => messages, { timeout: 8000 }).toContain('ready');
    expect(messages).toEqual(['ready']);
    expect(reports.filter((r) => r.startsWith('unhandled'))).toEqual([]);
  });

  it.runIf(hasWebgl2)('loses the WebGL context of a webgl2 engine', async () => {
    const engine = await started('webgl2');
    await expect.poll(() => engine.stats().backend, { timeout: 8000 }).toBe('webgl2');
    expect(reports).not.toContain('context-lost');
    engine.destroy();
    await expect.poll(reported('context-lost'), { timeout: 1000 }).toBe(true);
    expect(reports.filter((r) => r.startsWith('unhandled'))).toEqual([]);
  });

  it.runIf(hasWebgpu)('destroys the GPUDevice of a webgpu engine', async () => {
    const engine = await started('webgpu');
    await expect.poll(() => engine.stats().backend, { timeout: 8000 }).toBe('webgpu');
    engine.destroy();
    await expect.poll(reported('gpu-destroy'), { timeout: 1000 }).toBe(true);
    expect(reports.filter((r) => r.startsWith('unhandled'))).toEqual([]);
  });

  it('parks the worker when destroy() resolves, and ends it with endParkedWorkers()', async () => {
    const container = document.createElement('div');
    container.style.cssText = 'position:relative;width:320px;height:180px';
    const video = document.createElement('video');
    video.muted = true;
    container.append(video);
    document.body.append(container);
    elements.push(container);
    await loadSource(video);
    const created = tracker.created;
    const terminated = tracker.terminated;
    const engine = await SubtitleEngine.create({
      video,
      container,
      backend: 'canvas2d',
      createWorker: tracker.create,
      defaultFamily: 'Lato',
    });
    engines.push(engine);
    expect(tracker.created).toBe(created + 1);
    const done = engine.destroy();
    expect(engine.destroy()).toBe(done);
    // the worker answers 'destroyed' in a later task, so it is not parked here
    await done;
    expect(tracker.terminated).toBe(terminated);
    endParkedWorkers();
    expect(tracker.terminated).toBe(terminated + 1);
  });

  it('answers destroyed when destroy comes before the worker is ready', async () => {
    const worker = shimmedWorker();
    const messages: string[] = [];
    const canvas = document.createElement('canvas').transferControlToOffscreen();
    worker.addEventListener('message', (event) => messages.push(event.data.type));
    worker.postMessage(
      {
        type: 'init',
        version: PROTOCOL_VERSION,
        canvas,
        init: { width: 320, height: 180, backend: 'canvas2d' },
        fonts: [LATO_URL],
      },
      [canvas],
    );
    worker.postMessage({ type: 'destroy' });
    await expect.poll(() => messages, { timeout: 5000 }).toContain('destroyed');
    expect(messages).not.toContain('ready');
    expect(reports.filter((r) => r.startsWith('unhandled'))).toEqual([]);
  });

  it.runIf(hasWebgl2)(
    'still loses the context when destroy comes right after a webgl2 worker is started',
    async () => {
      const worker = shimmedWorker();
      const messages: string[] = [];
      const canvas = document.createElement('canvas').transferControlToOffscreen();
      worker.addEventListener('message', (event) => messages.push(event.data.type));
      worker.postMessage(
        {
          type: 'init',
          version: PROTOCOL_VERSION,
          canvas,
          init: { width: 320, height: 180, backend: 'webgl2' },
          fonts: [LATO_URL],
        },
        [canvas],
      );
      worker.postMessage({ type: 'destroy' });
      await expect.poll(() => messages, { timeout: 5000 }).toContain('destroyed');
      expect(reports).toContain('context-lost');
      expect(reports.filter((r) => r.startsWith('unhandled'))).toEqual([]);
    },
  );
});
