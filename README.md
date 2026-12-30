# Farm Observatory · Egg, Inc. Dashboard

A local dashboard for your home farm, contract farms, co-op partners, and account stats. Runs on your computer at **http://localhost:8890**, records SQLite history while the server is running, and never requires an EID in source code or a URL.

This repository is the app, with synthetic demo data. **No player's account, saved game, EID, or recorded history is included.** Each player connects their own EID locally after starting it.

![Synthetic demo of Farm Observatory](docs/demo-redesign.jpg)

## Start on a Mac

1. Install **Node.js 24** from [nodejs.org](https://nodejs.org/).
2. Download this repository using **Code → Download ZIP**, then extract it into a folder you want to keep.
3. Double-click **Start Dashboard.command**. It installs the locked dependencies and builds the interface on the first launch. If macOS asks you to approve opening the downloaded script, use the terminal instructions below instead.
4. Open **http://localhost:8890**. Copy your EID from Egg, Inc.’s **Privacy & Data** screen and enter it into the local setup form.

For a preview without an account, double-click **Start Demo.command**. The demo is labeled and uses a separate database.

### Terminal setup

In the extracted repository folder:

```sh
npm ci --no-audit --no-fund
npm start
```

To use only synthetic sample data:

```sh
npm run demo
```

Node 24 is required for the built-in SQLite database. These commands also work on Linux; the double-click launchers are for macOS. Windows is not yet verified.

Keep the Terminal window running to collect observations. Collection continues with the browser closed, but pauses when the server stops or the computer sleeps. **Control-C** stops the server. Starting it again preserves history. No automatic startup or background installation is added.

Only one server can use port 8890. To preview the demo alongside a running dashboard on macOS/Linux:

```sh
DASHBOARD_PORT=8891 npm run demo
```

Then open http://localhost:8891. The port is local to that computer; it is not a hosted or publicly accessible dashboard.

## What it shows

- Home-farm population, habitat occupancy, actual purchased-upgrade rates, equipped artifacts, and active boosts.
- An expandable attention count for your shipping limits, contract risks and stale readings, with links to the relevant details.
- All active contracts at once, next-milestone ETAs with local completion times, delivered-egg milestones, and sortable co-op members.
- Final-goal pace badges, required production rate, finish margin, milestone rewards, and sortable member production bottlenecks.
- Switchable blue/red population and reported egg-delivery-rate history, plus each member’s share of team production.
- Blue/red population comparisons, recorded habitat capacity, occupancy bars, and **Habs full** badges.
- Account counters, selectable history ranges, exact saved values, and CSV export.
- Refresh/pause controls, 60/120/300-second collection, and explicit local-data deletion.

“Live” means checking the latest uploaded game data. The dashboard cannot force a game sync. Reported values and conditional forecasts are labeled separately. Read [features and accuracy limits](docs/FEATURES.md) for details.

![Synthetic contract details and milestones](docs/demo-milestones.jpg)

## Privacy

- Your EID is entered only in your local browser and stored in **`data/farm.sqlite`** on your own computer, alongside the latest game responses and normalized history.
- The server makes read-only gameplay requests directly to Auxbrain’s game API. No account data is sent to this repository, its owner, an analytics service, or a hosted relay.
- The server binds to IPv4 loopback and checks Host and Origin. EIDs are masked in public dashboard state; member identifiers are hashed before reaching history URLs. Request logging is disabled.
- Database files, exports, `.env` files, logs, dependencies, and build output are ignored by Git and excluded from release ZIPs.
- **Do not upload your `data/` folder, CSV exports, or screenshots of your real farm to issues or pull requests.** Use demo mode for screenshots. See [privacy and reporting](PRIVACY.md).

The database contains your private game information. To back it up, stop the server and copy it somewhere private. Settings lets you explicitly delete local records without changing your game. History begins when collection starts and is not reconstructed from earlier gameplay.

## Development

```sh
npm ci --no-audit --no-fund
npm test
npm run build
npm run privacy:check
```

`npm start` builds and serves the UI and API together. For Vite development, run the API with `DASHBOARD_DEV=1 node --import tsx server/index.ts`, then run `npm run dev` in another terminal. Vite proxies `/api` to port 8890.

All automated tests use synthetic fixtures and temporary/in-memory databases. CI checks Node 24 on macOS and Linux. To create a clean source ZIP from committed files:

```sh
npm run release:zip
```

The archive goes into the ignored `releases/` directory. The release checker rejects runtime data, local machine paths, likely credentials, and any complete EID in a file or filename. Always review a release before sharing it.

`DASHBOARD_DATA` can override the database path for isolated development. `DASHBOARD_PORT` changes the loopback port. The demo launcher always selects its separate demo database.

## Credits and ownership

An unofficial community companion, not affiliated with or endorsed by Auxbrain. Egg, Inc. and the game artwork belong to Auxbrain.

Research formulas and tables draw on [Wasmegg Carpet](https://github.com/wasmegg-carpet/egg). Protocol, artifact lookup code, and images were adapted from [EI Coop Assistant](https://github.com/Kaylier/ei-coop-assistant). Request envelope behavior was informed by [ei_worker](https://github.com/tylertms/ei_worker).

See [third-party notices](THIRD_PARTY_NOTICES.md) and [LICENSE](LICENSE) for attribution and license boundaries.

## Co-op insights in 1.4

Open **Contracts**, select a run and expand **Advanced forecasts** or **Boost planner** under the chart. **Production details** shows team effects, equipped Deflectors, token spending, recent changes and the estimated Soul Mirror earnings multiplier. **Stats → Contract history** lists archived runs. Scores require completed evaluations. Season rewards require a matching season, starting grade and confirmed points.

- The pace badge and flags still use reported data. The forecast assumes your current offline hatchery setup with no future check-ins. Your delivery stops at estimated silo expiry. It treats current team buffs as constant. Reported farm ages inferred from negative offsets are marked as estimates.
- Conservative holds teammate rates steady. Expected adds growth only for members with capacity, shipping headroom, a known silo window and four recent, uninterrupted, unboosted readings with positive slopes within 25% of the lowest. Extra teammate production ends at the silo limit. The threshold is a heuristic. Check-ins, unseen boosts and changing equipment can change the result.
- If the expected forecast alone succeeds, review the lowest-cost conservative backup before its estimated start time. Rankings compare supported combinations started together at the earliest feasible time. An activation assumes no additional gameplay benefit from opening the game. The latest backup start uses a minute grid. Projections never claim rewards, spend items or affect history.
- Custom choices are held in the tab per active run. The planner shows hypothetical shortages. Stale readings suppress recommendations. Sync in-game if a farm backup is too old. Solo and waiting farms need reported production before forecasts appear.
- Prices are standard single-item Golden Egg replacement estimates, excluding bundle discounts. Catalog references include the [Hatchery calculator](https://egginc.revealedgaming.com/Hatchery) and [community boost definitions](https://github.com/wasmegg-carpet/egg/blob/main/lib/farm/boosts.ts). Powerful Tachyon is excluded due to conflicting durations. Token-based contracts use permit slots when the legacy maximum is zero. Verify costs, active event effects and timing in-game before spending.

![Boost planner with synthetic contract data](docs/demo-planner.png)

## Collection, Space and Career in 1.5

The first launch upgrades SQLite in place. Close older copies of the server first. The upgrade creates a private recovery copy next to the database, checks the saved account and history, and removes the copy after validation. If migration fails, keep the database, WAL and recovery files together, close the app and resolve the reported error before retrying. Never publish these files. Deleting local data or confirming account replacement clears the archive too.

- **Collection** separates verified lifetime discoveries from current ownership. The first import sets a baseline. Later discoveries appear on your next visit. A tier discovery cannot prove which rarity you once owned. A missing earlier variant stays unknown. Select an item to inspect slots, stones, equipment, recipe status and single-craft shortages. Quantities use common items and exclude socketed stones from available materials. Virtue is separate.
- **Space** shows active missions, fuel, return estimates, fleet levels and launch history. Select a ship to filter the chart and table. Archived flights lack itemized loot. Capacity and targeting are descriptive. Countdown expiry waits for a new report. Star estimates use recorded launch points only and may omit older missions.
- **Career** lists attempts and personal records. Select two attempts for comparison. Contributions are the last uploaded amounts. Monthly success uses acceptance dates. The headline rate uses the best confirmed outcome per contract. The attempt rate counts confirmed replays individually. Both exclude cancellations and unknown outcomes. Historical grades, targets and evaluations may be missing. Recorded goal counts alone do not prove completion. Local charts require original matching samples.

The archive updates locally while the server runs, including when the browser is closed. It retains previously observed records through later omissions. It cannot reconstruct events or consumed items never present in observed data. Historical results, star estimates and recipe availability may differ from current game rules.

### Demo previews

![Collection encyclopedia using synthetic data](docs/demo-Collection.png)
![Mission Control using synthetic data](docs/demo-Space.png)
![Career using synthetic data](docs/demo-Career.png)
