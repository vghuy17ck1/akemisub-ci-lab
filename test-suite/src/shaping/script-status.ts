// Which ISO 15924 scripts @akemisub/text shapes like harfbuzzjs. The engine routes the others to
// @akemisub/shaper-harfbuzz; scripts/gen-verified-scripts.ts turns the file into package code.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { suiteRoot } from '../paths.ts';
import { type ConformanceRow, matchCount } from './conformance.ts';
import type { ShapingSuite } from './corpus.ts';

export interface ScriptStatusFile {
  readonly reference: string;
  /**
   * 'verified' when every suite covering the script matches and HarfBuzz uses its default shaper
   * for it; otherwise 'differs' or the HarfBuzz shaper still to port, such as 'hebrew shaper'.
   */
  readonly scripts: Readonly<Record<string, string>>;
}

export const scriptStatusPath = join(suiteRoot, 'fixtures', 'shaping', 'script-status.json');

/**
 * Whether a row matches the reference. harfbuzzjs has no vertical metrics (HB_TINY), so
 * vertical rows only need the same glyphs and clusters.
 */
export function rowMatches(suite: ShapingSuite, row: ConformanceRow): boolean {
  if (suite.direction !== 'ttb') return matchCount(row) === row.total;
  const positions = (row.counts['curated:position'] ?? 0) + (row.counts['fuzz:position'] ?? 0);
  return matchCount(row) + positions === row.total;
}

export function readScriptStatus(): ScriptStatusFile {
  return JSON.parse(readFileSync(scriptStatusPath, 'utf8')) as ScriptStatusFile;
}

export function writeScriptStatus(status: ScriptStatusFile): void {
  writeFileSync(scriptStatusPath, `${JSON.stringify(status, null, 2)}\n`);
}

/** The verified scripts, sorted. */
export function verifiedScripts(status: ScriptStatusFile): string[] {
  return Object.keys(status.scripts).filter((s) => status.scripts[s] === 'verified');
}
