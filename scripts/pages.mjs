// What Pick Prophet reads from BrawlZone's pages, shared by the scripts that download and the ones that build.
export const RANKS = ['diamond', 'mythic', 'legendary', 'masters'];
const SKIP = new Set(['buzz-lightyear']); // was only around for a limited time
const ROLE = { 'damage-dealer': 'damage', tank: 'tank', assassin: 'assassin', marksman: 'marksman', controller: 'controller', support: 'support', artillery: 'artillery' };
const decode = (s) => s.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');

export const text = (html) => decode(html
  .replace(/<(script|style|svg|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|li|h\d|tr|section|a|dd|dt)>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

// Ranked seasons change on the third Thursday of the month.
export function thirdThursday(year, month) {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return Date.UTC(year, month, 1 + ((4 - first + 7) % 7) + 14);
}
// The Ranked page: which maps are in the pool, how many it says there are, and when the season ends.
export function readPool(html, seen = Date.now()) {
  const maps = {}, names = {};
  for (const [, mode, slug] of html.matchAll(/href="\/maps\/([a-z0-9-]+)\/([a-z0-9-]+)"/g)) maps[slug] = mode;
  for (const [, slug, name] of html.matchAll(/href="\/maps\/[a-z0-9-]+\/([a-z0-9-]+)"[^>]*>([^<>]{2,40})</g)) {
    const n = decode(name).trim();
    if (/^[\p{L}\p{N}][\p{L}\p{N} .,'!&:()-]*$/u.test(n)) names[slug] ??= n;
  }
  const t = text(html).replaceAll('\n', ' ');
  const size = +(/(\d+) maps in the pool/.exec(t)?.[1] ?? 0) || null;
  const left = /Ranked season \d+ Ends in (\d+) (day|hour)/i.exec(t);
  let ends = null;
  if (left) {
    const guess = seen + left[1] * (left[2].toLowerCase() === 'day' ? 864e5 : 36e5), d = new Date(guess);
    // The page rounds to whole days, so use the real changeover day when it's that close.
    const turn = [-1, 0, 1].map((i) => thirdThursday(d.getUTCFullYear(), d.getUTCMonth() + i)).find((x) => Math.abs(x - guess) < 2 * 864e5);
    ends = new Date(turn ?? guess).toISOString().slice(0, 10);
  }
  return { maps, names, size, ends };
}
// The brawler list: every brawler in the game with its class and picture number, including ones too new for Ranked stats.
export function readIndex(html) {
  const out = {};
  for (const part of html.split('href="/brawlers/').slice(1)) {
    const slug = /^([a-z0-9-]+)"/.exec(part)?.[1], id = /\/borders\/(\d+)\.png/.exec(part)?.[1], role = ROLE[/class-([a-z-]+)\.png/.exec(part)?.[1]], name = /alt="([^"]+)"/.exec(part)?.[1];
    if (slug && id && role && name && !SKIP.has(slug)) out[slug] ??= { id: +id, role, name: decode(name) };
  }
  return out;
}
// A brawler's Ranked counter page. "edge" is how much better or worse this brawler does against each opponent than both their
// usual win rates would predict, so the sign is flipped from the page, which writes it from the opponent's side.
export function readCounters(html, seen = Date.now()) {
  const t = text(html), days = +(/real Ranked battles over the last (\d+) days/.exec(t)?.[1] ?? 0);
  const list = [...t.split('\nCounters at your rank')[0].matchAll(/^\d+ (.+?) ([\d,]+) Ranked games against .+? [\d.]+% ([+−-]) ?([\d.]+) vs expected$/gm)]
    .map(([, name, games, sign, d]) => ({ name, games: +games.replaceAll(',', ''), edge: sign === '+' ? -d : +d }));
  return { since: days ? new Date(seen - days * 864e5).toISOString().slice(0, 10) : null, list };
}
// What owners of a brawler choose. Nearly everyone ends up with both star powers and both gadgets, so the page compares players who
// own only one of the two. "share" is how many of them bought it first and "wr" is how often they win. Gears: how many owners have it.
const title = (s) => s.replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase());
export function readBuild(html) {
  const t = text(html), part = (from, to) => { const i = t.indexOf(`\n${from}\n`), j = t.indexOf(`\n${to}`, i); return i < 0 || j < 0 ? '' : t.slice(i, j); };
  const two = (s) => [...s.matchAll(/^(.+?)(?: Most picked)? ([\d.]+)% win rate ([\d.]+)% of first buyers · ([\d,]+) players$/gm)]
    .map(([, name, wr, share, players]) => ({ name: title(name), share: Math.round(share), wr: +wr, players: +players.replaceAll(',', '') })).sort((a, b) => b.share - a.share);
  const gears = [...part('Gears owners buy', 'Measured across').matchAll(/^(.+?) ([\d.]+)% of owners [\d.]+% of picks$/gm)].map(([, name, share]) => ({ name: title(name), share: Math.round(share) })).sort((a, b) => b.share - a.share);
  const sp = two(part('Star power bought first', 'Gadget bought first')), gadget = two(part('Gadget bought first', 'Gears owners buy'));
  return sp.length && gadget.length && gears.length >= 2 ? { sp, gadget, gears } : null;
}
