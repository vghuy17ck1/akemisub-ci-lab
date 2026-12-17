import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
export const suiteRoot = fileURLToPath(new URL('../', import.meta.url));
/** Downloaded assets, filled by scripts/fetch-test-assets.ts. */
export const cacheRoot = fileURLToPath(new URL('../.cache/', import.meta.url));
export const fontsRoot = fileURLToPath(new URL('../fonts/', import.meta.url));
/** Sparse HarfRust checkout holding harfrust/tests/fonts. */
export const harfrustTestsRoot = fileURLToPath(
  new URL('../.cache/harfrust-tests/', import.meta.url),
);
/** Sparse JASSUB checkout holding test/fixtures. */
export const jassubTestsRoot = fileURLToPath(new URL('../.cache/jassub-tests/', import.meta.url));
export const libassTestsRoot = fileURLToPath(new URL('../.cache/libass-tests/', import.meta.url));
/** Test output such as diff images; ignored by git. */
export const resultsRoot = fileURLToPath(new URL('../results/', import.meta.url));
