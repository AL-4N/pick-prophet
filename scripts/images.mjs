// Saves brawler portraits and ranked map pictures into web/img/, unmodified.
// Lists come from the free Brawlify API (brawlapi.com). Existing files are skipped, so reruns only fetch what's new.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const stats = JSON.parse(await readFile(new URL('data/stats.json', root), 'utf8'));
const slugs = (await readFile(new URL('data/traits.tsv', root), 'utf8')).split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')[0]);
const plain = (s) => s.toLowerCase().replace(/&|and/g, '').replace(/[^a-z0-9]/g, '');
const headers = { 'user-agent': 'personal-draft-helper/0.1' };
const json = async (u) => { const r = await fetch(u, { headers }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return (await r.json()).list; };

// Newest brawlers can be missing from the API list for a while even though their portrait exists.
const NEW_IDS = { 'thunder-frogs': 16000111, rey: 16000112, ruby: 16000113 };
const PNG = [0x89, 0x50, 0x4e, 0x47];
let saved = 0; const missing = [];
async function save(folder, slug, url) {
  const file = new URL(`web/img/${folder}/${slug}.png`, root);
  try { await access(file); return; } catch { /* not saved yet */ }
  if (!url) { missing.push(`${folder}/${slug}`); return; }
  await new Promise((r) => setTimeout(r, 200));
  const res = await fetch(url, { headers });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok || !PNG.every((b, i) => body[i] === b)) { missing.push(`${folder}/${slug} (HTTP ${res.status})`); return; }
  await writeFile(file, body); saved++;
}

for (const f of ['brawlers', 'maps']) await mkdir(new URL(`web/img/${f}/`, root), { recursive: true });
const ids = Object.fromEntries((await json('https://api.brawlapi.com/v1/brawlers')).map((b) => [plain(b.name), b.id]));
for (const s of slugs) { const id = ids[plain(s)] ?? NEW_IDS[s]; await save('brawlers', s, id && `https://cdn.brawlify.com/brawlers/borderless/${id}.png`); }

const all = await json('https://api.brawlapi.com/v1/maps');
for (const [slug, m] of Object.entries(stats.maps)) {
  const same = all.filter((x) => plain(x.name) === plain(slug) && plain(x.gameMode.name) === plain(m.mode));
  await save('maps', slug, (same.find((x) => !x.disabled) ?? same[0])?.imageUrl);
}
console.log(`${saved} new images saved`);
if (missing.length) console.log(`MISSING (the site shows initials instead): ${missing.join(', ')}`);
