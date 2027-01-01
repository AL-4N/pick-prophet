// How much better or worse A does with B on the other team, in win-rate points.
// Real numbers where they exist; otherwise a table filled in by scripts/evaluate.mjs.
import { stats, traits, model } from './data.mjs';

const pos = (x) => Math.max(0, x);

// One-directional "why A beats B" signals, used by the model and to word the reasons.
const SIGNALS = {
  shred:   (a, b) => a.shred * pos(b.tank - 2) / 5,
  outrange:(a, b) => pos(a.range - b.range) * (5 - b.mob) / 10,
  dive:    (a, b) => pos(a.mob - 2) * pos(4 - b.tank) * (5 - b.cc) / 10,
  peel:    (a, b) => a.cc * pos(b.mob - 1) / 5,
  stall:   (a, b) => a.cc * pos(b.tank - 3) / 5,
  lob:     (a, b) => a.lob * pos(4 - b.mob) / 10,
  zone:    (a, b) => a.area * pos(3 - b.range) / 5,
  swarm:   (a, b) => a.summon * pos(4 - b.area) / 10,
  bulk:    (a, b) => pos(a.tank - 3) * pos(3 - b.shred),
  scout:   (a, b) => a.vision * pos(b.mob - 2) / 5,
};
export const FEATURES = Object.keys(SIGNALS);
export const features = (a, b) => FEATURES.map((k) => SIGNALS[k](traits[a], traits[b]) - SIGNALS[k](traits[b], traits[a]));

export const REASON = {
  shred: (a, b) => `${a}'s close-range damage melts ${b}`,
  outrange: (a, b) => `${a} outranges ${b}`,
  dive: (a, b) => `${a} can jump on ${b}, who has little to stop it`,
  peel: (a, b) => `${a}'s stuns, slows or pushes stop ${b} getting in`,
  stall: (a, b) => `${a} can hold ${b} off with crowd control`,
  lob: (a, b) => `${a} hits ${b} from behind walls`,
  zone: (a, b) => `${a}'s area damage keeps ${b} away`,
  swarm: (a, b) => `${a}'s spawns distract ${b}`,
  bulk: (a, b) => `${b} struggles to kill ${a}`,
  scout: (a, b) => `${a} reveals ${b}'s ambushes`,
};

const SHRINK = 800; // battles before a matchup number counts for half
export function realMatchup(a, b) {
  const seen = [];
  const add = (o, sign) => o && seen.push({ d: sign * o.d * o.games / (o.games + SHRINK), games: o.games });
  const A = stats.brawlers[a], B = stats.brawlers[b];
  add(A?.strong[b] ?? A?.weak[b], 1);
  add(B?.strong[a] ?? B?.weak[a], -1);
  if (!seen.length) return null;
  return { d: seen.reduce((s, x) => s + x.d, 0) / seen.length, games: Math.max(...seen.map((x) => x.games)) };
}

// A pair missing from A's lists cannot be more extreme than the 5th entry on them.
function bounds(a) {
  const B = stats.brawlers[a];
  const s = Object.values(B?.strong ?? {}).map((x) => x.d), w = Object.values(B?.weak ?? {}).map((x) => x.d);
  return [w.length >= 5 ? Math.max(...w) : -5, s.length >= 5 ? Math.min(...s) : 5];
}

// The clearest kit reason why the winner wins, or null if the ratings don't show one.
function reasonFor(winner, loser) {
  let best = null, top = 0.35;
  for (const k of EXPLAIN) {
    const v = SIGNALS[k](traits[winner], traits[loser]) - SIGNALS[k](traits[loser], traits[winner]);
    if (v / TYPICAL[k] > top) { top = v / TYPICAL[k]; best = k; }
  }
  return best;
}
const EXPLAIN = ['shred', 'outrange', 'dive', 'peel', 'stall', 'lob', 'swarm', 'bulk', 'zone'];
const TYPICAL = { shred: 3, outrange: 1.5, dive: 3, peel: 3, stall: 2, lob: 1.5, swarm: 1.5, bulk: 3, zone: 2 };

export function guessMatchup(a, b) {
  const t = model?.table;
  const raw = t?.[a]?.[b] ?? (t?.[b]?.[a] !== undefined ? -t[b][a] : 0);
  const [loA, hiA] = bounds(a), [loB, hiB] = bounds(b);
  return Math.min(hiA, -loB, Math.max(loA, -hiB, raw * (model?.scale ?? 0.5)));
}

const memo = new Map();
export function matchup(a, b) {
  let row = memo.get(a);
  if (!row) memo.set(a, row = new Map());
  let m = row.get(b);
  if (!m) {
    const r = a === b ? null : realMatchup(a, b);
    m = r ? { d: r.d, games: r.games, real: true } : { d: a === b ? 0 : guessMatchup(a, b), real: false };
    m.why = m.d === 0 ? null : m.d > 0 ? reasonFor(a, b) : reasonFor(b, a);
    row.set(b, m);
  }
  return m;
}
