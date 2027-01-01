// The "Why?" texts. They only reword numbers the scoring already produced, so they can't disagree with it.
import { stats, pretty, mapInfo } from './data.mjs';
import { versus, need, RISK } from './engine.mjs';

const pts = (x) => { const r = Math.abs(x) < 0.05 ? 0 : x; return `${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(1)}`; };
const num = (n) => n.toLocaleString('en-US');
const plain = (t) => { const s = t.replace(/^Warning: /, ''); return s[0].toUpperCase() + s.slice(1); };
const names = (list) => list.map(pretty).join(list.length === 2 ? ' or ' : ', ');

function mapLines(s, map) {
  const mode = pretty(mapInfo(map).mode), out = [];
  if (!s.known) return ['Too new for Ranked stats, so it starts a bit below average.'];
  if (s.top) out.push(`Wins ${s.top.wr.toFixed(1)}% of ${num(s.top.games)} games on ${pretty(map)}, which is #${s.place} there.`);
  else if (!stats.maps[map]) out.push(`${pretty(map)} isn't in Ranked right now, so this comes from its ${mode} and overall win rates.`);
  else if (s.here === null) out.push(`Not in the top 10 on ${pretty(map)}. This comes from its ${mode} and overall win rates, plus how well it suits the map's layout.`);
  else out.push(`Not in the top 10 on ${pretty(map)}. In ${mode} it's ${pts(s.modeEdge)} against the average brawler.`, Math.abs(s.here) < 0.3 ? `It does about the same here as on other ${mode} maps.` : `It does ${s.here > 0 ? 'better' : 'worse'} here than on other ${mode} maps (${pts(s.here)}).`);
  if (s.top && s.top.games < 1500) out.push('That isn\'t many games, so the number is pulled towards how it does elsewhere.');
  if (s.raw > 0 && s.trust < 0.95) out.push(`Only ${s.pick.toFixed(1)}% of ${mode} picks. Mostly mains play it, which makes it look better than it is, so this is cut to ${Math.round(s.trust * 100)}%.`);
  if (Math.abs(s.rankShift) >= 0.1) out.push(`Your rank changes this by ${pts(s.rankShift)}.`);
  return out;
}

// Whose pick this is: a friend's name, or null for you. In a team of friends that depends on the brawler.
export const playerOf = (p, state) => (p.me && 'who' in p.me ? p.me.who : state.who ?? null);
// One entry per part of the score. The values add up to the total.
export function explainPick(p, state) {
  const close = p.vs.filter((v) => Math.abs(v.d) < 0.5);
  const parts = [{ name: 'Map', value: p.parts.strength, lines: mapLines(p.str, state.map) }];
  parts.push({ name: 'Counters', value: p.parts.counter, lines: !p.vs.length ? ["They haven't picked anyone yet."] : [
    ...p.vs.filter((v) => !close.includes(v)).sort((a, b) => b.d - a.d).map((v) => `${v.d > 0 ? 'Good' : 'Bad'} into ${pretty(v.enemy)}: ${pts(v.d)}, ${v.real ? `from ${num(v.games)} games` : 'estimated from both kits'}.`),
    close.length ? `About even with ${names(close.map((v) => v.enemy))}.` : null,
    close.length < p.vs.length ? 'These only count in part, because one matchup doesn\'t decide a 3v3.' : null,
  ].filter(Boolean) });
  const pals = p.pals.filter((a) => Math.abs(a.d) >= 0.1);
  parts.push({ name: 'Team-mates', value: p.parts.synergy + p.parts.team, lines: [
    ...pals.map((a) => `With ${pretty(a.ally)}: ${pts(a.d)}.`),
    p.trio.trio ? `Part of one of this map's best trios: ${p.trio.trio.team.map(pretty).join(', ')}.` : null,
    ...p.fixed.map((f) => `Gives your team ${need(f.text)}.`),
    ...p.added.map((f) => (['lobs', 'heals', 'melee', 'walls'].includes(f.id) ? `Downside: ${f.text}.` : `Your team would still need ${need(f.text)}.`)),
  ].filter(Boolean) });
  if (!parts[2].lines.length) parts[2].lines.push(p.pals.length ? 'No strong link with your team, good or bad.' : 'Nobody on your team yet.');
  parts.push({ name: 'Risk', value: p.parts.risk, lines: p.danger.threats.length
    ? [`They can still pick ${names(p.danger.threats.map((t) => t.slug))} into it.`, 'The more picks they have left, the more this costs. Only half of it counts, because the win rates already include games where it got countered.']
    : ['They have no picks left that counter it.'] });
  const who = playerOf(p, state);
  if (p.me && !p.me.blank) parts.push({ name: who ?? 'You', value: p.parts.you, lines: p.me.notes?.length ? p.me.notes.map((n) => `${plain(n.text)}.`) : [`About the same as ${who ? `${who}'s` : 'your'} other brawlers.`] });
  return parts;
}

// The part that separates the best pick from the next one.
export function explainLead(best, next, who = null) {
  if (!next) return null;
  const gap = best.total - next.total, by = (p) => ({ map: p.parts.strength, counters: p.parts.counter, 'team-mates': p.parts.synergy + p.parts.team, risk: p.parts.risk, 'your account': p.parts.you });
  const a = by(best), b = by(next);
  const [name, lead] = Object.keys(a).map((k) => [k, a[k] - b[k]]).sort((x, y) => y[1] - x[1])[0];
  const why = { map: 'it does better on this map', counters: 'it matches up better with their picks', 'team-mates': 'it fits your team better', risk: "it's harder for them to counter", 'your account': `${who ? `${who} does` : 'you do'} better with it` }[name];
  return gap < 0.3 ? `${next.name} is basically tied, so take whichever ${who ? `${who} plays` : 'you play'} better.` : `${gap.toFixed(1)} ahead of ${next.name}${lead > 0.3 ? `, mostly because ${why}` : ''}.`;
}

// Two brawlers side by side, for "why not the other one?"
export function explainGap(a, b, who = null) {
  const [hi, lo] = a.total >= b.total ? [a, b] : [b, a];
  return hi.total - lo.total < 0.3 ? `They're basically tied, so take whichever ${who ? `${who} plays` : 'you play'} better.` : `${hi.name} is ${explainLead(hi, lo, who)}`;
}

// What was good and bad about a pick, next to the best one you could have made. "later" is who they picked after it.
export function explainChoice(p, best, map, later = []) {
  const good = [], bad = [], where = pretty(map), than = best && best.slug !== p.slug ? best : null;
  const parts = (x) => ({ map: x.parts.strength, counters: x.parts.counter, team: x.parts.synergy + x.parts.team, risk: x.parts.risk });
  const a = parts(p), b = than ? parts(than) : a, behind = (k, by = 1) => b[k] - a[k] >= by;
  const onMap = (x) => `${pts(x.parts.strength)}${x.str.top ? `, wins ${x.str.top.wr.toFixed(1)}%` : ''}`;
  const both = (list) => list.map((v) => `${pretty(v.enemy ?? v.ally)} (${pts(v.d)})`).join(' and ');
  const say = (list, lines) => list.push(...lines.filter(Boolean));

  say(a.map > 0 ? good : bad, [Math.abs(a.map) >= 1 && `${a.map > 0 ? 'Strong' : 'Weak'} on ${where} (${onMap(p)}).`]);
  const beats = p.vs.filter((v) => v.d >= 0.5), loses = p.vs.filter((v) => v.d <= -0.5);
  say(good, [beats.length && `Beats ${both(beats)}.`]);
  say(bad, [loses.length && `Loses to ${both(loses)}.`]);
  const fits = p.pals.filter((v) => v.d >= 0.3), clashes = p.pals.filter((v) => v.d <= -0.3);
  say(good, [fits.length && `Works well with ${both(fits)}.`, p.trio.trio && `Part of one of this map's best trios: ${p.trio.trio.team.map(pretty).join(', ')}.`, ...p.fixed.map((f) => `Gave your team ${need(f.text)}.`)]);
  say(bad, [clashes.length && `Doesn't work well with ${both(clashes)}.`, ...p.added.filter((f) => f.cost >= 0.6).map((f) => (['lobs', 'heals', 'melee', 'walls'].includes(f.id) ? `${plain(f.text)}.` : `Your team still needed ${need(f.text)}.`))]);
  const answers = later.map((e) => ({ enemy: e, d: versus(p.slug, e, map).d })).filter((v) => v.d <= -1);
  if (answers.length) bad.push(`They answered with ${both(answers)}, which beats it.`);
  else if (a.risk <= -RISK) bad.push(`Easy to counter with ${names(p.danger.threats.map((t) => t.slug))}.`);
  else if (!p.danger.threats.length) good.push('They had no picks left to counter it.');
  else if (a.risk > -0.6 * RISK) good.push('Hard for them to counter.');
  for (const n of p.me?.notes ?? []) (/^(Warning|Not )/.test(n.text) ? bad : good).push(`${plain(n.text)}.`);

  if (than) {
    const more = than.vs.filter((v) => v.d >= 0.5 && v.d - (p.vs.find((w) => w.enemy === v.enemy)?.d ?? 0) >= 0.5);
    const edge = [behind('map') && `is stronger on ${where} (${onMap(than)})`, behind('counters') && (more.length ? `beats ${both(more)}` : 'has better matchups'), behind('team') && 'fits your team better', behind('risk', RISK) && 'is harder to counter'].filter(Boolean);
    bad.push(edge.length ? `${than.name} ${edge.length > 1 ? `${edge.slice(0, -1).join(', ')} and ${edge.at(-1)}` : edge[0]}.` : `${than.name} is a little better overall.`);
  }
  return { good, bad };
}

export function explainBan(b, state) {
  const s = b.str, answers = b.threats.map((t) => t.slug);
  return [
    { name: 'Strong here', value: b.parts.strength, lines: mapLines(s, state.map) },
    { name: 'Others ban it', value: b.parts.banned, lines: [`Banned in ${s.ban.toFixed(0)}% of Ranked drafts.`] },
    { name: 'Can be countered', value: b.parts.answer, lines: answers.length ? [`If they get it, your best answers are ${names(answers)}.`, b.parts.answer > -1.5 ? "They aren't great answers, so banning it is safer." : 'Those are decent answers, so banning it matters a bit less.'] : ['Nobody counters it well, so a ban is the only safe answer.'] },
  ];
}

// The engine words reasons for the team that's picking. On their turn, say it from your side.
export function theirReasons(p) {
  return p.reasons.map((r) => r.replace(/^Risk: they can still answer with/, 'You can still answer with').replace(/^Hard to counter from what's left \(watch for (.*)\)$/, 'Hard to counter. Your best answers are $1')
    .replace(/your team/g, 'their team').replace(/ your thrower/g, ' their thrower').replace(/Skip it if you're not practised/, 'You may not run into it')).map(plain);
}
