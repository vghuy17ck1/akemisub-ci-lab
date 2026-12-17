# Stress scripts

Copied unchanged from JASSUB `test/fixtures/subtitles` at commit `ed0edc71b5cef775f4b39d80a8f3f22ce5baad77` (https://github.com/ThaUnknown/jassub, MIT, see `THIRD_PARTY_NOTICES.md`):

- `perf/*.ass` from `test/fixtures/subtitles/perf/`

The fansub scripts `Kusriya S2 OP1v3.ass` and `beastars.ass` are not copied: tests read them from `.cache/jassub-tests/test/fixtures/subtitles/`, which `scripts/fetch-test-assets.ts` fills.

The fonts they use are not copied. They come from the same JASSUB commit through `scripts/fetch-test-assets.ts` (`.cache/jassub-tests/test/fixtures/fonts`).

`own/` holds scripts written for this project, not copied:

- `own/animated-blur.ass`: 100 events with `\t` animating `\blur` from 0 to 12 over 5 s, so every frame builds new blurred masks. Uses the header of `perf/header.ass` and the Lato font.
