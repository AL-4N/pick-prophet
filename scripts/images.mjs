// Saves brawler portraits and ranked map pictures into web/img/, unmodified.
// Lists come from the free Brawlify API (brawlapi.com). Existing files are skipped, so reruns only fetch what's new.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const stats = JSON.parse(await readFile(new URL('data/stats.json', root), 'utf8'));
const slugs = [...(await readFile(new URL('data/traits.tsv', root), 'utf8')).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0]), ...Object.keys(stats.unrated ?? {})];
const ids = JSON.parse(await readFile(new URL('data/raw/ids.json', root), 'utf8').catch(() => '{}'));
const plain = (s) => s.toLowerCase().replace(/&|and/g, '').replace(/[^a-z0-9]/g, '');
const headers = { 'user-agent': 'personal-draft-helper/0.1' };
// Pictures are nice to have, so if Brawlify is down the update goes on without them and the next one tries again.
const json = async (u) => { try { const r = await fetch(u, { headers, signal: AbortSignal.timeout(30e3) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return (await r.json()).list ?? []; } catch (e) { console.log(`${u}: ${e.message}`); return []; } };
const PNG = [0x89, 0x50, 0x4e, 0x47];
let saved = 0; const missing = [];
async function save(folder, slug, url) {
  const file = new URL(`web/img/${folder}/${slug}.png`, root);
  try { await access(file); return; } catch { /* not saved yet */ }
  if (!/^[a-z0-9-]+$/.test(slug) || !/^https:\/\/([a-z0-9-]+\.)*brawlify\.com\//.test(url ?? '')) { missing.push(`${folder}/${slug}`); return; }
  await new Promise((r) => setTimeout(r, 200));
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30e3) }).catch((e) => ({ ok: false, status: e.message, arrayBuffer: () => new ArrayBuffer(0) }));
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok || body.length > 300_000 || !PNG.every((b, i) => body[i] === b)) { missing.push(`${folder}/${slug} (${res.status})`); return; }
  await writeFile(file, body); saved++;
}

for (const f of ['brawlers', 'maps']) await mkdir(new URL(`web/img/${f}/`, root), { recursive: true });
const listed = Object.fromEntries((await json('https://api.brawlapi.com/v1/brawlers')).map((b) => [plain(b.name), b.id]));
for (const s of slugs) { const id = ids[s] ?? listed[plain(s)]; await save('brawlers', s, id && `https://cdn.brawlify.com/brawlers/borderless/${id}.png`); }

const all = await json('https://api.brawlapi.com/v1/maps');
for (const [slug, m] of Object.entries(stats.maps)) {
  const same = all.filter((x) => plain(x.name) === plain(slug) && plain(x.gameMode.name) === plain(m.mode));
  await save('maps', slug, (same.find((x) => !x.disabled) ?? same[0])?.imageUrl);
}
console.log(`${saved} new images saved`);
if (missing.length) console.log(`MISSING (the site shows initials instead): ${missing.join(', ')}`);
