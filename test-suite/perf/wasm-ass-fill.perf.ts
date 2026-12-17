// The scan conversion of @akemisub/wasm-ass in the same page as the TypeScript renderer and
// JASSUB: first frame and warm frames, interleaved, a new renderer for every round.
// Writes test-suite/results/perf/wasm-ass-fill-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/wasm-ass-fill.perf.ts
// PERF_BROWSER=firefox picks another browser.

import { CpuRenderer, FontManager, parseAss } from '@akemisub/core';
import { createKernels, WasmAssFillKernel, wasmAssBytes } from '@akemisub/wasm-ass';
import createModule from 'jassub/dist/wasm/jassub-worker.js';
import { expect, it } from 'vitest';
import { commands, server } from 'vitest/browser';

const WIDTH = 1920;
const HEIGHT = 1080;
const ROUNDS = 15;
const WARM_FRAMES = 20;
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

// Paths relative to test-suite/
const scripts = [
  'fixtures/stress/perf/many-fonts.ass',
  'fixtures/stress/own/animated-blur.ass',
  'fixtures/stress/perf/dense-blur.ass',
  'fixtures/stress/perf/long-text.ass',
];

// flat: the kernels without the lines group, so the lines are made in TypeScript and copied in
type Side = 'ts' | 'wasm' | 'flat' | 'jassub';
const SIDES: Side[] = ['ts', 'wasm', 'flat', 'jassub'];

interface JassubInstance {
  addFont(name: string, ptr: number, size: number): void;
  createTrackMem(text: string): void;
  rawRender(time: number, force: number): ArrayLike<number> | null;
  removeTrack(): void;
  quitLibrary(): void;
  delete(): void;
}

interface JassubModule {
  _malloc(size: number): number;
  _free(ptr: number): void;
  JASSUB: new (width: number, height: number, defaultFont: string) => JassubInstance;
}

const median = (xs: number[]): number =>
  Math.round(([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0) * 100) / 100;

async function fetchBytes(url: URL): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

it.runIf(server.browser === 'chromium' || server.browser === 'firefox')(
  'compares the fill kernels with TypeScript and JASSUB',
  async () => {
    const fontData = await Promise.all(jassubFonts.map((f) => fetchBytes(fontUrl(f))));
    const fonts = await FontManager.create({ defaultFamily: 'Lato' });
    await fonts.addFonts(jassubFonts.map((name, i) => ({ name, data: fontData[i] as Uint8Array })));
    const wasm = (await (createModule as (arg: object) => Promise<unknown>)({
      __poolSize: 0,
      __out: () => {},
    })) as JassubModule;

    const results: Record<string, unknown> = {};
    let memoryBytes = 0;
    for (const path of scripts) {
      const text = await commands.readFile(`test-suite/${path}`);
      const track = parseAss(text);
      let t0 = Number.POSITIVE_INFINITY;
      for (let i = 0; i < track.events.count; i++) {
        t0 = Math.min(t0, track.events.start[i] as number);
      }
      const times = Array.from({ length: WARM_FRAMES + 1 }, (_, k) =>
        Math.round(t0 + 100 + k * FRAME_MS),
      );
      let scriptMemory = 0;
      const first: Record<Side, number[]> = { ts: [], wasm: [], flat: [], jassub: [] };
      const warm: Record<Side, number[]> = { ts: [], wasm: [], flat: [], jassub: [] };

      for (let round = 0; round < ROUNDS; round++) {
        // the order rotates, so no side always runs right after the same other one
        for (let s = 0; s < SIDES.length; s++) {
          const side = SIDES[(s + round) % SIDES.length] as Side;
          if (side === 'jassub') {
            const lib = new wasm.JASSUB(WIDTH, HEIGHT, 'Lato');
            const ptrs: number[] = [];
            for (let i = 0; i < jassubFonts.length; i++) {
              const data = fontData[i] as Uint8Array;
              const ptr = wasm._malloc(data.byteLength) >>> 0;
              (globalThis as unknown as { HEAPU8RAW: Uint8Array }).HEAPU8RAW.set(data, ptr);
              lib.addFont(`font-${i}`, ptr, data.byteLength);
              ptrs.push(ptr);
            }
            lib.createTrackMem(text);
            const frameTimes: number[] = [];
            for (const t of times) {
              const start = performance.now();
              lib.rawRender(t / 1000, 1);
              frameTimes.push(performance.now() - start);
            }
            first.jassub.push(frameTimes[0] as number);
            warm.jassub.push(median(frameTimes.slice(1)));
            lib.removeTrack();
            lib.quitLibrary();
            lib.delete();
            continue;
          }
          const kernels =
            side === 'wasm' || side === 'flat' ? await createKernels(wasmAssBytes()) : null;
          const exports = kernels?.instance?.exports;
          const fillKernel =
            side === 'flat' && exports
              ? new WasmAssFillKernel(exports['memory'] as WebAssembly.Memory, exports, 4, false)
              : (kernels?.fillKernel(4) ?? null);
          const blurKernel = kernels?.blurKernel() ?? null;
          const maskKernel = kernels?.maskKernel() ?? null;
          if (kernels) expect(maskKernel).not.toBeNull();
          if (kernels) expect(blurKernel).not.toBeNull();
          if (kernels) expect(fillKernel).not.toBeNull();
          const cpu = new CpuRenderer({
            fonts,
            script: text,
            width: WIDTH,
            height: HEIGHT,
            ...(fillKernel && { fillKernel }),
            ...(blurKernel && { blurKernel }),
            ...(maskKernel && { maskKernel }),
          });
          const frameTimes: number[] = [];
          for (const t of times) {
            const start = performance.now();
            await cpu.render(t);
            frameTimes.push(performance.now() - start);
          }
          first[side].push(frameTimes[0] as number);
          warm[side].push(median(frameTimes.slice(1)));
          if (kernels) {
            memoryBytes = Math.max(memoryBytes, kernels.memoryBytes);
            scriptMemory = Math.max(scriptMemory, kernels.memoryBytes);
          }
        }
      }
      results[path] = {
        events: track.events.count,
        kernelMemoryBytes: scriptMemory,
        firstFrameMs: Object.fromEntries(
          SIDES.map((s) => [s, { median: median(first[s]), runs: first[s] }]),
        ),
        warmFrameMs: Object.fromEntries(
          SIDES.map((s) => [s, { median: median(warm[s]), runs: warm[s] }]),
        ),
      };
    }

    const report = {
      date: new Date().toISOString(),
      browser: server.browser,
      userAgent: navigator.userAgent,
      frame: `${WIDTH}x${HEIGHT}`,
      rounds: ROUNDS,
      warmFramesPerRound: WARM_FRAMES,
      kernelMemoryBytes: memoryBytes,
      note: 'ts: CpuRenderer. wasm: the same with the wasm-ass kernels. flat: the same without the lines group. jassub: rawRender. A new renderer every round, first frame and the median of the next frames, sides interleaved.',
      results,
    };
    await commands.writeFile(
      `test-suite/results/perf/wasm-ass-fill-${server.browser}.json`,
      `${JSON.stringify(report, null, 2)}\n`,
    );
    expect(Object.keys(results)).toHaveLength(scripts.length);
  },
  1_800_000,
);
