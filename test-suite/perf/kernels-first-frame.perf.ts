// Time to the first frame of a cold engine with wasmKernels on and off, in the same page. Each
// run starts a new worker, so it includes loading and compiling the kernel module.
// Writes test-suite/results/perf/kernels-first-frame-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/kernels-first-frame.perf.ts
// PERF_BROWSER=firefox picks another browser.

import {
  type EngineOptions,
  endParkedWorkers,
  SubtitleEngine,
  type WorkerLike,
} from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';
import { expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';

const HEADER = `[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,24,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,1,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
const SCRIPT = `${HEADER}Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,First frame\n`;
const KERNELS_URL = new URL('../../packages/wasm-ass/dist/kernels.js', import.meta.url).href;
const CORE_WORKER_URL = new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;
const RUNS = 15;

// Vitest rewrites import() to a global its own pages define, so a wrapper module defines it first
function shimmed(href: string): string {
  const shim = URL.createObjectURL(
    new Blob(['globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };'], {
      type: 'text/javascript',
    }),
  );
  const source = `import ${JSON.stringify(shim)};\nimport ${JSON.stringify(href)};`;
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
}

function lit(container: HTMLElement): boolean {
  const canvas = container.querySelector('canvas');
  if (!canvas) return false;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
  return false;
}

async function once(
  kernels: boolean,
  font: ArrayBuffer,
  workerUrl: string,
): Promise<{ createMs: number; firstFrameMs: number }> {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  const video = document.createElement('video');
  Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
  const workers: Worker[] = [];
  const options: EngineOptions = {
    video,
    container,
    createWorker: () => {
      const worker = new Worker(workerUrl, { type: 'module' });
      workers.push(worker);
      return worker as unknown as WorkerLike;
    },
    defaultFamily: 'Lato',
    backend: 'canvas2d',
    rasterWorkers: 0,
    ...(kernels && { wasmKernels: { module: KERNELS_URL, bytes: wasmAssBytes() } }),
  };
  const t0 = performance.now();
  const engine = await SubtitleEngine.create(options);
  const t1 = performance.now();
  try {
    await engine.setFonts({ fonts: [{ name: 'Lato', data: font.slice(0) }] });
    const tLoad = performance.now();
    await engine.select(await engine.load({ text: SCRIPT }));
    while (!lit(container)) await new Promise((r) => setTimeout(r, 1));
    return { createMs: t1 - t0, firstFrameMs: performance.now() - tLoad };
  } finally {
    engine.destroy();
    endParkedWorkers();
    for (const w of workers) w.terminate();
    container.remove();
  }
}

const median = (xs: number[]): number =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;

it('compares the cold start with and without kernels', async () => {
  const font = await (
    await fetch(new URL('../fonts/files/Lato-Regular.ttf', import.meta.url))
  ).arrayBuffer();
  const workerUrl = shimmed(CORE_WORKER_URL);
  await once(false, font, workerUrl);
  await once(true, font, workerUrl);
  const result = {
    off: { createMs: [] as number[], firstFrameMs: [] as number[] },
    on: { createMs: [] as number[], firstFrameMs: [] as number[] },
  };
  for (let i = 0; i < RUNS; i++) {
    for (const kernels of i % 2 === 0 ? [false, true] : [true, false]) {
      const r = await once(kernels, font, workerUrl);
      const side = result[kernels ? 'on' : 'off'];
      side.createMs.push(r.createMs);
      side.firstFrameMs.push(r.firstFrameMs);
    }
  }
  const report = {
    date: new Date().toISOString(),
    browser: server.browser,
    userAgent: navigator.userAgent,
    runs: RUNS,
    note: 'A cold engine each run. createMs: SubtitleEngine.create until the worker is ready. firstFrameMs: from after setFonts until the first non-empty canvas.',
    off: {
      createMedianMs: median(result.off.createMs),
      firstFrameMedianMs: median(result.off.firstFrameMs),
      ...result.off,
    },
    on: {
      createMedianMs: median(result.on.createMs),
      firstFrameMedianMs: median(result.on.firstFrameMs),
      ...result.on,
    },
  };
  await commands.writeFile(
    `test-suite/results/perf/kernels-first-frame-${server.browser}.json`,
    `${JSON.stringify(report, null, 2)}
`,
  );
  expect(result.on.createMs).toHaveLength(RUNS);
});
