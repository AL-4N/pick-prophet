// Tests the map scores on games they weren't made from: how well do they predict BrawlZone's win rates on a map, from its win rates in the mode?
// My own open/wall/bush ratings are the comparison, and the fallback for a map without scores.
import { stats } from '../src/data.mjs';
import { mapFit } from '../src/engine.mjs';
const mid = (list) => { const x = Object.values(list), n = x.reduce((s, b) => s + b.games, 0); return x.reduce((s, b) => s + b.games * b.wr, 0) / n; };
const rows = Object.entries(stats.maps).flatMap(([map, m]) => Object.entries(m.top)
  .filter(([b, t]) => t.games >= 700 && stats.modes[m.mode][b])
  .map(([b, t]) => ({ mode: stats.modes[m.mode][b].wr - mid(stats.modes[m.mode]), real: t.wr - 50, rated: mapFit(b, map), measured: stats.here?.maps[map]?.[b] ?? 0 })));
for (const [name, guess] of [['mode only', (r) => r.mode], ['with my map ratings', (r) => r.mode + r.rated], ['with measured map scores', (r) => r.mode + r.measured]]) {
  const mean = (f) => rows.reduce((s, r) => s + f(r), 0) / rows.length, mx = mean(guess), my = mean((r) => r.real);
  const r = mean((x) => (guess(x) - mx) * (x.real - my)) / Math.sqrt(mean((x) => (guess(x) - mx) ** 2) * mean((x) => (x.real - my) ** 2));
  console.log(`${name.padEnd(25)} correlation ${r.toFixed(2)}, off by ${mean((x) => Math.abs(guess(x) - x.real)).toFixed(2)} points on average (${rows.length} pairs)`);
}
