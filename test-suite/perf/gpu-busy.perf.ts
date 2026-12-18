// How often the engine skips a frame because the GPU looks busy, with a real worker on the
// hardware adapter. The video is stepped at 24 fps in real time. A frame skipped as busy is a
// frame the video did not need to lose when the GPU was in fact idle, so the busy count and the
// share of frames drawn are the numbers to read. Writes test-suite/results/perf/gpu-busy-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/gpu-busy.perf.ts
import { endParkedWorkers, SubtitleEngine, type WorkerLike } from '@akemisub/core';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';

const WIDTH = 1920;
const HEIGHT = 1080;
const SECONDS = 6;
const STEP_MS = 1000 / 24;

const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];
const scripts = [
  'fixtures/stress/perf/timed-many.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/Kusriya S2 OP1v3.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
];
const backends = ['canvas2d', 'webgl2', 'webgpu'] as const;

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);

// The first Dialogue start in the script, in seconds
function firstStart(text: string): number {
  let first = Number.POSITIVE_INFINITY;
  for (const m of text.matchAll(/^Dialogue: *\d+,(\d+):(\d+):(\d+)\.(\d+),/gm)) {
    const t = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
    first = Math.min(first, t);
  }
  return first;
}

it('frames skipped as busy per backend', async () => {
  const fonts = await Promise.all(
    fontFiles.map(async (name) => ({
      name,
      data: await (await fetch(fontUrl(name))).arrayBuffer(),
    })),
  );
  const workers: Worker[] = [];
  const results: Record<string, Record<string, unknown>> = {};
  for (const path of scripts) {
    const text = await commands.readFile(`test-suite/${path}`);
    const t0 = firstStart(text);
    results[path] = {};
    for (const backend of backends) {
      const container = document.createElement('div');
      container.style.cssText = `position:relative;width:${WIDTH}px;height:${HEIGHT}px`;
      document.body.append(container);
      const video = document.createElement('video');
      let time = t0;
      Object.defineProperty(video, 'currentTime', { get: () => time });
      Object.defineProperty(video, 'requestVideoFrameCallback', { value: undefined });
      const engine = await SubtitleEngine.create({
        video,
        container,
        defaultFamily: 'Lato',
        backend,
        createWorker: () => {
          const w = new Worker(
            new URL('../../packages/core/dist/worker/worker.js', import.meta.url),
            {
              type: 'module',
            },
          );
          workers.push(w);
          return w as unknown as WorkerLike;
        },
      });
      await engine.setFonts({ fonts });
      await engine.select(await engine.load({ text }));
      const start = performance.now();
      for (let k = 0; performance.now() - start < SECONDS * 1000; k++) {
        time = t0 + (k * STEP_MS) / 1000;
        video.dispatchEvent(new Event('seeked'));
        const next = start + (k + 1) * STEP_MS;
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, next - performance.now())));
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
      const s = engine.stats();
      (results[path] as Record<string, unknown>)[backend] = {
        actualBackend: s.backend,
        requested: s.framesRequested,
        drawn: s.framesDrawn,
        unchanged: s.framesUnchanged,
        dropped: s.framesDropped,
        gpuBusy: s.framesGpuBusy,
        averageRenderMs: Math.round(s.averageRenderMs * 100) / 100,
      };
      engine.destroy();
      container.remove();
    }
  }
  endParkedWorkers();
  for (const w of workers) w.terminate();
  await commands.writeFile(
    `test-suite/results/perf/gpu-busy-${server.browser}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, seconds: SECONDS, results }, null, 2)}\n`,
  );
}, 300_000);
