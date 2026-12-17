// Lab-only probe, with no assertions: why the caption roll-up of a region shows no animation in
// Safari. It logs the motion setting, what the animation calls give, and when.
import { CaptionRenderer, parseCaptions, VideoHost } from '@akemisub/core';
import { afterEach, describe, it } from 'vitest';
import { server } from 'vitest/browser';
import { cleanup, hosts, loadSource, makeContainer, makeVideo, seekTo } from '../src/video-fixture.ts';

const label = (import.meta.env['VITE_LAB_LABEL'] as string | undefined) ?? 'local';
const wanted = /safari|webkit/.test(label) || server.browser === 'webkit';
const log = (text: string) => console.log(`PROBE region ${text}`);
const renderers: CaptionRenderer[] = [];

afterEach(() => {
  for (const renderer of renderers.splice(0)) renderer.destroy();
  cleanup();
});

describe.runIf(wanted)('region roll-up probe', () => {
  it('logs the animations of a region when a cue joins it', { timeout: 60_000 }, async () => {
    log(`reduced motion=${matchMedia('(prefers-reduced-motion: reduce)').matches}`);
    const own = document.createElement('div');
    document.body.append(own);
    own.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
    log(
      `own animation: element ${own.getAnimations().length}, subtree ${own.getAnimations({ subtree: true }).length}, document ${document.getAnimations().length}`,
    );
    own.remove();

    const parsed = parseCaptions(
      'WEBVTT\n\nREGION\nid:r\nlines:2\nscroll:up\n\n00:00.000 --> 00:03.000 region:r\nOne\n\n00:00.500 --> 00:03.000 region:r\nTwo\n',
    );
    const container = makeContainer(640, 360);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const renderer = CaptionRenderer.create({ host, captions: parsed });
    renderers.push(renderer);
    const root = renderer.element.shadowRoot as ShadowRoot;
    await seekTo(video, 0.2);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await seekTo(video, 0.75);
    const start = performance.now();
    for (let i = 0; i < 8; i++) {
      const region = root.querySelector('[data-part="region"]') as HTMLElement | null;
      const children = region ? [...region.children] : [];
      log(
        `t=${Math.round(performance.now() - start)} ms activeCues=${renderer.stats().activeCues} children=${children.length} region animations subtree=${region?.getAnimations({ subtree: true }).length} own=${region?.getAnimations().length} children=${children.map((c) => c.getAnimations().length).join('/')} document=${document.getAnimations().length}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  });
});
