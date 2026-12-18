// Helpers for browser tests of the engine: the worker, a canvas readback and a reference frame.
import { CpuRenderer, type FontManager, FrameCompositor, type WorkerLike } from '@akemisub/core';
import { type CompareResult, compareImages, fromStraightRgba8 } from './compare.ts';

/** Starts the module worker from source, and records it so a test can count terminations. */
export class WorkerTracker {
  created = 0;
  terminated = 0;
  readonly all: Worker[] = [];
  // workers whose engine told them to destroy: the client ends them itself
  readonly destroying = new Set<Worker>();
  readonly ended = new Set<Worker>();

  create = (): WorkerLike => {
    const worker = new Worker(
      new URL('../../packages/core/dist/worker/worker.js', import.meta.url),
      { type: 'module' },
    );
    this.created++;
    this.all.push(worker);
    const postMessage = worker.postMessage.bind(worker) as (...args: unknown[]) => void;
    worker.postMessage = ((message: { type?: string }, ...rest: unknown[]) => {
      if (message?.type === 'destroy') this.destroying.add(worker);
      postMessage(message, ...rest);
    }) as typeof worker.postMessage;
    const terminate = worker.terminate.bind(worker);
    worker.terminate = () => {
      this.terminated++;
      this.ended.add(worker);
      terminate();
    };
    return worker as unknown as WorkerLike;
  };
}

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Straight alpha RGBA, as a canvas gives it back. */
  readonly rgba: Uint8ClampedArray;
}

function readBack(source: CanvasImageSource, width: number, height: number): Pixels {
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(source, 0, 0);
  return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}

/** Waits for animation frames, so a canvas a GPU drew to shows its newest frame to drawImage. */
export async function afterFrames(count = 2): Promise<void> {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => {
      // a window that gets no frames must not stall the test
      const timer = setTimeout(resolve, 250);
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

/** Reads a canvas once the browser has shown the frame the GPU drew. */
export async function readShown(canvas: HTMLCanvasElement): Promise<ReturnType<typeof readCanvas>> {
  await primeCanvases([canvas]);
  await afterFrames();
  return readCanvas(canvas);
}

const primed = new WeakSet<HTMLCanvasElement>();

/**
 * WebKit gives a blank image for the first drawImage of a canvas whose control went to a worker, and
 * the right one from the next read on. Reads each canvas once, so the tests read pixels. The default
 * is the canvases of the page, which does not reach into a shadow root.
 */
export async function primeCanvases(
  canvases: Iterable<HTMLCanvasElement> = document.querySelectorAll('canvas'),
): Promise<void> {
  const fresh = [...canvases].filter((c) => !primed.has(c));
  for (const canvas of fresh) {
    primed.add(canvas);
    try {
      readCanvas(canvas);
    } catch {
      // Safari on macOS throws on the first read; the test reads again
    }
  }
  if (fresh.length > 0) await new Promise((resolve) => setTimeout(resolve, 100));
}

export function readCanvas(canvas: HTMLCanvasElement): Pixels {
  return readBack(canvas, canvas.width, canvas.height);
}

export interface ReferenceOptions {
  readonly fonts: FontManager;
  readonly script: string;
  readonly width: number;
  readonly height: number;
  readonly storageWidth: number;
  readonly storageHeight: number;
}

/** Renders frames on the main thread with the same code the worker runs. */
export class ReferenceRenderer {
  private readonly renderer: CpuRenderer;
  private readonly compositor: FrameCompositor;

  constructor(options: ReferenceOptions) {
    this.renderer = new CpuRenderer(options);
    this.compositor = new FrameCompositor(options.width, options.height);
  }

  // The same canvas round trip as the engine's output: straight alpha in, then read back.
  async frame(timeMs: number): Promise<Pixels> {
    const { width, height } = this.compositor;
    const plan = await this.renderer.render(timeMs);
    this.compositor.clear();
    this.compositor.blend(plan);
    const image = new ImageData(width, height);
    this.compositor.toStraight(image.data);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    (canvas.getContext('2d') as CanvasRenderingContext2D).putImageData(image, 0, 0);
    return readBack(canvas, width, height);
  }
}

export interface Graded extends CompareResult {
  /** Pixels with any alpha, to tell a drawn frame from an empty one. */
  readonly litPixels: number;
}

/** Grades with the libass `compare` metric. The suite means exact equality by SAME. */
export function gradeFrames(shown: Pixels, expected: Pixels): Graded {
  const toImage = (p: Pixels) =>
    fromStraightRgba8(
      p.width,
      p.height,
      new Uint8Array(p.rgba.buffer, p.rgba.byteOffset, p.rgba.length),
    );
  const result = compareImages(toImage(expected), toImage(shown));
  let litPixels = 0;
  for (let i = 3; i < shown.rgba.length; i += 4) if (shown.rgba[i] !== 0) litPixels++;
  return { ...result, litPixels };
}
