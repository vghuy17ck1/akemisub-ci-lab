// Lab only, for probe p2. Runs first in the worker, before the product worker module, and reports
// every step of an init to the page over a BroadcastChannel.
const scope = self as unknown as Record<string, any>;
const channel = new BroadcastChannel('akemisub-p2');
const name = String(scope['name'] ?? '');
const say = (text: string): void =>
  channel.postMessage({ id: name, at: performance.timeOrigin + performance.now(), text });

say('worker module started');

scope['addEventListener']('message', (event: MessageEvent) => {
  const type = event.data?.type;
  if (type !== 'frame') say(`recv ${type}`);
});

const post = scope['postMessage'].bind(scope);
let sent = 0;
Object.defineProperty(scope, 'postMessage', {
  configurable: true,
  writable: true,
  value: (message: { type?: string }, ...rest: unknown[]) => {
    if (message?.type !== 'dropped' && ++sent < 300) say(`send ${message?.type}`);
    return post(message, ...rest);
  },
});

let contexts = 0;
const getContext = OffscreenCanvas.prototype.getContext as (this: OffscreenCanvas, ...a: unknown[]) => unknown;
OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, kind: string, ...rest: unknown[]) {
  const before = performance.now();
  const context = getContext.call(this, kind, ...rest);
  if (++contexts < 40) {
    say(`getContext ${kind} ${this.width}x${this.height} ${context ? 'ok' : 'null'} ${(performance.now() - before).toFixed(1)} ms`);
  }
  return context;
} as typeof OffscreenCanvas.prototype.getContext;

// the first calls of these, per prototype, with the time the call took
function watch(proto: object, label: string, names: string[]): void {
  for (const method of names) {
    const original = (proto as Record<string, unknown>)[method];
    if (typeof original !== 'function') continue;
    let calls = 0;
    (proto as Record<string, unknown>)[method] = function (this: unknown, ...args: unknown[]) {
      const before = performance.now();
      const result = (original as (...a: unknown[]) => unknown).apply(this, args);
      calls++;
      if (calls <= 2) say(`${label}.${method} #${calls} ${(performance.now() - before).toFixed(1)} ms`);
      return result;
    };
  }
}
const GL = ['linkProgram', 'compileShader', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'texImage2D', 'texSubImage2D', 'bufferData', 'readPixels', 'finish', 'flush'];
if (typeof WebGL2RenderingContext !== 'undefined') watch(WebGL2RenderingContext.prototype, 'webgl2', GL);
if (typeof WebGLRenderingContext !== 'undefined') watch(WebGLRenderingContext.prototype, 'webgl1', GL);
if (typeof OffscreenCanvasRenderingContext2D !== 'undefined') {
  watch(OffscreenCanvasRenderingContext2D.prototype, 'canvas2d', ['drawImage', 'putImageData', 'fillRect', 'clearRect']);
}
const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
if (gpu) {
  const request = gpu.requestAdapter.bind(gpu);
  gpu.requestAdapter = async () => {
    const before = performance.now();
    say('requestAdapter begin');
    const adapter = await request();
    say(`requestAdapter end ${adapter ? 'adapter' : 'null'} ${(performance.now() - before).toFixed(1)} ms`);
    return adapter;
  };
}

// A thread that is stuck shows a gap here, a slow await does not
const summaryMs = Number(scope['__traceSummaryMs'] ?? 1000);
let last = performance.now();
let ticks = 0;
let maxGap = 0;
let reported = performance.now();
const timer = setInterval(() => {
  const now = performance.now();
  const gap = now - last;
  last = now;
  ticks++;
  if (gap > maxGap) maxGap = gap;
  if (gap > 150) say(`tick gap ${Math.round(gap)} ms`);
  if (now - reported >= summaryMs) {
    say(`ticks ${ticks}, max gap ${Math.round(maxGap)} ms`);
    reported = now;
    maxGap = 0;
  }
  if (ticks > 6000) clearInterval(timer);
}, 50);
