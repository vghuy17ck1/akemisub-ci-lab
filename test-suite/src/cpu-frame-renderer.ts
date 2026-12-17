// The core CPU renderer for one script, with its frame as `AssImage`s for the blend functions.
// Runs in Node and browsers.
import { CpuRenderer, type FontManager, type GlyphRasterContext } from '@akemisub/core';
import type { AssImage } from './blend.ts';

/** Keeps the layout context and caches across frames, like a renderer. */
export class CpuFrameRenderer {
  private readonly renderer: CpuRenderer;

  constructor(
    fonts: FontManager,
    script: string | Uint8Array,
    width: number,
    height: number,
    tileOrder: 4 | 5 = 4,
  ) {
    this.renderer = new CpuRenderer({ fonts, script, width, height, tileOrder });
  }

  get raster(): GlyphRasterContext {
    return this.renderer.raster;
  }

  /** Renders one frame. Shapers load on demand, so the call is async. */
  async render(timeMs: number): Promise<AssImage[]> {
    const list = await this.renderer.render(timeMs);
    const images: AssImage[] = [];
    for (let i = 0; i < list.count; i++) {
      images.push({
        width: list.width[i] as number,
        height: list.height[i] as number,
        stride: list.stride[i] as number,
        bitmap: (list.buffers[i] as Uint8Array).subarray(list.offset[i] as number),
        color: list.color[i] as number,
        dstX: list.dstX[i] as number,
        dstY: list.dstY[i] as number,
      });
    }
    return images;
  }
}
