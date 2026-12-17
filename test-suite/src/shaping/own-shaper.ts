// The shaper under test: @akemisub/text at the font's units-per-em scale.
import {
  BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE,
  Buffer,
  DIRECTION_LTR,
  DIRECTION_RTL,
  DIRECTION_TTB,
  FEATURE_GLOBAL_END,
  type Feature,
  loadAat,
  loadShaper,
  parseFontFile,
  ShapeFont,
  shape,
  tag,
} from '@akemisub/text';
import type { ConformanceShaper, ShapedGlyph, ShapeRequest } from './conformance.ts';

// The conformance runner is synchronous, so all shaping code is loaded up front.
await Promise.all([
  loadAat(),
  ...(['arabic', 'hangul', 'hebrew', 'indic', 'khmer', 'myanmar', 'thai', 'use'] as const).map(
    loadShaper,
  ),
]);

/** ISO 15924 tag for an OpenType-style script string, as hb_script_from_string. */
function scriptTag(script: string): number {
  return tag(script.charAt(0).toUpperCase() + script.slice(1).toLowerCase());
}

/**
 * harfbuzzjs is built with HB_TINY, which drops HarfBuzz's vertical metrics: every glyph
 * advances one em and has its origin at the ascender. These callbacks do the same, so the
 * rest of vertical shaping can be compared.
 */
function useTinyVerticalMetrics(font: ShapeFont): void {
  const ascender = font.face.hhea?.ascender ?? 0;
  font.funcs = {
    nominalGlyph: (c) => font.nominalGlyph(c),
    variationGlyph: (c, s) => font.variationGlyph(c, s),
    hAdvance: (g) => font.hAdvance(g),
    extents: (g, out) => font.extents(g, out),
    vAdvance: () => -font.yScale,
    vOrigin: (g, out) => {
      out[0] = Math.trunc(font.hAdvance(g) / 2);
      out[1] = font.emScaleY(ascender);
    },
  };
}

export const ownShaper: ConformanceShaper = {
  name: '@akemisub/text',
  version: '0.0.0',
  loadFont(bytes) {
    const font = new ShapeFont(parseFontFile(bytes).face(0));
    useTinyVerticalMetrics(font);
    const buffer = new Buffer();
    return (request: ShapeRequest): ShapedGlyph[] => {
      buffer.reset();
      buffer.addText(request.text);
      // Matches the reference, which inserts no dotted circles.
      buffer.flags = BUFFER_DO_NOT_INSERT_DOTTED_CIRCLE;
      buffer.script = scriptTag(request.script);
      buffer.language = request.language ?? '';
      buffer.direction =
        request.direction === 'rtl'
          ? DIRECTION_RTL
          : request.direction === 'ttb'
            ? DIRECTION_TTB
            : DIRECTION_LTR;
      const features: Feature[] = Object.entries(request.features).map(([name, value]) => ({
        tag: tag(name),
        value,
        start: 0,
        end: FEATURE_GLOBAL_END,
      }));
      shape(font, buffer, features);
      const out: ShapedGlyph[] = [];
      for (let i = 0; i < buffer.len; i++) {
        out.push([
          buffer.glyph[i] as number,
          buffer.cluster[i] as number,
          buffer.xAdvance[i] as number,
          buffer.yAdvance[i] as number,
          buffer.xOffset[i] as number,
          buffer.yOffset[i] as number,
        ]);
      }
      return out;
    };
  },
};
