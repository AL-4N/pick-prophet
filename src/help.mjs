// What the round "?" buttons say. Cut-offs come from the code that uses them, so they can't drift apart.
import { TIERS, CLOSE } from './coach.mjs';

const from = Object.fromEntries(TIERS);
export const helpTexts = ({ CLEAR }) => ({
  score: ['What the score means', [
    'It adds up five things: how strong a brawler is on this map, who it counters, how it fits your team, how easily they can counter it, and how well you play it (if your account is connected).',
    '0 is an average pick. +3 is strong, and below −2 is usually a mistake.',
    "Points are roughly win rate, but it's a guide. It can't see skill, and some matchups are estimates.",
    'When few people pick a brawler in a mode, most of them are mains, who win more with it. So its good results there count for less.',
    'If you choose a rank at the top, win rates shift to how brawlers do at that rank.',
    'The switch at the top decides who picks are for. My account uses only brawlers you can play and how well you play them. In general uses everyone and leaves you out of it.',
    "You can also save friends' accounts and get picks for them, in real drafts and in practice. Each one keeps its own brawlers, favourites and rank."]],
  bans: ['How ban ideas work', [
    "Each brawler gets points for being strong on this map and for how often other players ban it. It loses points if it's easy to counter.",
    "So the top ones are strong, and hard to deal with if they get through.",
    "It can't know who your opponents like to play. If someone always beats you with a brawler, ban that one."]],
  seat: ['Which pick is yours?', [
    'In solo Ranked you only control one of your team\'s three picks. Choose its number here.',
    'Your account and brawler list then count for that pick only. For your team-mates, suggestions use every brawler.',
    "Choose All if you're deciding for the whole team."]],
  pair: ['Best two together', [
    'You get two picks in a row here. This is the pair with the highest score together, not just the top two.',
    'The second one is scored as if the first is already on your team, so they have to fit each other.']],
  theirs: ['Their best picks', [
    "This runs the same scoring from their side, so you can see what's coming.",
    "Tap whoever they really picked. If it isn't here, find it in the list below."]],
  meter: ["Who's ahead so far", [
    'This finishes the draft with both teams taking their best pick each time, then compares the two teams.',
    `Within ${CLEAR} points is about even. It updates after every pick, so you can see how much each one helped or hurt.`,
    "Early on it's mostly guesswork, so it only shows up after three picks. It isn't a win chance."]],
  verdict: ['Who has the better draft?', [
    'This adds up both teams: how strong each brawler is here, how well the teams fit together, and all nine matchups.',
    `Within ${CLEAR} points is about even. A plus means yours looks better.`,
    "It isn't a win chance. A better draft helps, but playing well matters more."]],
  feed: ["Everyone's drafts", [
    'When someone finishes a draft here, its map, bans, picks, rank and result join this list. Names, player tags and accounts never do.',
    "Practice drafts stay out of it. So do drafts you opened from a link or from this list.",
    "Blue is the team of whoever entered the draft. Anyone can enter anything, so don't treat this as proof of what wins.",
    'Untick the box to take yours down and keep new ones on your own device. You can also take down a single draft after you finish it.']],
  review: ['How picks are rated', [
    'Each pick is compared with the best one available at that moment, using only what you knew then. The exception is "They answered with", which looks at what they picked afterwards.',
    `Best pick: nothing scored higher. Great: within ${CLOSE} points. Good: within 3. Okay: within 5. Costly: more than 5 behind.`,
    'If you set which pick is yours, yours is compared with your own brawlers only.']],
  duels: ['Reading the table', [
    'Each number is how your brawler on the left does against theirs on top. Green is good for you, red is bad.',
    'They come from real Ranked games where there are enough. The rest are estimated from both kits.',
    'Use it to choose who to fight and who to avoid.']],
  tiers: ['What the tiers mean', [
    `The list is the average of other Ranked tier lists that are based on real matches from the last month. S counts as 5 points, A as 4, down to D as 1. An average of ${from.S} or more is S, ${from.A} is A, ${from.B} is B and ${from.C} is C.`,
    'Brawl Time Ninja counts twice, because it is the biggest source. Half of the average comes from everyone in Ranked. The other half comes from your rank, or from Masters and Pro if you have not chosen one, so beating weaker teams is not enough to reach S.',
    'A brawler banned in at least 20% of drafts goes up half a tier, and at 40% a whole one. Win rates miss how good those are, because they rarely get through.',
    'For one mode or map, brawlers are ranked only by how they do there. Being great in Heist does not help in Knockout.',
    'When few people play a brawler, most of them are mains, who win more with it. So its good results count for less.',
    "Best counter is who beats it by the most in Ranked, compared with how often both usually win. Best against is the other way round. Best with can include trophy games.",
    "Once a draft starts, counters and team-mates can change a lot, so go by the suggestions then."]],
});

// ---------- how fresh the maps and stats are ----------
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
export function freshness({ built, season }, now = Date.now()) {
  const old = now - Date.parse(`${built}T12:00:00Z`) > 14 * 864e5;
  if (season?.ends && now > Date.parse(`${season.ends}T12:00:00Z`)) return `A new Ranked season started on ${day(season.ends)}, so some of these maps may have changed. Stats are from ${day(built)}.`;
  if (old) return `These maps and stats are from ${day(built)}, so they may be out of date.`;
  return `${season?.ends ? `Ranked maps until ${day(season.ends)}. ` : ''}Stats from ${day(built)}.`;
}
