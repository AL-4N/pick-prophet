// One file with everything this browser remembers, so it can move to another phone or computer.
import { clean } from './history.mjs';
import { cleanFriends } from './people.mjs';

// Your own notes, one per map. Empty ones are dropped.
export const NOTE = 300;
export const cleanNotes = (x, maps) => Object.fromEntries(Object.entries(x && typeof x === 'object' && !Array.isArray(x) ? x : {}).filter(([m, t]) => maps.includes(m) && typeof t === 'string' && t.trim()).map(([m, t]) => [m, t.slice(0, NOTE)]));

export const pack = (d) => JSON.stringify({ app: 'pick-prophet', version: 1, saved: new Date().toISOString(), ...d });

// The file could be anything, so every part goes through the same checks as browser storage. Returns null if it isn't ours.
export function unpack(text, known, { cleanAccount, cleanBattles }) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (d?.app !== 'pick-prophet' || d.version !== 1) return null;
  const account = cleanAccount(d.account);
  return {
    rank: known.ranks.includes(d.rank) ? d.rank : '',
    owned: (Array.isArray(d.owned) ? d.owned : []).filter((b) => known.brawlers.includes(b)),
    history: clean(d.history, known), account, battles: account ? cleanBattles(d.battles) : [],
    view: d.view === 'all' ? 'all' : 'me', // picks for your account, or in general
    favs: Array.isArray(d.favs) ? d.favs.filter((b) => known.brawlers.includes(b)) : null, // null: saved before favourites existed
    friends: cleanFriends(d.friends, known, { cleanAccount, cleanBattles }, account?.tag),
    notes: cleanNotes(d.notes, known.maps),
    since: Number.isFinite(d.since) ? d.since : 0,
  };
}
// Keeps drafts from both sides. If one has a result and the other doesn't, the result wins.
export function join(here, there) {
  const all = new Map(here.map((x) => [x.id, x]));
  for (const x of there) if (!all.get(x.id)?.result) all.set(x.id, x);
  return [...all.values()].sort((a, b) => b.at - a.at);
}
