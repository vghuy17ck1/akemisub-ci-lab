// Node CPU mode for the stage runner: one CpuFrameRenderer per script file.
import { readFileSync } from 'node:fs';
import type { FontManager, GlyphRasterContext } from '@akemisub/core';
import type { AssImage } from './blend.ts';
import { CpuFrameRenderer } from './cpu-frame-renderer.ts';
import type { StageRenderRequest } from './stages.ts';

/** Keeps each script's renderer across frames. Size is fixed per script. */
export class CpuStageRenderer {
  private readonly fonts: FontManager;
  private readonly tileOrder: 4 | 5;
  private readonly scripts = new Map<string, CpuFrameRenderer>();

  constructor(fonts: FontManager, tileOrder: 4 | 5 = 4) {
    this.fonts = fonts;
    this.tileOrder = tileOrder;
  }

  /** The caches used for `script`, once it has been rendered. */
  raster(script: string): GlyphRasterContext | undefined {
    return this.scripts.get(script)?.raster;
  }

  render(request: StageRenderRequest): Promise<AssImage[]> {
    let renderer = this.scripts.get(request.script);
    if (!renderer) {
      const bytes = readFileSync(request.script);
      renderer = new CpuFrameRenderer(
        this.fonts,
        bytes,
        request.width,
        request.height,
        this.tileOrder,
      );
      this.scripts.set(request.script, renderer);
    }
    return renderer.render(request.timeMs);
  }
}
