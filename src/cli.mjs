#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { readFileSync, existsSync } from 'node:fs';
import { stats, pretty } from './data.mjs';
import { suggest, suggestBans, compare, turn } from './engine.mjs';
import { findBrawler, findMap, ask } from './names.mjs';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(`--${k}`); return i < 0 ? null : args[i + 1] ?? ''; };
const split = (s) => (s ?? '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const bold = (s) => (process.stdout.isTTY ? `\x1b[1m${s}\x1b[0m` : s);
const pts = (x) => `${x >= 0 ? '+' : '-'}${Math.abs(x).toFixed(1)}`;

function ownedList() {
  const f = new URL('../my-brawlers.txt', import.meta.url);
  if (!existsSync(f)) return null;
  const names = split(readFileSync(f, 'utf8').replace(/^#.*$/gm, ''));
  const slugs = names.map((n) => { const r = findBrawler(n); if (!r.slug) console.log(`my-brawlers.txt: ${ask(r, n)}`); return r.slug; }).filter(Boolean);
  return slugs.length ? new Set(slugs) : null;
}

export function showPicks(state) {
  const r = suggest(state);
  r.picks.forEach((p, i) => {
    console.log(`\n${bold(`${i + 1}. ${p.name}`)}  score ${pts(p.total)}`);
    for (const why of p.reasons) console.log(`   - ${why}`);
  });
  if (r.pair) console.log(`\nBest two together: ${bold(r.pair.picks.map(pretty).join(' + '))}`);
}
export function showBans(state) {
  console.log(`\n${bold('Best bans')}`);
  for (const b of suggestBans(state)) {
    const seen = b.str.top ? `wins ${b.str.top.wr.toFixed(1)}% on this map` : 'strong in this mode';
    console.log(` - ${b.name}: ${seen}, banned in ${b.str.ban.toFixed(0)}% of drafts`);
  }
}
function showEnd(state) {
  const c = compare(state);
  const who = Math.abs(c.edge) < 3 ? 'About even' : c.edge > 0 ? 'Draft favours you' : 'Draft favours them';
  console.log(`\n${bold(who)} (${pts(c.edge)}, of which matchups ${pts(c.duels)}). This is a rough score, not a win chance.`);
}

const state = { map: null, side: 'first', bans: [], allies: [], enemies: [], rank: opt('rank') || null, owned: ownedList() };
if (state.rank && !stats.ranks[state.rank]) { console.log(`--rank must be one of: ${Object.keys(stats.ranks).join(', ')}`); process.exit(1); }

function addAll(names, list) {
  for (const n of names) {
    const r = findBrawler(n);
    if (!r.slug) { console.log(ask(r, n)); return false; }
    if ([...state.bans, ...state.allies, ...state.enemies].includes(r.slug)) { console.log(`${pretty(r.slug)} is already taken`); return false; }
    list.push(r.slug);
  }
  return true;
}

if (opt('map')) {
  // One-shot: node src/cli.mjs --map "safe zone" --side second --bans edgar,nori --us bo --them colt
  const m = findMap(opt('map'));
  if (!m.slug) { console.log(ask(m, opt('map'))); process.exit(1); }
  state.map = m.slug; state.side = opt('side') === 'second' ? 'second' : 'first';
  if (!addAll(split(opt('bans')), state.bans) || !addAll(split(opt('us')), state.allies) || !addAll(split(opt('them')), state.enemies)) process.exit(1);
  console.log(bold(`${pretty(state.map)} (${pretty(stats.maps[state.map].mode)}), ${state.side} pick`));
  if (state.allies.length === 3 && state.enemies.length === 3) showEnd(state);
  else {
    if (!state.bans.length && !state.allies.length && !state.enemies.length) showBans(state);
    showPicks(state);
  }
} else {
  const rl = createInterface({ input: process.stdin });
  const lines = rl[Symbol.asyncIterator]();
  const input = async (q) => { process.stdout.write(`\n${q} `); const l = await lines.next(); if (l.done) process.exit(0); return l.value.trim(); };
  console.log(bold('Brawl drafter') + `  (stats from ${stats.built}). Type a few letters of each name. "undo" goes back, "quit" exits.`);
  while (!state.map) { const a = await input('Map?'); if (a === 'quit') process.exit(0); const r = findMap(a); r.slug ? state.map = r.slug : console.log(ask(r, a)); }
  console.log(`${pretty(state.map)} (${pretty(stats.maps[state.map].mode)})`);
  state.side = /^(s|2|n)/i.test(await input('Do you pick first or second? (f/s)')) ? 'second' : 'first';
  showBans(state);
  while (true) {
    const names = split(await input('Bans? (all of them, separated by commas, or Enter for none)'));
    state.bans = [];
    if (addAll(names, state.bans)) break;
  }
  const history = [];
  while (!turn(state).done) {
    const t = turn(state);
    if (t.mine) showPicks(state);
    const a = await input(t.mine ? `Your team picked? (pick ${state.allies.length + 1} of 3)` : `They picked? (pick ${state.enemies.length + 1} of 3)`);
    if (a === 'quit') process.exit(0);
    if (a === 'undo') { history.pop()?.pop(); continue; }
    if (!a) continue;
    const list = t.mine ? state.allies : state.enemies;
    for (const n of split(a).slice(0, t.streak)) { if (!addAll([n], list)) break; history.push(list); }
  }
  console.log(`\nYou: ${state.allies.map(pretty).join(', ')}\nThem: ${state.enemies.map(pretty).join(', ')}`);
  showEnd(state);
  process.exit(0);
}
