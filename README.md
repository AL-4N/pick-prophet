# Pick Prophet

Enter the map, bans and picks from a Brawl Stars Ranked draft. It shows the best brawler to pick next, why, and which gadget, Star Power and gears to use.

![A draft on Safe Zone. Pick Prophet suggests a brawler, with the reasons, the build, and who it beats and loses to](docs/draft.jpg)

| Your games | Tier list | On your phone |
| --- | --- | --- |
| <img src="docs/games.jpg" alt="Your last Ranked games, each marked as a good or poor pick" width="400"> | <img src="docs/tier-list.jpg" alt="Tier list for Safe Zone, from S down to D" width="400"> | <img src="docs/phone.jpg" alt="The same draft screen on a phone" width="180"> |

## What it does

- **Drafts:** picks and bans for your team, and what the other team might pick. **Why?** breaks any score into its parts, and **Skip** leaves a brawler out for that draft.
- **Your account:** connect a player tag and it only suggests brawlers you have at Power 11, favours ones you play well, and fills in match results by itself. In solo Ranked, tell it which pick is yours.
- **Friends and teams:** save friends' accounts to get picks for them. **Team** puts two or three of you together and says who should pick what. Each pick uses that person's own brawlers.
- **Builds:** what most owners of a brawler buy first, whether the other option wins more, and what your account is missing.
- **Your games:** your last Ranked games, how well each pick fitted, and who would have been better.
- **Practice:** draft against bots, then see the best picks you had and what was good and bad about yours.
- **Tier list:** the average of four Ranked lists that only use games from the last month, for every rank, mode and map.
- **Everyone's drafts:** the latest finished drafts from everybody who uses the site, never with a name or player tag. Untick **Show mine here** to keep yours to yourself. Practice drafts are never shared.
- **History:** your drafts, your wins by map and brawler, and who you struggle against.

On a computer you can do a whole draft from the keyboard. Press ? for the list. Right-click a brawler to see its info, or press **Info** first on a phone.

It can't watch a draft live, because Supercell's API only shows matches after they end. The battle log doesn't show bans or pick order either, so reviews of your games leave those out.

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

The update runs once a day on a Mac, because BrawlZone doesn't answer GitHub's servers. Turn it on once:

    npm run auto:on      every day at 12:15, or when the Mac next wakes up
    npm run auto         is it on, and how did the last run go?
    npm run auto:now     run it now
    npm run auto:off     stop it

It works in its own copy of the project, in `~/Library/Application Support/Pick Prophet`. Each day it loads BrawlZone's Ranked page. If the maps changed, a new season started or the stats are a week old, it refreshes everything, checks it, and pushes it to `main`. That takes about 15 minutes, because it loads one page every 3 seconds to go easy on BrawlZone.

If anything looks wrong, like missing maps, impossible win rates or a page that no longer reads right, nothing is published. The site stays as it was and you get a notification on the Mac. If the stats still get too old, a small daily check on GitHub (`.github/workflows/check.yml`) fails, and GitHub emails you.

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
- **Risk**: strong counters they can still pick. Only half counts, because the win rates already include games where a brawler got countered
- **You** (with a player tag): how your best trophies on that brawler compare with your others, your recent wins with it, and missing gadgets, Star Powers or gears. Between -5 and +4

How much each part counts is a judgment call, so treat the score as a guide, not a win chance. It assumes a 1-2-2-1 pick order.

**Does it work?** The first picks were tested on 3.1 million picks from 1 January 2027, after the stats were made (games from [Brawl Time Ninja](https://brawltime.ninja/tier-list/ranked)). The top 5 on each map had a win rate 5.4 points above the average pick there. A plain tier list got 2.3. The best win rates of the last month, without rarely picked brawlers, also got 5.4, so for first picks the score is as good as those numbers and no better. Counting all of the risk instead of half got 5.0. Later picks, where counters matter, haven't been tested. `scripts/newgames.mjs` runs this test.

## Files

- `src/engine.mjs`: the scoring
- `src/explain.mjs` and `src/help.mjs`: the texts behind the explain buttons
- `src/coach.mjs`: tier lists, pick reviews, reviews of games you played, who's ahead, bans for your favourites and the practice bots
- `src/crew.mjs`: picks for a team of friends
- `src/builds.mjs`: which gadget, Star Power and gears to use
- `src/account.mjs`: turning a player lookup into personal picks and match results
- `worker/index.mjs`: the server code that looks up a player and keeps the API key private
- `worker/drafts.mjs`: the small database behind everyone's drafts. Cloudflare creates it on the first deploy, on the free plan. It keeps the newest 2,000
- `web/`: the website
- `web/img/`: brawler and map pictures
- `docs/`: the screenshots on this page
- `scripts/`: downloading stats and pictures, building and checking data, testing picks on newer games, building the site
- `scripts/auto.mjs`: the daily update, and `.github/workflows/check.yml`: the check that it still works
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

The other stats, and the builds, come from [BrawlZone](https://brawlzone.net), which samples Ranked battles through the official Brawl Stars API. They belong to BrawlZone, so ask them before using this for anything bigger than a personal tool.

Brawler and map pictures are Supercell's, downloaded unmodified through [Brawlify](https://brawlapi.com). Supercell's policy allows them in free fan content only, so don't charge for this site.

This material is unofficial and is not endorsed by Supercell. For more information see [Supercell's Fan Content Policy](https://www.supercell.com/fan-content-policy).
