// Usage: node scripts/fetch-test-assets.ts
// Downloads test assets that are too large or unlicensed for git into test-suite/.cache.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fontPath, readTestFont, sha256, testFonts } from '../test-suite/src/fonts.ts';
import {
  cacheRoot,
  harfrustTestsRoot,
  jassubTestsRoot,
  libassTestsRoot,
  repoRoot,
} from '../test-suite/src/paths.ts';
import { readPins } from '../test-suite/src/pins.ts';

async function fetchFonts(): Promise<void> {
  for (const font of testFonts().filter((f) => f.storage === 'fetch')) {
    const path = fontPath(font);
    if (existsSync(path)) {
      readTestFont(font.file);
      console.log(`ok ${font.file}`);
      continue;
    }
    const res = await fetch(font.source);
    if (!res.ok) throw new Error(`${font.source}: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const hash = sha256(bytes);
    if (hash !== font.sha256)
      throw new Error(`${font.file}: sha256 ${hash}, expected ${font.sha256}`);
    mkdirSync(join(cacheRoot, 'fonts'), { recursive: true });
    writeFileSync(path, bytes);
    console.log(`fetched ${font.file}`);
  }
}

function git(args: string[], cwd?: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function fetchLibassTests(): void {
  const { repo, commit } = readPins().assets['libass-tests'];
  if (!existsSync(join(libassTestsRoot, '.git'))) {
    mkdirSync(libassTestsRoot, { recursive: true });
    git(['init', '-q'], libassTestsRoot);
    git(['remote', 'add', 'origin', repo], libassTestsRoot);
  }
  const head = existsSync(join(libassTestsRoot, 'run.sh'))
    ? git(['rev-parse', 'HEAD'], libassTestsRoot).trim()
    : '';
  if (head !== commit) {
    git(['fetch', '-q', '--depth', '1', 'origin', commit], libassTestsRoot);
    git(['-c', 'advice.detachedHead=false', 'checkout', '-q', '--force', commit], libassTestsRoot);
  }
  console.log(`ok libass-tests ${commit.slice(0, 12)}`);
}

function fetchSparse(asset: 'harfrust-tests' | 'jassub-tests', root: string, path: string): void {
  const { repo, commit } = readPins().assets[asset];
  if (!existsSync(join(root, '.git'))) {
    mkdirSync(root, { recursive: true });
    git(['init', '-q'], root);
    git(['remote', 'add', 'origin', repo], root);
    git(['sparse-checkout', 'set', path], root);
  }
  const head = existsSync(join(root, path)) ? git(['rev-parse', 'HEAD'], root).trim() : '';
  if (head !== commit) {
    git(['fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit], root);
    git(['-c', 'advice.detachedHead=false', 'checkout', '-q', '--force', commit], root);
  }
  console.log(`ok ${asset} ${commit.slice(0, 12)}`);
}

async function fetchKamplexSample(): Promise<void> {
  const oraclePath = join(
    repoRoot,
    'packages',
    'text',
    'test',
    'fixtures',
    'kamplex-autohint-oracle.json',
  );
  if (!existsSync(oraclePath)) return;
  const oracle = JSON.parse(readFileSync(oraclePath, 'utf8')) as {
    commit: string;
    fonts: { path: string; sha256: string }[];
  };
  let fetched = 0;
  for (const font of oracle.fonts) {
    const outPath = join(cacheRoot, 'kamplex-sample', 'files', ...font.path.split('/'));
    if (existsSync(outPath)) {
      const hash = sha256(readFileSync(outPath));
      if (hash === font.sha256) continue;
    }
    const url = `https://raw.githubusercontent.com/KamPlex-Site/subtitle-fonts/${oracle.commit}/${encodeURI(font.path)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const hash = sha256(bytes);
    if (hash !== font.sha256)
      throw new Error(`${font.path}: sha256 ${hash}, expected ${font.sha256}`);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, bytes);
    fetched++;
  }
  console.log(`ok kamplex-autohint (${oracle.fonts.length} faces, ${fetched} fetched)`);
}

async function fetchKamplexCatalog(): Promise<void> {
  const { commit, files } = readPins().assets['kamplex-catalog'];
  const base = join(cacheRoot, 'kamplex-sample');
  let fetched = 0;
  for (const [rel, expectedSha] of Object.entries(files)) {
    const outPath = rel.includes('/') ? join(base, 'files', ...rel.split('/')) : join(base, rel);
    if (existsSync(outPath) && sha256(new Uint8Array(readFileSync(outPath))) === expectedSha) {
      continue;
    }
    const url = `https://raw.githubusercontent.com/KamPlex-Site/subtitle-fonts/${commit}/${encodeURI(rel)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const hash = sha256(bytes);
    if (hash !== expectedSha) throw new Error(`${rel}: sha256 ${hash}, expected ${expectedSha}`);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, bytes);
    fetched++;
  }
  console.log(`ok kamplex-catalog (${Object.keys(files).length} files, ${fetched} fetched)`);
}

await fetchFonts();
await fetchKamplexSample();
await fetchKamplexCatalog();
fetchLibassTests();
fetchSparse('harfrust-tests', harfrustTestsRoot, 'harfrust/tests/fonts');
fetchSparse('jassub-tests', jassubTestsRoot, 'test/fixtures');
