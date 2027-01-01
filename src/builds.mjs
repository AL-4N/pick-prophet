// Which star power, gadget and gears to use, from what owners of each brawler choose (BrawlZone).
import { stats } from './data.mjs';
import { plain } from './account.mjs';

const SURE = 300; // players behind a win rate before it's worth mentioning
const AHEAD = 2;  // points

// The popular choice. "rival" is the other one, if its owners win clearly more.
function top(list) {
  const [a, b] = list;
  return { name: a.name, share: a.share, rival: b && Math.min(a.players, b.players) >= SURE && b.wr - a.wr >= AHEAD ? { name: b.name, edge: b.wr - a.wr } : null };
}
// mine: this brawler in someone's account, to see what they're missing.
export function buildFor(slug, mine = null) {
  const x = stats.builds?.[slug];
  if (!x) return null;
  const sp = top(x.sp), gadget = top(x.gadget), gears = x.gears.slice(0, 2);
  const lacks = (kind, all, wanted) => {
    const own = mine?.parts?.[kind], names = all.map((y) => plain(y.name));
    // If the game names something differently than the stats do, we can't tell, so say nothing.
    return !Array.isArray(own) || own.some((n) => !names.includes(n)) ? [] : wanted.filter((n) => !own.includes(plain(n)));
  };
  return { sp, gadget, gears, missing: [...lacks('sp', x.sp, [sp.name]), ...lacks('gadget', x.gadget, [gadget.name]), ...lacks('gears', x.gears, gears.map((g) => g.name))] };
}
