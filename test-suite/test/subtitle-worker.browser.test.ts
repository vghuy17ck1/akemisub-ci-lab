// The real module worker: protocol, fonts and drawing on a transferred canvas.
import { type FrameDone, WorkerClient, type WorkerLike } from '@akemisub/core';
import { expect, it } from 'vitest';
import { webgpuBroken } from '../src/gpu-features.ts';

const SCRIPT = `[Script Info]
ScriptType: v4.00+
PlayResX: 320
PlayResY: 180

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,32,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,0,0,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:05.00,Default,,0,0,0,,Hello worker
`;

function litPixels(canvas: HTMLCanvasElement): number {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
  ctx.drawImage(canvas, 0, 0);
  const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) n++;
  return n;
}

// Safari 16.4 and newer have the API. Playwright's WebKit build on Windows does not, so skip it there.
it.runIf('transferControlToOffscreen' in HTMLCanvasElement.prototype)(
  'draws a track on the canvas the worker owns',
  async (ctx) => {
    if (await webgpuBroken())
      return ctx.skip('auto picks WebGPU here, and its device cannot finish a frame');
    const element = document.createElement('canvas');
    document.body.append(element);
    const frames: FrameDone[] = [];
    const problems: string[] = [];
    const client = await WorkerClient.start({
      init: { width: 320, height: 180, fonts: { defaultFamily: 'Lato' } },
      createWorker: () =>
        new Worker(new URL('../../packages/core/dist/worker/worker.js', import.meta.url), {
          type: 'module',
        }) as unknown as WorkerLike,
      createCanvas: () => element.transferControlToOffscreen(),
      onFrame: (f) => frames.push(f),
      onError: (e) => problems.push(e.message),
    });
    try {
      const font = await (
        await fetch(new URL('../fonts/files/Lato-Regular.ttf', import.meta.url))
      ).arrayBuffer();
      await client.addFonts([{ name: 'Lato', data: font }]);
      const { id } = await client.load(SCRIPT);
      await client.select(id, 1000);
      // the placeholder canvas shows the worker's frame a little after the worker commits it
      await expect.poll(() => litPixels(element)).toBeGreaterThan(100);
      // a GPU tier skips a frame while it is still busy with the last one, so ask again
      const frameWhenFree = async (timeMs: number): Promise<FrameDone | undefined> => {
        const from = frames.length;
        for (let attempt = 0; attempt < 100; attempt++) {
          const count = frames.length;
          client.frame(timeMs);
          await expect
            .poll(() => frames.length, { message: problems.join() })
            .toBeGreaterThan(count);
          if (!frames[frames.length - 1]?.busy) break;
        }
        return frames.length > from ? frames[frames.length - 1] : undefined;
      };
      expect(await frameWhenFree(2000)).toMatchObject({ changed: false, activeEvents: 1 });
      expect(await frameWhenFree(6000)).toMatchObject({ changed: true, activeEvents: 0 });
      await expect.poll(() => litPixels(element)).toBe(0);
      await expect(client.load(new Uint8Array(0))).rejects.toMatchObject({
        code: 'ass-invalid-script',
      });
    } finally {
      client.destroy();
    }
  },
);
