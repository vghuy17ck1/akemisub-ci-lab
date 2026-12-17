// The step times of one sample: 20 ten-second windows (the 15 busiest by script bytes and 5 spread
// evenly), every 1001/24 ms, in script order.
import fs from 'node:fs';

export const STEP = 1001 / 24;

const ms = (s) => {
  const m = /(\d+):(\d+):(\d+)[.:](\d+)/.exec(s ?? '');
  return m ? ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4].padEnd(3, '0').slice(0, 3) : Number.NaN;
};

export function plan(dir) {
  const b = fs.readFileSync(`${dir}/sub.ass`);
  const events = [];
  for (let p = 0; p < b.length; ) {
    let q = b.indexOf(10, p);
    if (q < 0) q = b.length;
    if (b.toString('latin1', p, p + 9) === 'Dialogue:') {
      const c = b.toString('latin1', p, Math.min(q, p + 80)).split(',');
      const s = ms(c[1]);
      const e = ms(c[2]);
      if (e > s) events.push([s, e, q - p]);
    }
    p = q + 1;
  }
  const B = 10000;
  const weight = new Map();
  for (const [s, e, bytes] of events) {
    for (let i = Math.floor(s / B); i <= Math.floor(Math.min(e, s + 120000) / B); i++) {
      weight.set(i, (weight.get(i) ?? 0) + bytes);
    }
  }
  const all = [...weight.keys()].sort((x, y) => x - y);
  const chosen = new Set([...weight].sort((x, y) => y[1] - x[1]).slice(0, 15).map((x) => x[0]));
  for (let i = 0; i < 5; i++) chosen.add(all[Math.floor(((i + 0.5) * all.length) / 5)]);
  const times = [];
  for (const i of [...chosen].sort((x, y) => x - y)) {
    for (let t = i * B; t < (i + 1) * B; t += STEP) times.push(t);
  }
  return times;
}
