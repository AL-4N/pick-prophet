// Turns the saved pages into data/stats.json. Fails loudly if a page stops looking the way it should.
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { RANKS, text, readPool, readIndex, readCounters, readBuild } from './pages.mjs';

const RAW = new URL('../data/raw/', import.meta.url);
const read = (n) => readFile(new URL(n, RAW), 'utf8').catch(() => '');
const num = (s) => Number(String(s).replaceAll(',', '').replace('−', '-').replace(/[+%\s]/g, ''));

function tierList(html) {
  const s = [...html.matchAll(/self\.__next_f\.push\(\[1,"([\s\S]*?)"\]\)/g)].map((m) => m[1]).join('').replaceAll('\\"', '"');
  const out = {};
  const re = /\{"id":(\d+),"name":"([^"]+)","href":"\/brawlers\/([^"]+)"[^{}]*?"score":([\d.]+),"winRate":([\d.]+),"pickRate":([\d.eE-]+),"banRate":([\d.eE-]+),"games":(\d+)/g;
  for (const m of s.matchAll(re)) {
    out[m[3]] = { name: m[2], wr: +(m[5] * 100).toFixed(2), pick: +(m[6] * 100).toFixed(3), ban: +(m[7] * 100).toFixed(2), games: +m[8] };
  }
  return out;
}

const warn = [];
const before = JSON.parse(await readFile(new URL('../data/stats.json', import.meta.url), 'utf8').catch(() => '{}'));
const seen = (await stat(new URL('ranked.html', RAW))).mtimeMs; // when the pages were saved, not when this runs
const pool = readPool(await read('ranked.html'), seen), index = readIndex(await read('brawlers.html'));
const MODES = [...new Set(Object.values(pool.maps))];
const stats = { source: 'brawlzone.net (sampled Ranked battles via the official Supercell API)', built: new Date(seen).toISOString().slice(0, 10), season: { ends: pool.ends, maps: pool.size }, overall: {}, modes: {}, ranks: {}, maps: {}, brawlers: {} };

stats.overall = tierList(await read('tier-list__ranked.html'));
if (Object.keys(stats.overall).length < 90) throw new Error('overall ranked list did not parse');
for (const m of MODES) {
  stats.modes[m] = tierList(await read(`tier-list__ranked__${m}.html`));
  if (Object.keys(stats.modes[m]).length < 60) warn.push(`mode ${m}: only ${Object.keys(stats.modes[m]).length} brawlers`);
}
for (const r of RANKS) {
  stats.ranks[r] = tierList(await read(`tier-list__ranked__rank__${r}.html`));
  if (Object.keys(stats.ranks[r]).length < 60) warn.push(`rank ${r}: only ${Object.keys(stats.ranks[r]).length} brawlers`);
}

// How a rank's results differ from mode to mode, beyond what the mode and the rank already say on their own. Few games are mostly luck,
// so first measure how much of the spread is real for each rank, then pull every number in by that much.
const centred = (list) => { const x = Object.values(list), n = x.reduce((s, b) => s + b.games, 0), mid = x.reduce((s, b) => s + b.games * b.wr, 0) / n; return (b) => list[b].wr - mid; };
stats.rankModes = {};
for (const r of RANKS) {
  const rows = [];
  for (const m of MODES) {
    const list = tierList(await read(`tier-list__ranked__rank__${r}__${m}.html`)), parts = [stats.modes[m], stats.ranks[r], stats.overall];
    if (Object.keys(list).length < 60) { warn.push(`rank ${r}, ${m}: only ${Object.keys(list).length} brawlers`); continue; }
    const [own, mode, rank, all] = [list, ...parts].map(centred);
    for (const [b, x] of Object.entries(list)) if (parts.every((p) => p[b])) rows.push({ m, b, games: x.games, extra: own(b) - (mode(b) + rank(b) - all(b)) });
  }
  const big = rows.filter((x) => x.games >= 300), weigh = (f) => big.reduce((s, x) => s + Math.sqrt(x.games) * f(x), 0) / big.reduce((s, x) => s + Math.sqrt(x.games), 0);
  const real = big.length ? weigh((x) => x.extra ** 2) - weigh((x) => 2500 / x.games) : 0; // 2500 / games is the spread luck alone gives a win rate
  if (real <= 0) continue;
  for (const x of rows) { const d = +(x.extra * x.games / (x.games + 2500 / real)).toFixed(1); if (d) ((stats.rankModes[r] ??= {})[x.m] ??= {})[x.b] = d; }
}

const files = await readdir(RAW);
const nameToSlug = {};
for (const [slug, b] of Object.entries(stats.overall)) nameToSlug[b.name.toLowerCase()] = slug;
for (const [slug, b] of Object.entries(index)) nameToSlug[b.name.toLowerCase()] ??= slug;
nameToSlug['larry & lawrie'] = 'larry-lawrie';
const slugOf = (n) => nameToSlug[n.toLowerCase().trim()];

const pages = new Set(Object.entries(pool.maps).map(([slug, mode]) => `maps__${mode}__${slug}.html`));
for (const f of files.filter((f) => pages.has(f))) {
  const [, mode, slug] = f.replace('.html', '').split('__');
  const t = text(await read(f));
  const top = {};
  for (const m of t.matchAll(/(?:^|\n)(\d+) (.+?) ([\d,]+) decided battles · ([\d.]+)% raw\s+([\d.]+)%/g)) {
    const s = slugOf(m[2]);
    if (s) top[s] = { wr: num(m[5]), games: num(m[3]) }; else warn.push(`${f}: unknown "${m[2]}"`);
  }
  const trios = [];
  for (const m of t.matchAll(/(?:^|\n)(?:\d )?([^\n·]+?) · ([^\n·]+?) · ([^\n·]+?) (\d[\d,]*) games · (\d+) players\s+([\d.]+)%/g)) {
    const team = [m[1], m[2], m[3]].map(slugOf);
    if (team.every(Boolean)) trios.push({ team, games: num(m[4]), wr: num(m[6]) });
  }
  const duels = [];
  for (const m of t.matchAll(/(?:^|\n)(.+?) (beats|loses to) (.+?) (\d[\d,]*) battles here\s+([+−-] ?[\d.]+)/g)) {
    const a = slugOf(m[1]), b = slugOf(m[3]);
    if (a && b) duels.push({ a, b, games: num(m[4]), d: num(m[5]) });
  }
  const battles = num((t.match(/From ([\d,]+) sampled Ranked battles/) || [, '0'])[1]);
  stats.maps[slug] = { mode, battles, top, trios, duels };
  if (Object.keys(top).length < 5) warn.push(`map ${slug}: only ${Object.keys(top).length} ranked brawlers`);
}

const starts = [];
for (const f of files.filter((f) => /^brawlers__[a-z0-9-]+\.html$/.test(f))) {
  const slug = f.replace('brawlers__', '').replace('.html', '');
  if (!stats.overall[slug] && !index[slug]) continue;
  const html = await read(f), t = text(html), build = readBuild(html);
  if (build) (stats.builds ??= {})[slug] = build; else warn.push(`${slug}: no build found`);
  const part = (from, to) => t.split(from)[1]?.split(to)[0] ?? '';
  const block = part('\nStrong against\n', '\nPercentage points above or below'); // counts trophy games too, so only used for team-mates
  const grab = (s) => {
    const o = {};
    for (const m of s.matchAll(/(.+?) ([\d,]+) battles\s+([+−-] ?[\d.]+)/g)) {
      const b = slugOf(m[1]);
      if (b) o[b] = { d: num(m[3]), games: num(m[2]) }; else warn.push(`${slug}: unknown "${m[1]}"`);
    }
    return o;
  };
  const strong = {}, weak = {}, page = readCounters(await read(`brawlers__${slug}__counters.html`), seen);
  if (page.list.length && !page.since) throw new Error(`${slug}: the counter page no longer says which days it covers`);
  if (page.since) starts.push(page.since);
  const sure = (x) => Math.abs(x.edge) * x.games / (x.games + 800); // a big edge over few games ranks lower
  for (const x of page.list.sort((a, b) => sure(b) - sure(a))) {
    const b = slugOf(x.name);
    if (b && b !== slug && x.edge) (x.edge > 0 ? strong : weak)[b] = { d: x.edge, games: x.games }; else if (!b) warn.push(`${slug}: unknown "${x.name}"`);
  }
  const mates = grab(block.split('Best team-mates')[1] ?? '');
  stats.brawlers[slug] = { strong, weak, mates };
  if (Object.keys(strong).length + Object.keys(weak).length < 6) warn.push(`${slug}: few matchups parsed`);
}

stats.counters = { since: starts.sort()[0] ?? null };
for (const b of Object.keys(stats.overall)) stats.brawlers[b] ??= { strong: {}, weak: {}, mates: {} };

const rated = async (f) => new Set((await readFile(new URL(`../data/${f}`, import.meta.url), 'utf8')).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0]));
const knownBrawlers = await rated('traits.tsv'), knownMaps = await rated('maps.tsv');
// Anything new works right away with average ratings. A row by hand makes it better.
stats.unrated = {};
for (const b of new Set([...Object.keys(stats.overall), ...Object.keys(index)])) if (!knownBrawlers.has(b)) {
  stats.unrated[b] = index[b]?.role ?? 'damage';
  warn.push(`NEW BRAWLER ${b}: using average ${stats.unrated[b]} ratings until it has a row in data/traits.tsv`);
}
for (const m of Object.keys(stats.maps)) if (!knownMaps.has(m)) warn.push(`NEW MAP ${m}: using an average layout until it has a row in data/maps.tsv`);
// Maps that left the pool stay on a list with their mode, so old drafts on them still open.
stats.past = { ...before.past, ...Object.fromEntries(Object.entries(before.maps ?? {}).map(([m, x]) => [m, x.mode])) };
for (const m of Object.keys(stats.maps)) delete stats.past[m];
if (before.lists) stats.lists = before.lists; // refreshed by scripts/tierlists.mjs
if (before.here) stats.here = before.here; // refreshed by scripts/mapstats.mjs
stats.names = { ...before.names, ...pool.names };
await writeFile(new URL('ids.json', RAW), JSON.stringify(Object.fromEntries(Object.entries(index).map(([s, b]) => [s, b.id])))); // for the pictures

await writeFile(new URL('../data/stats.json', import.meta.url), JSON.stringify(stats));
const pairs = Object.values(stats.brawlers).reduce((n, b) => n + Object.keys(b.strong).length + Object.keys(b.weak).length, 0);
console.log(`${Object.keys(stats.overall).length} brawlers, ${Object.keys(stats.maps).length} maps, ${pairs} matchup numbers`);
if (warn.length) console.log('WARN\n' + warn.join('\n'));
