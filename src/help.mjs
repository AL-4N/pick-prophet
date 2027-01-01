// What the round "?" buttons say. Cut-offs come from the code that uses them, so they can't drift apart.
import { TIERS, CLOSE } from './coach.mjs';

const from = Object.fromEntries(TIERS);
export const helpTexts = ({ CLEAR }) => ({
  score: ['What the score means', [
    'How strong a brawler is on this map, who it counters, how it fits your team, how easily they can counter it, and how well you play it.',
    '0 is average, +3 is strong, and below −2 is usually a mistake. One point is roughly 1% win rate.',
    'Brawlers few people play count for less, because mostly mains play them.']],
  bans: ['Who to ban', [
    "Points for being strong here and for how often people ban it, minus points if it's easy to counter.",
    'If someone always beats you with a brawler, ban that one instead.']],
  seat: ['Your pick', [
    "In solo Ranked you make one of your team's three picks. Choose which one.",
    'That pick uses your account. The other two use every brawler.',
    "Choose All if you're deciding for the whole team."]],
  pair: ['Best two together', [
    "You pick twice in a row here. These two score highest together, which isn't always the top two."]],
  theirs: ['They might pick', [
    'The same scoring, from their side. Tap whoever they picked, or find them in the list.']],
  meter: ["Who's ahead", [
    `The score if both teams take their best picks from here on. Within ${CLEAR} points is about even.`]],
  verdict: ['Who has the better draft?', [
    'How strong each brawler is here, how well each team fits together, and all nine matchups.',
    `Within ${CLEAR} points is about even. It isn't a win chance.`]],
  feed: ["Everyone's drafts", [
    'Finished drafts from everyone who uses this site: map, bans, picks, rank and result. No names, player tags or accounts.',
    "Blue is the team of whoever entered it. Practice drafts and drafts opened from a link aren't included.",
    'Untick the box to take yours down and keep new ones on your device.']],
  review: ['How picks are rated', [
    'Each pick is compared with the best one available at that moment.',
    `Best pick: nothing scored higher. Great: within ${CLOSE} points. Good: within 3. Okay: within 5. Costly: more than 5 behind.`,
    'Your own pick is only compared with brawlers you can play.']],
  duels: ['Matchups', [
    'Yours are on the left, theirs on top. Green is good for you.',
    'From real Ranked games where there are enough, and estimated where there are not.']],
  tiers: ['What the tiers mean', [
    `The average of other Ranked tier lists from the last month, with S as 5 points and D as 1. ${from.S} or more is S, ${from.A} is A, ${from.B} is B and ${from.C} is C. Brawl Time Ninja counts twice, because it has the most games.`,
    "Half comes from all of Ranked, and half from your rank, or from Masters and Pro if you haven't chosen one.",
    'Brawlers banned in 20% of drafts go up half a tier, and in 40% a whole one. Brawlers few people play count for less.',
    'For one map or mode, only how they do there counts.']],
});

// ---------- how fresh the maps and stats are ----------
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
export function freshness({ built, season }, now = Date.now()) {
  const old = now - Date.parse(`${built}T12:00:00Z`) > 14 * 864e5;
  if (season?.ends && now > Date.parse(`${season.ends}T12:00:00Z`)) return `A new Ranked season started on ${day(season.ends)}, so some of these maps may have changed. Stats are from ${day(built)}.`;
  if (old) return `These maps and stats are from ${day(built)}, so they may be out of date.`;
  return `${season?.ends ? `Ranked maps until ${day(season.ends)}. ` : ''}Stats from ${day(built)}.`;
}
