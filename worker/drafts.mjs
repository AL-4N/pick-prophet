// Everyone's finished drafts: one small database that all visitors share. It holds the map, bans, picks, rank and result,
// and never a name, player tag or address. Each draft has a secret key that only the browser that made it knows, so
// nobody else can change it or take it down.
import stats from '../data/stats.json' with { type: 'json' };
import { toHash, fromHash } from '../web/share.mjs';

export const KEEP = 2000; // older drafts are dropped
export const PAGE = 20;
const known = { maps: [...new Set([...Object.keys(stats.maps), ...Object.keys(stats.past ?? {})])], brawlers: [...new Set([...Object.keys(stats.overall), ...Object.keys(stats.unrated ?? {})])] };
const KEY = /^[0-9a-f-]{36}$/;

// Only a real, finished draft gets through: known map and brawlers, nobody twice, three on each side. Nothing anyone typed is kept.
export function readDraft(x) {
  if (!x || typeof x !== 'object' || !KEY.test(x.key)) return null;
  const d = typeof x.link === 'string' && x.link.length < 400 ? fromHash(x.link, known) : null;
  if (!d || d.allies.length !== 3 || d.enemies.length !== 3) return null;
  return { key: x.key, map: d.map, link: toHash(d), rank: Object.hasOwn(stats.ranks, x.rank ?? '') ? x.rank : '', result: ['won', 'lost'].includes(x.result) ? x.result : null };
}

export class Drafts {
  constructor(ctx) {
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS drafts (id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, map TEXT NOT NULL, link TEXT NOT NULL, rank TEXT NOT NULL, result TEXT)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS by_map ON drafts (map, id)');
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'GET') return Response.json(this.list(url.searchParams.get('map'), Number(url.searchParams.get('before')) || null));
    const x = await request.json();
    return Response.json(request.method === 'DELETE' ? this.drop(x.key) : this.save(x));
  }
  list(map, before) {
    const rows = this.sql.exec(`SELECT id, at, link, rank, result FROM drafts WHERE id < ? ${map ? 'AND map = ?' : ''} ORDER BY id DESC LIMIT ?`, before ?? Number.MAX_SAFE_INTEGER, ...(map ? [map] : []), PAGE + 1).toArray();
    return { drafts: rows.slice(0, PAGE), more: rows.length > PAGE };
  }
  // Saving the same key again updates the draft, so a result can be added later. It keeps its place and time.
  save(x) {
    const [{ id }] = this.sql.exec('INSERT INTO drafts (key, at, map, link, rank, result) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET map = excluded.map, link = excluded.link, rank = excluded.rank, result = excluded.result RETURNING id', x.key, Date.now(), x.map, x.link, x.rank, x.result).toArray();
    this.sql.exec('DELETE FROM drafts WHERE id <= (SELECT MAX(id) FROM drafts) - ?', KEEP);
    return { id };
  }
  drop(key) { this.sql.exec('DELETE FROM drafts WHERE key = ?', key); return { ok: true }; }
}

// Answers /api/drafts. "reply" and "fail" come from the main file, so every answer has the same safety headers.
export async function drafts(request, env, { reply, fail }) {
  if (!['GET', 'PUT', 'DELETE'].includes(request.method)) return fail(405, 'method');
  if (!env.DRAFTS) return fail(503, 'not-set-up');
  const room = env.DRAFTS.get(env.DRAFTS.idFromName('all')), at = new URL('https://drafts/');
  let init;
  if (request.method === 'GET') {
    const q = new URL(request.url).searchParams, map = q.get('map'), before = q.get('before');
    if ((map && !known.maps.includes(map)) || (before && !/^\d{1,12}$/.test(before))) return fail(400, 'bad-list');
    if (map) at.searchParams.set('map', map);
    if (before) at.searchParams.set('before', before);
  } else {
    if (env.POSTS && !(await env.POSTS.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' })).success) return fail(429, 'slow-down');
    const text = await request.text();
    let x = null;
    try { x = text.length < 1000 ? JSON.parse(text) : null; } catch { /* not ours */ }
    const body = request.method === 'PUT' ? readDraft(x) : KEY.test(x?.key) ? { key: x.key } : null;
    if (!body) return fail(400, 'bad-draft');
    init = { method: request.method, body: JSON.stringify(body) };
  }
  try {
    const res = await room.fetch(at.href, init);
    if (!res.ok) throw new Error(`status ${res.status}`);
    return reply(200, await res.json());
  } catch (e) { console.error(`drafts failed: ${e?.message}`); return fail(503, 'no-answer'); }
}
