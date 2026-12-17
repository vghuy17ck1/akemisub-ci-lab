// The page of the CSP tests (test-suite/test/wasm-csp.test.ts), bundled by the test. It starts an
// engine with or without the kernels and reports what the workers said and a hash of the frame.

import { SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';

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

// Enough composites in one frame to start the raster workers
const SCRIPT =
  HEADER +
  Array.from(
    { length: 40 },
    (_, i) =>
      `Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,${(i % 8) * 20},,{\\blur2}Line ${i} of the signs`,
  ).join('\n');

const RASTER_WORKERS = 2;

function pixels(container: HTMLElement): ImageData | null {
  const canvas = container.querySelector('canvas');
  if (!canvas) return null;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  return ctx.getImageData(0, 0, copy.width, copy.height);
}

async function hashOf(data: ImageData): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data.data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function run(kernelsUrl: string | null) {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  const video = document.createElement('video');
  Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
  const errors: string[] = [];
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: () => new Worker('/worker.js', { type: 'module' }) as unknown as WorkerLike,
    rasterWorkerUrl: '/raster-worker.js',
    defaultFamily: 'Lato',
    backend: 'canvas2d',
    rasterWorkers: RASTER_WORKERS,
    ...(kernelsUrl && { wasmKernels: { module: kernelsUrl, bytes: wasmAssBytes() } }),
  });
  engine.on('error', (e) => errors.push(String(e.error.message)));
  const font = await (await fetch('/Lato-Regular.ttf')).arrayBuffer();
  await engine.setFonts({ fonts: [{ name: 'Lato', data: font }] });
  await engine.select(await engine.load({ text: SCRIPT }));

  // wait for a frame that stays the same
  let hash = '';
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    const data = pixels(container);
    if (!data) continue;
    let lit = 0;
    for (let p = 3; p < data.data.length; p += 4) if (data.data[p] !== 0) lit++;
    if (lit < 100) continue;
    const next = await hashOf(data);
    if (next === hash) break;
    hash = next;
  }
  if (kernelsUrl) {
    for (let i = 0; i < 100 && engine.stats().kernels.length < 1 + RASTER_WORKERS; i++) {
      await sleep(100);
    }
  }
  const result = { kernels: engine.stats().kernels, errors, hash };
  engine.destroy();
  return result;
}

(window as unknown as { __run: typeof run }).__run = run;
