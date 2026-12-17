// Stage fixtures: one-event scripts in feature order with native references (spec 04 section 4).
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AssImage, blendFfmpegRgb24 } from './blend.ts';
import {
  type CompareResult,
  compareImages,
  fromOpaqueRgb8,
  fromStraightRgba8,
  type Grade,
} from './compare.ts';
import { diffImage } from './diff-image.ts';
import { fontPath, testFont } from './fonts.ts';
import { readPng, writePng } from './png.ts';
import { framePath, readRefs } from './references.ts';

export interface Stage {
  readonly name: string;
  readonly feature: string;
  /** Grade the CPU path must reach. */
  readonly cpu: Grade;
}

export interface StageRenderRequest {
  readonly script: string;
  /** Absolute font paths. */
  readonly fonts: readonly string[];
  readonly width: number;
  readonly height: number;
  readonly timeMs: number;
}

/** Renders one frame as libass would hand it to a player. */
export type StageRenderer = (request: StageRenderRequest) => Promise<Iterable<AssImage>>;

export interface StageResult {
  readonly name: string;
  readonly timeMs: number;
  readonly expected: Grade;
  readonly compare: CompareResult;
  readonly passed: boolean;
  /** Written when the stage fails. */
  readonly diffPath?: string;
}

const gradeRank: Record<Grade, number> = { SAME: 0, GOOD: 1, BAD: 2, FAIL: 3 };

export function readStages(dir: string): readonly Stage[] {
  const file = JSON.parse(readFileSync(join(dir, 'stages.json'), 'utf8')) as {
    stages: Stage[];
  };
  return file.stages;
}

/**
 * Node CPU mode: blends the renderer's images onto black like ffmpeg's `ass` filter and grades
 * them against the stored references. Failing frames get a diff image in `diffDir`.
 */
export async function runStages(
  dir: string,
  render: StageRenderer,
  diffDir: string,
  include: (stage: Stage) => boolean = () => true,
): Promise<readonly StageResult[]> {
  const refs = readRefs(dir);
  const results: StageResult[] = [];
  for (const stage of readStages(dir).filter(include)) {
    const refCase = refs.cases[stage.name];
    if (!refCase) throw new Error(`${dir}/refs.json has no case ${stage.name}`);
    const fonts = refCase.fonts.map((file) => fontPath(testFont(file)));
    for (const timeMs of refCase.timesMs) {
      const { width, height } = refCase;
      const frame = new Uint8Array(width * height * 3);
      const script = join(dir, `${stage.name}.ass`);
      blendFfmpegRgb24(
        frame,
        width,
        height,
        await render({ script, fonts, width, height, timeMs }),
      );
      const png = readPng(framePath(dir, stage.name, timeMs));
      const reference = fromStraightRgba8(png.width, png.height, png.data);
      const candidate = fromOpaqueRgb8(width, height, frame);
      const compare = compareImages(reference, candidate);
      const passed = gradeRank[compare.grade] <= gradeRank[stage.cpu];
      let diffPath: string | undefined;
      if (!passed) {
        mkdirSync(diffDir, { recursive: true });
        diffPath = join(diffDir, `${stage.name}-${String(timeMs).padStart(4, '0')}-diff.png`);
        writePng(diffPath, diffImage(reference, candidate));
      }
      const result = { name: stage.name, timeMs, expected: stage.cpu, compare, passed };
      results.push(diffPath === undefined ? result : { ...result, diffPath });
    }
  }
  return results;
}
