// WebGPU filter jobs: the masks the GPU makes against the CPU filter chain byte for byte, and
// frames drawn from plans whose masks the GPU makes against the CPU compositor.
import {
  type CompositeEntry,
  CpuRenderer,
  createWebGpuDevice,
  FILTER_OP_NAMES,
  FontManager,
  type FramePlan,
  MaskTarget,
  WebGpuFilterJobs,
} from '@akemisub/core';
import { describe, expect, it, type TestContext } from 'vitest';
import { compare, readBack, straight, waitReady } from '../src/gpu-compare.ts';
import { labFrameProbe } from '../src/lab-probe.ts';
import { webgpuWorks } from '../src/gpu-features.ts';
import { FILTER_SCRIPT } from '../src/gpu-filter-script.ts';

const WIDTH = 320;
const HEIGHT = 180;
const TIMES = [500, 2500, 5000, 9000];
// the shared script plus a shadow of a fraction of a pixel, which shifts the shadow mask
const SCRIPT =
  FILTER_SCRIPT +
  String.raw`Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(100,100)\bord2\blur1\xshad1.3\yshad2.6}Shifted
`;
// values of GPUBufferUsage, which the DOM types leave out
const MAP_READ = 1;
const BUFFER_COPY_SRC = 4;
const BUFFER_COPY_DST = 8;
const BUFFER_STORAGE = 128;
const BIG_HEADER = `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Lato,28,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,2,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
const ATLAS_BYTES = 4 * 1024 * 1024;

async function fonts(): Promise<FontManager> {
  const manager = await FontManager.create({});
  const data = await (
    await fetch(new URL('../fonts/files/Lato-Regular.ttf', import.meta.url))
  ).arrayBuffer();
  await manager.addFonts([{ name: 'Lato-Regular.ttf', data: new Uint8Array(data) }]);
  return manager;
}

async function adapterDevice(): Promise<GPUDevice | null> {
  if (!(await webgpuWorks())) return null;
  const gpu = (navigator as { gpu?: GPU }).gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  return adapter ? adapter.requestDevice() : null;
}

function rows(buffer: Uint8Array, stride: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) out.set(buffer.subarray(y * stride, y * stride + w), y * w);
  return out;
}

function owners(plan: FramePlan): Set<CompositeEntry> {
  const set = new Set<CompositeEntry>();
  for (let i = 0; i < plan.count; i++) {
    const o = plan.owners[i];
    if (o) set.add(o);
  }
  return set;
}

interface Cpu {
  e: CompositeEntry;
  masks: { w: number; h: number; stride: number; buffer: Uint8Array }[];
}

// The composites of the script at some times, with the masks the CPU chain makes for them
async function cpuComposites(): Promise<Cpu[]> {
  const renderer = new CpuRenderer({
    fonts: await fonts(),
    script: SCRIPT,
    width: WIDTH,
    height: HEIGHT,
    gpuFilters: true,
  });
  const seen = new Set<CompositeEntry>();
  const list: Cpu[] = [];
  for (const t of TIMES) {
    const plan = await renderer.render(t);
    for (const e of owners(plan)) {
      if (seen.has(e)) continue;
      seen.add(e);
      const want = (plan.cpuMasks as NonNullable<typeof plan.cpuMasks>)(e);
      list.push({ e, masks: [want.bm, want.bmO, want.bmS] });
    }
  }
  return list;
}

function atlasBuffer(device: GPUDevice): GPUBuffer {
  return device.createBuffer({
    size: ATLAS_BYTES,
    usage: BUFFER_STORAGE | BUFFER_COPY_SRC | BUFFER_COPY_DST,
  });
}

// Places masks one after the other, each at a multiple of 4 bytes
class Linear {
  private next = 0;

  place(w: number, h: number): number {
    const at = this.next;
    this.next += (w * h + 3) & ~3;
    if (this.next > ATLAS_BYTES) throw new Error('the test atlas is full');
    return at;
  }
}

async function readAtlas(device: GPUDevice, atlas: GPUBuffer): Promise<Uint8Array> {
  const buffer = device.createBuffer({ size: ATLAS_BYTES, usage: MAP_READ | BUFFER_COPY_DST });
  const encoder = device.createCommandEncoder();
  encoder.copyBufferToBuffer(atlas, 0, buffer, 0, ATLAS_BYTES);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(1);
  const bytes = new Uint8Array(buffer.getMappedRange().slice(0));
  buffer.destroy();
  return bytes;
}

// Runs every composite as a job into the atlas, and compares the atlas with the CPU masks
async function atlasMatchesCpu(
  device: GPUDevice,
  jobs: WebGpuFilterJobs,
  list: Cpu[],
  copies: number,
): Promise<{ checked: number; atlas: GPUBuffer }> {
  const atlas = atlasBuffer(device);
  const linear = new Linear();
  const expected = new Uint8Array(ATLAS_BYTES);
  let checked = 0;
  for (let copy = 0; copy < copies; copy++) {
    for (const { e, masks } of list) {
      const targets = [new MaskTarget(), new MaskTarget(), new MaskTarget()];
      for (const [k, m] of masks.entries()) {
        const target = targets[k] as MaskTarget;
        if (m.w === 0 || m.h === 0) continue;
        target.w = m.w;
        target.h = m.h;
        target.offset = linear.place(m.w, m.h);
        expected.set(rows(m.buffer, m.stride, m.w, m.h), target.offset);
        checked++;
      }
      jobs.run(e, atlas, ...(targets as [MaskTarget, MaskTarget, MaskTarget]));
    }
  }
  jobs.endBatch();
  const got = await readAtlas(device, atlas);
  let differing = 0;
  for (let k = 0; k < got.length; k++) if (got[k] !== expected[k]) differing++;
  expect(differing, `${differing} atlas bytes differ`).toBe(0);
  return { checked, atlas };
}

describe.skipIf(typeof OffscreenCanvas === 'undefined')('WebGPU filter jobs', () => {
  // the arena starts at `start` bytes, so a small one grows while the jobs are planned
  async function masksMatchCpu(start: number | undefined, ctx: TestContext): Promise<void> {
    const device = await adapterDevice();
    if (!device) {
      ctx.skip();
      return;
    }
    const jobs = new WebGpuFilterJobs(device, undefined, start);
    const renderer = new CpuRenderer({
      fonts: await fonts(),
      script: SCRIPT,
      width: WIDTH,
      height: HEIGHT,
      gpuFilters: true,
    });
    let checked = 0;
    for (const t of TIMES) {
      const plan = await renderer.render(t);
      for (const e of owners(plan)) {
        const want = (plan.cpuMasks as NonNullable<typeof plan.cpuMasks>)(e);
        const got = await jobs.readFiltered(e);
        for (const [name, g, w] of [
          ['fill', got.bm, want.bm],
          ['border', got.bmO, want.bmO],
          ['shadow', got.bmS, want.bmS],
        ] as const) {
          if (w.w === 0 || w.h === 0) {
            expect(g, `${name} at ${t}`).toBeNull();
            continue;
          }
          expect(g, `${name} at ${t}`).not.toBeNull();
          expect([g?.w, g?.h], `${name} size at ${t}`).toEqual([w.w, w.h]);
          expect(g?.pixels, `${name} pixels at ${t}`).toEqual(rows(w.buffer, w.stride, w.w, w.h));
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(30);
    // every kind of pass ran: the script has blurs of small and large radius, be, borders with
    // and without a box style, and shadows
    // (the store pass runs when masks go into an atlas, which the next tests check)
    const missing = FILTER_OP_NAMES.filter((n, k) => n !== 'store' && jobs.opPasses[k] === 0);
    expect(missing, 'pass kinds the script never ran').toEqual([]);
    jobs.destroy();
    device.destroy();
  }

  it('make the filtered masks the CPU chain makes', (ctx) => masksMatchCpu(undefined, ctx));

  it('make the same masks from an arena that starts small and grows', (ctx) =>
    masksMatchCpu(4096, ctx));

  it('pack the masks of many jobs into the atlas buffer like the CPU masks', async (ctx) => {
    const device = await adapterDevice();
    if (!device) {
      ctx.skip();
      return;
    }
    const jobs = new WebGpuFilterJobs(device);
    const list = await cpuComposites();
    try {
      expect(list.length).toBeGreaterThan(5);
      const { checked, atlas } = await atlasMatchesCpu(device, jobs, list, 3);
      expect(checked).toBeGreaterThan(60);
      expect(jobs.opPasses[FILTER_OP_NAMES.indexOf('store')]).toBeGreaterThanOrEqual(checked);
      atlas.destroy();
      // the passes of different jobs ran together
      expect(jobs.stats.dispatches).toBeLessThan(jobs.stats.passes / 4);
      expect(jobs.stats.usefulThreads).toBeLessThanOrEqual(jobs.stats.startedThreads);
    } finally {
      jobs.destroy();
      device.destroy();
    }
  });

  it('end the batch when the arena is full and still pack every mask', async (ctx) => {
    const device = await adapterDevice();
    if (!device) {
      ctx.skip();
      return;
    }
    // the arena never grows past 512 KB, which holds a few jobs
    const limit = 512 * 1024;
    const jobs = new WebGpuFilterJobs(device, limit, limit);
    const list = await cpuComposites();
    try {
      const { atlas } = await atlasMatchesCpu(device, jobs, list, 3);
      atlas.destroy();
      expect(jobs.stats.batches).toBeGreaterThan(2);
      expect(jobs.arenaBytes).toBeLessThanOrEqual(limit);
    } finally {
      jobs.destroy();
      device.destroy();
    }
  });

  it('report a job that is bigger than the arena', async (ctx) => {
    const device = await adapterDevice();
    if (!device) {
      ctx.skip();
      return;
    }
    const jobs = new WebGpuFilterJobs(device, 1024, 1024);
    const list = await cpuComposites();
    const atlas = atlasBuffer(device);
    try {
      const target = [new MaskTarget(), new MaskTarget(), new MaskTarget()] as const;
      const first = list[0] as Cpu;
      expect(jobs.run(first.e, atlas, ...target)).toBe(false);
      expect(jobs.runs).toBe(0);
    } finally {
      jobs.destroy();
      atlas.destroy();
      device.destroy();
    }
  });

  it('make no new buffers or bind groups once they are warm', async (ctx) => {
    const device = await adapterDevice();
    if (!device) {
      ctx.skip();
      return;
    }
    const created = { buffers: 0, groups: 0 };
    const makeBuffer = device.createBuffer.bind(device);
    device.createBuffer = (d: GPUBufferDescriptor) => {
      created.buffers++;
      return makeBuffer(d);
    };
    const makeGroup = device.createBindGroup.bind(device);
    device.createBindGroup = (d: GPUBindGroupDescriptor) => {
      created.groups++;
      return makeGroup(d);
    };
    const jobs = new WebGpuFilterJobs(device);
    const list = await cpuComposites();
    const atlas = atlasBuffer(device);
    const targets = [new MaskTarget(), new MaskTarget(), new MaskTarget()];
    const round = (): void => {
      for (const { e, masks } of list) {
        for (const [k, m] of masks.entries()) {
          const target = targets[k] as MaskTarget;
          target.w = m.w;
          target.h = m.h;
        }
        jobs.run(e, atlas, ...(targets as [MaskTarget, MaskTarget, MaskTarget]));
      }
      jobs.endBatch();
    };
    try {
      expect(list.length).toBeGreaterThan(5);
      for (let k = 0; k < 3; k++) round();
      const warm = { ...created };
      for (let k = 0; k < 30; k++) round();
      await device.queue.onSubmittedWorkDone();
      expect(created.buffers).toBe(warm.buffers);
      expect(created.groups).toBe(warm.groups);
    } finally {
      jobs.destroy();
      atlas.destroy();
      device.destroy();
    }
  });

  it('draw the same picture as CPU filters', async (ctx) => {
    if (!(await adapterDevice())) {
      ctx.skip();
      return;
    }
    const manager = await fonts();
    const options = { fonts: manager, script: SCRIPT, width: WIDTH, height: HEIGHT };
    const cpu = new CpuRenderer(options);
    const gpu = new CpuRenderer({ ...options, gpuFilters: true });
    const canvas = new OffscreenCanvas(WIDTH, HEIGHT);
    const device = await createWebGpuDevice(canvas);
    const failures: string[] = [];
    device.onFilterFailure((reason) => failures.push(reason));
    try {
      device.resize(WIDTH, HEIGHT);
      for (const t of TIMES) {
        const expected = straight(await cpu.render(t), WIDTH, HEIGHT);
        await waitReady(device);
        device.present(await gpu.render(t));
        const actual = await readBack(canvas, WIDTH, HEIGHT);
        await labFrameProbe('t' + t, WIDTH, HEIGHT, actual, expected);
        const result = compare(actual, expected);
        expect(result.differing, `at ${t} ms: ${JSON.stringify(result)}`).toBe(0);
      }
      // a failed job would fall back to CPU pixels and hide a wrong job, so it must not happen
      expect(failures).toEqual([]);
      expect(device.filterJobCount).toBeGreaterThan(10);
    } finally {
      device.destroy();
    }
  });

  // Big masks through the device: the frames of the GPU path against the CPU path
  async function bigFrameMatches(
    line: string,
    arenaLimit: number | undefined,
    ctx: TestContext,
  ): Promise<number | null> {
    if (!(await adapterDevice())) {
      ctx.skip();
      return null;
    }
    const w = 1280;
    const h = 720;
    const script = BIG_HEADER + line;
    const options = { fonts: await fonts(), script, width: w, height: h };
    const cpu = new CpuRenderer(options);
    const gpu = new CpuRenderer({ ...options, gpuFilters: true });
    const canvas = new OffscreenCanvas(w, h);
    const device = await createWebGpuDevice(canvas, {}, undefined, arenaLimit);
    const failures: string[] = [];
    device.onFilterFailure((reason) => failures.push(reason));
    try {
      device.resize(w, h);
      const expected = straight(await cpu.render(1000), w, h);
      await waitReady(device);
      device.present(await gpu.render(1000));
      const actual = await readBack(canvas, w, h);
      await labFrameProbe('size', w, h, actual, expected);
      const result = compare(actual, expected);
      expect(result.differing, JSON.stringify(result)).toBe(0);
      expect(failures).toEqual([]);
      return device.filterJobCount;
    } finally {
      device.destroy();
    }
  }

  it('draw a large mask with the largest box blur like the CPU', async (ctx) => {
    const jobs = await bigFrameMatches(
      String.raw`Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(20,20)\fs300\be127}Wm`,
      4 * 1024 * 1024,
      ctx,
    );
    // 129 passes on planes of this size need far more than 4 MB unless the planes are reused
    if (jobs !== null) expect(jobs).toBeGreaterThan(0);
  });

  it('draw two large blurred masks with the largest growth like the CPU', async (ctx) => {
    const jobs = await bigFrameMatches(
      String.raw`Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(20,20)\fs300\bord12\blur60\shad8}Wm`,
      undefined,
      ctx,
    );
    if (jobs !== null) expect(jobs).toBeGreaterThan(0);
  });

  it('take the masks of a job over the arena limit from the CPU', async (ctx) => {
    const jobs = await bigFrameMatches(
      String.raw`Dialogue: 0,0:00:00.00,0:00:10.00,Default,,0,0,0,,{\pos(20,20)\fs300\be127}Wm`,
      128 * 1024,
      ctx,
    );
    if (jobs !== null) expect(jobs).toBe(0);
  });
});
