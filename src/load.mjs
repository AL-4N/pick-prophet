// Reads data files in Node. The website build swaps this file for one with the data built in.
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
// The logic tests use their own frozen copy, so new stats can't break them.
const folder = process.env.PP_DATA ? pathToFileURL(`${resolve(process.env.PP_DATA)}/`) : new URL('../data/', import.meta.url);
export function load(name) {
  const url = new URL(name, folder);
  return existsSync(url) ? readFileSync(url, 'utf8') : null;
}
