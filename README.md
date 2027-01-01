# Pick Prophet

It sees the right pick before you do.

Enter the map, bans and picks from a Brawl Stars Ranked draft. It shows the best brawler to pick next and why.

![A draft on Safe Zone. Pick Prophet suggests Bea, with the reasons, who Bea beats and who beats Bea](docs/draft.jpg)

It also shows their best picks on their turn, who each brawler beats and loses to, and who wins most on each map. You can mark drafts won or lost, share a draft as a link or as text, undo and redo, swap the teams if you entered them the wrong way round, and add the site to your phone's home screen. On a computer you can do a whole draft from the keyboard: press ? to see how.

It's quick to fill in. Type several names with commas between them, reuse your last bans with one tap, or search for a map. Press **Not this one** to leave a brawler out of the suggestions for that draft. You can write a note for each map, and it shows up whenever you draft there.

**Practice drafts** put you on a random side against bots, so you can train without a match. After any draft, **pick review** replays it and shows how close each of your picks was to the best one at that moment. There's a **tier list**, averaged from four Ranked tier lists that only use games from the last month, for every rank, mode and map. It shows every brawler's best counter, target, team-mate, map and mode, and an info page for every brawler with their best maps, matchups and team-mates.

Every suggestion can explain itself. **Why?** and **Explain the score** break the number down into its parts, for picks, bans and what the other team might do. The round **?** buttons explain the rest. **Compare** puts any two brawlers side by side.

Pick some **favourites** and the site shows how your best one compares on your turn, and which bans protect them. From the third pick on, the board also says who's ahead so far. **History** keeps your drafts, so you can open one again or delete it. **Your stats**, in there, shows your wins by map and brawler, and who you struggle against. Those brawlers also show up as ban ideas.

| Pick review | Tier list | On your phone |
| --- | --- | --- |
| <img src="docs/pick-review.jpg" alt="After a practice draft: what was good and bad about your pick, and the best picks you had" width="400"> | <img src="docs/tier-list.jpg" alt="Tier list for Safe Zone, from S down to D" width="400"> | <img src="docs/phone.jpg" alt="The same draft screen on a phone" width="180"> |

The switch at the top chooses who picks are for. **My account** uses your brawlers and how well you play them. **In general** uses everyone, the same for anybody. If the two disagree, it tells you who the other one would pick.

Connect a player tag and it gets personal: it only suggests brawlers you have at Power 11, favours ones you play well, and fills in match results from your battle log. In solo Ranked, tell it which pick is yours and your account counts for that pick only. It can't watch a draft live, because Supercell's API only shows matches after they end.

**Practice draft** puts you against bots with a random pick. You get one ban, like in Ranked, and the bots do the other five. Afterwards it lists the best picks you had, what was good and bad about yours, and how the two compare. Finished real drafts get the same review.

**Everyone's drafts**, on the map screen, shows the latest finished drafts from everybody who uses the site. Each one has the map, bans, picks, rank and result, and never a name or player tag. Untick **Show mine here** to take yours down and keep new ones to yourself. Practice drafts are never shared.

**Friends' accounts:** open your account at the top, choose **Add a friend**, and enter their player tag. Their name then shows next to yours, and one tap gives picks for their brawlers, in real drafts and in practice. Each account keeps its own brawler list, favourites and rank. A draft made for a friend stays out of your history and everyone's drafts unless you mark a result.

There are no passwords and nothing to install. Player tags, accounts, notes and brawler lists stay in your own browser. A shared link holds only the map, bans and picks. To move to another phone or computer, save a backup file under My account and load it there.

## Put it online with Cloudflare

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages** and choose **Create application**.
2. Choose **GitHub**, sign in if asked, and pick this repository.
3. Fill in the settings:

   | Setting | Value |
   |---|---|
   | Project name | `pick-prophet` (must match `name` in `wrangler.jsonc`) |
   | Build command | `npm test && npm run build` |
   | Deploy command | `npx wrangler deploy` (the default) |

4. Choose **Save and Deploy**.

Every push to `main` then updates the site. If a test fails, the old version stays up.

The `workers.dev` address is public. The site asks search engines not to list it, but anyone with the link can open it. To limit it to certain people, turn on Cloudflare Access for it.

## Switch on player tags

The site works without this. Until it's done, connecting a tag says lookup isn't switched on.

1. Make a free account at [developer.brawlstars.com](https://developer.brawlstars.com) and choose **My Account**, then **Create New Key**.
2. For the allowed IP address, enter `45.79.218.79`. That's [RoyaleAPI's free proxy](https://github.com/RoyaleAPI/cr-api-docs/blob/master/docs/proxy.md). Supercell's keys only work from a fixed address and Cloudflare doesn't have one.
3. In Cloudflare, open **Workers & Pages**, `pick-prophet`, **Settings**, **Variables and Secrets**. Add a **Secret** named `BRAWL_API_KEY`, paste the key and deploy.

Never put the key in this repository. RoyaleAPI's proxy can see it, so make one just for this site. It only reads public game data, and you can delete it any time.

Lookups are limited to 12 a minute per visitor. The Worker sends back only your own brawlers and which brawlers were in each match, not other players' names or tags.

## Run it on your computer

Needs Node 22 or newer.

    npm run draft                    text version, step by step
    npm run draft -- --rank mythic   weight to a rank: diamond, mythic, legendary, masters
    npm test                         run the tests
    npm run build                    build the website into dist/
    npx wrangler dev                 open the built site locally

To try player tags locally, put `BRAWL_API_KEY=your-key` in a file called `.dev.vars`. Git ignores it.

## Updates

The site keeps itself current. Every day, a GitHub Action (`.github/workflows/update.yml`) loads BrawlZone's Ranked page. If the maps changed, or the stats are a week old, it refreshes everything, checks it, and publishes it. That takes about 15 minutes, because it loads one page every 3 seconds to go easy on BrawlZone.

If anything looks wrong, like missing maps, impossible win rates or a page that no longer reads right, nothing is published. The site stays as it was and GitHub emails you. To run it yourself, open **Actions**, **Update maps and stats**, **Run workflow**.

New maps and brawlers work right away with average ratings for their mode or class. For better picks, add a row to `data/maps.tsv` or `data/traits.tsv`. Maps that left Ranked stay on a list, so old drafts and links still open.

To update on your own computer after a balance patch:

    npm run refresh

Then commit the changed files in `data/` and `web/img/` and push. To get only missing pictures, run `node scripts/images.mjs`.

## How a score is built

Scores are in rough win-rate points.

- **Map**: win rate on this map, then in this mode, from two separate sets of games. Results in other modes don't count. For brawlers outside a map's top 10, it uses how much better or worse they do there than on the mode's other maps
- **Play rate**: when few people pick a brawler in a mode, most of them are mains, so its good results there count for less. A brawler almost nobody picks starts out below average. Picks are counted over the drafts it isn't banned in
- **Your rank** (if you choose one): how your rank's results differ, overall and in this mode. Differences that could be luck are mostly ignored
- **Counters**: matchups into their picks. 998 of 6,105 pairs are real numbers from the last 21 days of Ranked. The rest are estimates, which picked the right winner 75% of the time when tested on hidden pairs
- **Team-mates**: pairs and trios that win together, plus gaps like no long range or no tank damage
- **Risk**: strong counters they can still pick
- **You** (with a player tag): how your best trophies on that brawler compare with your others, your recent wins with it, and missing gadgets, Star Powers or gears. Between -5 and +4

How much each part counts is a judgment call. It hasn't been tested on full real drafts, so treat the score as a guide, not a win chance. It assumes a 1-2-2-1 pick order.

## Files

- `src/engine.mjs`: the scoring
- `src/explain.mjs` and `src/help.mjs`: the texts behind the explain buttons
- `src/coach.mjs`: tier lists, pick reviews, who's ahead, bans for your favourites and the practice bots
- `src/account.mjs`: turning a player lookup into personal picks and match results
- `worker/index.mjs`: the server code that looks up a player and keeps the API key private
- `worker/drafts.mjs`: the small database behind everyone's drafts. Cloudflare creates it on the first deploy, on the free plan. It keeps the newest 2,000
- `web/`: the website
- `web/img/`: brawler and map pictures
- `docs/`: the screenshots on this page
- `scripts/`: downloading stats and pictures, building and checking data, building the site
- `.github/workflows/update.yml`: the automatic update
- `test/`: tests. `test/data/` is a frozen copy of the stats for them, and `test/live/` checks the real ones
- `data/traits.tsv` and `data/maps.tsv`: hand-made ratings, fine to edit

## Credits

The tier list averages the Ranked lists of [BrawlZone](https://brawlzone.net/tier-list/ranked), [BrawlLab](https://brawllab.gg/meta), [DraftMeta](https://draftmeta.com/games/brawl-stars/tier-list?lvl=all&patch=30d) and [Brawl Time Ninja](https://brawltime.ninja/tier-list/ranked), through its [free API](https://brawltime.ninja/developers). Only the average is stored here.

- Brawl Time Ninja counts twice, because it's the biggest source. The others count once.
- Half comes from everyone in Ranked, and half from one rank. Without a rank chosen, that's Masters and Pro.
- Brawlers banned in at least 20% of drafts go up half a tier, and at 40% a whole one.
- Brawlers few people play get less credit for being above average.
- The list for a mode or map doesn't use that average. It ranks brawlers by how they do there. Against BrawlLab's separate list for each mode, 12 of 543 placings are two or more tiers off.
- A list is left out if its games are more than a month old or it doesn't say which days it covers.

How brawlers compare from map to map comes from [Brawl Time Ninja](https://brawltime.ninja/tier-list/ranked)'s free API. Its rules don't allow handing its numbers out as a download, so only a rounded score is stored here, not its win rates.

The other stats come from [BrawlZone](https://brawlzone.net), which samples Ranked battles through the official Brawl Stars API. They belong to BrawlZone, so ask them before using this for anything bigger than a personal tool.

Brawler and map pictures are Supercell's, downloaded unmodified through [Brawlify](https://brawlapi.com). Supercell's policy allows them in free fan content only, so don't charge for this site.

This material is unofficial and is not endorsed by Supercell. For more information see [Supercell's Fan Content Policy](https://www.supercell.com/fan-content-policy).
