// Turning a place in a ranking into tier points, shared by the tier list on the site and the script that averages other sites' lists.
// How many brawlers other lists put in each tier on average, from the top: 10% in S, 18% in A, 26% in B, 25% in C.
const SIZES = [[0, 5.5], [0.10, 4.5], [0.28, 3.5], [0.54, 2.5], [0.79, 1.5], [1, 0.5]];
export function pointsAt(place) { // 0 is the very best, 1 the worst
  const i = Math.max(1, SIZES.findIndex(([p]) => p >= place)), [a, hi] = SIZES[i - 1], [b, lo] = SIZES[i];
  return Math.min(5, Math.max(1, hi - (hi - lo) * (place - a) / (b - a)));
}
// Win rates miss brawlers that rarely get through the bans. The steps are the ones BrawlZone uses for its ban tiers.
export const banBonus = (ban) => (ban >= 40 ? 1 : ban >= 20 ? 0.5 : 0);
