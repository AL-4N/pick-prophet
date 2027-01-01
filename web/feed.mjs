// The list of everyone's drafts: what this browser still has to send or take down, and reading what comes back.
// A shared draft carries a secret key ("pub") that only this browser knows. Names, tags and accounts are never sent.
import { toHash, fromHash } from './share.mjs';

export const forFeed = (x) => ({ key: x.pub, link: toHash({ ...x, bans: x.bans ?? [] }), rank: x.rank ?? '', result: x.result });
const what = (x) => { const { link, rank, result } = forFeed(x); return `${link} ${rank} ${result ?? ''}`; };
export const alreadySent = (list) => Object.fromEntries(list.filter((x) => x.pub).map((x) => [x.pub, { what: what(x), id: null }]));

// One thing at a time: first whatever has to come down, then the next draft that is new or has changed.
export function nextJob({ history, sent, drop }) {
  if (drop.length) return { method: 'DELETE', body: { key: drop[0] } };
  const x = history.find((d) => d.pub && d.side && sent[d.pub]?.what !== what(d));
  return x ? { method: 'PUT', body: forFeed(x), what: what(x) } : null;
}

// The server checks drafts too, but an open tab can be older or newer than the server, so anything unknown is skipped.
export function readFeed(raw, known) {
  return (Array.isArray(raw?.drafts) ? raw.drafts : []).flatMap((x) => {
    const d = typeof x?.link === 'string' ? fromHash(x.link, known) : null;
    if (!d || d.allies.length !== 3 || d.enemies.length !== 3 || !Number.isFinite(x.id) || !Number.isFinite(x.at)) return [];
    return [{ ...d, id: x.id, at: x.at, rank: known.ranks.includes(x.rank) ? x.rank : '', result: ['won', 'lost'].includes(x.result) ? x.result : null }];
  });
}
