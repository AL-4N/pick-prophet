// A draft as a link: #m=safe-zone&s=second&b=edgar,nori&u=bea&t=8-bit
// Only the map, bans and picks go in the link, never your brawler list, rank or history.
const ORDER = { first: ['u', 't', 't', 'u', 'u', 't'], second: ['t', 'u', 'u', 't', 't', 'u'] };

export function toHash(d) {
  const list = (k, v) => (v.length ? `&${k}=${v.join(',')}` : '');
  return `#m=${d.map}&s=${d.side}${list('b', d.bans)}${list('u', d.allies)}${list('t', d.enemies)}`;
}

// The same draft as plain text, for a chat.
export function toText(d, { name, mode, edge, url }) {
  const line = (label, list) => (list.length ? `${label}: ${list.map(name).join(', ')}` : null);
  const sign = Math.abs(edge) < 0.05 ? '0.0' : `${edge > 0 ? '+' : '-'}${Math.abs(edge).toFixed(1)}`;
  return [`${name(d.map)} (${name(mode)}), ${d.side === 'first' ? 'we' : 'they'} picked first`, line('Us', d.allies), line('Them', d.enemies), line('Banned', d.bans), `Draft score: ${sign} for us`, url].filter(Boolean).join('\n');
}

// Links can be edited or broken, so anything that isn't a possible draft gives null.
export function fromHash(hash, { maps, brawlers }) {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const map = q.get('m'), side = q.get('s');
  if (!maps.includes(map) || !Object.hasOwn(ORDER, side ?? '')) return null;
  const list = (k) => (q.get(k) ?? '').split(',').filter(Boolean);
  const bans = list('b'), allies = list('u'), enemies = list('t');
  const all = [...bans, ...allies, ...enemies];
  if (bans.length > 6 || new Set(all).size !== all.length || !all.every((b) => brawlers.includes(b))) return null;
  const n = allies.length + enemies.length;
  if (n > 6 || ORDER[side].slice(0, n).filter((x) => x === 'u').length !== allies.length) return null;
  return { map, side, bans, allies, enemies, phase: n || !bans.length ? 'picks' : 'bans' };
}
