// Whose account picks can be for: yours, and friends' that you saved. Each has its own brawlers, favourites, battles and rank.
export const MAX_FRIENDS = 12;
const KEPT = 150; // battles to remember per friend; their form only needs recent ones

// Browser storage and backups can hold anything, so every part is checked.
export function cleanPerson(x, known, { cleanAccount, cleanBattles }) {
  const account = cleanAccount(x?.account), slugs = (l) => [l ?? []].flat().filter((b) => known.brawlers.includes(b));
  return { account, battles: account ? cleanBattles(x.battles) : [], owned: slugs(x?.owned), favs: slugs(x?.favs), rank: known.ranks.includes(x?.rank) ? x.rank : '' };
}
// Friends need an account, and nobody is in the list twice. "own" is your own tag, which doesn't belong here.
export function cleanFriends(list, known, checks, own = null) {
  const seen = new Set([own]);
  return (Array.isArray(list) ? list : []).map((x) => cleanPerson(x, known, checks))
    .filter(({ account }) => account && !seen.has(account.tag) && seen.add(account.tag)).slice(0, MAX_FRIENDS)
    .map((p) => ({ ...p, battles: p.battles.slice(0, KEPT) }));
}
export const nameOf = (account) => account.name.trim() || `#${account.tag}`;
