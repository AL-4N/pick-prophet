import { brawlers, stats, pretty } from './data.mjs';

const norm = (s) => s.toLowerCase().replace(/&|\band\b/g, '').replace(/[^a-z0-9]/g, '');
const ALIAS = {
  tf: 'thunder-frogs', frogs: 'thunder-frogs', primo: 'el-primo', ep: 'el-primo', dyna: 'dynamike', mike: 'dynamike', cord: 'cordelius',
  mrp: 'mr-p', rt: 'r-t', '8bit': '8-bit', larry: 'larry-lawrie', lawrie: 'larry-lawrie', ll: 'larry-lawrie', jae: 'jae-yong', jy: 'jae-yong',
  nova: 'starr-nova', sn: 'starr-nova', mel: 'melodie', chest: 'chester', col: 'colette', shell: 'shelly',
};
// Exact name, then nickname, then start of name, then a small typo, also in a name you haven't finished typing. Ambiguous input returns the options.
export function find(input, slugs, aliases = {}) {
  const q = norm(input);
  if (!q) return { options: [] };
  const exact = slugs.find((s) => norm(s) === q);
  if (exact) return { slug: exact };
  if (aliases[q]) return { slug: aliases[q] };
  const starts = slugs.filter((s) => norm(s).startsWith(q));
  if (starts.length === 1) return { slug: starts[0] };
  if (starts.length) return { options: starts };
  const inside = slugs.filter((s) => norm(s).includes(q));
  if (inside.length === 1 && q.length >= 3) return { slug: inside[0] };
  const close = slugs.filter((s) => distance(norm(s), q) <= (q.length > 5 ? 2 : 1));
  if (close.length === 1) return { slug: close[0] };
  if (!close.length && !inside.length && q.length >= 4) {
    const begun = slugs.filter((s) => [-1, 0, 1].some((n) => distance(norm(s).slice(0, q.length + n), q) <= 1));
    return begun.length === 1 ? { slug: begun[0] } : { options: begun };
  }
  return { options: inside.length ? inside : close };
}
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); // two letters swapped is one typo
  }
  return d[a.length][b.length];
}
export const findBrawler = (s) => find(s, brawlers, ALIAS);
// "edgar, nori, chuck" in one go. Names it can't place come back as typed.
export function findSeveral(text, free) {
  const found = [], unknown = [];
  for (const part of text.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const hit = findBrawler(part).slug;
    if (!hit || !free.includes(hit)) unknown.push(part); else if (!found.includes(hit)) found.push(hit);
  }
  return { found, unknown };
}
export const findMap = (s) => find(s, Object.keys(stats.maps));
export const ask = (r, input) => r.options?.length ? `"${input}" could be ${r.options.slice(0, 6).map(pretty).join(', ')}` : `Don't know "${input}"`;
