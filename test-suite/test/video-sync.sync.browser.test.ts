// M15: the subtitle changes at the frame where the script says, within one frame, while a real
// video plays: progressive, then hls.js and dash.js over Media Source Extensions. It has its own
// vitest project and runs alone, because the numbers are frame times and other test pages
// competing for the CPU stall the main thread for several frames.
import { afterEach, describe, it } from 'vitest';
import { hlsSupported, openDash, openHls } from '../src/stream-players.ts';
import { checkExactAfterSeeks, checkSyncAtRate, type OpenVideo } from '../src/sync-checks.ts';
import { cleanup, loadSource, supported } from '../src/video-fixture.ts';

afterEach(cleanup);

const sources: [name: string, open: OpenVideo, available: boolean][] = [
  ['a progressive file', loadSource, true],
  ['hls.js', async (video) => void (await openHls(video)), hlsSupported()],
  ['dash.js', async (video) => void (await openDash(video)), 'MediaSource' in globalThis],
];

for (const [name, open, available] of sources) {
  describe.runIf(supported && available)(`subtitle sync with ${name}`, () => {
    for (const rate of [1, 0.5, 2]) {
      it(`changes within one frame of the script at rate ${rate}`, { timeout: 40_000 }, () =>
        checkSyncAtRate(open, rate),
      );
    }

    it('is exact after a pause and a seek, and the canvas agrees', { timeout: 40_000 }, () =>
      checkExactAfterSeeks(open),
    );
  });
}
