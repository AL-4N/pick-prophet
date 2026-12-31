# Pick Prophet

It sees the right pick before you do.

Enter the map, bans and picks from a Brawl Stars Ranked draft. It shows the best brawler to pick next and why.

It also shows their best picks on their turn, who each brawler beats and loses to, and who wins most on each map. You can mark drafts won or lost, share a draft as a link, undo with Cmd+Z or Ctrl+Z, and add the site to your phone's home screen.

It's a static website: no server, no accounts, nothing to install. Your draft, history and brawler list stay in your own browser. A shared link holds only the map, bans and picks.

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

## Run it on your computer

Needs Node 22 or newer.

    npm run draft                    text version, step by step
    npm run draft -- --rank mythic   weight to a rank: diamond, mythic, legendary, masters
    npm test                         run the tests
    npm run build                    build the website into dist/
    npx wrangler dev                 open the built site locally

## Update the stats

After a balance patch or a new season:

    npm run refresh

This takes about 10 minutes because it loads one page every 3 seconds to go easy on BrawlZone. It also gets pictures for anything new. Commit the changed files in `data/` and `web/img/` and push. It prints a note if there's a new brawler or map to rate in `data/traits.tsv` or `data/maps.tsv`, or a picture it couldn't find.

To get only missing pictures, run `node scripts/images.mjs`.

## How a score is built

Scores are in rough win-rate points.

- **Map**: win rate on this map, then the mode, then overall. Counts for less if only a brawler's mains play it
- **Counters**: matchups into their picks. 865 of 6,105 pairs are published numbers. The rest are estimates, which picked the right winner 77% of the time when tested on hidden pairs
- **Team-mates**: pairs and trios that win together, plus gaps like no long range or no tank damage
- **Risk**: strong counters they can still pick

How much each part counts is a judgment call. It hasn't been tested on full real drafts, so treat the score as a guide, not a win chance. It assumes a 1-2-2-1 pick order.

## Files

- `src/engine.mjs`: the scoring
- `web/`: the website
- `web/img/`: brawler and map pictures
- `scripts/`: downloading stats and pictures, building data, building the site
- `data/traits.tsv` and `data/maps.tsv`: hand-made ratings, fine to edit

## Credits

Stats come from [BrawlZone](https://brawlzone.net), which samples Ranked battles through the official Brawl Stars API. They belong to BrawlZone, so ask them before using this for anything bigger than a personal tool.

Brawler and map pictures are Supercell's, downloaded unmodified through [Brawlify](https://brawlapi.com). Supercell's policy allows them in free fan content only, so don't charge for this site.

This material is unofficial and is not endorsed by Supercell. For more information see [Supercell's Fan Content Policy](https://www.supercell.com/fan-content-policy).
