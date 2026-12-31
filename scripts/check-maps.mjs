// Do my open/wall/bush ratings predict which brawlers do better on a map than in its mode overall?
import { stats, traits, mapTraits, pretty } from '../src/data.mjs';
import { mapFit } from '../src/engine.mjs';
let n = 0, hit = 0, sxy = 0, sxx = 0, syy = 0; const rows = [];
for (const [map, m] of Object.entries(stats.maps)) for (const [b, t] of Object.entries(m.top)) {
  const mode = stats.modes[m.mode][b]; if (!mode || t.games < 1500) continue;
  const y = t.wr - mode.wr, x = mapFit(b, map); rows.push({ map, b, x, y });
}
// Top-10 lists only contain brawlers doing well, so compare with the list's own average.
const my = rows.reduce((s, r) => s + r.y, 0) / rows.length, mx = rows.reduce((s, r) => s + r.x, 0) / rows.length;
for (const r of rows) { const x = r.x - mx, y = r.y - my; sxy += x * y; sxx += x * x; syy += y * y; if (Math.abs(r.x) > 0.4) { n++; hit += Math.sign(r.x) === Math.sign(y); } }
console.log(`${rows.length} brawler/map pairs, correlation ${(sxy / Math.sqrt(sxx * syy)).toFixed(2)}, slope ${(sxy / sxx).toFixed(2)}, right direction ${hit}/${n}`);
