// Page of the other renderer: the same steps at the same pace, one timed manualRender per frame.
import JASSUB from 'jassub';

const W = 1920;
const H = 1080;
const r2 = (v: number) => Math.round(v * 100) / 100;
const raf = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()));

async function get(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res;
}

(window as any).run = async (id: string, times: number[], fontNames: string[], options: { paceMs: number }) => {
  const text = await (await get(`/corpus/${id}/sub.ass`)).text();
  const files = await Promise.all(
    fontNames.map(
      async (n) =>
        new Uint8Array(
          await (await get(n === 'Lato-Regular.ttf' ? '/lato' : `/corpus/${id}/${n}`)).arrayBuffer(),
        ),
    ),
  );
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  canvas.style.cssText = `position:absolute;width:${W}px;height:${H}px`;
  document.body.append(canvas);
  const renderer: any = new JASSUB({
    canvas,
    subContent: text,
    fonts: files.map((f) => f.slice()),
    defaultFont: 'lato',
    queryFonts: false,
    workerUrl: '/dist/jw.js',
    modernWasmWorkerUrl: `${location.origin}/jassub/jassub-worker-modern.js`,
    modernWasmUrl: `${location.origin}/jassub/jassub-worker-modern.wasm`,
  } as any);
  await renderer.ready;
  const draw = (ms: number) =>
    renderer.manualRender({ mediaTime: ms / 1000, width: W, height: H, expectedDisplayTime: 0 });
  await draw(times[0] as number);
  await draw(times[0] as number);
  await raf();
  await (window as any).__cpu0();
  const waits: number[] = [];
  for (const time of times) {
    const begin = performance.now();
    await draw(time);
    await raf();
    waits.push(r2(performance.now() - begin));
    const rest = begin + options.paceMs - performance.now();
    if (rest > 0) await new Promise((r) => setTimeout(r, rest));
  }
  const cpu = await (window as any).__cpu1();
  await renderer.destroy();
  canvas.remove();
  return { waits, cpu, eng: null, errors: [] };
};
