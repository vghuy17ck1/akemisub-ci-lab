// Lab-only: whether the page can read a 2D canvas back (drawImage, then getImageData). ci/test.sh
// reads the answer to decide which files a Safari that cannot render canvases still runs.
import { commands } from 'vitest/browser';
import { describe, it } from 'vitest';

describe('canvas read', () => {
  it('reads a page 2D canvas', async () => {
    let answer: string;
    try {
      const source = document.createElement('canvas');
      source.width = 8;
      source.height = 8;
      (source.getContext('2d') as CanvasRenderingContext2D).fillRect(0, 0, 8, 8);
      const copy = document.createElement('canvas');
      copy.width = 8;
      copy.height = 8;
      const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(source, 0, 0);
      const alpha = ctx.getImageData(0, 0, 8, 8).data[3];
      answer = alpha === 255 ? 'ok' : `blocked: the copy has alpha ${alpha}`;
    } catch (error) {
      answer = `blocked: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
    }
    console.log(`PROBE canvas read ${answer}`);
    await commands.writeFile('test-suite/results/canvas-read.txt', answer);
  });
});
