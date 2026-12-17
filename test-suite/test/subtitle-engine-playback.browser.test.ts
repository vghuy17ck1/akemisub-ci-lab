// M13 done-when checks in a browser: a playing video with an ASS track, seeks, pause and resize
// graded against the CPU reference, destroy leaving nothing behind, and the M07 catalog gate.
import {
  collectFontUses,
  type FontEvent,
  FontManager,
  parseAss,
  type RasterWorkerHandle,
  SubtitleEngine,
  tokenizeAssTrack,
  UrlFontCatalog,
} from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  gradeFrames,
  ReferenceRenderer,
  readCanvas,
  WorkerTracker,
} from '../src/browser-engine.ts';

const supported = 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
const VIDEO_URL = new URL('../fixtures/video/playback-320x180.webm', import.meta.url).href;
const LATO_URL = new URL('../fonts/files/Lato-Regular.ttf', import.meta.url).href;
const VIDEO_WIDTH = 320;
const VIDEO_HEIGHT = 180;

const HEADER = (font: string, size: number) => `[Script Info]
ScriptType: v4.00+
PlayResX: ${VIDEO_WIDTH}
PlayResY: ${VIDEO_HEIGHT}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${font},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

const SCRIPT = `${HEADER('Lato', 32)}Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,One
Dialogue: 0,0:00:03.00,0:00:05.00,Default,,0,0,0,,{\\blur2\\fad(300,300)}Two
Dialogue: 0,0:00:00.50,0:00:04.00,Default,,0,0,60,,{\\an8\\pos(160,30)\\move(160,30,200,30)}Moving
`;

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

/** Resolves when the engine has drawn every frame it asked for and nothing new came for a while. */
async function settle(engine: SubtitleEngine): Promise<void> {
  let stable = 0;
  let last = -1;
  while (stable < 6) {
    await new Promise((resolve) => setTimeout(resolve, 40));
    const s = engine.stats();
    const done = s.framesDrawn + s.framesUnchanged + s.framesDropped;
    const key = s.framesRequested;
    stable = key === last && done >= s.framesRequested ? stable + 1 : 0;
    last = key;
  }
}

describe.runIf(!supported)('without transferControlToOffscreen', () => {
  it('has nothing to check here', () => {
    expect(supported).toBe(false);
  });
});

describe.runIf(supported)('engine on a playing video', () => {
  it('matches the CPU reference while playing, seeking, pausing and resizing', async () => {
    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = await loadVideo(container);
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: tracker.create,
      backend: 'canvas2d', // these tests grade exact equality
      defaultFamily: 'Lato',
    });
    engines.push(engine);
    await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
    let lastRenderMs = -1;
    engine.on('render', (e) => {
      lastRenderMs = e.timeMs;
    });
    await engine.select(await engine.load({ text: SCRIPT }));

    const fonts = await FontManager.create({ defaultFamily: 'Lato' });
    await fonts.addFonts([{ name: 'Lato', data: await lato() }]);
    const references = new Map<string, ReferenceRenderer>();
    // Returns the number of lit pixels, after checking the canvas against the reference.
    const sample = async (label: string): Promise<number> => {
      await settle(engine);
      const canvas = container.querySelector('canvas') as HTMLCanvasElement;
      const shown = readCanvas(canvas);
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
      const expected = await reference.frame(lastRenderMs);
      const graded = gradeFrames(shown, expected);
      expect(
        graded.grade,
        `${label} at ${lastRenderMs} ms, ${key}: ${graded.diffPixels} pixels differ, max error ${graded.maxError}`,
      ).toBe('SAME');
      return graded.litPixels;
    };

    // paused sample times: before, inside and after the fade of the second event
    for (const seconds of [0.2, 1.5, 2.5, 3.1, 3.5, 3.9]) {
      await seekTo(video, seconds);
      expect(await sample(`seek ${seconds}`), `lit pixels at ${seconds}`).toBeGreaterThan(100);
    }

    // play for a while, pause, and check the frame the engine stopped on
    await seekTo(video, 0.2);
    await video.play();
    await expect.poll(() => video.currentTime, { timeout: 5000 }).toBeGreaterThan(1.2);
    video.pause();
    await sample('after play');

    // resize: the engine redraws at the new size
    container.style.width = '480px';
    container.style.height = '270px';
    await expect
      .poll(() => (container.querySelector('canvas') as HTMLCanvasElement).width, { timeout: 5000 })
      .toBe(480);
    await sample('after resize');
    await seekTo(video, 0.5);
    await sample('seek after resize');
  });
});

const RASTER_WORKER_URL = new URL(
  '../../packages/core/dist/worker/raster-worker.js',
  import.meta.url,
).href;

// Two waves of 20 events. The raster pool starts on the first wave, which the layout worker still
// makes, and the second wave is the first one the pool makes masks for. It starts over 1 s after
// the first frame, out of reach of the events prepared while idle.
const HEAVY = `${HEADER('Lato', 40)}${Array.from({ length: 40 }, (_, i) => {
  const [start, end] = i < 20 ? ['0:00:00.00', '0:00:01.00'] : ['0:00:02.00', '0:00:04.00'];
  const x = 5 + (i % 4) * 78;
  const y = 5 + Math.floor((i % 20) / 4) * 32;
  return `Dialogue: 0,${start},${end},Default,,0,0,0,,{\\an7\\pos(${x},${y})}Line ${i} ok\n`;
}).join('')}`;

type EngineExtra = Partial<Parameters<typeof SubtitleEngine.create>[0]>;

// Starts an engine on a script and grades a frame at each time against the CPU reference.
// `onEngine` runs right after the engine exists, `beforeSelect` just before the track is shown.
async function gradeScript(
  script: string,
  times: readonly number[],
  extra: EngineExtra,
  hooks: { onEngine?: (engine: SubtitleEngine) => void; beforeSelect?: () => void } = {},
) {
  const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
  const video = await loadVideo(container);
  const engine = await SubtitleEngine.create({
    video,
    container,
    createWorker: tracker.create,
    backend: 'canvas2d',
    defaultFamily: 'Lato',
    rasterWorkers: 2,
    ...extra,
  });
  engines.push(engine);
  hooks.onEngine?.(engine);
  await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
  let lastRenderMs = -1;
  engine.on('render', (e) => {
    lastRenderMs = e.timeMs;
  });
  const track = await engine.load({ text: script });
  hooks.beforeSelect?.();
  await engine.select(track);
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts([{ name: 'Lato', data: await lato() }]);
  const reference = new ReferenceRenderer({
    fonts,
    script,
    width: VIDEO_WIDTH,
    height: VIDEO_HEIGHT,
    storageWidth: VIDEO_WIDTH,
    storageHeight: VIDEO_HEIGHT,
  });
  for (const seconds of times) {
    await seekTo(video, seconds);
    await settle(engine);
    const shown = readCanvas(container.querySelector('canvas') as HTMLCanvasElement);
    const graded = gradeFrames(shown, await reference.frame(lastRenderMs));
    expect(graded.litPixels, `lit pixels at ${seconds}`).toBeGreaterThan(100);
    expect(graded.grade, `at ${lastRenderMs} ms: ${graded.diffPixels} pixels differ`).toBe('SAME');
  }
  return engine;
}

const gradeHeavy = (extra: EngineExtra, hooks?: Parameters<typeof gradeScript>[3]) =>
  gradeScript(HEAVY, [0.5, 2.5], extra, hooks);

// A raster worker the test can count, and see stopped
function countedWorker(counts: { made: number; terminated: number }): RasterWorkerHandle {
  const worker = new Worker(RASTER_WORKER_URL, { type: 'module' });
  const terminate = worker.terminate.bind(worker);
  worker.terminate = () => {
    counts.terminated++;
    terminate();
  };
  counts.made++;
  return worker as unknown as RasterWorkerHandle;
}

describe.runIf(supported)('raster workers made by the page', () => {
  it('runs the jobs in workers from rasterWorkerUrl, the default way', async () => {
    const engine = await gradeHeavy({ rasterWorkerUrl: RASTER_WORKER_URL });
    expect(engine.stats().rasterJobs).toBeGreaterThan(0);
  });

  it('loads the raster workers while idle but runs no job for a light script', async () => {
    const counts = { made: 0, terminated: 0 };
    const engine = await gradeScript(SCRIPT, [0.2, 1.5], {
      createRasterWorker: () => countedWorker(counts),
    });
    expect(counts.made).toBe(2);
    expect(engine.stats().rasterJobs).toBe(0);
  });

  it('makes the raster workers when the first wave starts the pool, with the same pixels', async () => {
    const counts = { made: 0, terminated: 0 };
    let madeBeforeShown = -1;
    const engine = await gradeHeavy(
      { createRasterWorker: () => countedWorker(counts) },
      { beforeSelect: () => (madeBeforeShown = counts.made) },
    );
    expect(madeBeforeShown).toBe(0);
    expect(counts.made).toBe(2);
    expect(engine.stats().rasterJobs).toBeGreaterThan(0);
    engine.destroy();
    expect(counts.terminated).toBe(2);
  });

  it('keeps showing subtitles when the factory throws, and reports it', async () => {
    const errors: string[] = [];
    let asked = 0;
    const engine = await gradeHeavy(
      {
        createRasterWorker: () => {
          asked++;
          throw new Error('no workers here');
        },
      },
      { onEngine: (e) => e.on('error', (event) => errors.push(event.error.code)) },
    );
    expect(asked).toBeGreaterThan(0);
    expect(errors).toEqual(['worker-failed']);
    expect(engine.stats().rasterJobs).toBe(0);
  });

  it('falls back to the layout worker when a raster worker fails', async () => {
    let made = 0;
    const engine = await gradeHeavy({
      createRasterWorker: () => {
        made++;
        const listeners: (() => void)[] = [];
        // fails as soon as it is connected
        return {
          postMessage: () =>
            queueMicrotask(() => {
              for (const fail of listeners) fail();
            }),
          addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
          terminate: () => {},
        } as unknown as RasterWorkerHandle;
      },
    });
    expect(made).toBe(2);
    expect(engine.stats().rasterJobs).toBe(0);
  });

  it('stops raster workers that were made when the engine is destroyed at once', async () => {
    const counts = { made: 0, terminated: 0 };
    const engine = await gradeHeavy({ createRasterWorker: () => countedWorker(counts) });
    engine.destroy();
    expect(counts.terminated).toBe(counts.made);
  });
});

describe.runIf(supported)('engine with raster workers', () => {
  it('matches the CPU reference with 2 raster workers and survives destroy', async () => {
    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = await loadVideo(container);
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: tracker.create,
      backend: 'canvas2d', // these tests grade exact equality
      defaultFamily: 'Lato',
      rasterWorkers: 2,
      rasterWorkerUrl: RASTER_WORKER_URL,
    });
    engines.push(engine);
    await engine.setFonts({ fonts: [{ name: 'Lato', data: await lato() }] });
    let lastRenderMs = -1;
    engine.on('render', (e) => {
      lastRenderMs = e.timeMs;
    });
    await engine.select(await engine.load({ text: SCRIPT }));

    const fonts = await FontManager.create({ defaultFamily: 'Lato' });
    await fonts.addFonts([{ name: 'Lato', data: await lato() }]);
    const reference = new ReferenceRenderer({
      fonts,
      script: SCRIPT,
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      storageWidth: VIDEO_WIDTH,
      storageHeight: VIDEO_HEIGHT,
    });
    for (const seconds of [0.2, 1.5, 3.1, 3.5, 0.4, 3.9]) {
      await seekTo(video, seconds);
      await settle(engine);
      const shown = readCanvas(container.querySelector('canvas') as HTMLCanvasElement);
      const graded = gradeFrames(shown, await reference.frame(lastRenderMs));
      expect(graded.litPixels, `lit pixels at ${seconds}`).toBeGreaterThan(100);
      expect(
        graded.grade,
        `seek ${seconds} at ${lastRenderMs} ms: ${graded.diffPixels} pixels differ`,
      ).toBe('SAME');
    }
    expect(() => engine.destroy()).not.toThrow();
  });

  it('rejects a bad rasterWorkers value', async () => {
    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = await loadVideo(container);
    for (const bad of [-1, 1.5, 99, 'many']) {
      await expect(
        SubtitleEngine.create({
          video,
          container,
          createWorker: tracker.create,
          rasterWorkers: bad as never,
        }),
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    }
  });
});

describe.runIf(supported)('destroy', () => {
  it('leaves no worker, canvas, listener or observer after 50 create and destroy cycles', async () => {
    const font = await lato();
    const createdBefore = tracker.created;
    const terminatedBefore = tracker.terminated;
    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = document.createElement('video');
    container.append(video);
    const listeners = new Map<string, number>();
    const add = video.addEventListener.bind(video);
    const remove = video.removeEventListener.bind(video);
    video.addEventListener = ((type: string, ...rest: unknown[]) => {
      listeners.set(type, (listeners.get(type) ?? 0) + 1);
      (add as (...a: unknown[]) => void)(type, ...rest);
    }) as typeof video.addEventListener;
    video.removeEventListener = ((type: string, ...rest: unknown[]) => {
      listeners.set(type, (listeners.get(type) ?? 0) - 1);
      (remove as (...a: unknown[]) => void)(type, ...rest);
    }) as typeof video.removeEventListener;

    const OriginalObserver = globalThis.ResizeObserver;
    // observers with a target that were not disconnected (one observer may watch several)
    const active = new Set<ResizeObserver>();
    globalThis.ResizeObserver = class extends OriginalObserver {
      override observe(target: Element, options?: ResizeObserverOptions): void {
        active.add(this);
        super.observe(target, options);
      }
      override disconnect(): void {
        active.delete(this);
        super.disconnect();
      }
    };
    try {
      for (let i = 0; i < 50; i++) {
        const engine = await SubtitleEngine.create({
          video,
          container,
          createWorker: tracker.create,
          defaultFamily: 'Lato',
        });
        await engine.setFonts({ fonts: [{ name: 'Lato', data: font }] });
        await engine.select(await engine.load({ text: SCRIPT }));
        engine.destroy();
      }
    } finally {
      globalThis.ResizeObserver = OriginalObserver;
    }
    expect(tracker.created - createdBefore).toBe(50);
    expect(tracker.terminated - terminatedBefore).toBe(50);
    expect(container.querySelectorAll('canvas')).toHaveLength(0);
    expect(active.size).toBe(0);
    expect(
      [...listeners.values()].every((n) => n === 0),
      JSON.stringify([...listeners]),
    ).toBe(true);
  }, 120_000);
});

interface CatalogFace {
  readonly name: string;
  readonly codepoint: number;
}

describe.runIf(supported)('M07 catalog gate in the engine', () => {
  it('renders the first event with all 30 catalog faces loaded on the first frame', async (ctx) => {
    const base = new URL('../.cache/catalog-30/', import.meta.url);
    const facesResponse = await fetch(new URL('faces.json', base));
    if (!facesResponse.ok) ctx.skip();
    const faces = (await facesResponse.json()) as CatalogFace[];
    expect(faces).toHaveLength(30);
    const text = faces.map((f) => `{\\fn${f.name}}${String.fromCodePoint(f.codepoint)}`).join('');
    const script = `${HEADER(faces[0]?.name ?? 'Lato', 12)}Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,${text}\n`;
    const indexUrl = new URL('index.json', base).href;

    const container = makeContainer(VIDEO_WIDTH, VIDEO_HEIGHT);
    const video = await loadVideo(container);
    const reports: string[] = [];
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: tracker.create,
      backend: 'canvas2d', // these tests grade exact equality
      fonts: { catalog: indexUrl },
    });
    engines.push(engine);
    for (const type of ['font-missing', 'font-load-failed', 'glyph-missing'] as const) {
      engine.on(type, (e) => reports.push(`${type} ${JSON.stringify(e)}`));
    }
    await seekTo(video, 0.2);
    await engine.select(await engine.load({ text: script }));
    await settle(engine);
    expect(reports).toEqual([]);

    // the same event rendered on the main thread after every face is loaded
    const events: FontEvent[] = [];
    const catalog = await UrlFontCatalog.load(indexUrl);
    const fonts = await FontManager.create({ catalog, onEvent: (e) => events.push(e) });
    await fonts.prefetch(collectFontUses(tokenizeAssTrack(parseAss(script))), 0, 2000);
    const reference = new ReferenceRenderer({
      fonts,
      script,
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      storageWidth: VIDEO_WIDTH,
      storageHeight: VIDEO_HEIGHT,
    });
    const shown = readCanvas(container.querySelector('canvas') as HTMLCanvasElement);
    const graded = gradeFrames(shown, await reference.frame(200));
    expect(events).toEqual([]);
    expect(graded.litPixels).toBeGreaterThan(200);
    expect(graded.grade, `${graded.diffPixels} pixels differ, max error ${graded.maxError}`).toBe(
      'SAME',
    );
  });
});
