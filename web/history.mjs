// Finished drafts and how they went. Kept in this browser only.
export const KEEP = 100;
export const CLEAR = 3; // a smaller gap than this counts as "about even"

export function upsert(list, entry) {
  const old = list.find((x) => x.id === entry.id);
  return [{ result: old?.result ?? null, auto: old?.auto ?? false, ...(old?.pub ? { pub: old.pub } : {}), ...entry }, ...list.filter((x) => x.id !== entry.id)].sort((a, b) => b.at - a.at).slice(0, KEEP);
}
export const setResult = (list, id, result) => list.map((x) => (x.id === id ? { ...x, result: x.result === result ? null : result, auto: false } : x));

export function record(list) {
  const count = (f) => { const l = list.filter((x) => x.result && f(x)); const won = l.filter((x) => x.result === 'won').length; return { won, lost: l.length - won, played: l.length }; };
  return { all: count(() => true), ahead: count((x) => x.edge >= CLEAR), behind: count((x) => x.edge <= -CLEAR) };
}

// How today is going, and how many in a row have gone the same way.
export function form(list, now = Date.now()) {
  const done = list.filter((x) => x.result).sort((a, b) => b.at - a.at), day = new Date(now).toDateString();
  const today = done.filter((x) => new Date(x.at).toDateString() === day), won = today.filter((x) => x.result === 'won').length;
  let run = 0;
  while (run < done.length && done[run].result === done[0].result) run++;
  return { won, lost: today.length - won, run, last: done[0]?.result ?? null };
}

// Wins by map, by who you played, and against whom. "me" is only known if you set your pick or connected an account.
export function breakdown(list) {
  const count = (keys) => {
    const t = {};
    for (const x of list) if (x.result) for (const k of keys(x)) { const c = (t[k] ??= { slug: k, won: 0, played: 0 }); c.played++; if (x.result === 'won') c.won++; }
    return Object.values(t);
  };
  const most = (l) => l.sort((a, b) => b.played - a.played || b.won - a.won);
  return {
    maps: most(count((x) => [x.map])), you: most(count((x) => (x.me ? [x.me] : []))),
    tough: count((x) => x.enemies).filter((c) => c.played >= 2 && c.won < c.played / 2).sort((a, b) => (b.played - 2 * b.won) - (a.played - 2 * a.won) || b.played - a.played),
  };
}

// Browser storage can be edited or left over from an old version, so drop anything unusable.
export function clean(list, { maps, brawlers }) {
  const team = (t) => Array.isArray(t) && t.length === 3 && t.every((b) => brawlers.includes(b));
  return (Array.isArray(list) ? list : []).filter((x) => x && typeof x.id === 'string' && maps.includes(x.map) && team(x.allies) && team(x.enemies) && Number.isFinite(x.at) && Number.isFinite(x.edge) && [null, 'won', 'lost'].includes(x.result))
    .map((x) => (x.me === undefined || x.allies.includes(x.me) ? x : { ...x, me: undefined }))
    .map((x) => { // parts that older drafts don't have
      const { bans, rank, pub, ...rest } = x;
      return { ...rest, ...(Array.isArray(bans) && bans.length <= 6 && bans.every((b) => brawlers.includes(b)) ? { bans } : {}), ...(typeof rank === 'string' ? { rank } : {}), ...(typeof pub === 'string' && /^[0-9a-f-]{36}$/.test(pub) ? { pub } : {}) };
    });
}
