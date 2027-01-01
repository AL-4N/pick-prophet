// Turns a player lookup into something the draft can use: who you can bring, how good you are with them,
// and which of your saved drafts you won.
import { stats, pastMaps, mapInfo, brawlers } from './data.mjs';

export const plain = (s) => String(s).toLowerCase().replace(/&|and/g, '').replace(/[^a-z0-9]/g, '');
const SLUG = Object.fromEntries(brawlers.map((b) => [plain(b), b]));
const MAP = Object.fromEntries([...Object.keys(stats.maps), ...pastMaps].map((m) => [plain(m), m]));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const RANKED_POWER = 11; // every Ranked rank needs Power 11 since November 2026

export function cleanTag(text) {
  const t = String(text).trim().toUpperCase().replace(/^#/, '').replace(/O/g, '0'); // tags never contain the letter O
  return /^[0289PYLQGRJCUV]{3,14}$/.test(t) ? t : null;
}

// "20261231T183000.000Z" is how the API writes times.
export function battleTime(s) {
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/.exec(s);
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
}

const ownParts = (p) => Object.fromEntries(['sp', 'gadget', 'gears'].map((k) => [k, Array.isArray(p?.[k]) ? p[k].map(plain) : null]));
export function readAccount(raw, now = Date.now()) {
  const list = {};
  for (const b of raw.brawlers ?? []) {
    const slug = SLUG[plain(b.name)];
    if (slug) list[slug] = { power: b.power, best: b.best, sp: b.sp, gadgets: b.gadgets, gears: b.gears, parts: ownParts(b.parts) };
  }
  return { name: raw.name, tag: raw.tag, trophies: raw.trophies, at: now, brawlers: list };
}
export function readBattles(raw) {
  return (raw.battles ?? []).map((b) => ({ at: battleTime(b.time), map: MAP[plain(b.map)] ?? null, ranked: b.ranked === true, result: b.result, me: SLUG[plain(b.me)], us: b.us.map((x) => SLUG[plain(x)]), them: b.them.map((x) => SLUG[plain(x)]) }))
    .filter((b) => Number.isFinite(b.at) && b.me && [...b.us, ...b.them].every(Boolean));
}
// The API only returns the last 25 battles, so keep adding to our own list.
export function mergeBattles(old, fresh, keep = 500) {
  const all = new Map([...old, ...fresh].map((b) => [b.at, b]));
  return [...all.values()].sort((a, b) => b.at - a.at).slice(0, keep);
}

export const playable = (account) => Object.keys(account.brawlers).filter((b) => account.brawlers[b].power >= RANKED_POWER);

// The switch at the top of the page: the same draft with what's personal about you, or without it.
export const personal = (on, owned, me) => (on ? { owned: owned.size ? owned : null, me: me ?? null } : { owned: null, me: null });
export const mains = (account, count = 5) => playable(account).sort((a, b) => account.brawlers[b].best - account.brawlers[a].best).slice(0, count);

export function tally(battles) {
  const t = {};
  for (const b of battles) {
    if (b.result === 'draw') continue;
    const x = (t[b.me] ??= { won: 0, played: 0 });
    x.played++; if (b.result === 'victory') x.won++;
  }
  return t;
}

// Points for how well YOU play each brawler. These weights are a judgment call, kept small so a bad matchup still wins.
// "who" is the name to use in the reasons when it's a friend's account.
export function comfort(account, battles, who = null) {
  const whose = who ? `${who}'s` : 'your';
  const slugs = Object.keys(account.brawlers);
  if (!slugs.length) return {};
  const ladder = slugs.map((b) => account.brawlers[b].best).sort((a, b) => a - b);
  const below = (x) => ladder.filter((y) => y < x).length / Math.max(1, ladder.length - 1);
  const games = tally(battles);
  const total = Object.values(games).reduce((s, g) => ({ won: s.won + g.won, played: s.played + g.played }), { won: 0, played: 0 });
  const usual = (total.won + 10) / (total.played + 20);
  const out = {};
  for (const slug of slugs) {
    const b = account.brawlers[slug], g = games[slug], notes = [];
    const place = below(b.best);
    let value = -2 + 3.2 * place;
    if (place >= 0.85) notes.push([1.6, `One of ${whose} best brawlers (${b.best.toLocaleString('en-US')} trophies)`]);
    else if (place <= 0.25) notes.push([2, `Warning: ${who ? `barely played by ${who}` : "you've barely played it"} (${b.best.toLocaleString('en-US')} trophies)`]);
    else if (place <= 0.45) notes.push([0.9, `Not one of ${whose} main brawlers (${b.best.toLocaleString('en-US')} trophies)`]);
    if (g) {
      // 100 games' worth of "you're about average with it" keeps a lucky streak from deciding the draft.
      const lift = clamp(100 * ((g.won + 100 * usual) / (g.played + 100) - usual), -4, 4);
      value += lift;
      if (g.played >= 4) notes.push([1.2 + Math.abs(lift), who ? `${lift < -0.8 ? 'Warning: won' : 'Won'} ${g.won} of the last ${g.played} games ${who} played with it` : `${lift < -0.8 ? 'Warning: you' : 'You'}'ve won ${g.won} of your last ${g.played} games with it`]);
    }
    const lacks = [b.gadgets === 0 && 'gadget', b.sp === 0 && 'Star Power', b.gears !== null && b.gears < 2 && 'second gear'].filter(Boolean);
    if (lacks.length) { value -= 0.7 * lacks.length; notes.push([1 + 0.7 * lacks.length, `Warning: ${who ? `${who}'s` : 'yours'} has no ${lacks.join(' or ')}`]); }
    out[slug] = { value: clamp(value, -5, 4), notes: notes.map(([weight, text]) => ({ weight, text })), practised: place >= 0.7 || (g?.played ?? 0) >= 15 };
  }
  return out;
}

// ---------- results ----------
const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
// Best-of-three rounds show up as separate battles with the same six brawlers, so put them back together.
export function matches(battles) {
  const out = [];
  for (const b of battles.filter((x) => x.ranked && mapInfo(x.map)).sort((x, y) => x.at - y.at)) {
    const last = out.at(-1);
    const m = last && last.map === b.map && same(last.allies, b.us) && same(last.enemies, b.them) && b.at - last.end < 15 * 60e3 ? last
      : (out.push({ at: b.at, end: b.at, map: b.map, allies: b.us, enemies: b.them, me: b.me, won: 0, lost: 0 }), out.at(-1));
    m.end = b.at;
    if (b.result === 'victory') m.won++; else if (b.result === 'defeat') m.lost++;
  }
  return out.map((m) => ({ ...m, result: m.won > m.lost ? 'won' : m.lost > m.won ? 'lost' : null }));
}

// Matches whose draft you deleted stay deleted, even though they're still in the battle log.
export const notDeleted = (found, gone) => found.filter((m) => !gone.some((g) => g.map === m.map && Math.abs(g.at - m.at) < 3 * 3600e3 && same(g.allies, m.allies) && same(g.enemies, m.enemies)));

// Fills in drafts you made here and adds the matches you didn't draft here. Results you set by hand are never changed.
export function applyMatches(history, found, edgeOf) {
  const list = history.map((x) => ({ ...x }));
  let filled = 0, added = 0;
  for (const m of found) {
    const id = `log-${m.at}`;
    const mine = list.find((x) => x.id === id)
      ?? list.filter((x) => !x.id.startsWith('log-') && x.map === m.map && same(x.allies, m.allies) && same(x.enemies, m.enemies) && m.at > x.at - 10 * 60e3 && m.at < x.at + 3 * 3600e3).sort((a, b) => Math.abs(a.at - m.at) - Math.abs(b.at - m.at))[0];
    if (mine) {
      if (!mine.me && m.me) mine.me = m.me;
      if (m.result && (mine.result === null || mine.auto) && mine.result !== m.result) { mine.result = m.result; mine.auto = true; filled++; }
    } else if (m.result) { list.push({ id, at: m.at, map: m.map, side: null, allies: m.allies, enemies: m.enemies, edge: +edgeOf(m).toFixed(1), me: m.me, result: m.result, auto: true }); added++; }
  }
  return { list: list.sort((a, b) => b.at - a.at), filled, added };
}

// Browser storage can be edited or out of date.
export function cleanAccount(a) {
  if (!a || typeof a !== 'object' || !cleanTag(a.tag ?? '') || typeof a.name !== 'string' || !Number.isFinite(a.at) || !a.brawlers || typeof a.brawlers !== 'object') return null;
  const ok = Object.entries(a.brawlers).filter(([b, x]) => brawlers.includes(b) && Number.isFinite(x?.power) && Number.isFinite(x?.best));
  return { name: a.name, tag: a.tag, trophies: Number(a.trophies) || 0, at: a.at, brawlers: Object.fromEntries(ok), before: Array.isArray(a.before) ? a.before.filter((b) => brawlers.includes(b)) : [] };
}
export const cleanBattles = (list) => (Array.isArray(list) ? list : []).filter((b) => b && Number.isFinite(b.at) && brawlers.includes(b.me) && ['victory', 'defeat', 'draw'].includes(b.result) && [b.us, b.them].every((t) => Array.isArray(t) && t.length === 3 && t.every((x) => brawlers.includes(x))));
