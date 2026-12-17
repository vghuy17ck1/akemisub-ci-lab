// What the browser can do, probed, so a test skips for a missing feature and not for a browser name.

/** Whether a page canvas can be copied to another and read back. */
export function canReadCanvas(): boolean {
  try {
    const source = document.createElement('canvas');
    source.width = 8;
    source.height = 8;
    (source.getContext('2d') as CanvasRenderingContext2D).fillRect(0, 0, 8, 8);
    const copy = document.createElement('canvas');
    copy.width = 8;
    copy.height = 8;
    const context = copy.getContext('2d') as CanvasRenderingContext2D;
    context.drawImage(source, 0, 0);
    return context.getImageData(0, 0, 8, 8).data[3] === 255;
  } catch {
    return false;
  }
}

/** WebGL on a page canvas. */
export function webglWorks(kind: 'webgl2' | 'webgl'): boolean {
  return (
    typeof OffscreenCanvas !== 'undefined' && new OffscreenCanvas(1, 1).getContext(kind) !== null
  );
}

const inWorker = new Map<string, Promise<boolean>>();

/** WebGL in a worker, where the engine's tiers draw. Probed once per kind. */
export function webglInWorker(kind: 'webgl2' | 'webgl'): Promise<boolean> {
  let result = inWorker.get(kind);
  if (!result) {
    result = new Promise<boolean>((resolve) => {
      const code = `postMessage(typeof OffscreenCanvas !== 'undefined' && new OffscreenCanvas(1, 1).getContext('${kind}') !== null)`;
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      const worker = new Worker(url);
      const done = (ok: boolean) => {
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve(ok);
      };
      worker.onmessage = (event) => done(event.data === true);
      worker.onerror = () => done(false);
      setTimeout(() => done(false), 5000);
    });
    inWorker.set(kind, result);
  }
  return result;
}

interface WebGpuState {
  adapter: boolean;
  works: boolean;
}

let webgpu: Promise<WebGpuState> | undefined;

// A device that draws to a canvas and finishes the work. Software Vulkan on Linux gets an adapter,
// and then fails the wait for the submitted work.
async function probeWebGpu(): Promise<WebGpuState> {
  const gpu = (navigator as { gpu?: GPU }).gpu;
  const adapter = await gpu?.requestAdapter().catch(() => null);
  if (!gpu || !adapter) return { adapter: false, works: false };
  let device: GPUDevice | undefined;
  try {
    device = await adapter.requestDevice();
    const context = new OffscreenCanvas(8, 8).getContext('webgpu') as GPUCanvasContext;
    context.configure({
      device,
      format: gpu.getPreferredCanvasFormat(),
      alphaMode: 'premultiplied',
    });
    const encoder = device.createCommandEncoder();
    encoder
      .beginRenderPass({
        colorAttachments: [
          { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
        ],
      })
      .end();
    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    return { adapter: true, works: true };
  } catch {
    return { adapter: true, works: false };
  } finally {
    device?.destroy();
  }
}

/** A WebGPU device that can draw a frame and finish it. */
export async function webgpuWorks(): Promise<boolean> {
  webgpu ??= probeWebGpu();
  return (await webgpu).works;
}

/** A WebGPU adapter that cannot draw a frame, which the `auto` tier would still pick. */
export async function webgpuBroken(): Promise<boolean> {
  webgpu ??= probeWebGpu();
  const state = await webgpu;
  return state.adapter && !state.works;
}
