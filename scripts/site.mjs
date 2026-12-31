// Builds the website into dist/: the page, the engine, and the data in one module. No dependencies.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await rm(dist, { recursive: true, force: true });
await mkdir(new URL('src/', dist), { recursive: true });
await cp(new URL('web/', root), dist, { recursive: true });
for (const f of ['data', 'engine', 'matchups', 'names', 'account', 'coach']) await cp(new URL(`src/${f}.mjs`, root), new URL(`src/${f}.mjs`, dist));

const files = {};
for (const f of ['stats.json', 'model.json', 'traits.tsv', 'maps.tsv']) files[f] = await readFile(new URL(`data/${f}`, root), 'utf8');
if (Object.keys(JSON.parse(files['stats.json']).maps).length < 12) throw new Error('stats.json looks incomplete, not building');
const body = `const files = ${JSON.stringify(files)};\nexport const load = (name) => files[name] ?? null;\n`;
await writeFile(new URL('src/load.mjs', dist), body);
console.log(`dist/ ready, data ${(body.length / 1024).toFixed(0)} KB`);
