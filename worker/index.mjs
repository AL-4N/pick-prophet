// The server code. This file looks up a player for the page, and drafts.mjs keeps everyone's shared drafts.
// The API key stays here and never reaches the browser.
// Supercell keys only work from fixed addresses, which Cloudflare Workers don't have, so requests go through
// RoyaleAPI's free proxy for developers (45.79.218.79). To use another route, set BRAWL_API_BASE.
import { drafts } from './drafts.mjs';
export { Drafts } from './drafts.mjs';

const PROXY = 'https://bsproxy.royaleapi.dev/v1';
const TAG = /^[0289PYLQGRJCUV]{3,14}$/;
const KEEP_MS = 45_000;
const recent = new Map(); // tag -> { at, body }, only as long as this Worker instance lives

const headers = {
  'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'",
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
const fail = (status, error) => reply(status, { error });

// Files under /v/ are kept by browsers for a year. Without this, a file that was missing for one second during an
// update would be remembered as missing for that whole year.
async function missing(request, env) {
  const page = await env.ASSETS.fetch(new URL('/404', request.url));
  const out = new Response(page.body, { status: 404, headers: page.headers });
  out.headers.set('cache-control', 'no-store');
  return out;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return missing(request, env);
    // Stops other websites from using these through their visitors' browsers.
    const sameSite = (request.headers.get('sec-fetch-site') ?? 'same-origin') === 'same-origin';
    if (pathname === '/api/drafts') return sameSite ? drafts(request, env, { reply, fail }) : fail(403, 'other-site');
    const m = pathname.match(/^\/api\/player\/([^/]+)$/);
    if (!m) return fail(404, 'not-found');
    if (request.method !== 'GET') return fail(405, 'method');
    if (!sameSite) return fail(403, 'other-site');
    const tag = m[1].toUpperCase();
    if (!TAG.test(tag)) return fail(400, 'bad-tag');
    const key = (env.BRAWL_API_KEY ?? '').trim();
    if (!key) return fail(503, 'not-set-up');

    const saved = recent.get(tag);
    if (saved && Date.now() - saved.at < KEEP_MS) return reply(200, saved.body);
    if (env.LOOKUPS && !(await env.LOOKUPS.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' })).success) return fail(429, 'slow-down');

    const get = (path) => fetch(`${env.BRAWL_API_BASE || PROXY}/players/%23${tag}${path}`, {
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal: AbortSignal.timeout(9000), redirect: 'manual', // Workers has no 'error'; a redirect counts as a failure below
    });
    let player, log;
    try { [player, log] = await Promise.all([get(''), get('/battlelog')]); } catch (e) {
      console.error(`player lookup failed: ${e?.name} ${String(e?.message).replaceAll(tag, 'TAG').replaceAll(key, 'KEY')}`);
      return fail(504, 'no-answer');
    }
    if (!player.ok) {
      const reason = await player.json().then((x) => String(x?.reason ?? ''), () => '');
      console.error(`player lookup failed: ${player.status} ${reason}`); // no tag or key in the logs
      if (player.status === 404) return fail(404, 'no-player');
      if (player.status === 403) return fail(502, reason === 'accessDenied.invalidIp' ? 'key-address' : 'key-refused');
      if (player.status === 429) return fail(429, 'slow-down');
      if (player.status === 503) return fail(503, 'maintenance');
      return fail(502, 'no-answer');
    }
    let body;
    try {
      const p = await player.json();
      const items = log.ok ? (await log.json()).items : null; // no battles is fine, the brawlers still help
      body = { name: String(p.name ?? ''), tag, trophies: Number(p.trophies) || 0, brawlers: (p.brawlers ?? []).map(slimBrawler), battles: (Array.isArray(items) ? items : []).map((b) => slimBattle(b, tag)).filter(Boolean), battlesOk: log.ok };
    } catch { return fail(502, 'no-answer'); }
    if (recent.size > 200) recent.clear();
    recent.set(tag, { at: Date.now(), body });
    return reply(200, body);
  },
};

const count = (list) => (Array.isArray(list) ? list.length : null); // null = the API didn't say
const named = (list) => (Array.isArray(list) ? list.map((x) => String(x?.name ?? '')).filter(Boolean) : null);
function slimBrawler(b) {
  return { name: String(b.name ?? ''), power: Number(b.power) || 0, best: Number(b.highestTrophies) || 0, sp: count(b.starPowers), gadgets: count(b.gadgets), gears: count(b.gears), parts: { sp: named(b.starPowers), gadget: named(b.gadgets), gears: named(b.gears) } };
}
// Only 3v3 games, and only the brawlers: other players' names and tags are dropped here.
export function slimBattle(item, tag) {
  const b = item?.battle, teams = b?.teams;
  if (!['victory', 'defeat', 'draw'].includes(b?.result) || !Array.isArray(teams) || teams.length !== 2 || teams.some((t) => !Array.isArray(t) || t.length !== 3)) return null;
  const mineAt = teams.findIndex((t) => t.some((p) => String(p.tag).replace('#', '').toUpperCase() === tag));
  if (mineAt < 0) return null;
  const names = (t) => t.map((p) => String(p.brawler?.name ?? ''));
  const me = teams[mineAt].find((p) => String(p.tag).replace('#', '').toUpperCase() === tag);
  return { time: String(item.battleTime ?? ''), map: String(item.event?.map ?? ''), mode: String(item.event?.mode ?? b.mode ?? ''), ranked: /^(solo|team)Ranked$/.test(b.type), result: b.result, me: String(me.brawler?.name ?? ''), us: names(teams[mineAt]), them: names(teams[1 - mineAt]) };
}
