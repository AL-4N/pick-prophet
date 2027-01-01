// Picks for a team of people you know. Everyone brings their own brawlers and how well they play them, so each pick also says who should take it.
import { rankAll, scorePick, turn } from './engine.mjs';

export const CREW = 3;
// For a team-mate whose account you don't have.
export const STRANGER = { id: 'other', who: 'your team-mate', owned: null, me: null };

// person: { id, who (null for you), owned: Set or null for everyone, me: points per brawler or null }
const can = (p, slug) => !p.owned || p.owned.has(slug);
export function bestFor(slug, people) {
  return people.filter((p) => can(p, slug)).sort((a, b) => (b.me?.[slug]?.value ?? 0) - (a.me?.[slug]?.value ?? 0))[0] ?? null;
}
// Several people as if they were one account: every brawler any of them has, counted for whoever plays it best.
export function blend(people, slugs) {
  const owned = people.some((p) => !p.owned) ? null : new Set(people.flatMap((p) => [...p.owned])), me = {};
  for (const slug of slugs) {
    const p = bestFor(slug, people);
    if (p) me[slug] = { value: 0, notes: [], practised: false, blank: !p.me?.[slug], ...p.me?.[slug], by: p.id, who: p.who };
  }
  return { owned, me };
}
// Two picks in a row, by two different people. Two brawlers that only one of them can play is not a pair.
export function bestPair(state, first, second, count = 10) {
  const bare = { ...state, owned: null, me: null, seat: null }, { enemyLeft, mine, streak } = turn(state);
  if (!mine || streak !== 2) return null;
  const list = new Map([...first, ...second].map((p) => [p.id, rankAll({ ...bare, owned: p.owned, me: p.me }, true).slice(0, count)])), seen = new Map();
  let best = null;
  for (const p of first) for (const a of list.get(p.id)) for (const q of second) {
    if (p.id === q.id) continue;
    for (const b of list.get(q.id)) {
      if (a.slug === b.slug) continue;
      const key = `${a.slug}|${b.slug}`;
      if (!seen.has(key)) seen.set(key, scorePick(b.slug, { ...bare, allies: [...state.allies, a.slug] }, { enemyLeft, mine: false }).total);
      const total = a.total + seen.get(key) + (q.me?.[b.slug]?.value ?? 0);
      if (!best || total > best.total + 1e-9) best = { picks: [a.slug, b.slug], by: [p, q], total };
    }
  }
  return best;
}
