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
export const average = (lists, slugs) => Object.fromEntries(slugs.map((s) => [s, lists.map((l) => l[s]).filter(Boolean)])
  .filter(([, p]) => p.length >= 2).map(([s, p]) => [s, +(p.reduce((a, b) => a + b, 0) / p.length).toFixed(2)]));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = new URL('../data/stats.json', import.meta.url), stats = JSON.parse(await readFile(file, 'utf8')), slugs = Object.keys(stats.overall);
  const good = [];
  for (const site of SITES) {
    try {
      const copy = site.saved && new URL(`../data/raw/${site.saved}`, import.meta.url);
      let now = Date.now(), page = copy && await readFile(copy, 'utf8').catch(() => null);
      if (page) now = (await stat(copy)).mtimeMs;
      if (!page) {
        const res = await fetch(site.url, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(30e3) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        page = await res.text();
      }
      const list = match(site.read(page), slugs);
      if (!usable(list, slugs)) throw new Error(`read only ${Object.keys(list).length} brawlers properly`);
      const since = site.since(page, now);
      if (!recent(since, Date.now())) throw new Error(since ? `its games go back to ${since}` : "it doesn't say which days it covers");
      good.push({ site, list, since }); console.log(`${site.name}: ${Object.keys(list).length} brawlers, games since ${since}`);
    } catch (e) { console.log(`${site.name}: left out, ${e.message}`); }
  }
  if (good.length < 3) console.log('Fewer than three lists, so the last average stays.');
  else {
    stats.lists = { at: new Date().toISOString(), since: good.map((g) => g.since).sort()[0], from: good.map(({ site }) => ({ name: site.name, url: site.url })), points: average(good.map((g) => g.list), slugs) };
    await writeFile(file, JSON.stringify(stats));
    console.log(`Averaged ${good.length} tier lists for ${Object.keys(stats.lists.points).length} brawlers`);
  }
}
