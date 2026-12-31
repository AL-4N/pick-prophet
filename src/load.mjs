// Reads data files in Node. The website build swaps this file for one with the data built in.
import { readFileSync, existsSync } from 'node:fs';
export function load(name) {
  const url = new URL(`../data/${name}`, import.meta.url);
  return existsSync(url) ? readFileSync(url, 'utf8') : null;
}
