// Measures work inside a renderer's worker, the same way for both renderers.

export interface MeterReading {
  readonly workMs: number;
  readonly frames: number;
}

const METER = `
let workMs = 0, frames = 0, depth = 0;
const meter = (target, name, isFrame) => {
  const original = target[name];
  if (typeof original !== 'function') throw new Error('no method ' + name + ' to measure');
  target[name] = function (...args) {
    if (depth > 0) return original.apply(this, args);
    depth++;
    const start = performance.now();
    try {
      return original.apply(this, args);
    } finally {
      depth--;
      workMs += performance.now() - start;
      if (isFrame) frames++;
    }
  };
};
const channel = new BroadcastChannel('worker-meter');
channel.onmessage = ({ data }) => data === 'read' && channel.postMessage({ workMs, frames });
`;

const moduleUrl = (code: string): string =>
  URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));

/** A module worker URL that loads `imports`, then runs `patch`, which can call `meter`. */
export function meteredWorker(imports: string, patch: string): string {
  // vitest rewrites dynamic imports to a global its own pages define
  const runner = moduleUrl(
    'globalThis.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };',
  );
  return moduleUrl(`import ${JSON.stringify(runner)};\n${imports}\n${METER}\n${patch}`);
}

export function readMeter(): Promise<MeterReading> {
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel('worker-meter');
    const timer = setTimeout(() => {
      channel.close();
      reject(new Error('the worker did not report its meter'));
    }, 5000);
    channel.onmessage = ({ data }: MessageEvent<MeterReading>) => {
      clearTimeout(timer);
      channel.close();
      resolve(data);
    };
    channel.postMessage('read');
  });
}
