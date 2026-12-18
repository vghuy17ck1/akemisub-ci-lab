// M17: what assistive technology can see of the captions, as far as automation reaches.
// Chromium: the browser's own accessibility tree through CDP. Firefox has no such interface, so
// it gets the ARIA snapshot of the injected script that Playwright uses. A pass with a real screen
// reader (NVDA, VoiceOver) stays a manual check.
import { CaptionRenderer, parseCaptions, VideoHost } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { cdp, server, utils } from 'vitest/browser';
import { cleanup, hosts, makeContainer, makeVideo } from '../src/video-fixture.ts';

const renderers: CaptionRenderer[] = [];

afterEach(async () => {
  for (const renderer of renderers.splice(0)) renderer.destroy();
  await cleanup();
});

const LIVE_ROLES = ['alert', 'alertdialog', 'log', 'status', 'timer', 'marquee'];

// Two cues, a ruby, a region that never gets a cue
const CAPTIONS = [
  'WEBVTT',
  '',
  'REGION',
  'id:unused',
  '',
  '00:00.000 --> 00:03.000',
  'Hello <b>world</b>',
  '',
  '00:00.000 --> 00:03.000',
  '<ruby>漢<rt>kan</rt></ruby>',
  '',
].join('\n');

async function show() {
  const container = makeContainer(640, 360);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  const host = VideoHost.create({ video });
  hosts.push(host);
  const renderer = CaptionRenderer.create({ host, captions: parseCaptions(CAPTIONS) });
  renderers.push(renderer);
  await expect.poll(() => renderer.stats().activeCues).toBe(2);
  return { container, renderer };
}

interface AxNode {
  readonly ignored: boolean;
  readonly role?: { value: string };
  readonly name?: { value: string };
  readonly properties?: { name: string; value: { value: unknown } }[];
}

describe.skipIf(server.browser === 'webkit')('caption accessibility', () => {
  it('has no live region and no alert role, and hides what is not a caption', async () => {
    const { renderer } = await show();
    const el = renderer.element;
    expect(el.getAttribute('aria-live')).toBe('off');
    expect(el.hasAttribute('role')).toBe(false);
    expect(
      renderer.element.shadowRoot?.querySelector('[aria-live]:not([aria-live="off"])'),
    ).toBeNull();
    for (const role of LIVE_ROLES) {
      expect(renderer.element.shadowRoot?.querySelector(`[role="${role}"]`), role).toBeNull();
    }
    // the probe that measures a line is not for assistive technology
    expect(
      renderer.element.shadowRoot
        ?.querySelector('[data-part="probe"]')
        ?.getAttribute('aria-hidden'),
    ).toBe('true');
    // a region without a cue is not in the document
    expect(renderer.element.shadowRoot?.querySelector('[data-part="region"]')).toBeNull();
  });

  it('exposes the cue text in order, shadow root included, and not the probe', async () => {
    const { container } = await show();
    const snapshot = utils.aria.renderAriaTree(utils.aria.generateAriaTree(container) as never);
    expect(snapshot).toContain('Hello world');
    expect(snapshot).toContain('漢');
    expect(snapshot).toContain('kan');
    expect(snapshot.indexOf('Hello world')).toBeLessThan(snapshot.indexOf('漢'));
    expect(snapshot).not.toContain('Xg');
    for (const role of LIVE_ROLES) expect(snapshot, role).not.toContain(`- ${role}`);
  });

  it.runIf(server.browser === 'chromium')(
    'shows static text, ruby and no live region in the accessibility tree of Chromium',
    async () => {
      await show();
      const session = cdp();
      await session.send('Accessibility.enable');
      const frames = (await session.send('Page.getFrameTree')) as {
        frameTree: { frame: { id: string }; childFrames?: { frame: { id: string } }[] };
      };
      // the test page runs in an iframe of the runner page
      const frameId = (frames.frameTree.childFrames?.[0]?.frame ?? frames.frameTree.frame).id;
      const { nodes } = (await session.send('Accessibility.getFullAXTree', { frameId })) as {
        nodes: AxNode[];
      };
      const exposed = nodes.filter((n) => !n.ignored);
      const text = exposed.filter((n) => n.role?.value === 'StaticText').map((n) => n.name?.value);
      expect(text).toEqual(['Hello ', 'world', '漢']);
      // the base text of the ruby is exposed, as a ruby
      expect(exposed.some((n) => n.role?.value === 'Ruby')).toBe(true);
      expect(text.join('')).not.toContain('Xg');
      for (const node of exposed) {
        expect(LIVE_ROLES, node.role?.value).not.toContain(node.role?.value);
        const live = node.properties?.find((p) => p.name === 'live');
        expect(live === undefined || live.value.value === 'off', JSON.stringify(live)).toBe(true);
      }
    },
  );
});
