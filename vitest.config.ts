import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import vue from '@vitejs/plugin-vue';
import { playwright } from '@vitest/browser-playwright';
import { webdriverio } from '@vitest/browser-webdriverio';
import { configDefaults, defineConfig } from 'vitest/config';

// Same browser projects as the product repo, but the tests load the built packages from dist.
const packages = ['core', 'text', 'element', 'shaper-harfbuzz', 'wasm-ass', 'font-index'];

const dist = (path: string) => fileURLToPath(new URL(`./packages/${path}`, import.meta.url));
const alias = [
  { find: '@akemisub/core/internal', replacement: dist('core/dist/internal.js') },
  { find: '@akemisub/element/define', replacement: dist('element/dist/define.js') },
  // before '@akemisub/text', which would match it too
  { find: '@akemisub/text/load', replacement: dist('text/dist/load.js') },
  ...packages.map((name) => ({
    find: `@akemisub/${name}`,
    replacement: dist(`${name}/dist/index.js`),
  })),
];

const syncTests = 'test-suite/test/**/*.sync.browser.test.ts';
const browserTests = ['test-suite/test/**/*.browser.test.ts'];

const browserApi = { host: '127.0.0.1' };

// Headless Chromium has WebGPU when asked, and falls back to the software adapter without a GPU.
const chromiumArgs = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'];
const swiftshaderArgs = [...chromiumArgs, '--use-webgpu-adapter=swiftshader'];
// LAB_GPU=hardware keeps the real adapter, for runners that have one
const chromiumFlags = process.env['LAB_GPU'] === 'hardware' ? chromiumArgs : swiftshaderArgs;

type Target = 'chromium' | 'msedge' | 'firefox' | 'webkit' | 'safari';

function provider(target: Target) {
  if (target === 'safari') return webdriverio();
  if (target === 'chromium') {
    return playwright({ launchOptions: { channel: 'chromium', args: chromiumFlags } });
  }
  if (target === 'msedge') {
    return playwright({ launchOptions: { channel: 'msedge', args: chromiumFlags } });
  }
  return playwright({});
}

function browserProject(target: Target, name: string, include: string[], exclude: string[]) {
  return {
    extends: true as const,
    server: { fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] } },
    test: {
      name,
      api: browserApi,
      globalSetup: ['test-suite/src/catalog-setup.ts'],
      include,
      exclude,
      browser: {
        enabled: true,
        // Safari has no headless mode, and the macOS runners have a desktop session
        headless: target !== 'safari',
        provider: provider(target),
        instances: [{ browser: target === 'msedge' ? 'chromium' : target }],
      },
    },
  };
}

const targets: Target[] = ['chromium', 'msedge', 'firefox', 'webkit', 'safari'];

// Safari under WebDriver can crash when a worker logs and then ends, as the Vite client does.
const quietViteClient = {
  name: 'quiet-vite-client',
  transform(code: string, id: string) {
    if (!id.includes('vite/dist/client/client.mjs')) return undefined;
    return `${code.replaceAll('console.debug(', 'quiet(')}\nfunction quiet() {}`;
  },
};

export default defineConfig({
  plugins: [
    quietViteClient,
    vue({
      template: { compilerOptions: { isCustomElement: (tag) => tag === 'akemisub-overlay' } },
    }),
    svelte({ configFile: false }),
  ],
  resolve: { alias },
  test: {
    projects: [
      ...targets.map((target) =>
        browserProject(target, `browser-${target}`, browserTests, [
          ...configDefaults.exclude,
          syncTests,
        ]),
      ),
      ...targets.map((target) =>
        browserProject(target, `sync-${target}`, [syncTests], configDefaults.exclude),
      ),
    ],
  },
});
