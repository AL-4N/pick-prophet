// Politely caches the public BrawlZone pages Pick Prophet is built from.
// One request at a time, 3 s apart. Cached pages are skipped unless --force.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { MODES, RANKS } from './pages.mjs';

const RAW = new URL('../data/raw/', import.meta.url);
const BASE = 'https://brawlzone.net';
const GAP_MS = 3000;
const force = process.argv.includes('--force');


const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fileFor = (path) => new URL(path.replace(/^\//, '').replaceAll('/', '__') + '.html', RAW);

let failures = 0;
async function get(path) {
  const file = fileFor(path);
  if (!force) {
    try { await access(file); return await readFile(file, 'utf8'); } catch {}
  }
  await sleep(GAP_MS);
  const res = await fetch(BASE + path, { headers: { 'user-agent': 'personal-draft-helper/0.1' } });
  if (res.status === 429 || res.status === 403) {
    throw new Error(`${path}: site answered ${res.status}; stopping instead of retrying`);
  }
  if (!res.ok) { failures++; console.log(`skip ${path}: HTTP ${res.status}`); return ''; }
  const body = await res.text();
  await writeFile(file, body);
  console.log(`ok ${path} ${body.length}`);
  return body;
}

await mkdir(RAW, { recursive: true });
const overall = await get('/tier-list/ranked');
for (const m of MODES) await get(`/tier-list/ranked/${m}`);
for (const r of RANKS) await get(`/tier-list/ranked/rank/${r}`);

const pool = await get('/ranked');
const maps = [...new Set([...pool.matchAll(/href="(\/maps\/[a-z0-9-]+\/[a-z0-9-]+)"/g)].map((m) => m[1]))];
console.log(`${maps.length} ranked maps`);
for (const m of maps) await get(m);

const slugs = new Set([...overall.matchAll(/href="\/brawlers\/([a-z0-9-]+)"/g)].map((m) => m[1]));
slugs.add('rey').add('ruby');
console.log(`${slugs.size} brawlers`);
for (const s of slugs) await get(`/brawlers/${s}`);
console.log(`done, ${failures} failed`);
