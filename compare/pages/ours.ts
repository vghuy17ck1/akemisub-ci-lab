// Page of the engine: a video that only reports a time, frame callbacks at the pace of playback,
// and one timed step per frame. Built by compare/run.mjs from the packages' dist.
import { SubtitleEngine } from '@akemisub/core';
import { wasmAssBytes } from '@akemisub/wasm-ass';

const W = 1920;
const H = 1080;
const r2 = (v: number) => Math.round(v * 100) / 100;
const raf = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()));

async function get(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res;
}

interface Options {
  paceMs: number;
  backend: string;
  rasterWorkers: number;
  kernels: boolean;
}

(window as any).run = async (id: string, times: number[], fontNames: string[], options: Options) => {
  const text = await (await get(`/corpus/${id}/sub.ass`)).text();
  const fonts = await Promise.all(
    fontNames.map(async (n) => ({
      name: n,
      data: await (await get(n === 'Lato-Regular.ttf' ? '/lato' : `/corpus/${id}/${n}`)).arrayBuffer(),
    })),
  );
  const container = document.createElement('div');
  container.style.cssText = `position:relative;width:${W}px;height:${H}px`;
  document.body.append(container);
  const video = document.createElement('video');
  video.style.cssText = `width:${W}px;height:${H}px`;
  container.append(video);
  let now = times[0] as number;
  Object.defineProperty(video, 'currentTime', { get: () => now / 1000, set: () => {} });
  let lastStepMs = now;
  let frameCallback: ((now: number, metadata: { mediaTime: number }) => void) | undefined;
  Object.defineProperty(video, 'paused', { get: () => false });
  Object.defineProperty(video, 'videoWidth', { get: () => W });
  Object.defineProperty(video, 'videoHeight', { get: () => H });
  Object.defineProperty(video, 'requestVideoFrameCallback', {
    value: (cb: any) => {
      frameCallback = cb;
      return 1;
    },
  });
  Object.defineProperty(video, 'cancelVideoFrameCallback', {
    value: () => {
      frameCallback = undefined;
    },
  });
  const errors: string[] = [];
  const engine: any = await SubtitleEngine.create({
    video,
    container,
    defaultFamily: 'Lato',
    backend: options.backend,
    workerUrl: '/dist/akw.js',
    rasterWorkerUrl: '/dist/akr.js',
    fontWorkerUrl: '/dist/font-worker.js',
    ...(options.rasterWorkers > 0 && { rasterWorkers: options.rasterWorkers }),
    ...(options.kernels && {
      wasmKernels: { module: `${location.origin}/dist/kernels.js`, bytes: wasmAssBytes() },
    }),
  } as any);
  engine.on('error', (x: any) => errors.push(`${x.error.code}: ${x.error.message}`.slice(0, 200)));
  await engine.setFonts({ fonts });
  let want: (() => void) | null = null;
  engine.on('render', () => want?.());
  const step = (ms: number) =>
    new Promise<void>((ok) => {
      now = ms;
      const timer = setTimeout(() => {
        want = null;
        ok();
      }, 5000);
      want = () => {
        clearTimeout(timer);
        want = null;
        raf().then(ok);
      };
      const cb = frameCallback;
      // a jump is a seek: the video reports it with an event, not as a presented frame
      const jumped = Math.abs(ms - lastStepMs) > 500;
      lastStepMs = ms;
      if (cb && !jumped) {
        frameCallback = undefined;
        cb(0, { mediaTime: ms / 1000 });
      } else video.dispatchEvent(new Event('seeked'));
    });
  const track = await engine.load({ text });
  await engine.select(track);
  await step(times[0] as number);
  await step((times[0] as number) + 1);
  await (window as any).__cpu0();
  const waits: number[] = [];
  for (const time of times) {
    const begin = performance.now();
    await step(time);
    waits.push(r2(performance.now() - begin));
    // paced like playback: the next frame is asked for one frame period after this one
    const rest = begin + options.paceMs - performance.now();
    if (rest > 0) await new Promise((r) => setTimeout(r, rest));
  }
  const cpu = await (window as any).__cpu1();
  let eng: { backend: string | undefined; restarts: number } | null = null;
  try {
    const stats = engine.stats();
    eng = { backend: stats.backend, restarts: stats.workerRestarts };
  } catch {}
  await new Promise((r) => setTimeout(r, 300));
  engine.destroy?.();
  return { waits, cpu, eng, errors: errors.slice(0, 3) };
};
