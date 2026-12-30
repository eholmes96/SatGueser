# SatGueser

The hottest satellite based geography quiz game.

Watch a satellite view slowly zoom out from a city, island, or airport, and race the clock to guess where you're looking at before the reveal finishes.

## Gameplay

- Each game is 5 rounds. Every round shows a different place, starting fully zoomed in on a satellite view that gradually zooms out over 30 seconds.
- Type a guess into the autocomplete input — the sooner you guess correctly, the more points you score. Guessing after the timer runs out scores 0 for that round.
- The clock only runs while the satellite picture is showing. If the picture is slow to load or the connection drops, the clock waits, and a **Retry** button appears if it can't load. On a slow connection a round starts a few seconds later, once enough is downloaded to keep up with the zoom.
- **Difficulty**: Easy, Medium, or Hard, which controls how obscure the round's places are. Airports adds a fourth tier, **Extreme** ("Where?"), for places most people couldn't find on a map.
- **Mode**: Daily Challenge, US Cities, Global, Islands, or Airports — pick before you start.
  - US mode draws from well-known American metros; Global mode adds international cities and matches guesses regardless of accents (e.g. typing "sao paulo" still matches "São Paulo, Brazil").
  - Islands mode guesses real islands instead of cities, each revealed at its own zoom level (51 islands: 12 easy, 20 medium, 19 hard; a tiny island like Key West and a landmass like Greenland can't share one zoom range). An optional **Hint** button next to the guess input reveals up to two clues per island, shown as chat-style bubbles; hints don't cost points.
  - Airports mode guesses real airports, shown as "{City} {Airport Name} (IATA code)" (e.g. "Chicago O'Hare (ORD)") — type the city, the airport's name, its 3-letter IATA code or its country and any of them autocompletes to the right answer, with IATA-code matches ranked highest, then city, then airport name, then country. You can guess any of about 4,000 airports with scheduled passenger flights (from [OurAirports](https://ourairports.com/data/)), so a wrong guess near the answer can steer you in. Each airport reveals at its own much tighter zoom range than cities, starting on the terminal rather than the runway. Like Islands, airports have an optional **Hint** button that reveals up to two clues as chat-style bubbles. There are 55 airports across four tiers: Easy (the world's busiest hubs), Medium, Hard (known places with unfamiliar airports) and Extreme (places most players have never heard of). Extreme rounds score 4x.
  - Daily Challenge has no difficulty picker — everyone gets the same fixed 5-city set (2 easy/2 medium/1 hard, ~30% US/70% non-US) for the day, rotating at midnight Eastern time and playable once per day. If you leave partway, **Resume Daily Challenge** picks up where you stopped, in the same browser and on the same day. The result is recorded as soon as round 5 ends. Harder rounds score more (2x medium, 3x hard), and you can copy a shareable result once you finish. Airports is not part of the Daily Challenge pool.
- **New High Score** 🏅 — beating your personal best pops a banner on the game summary. Bests are tracked per mode and, for US/Global/Islands/Airports, per difficulty too (so each tier has its own record) — stored locally, so it works for guests too.

## Accounts, leaderboards & stats

Optional — the game is fully playable as a guest, with progress and streaks stored in `localStorage`. Sign in with a passwordless email magic link (the account bubble in the bottom-right corner; during a game on a phone it moves to the top-right) to:

- **Put your letter on the Daily leaderboard** — see below. Guests are on it too, as a "?".
- **Keep your streak across devices** — once you're signed in, streaks become server-authoritative. A streak you built as a guest carries over once, with the first Daily your account records, and if you finished today's Daily before signing in, it's sent to your account when you do.
- **See your Stats** — open the account menu → **Stats** for a Daily score-over-time line chart and per-difficulty Games/Best/Avg cards for US Cities, Global, Islands, and Airports (including Extreme). Press **Esc** or the × in the top left to close it.

**The Daily leaderboard** is shown with your Daily Challenge results: when you finish, and when you come back to them the same day. It lists that day's top 10, plus your own place if it's further down. Players are only an icon, the first letter of their email or "?" for a guest. Besides scores, that letter is all the database gives out: never a name, an email or an id, and nothing for days before yesterday. A guest's score is sent under a random id that the browser makes up for that one day. If they sign in later that day, their "?" is replaced by their letter. The all-time streak board exists in the database but isn't used, and is locked.

Daily Challenge submissions go through a Vercel serverless function (`/api/submit-daily`) that re-derives the score from the day's deterministic city set and writes it with the Supabase service role — so a daily score can't be faked from the browser. US, Global, Islands, and Airports games draw random places (not comparable across players), so they're recorded as personal history under row-level security rather than a leaderboard. The database schema, RLS policies, and leaderboard functions live in `supabase/migrations/`.

## Tech stack

- [React 19](https://react.dev/) + TypeScript, built with [Vite](https://vite.dev/)
- [Mapbox GL JS](https://docs.mapbox.com/mapbox-gl-js/guides/) for the satellite reveal map
- [Supabase](https://supabase.com/) — Postgres, passwordless Auth, and row-level security backing accounts, leaderboards, and stats (all optional; the app runs standalone without it)
- A [Vercel](https://vercel.com/) serverless function (`/api/submit-daily`) for server-validated daily scoring
- [oxlint](https://oxc.rs/docs/guide/usage/linter.html) for linting

## Getting started

```bash
npm install
cp .env.example .env.local
```

Edit `.env.local` and set `VITE_MAPBOX_TOKEN` to a Mapbox public token (get one free at [account.mapbox.com/access-tokens](https://account.mapbox.com/access-tokens/)). `.env.local` is gitignored and should never be committed. The Mapbox public token ships in the browser bundle, so URL-restrict it in the Mapbox dashboard to your production domain(s) and `http://localhost:5173`.

The backend (accounts, leaderboards, stats) is **optional** — leave the Supabase vars blank to run fully as a guest on `localStorage`. To enable it, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (the `sb_publishable_…` key, from your Supabase project's API settings) and apply the migrations in `supabase/migrations/` via the Supabase SQL editor, in filename order (never run an older one after a newer one). See `.env.example` for the full list.

```bash
npm run dev
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the local dev server |
| `npm run build` | Type-check (app, tooling and API function) and build for production (outputs to `dist/`, bundles `api/`) |
| `npm run build:api` | Bundle the `/api/submit-daily` function from `functions-src/` into `api/` |
| `npm run check:api` | Rebuild the API bundle and fail if the committed `api/` output is stale |
| `npm run preview` | Serve the production build locally, to verify before deploying |
| `npm run lint` | Run oxlint |
| `npm test` | Run the unit tests (Vitest) |
| `npm run test:e2e` | Run the Playwright end-to-end tests |

## Deployment

Deployed on [Vercel](https://vercel.com/). `vercel.json` rewrites all routes to `index.html` for correct SPA routing (the `/api` function takes precedence, so it isn't affected).

Environment variables to set in the Vercel project — note that the two prefixes behave differently:

- **`VITE_`-prefixed** (`VITE_MAPBOX_TOKEN`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) are **inlined by Vite at build time**, so they must be present on Vercel, not just in your local `.env.local`, and a change requires a rebuild.
- **Server-only** (`SUPABASE_URL` and `SUPABASE_SECRET_KEY`, the `sb_secret_…` service-role key) are read at runtime by the `/api/submit-daily` function. Never give these a `VITE_` prefix — the secret key bypasses row-level security and must never reach the browser bundle.

The `/api/submit-daily` function is pre-bundled from `functions-src/` into a self-contained file by `npm run build` (see `scripts/build-api.mjs`), so it can reuse the app's scoring code without Vercel's per-file build tripping over the shared imports. For magic-link sign-in to complete, add your production URL and `http://localhost:5173/**` under Supabase → Authentication → URL Configuration.

## Version history

No formal releases/tags yet — this is a running log of notable changes, most recent first.

**2026-12-30 — Make the site findable in search**

- Added `robots.txt`, a sitemap, canonical addresses and structured data.
- Each blog page is now built as its own HTML file, with its own title, description and text (`scripts/seo.ts`).
- The opening screen has a short **How to play** and a link to Tips & Tricks.
- `/dev` is marked `noindex`.

**2026-12-28 — A leaderboard for the Daily Challenge**

> **Before merging to production:** run `supabase/migrations/20261228000000_daily_leaderboard_with_guests.sql` in Supabase. Until it's run, results show "Couldn't load the leaderboard." and guests' scores aren't recorded.

- Your Daily results now show the day's top 10 beside them (below them on a phone), and your own place if it's further down. Equal scores share a place.
- Players appear only as an icon: the first letter of their email, or "?" if they're not signed in. The database function that used to return display names (which default to the part of the email before the @) is gone.
- Guests' Daily scores are now sent to the server, which works out the score itself, as it does for accounts. They're kept separately, under a random id that lasts one day. Signing in later the same day swaps the "?" for your letter. Someone could still play again as a new guest, for example in a private window, now knowing the answers.
- On phones the results card is a little tighter. The round scores used to run past its edge, and the top of the leaderboard now shows without scrolling.

**2026-12-25 — Much smoother on slow connections**
- The satellite picture is made of square tiles, and on a slow connection the zoom used to outrun them, leaving blank squares. Measured with real map images on a laptop-sized screen, during the first 12 seconds of a round: at 1.5 Mbps about 21% of the picture was blank, and at 0.7 Mbps about 53%. Now both are at or near zero.
  - **Bigger tiles:** about a third as many requests for the same sharpness on a standard screen. High-resolution screens get a slightly softer picture unless the connection is fast enough for the sharper one.
  - **Downloading ahead:** the game fetches the rest of the zoom before it's needed, then the whole next round while you play this one, so later rounds usually start right away.
  - **A head start when it's needed:** on a slow connection a round can wait a few seconds after its opening picture has arrived (6 at most), showing a percentage. On a good one it doesn't wait.
  - **Coarser instead of blank:** on a very slow connection the picture is softer. If the connection gets worse during a round, the clock pauses, catches up and goes on that way.
- When a single tile gets stuck, it's asked for again after 2 seconds. A stuck request can no longer hold up a round, and a round no longer starts in a tab that you've switched away from.
- The game downloads more than before if you guess quickly, because the rest of the zoom and the next round are fetched either way. Guessing after 5 seconds every round, a five-round game is about 24MB instead of 15MB on a laptop, and 20MB instead of 13MB on a phone. At 15 seconds a round it's about the same as before. With the browser's data saver on, the next round isn't fetched early.

**2026-12-23 — Mapbox's "i" button no longer hides behind the guess box**
- On phones the guess box covered most of the "i" button that shows the map credits, which Mapbox's terms require to stay visible. It now sits beside the Mapbox logo, in a strip under the guess box, and its text opens there too. The guess box is 8 to 9 pixels higher to make room. The same layout is used on every screen size.

**2026-12-23 — Phone fixes, resuming a Daily, and streaks that follow you**

> **Before merging to production:** run `supabase/migrations/20261223000000_carry_over_guest_streak.sql` in Supabase. It includes everything in `20261130000000_daily_streak_out_of_order_guard.sql`, so if that one was never run, skip it. **Never run the older file after the new one:** submissions would start failing. If that happens, run the new file again.

- **Phones:**
  - Hints and wrong-guess arrows now share one thread, in the order they appeared. It scrolls, so a long list no longer crowds out the rest of the screen.
  - During a game the account button moves to the top-right, so it no longer covers the Hint button.
- **The clock runs only while you can see the picture:**
  - "Loading satellite image…" shows during a slow load, and rounds start sooner when the image loads quickly.
  - If the connection drops, the clock pauses and a **Retry** button appears. The round also picks up by itself once the picture can load.
  - One piece of the picture that won't load no longer matters much: a round carries on without it, and at the start a stuck one usually delays things by about 3 seconds.
  - Retry now really starts the load over, and the guess box keeps the cursor.
- **Daily:**
  - Leaving partway (×, reload or Back) no longer starts over. **Resume Daily Challenge** keeps your finished rounds and continues the current one with the same time and wrong guesses.
  - It's recorded as soon as round 5 ends, so closing the tab on the last answer no longer loses the day or your streak.
- **Signing in:**
  - A guest streak carries over to your account, once, with the first Daily the account records.
  - Today's Daily, finished before signing in, is sent to your account.
  - A failed upload is tried again after a few seconds, and when you reconnect or come back to the tab, while the server still accepts that day.
- **Airports:** towns can be typed without special letters ("tromso" finds Tromsø, "lodz" finds Łódź), and El Oued's airport now has a readable name.
- **Also:**
  - Spaces alone no longer open suggestions, and extra spaces don't stop a match.
  - Curly apostrophes from phone keyboards work ("o’hare").
  - A sign-in link that fails now says so and asks for your email again.
  - Stats says when it couldn't load, with **Try again**, instead of showing no games.
  - Pressing × just after starting a game no longer leaves a blank menu.
- **Known limits:**
  - A part-played Daily belongs to the browser, so on a shared device the next person resumes it.
  - With a phone keyboard that only shrinks the visible area, the timer can be off screen above.

**2026-12-04 — Airports: guess any of 4,000 airports**
- Airports mode now lets you guess any of 4,010 airports with scheduled passenger flights, up from 122, including small regional and island airstrips. Answers are unchanged (still the 55 in `src/data/airports.json`). Before, 13 answers, Chicago O'Hare and Denver among them, had no other guessable airport within 300 miles; now Bora Bora has Raiatea 27 miles away, Madeira has Porto Santo, and Lukla has Tumling Tar.
- Type a country to list its airports ("Nepal", "Tuvalu"), plus a few other names: England, Scotland, Wales, Northern Ireland, USA, UAE, Svalbard, Hawaii, Alaska, the Canary and Balearic Islands, the Azores, Madeira, Sicily, Sardinia, Corsica and Tasmania.
- Suggestions now list every prefix match before any mid-word match, so "iran" shows Iran's airports before Tirana. Within that, bigger airports come first. The game's own answers are sorted by size like everything else, so they don't stand out at the top.
- The list comes from [OurAirports](https://ourairports.com/data/) (public domain). `scripts/build-world-airports.mjs` turns it into `src/data/worldAirports.json` with names in the game's style; `scripts/airport-name-fixes.json` fixes the 160 or so names the rules get wrong. The game's 122 existing airports keep their names.
- The list (about 130 KB compressed) is fetched only when you pick Airports mode, so the home page loads as before.

**2026-12-01 — Guess box clears after a wrong guess**
- A wrong guess now empties the text box (it still shakes red), so the next guess can be typed straight away. Covered by a new browser test that submits with the keyboard and with the mouse.

**2026-11-30 — Audit bug fixes**
- Applied every bug fix from section 1 of [`docs/audit-2026-11.md`](docs/audit-2026-11.md). The most important:
  - Daily no longer offers "New York, USA" (and 8 other twins), which was scored as a wrong guess.
  - The map diagnostics box that could show the answer now only appears with `?debug`.
  - Suggestions open above the input, so they're all visible on phones.
  - Headings are readable for light-mode users, with no white flash on load.
  - A missing WebGL or token shows an explanation instead of a blank page, and a top-level error boundary catches anything else.
  - Blocked browser storage no longer blanks the Daily game-over.
  - The round clock can no longer leak into the next round.
- **Server:**
  - The server accepts a Daily run that crosses midnight Eastern, with a 15-minute grace period.
  - It rejects a run played on a different city set (409) instead of mis-scoring it.
  - It treats a missing or non-numeric round time as a timeout.
  - New migration `20261130000000_daily_streak_out_of_order_guard.sql` stops a late run from resetting the streak. It needs to be run in Supabase.
- **Also:**
  - Tab no longer submits a guess, and Enter is ignored while typing with an input method.
  - The Enter shortcut no longer fires from the sign-in box or on key repeat.
  - The Daily tab refreshes when you come back to it the next day.
  - Four island hints that named their answer are reworded.
  - The Stats tabs wrap on phones.
  - The Mapbox attribution is no longer hidden behind the account bubble.
  - The × button no longer covers the round counter on phones.
  - The cards fit small phones.
  - The tab title resets after the blog, and the Blog link is hidden mid-round.
  - Sign out is per device and shows errors.
  - "Couldn't copy" appears when copying fails, and the input placeholders are per mode.
  - A `/dev` zoom freeze is fixed.
- Tests: 108 unit tests and 21 browser tests, 11 of them new and covering these fixes.

**2026-11-17 — Test suite and codebase audit**
- Added the project's first automated tests:
  - `npm test`: unit tests for scoring, the Daily draw, dates and storage, the arrows, autocomplete and the datasets, plus the Daily server function with Supabase mocked. Golden files pin the Daily picks for every date to mid-2027.
  - `npm run test:e2e`: browser tests that play a full game in all 5 modes on a controlled clock.
- Audited the whole codebase section by section. The full report, including the bug fixes and design changes waiting on a decision, is in [`docs/audit-2026-11.md`](docs/audit-2026-11.md).
- Applied the fixes that change nothing players see:
  - `submitGuess` now reports correct guesses reliably.
  - Scoring and saved data validate their inputs.
  - The map and guess input no longer re-render on every timer tick.
  - The result rows, badge and buttons are shared components.
  - Dead files, CSS and props are removed.
  - The blog's Markdown is hardened.
  - The server function is now type-checked in the build, with a new `npm run check:api` stale-bundle check.
- Dependencies:
  - `esbuild` is now declared; the API build had only been getting it by accident since October.
  - Vite 8.1.0 → 8.3.8, which fixes Vite's dev-server advisories.
  - The deprecated `@types/mapbox-gl` is removed.
  - `npm audit --omit=dev` reports 0. One dev-only `picomatch` advisory remains, with no fixed release yet.
- Docs: corrected dataset counts (51 islands; Airports added) and the leaderboard description; added Mapbox token URL-restriction guidance.

**2026-10-19 — Supabase security advisor fixes**
- New migration `20261019000000_lock_down_security_definer_functions.sql` revokes public/signed-in EXECUTE on the four `SECURITY DEFINER` functions the Security Advisor flagged. That fixes 8 warnings: each function was flagged once for anon and once for signed-in users.
  - `handle_new_user` and `rls_auto_enable` are trigger functions that were never meant to be called through the API. Both triggers keep working.
  - `daily_leaderboard` and `streak_leaderboard` aren't used by the app yet. Because display names default to the player's email prefix, leaving them public let anyone list players' email usernames. They're locked until a leaderboard UI ships; the migration comments include the re-grant.
- Removed the `@vercel/node` dev dependency, which was only used for two type names in `functions-src/submit-daily.ts` (now declared locally), and ran a non-breaking `npm audit fix` for Vite's helpers. `npm audit` went from 21 vulnerabilities to 0. All 21 were in build tooling that never shipped to players, and the API bundle is byte-identical.

**2026-10-05 — Wrong guesses cost points; arrows follow the flat map**
- In every mode, each wrong guess moves the round's score clock forward 3⅓ seconds, which works out to −100 points × the difficulty multiplier. The zoom keeps running on true time, so the map never jumps. The timer bar follows the score clock and drops visibly on each wrong guess. (Trialled on Islands first, then rolled out to US Cities, Global, Airports and Daily.)
- If wrong guesses run the score clock out before the 30 seconds are up, the round ends as Time's Up and scores 0.
- The game-over scorecard and the Daily recap card have a new red column between time and score showing each round's wrong guesses (`0`, `-1`, `-2`, …). The time column still shows the true time.
- Daily is still scored server-side: the client now sends each round's wrong-guess count, and `/api/submit-daily` re-scores with the same `scoreRound` (in `src/utils/scoring.ts`) the browser uses. Daily scores from before this change didn't include the penalty. The share-text squares are now coloured by the score clock, so a quick round full of wrong guesses no longer shares as 🟩.
- The wrong-guess arrow (all modes) now points the way the answer lies on a flat map, instead of the starting heading of the shortest route over the globe. Sardinia → Tasmania used to show ➡️ and Great Britain → New Zealand showed ⬆️ (over the pole); both now show ↘️. Distances are unchanged.

**2026-09-25 — Mobile menu layout & share preview**
- The five-tab mode selector now wraps onto two rows on narrow screens instead of running off the left edge of the phone.
- Difficulty tiles always sit two per row: Easy and Medium on top with Hard centred below, or a 2×2 grid for Airports.
- The link-preview card (`public/og-image.png` plus the page's title and description meta tags) now covers every mode. The pills read Cities, Islands and Airports. The title is "Guess the Place from Space", and the description says you can "compete across cities, islands, and airports". The image URL now carries a `?v=` version so chat apps stop showing their cached copy of the old card.

**2026-09-24 — Airports: 55 airports and a new Extreme tier**
- Airports grows from 15 to 55 airports (Easy 15, Medium 16, Hard 13, Extreme 11). The new additions include LHR, HND, JFK, PKX, YYZ, MAD, BOM, CAI, Lukla, Saba, Courchevel, Svalbard and Madeira. The easy/medium picks moved out of the autocomplete-only list of busy airports and became playable answers.
- Hard added Kathmandu, Malé, Bora Bora, Queenstown, Ushuaia and Reykjavík Keflavík: places you've heard of, with airports you haven't. Extreme added Funafuti, Lord Howe Island, Agatti, Leh and the Faroe Islands (Vágar): places most people can't find on a map.
- New **Extreme** tier ("Where?", ×4 score multiplier), Airports only. It's for places few people know at all, let alone their airports: Paro, Lukla, Skiathos, Mytilene, Saba and Courchevel. US/Global/Islands/Daily keep Easy/Medium/Hard.
- Other tier changes: Gibraltar moved to Medium. Barra and Saint Helena were removed because neither airport is visible on satellite imagery. Ushuaia was nudged west so the reveal doesn't open on a cloud over the runway. Svalbard was recentred, with its start zoom set to 15.
- New migration `20260924000000_extreme_difficulty.sql` widens the `game_results.difficulty` CHECK to accept `'extreme'`.

**2026-09-21 — Airports mode**
- Added Airports as a fifth game mode (Easy/Medium/Hard, like US/Global/Islands), launched with 15 hand-curated airports (5 per difficulty) spanning six continents. Answers display as "{City} {Airport Name} (IATA)", e.g. "Paris Charles De Gaulle (CDG)".
- Typing the city, the airport's proper name, or its 3-letter IATA code all autocomplete to the correct airport. Added a new prioritized-matching system (`src/utils/suggestionMatching.ts`) so an IATA-code match always ranks above a city-name match, which always ranks above an airport-name match — generalized from the existing US/Global/Islands/Daily autocomplete with no behavior change for those modes.
- Airports reveal at their own much tighter, hand-tuned per-airport zoom range (closer to the Islands pattern than the city default), framed to start on the terminal rather than the runway.
- Airports is intentionally excluded from the Daily Challenge pool. Added the same per-difficulty Games/Best/Avg Stats tracking, cross-device high scores, and wrong-guess distance/direction hints that US/Global/Islands already have.
- Also regenerated the pre-bundled `/api/submit-daily` serverless function, which had gone stale since 2026-07-20 and was missing the Global hard-tier cities added 2026-08-02 — that staleness meant server-side Daily Challenge scoring could have failed for any round drawing one of those newer cities.

**2026-07-19 — New High Score banner & Stats polish**
- Beating a personal best now shows a 🏅 "New High Score!" banner on the game summary, across all four modes. Bests are tracked per mode, and per difficulty for US/Global/Islands (Easy/Medium/Hard each have an independent record), stored in `localStorage` so it works for guests.
- The Stats page now closes on **Esc**, matching the top-left × button.

**2026-07-16 — Islands becomes a playable game mode**
- Islands joins Daily Challenge / US Cities / Global as a full fourth mode — same 5-round flow, difficulty picker, and scoring, with round results and personal history recorded just like US/Global.
- Each island reveals at its own satellite zoom range instead of the fixed city zoom, since islands span orders of magnitude in size (a landmass like Greenland vs. a speck like Key West).
- Added an optional **Hint** button beside the guess input, Islands-only: each click reveals one of an island's two clues as a chat-style bubble. Hints are free and don't affect scoring.
- Added a **Islands** tab to the Stats page (per-difficulty Games/Best/Avg cards, matching US/Global) and a database migration allowing `'islands'` as a recorded game mode.

**2026-07-13 — Islands dataset & dev sandbox**
- Built an initial Islands dataset (29 islands spanning the biggest, most populated, and most-visited lists worldwide) with coordinates, land area, length, two hints, and a per-island satellite reveal zoom range seeded from a logarithmic formula and hand-tuned per island.
- Added an Islands mode to the `/dev` sandbox (alongside US Cities and Global) for previewing and tuning each island's reveal zoom before it became playable, grouped into Easy/Medium/Hard/Undetermined.

**2026-07-08 — Accounts, leaderboards & stats**
- Added optional passwordless sign-in (Supabase Auth email magic link) via an account bubble in the bottom-right corner; the game still runs fully as a guest on `localStorage` when signed out or when Supabase isn't configured.
- Daily Challenge results are now submitted through a Vercel serverless function (`/api/submit-daily`) that authenticates the player, re-derives the score server-side from the day's deterministic city set, and writes it with the service role — so daily and streak leaderboards can't be spoofed from the client. Streaks became server-authoritative.
- Added public daily and all-time-streak leaderboards, exposed as security-definer functions that return only a display name and score (no email, user id, or raw round data).
- US Cities and Global games are now recorded to the player's personal history (direct insert under row-level security; these modes draw random cities, so they're personal stats rather than a leaderboard).
- Added a **Stats** page (opened from the account menu): a Daily score-over-time line chart, plus per-difficulty Games/Best/Avg cards for US Cities and Global that mirror the game's difficulty picker.
- Added the Supabase backend — schema, row-level security policies, and leaderboard/submit functions in `supabase/migrations/` — plus the `/api/submit-daily` serverless function and its build step.

**2026-07-06 — Daily Challenge mode**
- Added a Daily Challenge, shown as the first option in the mode selector: a fixed 5-city run (2 easy + 2 medium + 1 hard) that's identical for every player and rotates at midnight Eastern time, playable once per day via a local completion record (with a read-only recap shown if you reopen it after finishing).
- Each daily round independently rolls US vs. non-US at 30%/70% odds before picking a city, deduping the handful of cities that exist as both a US and a Global entry so the same real place can't be drawn twice in one day.
- Harder daily rounds now score more (medium 2x, hard 3x the normal time-based score), with an Easy/Medium/Hard column added to both the end-of-game breakdown and the recap card.
- Added a shareable, Wordle-style result (copy-to-clipboard with a per-round emoji row) and a day-streak counter.
- Added a "Reset Daily Challenge" button to the dev sandbox for replaying without waiting for the real midnight rollover.
- Rebalanced Global mode's difficulty mix to skew harder overall (was 20 easy/26 medium/16 hard, now 20/20/22), weighing both satellite-view distinctiveness and real-world name recognition rather than geography alone.

**2026-07-05 — Cleanup**
- Fixed error handler ordering in the map reveal component and removed leftover debug logging.

**2026-07-04 — Landmark accuracy pass**
- Replaced 106 landmark points across 68 cities that were geographically part of a metro area but too far from its actual urban core to feel connected to it — the worst offenders were international airports, typically built miles outside downtown by design.
- Removed the dev sandbox's legacy single-point dataset toggle (unused by the real game, which had fully moved to the multi-point data) and fixed the sandbox's mode toggle resetting every time you returned to the city picker.

**2026-07-03 — Multi-point cities & content expansion**
- Wired multi-point cities into real gameplay: every city now offers several candidate start landmarks instead of one fixed point, picked at random per round.
- Added 15 more US cities and 26 more global cities, and rebalanced several individual cities' difficulty ratings (including Beijing, Detroit, St. Louis, Lagos, Paris, and Cape Town) based on how recognizable they actually are from a satellite view.
- Added an exit button during play, fixed the last round skipping straight to the Game Over screen instead of showing its round-result card first, and made the mode toggle's button list derive from a single config object instead of a hardcoded list.

**2026-07-02 — Dev sandbox**
- Added a `/dev` sandbox route for manually tuning zoom and map style per city, fully decoupled from the game UI and never linked to from it.
- Added multi-point pilot data (multiple candidate landmarks per city) and wired it into the sandbox for preview, ahead of using it in real gameplay.

**2026-07-02 — Mobile fixes & preview-deployment handling**
- Fixed the on-screen keyboard covering the top status bar on iOS by switching to `100dvh` and restructuring the top/bottom bars as flex children instead of absolutely-positioned overlays.
- Fixed the difficulty tiles overflowing/clipping on narrow (~375px) screens.
- Added a distinct message (no Retry button) when Mapbox returns a 403 on a Vercel preview deployment, since the Mapbox token is intentionally restricted to production + localhost.

**2026-07-02 — Fairer city selection**
- Replaced a biased `sort(() => Math.random() - 0.5)` shuffle with a proper Fisher-Yates implementation.
- Games no longer repeat the immediately-previous game's cities (tracked per mode+difficulty), and global-mode rounds avoid two consecutive cities from the same country.

**2026-07-02 — Global cities mode & production readiness**
- Added a Global Cities mode (36 international cities) alongside the original US mode, with a mode toggle on the difficulty screen and accent-insensitive guess matching.
- Fixed a bug where submitting a correct guess via Enter (instead of a click) could skip the round-result popup.
- Added `vercel.json`, Open Graph/Twitter meta tags, a generated preview image, and a friendly retry UI for failed satellite image loads.
- Removed `ImageReveal.tsx`, a dead leftover from the pre-Mapbox-GL-JS static images implementation.

**2026-07-01 — Mapbox GL JS migration & UI polish**
- Replaced the old Static Images API reveal with a live Mapbox GL JS map (continuous zoom-out animation instead of stepped frames).
- The title now shrinks and stays visible above the difficulty picker instead of disappearing, and the guess input auto-focuses at the start of every round.

**2026-06-29 to 2026-06-30 — Foundation**
- Initial satellite zoom-reveal gameplay, full-screen game UI, difficulty selection, wrong-guess feedback, round results, and pre-deployment cleanup (gitignore hardening, env var setup).
