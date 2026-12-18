// Lab only, for probe p4. The worker drops its references on destroy but the WebGL context stays alive:
// loseContext and every delete call of the GL contexts do nothing.
const channel = new BroadcastChannel('akemisub-p2');
const name = String((self as unknown as { name?: string }).name ?? '');
let skipped = 0;
const skip = (what: string): void => {
  if (++skipped <= 25) {
    channel.postMessage({ id: name, at: performance.timeOrigin + performance.now(), text: `skipped ${what} (#${skipped})` });
  }
};
const DELETES = ['deleteTexture', 'deleteSync', 'deleteFramebuffer', 'deleteBuffer', 'deleteVertexArray', 'deleteProgram', 'deleteShader', 'deleteRenderbuffer'];
for (const kind of ['WebGL2RenderingContext', 'WebGLRenderingContext']) {
  const proto = (globalThis as unknown as Record<string, { prototype: Record<string, unknown> } | undefined>)[kind]?.prototype;
  if (!proto) continue;
  for (const method of DELETES) {
    if (typeof proto[method] !== 'function') continue;
    proto[method] = () => skip(method);
  }
  const getExtension = proto['getExtension'] as (this: unknown, name: string) => unknown;
  proto['getExtension'] = function (this: unknown, extension: string) {
    const found = getExtension.call(this, extension) as { loseContext?: () => void } | null;
    if (extension === 'WEBGL_lose_context' && found) {
      return { loseContext: () => skip('loseContext'), restoreContext: () => {} };
    }
    return found;
  };
}
