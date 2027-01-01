// Builds the website into dist/: the page, the engine, and the data in one module. No dependencies.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await rm(dist, { recursive: true, force: true });
await mkdir(new URL('src/', dist), { recursive: true });
await cp(new URL('web/', root), dist, { recursive: true });
for (const f of ['data', 'engine', 'matchups', 'names', 'account', 'coach', 'explain', 'help', 'tierpoints', 'builds', 'crew']) await cp(new URL(`src/${f}.mjs`, root), new URL(`src/${f}.mjs`, dist));

const files = {};
for (const f of ['stats.json', 'model.json', 'traits.tsv', 'maps.tsv']) files[f] = await readFile(new URL(`data/${f}`, root), 'utf8');
if (Object.keys(JSON.parse(files['stats.json']).maps).length < 12) throw new Error('stats.json looks incomplete, not building');
const body = `const files = ${JSON.stringify(files)};\nexport const load = (name) => files[name] ?? null;\n`;
await writeFile(new URL('src/load.mjs', dist), body);

// Code goes in a folder named after its contents. Browsers can then keep it for good, and an update is a new folder.
// Listing every file in the page lets them all load at once instead of one discovering the next.
const code = [...(await readdir(dist)).filter((f) => /\.(mjs|css)$/.test(f)), ...(await readdir(new URL('src/', dist))).map((f) => `src/${f}`)].sort();
// A file that imports one that isn't here would leave visitors with an empty page, so stop instead.
for (const f of code.filter((f) => f.endsWith('.mjs'))) for (const [, to] of (await readFile(new URL(f, dist), 'utf8')).matchAll(/^(?:import|export)[^'"\n]*from ['"](\.[^'"]+)['"]/gm)) {
  const need = new URL(to, new URL(f, 'http://x/')).pathname.slice(1);
  if (!code.includes(need)) throw new Error(`${f} needs ${need}, which isn't in the site`);
}
const hash = createHash('sha256');
for (const f of code) hash.update(f).update(await readFile(new URL(f, dist)));
const home = `v/${hash.digest('hex').slice(0, 12)}/`;
await mkdir(new URL(`${home}src/`, dist), { recursive: true });
for (const f of code) await rename(new URL(f, dist), new URL(home + f, dist));
await rm(new URL('src/', dist), { recursive: true });
const swap = async (page, pairs) => {
  let html = await readFile(new URL(page, dist), 'utf8');
  for (const [from, to] of pairs) { if (html.split(from).length !== 2) throw new Error(`${page} should mention ${from} once`); html = html.replace(from, to); }
  await writeFile(new URL(page, dist), html);
};
const early = code.filter((f) => f.endsWith('.mjs') && f !== 'app.mjs').map((f) => `<link rel="modulepreload" href="/${home}${f}">`).join('\n');
await swap('index.html', [['href="style.css"', `href="/${home}style.css"`], ['<script type="module" src="app.mjs"></script>', `<script type="module" src="/${home}app.mjs"></script>\n${early}`]]);
await swap('404.html', [['href="/style.css"', `href="/${home}style.css"`]]);
console.log(`dist/ ready, data ${(body.length / 1024).toFixed(0)} KB`);
