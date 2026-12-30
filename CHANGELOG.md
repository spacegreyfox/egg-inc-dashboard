# Changelog

## 1.5.0

- Added Collection with separate lifetime and current completion, discovery tracking, inventory details and 99 reference recipes.
- Added Space with active missions, fuel, fleet progression and searchable launch analytics.
- Added Career with two completion rates, performance charts, personal records and side-by-side attempts.
- Upgraded SQLite to version 2 with local archive storage and migration checks. Added on-demand local archive views without new calls to game servers.

## 1.4.0

- Added contract forecasts and a read-only boost planner with inventory, token waits, custom scenarios and three strategy rankings.
- Added teammate growth checks, team bonuses, activity, estimated Soul Mirror earnings and archived contract results with conditional season progress.
- Reused the existing collector, local history and dashboard API. No database migration or new game requests.

## 1.3.0

- Redesigned all six pages with top navigation, compact contract rows, collapsible alerts and a full-width home growth chart. Home farm contains habitat and offline details, Stats groups lifetime totals, and History expands to show exact observations.
- Tightened release checks to reject literal player IDs, including in filenames. The isolated demo and tests generate their own synthetic identifiers.
- Added an Overview attention panel for collection issues, your shipping limits, contract pace and deadline risks, with keyboard-accessible links to the relevant run/details.
- Added Population / Egg delivery rate comparison modes and last-reported production shares for all co-op members, using existing rate history with separate metric caches.
- Added stale/paused/offline and missing/zero-rate handling. No migration or new upstream requests.
- Added 15/30-minute and 3/6-hour population views, independent Overview zoom, finer population increments and time bounds fitted to actual readings.
- Added saved-reading and spacing explanations while preserving collection gaps and reported values.

## 1.2.0

- Added final-goal pace badges, anchored required rates, and finish margins on every contract card and selected detail panel. Amber begins at 90% time use, with stale/paused/offline and deadline states.
- Added grade-specific milestone rewards without claiming redemption.
- Added collapsible member production details, per-chicken laying conversion, shipping limits, provenance labels, and sorting with unavailable values last.
- Fixed narrow-screen table containment and improved goal tooltip placement and keyboard table access.
- Expanded tests to 65 cases. Existing history is preserved; no migration or additional upstream requests.

## 1.1.0

- Added shared next-milestone and final-goal ETA calculations, anchored to reported readings, with local completion times and live countdowns.
- Added stale/paused/offline, zero-rate, elapsed-estimate and deadline states without changing reported progress.
- Replaced contract tabs with summary cards for every active contract, ordered by deadline, with run-safe selection and isolated chart/member state.
- Removed the Overview's three-contract limit and added a four-contract synthetic demo.
- Expanded tests to 56 cases. No database migration or extra upstream requests required.

## 1.0.1

- Removed habitat capacity overlays from population charts; capacity values, occupancy bars and full-hab badges remain visible separately.
