// Averages other sites' Ranked tier lists into data/stats.json. Loads one page from each, and keeps only the average.
// A list only counts if it's built on measured Ranked games, the site's rules allow it, and the page says which days it covers.
import { readFile, writeFile, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const POINTS = { 'S+': 5, S: 5, A: 4, B: 3, C: 2, D: 1, E: 1, F: 1 };
const plain = (s) => s.toLowerCase().replace(/&amp;|&|and/g, '').replace(/[^a-z0-9]/g, '');
const all = (re, s) => [...s.matchAll(re)];

// The first day a list covers, as 2026-12-02, or null if the page doesn't say.
const DAY = 864e5, MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const back = (days, now) => (days ? iso(now - days * DAY) : null);
function dayMonth(day, month, now) {
  const m = MONTHS.indexOf(month); if (m < 0) return null;
  const t = Date.UTC(new Date(now).getUTCFullYear(), m, +day);
  return iso(t > now + DAY ? Date.UTC(new Date(now).getUTCFullYear() - 1, m, +day) : t);
}
export const MAX_DAYS = 31; // older games come from before balance changes and new brawlers settled
export const recent = (since, now) => Boolean(since) && (Date.parse(iso(now)) - Date.parse(since)) / DAY <= MAX_DAYS;

// "read" turns a page into [name, letter] pairs, "since" finds the first day it covers.
export const SITES = [
  { name: 'BrawlZone', url: 'https://brawlzone.net/tier-list/ranked', saved: 'tier-list__ranked.html',
    since: (t, now) => back(+/Ranked battles over the last (\d+)d/.exec(t)?.[1], now),
    read: (t) => all(/"href":"\/brawlers\/([^"]+)"[^{}]*?"tier":"([SABCDEF]\+?)"/g, all(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g, t).map((m) => m[1]).join('').replaceAll('\\"', '"')).map((m) => [m[1], m[2]]) },
  { name: 'BrawlLab', url: 'https://brawllab.gg/meta',
    since: (t, now) => back(+/matches on \d+ maps from the last (\d+) days/.exec(t)?.[1], now),
    read: (t) => all(/<h\d[^>]*>([SABCD]) tier \(\d+\)<\/h\d>([\s\S]*?)(?=<h\d)/g, t).flatMap(([, tier, part]) => all(/href="\/brawlers\/([^"]+)"/g, part).map((m) => [m[1], tier])) },
  { name: 'DraftMeta', url: 'https://draftmeta.com/games/brawl-stars/tier-list?lvl=all&patch=30d',
    since: (t, now) => { const m = /dm-tlb-chip">(\d{1,2}) ([A-Z][a-z]{2}) – /.exec(t); return m && dayMonth(m[1], m[2], now); },
    read: (t) => t.split('class="dm-tlb-row"').slice(1).flatMap((row) => { const tier = /<span>([SABCDF]\+?)<\/span>/.exec(row)?.[1]; return tier ? all(/dm-tlb-tile" aria-label="([^"]+)"/g, row.split('</ul>')[0]).map((m) => [m[1], tier]) : []; }) },
];

// Matches names to brawlers. Some pages run a few other words into the name, so drop words from the front until it fits.
export function match(pairs, slugs) {
  const known = Object.fromEntries(slugs.map((s) => [plain(s), s])), out = {};
  for (const [name, tier] of pairs) {
    const w = name.split(' ');
    for (let i = 0; i < w.length; i++) { const slug = known[plain(w.slice(i).join(' '))]; if (slug) { out[slug] ??= POINTS[tier]; break; } }
  }
  return out;
}
// A page that changed its looks gives too few names or lumps everyone together. Leave it out rather than guess.
export function usable(list, slugs) {
  const points = Object.values(list), count = (n) => points.filter((p) => p === n).length;
  return points.length >= 0.85 * slugs.length && count(5) >= 1 && count(5) <= 0.35 * slugs.length && new Set(points).size >= 4;
}
// Lists with a weight each. Anyone on fewer than two weights' worth of lists is left out.
export const average = (lists, slugs) => Object.fromEntries(slugs.map((s) => [s, lists.filter(([l]) => l?.[s])])
  .filter(([, x]) => x.reduce((n, [, w]) => n + w, 0) >= 2)
  .map(([s, x]) => [s, x.reduce((n, [l, w]) => n + l[s] * w, 0) / x.reduce((n, [, w]) => n + w, 0)]));

// Brawl Time Ninja, through its free public API (https://brawltime.ninja/developers). It asks for a link back, and doesn't allow
// reading its pages. It counts twice: it is the biggest and longest-running source, and the only one that splits every rank.
export const NINJA = { name: 'Brawl Time Ninja', url: 'https://brawltime.ninja/tier-list/ranked', weight: 2 };
const RANK = { diamond: [1, 12], mythic: [13, 15], legendary: [16, 18], masters: [19, 22] }; // the API's rank numbers
const ENOUGH = 500; // picks
// How many brawlers the other lists put in each tier on average, from the top: 10% in S, 18% in A, 26% in B, 25% in C.
const SIZES = [[0, 5.5], [0.10, 4.5], [0.28, 3.5], [0.54, 2.5], [0.79, 1.5], [1, 0.5]];
export function pointsAt(place) { // 0 is the very best, 1 the worst
  const i = Math.max(1, SIZES.findIndex(([p]) => p >= place)), [a, hi] = SIZES[i - 1], [b, lo] = SIZES[i];
  return Math.min(5, Math.max(1, hi - (hi - lo) * (place - a) / (b - a)));
}
export function ninjaList(rows, slugs, [from, to] = [1, 22]) {
  const known = Object.fromEntries(slugs.map((s) => [plain(s), s])), sum = {};
  for (const r of rows) {
    const slug = known[plain(String(r.brawler))], n = Number(r.rankedRank);
    if (!slug || !(n >= from && n <= to) || !(r.picks > 0) || !(r.winRate >= 0 && r.winRate <= 1)) continue;
    const x = sum[slug] ??= { won: 0, picks: 0 }; x.won += r.winRate * r.picks; x.picks += r.picks;
  }
  const order = Object.entries(sum).filter(([, x]) => x.picks >= ENOUGH).sort((a, b) => b[1].won / b[1].picks - a[1].won / a[1].picks);
  return Object.fromEntries(order.map(([slug], i) => [slug, pointsAt((i + 0.5) / order.length)]));
}
// Win rates miss brawlers that rarely get through the bans. The steps are the ones BrawlZone uses for its ban tiers.
export const banBonus = (ban) => (ban >= 40 ? 1 : ban >= 20 ? 0.5 : 0);
// Half from everyone in Ranked and half from one rank. Without a rank chosen that's Masters and Pro, because
// beating weaker teams is not the same as being strong.
export const blend = (all, rank, bans) => Object.fromEntries(Object.keys(all).map((s) => [s, +Math.min(5, (all[s] + (rank[s] ?? all[s])) / 2 + banBonus(bans[s]?.ban ?? 0)).toFixed(2)]));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = new URL('../data/stats.json', import.meta.url), stats = JSON.parse(await readFile(file, 'utf8')), slugs = Object.keys(stats.overall);
  const raw = (name) => new URL(`../data/raw/${name}`, import.meta.url), ask = async (url) => {
    const res = await fetch(url, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(40e3) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  };
  const good = [], byRank = Object.fromEntries(Object.keys(RANK).map((r) => [r, []]));
  const attempt = async (name, work) => { try { const x = await work(); good.push(x); console.log(`${name}: ${Object.keys(x.list).length} brawlers, games since ${x.since}`); } catch (e) { console.log(`${name}: left out, ${e.message}`); } };
  for (const site of SITES) await attempt(site.name, async () => {
    const copy = site.saved && raw(site.saved);
    let now = Date.now(), page = copy && await readFile(copy, 'utf8').catch(() => null);
    if (page) now = (await stat(copy)).mtimeMs; else page = await (await ask(site.url)).text();
    const list = match(site.read(page), slugs), since = site.since(page, now);
    if (!usable(list, slugs)) throw new Error(`read only ${Object.keys(list).length} brawlers properly`);
    if (!recent(since, Date.now())) throw new Error(since ? `its games go back to ${since}` : "it doesn't say which days it covers");
    return { name: site.name, url: site.url, list, since, weight: 1 };
  });
  for (const r of Object.keys(RANK)) { // BrawlZone also has a list for each rank
    const list = match(SITES[0].read(await readFile(raw(`tier-list__ranked__rank__${r}.html`), 'utf8').catch(() => '')), slugs);
    if (good.some((g) => g.name === 'BrawlZone') && usable(list, slugs)) byRank[r].push([list, 1]);
  }
  await attempt(NINJA.name, async () => {
    const until = iso(Date.now()), since = iso(Date.now() - 29 * DAY); // one small request a day, well inside what's allowed without a key
    const { data, truncated } = await (await ask(`https://api.brawltime.ninja/v1/stats/brawlers?groupBy=brawler&groupBy=rankedRank&metric=winRate&metric=picks&type=soloRanked&since=${since}&until=${until}`)).json();
    if (!Array.isArray(data) || truncated) throw new Error('the answer is incomplete');
    const list = ninjaList(data, slugs);
    if (!(Object.keys(list).length >= 0.85 * slugs.length)) throw new Error(`only ${Object.keys(list).length} brawlers`);
    for (const r of Object.keys(RANK)) { const l = ninjaList(data, slugs, RANK[r]); if (Object.keys(l).length >= 0.7 * slugs.length) byRank[r].push([l, NINJA.weight]); }
    return { ...NINJA, list, since };
  });
  if (good.length < 3 || !good.some((g) => g.weight > 1)) console.log('Not enough lists, so the last average stays.');
  else {
    const all = average(good.map((g) => [g.list, g.weight]), slugs), ranks = Object.fromEntries(Object.keys(RANK).map((r) => [r, blend(all, average(byRank[r], slugs), stats.ranks[r])]));
    stats.lists = { at: new Date().toISOString(), since: good.map((g) => g.since).sort()[0], from: good.map(({ name, url, weight }) => ({ name, url, weight })), points: blend(all, average(byRank.masters, slugs), stats.overall), ranks };
    await writeFile(file, JSON.stringify(stats));
    console.log(`Averaged ${good.length} tier lists for ${Object.keys(stats.lists.points).length} brawlers`);
  }
}
