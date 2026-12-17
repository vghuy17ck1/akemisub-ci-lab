// M17: the DOM of one cue (tags, classes, markup safety, karaoke marks).
import { parseCaptions } from '@akemisub/core';
import { describe, expect, it } from 'vitest';
import { buildCueDom } from '../../packages/core/dist/captions/overlay/cue-dom.js';

function dom(body: string) {
  const parsed = parseCaptions(`WEBVTT\n\n00:00.000 --> 00:05.000\n${body}\n`);
  return buildCueDom(document, parsed.cues[0] as NonNullable<(typeof parsed.cues)[0]>);
}

const marks = (root: Element) =>
  [...root.querySelectorAll('[data-part="timed"]')].map((el) =>
    el.hasAttribute('data-past') ? 'past' : el.hasAttribute('data-future') ? 'future' : 'now',
  );

describe('cue DOM', () => {
  it('maps the cue tags to elements with classes, voice and language', () => {
    const { element, timeline } = dom(
      '<v Esme>Hi <i>there</i> <b.loud>you</b> <c.red.big>x</c> <lang fr>oui</lang> <u>u</u>',
    );
    expect(timeline).toBeNull();
    expect(element.getAttribute('data-part')).toBe('cue');
    const voice = element.querySelector('[data-part="voice"]');
    expect(voice?.getAttribute('data-voice')).toBe('Esme');
    expect(voice?.textContent).toContain('Hi');
    expect(element.querySelector('i')?.textContent).toBe('there');
    expect(element.querySelector('b')?.className).toBe('loud');
    expect(element.querySelector('span.red.big')?.textContent).toBe('x');
    expect(element.querySelector('[lang="fr"]')?.textContent).toBe('oui');
    expect(element.querySelector('u')?.textContent).toBe('u');
  });

  it('builds ruby with its text', () => {
    const { element } = dom('<ruby>漢<rt>kan</rt></ruby>');
    expect(element.querySelector('ruby > rt')?.textContent).toBe('kan');
    expect(element.querySelector('ruby')?.firstChild?.textContent).toBe('漢');
  });

  it('keeps cue text as text, so it cannot add markup', () => {
    const { element } = dom('&lt;img src=x onerror=alert(1)&gt; <script>bad</script>');
    expect(element.querySelector('img, script')).toBeNull();
    expect(element.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('applies SRT font attributes as style values', () => {
    const parsed = parseCaptions(
      '1\n00:00:00,000 --> 00:00:01,000\n<font color="#ff0000" face="Arial">hi</font>\n',
      {
        format: 'srt',
      },
    );
    const { element } = buildCueDom(
      document,
      parsed.cues[0] as NonNullable<(typeof parsed.cues)[0]>,
    );
    const font = element.querySelector('span') as HTMLElement;
    expect(font.style.color).toBe('rgb(255, 0, 0)');
    expect(font.style.fontFamily).toContain('Arial');
  });
});

describe('karaoke marks', () => {
  it('marks nodes by the timestamp before them, like :past and :future', () => {
    const { element, timeline } = dom('One <00:01.000>two <00:02.000>three');
    const t = timeline as NonNullable<typeof timeline>;
    expect(t.update(0.5)).toBe(true);
    expect(marks(element)).toEqual(['past', 'future', 'future']);
    expect(t.update(1.5)).toBe(true);
    expect(marks(element)).toEqual(['past', 'past', 'future']);
    expect(t.update(2.5)).toBe(true);
    expect(marks(element)).toEqual(['past', 'past', 'past']);
    // a seek back writes the marks again
    expect(t.update(0.2)).toBe(true);
    expect(marks(element)).toEqual(['past', 'future', 'future']);
  });

  it('does nothing while the time stays between the same two timestamps', () => {
    const { timeline } = dom('One <00:01.000>two');
    const t = timeline as NonNullable<typeof timeline>;
    expect(t.update(0.1)).toBe(true);
    expect(t.update(0.9)).toBe(false);
    expect(t.update(1.1)).toBe(true);
    expect(t.update(4)).toBe(false);
    t.reset();
    expect(t.update(4)).toBe(true);
  });

  it('marks a node neither past nor future at its own timestamp', () => {
    const { element, timeline } = dom('A <00:01.000>B');
    const t = timeline as NonNullable<typeof timeline>;
    t.update(1);
    expect(marks(element)).toEqual(['past', 'now']);
    t.update(1.001);
    expect(marks(element)).toEqual(['past', 'past']);
  });

  it('marks text before the first timestamp from the start of the cue', () => {
    const { element, timeline } = dom('A <00:01.000>B');
    const t = timeline as NonNullable<typeof timeline>;
    t.update(0);
    expect(marks(element)).toEqual(['now', 'future']);
  });

  it('marks text inside an element that holds a timestamp', () => {
    const { element, timeline } = dom('<c.hl>a <00:01.000>b</c> c');
    (timeline as NonNullable<typeof timeline>).update(0.5);
    expect(marks(element)).toEqual(['past', 'future', 'future']);
    expect(element.querySelector('span.hl')?.hasAttribute('data-future')).toBe(false);
  });

  it('marks an element without timestamps as one piece', () => {
    const { element, timeline } = dom('<b>x</b> <00:01.000>y');
    (timeline as NonNullable<typeof timeline>).update(2);
    expect(element.querySelector('b')?.hasAttribute('data-past')).toBe(true);
  });
});
