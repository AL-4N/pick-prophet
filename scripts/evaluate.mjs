// Fills in matchups nobody published. Learns from the real ones (similar brawlers have similar matchups),
// tests itself on pairs it has not seen, then writes a full table to data/model.json.
import { writeFileSync } from 'node:fs';
import { brawlers, traits } from '../src/data.mjs';
import { realMatchup, features, FEATURES } from '../src/matchups.mjs';

const KEYS = ['range', 'tank', 'shred', 'mob', 'lob', 'brk', 'cc', 'area', 'heal', 'vision', 'summon'];
const WIDTH = 20, SAME = 0.5, LINEAR = 0.1, NOISE = 1; // chosen by 5-fold cross-validation
const FOLDS = 5;

const near = {};
for (const a of brawlers) { near[a] = {}; for (const b of brawlers) near[a][b] = Math.exp(-KEYS.reduce((s, k) => s + (traits[a][k] - traits[b][k]) ** 2, 0) / WIDTH) + (a === b ? SAME : 0); }
const dot = (x, y) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * y[i]; return s; };
const kernel = (p, q) => near[p.a][q.a] * near[p.b][q.b] - near[p.a][q.b] * near[p.b][q.a] + LINEAR * dot(p.x, q.x);

function solve(A, y) { // Cholesky: A is symmetric positive definite
  const n = y.length, L = A.map((r) => Float64Array.from(r)), w = Float64Array.from(y);
  for (let j = 0; j < n; j++) for (let i = j; i < n; i++) {
    let s = L[i][j]; const Li = L[i], Lj = L[j];
    for (let k = 0; k < j; k++) s -= Li[k] * Lj[k];
    L[i][j] = i === j ? Math.sqrt(s) : s / L[j][j];
  }
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) w[i] -= L[i][k] * w[k]; w[i] /= L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) w[i] -= L[k][i] * w[k]; w[i] /= L[i][i]; }
  return w;
}
const fit = (rows) => solve(rows.map((p, i) => rows.map((q, j) => kernel(p, q) + (i === j ? NOISE : 0))), rows.map((r) => r.y));
const predict = (rows, w, p) => { let s = 0; for (let i = 0; i < rows.length; i++) s += w[i] * kernel(p, rows[i]); return s; };

const pairs = [];
for (let i = 0; i < brawlers.length; i++) for (let j = i + 1; j < brawlers.length; j++) {
  const [a, b] = [brawlers[i], brawlers[j]], r = realMatchup(a, b);
  pairs.push({ a, b, x: features(a, b), y: r?.d ?? null });
}
const known = pairs.filter((p) => p.y !== null);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const r of known) r.fold = Math.floor(rnd() * FOLDS);

let hit = 0, sxy = 0, sxx = 0, syy = 0, sure = 0, sureHit = 0;
for (let f = 0; f < FOLDS; f++) {
  const train = known.filter((r) => r.fold !== f), w = fit(train);
  for (const r of known.filter((r) => r.fold === f)) {
    const p = predict(train, w, r), ok = Math.sign(p) === Math.sign(r.y);
    hit += ok; if (Math.abs(p) > 3) { sure++; sureHit += ok; }
    sxy += p * r.y; sxx += p * p; syy += r.y * r.y;
  }
}
const accuracy = hit / known.length;
console.log(`${known.length} of ${pairs.length} matchups have a real number (${(100 * known.length / pairs.length).toFixed(0)}%)`);
console.log(`Model on matchups it hasn't seen: right winner ${(100 * accuracy).toFixed(1)}% (coin flip = 50%), correlation ${(sxy / Math.sqrt(sxx * syy)).toFixed(2)}`);
console.log(`When it is fairly sure (${sure} matchups): ${(100 * sureHit / sure).toFixed(1)}%`);

const w = fit(known), table = {};
for (const p of pairs) if (p.y === null) (table[p.a] ??= {})[p.b] = +predict(known, w, p).toFixed(2);
// Published matchups are each brawler's most extreme ones, so guesses for ordinary pairs are pulled in by half.
writeFileSync(new URL('../data/model.json', import.meta.url), JSON.stringify({ accuracy: +accuracy.toFixed(3), known: known.length, scale: 0.5, table }));
