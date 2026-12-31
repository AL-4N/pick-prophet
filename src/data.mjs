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
// A map new to the pool still works, just without layout bonuses, until it gets a row in maps.tsv.
for (const m of Object.keys(stats.maps)) mapTraits[m] ??= { slug: m, open: 3, wall: 3, bush: 3, tip: '' };
export const model = JSON.parse(load('model.json') ?? 'null');

const SPECIAL = { 'mr-p': 'Mr. P', 'r-t': 'R-T', '8-bit': '8-Bit', 'larry-lawrie': 'Larry & Lawrie', 'jae-yong': 'Jae-Yong', 'belles-rock': "Belle's Rock" };
const LOWER = new Set(['in', 'the', 'of']);
export const pretty = (slug) => SPECIAL[slug]
  ?? slug.split('-').map((w, i) => (i && LOWER.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ');

export const brawlers = Object.keys(traits);
