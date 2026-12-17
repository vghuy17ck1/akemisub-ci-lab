// Runs the converted HarfRust shaping tests (hb-shape output from HarfBuzz) through
// @akemisub/text. The corpora come from oracle/harfrust_tests.py, the fonts from the pinned
// HarfRust checkout in .cache.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BUFFER_BOT,
  BUFFER_EOT,
  BUFFER_PRESERVE_DEFAULT_IGNORABLES,
  BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL,
  BUFFER_PRODUCE_UNSAFE_TO_CONCAT,
  BUFFER_REMOVE_DEFAULT_IGNORABLES,
  Buffer,
  DIRECTION_BTT,
  DIRECTION_INVALID,
  DIRECTION_LTR,
  DIRECTION_RTL,
  DIRECTION_TTB,
  type Direction,
  FEATURE_GLOBAL_END,
  type Feature,
  isPortedShaper,
  parseFontFile,
  planShaperKind,
  prepareShaping,
  ShapeFont,
  scriptDirection,
  scriptOf,
  shape,
  tag,
} from '@akemisub/text';
import { harfrustTestsRoot, suiteRoot } from '../paths.ts';

export interface HarfrustTest {
  readonly name: string;
  /** Path below the HarfRust crate, as in the Rust test. */
  readonly font: string;
  /** Code points in hex, comma separated. */
  readonly text: string;
  /** hb-shape options. */
  readonly options: string;
  /** hb-shape output with glyph ids; absent when the test only checks for a crash. */
  readonly expected?: string;
}

export interface HarfrustCorpus {
  readonly file: string;
  readonly source: string;
  readonly tests: readonly HarfrustTest[];
}

export type HarfrustResult =
  | { readonly status: 'pass' }
  | { readonly status: 'fail'; readonly actual: string }
  | { readonly status: 'skip'; readonly reason: string };

const fixtures = join(suiteRoot, 'fixtures', 'shaping');

export function harfrustCorpora(): HarfrustCorpus[] {
  return readdirSync(fixtures)
    .filter((f) => /^harfrust-.*\.json$/.test(f) && f !== 'harfrust-status.json')
    .sort()
    .map((file) => {
      const data = JSON.parse(readFileSync(join(fixtures, file), 'utf8')) as HarfrustCorpus;
      return { file, source: data.source, tests: data.tests };
    });
}

const TAG_COMMON = tag('Zyyy');
const TAG_INHERITED = tag('Zinh');
const TAG_UNKNOWN = tag('Zzzz');

interface Options {
  direction: Direction;
  script: number;
  language: string;
  before: number[];
  after: number[];
  features: Feature[];
  flags: number;
  clusterLevel: number;
  fontSize: number;
  ptem: number;
  faceIndex: number;
  notFoundVariationSelector: number;
  noClusters: boolean;
  noPositions: boolean;
  noAdvances: boolean;
  showFlags: boolean;
  /** Set when the test needs something the shaper does not do. */
  unsupported: string;
}

/** A feature in hb_feature_from_string syntax: [+-]tag[[start[:end]]][=value]. */
function parseFeature(text: string): Feature | undefined {
  const m = /^([+-]?)([A-Za-z0-9 _]{1,4})(?:\[(\d*)(?::(\d*))?\])?(?:=(\w+))?$/.exec(text.trim());
  if (!m) return undefined;
  const [, sign, name, start, end, value] = m;
  let v = sign === '-' ? 0 : 1;
  if (value === 'on') v = 1;
  else if (value === 'off') v = 0;
  else if (value !== undefined) v = Number(value);
  const s = start ? Number(start) : 0;
  let e = FEATURE_GLOBAL_END;
  if (end !== undefined) e = end === '' ? FEATURE_GLOBAL_END : Number(end);
  else if (start) e = s + 1;
  return { tag: tag((name as string).padEnd(4, ' ')), value: v, start: s, end: e };
}

// hb-shape's --unicodes syntax: hex code points separated by commas or spaces, U+ optional.
function parseUnicodes(value: string): number[] {
  return value
    .split(/[\s,]+/)
    .filter((u) => u !== '')
    .map((u) => Number.parseInt(u.replace(/^[Uu]\+/, ''), 16));
}

function parseDirection(value: string): Direction {
  switch (value.charAt(0).toLowerCase()) {
    case 'l':
      return DIRECTION_LTR;
    case 'r':
      return DIRECTION_RTL;
    case 't':
      return DIRECTION_TTB;
    case 'b':
      return DIRECTION_BTT;
    default:
      return DIRECTION_INVALID;
  }
}

function parseOptions(text: string): Options {
  const o: Options = {
    direction: DIRECTION_INVALID,
    script: 0,
    language: '',
    before: [],
    after: [],
    features: [],
    flags: 0,
    clusterLevel: 0,
    fontSize: 0,
    ptem: 0,
    faceIndex: 0,
    notFoundVariationSelector: -1,
    noClusters: false,
    noPositions: false,
    noAdvances: false,
    showFlags: false,
    unsupported: '',
  };
  const words = text.split(' ').filter((w) => w !== '');
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    const eq = word.indexOf('=');
    const name = eq < 0 ? word : word.slice(0, eq);
    let value = eq < 0 ? '' : word.slice(eq + 1);
    const takeValue = () => {
      if (eq < 0) value = words[++i] ?? '';
      return value;
    };
    switch (name) {
      case '--direction':
        o.direction = parseDirection(takeValue());
        break;
      case '--script': {
        const s = takeValue();
        o.script = tag(s.charAt(0).toUpperCase() + s.slice(1).toLowerCase());
        break;
      }
      case '--features':
        for (const part of takeValue().split(',')) {
          const f = parseFeature(part);
          if (f) o.features.push(f);
        }
        break;
      case '--cluster-level':
        o.clusterLevel = Number(takeValue());
        break;
      case '--font-size':
        o.fontSize = Number(takeValue());
        break;
      case '--face-index':
        o.faceIndex = Number(takeValue());
        break;
      case '--not-found-variation-selector-glyph':
        o.notFoundVariationSelector = Number(takeValue());
        break;
      case '--bot':
        o.flags |= BUFFER_BOT;
        break;
      case '--eot':
        o.flags |= BUFFER_EOT;
        break;
      case '--preserve-default-ignorables':
        o.flags |= BUFFER_PRESERVE_DEFAULT_IGNORABLES;
        break;
      case '--remove-default-ignorables':
        o.flags |= BUFFER_REMOVE_DEFAULT_IGNORABLES;
        break;
      case '--no-glyph-names':
        break;
      case '--no-clusters':
        o.noClusters = true;
        break;
      case '--no-positions':
        o.noPositions = true;
        break;
      case '--no-advances':
        o.noAdvances = true;
        break;
      case '--ned':
        o.noClusters = true;
        o.noAdvances = true;
        break;
      case '--show-flags':
        o.showFlags = true;
        break;
      case '--font-funcs':
        if (takeValue() !== 'ot') o.unsupported = 'font-funcs';
        break;
      case '--variations':
        takeValue();
        o.unsupported = 'variations';
        break;
      case '--language':
        o.language = takeValue();
        break;
      case '--font-ptem':
        o.ptem = Number(takeValue());
        break;
      case '--unicodes-before':
        o.before = parseUnicodes(takeValue());
        break;
      case '--unicodes-after':
        o.after = parseUnicodes(takeValue());
        break;
      case '--unsafe-to-concat':
        o.flags |= BUFFER_PRODUCE_UNSAFE_TO_CONCAT;
        break;
      case '--safe-to-insert-tatweel':
        o.flags |= BUFFER_PRODUCE_SAFE_TO_INSERT_TATWEEL;
        break;
      default:
        o.unsupported = `option ${name}`;
    }
  }
  return o;
}

function serialize(b: Buffer, o: Options): string {
  let s = '';
  let x = 0;
  let y = 0;
  for (let i = 0; i < b.len; i++) {
    s += i === 0 ? '[' : '|';
    s += b.glyph[i];
    if (!o.noClusters) s += `=${b.cluster[i]}`;
    if (!o.noPositions) {
      const dx = x + (b.xOffset[i] as number);
      const dy = y + (b.yOffset[i] as number);
      if (dx !== 0 || dy !== 0) s += `@${dx},${dy}`;
      if (o.noAdvances) {
        x += b.xAdvance[i] as number;
        y += b.yAdvance[i] as number;
      } else {
        s += `+${b.xAdvance[i]}`;
        if (b.yAdvance[i] !== 0) s += `,${b.yAdvance[i]}`;
      }
    }
    if (o.showFlags && (b.mask[i] as number) !== 0)
      s += `#${(b.mask[i] as number).toString(16).toUpperCase()}`;
  }
  return s === '' ? '[]' : `${s}]`;
}

/** Runs HarfRust tests, keeping parsed fonts between calls. */
export class HarfrustRunner {
  private readonly fonts = new Map<string, ShapeFont | string>();
  private readonly buffer = new Buffer();

  static available(): boolean {
    return existsSync(join(harfrustTestsRoot, 'harfrust', 'tests', 'fonts'));
  }

  /** The font, or the reason it cannot be used. */
  private font(path: string, faceIndex: number): ShapeFont | string {
    const key = `${path}#${faceIndex}`;
    let font = this.fonts.get(key);
    if (font === undefined) {
      try {
        const bytes = new Uint8Array(readFileSync(join(harfrustTestsRoot, 'harfrust', path)));
        const face = parseFontFile(bytes).face(faceIndex);
        font = new ShapeFont(face);
      } catch (e) {
        font = `font: ${e instanceof Error ? e.message : String(e)}`;
      }
      this.fonts.set(key, font);
    }
    return font;
  }

  async run(test: HarfrustTest): Promise<HarfrustResult> {
    const o = parseOptions(test.options);
    if (o.unsupported !== '') return { status: 'skip', reason: o.unsupported };
    const font = this.font(test.font, o.faceIndex);
    if (typeof font === 'string') return { status: 'skip', reason: font };
    const b = this.buffer;
    b.reset();
    const cps = test.text === '' ? [] : test.text.split(',').map((h) => Number.parseInt(h, 16));
    // hb-shape adds the text before and after as context only, in separate calls.
    const before = Uint32Array.from(o.before);
    const after = Uint32Array.from(o.after);
    b.addCodepoints(before, 0, before.length, before.length, 0);
    b.addCodepoints(Uint32Array.from(cps), 0, cps.length, 0, cps.length);
    b.addCodepoints(after, 0, after.length, 0, 0);
    b.flags = o.flags;
    b.clusterLevel = o.clusterLevel;
    b.notFoundVariationSelector = o.notFoundVariationSelector;
    // hb_buffer_guess_segment_properties.
    let script = o.script;
    if (script === 0) {
      for (const cp of cps) {
        const s = scriptOf(cp);
        if (s === TAG_COMMON || s === TAG_INHERITED || s === TAG_UNKNOWN) continue;
        script = s;
        break;
      }
    }
    let direction = o.direction;
    if (direction === DIRECTION_INVALID) {
      direction = script === 0 ? DIRECTION_LTR : scriptDirection(script);
      if (direction === DIRECTION_INVALID) direction = DIRECTION_LTR;
    }
    b.script = script;
    b.direction = direction;
    b.language = o.language;
    const upem = font.upem;
    font.setScale(o.fontSize || upem, o.fontSize || upem);
    font.ptem = o.ptem;
    const kind = planShaperKind(font, direction, script, o.language);
    if (!isPortedShaper(kind)) return { status: 'skip', reason: `shaper: ${kind}` };
    await prepareShaping(font, script, direction, o.language, o.features);
    shape(font, b, o.features);
    if (test.expected === undefined) return { status: 'pass' };
    const actual = serialize(b, o);
    return actual === test.expected ? { status: 'pass' } : { status: 'fail', actual };
  }
}
