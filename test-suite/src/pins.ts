import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FfmpegPin } from './ffmpeg.ts';
import { repoRoot } from './paths.ts';

/** One LLVM release archive: the members to unpack and where clang is afterwards. */
export interface LlvmPlatformPin {
  readonly archive: string;
  readonly sha256: string;
  /** Top folder inside the archive. */
  readonly root: string;
  /** Path of clang below the root. */
  readonly clang: string;
  readonly members: readonly string[];
}

export interface Pins {
  readonly ffmpeg: FfmpegPin;
  readonly assets: {
    readonly 'libass-tests': { readonly repo: string; readonly commit: string };
    readonly 'harfrust-tests': { readonly repo: string; readonly commit: string };
    readonly 'jassub-tests': { readonly repo: string; readonly commit: string };
    readonly 'kamplex-catalog': {
      readonly repo: string;
      readonly commit: string;
      readonly files: Readonly<Record<string, string>>;
    };
  };
  readonly oracle: {
    readonly freetype: string;
    readonly freetypeCommit: string;
    readonly harfbuzz: string;
    readonly fribidi: string;
    readonly libassCommit: string;
    readonly sources: Readonly<Record<string, { readonly url: string; readonly sha256: string }>>;
  };
  readonly llvm: {
    readonly version: string;
    readonly release: string;
    /** Keyed by process.platform-process.arch. */
    readonly platforms: Readonly<Record<string, LlvmPlatformPin>>;
  };
  readonly harfbuzzWasm: {
    readonly harfbuzzjs: string;
    readonly harfbuzz: string;
    readonly sha256: string;
  };
}

export function readPins(): Pins {
  return JSON.parse(readFileSync(join(repoRoot, 'pins.json'), 'utf8')) as Pins;
}
