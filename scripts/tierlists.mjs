// Averages other sites' Ranked tier lists into data/stats.json. Loads one page from each, and keeps only the average.
// Only lists built on measured Ranked games are used, and only from sites whose rules allow it.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const POINTS = { 'S+': 5, S: 5, A: 4, B: 3, C: 2, D: 1, E: 1, F: 1 };
const plain = (s) => s.toLowerCase().replace(/&amp;|&|and/g, '').replace(/[^a-z0-9]/g, '');
const all = (re, s) => [...s.matchAll(re)];
const words = (html) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

// Each reader turns a page into [name, letter] pairs.
export const SITES = [
  { name: 'BrawlZone', url: 'https://brawlzone.net/tier-list/ranked', saved: 'tier-list__ranked.html',
    read: (t) => all(/"href":"\/brawlers\/([^"]+)"[^{}]*?"tier":"([SABCDEF]\+?)"/g, all(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g, t).map((m) => m[1]).join('').replaceAll('\\"', '"')).map((m) => [m[1], m[2]]) },
  { name: 'BrawlLab', url: 'https://brawllab.gg/meta',
    read: (t) => all(/<h\d[^>]*>([SABCD]) tier \(\d+\)<\/h\d>([\s\S]*?)(?=<h\d)/g, t).flatMap(([, tier, part]) => all(/href="\/brawlers\/([^"]+)"/g, part).map((m) => [m[1], tier])) },
  { name: 'DraftMeta', url: 'https://draftmeta.com/games/brawl-stars/tier-list',
    read: (t) => t.split('class="dm-tlb-row"').slice(1).flatMap((row) => { const tier = /<span>([SABCDF]\+?)<\/span>/.exec(row)?.[1]; return tier ? all(/dm-tlb-tile" aria-label="([^"]+)"/g, row.split('</ul>')[0]).map((m) => [m[1], tier]) : []; }) },
  { name: 'BrawlMetrics', url: 'https://brawlmetrics.gg/tier-list/ranked',
    read: (t) => t.split('<div class="tb-row ').slice(1).flatMap((row) => { const tier = /tb-lab-code">([SABCDF]\+?)</.exec(row)?.[1]; return tier ? all(/class="tb-cell"[^>]*href="\/brawlers\/([^"]+)"/g, row).map((m) => [m[1], tier]) : []; }) },
  { name: 'tierlist.gg', url: 'https://tierlist.gg/brawl-stars',
    read: (t) => all(/([A-Z0-9][\w.&' -]{1,40}?) [\d.]+% ?, \d+(?:st|nd|rd|th) of \d+ Tier ([SABCD])\b/g, words(t)).map((m) => [m[1], m[2]]) },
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
      let page = site.saved && await readFile(new URL(`../data/raw/${site.saved}`, import.meta.url), 'utf8').catch(() => null);
      if (!page) {
        const res = await fetch(site.url, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(30e3) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        page = await res.text();
      }
      const list = match(site.read(page), slugs);
      if (!usable(list, slugs)) throw new Error(`read only ${Object.keys(list).length} brawlers properly`);
      good.push({ site, list }); console.log(`${site.name}: ${Object.keys(list).length} brawlers`);
    } catch (e) { console.log(`${site.name}: left out, ${e.message}`); }
  }
  if (good.length < 3) console.log('Fewer than three lists, so the last average stays.');
  else {
    stats.lists = { at: new Date().toISOString(), from: good.map(({ site }) => ({ name: site.name, url: site.url })), points: average(good.map((g) => g.list), slugs) };
    await writeFile(file, JSON.stringify(stats));
    console.log(`Averaged ${good.length} tier lists for ${Object.keys(stats.lists.points).length} brawlers`);
  }
}
