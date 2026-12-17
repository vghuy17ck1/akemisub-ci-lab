import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { suiteRoot } from './paths.ts';

export interface LibassDumpLine {
  readonly asc: number;
  readonly desc: number;
}

/** A further glyph of the same cluster, from GlyphInfo.next. */
export interface LibassDumpClusterGlyph {
  readonly glyphIndex: number;
  readonly posX: number;
  readonly posY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly advanceX: number;
  readonly advanceY: number;
  readonly shiftX: number;
  readonly shiftY: number;
}

export interface LibassDumpGlyph {
  readonly index: number;
  readonly symbol: number;
  readonly glyphIndex: number;
  readonly faceIndex: number;
  readonly shapeRunId: number;
  readonly postScriptName: string | null;
  readonly posX: number;
  readonly posY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly advanceX: number;
  readonly advanceY: number;
  readonly clusterAdvanceX: number;
  readonly clusterAdvanceY: number;
  readonly shiftX: number;
  readonly shiftY: number;
  readonly asc: number;
  readonly desc: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleFix: number;
  readonly hspacing: number;
  readonly hspacingScaled: number;
  readonly bold: number;
  readonly italic: number;
  readonly flags: number;
  readonly linebreak: number;
  readonly startsNewRun: boolean;
  readonly skip: boolean;
  readonly isTrimmedWhitespace: boolean;
  readonly effectType: number;
  readonly effectTiming: number;
  readonly effectSkipTiming: number;
  readonly frx: number;
  readonly fry: number;
  readonly frz: number;
  readonly fax: number;
  readonly fay: number;
  readonly isDrawing: boolean;
  readonly borderX: number;
  readonly borderY: number;
  readonly borderStyle: number;
  readonly shadowX: number;
  readonly shadowY: number;
  readonly bidiLevel: number;
  readonly cmapIndex: number;
  readonly cluster: readonly LibassDumpClusterGlyph[];
}

/** A mask as libass holds it; data is base64 of stride * h bytes. */
export interface LibassDumpMask {
  readonly left: number;
  readonly top: number;
  readonly w: number;
  readonly h: number;
  readonly stride: number;
  readonly data: string;
}

/** One CombinedBitmapInfo with its composite masks after blur, fix_outline and the shadow shift. */
export interface LibassDumpCombined {
  readonly c: readonly [number, number, number, number];
  readonly effectType: number;
  readonly effectTiming: number;
  readonly filter: {
    readonly flags: number;
    readonly be: number;
    readonly blurX: number;
    readonly blurY: number;
    readonly shadowX: number;
    readonly shadowY: number;
  };
  readonly x: number;
  readonly y: number;
  readonly bitmapCount: number;
  readonly bm: LibassDumpMask | null;
  readonly bmO: LibassDumpMask | null;
  readonly bmS: LibassDumpMask | null;
}

export interface LibassDumpEvent {
  readonly eventIndex: number;
  readonly readOrder: number;
  readonly layer: number;
  readonly borderTop: number;
  readonly borderBottom: number;
  readonly borderX: number;
  readonly hasEimg: boolean;
  readonly initialTop: number;
  readonly collisionShiftY: number;
  readonly finalTop: number;
  readonly finalLeft: number;
  readonly finalWidth: number;
  readonly finalHeight: number;
  readonly detectCollisions: number;
  readonly lines: readonly LibassDumpLine[];
  readonly glyphs: readonly LibassDumpGlyph[];
  /** Set with the combined option. */
  readonly frameTimeMs?: number;
  readonly combined?: readonly LibassDumpCombined[];
}

/** One ASS_Image of the last frame, with its bytes as hex. */
export interface LibassDumpImage {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly stride: number;
  readonly color: number;
  readonly data: string;
}

export interface LibassDumpFrame {
  readonly images?: readonly LibassDumpImage[];
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly storageWidth: number;
  readonly storageHeight: number;
  readonly timeMs: number;
  readonly events: readonly LibassDumpEvent[];
}

export interface LibassDumpOutline {
  readonly nPoints: number;
  readonly nSegments: number;
  readonly points: readonly [number, number][];
  readonly segments: readonly number[];
}

export interface LibassDumpGlyphOutlineResult {
  readonly glyphIndex: number;
  readonly advance: number;
  readonly outline: LibassDumpOutline;
  readonly border: LibassDumpOutline | null;
  readonly borderInner: LibassDumpOutline | null;
}

export interface LibassDumpDrawingOutlineResult {
  readonly cbox: readonly [number, number, number, number];
  readonly outline: LibassDumpOutline;
  readonly border: LibassDumpOutline | null;
  readonly borderInner: LibassDumpOutline | null;
}

export interface DumpFrameOptions {
  readonly assPath: string;
  readonly width: number;
  readonly height: number;
  readonly storageWidth?: number;
  readonly storageHeight?: number;
  readonly timeMs?: number | readonly number[];
  readonly fontsDir?: string;
  readonly fontFiles?: readonly string[];
  readonly sysfonts?: boolean;
  /** Dump the combined bitmaps of every event (C kernels). */
  readonly combined?: boolean;
  /** Capture the events of every requested time, not only the last. */
  readonly captureAll?: boolean;
  /** ASS_FLAG_LARGE_TILES: 32 px tiles. */
  readonly largeTiles?: boolean;
  /** Dump the ASS_Image list of the last requested time. */
  readonly images?: boolean;
  /** ass_set_storage_size(0, 0), so ass_set_pixel_aspect applies. */
  readonly noStorage?: boolean;
  readonly fontScale?: number;
  /** top, bottom, left, right */
  readonly margins?: readonly [number, number, number, number];
  readonly useMargins?: boolean;
  readonly linePosition?: number;
  readonly pixelAspect?: number;
  /** ASS_OVERRIDE_* bits for ass_set_selective_style_override_enabled. */
  readonly overrideBits?: number;
  /** ass_set_selective_style_override: the 24 ASS_Style fields in the order of `libass_dump.c`. */
  readonly userStyle?: readonly (string | number)[];
  /** ass_track_set_feature calls, as ASS_Feature numbers. */
  readonly features?: readonly { readonly feature: number; readonly enable: boolean }[];
}

export interface DumpGlyphOutlineOptions {
  readonly fontPath: string;
  readonly faceIndex?: number;
  readonly codepoint?: number;
  readonly glyphIndex?: number;
  readonly bold?: number;
  readonly italic?: number;
  readonly vertical?: number;
  readonly flags?: number;
  readonly borderStyle?: number;
  readonly borderX?: number;
  readonly borderY?: number;
  readonly eps?: number;
}

export interface DumpDrawingOutlineOptions {
  readonly text: string;
  readonly borderStyle?: number;
  readonly borderX?: number;
  readonly borderY?: number;
  readonly eps?: number;
}

export function libassDumpExePath(): string {
  const name = process.platform === 'win32' ? 'libass_dump.exe' : 'libass_dump';
  return join(suiteRoot, '.cache', 'oracle', 'bin', name);
}

export function libassDumpProblem(): string | undefined {
  const exe = libassDumpExePath();
  if (existsSync(exe)) return undefined;
  const msg = `libass_dump oracle missing at ${exe}. Run test-suite/oracle/install_libass.py.`;
  if (process.env['CI']) throw new Error(msg);
  return msg;
}

function runDump<T>(args: readonly string[]): T {
  const stdout = execFileSync(libassDumpExePath(), [...args], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  try {
    return JSON.parse(stdout) as T;
  } catch (error) {
    const bytes = Buffer.byteLength(stdout);
    throw new Error(
      `libass_dump ${args[0]} gave ${bytes} bytes of output that is not JSON (ends with ${JSON.stringify(stdout.slice(-40))})`,
      { cause: error },
    );
  }
}

export function dumpLibassFrame(options: DumpFrameOptions): LibassDumpFrame {
  const args: string[] = [
    'frame',
    options.assPath,
    '--width',
    String(options.width),
    '--height',
    String(options.height),
  ];
  if (options.storageWidth !== undefined) args.push('--storage-w', String(options.storageWidth));
  if (options.storageHeight !== undefined) args.push('--storage-h', String(options.storageHeight));
  const times = Array.isArray(options.timeMs) ? options.timeMs : [options.timeMs ?? 0];
  for (const t of times) args.push('--time', String(Math.trunc(t)));
  if (options.fontsDir) args.push('--fonts-dir', options.fontsDir);
  if (options.fontFiles) {
    for (const f of options.fontFiles) args.push('--font-file', f);
  }
  if (options.sysfonts) args.push('--sysfonts');
  if (options.combined) args.push('--combined');
  if (options.captureAll) args.push('--capture-all');
  if (options.largeTiles) args.push('--large-tiles');
  if (options.images) args.push('--images');
  if (options.noStorage) args.push('--no-storage');
  if (options.fontScale !== undefined) args.push('--font-scale', String(options.fontScale));
  if (options.margins) args.push('--margins', options.margins.join(','));
  if (options.useMargins !== undefined) args.push('--use-margins', options.useMargins ? '1' : '0');
  if (options.linePosition !== undefined)
    args.push('--line-position', String(options.linePosition));
  if (options.pixelAspect !== undefined) args.push('--pixel-aspect', String(options.pixelAspect));
  if (options.overrideBits !== undefined)
    args.push('--override-bits', String(options.overrideBits));
  if (options.userStyle) args.push('--user-style', options.userStyle.join('|'));
  for (const f of options.features ?? []) {
    args.push('--feature', `${f.feature}=${f.enable ? 1 : 0}`);
  }
  return runDump<LibassDumpFrame>(args);
}

export function dumpLibassGlyphOutline(
  options: DumpGlyphOutlineOptions,
): LibassDumpGlyphOutlineResult {
  const args: string[] = ['outline-glyph', '--font', options.fontPath];
  if (options.faceIndex !== undefined) args.push('--face-index', String(options.faceIndex));
  if (options.codepoint !== undefined) args.push('--cp', String(options.codepoint));
  if (options.glyphIndex !== undefined) args.push('--gid', String(options.glyphIndex));
  if (options.bold !== undefined) args.push('--bold', String(options.bold));
  if (options.italic !== undefined) args.push('--italic', String(options.italic));
  if (options.vertical !== undefined) args.push('--vertical', String(options.vertical));
  if (options.flags !== undefined) args.push('--flags', String(options.flags));
  if (options.borderStyle !== undefined) args.push('--border-style', String(options.borderStyle));
  if (options.borderX !== undefined) args.push('--border-x', String(options.borderX));
  if (options.borderY !== undefined) args.push('--border-y', String(options.borderY));
  if (options.eps !== undefined) args.push('--eps', String(options.eps));
  return runDump<LibassDumpGlyphOutlineResult>(args);
}

export interface LibassDumpTransformResult {
  readonly ok2d: boolean;
  readonly out2d: LibassDumpOutline | null;
  readonly ok3d: boolean;
  readonly out3d: LibassDumpOutline | null;
  readonly minX: number;
}

export interface DumpTransformOptions {
  readonly text: string;
  /** Row-major 3x3; the 2D transform uses the first two rows. */
  readonly matrix?: readonly number[];
  readonly minX?: number;
}

export function dumpLibassTransform(options: DumpTransformOptions): LibassDumpTransformResult {
  const args: string[] = ['transform', '--text', options.text];
  if (options.matrix) args.push('--matrix', options.matrix.map(String).join(','));
  if (options.minX !== undefined) args.push('--min-x', String(options.minX));
  return runDump<LibassDumpTransformResult>(args);
}

/** The parts of core's AssOutline that the raster command needs. */
export interface RasterOutlineInput {
  readonly pointsX: Int32Array;
  readonly pointsY: Int32Array;
  readonly nPoints: number;
  readonly segments: Uint8Array;
  readonly nSegments: number;
}

export interface DumpRasterOptions {
  /** ASS drawing text. */
  readonly text?: string;
  /** Raw outline, used when the shape has quadratic splines that drawings cannot express. */
  readonly outline?: RasterOutlineInput;
  /** Second outline rasterized into the same bitmap. */
  readonly outline1?: RasterOutlineInput;
  readonly tileOrder?: 4 | 5;
}

export interface LibassDumpRasterResult {
  readonly ok: boolean;
  readonly left: number;
  readonly top: number;
  readonly w: number;
  readonly h: number;
  readonly stride: number;
  readonly bytes: Uint8Array;
}

function outlineBlock(o: RasterOutlineInput | undefined): string {
  if (!o) return '0 0\n';
  const points: string[] = [];
  for (let i = 0; i < o.nPoints; i++) points.push(`${o.pointsX[i]} ${o.pointsY[i]}`);
  const segments = Array.from(o.segments.subarray(0, o.nSegments));
  return `${o.nPoints} ${o.nSegments}\n${points.join(' ')}\n${segments.join(' ')}\n`;
}

export function dumpLibassRaster(options: DumpRasterOptions): LibassDumpRasterResult {
  const args: string[] = ['raster', '--tile-order', String(options.tileOrder ?? 4)];
  const dir = mkdtempSync(join(tmpdir(), 'libass-raster-'));
  try {
    if (options.text !== undefined) {
      args.push('--text', options.text);
    } else {
      const file = join(dir, 'outline.txt');
      writeFileSync(file, outlineBlock(options.outline) + outlineBlock(options.outline1));
      args.push('--outline-file', file);
    }
    const raw = runDump<{
      ok: boolean;
      left?: number;
      top?: number;
      w?: number;
      h?: number;
      stride?: number;
      hex?: string;
    }>(args);
    const hex = raw.hex ?? '';
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++)
      bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return {
      ok: raw.ok,
      left: raw.left ?? 0,
      top: raw.top ?? 0,
      w: raw.w ?? 0,
      h: raw.h ?? 0,
      stride: raw.stride ?? 0,
      bytes,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function dumpLibassDrawingOutline(
  options: DumpDrawingOutlineOptions,
): LibassDumpDrawingOutlineResult {
  const args: string[] = ['outline-drawing', '--text', options.text];
  if (options.borderStyle !== undefined) args.push('--border-style', String(options.borderStyle));
  if (options.borderX !== undefined) args.push('--border-x', String(options.borderX));
  if (options.borderY !== undefined) args.push('--border-y', String(options.borderY));
  if (options.eps !== undefined) args.push('--eps', String(options.eps));
  return runDump<LibassDumpDrawingOutlineResult>(args);
}

export interface DumpFilterOptions {
  readonly w: number;
  readonly h: number;
  readonly left: number;
  readonly top: number;
  /** Row-major w * h pixels. */
  readonly pixels: Uint8Array;
  readonly r2x: number;
  readonly r2y: number;
  readonly be: number;
  readonly shiftX?: number;
  readonly shiftY?: number;
}

/** ass_synth_blur (and ass_shift_bitmap when a shift is given) on one bitmap, with the C engine. */
export function dumpLibassFilter(options: DumpFilterOptions): LibassDumpRasterResult {
  const dir = mkdtempSync(join(tmpdir(), 'libass-filter-'));
  try {
    const file = join(dir, 'bitmap.txt');
    const rows: string[] = [`${options.w} ${options.h} ${options.left} ${options.top}`];
    for (let y = 0; y < options.h; y++) {
      const row = options.pixels.subarray(y * options.w, (y + 1) * options.w);
      rows.push(Array.from(row, (v) => v.toString(16).padStart(2, '0')).join(' '));
    }
    writeFileSync(file, `${rows.join('\n')}\n`);
    const raw = runDump<{
      left: number;
      top: number;
      w: number;
      h: number;
      stride: number;
      hex: string;
    }>([
      'filter',
      '--file',
      file,
      '--r2x',
      String(options.r2x),
      '--r2y',
      String(options.r2y),
      '--be',
      String(options.be),
      '--shift-x',
      String(options.shiftX ?? 0),
      '--shift-y',
      String(options.shiftY ?? 0),
    ]);
    const bytes = new Uint8Array(raw.hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Number.parseInt(raw.hex.slice(i * 2, i * 2 + 2), 16);
    }
    return {
      ok: true,
      left: raw.left,
      top: raw.top,
      w: raw.w,
      h: raw.h,
      stride: raw.stride,
      bytes,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
