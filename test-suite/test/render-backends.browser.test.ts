// Every render tier on a playing video, graded against the CPU reference with the libass `compare`
// metric (spec 04 section 4): WebGPU and WebGL2 must be GOOD, WebGL1 and Canvas2D BAD.
// Canvas2D draws the reference's own bytes, so it is checked for SAME.
import { type BackendType, FontManager, SubtitleEngine } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  gradeFrames,
  ReferenceRenderer,
  readCanvas,
  WorkerTracker,
} from '../src/browser-engine.ts';
import type { Grade } from '../src/compare.ts';

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const VIDEO_URL = new URL('../fixtures/video/playback-320x180.webm', import.meta.url).href;
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;
const VIDEO_WIDTH = 320;
const VIDEO_HEIGHT = 180;

const SCRIPT = `[Script Info]
ScriptType: v4.00+
PlayResX: ${VIDEO_WIDTH}
PlayResY: ${VIDEO_HEIGHT}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,0,0,10,1
Style: Box,Lato,28,&H0000FFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,3,3,0,8,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,One
Dialogue: 0,0:00:03.00,0:00:05.00,Default,,0,0,0,,{\\blur2\\fad(300,300)}Two
Dialogue: 0,0:00:00.50,0:00:04.00,Default,,0,0,60,,{\\an8\\pos(160,30)\\move(160,30,200,30)}Moving
Dialogue: 1,0:00:00.00,0:00:05.00,Box,,0,0,0,,{\\1c&H3030FF&\\clip(0,0,200,120)}Boxed and clipped
Dialogue: 2,0:00:01.00,0:00:05.00,Default,,0,0,0,,{\\pos(60,100)\\frz20\\fscx150}Rotated
`;

const RANK: Record<Grade, number> = { SAME: 0, GOOD: 1, BAD: 2, FAIL: 3 };

// The worst grade each tier may have
const LIMITS: readonly { backend: BackendType; limit: Grade; required: boolean }[] = [
  { backend: 'canvas2d', limit: 'SAME', required: true },
  { backend: 'webgl2', limit: 'GOOD', required: true },
  { backend: 'webgl1', limit: 'BAD', required: true },
  // not every browser build has WebGPU
  { backend: 'webgpu', limit: 'GOOD', required: false },
];

const tracker = new WorkerTracker();
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];
let latoBytes: Uint8Array | undefined;

async function lato(): Promise<Uint8Array> {
  latoBytes ??= new Uint8Array(await (await fetch(LATO_URL)).arrayBuffer());
  return latoBytes;
}

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of tracker.all.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

function makeContainer(width: number, height: number): HTMLElement {
  const container = document.createElement('div');
  container.style.cssText = `position:relative;width:${width}px;height:${height}px`;
  document.body.append(container);
  elements.push(container);
  return container;
}

async function loadVideo(container: HTMLElement): Promise<HTMLVideoElement> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  container.append(video);
  video.src = VIDEO_URL;
  await new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('the test video did not load')), {
      once: true,
    });
  });
  return video;
}

function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = seconds;
  });
}

async function settle(engine: SubtitleEngine): Promise<void> {
  let stable = 0;
  let last = -1;
  while (stable < 6) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const s = engine.stats();
    const done = s.framesDrawn + s.framesUnchanged + s.framesDropped;
    stable = s.framesRequested === last && done >= s.framesRequested ? stable + 1 : 0;
    last = s.framesRequested;
  }
}

// Whether the browser can run the tier at all, found the way the engine finds it
async function available(backend: BackendType): Promise<boolean> {
  const canvas = new OffscreenCanvas(1, 1);
  if (backend === 'webgpu') {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!(await gpu?.requestAdapter().catch(() => null));
  }
  const id = ({ canvas2d: '2d', webgl2: 'webgl2', webgl1: 'webgl' } as const)[backend];
  return canvas.getContext(id) !== null;
}

describe.runIf(supported)('render tiers on a playing video', () => {
  for (const { backend, limit, required } of LIMITS) {
    it(`${backend} grades ${limit} or better while seeking, playing and resizing`, async (ctx) => {
      if (!(await available(backend))) {
        if (required) throw new Error(`${backend} is not available in this browser`);
        ctx.skip();
        return;
      }
      const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
      const video = await loadVideo(container);
      const engine = await SubtitleEngine.create({
        video,
        container,
        createWorker: tracker.create,
        defaultFamily: 'Lato',
        backend,
      });
      engines.push(engine);
      // WebGPU is reported once its device is up
      await expect.poll(() => engine.stats().backend, { timeout: 5000 }).toBe(backend);
      await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
      let lastRenderMs = -1;
      engine.on('render', (e) => {
        lastRenderMs = e.timeMs;
      });
      await engine.select(await engine.load({ text: SCRIPT }));

      const fonts = await FontManager.create({ defaultFamily: 'Lato' });
      await fonts.addFonts([{ name: 'Lato', data: await lato() }]);
      const references = new Map<string, ReferenceRenderer>();
      const worst: { grade: Grade; maxError: number; diffPixels: number }[] = [];
      const sample = async (label: string): Promise<void> => {
        await settle(engine);
        const shown = readCanvas(container.querySelector('canvas') as HTMLCanvasElement);
        const key = `${shown.width}x${shown.height}`;
        let reference = references.get(key);
        if (!reference) {
          reference = new ReferenceRenderer({
            fonts,
            script: SCRIPT,
            width: shown.width,
            height: shown.height,
            storageWidth: VIDEO_WIDTH,
            storageHeight: VIDEO_HEIGHT,
          });
          references.set(key, reference);
        }
        const graded = gradeFrames(shown, await reference.frame(lastRenderMs));
        worst.push(graded);
        expect(graded.litPixels, `${label}: lit pixels`).toBeGreaterThan(100);
        expect(
          RANK[graded.grade],
          `${backend} ${label} at ${lastRenderMs} ms, ${key}: ${graded.grade}, ${graded.diffPixels} pixels differ, max error ${graded.maxError}`,
        ).toBeLessThanOrEqual(RANK[limit]);
      };

      for (const seconds of [0.2, 1.5, 2.5, 3.1, 3.5, 3.9]) {
        await seekTo(video, seconds);
        await sample(`seek ${seconds}`);
      }
      await seekTo(video, 0.2);
      await video.play();
      await expect.poll(() => video.currentTime, { timeout: 5000 }).toBeGreaterThan(1.2);
      video.pause();
      await sample('after play');

      container.style.width = '480px';
      container.style.height = '270px';
      await expect
        .poll(() => (container.querySelector('canvas') as HTMLCanvasElement).width, {
          timeout: 5000,
        })
        .toBe(480);
      await sample('after resize');
      await seekTo(video, 0.5);
      await sample('seek after resize');

      const grades = worst.map((g) => g.grade);
      console.info(
        `${backend}: ${[...new Set(grades)].join(', ')}, largest error ${Math.max(...worst.map((g) => g.maxError))}, most differing pixels ${Math.max(...worst.map((g) => g.diffPixels))}`,
      );
    });
  }

  it('picks the best tier the browser can run on auto', async () => {
    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = await loadVideo(container);
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: tracker.create,
      defaultFamily: 'Lato',
    });
    engines.push(engine);
    await expect.poll(() => engine.stats().backend, { timeout: 5000 }).toBeDefined();
    const chosen = engine.stats().backend;
    const order: BackendType[] = ['webgpu', 'webgl2', 'webgl1', 'canvas2d'];
    let best: BackendType | undefined;
    for (const b of order) {
      if (await available(b)) {
        best = b;
        break;
      }
    }
    expect(chosen).toBe(best);
  });

  it('rejects an unknown tier', async () => {
    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = await loadVideo(container);
    await expect(
      SubtitleEngine.create({
        video,
        container,
        createWorker: tracker.create,
        backend: 'vulkan' as never,
      }),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});
