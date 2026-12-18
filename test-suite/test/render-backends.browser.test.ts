// Every render tier on a playing video, graded against the CPU reference with the libass `compare`
// metric (spec 04 section 4): WebGPU and WebGL2 must be GOOD, WebGL1 and Canvas2D BAD.
// Canvas2D draws the reference's own bytes, so it is checked for SAME.
import { type BackendType, endParkedWorkers, FontManager, SubtitleEngine } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  gradeFrames,
  ReferenceRenderer,
  readCanvas,
  WorkerTracker,
} from '../src/browser-engine.ts';
import type { Grade } from '../src/compare.ts';
import { webglInWorker, webgpuBroken, webgpuWorks } from '../src/gpu-features.ts';
import { loadSource, settle } from '../src/video-fixture.ts';

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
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
  { backend: 'webgl2', limit: 'GOOD', required: false },
  { backend: 'webgl1', limit: 'BAD', required: false },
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

beforeEach(endParkedWorkers);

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
  await loadSource(video);
  return video;
}

function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = seconds;
  });
}

// Whether the browser can run the tier at all: the engine's worker draws it
async function available(backend: BackendType): Promise<boolean> {
  if (backend === 'webgpu') return webgpuWorks();
  if (backend === 'webgl2') return webglInWorker('webgl2');
  if (backend === 'webgl1') return webglInWorker('webgl');
  return new OffscreenCanvas(1, 1).getContext('2d') !== null;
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
      // `auto` goes by the adapter, so a WebGPU device that cannot draw still wins it
      const present =
        b === 'webgpu' ? (await webgpuWorks()) || (await webgpuBroken()) : await available(b);
      if (present) {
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
