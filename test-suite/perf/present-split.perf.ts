// Where the present call goes on the GPU tiers: atlas growth, mask uploads and the draw, for the
// first frame and for the frames after it, with the atlas that keeps masks and without.
// Writes test-suite/results/perf/present-split-<browser>.json.
// Run: pnpm exec vitest run --project perf test-suite/perf/present-split.perf.ts
// VITE_PERF_SCRIPT=beastars keeps the scripts whose path has that text.
import {
  CpuRenderer,
  createWebGpuDevice,
  FontManager,
  type RenderCanvas,
  type RenderDevice,
  WebGl2Device,
} from '@akemisub/core';
import { it } from 'vitest';
import { commands, server } from 'vitest/browser';
import { scratchCanvas } from '../src/gpu-compare.ts';

const WIDTH = 1920;
const HEIGHT = 1080;
const FRAMES = 60;
const FRAME_MS = 1000 / 24;

const fontFiles = ['Lato-Regular.ttf', 'Roboto.ttf', 'Arial.ttf', 'GandhiSans-Bold.otf'];
const scripts = [
  'fixtures/stress/perf/static-many.ass',
  'fixtures/stress/perf/dense-blur.ass',
  '.cache/jassub-tests/test/fixtures/subtitles/beastars.ass',
];

const fontUrl = (file: string): URL =>
  new URL(`../.cache/jassub-tests/test/fixtures/fonts/${file}`, import.meta.url);
const round = (v: number): number => Math.round(v * 100) / 100;

interface Tier {
  readonly name: string;
  readonly make: (canvas: RenderCanvas) => Promise<RenderDevice | null>;
}

interface Phases {
  ensure: number;
  upload: number;
  draw: number;
  uploads: number;
  bytes: number;
}

async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  return !!(await gpu?.requestAdapter().catch(() => null));
}

type Timed = Record<string, (...args: unknown[]) => unknown>;

// Times the private steps of a device, which present calls in turn
function instrument(device: RenderDevice, phases: Phases): void {
  const d = device as unknown as Timed & {
    batcher: { uploadCount: number; upW: Int32Array; upH: Int32Array };
  };
  for (const [method, key] of [
    ['ensureAtlas', 'ensure'],
    ['upload', 'upload'],
    ['draw', 'draw'],
    ['submit', 'draw'],
  ] as const) {
    const original = d[method];
    if (typeof original !== 'function') continue;
    d[method] = (...args: unknown[]) => {
      const start = performance.now();
      if (method === 'upload') {
        phases.uploads += d.batcher.uploadCount;
        for (let k = 0; k < d.batcher.uploadCount; k++) {
          phases.bytes += (d.batcher.upW[k] as number) * (d.batcher.upH[k] as number);
        }
      }
      const result = original.apply(d, args);
      phases[key] += performance.now() - start;
      return result;
    };
  }
}

// per writeTexture call: the layer it wrote and the time it took (WebGPU only)
const extra: Record<string, string> = {};
const writes: { layer: number; ms: number; bytes: number }[] = [];

function timeWrites(device: RenderDevice): void {
  const queue = (device as unknown as { device?: { queue: GPUQueue } }).device?.queue;
  if (!queue) return;
  const original = queue.writeTexture.bind(queue);
  queue.writeTexture = ((
    dest: GPUTexelCopyTextureInfo,
    data: unknown,
    layout: GPUTexelCopyBufferLayout,
    size: GPUExtent3DDict,
  ) => {
    const start = performance.now();
    original(dest, data as Uint8Array<ArrayBuffer>, layout, size);
    writes.push({
      layer: (dest.origin as GPUOrigin3DDict).z ?? 0,
      ms: performance.now() - start,
      bytes: (size.width ?? 0) * (size.height ?? 1),
    });
  }) as typeof queue.writeTexture;
}

async function finished(device: RenderDevice): Promise<void> {
  while (device.ready && !device.ready()) await new Promise((resolve) => setTimeout(resolve, 0));
}

it('present split on the GPU tiers', async () => {
  const fonts = await FontManager.create({ defaultFamily: 'Lato' });
  await fonts.addFonts(
    await Promise.all(
      fontFiles.map(async (name) => ({
        name,
        data: new Uint8Array(await (await fetch(fontUrl(name))).arrayBuffer()),
      })),
    ),
  );
  const tiers: Tier[] = [
    { name: 'webgl2', make: (c) => Promise.resolve(new WebGl2Device(c)) },
    { name: 'webgl2-no-cache', make: (c) => Promise.resolve(new WebGl2Device(c, { maxPages: 0 })) },
    {
      name: 'webgpu',
      make: async (c) => ((await hasWebGpu()) ? await createWebGpuDevice(c) : null),
    },
    {
      name: 'webgpu-no-cache',
      make: async (c) =>
        (await hasWebGpu()) ? await createWebGpuDevice(c, { maxPages: 0 }) : null,
    },
  ];
  const only = (import.meta as { env?: Record<string, string | undefined> }).env?.[
    'VITE_PERF_SCRIPT'
  ]?.toLowerCase();
  const results: Record<string, Record<string, unknown>> = {};
  for (const path of scripts.filter((p) => !only || p.toLowerCase().includes(only))) {
    const text = await commands.readFile(`test-suite/${path}`);
    const probe = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
    let t0 = Number.POSITIVE_INFINITY;
    for (let i = 0; i < probe.track.events.count; i++) {
      t0 = Math.min(t0, probe.track.events.start[i] as number);
    }
    results[path] = {};
    const onlyTier = (import.meta as { env?: Record<string, string | undefined> }).env?.[
      'VITE_PERF_TIER'
    ];
    for (const tier of tiers.filter((t) => !onlyTier || t.name === onlyTier)) {
      const device = await tier.make(scratchCanvas(WIDTH, HEIGHT));
      if (!device) continue;
      device.resize(WIDTH, HEIGHT);
      const phases: Phases = { ensure: 0, upload: 0, draw: 0, uploads: 0, bytes: 0 };
      instrument(device, phases);
      timeWrites(device);
      writes.length = 0;
      const frames = new CpuRenderer({ fonts, script: text, width: WIDTH, height: HEIGHT });
      const rows: Record<string, number>[] = [];
      for (let k = 0; k < FRAMES; k++) {
        const plan = await frames.render(Math.round(t0 + 100 + k * FRAME_MS));
        phases.ensure = phases.upload = phases.draw = phases.uploads = phases.bytes = 0;
        writes.length = 0;
        const start = performance.now();
        device.present(plan);
        const present = performance.now() - start;
        await finished(device);
        if (k === 0 && writes.length > 0) {
          const slow = writes.filter((w) => w.ms > 1);
          const byLayer: Record<number, number> = {};
          for (const w of writes) byLayer[w.layer] = (byLayer[w.layer] ?? 0) + w.ms;
          extra[`${path} ${tier.name}`] =
            `WRITES ${path} ${tier.name}: calls ${writes.length}, over 1 ms ${slow.length}, sum ${round(writes.reduce((a, w) => a + w.ms, 0))}, slowest ${slow
              .sort((a, b) => b.ms - a.ms)
              .slice(0, 5)
              .map((w) => `${round(w.ms)}ms layer ${w.layer} ${w.bytes}B`)
              .join(
                '; ',
              )}; ms per layer ${JSON.stringify(Object.fromEntries(Object.entries(byLayer).map(([l, v]) => [l, round(v)])))}`;
        }
        rows.push({
          present,
          ensure: phases.ensure,
          upload: phases.upload,
          draw: phases.draw,
          other: present - phases.ensure - phases.upload - phases.draw,
          waitGpu: performance.now() - start - present,
          uploads: phases.uploads,
          kb: phases.bytes / 1024,
          images: plan.count,
        });
      }
      const summary = (list: Record<string, number>[]): Record<string, number> => {
        const out: Record<string, number> = {};
        for (const key of Object.keys(list[0] as Record<string, number>)) {
          out[key] = round(list.reduce((a, r) => a + (r[key] as number), 0) / list.length);
        }
        return out;
      };
      (results[path] as Record<string, unknown>)[tier.name] = {
        first: summary(rows.slice(0, 1)),
        later: summary(rows.slice(1)),
        // present plus the wait for the GPU, summed over the first 5 frames and over all frames
        sumFirst5: round(
          rows
            .slice(0, 5)
            .reduce((a, r) => a + (r['present'] as number) + (r['waitGpu'] as number), 0),
        ),
        sumAll: round(
          rows.reduce((a, r) => a + (r['present'] as number) + (r['waitGpu'] as number), 0),
        ),
        worst: summary([
          rows
            .slice()
            .sort((a, b) => (b['present'] as number) - (a['present'] as number))[0] as Record<
            string,
            number
          >,
        ]),
      };
      device.destroy();
    }
  }
  await commands.writeFile(
    `test-suite/results/perf/present-split-${server.browser}.json`,
    `${JSON.stringify({ date: new Date().toISOString(), frame: `${WIDTH}x${HEIGHT}`, results, writes: extra }, null, 2)}\n`,
  );
}, 1_200_000);
