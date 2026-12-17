// Usage: node compare/table.mjs <rows.jsonl>...   prints a markdown table of ours against the other renderer.
// A sample is "better" when our mean steps over 12 ms and worst longest step are both at or below the
// other renderer's, a "tie" within 1 step and max(3 ms, 10%) of its longest, and "no" otherwise.
import fs from 'node:fs';

const rows = process.argv
  .slice(2)
  .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(JSON.parse));
const samples = new Map();
for (const row of rows) {
  if (!samples.has(row.id)) samples.set(row.id, { ours: [], other: [], failed: 0 });
  const entry = samples.get(row.id);
  if (row.failed) entry.failed++;
  else entry[row.mode].push(row);
}
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const quantile = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
};
const over = (r) => r.waits.filter((w) => w > 12).length;
const longest = (r) => Math.max(...r.waits);
const ratio = (a, b) => (b > 0 ? (a / b).toFixed(2) : '-');

const backends = [...new Set(rows.filter((r) => r.mode === 'ours').map((r) => r.eng?.backend))];
const label = [...new Set(rows.map((r) => r.label))].join(', ');
const restarts = rows.filter((r) => r.mode === 'ours' && r.eng?.restarts > 0).length;
let out = `Runner ${label}. Backend of ours at the end: ${backends.join(', ') || 'none'}; runs where the worker restarted: ${restarts}. Ratios are ours / other, so below 1 is faster for ours.\n\n`;
out += '| sample | steps>12 ours / other | longest ms ours / other | median ms ours / other | p90 ms ours / other | mean-wait ratio | cpu s ours / other | result |\n|---|---|---|---|---|---|---|---|\n';
const counts = { better: 0, tie: 0, no: 0, missing: 0 };
for (const [id, { ours, other, failed }] of samples) {
  if (!ours.length || !other.length) {
    counts.missing++;
    out += `| ${id} | | | | | | | missing (${failed} failed runs) |\n`;
    continue;
  }
  const ov = mean(ours.map(over));
  const tv = mean(other.map(over));
  const ol = Math.max(...ours.map(longest));
  const tl = Math.max(...other.map(longest));
  const band = Math.max(3, 0.1 * tl);
  const result = ov <= tv && ol <= tl ? 'better' : ov <= tv + 1 && ol <= tl + band ? 'tie' : 'no';
  counts[result]++;
  const all = (rs) => rs.flatMap((r) => r.waits);
  const med = (rs) => quantile(all(rs), 0.5);
  const p90 = (rs) => quantile(all(rs), 0.9);
  const cpu = (rs) => mean(rs.map((r) => r.cpu));
  out += `| ${id} | ${ov.toFixed(1)} / ${tv.toFixed(1)} | ${ol.toFixed(1)} / ${tl.toFixed(1)} (band ${band.toFixed(1)}) | ${med(ours).toFixed(1)} / ${med(other).toFixed(1)} | ${p90(ours).toFixed(1)} / ${p90(other).toFixed(1)} | ${ratio(mean(all(ours)), mean(all(other)))} | ${cpu(ours).toFixed(1)} / ${cpu(other).toFixed(1)} | ${result} |\n`;
}
out += `\nbetter ${counts.better}, tie ${counts.tie}, no ${counts.no}, missing ${counts.missing}\n`;
console.log(out);
