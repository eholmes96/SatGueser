# SatGueser — Claude Code project context

Satellite-zoom geography guessing game. Players watch a satellite view zoom out from a city/island and race to guess the location.

## Stack

- React 19 + TypeScript + Vite
- Mapbox GL JS (satellite reveal map)
- Supabase (Postgres + Auth, magic-link sign-in)
- oxlint for linting
- Vercel serverless function for server-authoritative daily scoring
- Deployed at satgueser.app

## npm scripts

| Command | Description |
|---|---|
| `npm run dev` | Start local dev server (Vite, port 5173) |
| `npm run build` | Type-check + Vite build + bundle API function |
| `npm run build:api` | Bundle `/api/submit-daily` from `functions-src/` via `scripts/build-api.mjs` |
| `npm run lint` | Run oxlint |
| `npm test` | Unit tests (vitest, `tests/`): scoring, Daily picks, dates/storage, geo, autocomplete, dataset invariants, the submit-daily handler |
| `npm run test:e2e` | Browser tests (Playwright, `e2e/`): a full game in all 5 modes on a fake clock, with Mapbox stubbed and Supabase off, plus Daily resume, map loading, phone layout, account and leaderboard tests |

## Env vars

Two prefix behaviors — important:

- **`VITE_`-prefixed** (`VITE_MAPBOX_TOKEN`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) are inlined by Vite at build time. Must be set in Vercel, not just `.env.local`. Changing one requires a rebuild.
- **Server-only** (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`) read at runtime by `/api/submit-daily`. Never add a `VITE_` prefix — the service-role key bypasses RLS and must never reach the browser.
- Leaving Supabase vars blank makes the game run fully as a guest on `localStorage`.

Copy `.env.example` → `.env.local` and set `VITE_MAPBOX_TOKEN` at minimum to get the map working locally.

## Architecture notes

### Game modes
Five modes: Daily Challenge, US Cities, Global Cities, Islands, Airports.

- **Daily Challenge** — fixed 5-city run (2 easy/2 medium/1 hard), deterministic per Eastern calendar day, one play/day (localStorage for guests, server-authoritative for signed-in players). 30/70 US-vs-non-US roll per round. Harder rounds worth more (2× medium, 3× hard). Wordle-style shareable result + streak counter. "Last 7 days" exclusion prevents repeat cities.
- **US Cities / Global / Islands** — random picks from datasets, personal history only (not leaderboard), per-difficulty personal bests.
- **Islands** — each island has its own satellite reveal zoom range (tuned by hand via `/dev` sandbox), two hints revealable as chat-style bubbles.
- **Wrong guesses (all modes)** — each adds `WRONG_GUESS_PENALTY_SECONDS` (10/3s = −100 × multiplier) to the score clock while the zoom runs on true time; the score clock reaching 30s ends the round as a 0-point timeout. `scoreRound` in `src/utils/scoring.ts` is the single source of truth for both the client and `/api/submit-daily`.
- **Resuming a Daily** — a part-played run is in localStorage under `satgueser.dailyProgress.v1` (`utils/dailyProgress.ts`); the finished record and streak are in `satgueser.dailyChallenge.v1`. Progress never goes backwards (a second tab can't roll it back), and scores aren't stored, only times and wrong guesses. A Daily is recorded and sent when round 5 ends, not at the Summary screen. Progress belongs to the browser, not the account: on a shared device the next person resumes it.
- **Airports** — per-airport zoom + hints like Islands; never in the Daily pool. Only mode with a 4th **Extreme** tier (`getDifficulties(mode)` in `difficultyConfig.ts` is the source of truth for which tiers a mode shows). Every tier needs ≥5 entries (`ROUNDS_PER_GAME`) or the game breaks.

### Round clock and map imagery
- One rule in `MapReveal`: **the picture is visible and zooming if and only if the round clock runs.** `onRoundStart` starts or resumes the clock, `onRoundPause` (`pauseTimer`) holds it, and the zoom is timed with `Date.now()` like the clock so the two can't drift.
- `utils/imageryHealth.ts` holds the counting rules for "is there a picture?" (tile loads and failures, unanswered requests, whether the raster source's TileJSON arrived). A failed TileJSON leaves no tiles, which mapbox-gl reports as all loaded, so don't rely on `areTilesLoaded()` alone. A camera move never refetches an errored tile, so `reloadSources` replaces the source. Not `source.reload()`: it refetches errored tiles too, but requests that never answered keep their slots, and once 16 hang the new ones are never sent.
- **Tile size** decides how much a round downloads. Every tile is the same 512px image; drawn at 512 CSS pixels (`NORMAL_TILES`) it's as sharp as a standard screen can show, at 256 it's for high-density screens on a fast connection, and at 1024 it's soft but arrives in time on a poor one. Each step up in size needs a third to a half of the data. `pickTileSize` (`utils/tileSize.ts`) picks one per round from the measured speed, and a round that falls behind drops a size.
- **Downloading ahead**: the zoom path is fixed, so `utils/zoomPath.ts` works out every tile it will show and when. `utils/tilePrefetch.ts` fetches them into the browser's HTTP cache (this round, then all of the next), using a URL copied from the map's own request, because a different token would miss the cache. It's only a head start: a tile that fails there is requested by the map as usual. The browser makes the map's request for a tile wait for one already out for it, so a download that hangs has to be dropped (`HUNG_AFTER`).
- **Waiting for a head start**: `utils/connectionSpeed.ts` measures the real speed, and `tilesToWaitFor` says how many tiles must arrive before the zoom can start without overtaking the rest. Under half a second isn't waited for, and it's never more than 6s after the opening picture is in (`BUFFER_TIMEOUT`). The menu's four tiles are only about 70KB, so the speed is often unknown when round 1 begins, and its tile size is picked again once enough has arrived. A running round pauses when a quarter of the picture has been missing for 1.5s, which on a phone with coarse tiles can be a single tile.
- Playwright's `page.route` turns the browser's HTTP cache off, so in the e2e tests the map asks again for tiles already fetched ahead. To measure real loading, use a local server with limited bandwidth instead, with `--ignore-certificate-errors-spki-list` (Chrome caches nothing from a certificate it was told to ignore).
- Retry before the first `load` needs `setStyle(url, { diff: false })`: with diffing, the same URL requests nothing.
- The hint thread is hidden while `MapReveal` shows a card or the loading notice (`onCoverChange`), or it would block Retry.
- The thread's height cap uses `--visible-height` (`hooks/useVisibleHeight.ts`), because iOS doesn't shrink `dvh` when the keyboard opens. Known limit: with a keyboard that only shrinks the visual viewport, the timer can be off screen above.
- Mapbox's terms require its logo and the "i" attribution to stay visible. They sit side by side in the strip under the guess box: `.mapboxgl-ctrl-bottom-left` in `index.css`, and the bottom bar's padding in `App.tsx`. Keep other UI out of that strip.

### Serverless API
`/api/submit-daily` is pre-bundled from `functions-src/` by `scripts/build-api.mjs` so it can reuse app scoring code without Vercel's per-file build choking on shared imports. It authenticates the player, re-derives the daily score server-side, and writes it with the service-role key. It accepts yesterday's date for 15 minutes after midnight Eastern (a run that straddles midnight), and answers 409 `stale_client` if the client's round `cityName`s don't match the day's draw. Cheap payload checks run before the Supabase Auth call. The `submit_daily_run` RPC ignores a date no later than the one the streak already counts, so a late submission can't reset it.

A guest's streak arrives as `priorStreak` and goes to the RPC as `p_prior_streak`, which is honoured only while the account has never recorded a Daily (once per account). It can't be verified, so it's capped at the days that have existed. If the database doesn't have the parameter yet, the handler answers 503 `migration_pending` rather than use up an account's first Daily without it.

Guests submit too, for the leaderboard only: no token, just a `guestId`. That goes to `guest_daily_results` through `submit_guest_daily_run`, with no streak. The id is random and lasts one day (`utils/guestId.ts`); it's the only proof a row is theirs, so nothing may return it. When the run later goes to an account, the same id goes with it and the guest's row is deleted, or the player would be listed twice.

**Who owns a run and its streak** (`utils/dailyChallengeStorage.ts`): anything credited to an account is that account's (`account`); days played signed out and not yet credited (`unclaimed`) go to the next account that signs in; anything a signed-in player finishes is theirs, even if the upload fails. `synced` marks a run the server has for an account; `sentAsGuest` one it has as a guest's, which can still go to an account. `lib/submitDaily.ts` does the sending: `syncDaily` applies these rules (with retries), and `watchDailySync` calls it on sign-in, reconnect and return to the tab.

### Supabase
Schema, RLS policies, and leaderboard/submit functions live in `supabase/migrations/`.

**Daily leaderboard**: `daily_leaderboard(p_date_key, p_guest_id)` returns the top 10 plus the caller's own row: place, score and one letter (the first of the email, null for a guest). Never return a name, email, user id or guest id from it, or answer for days before yesterday (anyone could list every day a letter has played). It's the one security-definer function meant to be public, so Supabase's Security Advisor lists it. `components/DailyLeaderboard.tsx` shows it on the Daily's game-over screen and recap only, and loads it again when a run has just been sent (`onDailySent`).

Supabase grants EXECUTE on every new `public` function to `anon` and `authenticated`, so it's callable via `/rest/v1/rpc/<name>` with the browser key. For any new `security definer` function that isn't meant to be a public API (trigger functions, service-role-only RPCs), add `revoke execute on function … from public, anon, authenticated;` in the same migration (see `submit_daily_run`, and `20261019000000_lock_down_security_definer_functions.sql`). `streak_leaderboard` is locked down too: no UI calls it, and it returns `display_name`, which defaults to the email prefix with no way to change it. Don't re-grant it as it is.

### Content datasets
- US Cities and Global Cities: all 151 cities live in `src/Cities_v2.json` (each with several candidate start points). US has 69 (16 easy / 30 medium / 23 hard); Global has 82 (20 easy / 20 medium / 42 hard). `src/data/*.ts` hold the autocomplete lists + coordinates, not the tiers.
- Islands: 51 islands (12 easy / 20 medium / 19 hard) in `src/data/islands.json` with per-island zoom ranges, two hints each
- Airports: 55 playable airports in `src/data/airports.json` (15 easy / 16 medium / 13 hard / 11 extreme) with per-airport zoom + hints; `src/data/busiestAirportsExtra.json` adds 67 autocomplete-only (non-playable) busiest airports
- Airports guess list: `src/data/worldAirports.json`, 4,010 guess-only airports (every OurAirports airport with an IATA code and scheduled service, plus the 122 above under their hand-written names), searchable by code, town, name and country. **Generated — don't edit by hand**: download OurAirports' `airports.csv` and `countries.csv` and run `node scripts/build-world-airports.mjs <folder>`; fix a bad name in `scripts/airport-name-fixes.json` and re-run. It's loaded as its own chunk when Airports mode is picked (`loadWorldAirportSuggestions` in `utils/airports.ts`), with the 122-entry list standing in until it arrives
- Wrong guesses show live distance + compass direction to the answer
- `normalize()` (`utils/textUtils.ts`) is the key for autocomplete and answer matching. It strips accents, folds letters that don't decompose (ø, ł, đ, ß and so on), curly apostrophes and dashes, and collapses spaces. Display names must stay unique after it (checked in `tests/data.test.ts`)

### `/dev` sandbox
Not linked from the game UI. (Separately, adding `?debug` to the game URL shows map errors and a live map/round readout; it's off for players.) Lets you preview and tune per-city/island satellite zoom and map style, with a mode toggle (US Cities / Global / Islands / Airports) and per-tier grouping (Easy/Medium/Hard, plus Extreme for Airports and Undetermined for Islands; empty groups are hidden). Has a "Reset Daily Challenge" button for replaying without waiting for midnight rollover.

### Blog
Markdown-based Tips & Tricks at `/blog` — frontmatter + `marked`, same content-as-data-file pattern as city/island datasets.

### Search engines
`scripts/seo.ts` (a Vite build plugin) writes `sitemap.xml` and an HTML file per blog page into `dist/`, so a new post needs nothing extra; a slug must be lowercase letters, digits and dashes. `renderPage` replaces tags in the built `index.html` and fails the build if one is missing. `usePageHead` keeps title, description and canonical right between views; the game's defaults are in both `index.html` and `Root.tsx`. Keep the opening screen's text (`HowToPlay`) accurate: it's what search engines read.

## Working conventions

- README.md has a "Version history" section (most-recent-first dated changelog). Check it before assuming something is not done. Update it the same way after finishing new work.
- Magic-link sign-in requires both the production URL and `http://localhost:5173/**` registered under Supabase → Authentication → URL Configuration.
- Run `npm run lint`, `npm test` and `npm run test:e2e` before pushing. In cloud sessions, set `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` for the e2e run; locally, `npx playwright install chromium` once.
- The e2e run starts two dev servers: Supabase off on `E2E_PORT` (default 5179), and on the next port one pointing at a made-up project, used by `e2e/accounts.spec.ts` and `e2e/leaderboard.spec.ts` with all requests stubbed (`e2e/supabase.ts`). Set `E2E_PORT` to run two suites on one machine.
- `tests/__golden__/` holds golden files: the Daily picks for every date to mid-2027, and autocomplete results for fixed queries. A failure there means a change altered which cities a day draws (which also changes server scoring) or how autocomplete ranks. Only regenerate with `npx vitest run -u` when that change is intended.
- The e2e tests find elements by `data-testid` (`timer-fill`, `direction-hint`, `wrong-guesses`), and by the map container's `data-state` (`idle`/`waiting`/`running`/`stalled`). Keep those attributes when refactoring.
