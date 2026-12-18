// Time from starting to load a script, fonts included, to its first drawn frame, AkemiSub and
// JASSUB in the same page. Each run is a fresh engine (a fresh worker), four runs per script. The
// first run of a page is cold, so it is kept apart and the medians use the other runs.
// Writes test-suite/results/perf/first-frame-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/first-frame.perf.ts
// VITE_PERF_SCRIPT=beastars keeps the scripts whose path has that text. VITE_PERF_WASM=1 adds the kernels.
// VITE_PERF_WARMUP=0 turns the engine's warm-up off.
import { endParkedWorkers, SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';
import JASSUB from 'jassub';
import { inject, it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 1920;
const HEIGHT = 1080;

const fontFiles = [
  'AllisonScript.otf',
  'Architext.ttf',
  'Arial.ttf',
  'AveriaSerifSimpleLight.ttf',
  'CHAWP.otf',
  'FOT-TsukuCOldMinPr6N R.otf',
  'FranklinGothicBook.ttf',
  'GandhiSans-Bold.otf',
  'Lato-Regular.ttf',
  'Roboto.ttf',
];
const scripts = [
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  'fixtures/stress/perf/long-text.ass',
  'fixtures/stress/perf/many-fonts.ass',
  'fixtures/stress/perf/collisions-1000.ass',
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/static-many.ass',
  'fixtures/stress/perf/timed-many.ass',
  'fixtures/perf/dialogue-1080p.ass',
  'fixtures/stress/perf/moving-signs.ass',
  'particles-15000',
];

const warmUp = (import.meta as { env?: Record<string, string> }).env?.['VITE_PERF_WARMUP'] !== '0';

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

const round = (v: number): number => Math.round(v * 100) / 100;

// The first Dialogue start in the script, in seconds
function firstStart(text: string): number {
  let first = Number.POSITIVE_INFINITY;
  for (const m of text.matchAll(/^Dialogue: *\d+,(\d+):(\d+):(\d+)\.(\d+),/gm)) {
    const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
    first = Math.min(first, t);
  }
  return first;
}

// VITE_PERF_WASM=1 runs the engine with the WebAssembly kernels. The workers are started from a
// wrapper module, because vitest rewrites dynamic imports to a global its own pages define.
const wasm = (import.meta as { env?: { VITE_PERF_WASM?: string } }).env?.VITE_PERF_WASM === '1';
// Both workers start from minified files, like an app's bundler gives them. Ours is split: the
// modules it loads with import() are chunks served beside it, as plain files by a static server.
// The other renderer's worker is one file, started from a blob URL.
// Make the files first with: node scripts/build-perf-bundles.ts. VITE_PERF_BUNDLE=0 starts our
// worker from the source instead.
const bundled =
  (import.meta as { env?: { VITE_PERF_BUNDLE?: string } }).env?.VITE_PERF_BUNDLE !== '0';
// VITE_PERF_BACKEND picks the tier: canvas2d, webgl2 (default) or webgpu.
const backendEnv = (import.meta as { env?: { VITE_PERF_BACKEND?: string } }).env?.VITE_PERF_BACKEND;
const backend = backendEnv === 'canvas2d' || backendEnv === 'webgpu' ? backendEnv : 'webgl2';
// The bundles come from a static server (static-server.ts), the sources from the dev server.
const KERNELS_URL = bundled
  ? `${inject('perfBundleUrl')}kernels.js`
  : new URL('../../packages/wasm-ass/dist/kernels.js', import.meta.url).href;
const WORKER_URL = bundled
  ? `${inject('perfBundleUrl')}worker/worker.js`
  : new URL('../../packages/core/dist/worker/worker.js', import.meta.url).href;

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

const bundleUrls = new Map<string, string>();
// A file from test-suite/.cache/perf as a module worker URL.
async function bundleUrl(file: string): Promise<string> {
  let url = bundleUrls.get(file);
  if (!url) {
    const code = await commands.readFile(`test-suite/.cache/perf/${file}`);
    url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    bundleUrls.set(file, url);
  }
  return url;
}

let jassubLoaderUrl: string | undefined;
// JASSUB's wasm loader from a blob URL too. Vite rewrites its `new URL(..., import.meta.url)` calls
// into paths a blob worker cannot resolve, so the loader is read from the file and the page origin
// stands in for `import.meta.url`, which it only uses when it is not given the wasm URL.
async function jassubLoader(): Promise<string> {
  if (!jassubLoaderUrl) {
    const code = await commands.readFile(
      'test-suite/node_modules/jassub/dist/wasm/jassub-worker-modern.js',
    );
    const origin = JSON.stringify(`${location.origin}/`);
    jassubLoaderUrl = URL.createObjectURL(
      new Blob([code.replaceAll('import.meta.url', origin)], { type: 'text/javascript' }),
    );
  }
  return jassubLoaderUrl;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const RUNS = 4;

async function jassubFirst(text: string, t0: number, fonts: Uint8Array[]): Promise<unknown> {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  document.body.append(canvas);
  const workerUrl = bundled ? await bundleUrl('jassub-worker.js') : undefined;
  const loaderUrl = bundled ? await jassubLoader() : undefined;
  const start = performance.now();
  const jassub = new JASSUB({
    canvas,
    subContent: text,
    fonts,
    defaultFont: 'lato',
    ...(workerUrl && loaderUrl && { workerUrl, modernWasmWorkerUrl: loaderUrl }),
  });
  await jassub.ready;
  const ready = performance.now();
  await jassub.manualRender({
    mediaTime: t0 + 0.1,
    width: WIDTH,
    height: HEIGHT,
    expectedDisplayTime: 0,
  });
  const done = performance.now();
  await jassub.destroy();
  canvas.remove();
  return {
    readyMs: round(ready - start),
    renderMs: round(done - ready),
    totalMs: round(done - start),
  };
}

async function akemisubFirst(
  text: string,
  t0: number,
  fonts: { name: string; data: ArrayBuffer }[],
  workers: Worker[],
): Promise<unknown> {
  const container = document.createElement('div');
  container.style.cssText = `position:relative;width:${WIDTH}px;height:${HEIGHT}px`;
  document.body.append(container);
  const video = document.createElement('video');
  Object.defineProperty(video, 'currentTime', { get: () => t0 + 0.1 });
  Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
  const start = performance.now();
  const engine = await SubtitleEngine.create({
    video,
    container,
    defaultFamily: 'Lato',
    backend,
    rasterWorkers: 0,
    warmUp,
    ...(wasm && { wasmKernels: { module: KERNELS_URL, bytes: wasmAssBytes() } }),
    createWorker: () => {
      const w = new Worker(shimmed(WORKER_URL), { type: 'module' });
      workers.push(w);
      return w as unknown as WorkerLike;
    },
  });
  const created = performance.now();
  await engine.setFonts({ fonts });
  const fontsSet = performance.now();
  const track = await engine.load({ text });
  const loaded = performance.now();
  await engine.select(track);
  const selected = performance.now();
  video.dispatchEvent(new Event('seeked'));
  while (
    engine.stats().framesDrawn + engine.stats().framesUnchanged < 1 &&
    performance.now() - start < 10_000
  )
    await sleep(1);
  const drawn = performance.now();
  // the same script again in the same worker: JIT and fonts are warm, the caches are new
  const loadAgain = performance.now();
  const track2 = await engine.load({ text });
  const again = performance.now();
  await engine.select(track2);
  const againSelected = performance.now();
  const workerRenderMs = engine.stats().lastRenderMs;
  engine.destroy();
  container.remove();
  return {
    createMs: round(created - start),
    fontsMs: round(fontsSet - created),
    loadMs: round(loaded - fontsSet),
    selectMs: round(selected - loaded),
    drawMs: round(drawn - selected),
    totalMs: round(drawn - start),
    workerRenderMs: round(workerRenderMs),
    secondLoadMs: round(again - loadAgain),
    secondSelectMs: round(againSelected - again),
  };
}

function median(rows: unknown[], key: string): number {
  const v = rows
    .slice(1)
    .map((r) => (r as Record<string, number>)[key] as number)
    .sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)] as number;
}

it('time to the first frame, AkemiSub and JASSUB', async () => {
  const bytes = await Promise.all(
    fontFiles.map(async (name) => new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer())),
  );
  const fonts = fontFiles.map((name, i) => ({
    name,
    data: (bytes[i] as Uint8Array).slice().buffer,
  }));
  const only = (
    import.meta as { env?: { VITE_PERF_SCRIPT?: string } }
  ).env?.VITE_PERF_SCRIPT?.toLowerCase();
  const workers: Worker[] = [];
  endParkedWorkers();
  const results: Record<string, Record<string, unknown>> = {};
  for (const path of scripts.filter((p) => !only || p.toLowerCase().includes(only))) {
    const text =
      path === 'particles-15000' ? particleScript() : await commands.readFile(`test-suite/${path}`);
    const t0 = firstStart(text);
    const jassub: unknown[] = [];
    const ours: unknown[] = [];
    for (let i = 0; i < RUNS; i++) {
      jassub.push(
        await jassubFirst(
          text,
          t0,
          bytes.map((b) => b.slice()),
        ),
      );
      ours.push(
        await akemisubFirst(
          text,
          t0,
          fonts.map((f) => ({ name: f.name, data: f.data.slice(0) })),
          workers,
        ),
      );
    }
    const keys = [
      'secondLoadMs',
      'secondSelectMs',
      'workerRenderMs',
      'createMs',
      'fontsMs',
      'loadMs',
      'selectMs',
      'drawMs',
      'totalMs',
    ];
    results[path] = {
      jassub: {
        totalMs: median(jassub, 'totalMs'),
        readyMs: median(jassub, 'readyMs'),
        renderMs: median(jassub, 'renderMs'),
      },
      akemisub: Object.fromEntries(keys.map((k) => [k, median(ours, k)])),
      cold: { jassub: jassub[0], ours: ours[0] },
      runs: { jassub, ours },
    };
  }
  for (const w of workers) w.terminate();
  await commands.writeFile(
    `test-suite/results/perf/first-frame-${server.browser}${backend === 'webgl2' ? '' : `-${backend}`}${wasm ? '-wasm' : ''}${bundled ? '-bundled' : ''}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, results }, null, 2)}
`,
  );
}, 900_000);
