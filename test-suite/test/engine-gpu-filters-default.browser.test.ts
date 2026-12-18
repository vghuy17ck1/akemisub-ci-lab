// The worker init the engine sends: GPU filters are on when no raster workers run, off with them,
// and the option overrides either way.
import { endParkedWorkers, SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
).href;

const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

beforeEach(endParkedWorkers);

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of workers.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

// The init message the engine posts to the layout worker
async function initOf(options: {
  rasterWorkers?: 'auto' | number;
  gpuFilters?: boolean;
}): Promise<Record<string, unknown>> {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  elements.push(container);
  const video = document.createElement('video');
  container.append(video);
  let init: Record<string, unknown> | undefined;
  const engine = await SubtitleEngine.create({
    video,
    container,
    backend: 'canvas2d',
    rasterWorkerUrl: RASTER_WORKER_URL,
    ...options,
    createWorker: () => {
      const worker = new Worker(
        new URL('../../packages/core/dist/worker/worker.js', import.meta.url),
        { type: 'module' },
      );
      workers.push(worker);
      const post = worker.postMessage.bind(worker) as (
        m: unknown,
        t?: Transferable[] | StructuredSerializeOptions,
      ) => void;
      worker.postMessage = ((message: { type?: string; init?: Record<string, unknown> }, t) => {
        if (message.type === 'init') init = message.init;
        post(message, t);
      }) as Worker['postMessage'];
      return worker as unknown as WorkerLike;
    },
  });
  engines.push(engine);
  return init as Record<string, unknown>;
}

describe.runIf(supported)('gpuFilters in the worker init', () => {
  it('is auto with no raster workers', async () => {
    expect((await initOf({ rasterWorkers: 0 }))['gpuFilters']).toBe('auto');
  });

  it('is false when the option says false', async () => {
    expect((await initOf({ rasterWorkers: 0, gpuFilters: false }))['gpuFilters']).toBe(false);
  });

  it('is left out with raster workers', async () => {
    const init = await initOf({ rasterWorkers: 2 });
    expect('gpuFilters' in init).toBe(false);
  });

  it('is true with raster workers when the option says true', async () => {
    expect((await initOf({ rasterWorkers: 2, gpuFilters: true }))['gpuFilters']).toBe(true);
  });
});
