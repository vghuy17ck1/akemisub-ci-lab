// libass parse oracle: JASSUB's WASM libass in the browser. Test tooling only, never shipped.
import createModule from 'jassub/dist/wasm/jassub-worker.js';
import { type AssImage, blendLibassCompare } from '../blend.ts';
import type { Pixels } from '../browser-engine.ts';

/** `ASS_Style` fields as JASSUB `getStyles` returns them. Colours are 0xRRGGBBAA. */
export interface LibassStyle {
  readonly Name: string;
  readonly FontName: string;
  readonly FontSize: number;
  readonly PrimaryColour: number;
  readonly SecondaryColour: number;
  readonly OutlineColour: number;
  readonly BackColour: number;
  readonly Bold: number;
  readonly Italic: number;
  readonly Underline: number;
  readonly StrikeOut: number;
  readonly ScaleX: number;
  readonly ScaleY: number;
  readonly Spacing: number;
  readonly Angle: number;
  readonly BorderStyle: number;
  readonly Outline: number;
  readonly Shadow: number;
  readonly Alignment: number;
  readonly MarginL: number;
  readonly MarginR: number;
  readonly MarginV: number;
  readonly Encoding: number;
  readonly treat_fontname_as_pattern: number;
  readonly Blur: number;
  readonly Justify: number;
}

/** `ASS_Event` fields as JASSUB `getEvents` returns them. Start and Duration are cast to uint32. */
export interface LibassEvent {
  readonly Start: number;
  readonly Duration: number;
  readonly ReadOrder: number;
  readonly Layer: number;
  readonly Style: number;
  readonly MarginL: number;
  readonly MarginR: number;
  readonly MarginV: number;
  readonly Name: string;
  readonly Text: string;
  readonly Effect: string;
}

export interface LibassTrack {
  /** Index 0 is libass's built-in "Default" style. */
  readonly styles: LibassStyle[];
  readonly events: LibassEvent[];
}

interface JassubInstance {
  setLogLevel(level: number): void;
  addFont(name: string, data: number, size: number): void;
  reloadFonts(): void;
  rawRender(timeSeconds: number, force: number): Int32Array | null;
  createTrackMem(text: string): void;
  getStyles(): LibassStyle[];
  getEvents(): LibassEvent[];
  removeTrack(): void;
  quitLibrary(): void;
  delete(): void;
}

interface JassubModule {
  _malloc(size: number): number;
  JASSUB: new (width: number, height: number, defaultFont: string) => JassubInstance;
}

let modulePromise: Promise<JassubModule> | undefined;

function loadModule(): Promise<JassubModule> {
  modulePromise ??= (createModule as (arg: object) => Promise<unknown>)({
    __poolSize: 0,
    __out: () => {},
  }) as Promise<JassubModule>;
  return modulePromise;
}

/** Parses a script with libass and returns its styles and events. */
export async function parseWithLibass(text: string): Promise<LibassTrack> {
  const { JASSUB } = await loadModule();
  const lib = new JASSUB(640, 360, '');
  try {
    lib.createTrackMem(text);
    return { styles: lib.getStyles(), events: lib.getEvents() };
  } finally {
    lib.quitLibrary();
    lib.delete();
  }
}

export interface LibassFrameRequest {
  readonly script: string;
  /** Font files libass may choose from. It has no other fonts. */
  readonly fonts: readonly { readonly name: string; readonly data: Uint8Array }[];
  readonly width: number;
  readonly height: number;
  readonly timeMs: number;
  /** Family libass falls back to. Default none. */
  readonly defaultFont?: string;
}

// The module keeps its heap view here and replaces it when the heap grows
const heap = (): Uint8Array => (globalThis as unknown as { HEAPU8RAW: Uint8Array }).HEAPU8RAW;

/** The images libass makes for one frame, in blend order. */
export async function libassImages(request: LibassFrameRequest): Promise<AssImage[]> {
  const module = await loadModule();
  const lib = new module.JASSUB(request.width, request.height, request.defaultFont ?? '');
  try {
    for (const font of request.fonts) {
      // addFont takes the copy and frees it
      const ptr = module._malloc(font.data.length) >>> 0;
      heap().set(font.data, ptr);
      lib.addFont(font.name, ptr, font.data.length);
    }
    lib.reloadFonts();
    lib.createTrackMem(request.script);
    const view = lib.rawRender(request.timeMs / 1000, 1);
    const images: AssImage[] = [];
    for (let i = 0; view && i < view.length; i += 8) {
      const h = view[i + 1] as number;
      const stride = view[i + 6] as number;
      const bitmap = (view[i + 4] as number) >>> 0;
      images.push({
        width: view[i] as number,
        height: h,
        stride,
        // a copy, since the next render reuses the heap
        bitmap: heap().slice(bitmap, bitmap + stride * h),
        color: (view[i + 5] as number) >>> 0,
        dstX: view[i + 2] as number,
        dstY: view[i + 3] as number,
      });
    }
    return images;
  } finally {
    lib.quitLibrary();
    lib.delete();
  }
}

/**
 * One frame as libass draws it, as straight RGBA on a transparent frame. The images are blended with
 * the `compare` blend (`blend_all`), so the result is what native libass shows without a video.
 */
export async function renderWithLibass(request: LibassFrameRequest): Promise<Pixels> {
  const { width, height } = request;
  const images = await libassImages(request);
  return { width, height, rgba: toStraight(blendLibassCompare(width, height, images)) };
}

// premultiplied RGBA with inverted alpha (0 is opaque) to straight RGBA
function toStraight(frame: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(frame.length);
  for (let i = 0; i < frame.length; i += 4) {
    const alpha = 255 - (frame[i + 3] as number);
    out[i + 3] = alpha;
    if (alpha === 0) continue;
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(((frame[i + k] as number) * 255) / alpha);
  }
  return out;
}
