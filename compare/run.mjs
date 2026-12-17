// Usage: node compare/run.mjs <browser> <out.jsonl> <id,id,...>
// Runs each sample in a fresh browser page with the engine from the packages' dist, then with the other
// renderer, alternating which goes first, for ROUNDS rounds. One JSON row per run.
// Env: SAMPLES_DIR (samples), ROUNDS (2), PACE (41.7), OURS_BACKEND (auto), OURS_WORKERS (0, the
// engine's choice), OURS_KERNELS (1), LAB_GPU (hardware keeps the real Chromium adapter), RUN_MS,
// MAX_STEPS (only the first steps of each sample, for a quick run).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { plan } from './plan.mjs';

const [target, outFile, idList] = process.argv.slice(2);
if (!target || !outFile || !idList) throw new Error('usage: run.mjs <browser> <out.jsonl> <ids>');
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);
const samplesDir = path.resolve(process.env.SAMPLES_DIR ?? `${root}/samples`);
const rounds = +(process.env.ROUNDS ?? 2);
const options = {
  paceMs: +(process.env.PACE ?? 41.7),
  backend: process.env.OURS_BACKEND ?? 'auto',
  rasterWorkers: +(process.env.OURS_WORKERS ?? 0),
  kernels: (process.env.OURS_KERNELS ?? '1') === '1',
};
const label = process.env.LAB_LABEL ?? target;
const ids = idList.split(',').filter(Boolean);

const pkg = (p) => `${root}/packages/${p}`;
const jassubDir = path.dirname(require.resolve('jassub/package.json'));
const lato = `${root}/test-suite/.cache/jassub-tests/test/fixtures/fonts/Lato-Regular.ttf`;
const dist = `${root}/test-suite/.cache/compare-dist`;

// Pages and workers are bundled from the built packages, with the alias in place of the workspace links
for (const [entry, out] of [
  [`${root}/compare/pages/ours.ts`, 'ours'],
  [`${root}/compare/pages/other.ts`, 'other'],
  [`${pkg('core')}/dist/worker/worker.js`, 'akw'],
  [`${pkg('core')}/dist/worker/raster-worker.js`, 'akr'],
  [`${pkg('core')}/dist/worker/font-worker.js`, 'font-worker'],
  [`${pkg('wasm-ass')}/dist/kernels.js`, 'kernels'],
  [`${jassubDir}/dist/worker/worker.js`, 'jw'],
]) {
  await build({
    entryPoints: [entry],
    bundle: true,
    ignoreAnnotations: true,
    format: 'esm',
    minify: true,
    outfile: `${dist}/${out}.js`,
    logLevel: 'error',
    alias: {
      '@akemisub/core': `${pkg('core')}/dist/index.js`,
      '@akemisub/wasm-ass': `${pkg('wasm-ass')}/dist/index.js`,
    },
  });
}

const types = { '.js': 'text/javascript', '.wasm': 'application/wasm' };
const page = (name) => `<!doctype html><body style=margin:0><script type=module src=/dist/${name}.js></script>`;
const inside = (base, file) => file === base || file.startsWith(base + path.sep);
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const pages = { '/ours/': 'ours', '/other/': 'other' };
  if (pages[url]) {
    res.setHeader('content-type', 'text/html');
    return res.end(page(pages[url]));
  }
  let file;
  let base;
  if (url === '/lato') [file, base] = [lato, lato];
  else if (url.startsWith('/corpus/')) [file, base] = [path.join(samplesDir, url.slice(8)), samplesDir];
  else if (url.startsWith('/dist/')) [file, base] = [path.join(dist, url.slice(6)), dist];
  else if (url.startsWith('/jassub/')) {
    base = `${jassubDir}/dist/wasm`;
    file = path.join(base, url.slice(8));
  }
  if (!file || !inside(path.resolve(base), path.resolve(file))) {
    res.statusCode = 404;
    return res.end();
  }
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('content-length', stat.size);
    fs.createReadStream(file).pipe(res);
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const chromiumArgs = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
const softwareArgs = ['--enable-unsafe-swiftshader', '--use-webgpu-adapter=swiftshader'];
const gpuArgs = process.env.LAB_GPU === 'hardware' ? chromiumArgs : [...chromiumArgs, ...softwareArgs];
function launch() {
  if (target === 'chromium') return chromium.launch({ channel: 'chromium', args: gpuArgs });
  if (target === 'msedge') return chromium.launch({ channel: 'msedge', args: gpuArgs });
  if (target === 'firefox') return firefox.launch();
  if (target === 'webkit') return webkit.launch();
  throw new Error(`unknown browser ${target}`);
}

const cpuTotal = async (browser) => {
  const session = await browser.newBrowserCDPSession();
  const info = (await session.send('SystemInfo.getProcessInfo')).processInfo;
  await session.detach();
  return info.reduce((sum, p) => sum + p.cpuTime, 0);
};

async function runOnce(id, mode, round) {
  const dir = `${samplesDir}/${id}`;
  const times = plan(dir).slice(0, +(process.env.MAX_STEPS ?? Infinity));
  const fonts = [...fs.readdirSync(`${dir}/fonts`).map((f) => `fonts/${f}`), 'Lato-Regular.ttf'];
  let browser;
  let timer;
  try {
    browser = await launch();
    const cdp = target === 'chromium' || target === 'msedge';
    const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    let cpuAt = 0;
    // CPU time of every browser process over the timed steps, where the browser reports it
    await page.exposeFunction('__cpu0', async () => {
      cpuAt = cdp ? await cpuTotal(browser) : 0;
    });
    await page.exposeFunction('__cpu1', async () => (cdp ? (await cpuTotal(browser)) - cpuAt : 0));
    const died = new Promise((_, reject) => {
      page.on('crash', () => reject(new Error('crashed')));
      timer = setTimeout(() => reject(new Error('timeout')), +(process.env.RUN_MS ?? 1200000));
    });
    await page.goto(`${base}/${mode}/`);
    await page.waitForFunction(() => window.run);
    const res = await Promise.race([
      page.evaluate((a) => window.run(...a), [id, times, fonts, options]),
      died,
    ]);
    return { ...res, steps: times.length };
  } catch (error) {
    return { failed: String(error).slice(0, 300) };
  } finally {
    clearTimeout(timer);
    await browser?.close().catch(() => {});
  }
}

// A row is bad when the run failed or every step timed out. A worker restart is kept in the row, since
// a software WebGPU device may be lost on a runner and the table should say so.
const bad = (r) => r.failed || r.waits.every((w) => w >= 4999);

let n = 0;
for (let round = 1; round <= rounds; round++) {
  for (const id of ids) {
    const order = (n++ + round) % 2 === 0 ? ['ours', 'other'] : ['other', 'ours'];
    for (const mode of order) {
      let res;
      for (let attempt = 1; attempt <= 3; attempt++) {
        res = await runOnce(id, mode, round);
        if (!bad(res)) break;
        console.log(`${id} ${mode} r${round} rejected (attempt ${attempt}): ${res.failed ?? `all steps timed out, errors ${JSON.stringify(res.errors)}`}`);
      }
      if (bad(res)) {
        fs.appendFileSync(outFile, `${JSON.stringify({ label, target, id, mode, round, failed: res.failed ?? 'rejected' })}\n`);
        continue;
      }
      const row = { at: new Date().toISOString(), label, target, id, mode, round, ...res };
      fs.appendFileSync(outFile, `${JSON.stringify(row)}\n`);
      const over = res.waits.filter((w) => w > 12).length;
      console.log(id, mode, `r${round}`, 'steps>12', over, 'longest', Math.max(...res.waits), res.eng?.backend ?? '');
    }
  }
}
server.close();
process.exit(0);
