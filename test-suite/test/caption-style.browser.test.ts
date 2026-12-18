// M17 steps 4 and 5: STYLE blocks scoped to the overlay, and the viewer's caption settings on top.
// The video has no source here: cues from 0 s show on the first frame, so it runs in every browser.
import { CaptionRenderer, parseCaptions, VideoHost } from '@akemisub/core';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, hosts, makeContainer, makeVideo } from '../src/video-fixture.ts';

const renderers: CaptionRenderer[] = [];

afterEach(async () => {
  for (const renderer of renderers.splice(0)) renderer.destroy();
  await cleanup();
});

async function show(
  vtt: string,
  userStyle?: Parameters<typeof CaptionRenderer.create>[0]['userStyle'],
) {
  const container = makeContainer(640, 360);
  const video = makeVideo(container, 'inset:0;width:100%;height:100%');
  const host = VideoHost.create({ video });
  hosts.push(host);
  const renderer = CaptionRenderer.create({
    host,
    captions: parseCaptions(vtt),
    ...(userStyle ? { userStyle } : {}),
  });
  renderers.push(renderer);
  await expect.poll(() => renderer.stats().activeCues).toBeGreaterThan(0);
  return { container, renderer };
}

const part = (renderer: CaptionRenderer, selector: string) =>
  renderer.element.shadowRoot?.querySelector(selector) as HTMLElement;

const colorOf = (el: Element) => getComputedStyle(el).color;
const RED = 'rgb(255, 0, 0)';
const BLUE = 'rgb(0, 0, 255)';
const WHITE = 'rgb(255, 255, 255)';

const CUE = '\n\n00:00.000 --> 00:03.000\n';

describe('STYLE blocks', () => {
  it('applies ::cue rules to the cue text, over the default look', async () => {
    const { renderer } = await show(`WEBVTT\n\nSTYLE\n::cue { color: red }${CUE}Hello`);
    expect(colorOf(part(renderer, '[data-part="cue"]'))).toBe(RED);
    expect(colorOf(part(renderer, '[data-part="cue-display"]'))).toBe(WHITE);
  });

  it('keeps the default look without a STYLE block', async () => {
    const { renderer } = await show(`WEBVTT${CUE}Hello`);
    expect(colorOf(part(renderer, '[data-part="cue"]'))).toBe(WHITE);
    expect(getComputedStyle(part(renderer, '[data-part="cue"]')).backgroundColor).toContain('0.8');
  });

  it('matches tags, classes, voices and identifiers', async () => {
    const { renderer } = await show(
      `WEBVTT\n\nSTYLE\n::cue(b) { color: red }\n::cue(.blue) { color: blue }\n::cue(v[voice="Esme"]) { text-decoration: underline }\n::cue(#intro) { font-style: italic }\n\nintro\n00:00.000 --> 00:03.000\n<b>bold</b> <c.blue>blue</c> <v Esme>voice</v> <i>plain</i>`,
    );
    expect(colorOf(part(renderer, 'b'))).toBe(RED);
    expect(colorOf(part(renderer, '.blue'))).toBe(BLUE);
    expect(getComputedStyle(part(renderer, '[data-part="voice"]')).textDecorationLine).toBe(
      'underline',
    );
    expect(getComputedStyle(part(renderer, '[data-part="cue"]')).fontStyle).toBe('italic');
    expect(colorOf(part(renderer, 'i'))).toBe(WHITE);
  });

  it('applies ::cue-region rules to the region', async () => {
    const { renderer } = await show(
      `WEBVTT\n\nREGION\nid:r\n\nSTYLE\n::cue-region(#r) { background-color: rgb(0, 128, 0) }\n\n00:00.000 --> 00:03.000 region:r\nHi`,
    );
    expect(getComputedStyle(part(renderer, '[data-part="region"]')).backgroundColor).toBe(
      'rgb(0, 128, 0)',
    );
  });

  it('does not take page styles in, and does not leak its own out', async () => {
    const page = document.createElement('style');
    page.textContent =
      'span, b, [data-part] { color: rgb(0, 255, 0) !important; } .loud { color: rgb(0, 255, 0); }';
    document.head.append(page);
    const outside = document.createElement('b');
    outside.className = 'loud';
    document.body.append(outside);
    try {
      const { renderer } = await show(
        `WEBVTT\n\nSTYLE\n::cue(b) { color: red }${CUE}<b class=loud>x</b>`,
      );
      expect(colorOf(part(renderer, 'b'))).toBe(RED);
      // the page rule for b did reach the page
      expect(colorOf(outside)).toBe('rgb(0, 255, 0)');
    } finally {
      page.remove();
      outside.remove();
    }
  });

  it('drops a rule it cannot match and keeps the others', async () => {
    const { renderer } = await show(
      `WEBVTT\n\nSTYLE\n::cue(b > i) { color: blue }\n::cue(b) { color: red }${CUE}<b>x</b>`,
    );
    expect(colorOf(part(renderer, 'b'))).toBe(RED);
  });
});

describe('user style', () => {
  it('wins over a cue rule that sets the same property, and gives way when cleared', async () => {
    const { renderer } = await show(
      `WEBVTT\n\nSTYLE\n::cue { color: red }\n::cue(b) { color: red }${CUE}Hi <b>bold</b>`,
    );
    const cue = part(renderer, '[data-part="cue"]');
    expect(colorOf(cue)).toBe(RED);
    renderer.setUserStyle({ color: 'rgb(0, 0, 255)' });
    expect(colorOf(cue)).toBe(BLUE);
    expect(colorOf(part(renderer, 'b'))).toBe(BLUE);
    renderer.setUserStyle({});
    expect(colorOf(cue)).toBe(RED);
    expect(colorOf(part(renderer, 'b'))).toBe(RED);
  });

  it('leaves the cue styles alone for the settings it does not hold', async () => {
    const { renderer } = await show(`WEBVTT\n\nSTYLE\n::cue { color: red }${CUE}Hi`, {
      edge: 'uniform',
    });
    expect(colorOf(part(renderer, '[data-part="cue"]'))).toBe(RED);
    expect(getComputedStyle(part(renderer, '[data-part="cue"]')).textShadow).not.toBe('none');
  });

  it('sets the opacity of the text and the background', async () => {
    const { renderer } = await show(`WEBVTT\n\nSTYLE\n::cue { background: yellow }${CUE}Hi`);
    const cue = part(renderer, '[data-part="cue"]');
    renderer.setUserStyle({ opacity: 0.5, backgroundColor: 'black', backgroundOpacity: 0.25 });
    expect(colorOf(cue)).toMatch(/0\.5\)?$/);
    expect(getComputedStyle(cue).backgroundColor).toMatch(/0\.25\)?$/);
    expect(getComputedStyle(cue).backgroundColor).not.toContain('255, 255, 0');
  });

  it('scales the text and re-lays the cue out', async () => {
    const { renderer } = await show(`WEBVTT${CUE}Hello`);
    const cue = part(renderer, '[data-part="cue"]');
    const size = parseFloat(getComputedStyle(cue).fontSize);
    const display = part(renderer, '[data-part="cue-display"]');
    const height = display.offsetHeight;
    renderer.setUserStyle({ fontScale: 2 });
    expect(parseFloat(getComputedStyle(cue).fontSize)).toBeCloseTo(size * 2, 1);
    expect(display.offsetHeight).toBeGreaterThan(height);
    // still on the bottom edge
    expect(display.getBoundingClientRect().bottom).toBeCloseTo(
      renderer.element.getBoundingClientRect().bottom,
      0,
    );
  });

  it('scales an author font size in px by the font scale too', async () => {
    const { renderer } = await show(
      `WEBVTT\n\nSTYLE\n::cue(.big) { font-size: 30px }\n::cue(.rel) { font-size: 2em }${CUE}<c.big>Big</c> <c.rel>Rel</c>`,
    );
    const big = part(renderer, '.big');
    const rel = part(renderer, '.rel');
    expect(parseFloat(getComputedStyle(big).fontSize)).toBeCloseTo(30, 1);
    const base = parseFloat(getComputedStyle(part(renderer, '[data-part="cue"]')).fontSize);
    expect(parseFloat(getComputedStyle(rel).fontSize)).toBeCloseTo(base * 2, 1);
    renderer.setUserStyle({ fontScale: 2 });
    expect(parseFloat(getComputedStyle(big).fontSize)).toBeCloseTo(60, 1);
    expect(parseFloat(getComputedStyle(rel).fontSize)).toBeCloseTo(base * 4, 1);
    renderer.setUserStyle({});
    expect(parseFloat(getComputedStyle(big).fontSize)).toBeCloseTo(30, 1);
  });

  it('sets the font family, the window color and every edge style', async () => {
    const { renderer } = await show(`WEBVTT${CUE}Hello`);
    renderer.setUserStyle({ fontFamily: 'monospace', windowColor: 'rgb(0, 0, 255)' });
    expect(getComputedStyle(part(renderer, '[data-part="cue"]')).fontFamily).toContain('monospace');
    expect(getComputedStyle(part(renderer, '[data-part="cue-display"]')).backgroundColor).toBe(
      BLUE,
    );
    const shadows = new Set<string>();
    for (const edge of ['none', 'raised', 'depressed', 'uniform', 'drop-shadow'] as const) {
      renderer.setUserStyle({ edge });
      shadows.add(getComputedStyle(part(renderer, '[data-part="cue"]')).textShadow);
    }
    expect(shadows.size).toBe(5);
  });

  it('takes the settings at creation, and keeps them for a new set of cues', async () => {
    const { renderer } = await show(`WEBVTT${CUE}Hello`, { color: 'rgb(0, 0, 255)' });
    expect(colorOf(part(renderer, '[data-part="cue"]'))).toBe(BLUE);
    renderer.setCaptions(parseCaptions(`WEBVTT\n\nSTYLE\n::cue { color: red }${CUE}Other`));
    await expect.poll(() => part(renderer, '[data-part="cue"]')?.textContent).toBe('Other');
    expect(colorOf(part(renderer, '[data-part="cue"]'))).toBe(BLUE);
  });

  it('rejects a bad value and changes nothing', async () => {
    const { renderer } = await show(`WEBVTT${CUE}Hello`, { color: 'rgb(0, 0, 255)' });
    expect(() => renderer.setUserStyle({ color: 'not a color' })).toThrow(/userStyle.color/);
    expect(() => renderer.setUserStyle({ fontScale: -1 })).toThrow(/fontScale/);
    expect(colorOf(part(renderer, '[data-part="cue"]'))).toBe(BLUE);
  });
});
