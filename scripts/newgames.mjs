// The honest test: do our first picks win in games played AFTER the stats were made?
// Compares them with simpler lists, and with any list you put in data/raw/lists/NAME.tsv (map<TAB>brawler<TAB>brawler..., best first).
//   node scripts/newgames.mjs data/raw/new-games/2027-01-01.json [rank]
// The games come from Brawl Time Ninja's free API, by brawler and map, from a day after data/stats.json was built.
import { readFileSync, readdirSync } from 'node:fs';
import { stats, brawlers } from '../src/data.mjs';
import { rankAll } from '../src/engine.mjs';

const [file, rank = null] = process.argv.slice(2), N = 5;
const plain = (s) => s.toLowerCase().replace(/&|and/g, '').replace(/[^a-z0-9]/g, '');
const names = (list) => Object.fromEntries(list.map((s) => [plain(s), s])), B = names(brawlers), M = names(Object.keys(stats.maps));
const games = (f) => { const out = {}; for (const r of JSON.parse(readFileSync(f, 'utf8')).data) { const m = M[plain(r.map)], b = B[plain(r.brawler)]; if (m && b && r.picks > 0) (out[m] ??= {})[b] = { wr: 100 * r.winRate, n: r.picks }; } return out; };
const now = games(file), best = (o, f) => Object.entries(o).sort((a, b) => f(b[1]) - f(a[1])).map(([b]) => b);
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0), mid = (m) => { const v = Object.values(now[m]); return sum(v, (x) => x.wr * x.n) / sum(v, (x) => x.n); };

const points = stats.lists.ranks?.[rank] ?? stats.lists.points, old = games(new URL('../data/raw/ninja-maps.json', import.meta.url));
const seen = (m) => { const all = sum(Object.values(old[m]), (x) => x.n) / 6; return Object.fromEntries(Object.entries(old[m]).filter(([, x]) => x.n / all >= 0.02)); };
const lists = {
  'Pick Prophet': (m) => rankAll({ map: m, side: 'first', bans: [], allies: [], enemies: [], rank }).map((x) => x.slug),
  'Tier list only': () => best(points, (x) => x),
  'BrawlZone, best on the map': (m) => best(stats.maps[m].top, (x) => x.wr),
  'Ninja, last month on the map': (m) => best(old[m], (x) => x.wr),
  '  same, without rare picks': (m) => best(seen(m), (x) => x.wr),
  'Most picked': (m) => best(old[m], (x) => x.n),
};
try { for (const f of readdirSync(new URL('../data/raw/lists/', import.meta.url))) { if (!f.endsWith('.tsv')) continue; const t = Object.fromEntries(readFileSync(new URL(`../data/raw/lists/${f}`, import.meta.url), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => { const [m, ...b] = l.split('\t'); return [M[plain(m)], b.map((x) => B[plain(x)] ?? console.log(`${f}: who is "${x}"?`))]; })); lists[f.slice(0, -4)] = (m) => t[m]; } } catch { /* no other lists */ }

// How many points above an average pick on that map, for the top five together. "give or take" is what luck alone could do (95%).
function score(list, maps) {
  const rows = maps.map((m) => { const five = list(m)?.slice(0, N); if (!five || five.length < N) return null; const g = five.map((b) => now[m][b] ?? { wr: 50, n: 1 }); return { d: sum(g, (x) => x.wr) / N - mid(m), v: sum(g, (x) => 2500 / x.n) / N ** 2 }; }).filter(Boolean);
  return rows.length && { maps: rows.length, d: sum(rows, (r) => r.d) / rows.length, e: 1.96 * Math.sqrt(sum(rows, (r) => r.v)) / rows.length };
}
const maps = Object.keys(now).sort(), show = (title, which) => { console.log(`\n${title}`); for (const [n, l] of Object.entries(lists)) { const s = score(l, which); if (s && s.maps === which.length) console.log(`  ${n.padEnd(30)} ${s.d >= 0 ? '+' : ''}${s.d.toFixed(1)}  (give or take ${s.e.toFixed(1)})`); } };
console.log(`${sum(maps, (m) => sum(Object.values(now[m]), (x) => x.n)).toLocaleString('en-US')} picks on ${maps.length} maps. Win rate of the top ${N} first picks, against the average pick on the map:`);
show(`All ${maps.length} maps`, maps);
for (const mode of [...new Set(maps.map((m) => stats.maps[m].mode))].sort()) show(mode, maps.filter((m) => stats.maps[m].mode === mode));
for (const n of Object.keys(lists).slice(6)) { const has = maps.filter((m) => lists[n](m)); show(`Only the maps we have ${n} for: ${has.join(', ')}`, has); for (const m of has) show(m, [m]); }
if (process.argv.includes('--picks')) for (const m of maps) console.log(m, lists['Pick Prophet'](m).slice(0, N).map((b) => `${b} ${(now[m][b]?.wr - mid(m)).toFixed(1)} (${now[m][b]?.n})`).join(', '));
