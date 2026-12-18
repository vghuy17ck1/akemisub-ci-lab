// M17 step 3: the caption overlay on a video: where it sits, when it shows cues, how it lays them
// out against the browser's own cue rendering, and that it leaves the DOM alone between cue changes.
import { CaptionRenderer, parseCaptions, VideoHost } from '@akemisub/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';
import {
  canLoadTestVideo,
  cleanup,
  hosts,
  loadSource,
  makeContainer,
  makeVideo,
  seekTo,
} from '../src/video-fixture.ts';

// The tests that play the video are skipped in WebKit when it never loads there. Other browsers fail.
beforeEach(async (context) => {
  if (server.browser === 'webkit' && !(await canLoadTestVideo())) context.skip();
});

afterEach(async () => {
  for (const renderer of renderers.splice(0)) renderer.destroy();
  await cleanup();
});

const renderers: CaptionRenderer[] = [];

function vtt(cues: string): ReturnType<typeof parseCaptions> {
  return parseCaptions(`WEBVTT\n\n${cues}\n`);
}

async function setup(
  cues: string,
  size: { width: number; height: number } = { width: 640, height: 360 },
  videoStyle = 'inset:0;width:100%;height:100%',
) {
  const container = makeContainer(size.width, size.height);
  const video = makeVideo(container, videoStyle);
  await loadSource(video);
  const host = VideoHost.create({ video });
  hosts.push(host);
  const renderer = CaptionRenderer.create({ host, captions: vtt(cues) });
  renderers.push(renderer);
  return { container, video, host, renderer };
}

const shadow = (renderer: CaptionRenderer) => renderer.element.shadowRoot as ShadowRoot;
const textOf = (renderer: CaptionRenderer) =>
  shadow(renderer).textContent?.replace('Xg', '').trim();

async function showsText(renderer: CaptionRenderer, text: string): Promise<void> {
  await expect.poll(() => textOf(renderer), { timeout: 5000 }).toBe(text);
}

function relativeBox(el: Element, overlay: Element) {
  const a = el.getBoundingClientRect();
  const o = overlay.getBoundingClientRect();
  return {
    left: a.left - o.left,
    top: a.top - o.top,
    right: a.right - o.left,
    bottom: a.bottom - o.top,
  };
}

describe('caption overlay', () => {
  it('sits on the displayed video rect and is invisible to assistive tech and pointers', async () => {
    // a 640x480 box with a 16:9 video: the picture is letterboxed
    const { container, renderer, host } = await setup('00:00.000 --> 00:03.000\nHello', {
      width: 640,
      height: 480,
    });
    const el = renderer.element;
    expect(el.parentElement).toBe(container);
    expect(el.getAttribute('aria-live')).toBe('off');
    expect(el.getAttribute('translate')).toBe('yes');
    expect(getComputedStyle(el).pointerEvents).toBe('none');
    expect(el.hasAttribute('role')).toBe(false);
    const { rect } = host.state;
    expect(rect.height).toBeCloseTo(360, 0);
    expect(el.offsetTop).toBeCloseTo(rect.y, 0);
    expect(el.offsetHeight).toBeCloseTo(rect.height, 0);
    expect(el.offsetWidth).toBeCloseTo(640, 0);
  });

  it('follows the video when the container is resized', async () => {
    const { container, renderer } = await setup('00:00.000 --> 00:03.000\nHello');
    await showsText(renderer, 'Hello');
    container.style.width = '320px';
    container.style.height = '180px';
    await expect.poll(() => renderer.element.offsetWidth).toBe(320);
    expect(renderer.element.offsetHeight).toBe(180);
  });

  it('shows the cues of the video time, and none before or after', async () => {
    const { video, renderer } = await setup(
      '00:00.500 --> 00:01.000\nOne\n\n00:01.500 --> 00:02.000\nTwo',
    );
    await seekTo(video, 0.75);
    await showsText(renderer, 'One');
    await seekTo(video, 1.25);
    await showsText(renderer, '');
    await seekTo(video, 1.75);
    await showsText(renderer, 'Two');
    await seekTo(video, 2.5);
    await showsText(renderer, '');
    await seekTo(video, 0.5);
    await showsText(renderer, 'One');
    // the end of a cue is not shown
    await seekTo(video, 1);
    await showsText(renderer, '');
  });

  it('shows cues earlier with a positive timeOffset, from the options and from setTimeOffset', async () => {
    const { video, host, renderer } = await setup('00:01.000 --> 00:02.000\nOne');
    await seekTo(video, 0.5);
    await showsText(renderer, '');
    // paused: the change shows at once, without a new frame
    renderer.setTimeOffset(600);
    await showsText(renderer, 'One');
    renderer.setTimeOffset(-600);
    await showsText(renderer, '');
    await seekTo(video, 1.5);
    await showsText(renderer, '');
    renderer.setTimeOffset(0);
    await showsText(renderer, 'One');
    const early = CaptionRenderer.create({
      host,
      captions: vtt('00:01.000 --> 00:02.000\nOne'),
      timeOffset: 1000,
    });
    renderers.push(early);
    await seekTo(video, 0.25);
    await showsText(early, 'One');
  });

  it('sizes the text by the video height', async () => {
    const { video, renderer, container } = await setup('00:00.000 --> 00:03.000\nHello');
    await seekTo(video, 0.5);
    await showsText(renderer, 'Hello');
    const cue = shadow(renderer).querySelector('[data-part="cue"]') as HTMLElement;
    expect(parseFloat(getComputedStyle(cue).fontSize)).toBeCloseTo(18, 1);
    container.style.height = '180px';
    container.style.width = '320px';
    await expect.poll(() => parseFloat(getComputedStyle(cue).fontSize)).toBeCloseTo(9, 1);
  });

  it('puts a one line cue on the bottom edge of the picture', async () => {
    const { video, renderer } = await setup('00:00.000 --> 00:03.000\nHello');
    await seekTo(video, 0.5);
    await showsText(renderer, 'Hello');
    const display = shadow(renderer).querySelector('[data-part="cue-display"]') as HTMLElement;
    const box = relativeBox(display, renderer.element);
    expect(box.bottom).toBeCloseTo(360, 0);
    expect(box.left).toBeCloseTo(0, 0);
    expect(box.right).toBeCloseTo(640, 0);
  });

  it('stacks cues that start together without covering each other', async () => {
    const { video, renderer } = await setup(
      '00:00.000 --> 00:03.000\nFirst\n\n00:00.000 --> 00:03.000\nSecond',
    );
    await seekTo(video, 0.5);
    await expect.poll(() => renderer.stats().activeCues).toBe(2);
    const [a, b] = [...shadow(renderer).querySelectorAll('[data-part="cue-display"]')].map((el) =>
      relativeBox(el, renderer.element),
    ) as [ReturnType<typeof relativeBox>, ReturnType<typeof relativeBox>];
    expect(a.bottom).toBeCloseTo(360, 0);
    expect(b.bottom).toBeLessThan(a.top);
  });

  it('puts a cue of a region into the region, anchored at the bottom', async () => {
    const parsed = parseCaptions(
      'WEBVTT\n\nREGION\nid:r1\nwidth:50%\nlines:2\nregionanchor:0%,100%\nviewportanchor:10%,90%\nscroll:up\n\n00:00.000 --> 00:03.000 region:r1\nHi\n',
    );
    const container = makeContainer(640, 360);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const renderer = CaptionRenderer.create({ host, captions: parsed });
    renderers.push(renderer);
    await seekTo(video, 0.5);
    await expect.poll(() => renderer.stats().activeCues).toBe(1);
    const region = shadow(renderer).querySelector('[data-part="region"]') as HTMLElement;
    expect(region.querySelector('[data-part="cue-display"]')).not.toBeNull();
    const box = relativeBox(region, renderer.element);
    expect(box.left).toBeCloseTo(64, 0);
    expect(box.right).toBeCloseTo(384, 0);
    expect(box.bottom).toBeCloseTo(324, 0);
    // a region line is 6% of the video height, and Chromium draws no regions to compare with
    expect(box.bottom - box.top).toBeCloseTo(2 * 0.06 * 360, 0);
  });
});

describe('caption overlay content', () => {
  it('rolls a region up when a cue joins it', async () => {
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
    await seekTo(video, 0.2);
    await expect.poll(() => renderer.stats().activeCues).toBe(1);
    const region = shadow(renderer).querySelector('[data-part="region"]') as HTMLElement;
    expect(region.getAnimations({ subtree: true })).toHaveLength(0);
    await seekTo(video, 0.75);
    await expect.poll(() => renderer.stats().activeCues).toBe(2);
    // the cue that was there moves up, and so does the new one, unless the user asks for less motion
    const animations = region.getAnimations({ subtree: true }).length;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) expect(animations).toBe(0);
    else expect(animations).toBeGreaterThan(0);
  });

  it('renders ruby with the annotation above the base text', async () => {
    const { video, renderer } = await setup('00:00.000 --> 00:03.000\n<ruby>漢<rt>kan</rt></ruby>');
    await seekTo(video, 0.5);
    await expect.poll(() => renderer.stats().activeCues).toBe(1);
    const rt = shadow(renderer).querySelector('rt') as HTMLElement;
    const ruby = shadow(renderer).querySelector('ruby') as HTMLElement;
    expect(rt.getBoundingClientRect().top).toBeLessThan(ruby.getBoundingClientRect().bottom - 10);
    expect(rt.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      ruby.getBoundingClientRect().bottom,
    );
  });

  it('renders SRT cues the same way', async () => {
    const container = makeContainer(640, 360);
    const video = makeVideo(container, 'inset:0;width:100%;height:100%');
    await loadSource(video);
    const host = VideoHost.create({ video });
    hosts.push(host);
    const captions = parseCaptions('1\n00:00:00,000 --> 00:00:03,000\n<i>Hello</i>\n', {
      format: 'srt',
    });
    const renderer = CaptionRenderer.create({ host, captions });
    renderers.push(renderer);
    await seekTo(video, 0.5);
    await showsText(renderer, 'Hello');
    expect(shadow(renderer).querySelector('i')?.textContent).toBe('Hello');
  });

  it('keeps cue text readable through the open shadow root', async () => {
    const { video, renderer } = await setup('00:00.000 --> 00:03.000\nHello world');
    await seekTo(video, 0.5);
    await showsText(renderer, 'Hello world');
    const cue = shadow(renderer).querySelector('[data-part="cue"]') as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(cue);
    expect(range.toString()).toBe('Hello world');
    expect(renderer.element.shadowRoot?.mode).toBe('open');
  });
});

describe('caption overlay karaoke', () => {
  it('styles :past and :future from the timestamps as the video plays and seeks', async () => {
    const { video, renderer } = await setup(
      'STYLE\n::cue(:past) { color: rgb(255, 0, 0) }\n::cue(:future) { color: rgb(0, 0, 255) }\n\n00:00.000 --> 00:03.000\nOne <00:00.800>two <00:01.400>three',
    );
    const colors = () =>
      [...shadow(renderer).querySelectorAll('[data-part="timed"]')].map(
        (el) => getComputedStyle(el).color,
      );
    const RED = 'rgb(255, 0, 0)';
    const BLUE = 'rgb(0, 0, 255)';
    await seekTo(video, 0.5);
    await expect.poll(colors).toEqual([RED, BLUE, BLUE]);
    await seekTo(video, 1);
    await expect.poll(colors).toEqual([RED, RED, BLUE]);
    await seekTo(video, 0.2);
    await expect.poll(colors).toEqual([RED, BLUE, BLUE]);
  });
});

describe('caption overlay pointer and order', () => {
  it('orders cues that start together by the later end first, then file order', async () => {
    const { video, renderer } = await setup(
      '00:00.000 --> 00:01.500\nShort\n\n00:00.000 --> 00:03.000\nLong\n\n00:00.000 --> 00:03.000\nLater',
    );
    await seekTo(video, 0.5);
    await expect.poll(() => renderer.stats().activeCues).toBe(3);
    const boxes = [...shadow(renderer).querySelectorAll('[data-part="cue-display"]')].map((el) => ({
      text: el.textContent,
      ...relativeBox(el, renderer.element),
    }));
    // placed in the order of the cue list, so the first one keeps the bottom line
    expect(boxes.map((b) => b.text)).toEqual(['Long', 'Later', 'Short']);
    expect(boxes[0]?.bottom).toBeCloseTo(360, 0);
    expect(boxes[1]?.bottom).toBeLessThan(boxes[0]?.top as number);
    expect(boxes[2]?.bottom).toBeLessThan(boxes[1]?.top as number);
  });

  it.skipIf(/safari/.test(String(import.meta.env['VITE_LAB_LABEL'])))('lets a mouse drag select cue text, and lets other clicks reach the video', async () => {
    const { container, video, renderer } = await setup('00:00.000 --> 00:03.000\nHello world');
    await seekTo(video, 0.5);
    await showsText(renderer, 'Hello world');
    const clicks: number[] = [];
    video.addEventListener('click', () => clicks.push(1));
    const area = page.elementLocator(container);
    const cue = shadow(renderer).querySelector('[data-part="cue"]') as HTMLElement;
    const text = cue.getBoundingClientRect();
    const origin = container.getBoundingClientRect();
    const y = text.top - origin.top + text.height / 2;
    await userEvent.dragAndDrop(area, area, {
      sourcePosition: { x: text.left - origin.left + 1, y },
      targetPosition: { x: text.right - origin.left - 1, y },
    });
    expect(clicks).toHaveLength(0);
    expect(getSelection()?.toString()).toContain('Hello');
    getSelection()?.removeAllRanges();
    // empty space of the overlay passes the click on
    await userEvent.click(area, { position: { x: 20, y: 20 } });
    expect(clicks).toHaveLength(1);
  });
});

describe('caption overlay updates', () => {
  it('lays out and touches the DOM only when the active cues or the size change', async () => {
    const { video, renderer } = await setup('00:00.500 --> 00:03.000\nHello');
    await seekTo(video, 0.6);
    await showsText(renderer, 'Hello');
    const before = renderer.stats();
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((list) => mutations.push(...list));
    observer.observe(shadow(renderer), {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    observer.observe(renderer.element, { attributes: true });
    await video.play();
    await expect
      .poll(() => video.currentTime, { interval: 20, timeout: 5000 })
      .toBeGreaterThan(1.7);
    video.pause();
    await new Promise((resolve) => setTimeout(resolve, 100));
    observer.disconnect();
    const after = renderer.stats();
    expect(after.frames - before.frames).toBeGreaterThan(5);
    expect(after.layouts).toBe(before.layouts);
    expect(mutations).toEqual([]);
  });

  it('keeps one element for a cue that shows again', async () => {
    const { video, renderer } = await setup('00:00.500 --> 00:01.000\nOne');
    await seekTo(video, 0.75);
    await showsText(renderer, 'One');
    const first = shadow(renderer).querySelector('[data-part="cue-display"]');
    await seekTo(video, 2);
    await showsText(renderer, '');
    await seekTo(video, 0.75);
    await showsText(renderer, 'One');
    expect(shadow(renderer).querySelector('[data-part="cue-display"]')).toBe(first);
  });

  it('removes its element on destroy and leaves the host running', async () => {
    const { container, renderer, host } = await setup('00:00.000 --> 00:03.000\nHello');
    renderer.destroy();
    expect(container.querySelector('[data-akemisub-captions]')).toBeNull();
    expect(() => host.refresh()).not.toThrow();
  });
});

// The same cues through the browser's own rendering: the box of changed pixels against the
// picture without a cue must agree within a few px.
describe.runIf(server.browser === 'chromium')('layout against native cues in Chromium', () => {
  async function pixels(element: HTMLElement): Promise<Uint8ClampedArray> {
    const shot = await page.screenshot({ element, base64: true, save: false });
    const bytes = Uint8Array.from(atob(shot), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  }

  function changedBox(a: Uint8ClampedArray, b: Uint8ClampedArray, width: number) {
    let left = Infinity;
    let top = Infinity;
    let right = -1;
    let bottom = -1;
    for (let i = 0; i < a.length; i += 4) {
      const d =
        Math.abs((a[i] as number) - (b[i] as number)) +
        Math.abs((a[i + 1] as number) - (b[i + 1] as number)) +
        Math.abs((a[i + 2] as number) - (b[i + 2] as number));
      if (d < 40) continue;
      const x = (i / 4) % width;
      const y = Math.floor(i / 4 / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return { left, top, right, bottom };
  }

  const frameReady = () => new Promise((resolve) => setTimeout(resolve, 250));
  // all cases but the wrapped one agree to the pixel; the wrapped one differs by 3 px in line width
  const TOLERANCE = 4;
  const CASES: [string, string][] = [
    ['default line', ''],
    ['first line', 'line:0'],
    ['third line from the bottom', 'line:-3'],
    ['narrow, centered', 'size:40%'],
    ['start aligned at 20%', 'position:20% size:40% align:start'],
    ['end aligned', 'align:end position:90%'],
    ['percent line, line align center', 'line:50% line-align:center'],
    ['percent line, line align end', 'line:70% line-align:end'],
    ['long text wraps', 'size:30%'],
    ['vertical rl', 'vertical:rl'],
    ['vertical lr', 'vertical:lr'],
    ['vertical rl on line 2', 'vertical:rl line:2'],
  ];

  for (const [name, settings] of CASES) {
    it(name, async () => {
      const text =
        name === 'long text wraps'
          ? 'A longer line of caption text that has to wrap'
          : 'Hello world';
      const cueText = `00:00.000 --> 00:03.000 ${settings}\n${text}`;
      const container = makeContainer(400, 225);
      const video = makeVideo(container, 'inset:0;width:100%;height:100%');
      await loadSource(video);
      await seekTo(video, 1);
      await frameReady();
      const base = await pixels(container);

      const track = video.addTextTrack('captions', 'native', 'en');
      track.mode = 'showing';
      const parsed = vtt(cueText).cues[0] as NonNullable<ReturnType<typeof vtt>['cues'][0]>;
      const native = new VTTCue(0, 3, text);
      native.vertical = parsed.vertical;
      native.snapToLines = parsed.snapToLines;
      native.line = parsed.line;
      native.lineAlign = parsed.lineAlign;
      native.position = parsed.position;
      native.positionAlign = parsed.positionAlign;
      native.size = parsed.size;
      native.align = parsed.align;
      track.addCue(native);
      await seekTo(video, 1.001);
      await frameReady();
      const nativeBox = changedBox(base, await pixels(container), 400);
      track.mode = 'disabled';

      const host = VideoHost.create({ video });
      hosts.push(host);
      const renderer = CaptionRenderer.create({ host, captions: vtt(cueText) });
      renderers.push(renderer);
      await seekTo(video, 1);
      await expect.poll(() => renderer.stats().activeCues).toBe(1);
      await frameReady();
      const ownBox = changedBox(base, await pixels(container), 400);
      expect(nativeBox.right, `${name}: the native cue drew nothing`).toBeGreaterThan(0);
      for (const side of ['left', 'top', 'right', 'bottom'] as const) {
        expect(
          Math.abs(ownBox[side] - nativeBox[side]),
          `${name}: ${side} own ${JSON.stringify(ownBox)} native ${JSON.stringify(nativeBox)}`,
        ).toBeLessThanOrEqual(TOLERANCE);
      }
    });
  }
});
