// Politely saves the public BrawlZone pages Pick Prophet is built from.
// One request at a time, 3 s apart. Saved pages are skipped unless --force.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { RANKS, readPool, readIndex } from './pages.mjs';

const RAW = new URL('../data/raw/', import.meta.url);
const BASE = process.env.PP_SOURCE ?? 'https://brawlzone.net'; // tests use a copy on this computer
const local = /^http:\/\/127\.0\.0\.1:\d+$/.test(BASE);
const GAP_MS = local ? 0 : 3000;
const force = process.argv.includes('--force');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fileFor = (path) => new URL(path.replace(/^\//, '').replaceAll('/', '__') + '.html', RAW);

let failures = 0;
async function load(path) {
  for (const wait of [20e3, 60e3, 0]) { // a hiccup gets two more tries
    await sleep(GAP_MS);
    let why;
    try {
      const res = await fetch(BASE + path, { headers: { 'user-agent': 'personal-draft-helper/0.1' }, signal: AbortSignal.timeout(30e3) });
      if (res.status === 429 || res.status === 403) throw Object.assign(new Error(`${path}: site answered ${res.status}; stopping instead of retrying`), { stop: true });
      if (res.ok) return await res.text();
      why = `HTTP ${res.status}`;
      if (res.status < 500) { console.log(`skip ${path}: ${why}`); return null; }
    } catch (e) { if (e.stop) throw e; why = e.message; }
    console.log(`${wait ? 'trying again' : 'giving up'}: ${path}, ${why}`);
    if (wait) await sleep(local ? 0 : wait);
  }
  return null;
}
async function get(path) {
  const file = fileFor(path);
  if (!force) {
    try { await access(file); return await readFile(file, 'utf8'); } catch {}
  }
  const body = await load(path);
  if (body === null) { failures++; return ''; }
  await writeFile(file, body);
  console.log(`ok ${path} ${body.length}`);
  return body;
}

await mkdir(RAW, { recursive: true });
// The pool first: if this page has changed too much to read, stop after one visit.
const { maps } = readPool(await get('/ranked'));
console.log(`${Object.keys(maps).length} ranked maps`);
if (Object.keys(maps).length < 12) throw new Error('The Ranked page does not list its maps the way it used to');

const overall = await get('/tier-list/ranked');
const ranked = new Set([...overall.matchAll(/href="\/brawlers\/([a-z0-9-]+)"/g)].map((m) => m[1]));
const slugs = new Set(ranked);
for (const s of Object.keys(readIndex(await get('/brawlers')))) slugs.add(s);
console.log(`${slugs.size} brawlers`);

for (const m of new Set(Object.values(maps))) await get(`/tier-list/ranked/${m}`);
for (const r of RANKS) await get(`/tier-list/ranked/rank/${r}`);
for (const r of RANKS) for (const m of new Set(Object.values(maps))) await get(`/tier-list/ranked/rank/${r}/${m}`);
for (const [slug, mode] of Object.entries(maps)) await get(`/maps/${mode}/${slug}`);
for (const s of slugs) await get(`/brawlers/${s}`);
for (const s of ranked) await get(`/brawlers/${s}/counters`); // Ranked only, with the days it covers
console.log(`done, ${failures} failed`);
