// Lab only, for probe p10. Before 'destroyed' goes out, every OffscreenCanvas that got a context is
// set to 0x0 and dropped.
const scope = self as unknown as Record<string, any>;
const channel = new BroadcastChannel('akemisub-p2');
const name = String(scope['name'] ?? '');
const canvases = new Set<OffscreenCanvas>();
const getContext = OffscreenCanvas.prototype.getContext as (this: OffscreenCanvas, ...a: unknown[]) => unknown;
OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, ...args: unknown[]) {
  canvases.add(this);
  return getContext.apply(this, args);
} as typeof OffscreenCanvas.prototype.getContext;
const post = scope['postMessage'] as (message: { type?: string }, ...rest: unknown[]) => void;
scope['postMessage'] = (message: { type?: string }, ...rest: unknown[]) => {
  if (message?.type === 'destroyed') {
    for (const canvas of canvases) {
      canvas.width = 0;
      canvas.height = 0;
    }
    channel.postMessage({ id: name, at: performance.timeOrigin + performance.now(), text: `set ${canvases.size} canvases to 0x0` });
    canvases.clear();
  }
  return post(message, ...rest);
};
