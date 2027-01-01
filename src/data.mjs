import { load } from './load.mjs';

function tsv(file) {
  const lines = load(file).split('\n').filter(Boolean);
  const head = lines.filter((l) => l.startsWith('# slug')).at(-1).slice(2).split('\t');
  const rows = {};
  for (const l of lines) {
    if (l.startsWith('#')) continue;
    const r = Object.fromEntries(l.split('\t').map((v, i) => [head[i], /^\d+$/.test(v) ? +v : v]));
    rows[r.slug] = r;
  }
  return rows;
}

export const stats = JSON.parse(load('stats.json'));
export const traits = tsv('traits.tsv');
export const mapTraits = tsv('maps.tsv');

// Maps that left Ranked. Old drafts and links on them still open, scored from the mode's win rates.
export const pastMaps = Object.keys(stats.past ?? {}).filter((m) => !stats.maps[m]);
const former = Object.fromEntries(pastMaps.map((m) => [m, { mode: stats.past[m], battles: 0, top: {}, trios: [], duels: [] }]));
export const mapInfo = (slug) => stats.maps[slug] ?? former[slug];

const KEYS = ['range', 'tank', 'shred', 'mob', 'lob', 'brk', 'cc', 'area', 'heal', 'vision', 'summon'];
const mean = (rows, k, other) => (rows.length ? rows.reduce((s, r) => s + r[k], 0) / rows.length : other);
// New brawlers and maps work before anyone rates them by hand: they get the average of their class or mode. A row in the file wins.
export function rateNew(traits, mapTraits, unrated, modes) {
  const rated = Object.values(traits), layouts = Object.values(mapTraits);
  for (const [slug, role] of Object.entries(unrated)) {
    const like = rated.filter((r) => r.role === role);
    traits[slug] ??= { slug, role, ...Object.fromEntries(KEYS.map((k) => [k, mean(like, k, 2)])), conf: 0 };
  }
  for (const [slug, mode] of Object.entries(modes)) {
    const like = layouts.filter((r) => modes[r.slug] === mode);
    mapTraits[slug] ??= { slug, ...Object.fromEntries(['open', 'wall', 'bush'].map((k) => [k, mean(like, k, 3)])), tip: '' };
  }
}
rateNew(traits, mapTraits, stats.unrated ?? {}, { ...stats.past, ...Object.fromEntries(Object.entries(stats.maps).map(([m, x]) => [m, x.mode])) });
export const model = JSON.parse(load('model.json') ?? 'null');

const SPECIAL = { 'mr-p': 'Mr. P', 'r-t': 'R-T', '8-bit': '8-Bit', 'larry-lawrie': 'Larry & Lawrie', 'jae-yong': 'Jae-Yong', 'belles-rock': "Belle's Rock" };
const LOWER = new Set(['in', 'the', 'of']);
export const pretty = (slug) => SPECIAL[slug] ?? stats.names?.[slug]
  ?? slug.split('-').map((w, i) => (i && LOWER.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ');

export const brawlers = Object.keys(traits);
