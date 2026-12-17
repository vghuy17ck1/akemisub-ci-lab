// CPU path perf baseline: the AkemiSub CPU renderer (layout, masks, filters, clips, image list) and
// its RGBA compositor against JASSUB's libass in the same browser.
// Writes test-suite/results/perf/baseline-<browser>.json.
// Run: pnpm exec vitest run --project perf
import { CpuRenderer, FontManager, FrameCompositor, parseAss } from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';
import createModule from 'jassub/dist/wasm/jassub-worker-modern.js';
import { expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { createKernels } from '../../packages/wasm-ass/dist/kernels.js';
import { particleScript } from '../src/particle-script.ts';

const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 120;
const FRAME_MS = 1000 / 24;

const jassubFonts = [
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

// Paths relative to test-suite/; vitest commands resolve from the repo root.
const scripts = [
  'fixtures/perf/dialogue-1080p.ass',
  'fixtures/stress/perf/collisions-1000.ass',
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/long-text.ass',
  'fixtures/stress/perf/many-fonts.ass',
  'fixtures/stress/perf/missing-fonts.ass',
  'fixtures/stress/perf/moving-signs.ass',
  'fixtures/stress/perf/static-many.ass',
  'fixtures/stress/perf/timed-many.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
  'particles-15000',
];

interface Stats {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
}

interface JassubInstance {
  addFont(name: string, ptr: number, size: number): void;
  createTrackMem(text: string): void;
  /** Time in seconds. Returns 8 ints per image, or null when nothing changed. */
  rawRender(time: number, force: number): ArrayLike<number> | null;
  removeTrack(): void;
  quitLibrary(): void;
  delete(): void;
}

interface JassubModule {
  _malloc(size: number): number;
  JASSUB: new (width: number, height: number, defaultFont: string) => JassubInstance;
}

function stats(times: number[]): Stats {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  return { p50: round(at(0.5)), p95: round(at(0.95)), p99: round(at(0.99)), max: round(at(1)) };
}

async function fetchBytes(url: URL): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

it.runIf(server.browser === 'chromium')('records CPU path and JASSUB frame times', async () => {
  const fontData = await Promise.all(jassubFonts.map((f) => fetchBytes(fontUrl(f))));
  // Several stress scripts name fonts JASSUB does not ship; both sides fall back to Lato.
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts(jassubFonts.map((name, i) => ({ name, data: fontData[i] as Uint8Array })));

  const wasm = (await (createModule as (arg: object) => Promise<unknown>)({
    __poolSize: 0,
    __out: () => {},
  })) as JassubModule;
  const heap = (): Uint8Array => (globalThis as unknown as { HEAPU8RAW: Uint8Array }).HEAPU8RAW;

  const kernels = await createKernels(wasmAssBytes());
  const results: Record<string, unknown> = {};
  const only = (
    import.meta as { env?: { VITE_PERF_SCRIPT?: string } }
  ).env?.VITE_PERF_SCRIPT?.toLowerCase();
  for (const path of scripts.filter((p) => !only || p.toLowerCase().includes(only))) {
    const text =
      path === 'particles-15000' ? particleScript() : await commands.readFile(`test-suite/${path}`);
    const track = parseAss(text);
    let t0 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < track.events.count; i++) t0 = Math.min(t0, track.events.start[i] as number);
    const times: number[] = [];
    for (let k = 0; k < FRAMES; k++) times.push(Math.round(t0 + 100 + k * FRAME_MS));

    const cpu = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
    const compositor = new FrameCompositor(WIDTH, HEIGHT);
    const cpuTimes: number[][] = [[], []];
    const blendTimes: number[][] = [[], []];
    let cpuImages = 0;
    for (const pass of [0, 1]) {
      for (const t of times) {
        const start = performance.now();
        const images = await cpu.render(t);
        const mid = performance.now();
        compositor.clear();
        compositor.blend(images);
        blendTimes[pass]?.push(performance.now() - mid);
        cpuTimes[pass]?.push(mid - start);
        cpuImages += images.count;
      }
    }

    // the same renderer with the WebAssembly kernels, on this thread
    const withKernels = new CpuRenderer({
      fonts,
      script: text,
      width: WIDTH,
      height: HEIGHT,
      ...(kernels.blurKernel && { blurKernel: kernels.blurKernel() }),
      ...(kernels.maskKernel && { maskKernel: kernels.maskKernel() }),
      ...(kernels.fillKernel && { fillKernel: kernels.fillKernel(4) }),
    });
    const wasmTimes: number[][] = [[], []];
    for (const pass of [0, 1]) {
      for (const t of times) {
        const start = performance.now();
        await withKernels.render(t);
        wasmTimes[pass]?.push(performance.now() - start);
      }
    }

    const lib = new wasm.JASSUB(WIDTH, HEIGHT, 'Lato');
    for (let i = 0; i < jassubFonts.length; i++) {
      const data = fontData[i] as Uint8Array;
      const ptr = wasm._malloc(data.byteLength) >>> 0;
      heap().set(data, ptr);
      lib.addFont(`font-${i}`, ptr, data.byteLength);
    }
    lib.createTrackMem(text);
    const libTimes: number[][] = [[], []];
    const libChanged: number[][] = [[], []];
    const changedAt: boolean[] = [];
    let libImages = 0;
    for (const pass of [0, 1]) {
      for (const t of times) {
        // what a player pays: libass says nothing changed, or renders the frame
        const start = performance.now();
        const view = lib.rawRender(t / 1000, 0);
        const spent = performance.now() - start;
        libChanged[pass]?.push(spent);
        if (pass === 0) changedAt.push(view !== null);
        // and the forced render of the whole frame
        const forced = performance.now();
        const all = lib.rawRender(t / 1000, 1);
        libTimes[pass]?.push(performance.now() - forced);
        libImages += (all?.length ?? 0) / 8;
      }
    }
    lib.removeTrack();
    lib.quitLibrary();
    lib.delete();

    results[path] = {
      events: track.events.count,
      firstFrameMs: times[0],
      akemisubCpu: {
        imagesPerFrame: cpuImages / (2 * FRAMES),
        cold: stats(cpuTimes[0] ?? []),
        warm: stats(cpuTimes[1] ?? []),
      },
      akemisubBlend: {
        cold: stats(blendTimes[0] ?? []),
        warm: stats(blendTimes[1] ?? []),
      },
      changedFrames: changedAt.filter(Boolean).length,
      akemisubCpuChangedOnly: {
        cold: stats((cpuTimes[0] ?? []).filter((_, i) => changedAt[i])),
      },
      akemisubWasm: {
        cold: stats(wasmTimes[0] ?? []),
        warm: stats(wasmTimes[1] ?? []),
        changedOnlyCold: stats((wasmTimes[0] ?? []).filter((_, i) => changedAt[i])),
      },
      jassub: {
        imagesPerFrame: libImages / (2 * FRAMES),
        firstFrameMs: Math.round((libChanged[0]?.[0] ?? 0) * 1000) / 1000,
        player: { cold: stats(libChanged[0] ?? []), warm: stats(libChanged[1] ?? []) },
        cold: stats(libTimes[0] ?? []),
        warm: stats(libTimes[1] ?? []),
      },
    };
  }

  const report = {
    date: new Date().toISOString(),
    browser: server.browser,
    userAgent: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency,
    frame: `${WIDTH}x${HEIGHT}`,
    frames: FRAMES,
    note: 'AkemiSub CPU: CpuRenderer.render, the full image list. akemisubBlend: FrameCompositor clear and blend of that list into 1080p RGBA, timed apart. JASSUB: rawRender, full libass frame without blending.',
    results,
  };
  await commands.writeFile(
    `test-suite/results/perf/baseline-${server.browser}.json`,
    `${JSON.stringify(report, null, 2)}\n`,
  );
  expect(Object.keys(results)).toHaveLength(scripts.length);
});
