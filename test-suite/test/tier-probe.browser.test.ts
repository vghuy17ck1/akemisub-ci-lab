// Records what each runner and browser offers: the backend 'auto' picks, the WebGPU adapter, the
// WebGL renderer strings and the core count. It writes test-suite/results/tier-probe-<label>.json
// and does not fail on a missing tier, so the table shows what a runner has.
import { SubtitleEngine } from '@akemisub/core';
import { commands } from 'vitest/browser';
import { afterEach, describe, expect, it } from 'vitest';
import { WorkerTracker } from '../src/browser-engine.ts';

const VIDEO_URL = new URL('../fixtures/video/playback-320x180.webm', import.meta.url).href;
const label = (import.meta.env['VITE_LAB_LABEL'] as string | undefined) ?? 'local';

const tracker = new WorkerTracker();
const engines: SubtitleEngine[] = [];
const elements: HTMLElement[] = [];

afterEach(() => {
  for (const e of engines.splice(0)) e.destroy();
  for (const w of tracker.all.splice(0)) w.terminate();
  for (const el of elements.splice(0)) el.remove();
});

interface GpuNavigator {
  gpu?: {
    getPreferredCanvasFormat?(): string;
    requestAdapter(): Promise<{
      info?: Record<string, unknown>;
      isFallbackAdapter?: boolean;
      features?: Iterable<string>;
    } | null>;
  };
}

async function webgpuInfo(): Promise<Record<string, unknown>> {
  const gpu = (navigator as GpuNavigator).gpu;
  if (!gpu) return { available: false, reason: 'navigator.gpu is missing' };
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { available: false, reason: 'no adapter' };
    const info = adapter.info ?? {};
    return {
      available: true,
      preferredCanvasFormat: gpu.getPreferredCanvasFormat?.(),
      vendor: info['vendor'],
      architecture: info['architecture'],
      device: info['device'],
      description: info['description'],
      isFallbackAdapter: adapter.isFallbackAdapter,
      features: adapter.features ? [...adapter.features].length : undefined,
    };
  } catch (error) {
    return { available: false, reason: String(error) };
  }
}

function canPlayTypes(): Record<string, string> {
  const video = document.createElement('video');
  return {
    webm: video.canPlayType('video/webm'),
    vp8: video.canPlayType('video/webm; codecs="vp8"'),
    h264: video.canPlayType('video/mp4; codecs="avc1.42E01E"'),
  };
}

function glInfo(id: 'webgl2' | 'webgl'): Record<string, unknown> {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext(id) as WebGLRenderingContext | null;
  if (!gl) return { available: false };
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    available: true,
    renderer: gl.getParameter(gl.RENDERER),
    vendor: gl.getParameter(gl.VENDOR),
    unmaskedRenderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : undefined,
    unmaskedVendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : undefined,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
}

async function autoBackend(): Promise<Record<string, unknown>> {
  const container = document.createElement('div');
  container.style.cssText = 'position:relative;width:320px;height:180px';
  document.body.append(container);
  elements.push(container);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  container.append(video);
  video.src = VIDEO_URL;
  await new Promise<void>((resolve, reject) => {
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error('the test video did not load')), {
      once: true,
    });
  });
  try {
    const engine = await SubtitleEngine.create({
      video,
      container,
      createWorker: tracker.create,
      backend: 'auto',
    });
    engines.push(engine);
    // WebGPU is reported once its device is up
    await expect.poll(() => engine.stats().backend, { timeout: 8000 }).toBeTruthy();
    return { backend: engine.stats().backend };
  } catch (error) {
    return { backend: null, error: String(error) };
  }
}

describe('tier probe', () => {
  it('records the tiers of this runner', async () => {
    const probe = {
      label,
      userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: (navigator as { deviceMemory?: number }).deviceMemory,
      offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      auto: await autoBackend(),
      canPlayType: canPlayTypes(),
      webgpu: await webgpuInfo(),
      webgl2: glInfo('webgl2'),
      webgl1: glInfo('webgl'),
    };
    const json = JSON.stringify(probe, null, 2);
    console.log(`tier-probe ${json}`);
    await commands.writeFile(`test-suite/results/tier-probe-${label}.json`, json);
    expect(probe.hardwareConcurrency).toBeGreaterThan(0);
  });
});
