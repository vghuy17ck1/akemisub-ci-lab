// Vitest global setup for the browser projects: writes a font catalog (index, shards, font files
// and faces.json with the first 30 usable faces) to test-suite/.cache/catalog-30/ so the engine
// can fetch it over HTTP. Writes nothing when the test fonts are not downloaded.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { cacheRoot, fontsRoot, libassTestsRoot } from './paths.ts';
import { BASE, buildCatalogFiles, catalogFaces } from './test-catalog.ts';

const FACES = 30;
const outDir = join(cacheRoot, 'catalog-30');
const fontDirs = [
  join(fontsRoot, 'files'),
  join(cacheRoot, 'fonts'),
  join(libassTestsRoot, 'regression', '.fonts'),
];

function fontPaths(): string[] {
  return fontDirs.flatMap((d) =>
    readdirSync(d)
      .filter((f) => /\.(ttf|otf)$/i.test(f))
      .map((f) => join(d, f)),
  );
}

export default async function setup(): Promise<void> {
  rmSync(outDir, { recursive: true, force: true });
  if (!fontDirs.every((d) => existsSync(d))) return;
  const paths = fontPaths();
  const built = await buildCatalogFiles(paths);
  const faces = catalogFaces(built).slice(0, FACES);
  if (faces.length < FACES) return;

  mkdirSync(join(outDir, 'files'), { recursive: true });
  for (const [url, data] of built) {
    if (url.includes('/files/')) continue;
    const target = join(outDir, url.slice(BASE.length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  for (const path of paths) copyFileSync(path, join(outDir, 'files', basename(path)));
  writeFileSync(join(outDir, 'faces.json'), JSON.stringify(faces));
}
