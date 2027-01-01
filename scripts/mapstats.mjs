// How each brawler does in each mode, and on each Ranked map compared with the other maps of that mode, for every brawler.
// One request to Brawl Time Ninja's free public API (https://brawltime.ninja/developers), which asks for a link back and doesn't
// allow handing its numbers out as a download. So only a cautious score, mixed from several maps and rounded, is kept.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const plain = (s) => String(s).toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]/g, '');
const DAY = 864e5, iso = (t) => new Date(t).toISOString().slice(0, 10);
export const NINJA = { name: 'Brawl Time Ninja', url: 'https://brawltime.ninja/tier-list/ranked' };
const LUCK = 1500; // picks before a result counts for half
const CARRY = 0.75; // how much of a difference shows up again in BrawlZone's separate games (scripts/check-maps.mjs)

// rows: { brawler, map, winRate, picks }. maps: { slug: mode }. Gives { map: { brawler: points } }.
export function mapScores(rows, maps, slugs) {
  const brawler = Object.fromEntries(slugs.map((s) => [plain(s), s])), map = Object.fromEntries(Object.keys(maps).map((m) => [plain(m), m])), seen = {};
  for (const r of rows) {
    const b = brawler[plain(r.brawler)], m = map[plain(r.map)], picks = Number(r.picks);
    if (b && m && picks > 0 && r.winRate >= 0 && r.winRate <= 1) (seen[m] ??= {})[b] = { wr: 100 * r.winRate, picks };
  }
  const mean = (list, key) => list.reduce((s, x) => s + x.picks * x[key], 0) / list.reduce((s, x) => s + x.picks, 0);
  for (const list of Object.values(seen)) { const usual = mean(Object.values(list), 'wr'); for (const x of Object.values(list)) x.edge = x.wr - usual; }
  const out = {};
  for (const m of Object.keys(seen)) {
    const same = Object.keys(seen).filter((x) => maps[x] === maps[m]);
    if (same.length < 2) continue; // nothing to compare it with
    out[m] = Object.fromEntries(Object.entries(seen[m]).map(([b, x]) => {
      const usual = mean(same.map((k) => seen[k][b]).filter(Boolean), 'edge');
      return [b, +(CARRY * (x.edge - usual) * x.picks / (x.picks + LUCK)).toFixed(1) + 0];
    }).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
  return out;
}

// How good a brawler is in a mode, from BrawlZone's and Brawl Time Ninja's separate games. Two sites never quite agree, so neither counts
// fully however many games it has. Few people picking a brawler in a mode is a bad sign, so that's what it starts from, and not
// how it does in other modes: Chuck wins a lot of Heist, which says nothing about Knockout.
const SITES_DIFFER = 1, START_SPREAD = 9; // variances in points squared
export const startFrom = (share) => Math.min(0, Math.max(-5, 1.3 * Math.log2(Math.max(share, 0.02)))); // share of all picks in the mode, in %
export function modeScores(rows, maps, slugs, modes) {
  const brawler = Object.fromEntries(slugs.map((s) => [plain(s), s])), map = Object.fromEntries(Object.keys(maps).map((m) => [plain(m), m])), seen = {}, out = {};
  for (const r of rows) {
    const b = brawler[plain(r.brawler)], m = maps[map[plain(r.map)]], picks = Number(r.picks);
    if (b && m && picks > 0 && r.winRate >= 0 && r.winRate <= 1) { const x = (seen[m] ??= {})[b] ??= { won: 0, n: 0 }; x.won += 100 * r.winRate * picks; x.n += picks; }
  }
  const edges = (list) => { const n = list.reduce((s, x) => s + x.n, 0), mid = list.reduce((s, x) => s + x.won, 0) / n; return Object.fromEntries(list.map((x) => [x.b, { edge: x.won / x.n - mid, n: x.n, share: 100 * x.n / n }])); };
  for (const mode of Object.keys(seen)) {
    const a = edges(Object.entries(seen[mode]).map(([b, x]) => ({ b, ...x }))), z = edges(Object.entries(modes[mode] ?? {}).map(([b, x]) => ({ b, won: x.wr * x.games, n: x.games })));
    out[mode] = Object.fromEntries(slugs.filter((b) => a[b] || z[b]).sort().map((b) => {
      let sum = startFrom(a[b]?.share ?? z[b].share) / START_SPREAD, weight = 1 / START_SPREAD;
      for (const x of [a[b], z[b]]) if (x) { const w = 1 / (2500 / x.n + SITES_DIFFER); sum += x.edge * w; weight += w; }
      return [b, +(sum / weight).toFixed(1) + 0];
    }));
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = new URL('../data/stats.json', import.meta.url), copy = new URL('../data/raw/ninja-maps.json', import.meta.url);
  const stats = JSON.parse(await readFile(file, 'utf8')), maps = Object.fromEntries(Object.entries(stats.maps).map(([m, x]) => [m, x.mode]));
  try {
    const age = Date.now() - await stat(copy).then((s) => s.mtimeMs, () => 0);
    let now = Date.now(), text;
    if (age < DAY) { text = await readFile(copy, 'utf8'); now -= age; } // most of a day's free allowance, so never ask twice
    else {
      const res = await fetch(`https://api.brawltime.ninja/v1/stats/brawlers?groupBy=brawler&groupBy=map&groupBy=mode&metric=winRate&metric=picks&type=soloRanked&since=${iso(now - 29 * DAY)}&picksMin=30`, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(60e3) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = await res.text();
      await writeFile(copy, text).catch(() => {});
    }
    const { data, truncated } = JSON.parse(text);
    if (!Array.isArray(data) || truncated) throw new Error('the answer is incomplete');
    const scores = mapScores(data, maps, Object.keys(stats.overall)), full = Object.values(scores).filter((x) => Object.keys(x).length >= 80).length;
    if (full < 0.7 * Object.keys(maps).length) throw new Error(`only ${full} maps have enough brawlers`);
    stats.here = { since: iso(now - 29 * DAY), from: NINJA, modes: modeScores(data, maps, Object.keys(stats.overall), stats.modes), maps: scores };
    await writeFile(file, JSON.stringify(stats));
    console.log(`Map scores for ${Object.keys(scores).length} maps, ${Object.values(scores).reduce((n, x) => n + Object.keys(x).length, 0)} in all`);
  } catch (e) { console.log(`Map scores stay as they were: ${e.message}`); }
}
