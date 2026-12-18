// The WebGL shaders are checked at the first draw. When they do not link, `auto` moves to the next
// tier and a named tier reports an error. The worker here is made to find the WebGL2 link failed.
import {
  type EngineOptions,
  endParkedWorkers,
  SubtitleEngine,
  type WorkerLike,
} from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readShown } from '../src/browser-engine.ts';
import { webglInWorker } from '../src/gpu-features.ts';
import { loadSource } from '../src/video-fixture.ts';

const supported =
  'transferControlToOffscreen' in HTMLCanvasElement.prototype && (await webglInWorker('webgl2'));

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
Dialogue: 0,0:00:00.00,0:01:00.00,Default,,0,0,0,,Linked
`;

const workers: Worker[] = [];
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

// A worker without a WebGPU adapter, whose WebGL2 programs report that they did not link
function brokenWorker(): WorkerLike {
  const shim = URL.createObjectURL(
    new Blob(
      [
        `globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };
        if (globalThis.GPU) GPU.prototype.requestAdapter = async () => null;
        if (navigator.gpu) navigator.gpu.requestAdapter = async () => null;
        const proto = WebGL2RenderingContext.prototype;
        const query = proto.getProgramParameter;
        proto.getProgramParameter = function (program, name) {
          return name === this.LINK_STATUS ? false : query.call(this, program, name);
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
    createWorker: brokenWorker,
    defaultFamily: 'Lato',
    fonts: {
      fonts: [{ name: 'Lato', data: new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer()) }],
    },
  });
  engines.push(engine);
  const errors: string[] = [];
  const tiers: string[] = [];
  engine.on('error', (e) => errors.push(`${e.error.code}: ${e.error.message}`));
  engine.on('backendchange', (e) => tiers.push(`${e.to}`));
  await engine.select(await engine.load({ text: SCRIPT }));
  return { engine, errors, tiers, canvases: () => [...container.querySelectorAll('canvas')] };
}

beforeEach(endParkedWorkers);

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of workers.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

describe.runIf(supported)('a WebGL2 program that does not link', () => {
  it('auto: moves on to the next tier and shows the track', async () => {
    const t = await show('auto');
    await expect.poll(() => t.engine.stats().backend, { timeout: 8000 }).toBe('webgl1');
    const lit = async (): Promise<boolean> => {
      const [canvas] = t.canvases();
      return !!canvas && (await readShown(canvas)).rgba.some((v, i) => i % 4 === 3 && v !== 0);
    };
    await expect.poll(lit, { timeout: 8000 }).toBe(true);
    expect(t.canvases()).toHaveLength(1);
  });

  it('a named tier: reports an error and stops', async () => {
    const t = await show('webgl2');
    await expect.poll(() => t.errors, { timeout: 8000 }).toHaveLength(1);
    expect(t.errors[0]).toMatch(/^not-supported: .*webgl2: .*shader program/);
    // no new worker and no other tier
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(workers).toHaveLength(1);
    expect(t.tiers).toEqual([]);
    expect(t.engine.stats().backend).toBeUndefined();
    expect(t.canvases()).toHaveLength(0);
  });
});
