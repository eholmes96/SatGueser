import { createClient } from '@supabase/supabase-js'
// The import attribute dates from when Vercel loaded this file unbundled:
// Node's native ESM loader requires it for JSON (ERR_IMPORT_ATTRIBUTE_MISSING
// otherwise). esbuild (scripts/build-api.mjs) now inlines the JSON into
// api/submit-daily.js, so it's no longer strictly needed, but it's harmless
// and keeps this file loadable unbundled.
import citiesV2Json from '../src/Cities_v2.json' with { type: 'json' }
import type { CityWithPoints } from '../src/utils/mapboxUtils'
import { buildDailyChallengeCities, DAILY_CHALLENGE_EPOCH_DATE_KEY } from '../src/utils/dailyChallenge'
import { scoreRound, ROUND_DURATION } from '../src/utils/scoring'
import { acceptedDailyDateKeys, daysBetween } from '../src/utils/easternDate'

// Server-side writer for a Daily Challenge submission — the trusted half of the
// anti-cheat design. The daily leaderboard is the app's one competitive surface,
// and the schema deliberately gives clients NO way to write public.daily_results
// (see the init migration). This function is that missing writer: it runs with
// the Supabase secret (service_role) key, but it does not trust the caller's
// numbers. It re-derives the score from the day's deterministic city set — the
// exact same buildDailyChallengeCities / scoreRound the browser ran — and only
// the value it computes itself is stored.
//
// Trust model: the client sends only each round's elapsedSeconds and
// wrongGuesses (wrong guesses only ever lower a score, so under-reporting them
// gains nothing faking elapsedSeconds couldn't already), plus the cityName it
// played, which is only a staleness check (see stale_client below). Difficulty
// (and thus the 1x/2x/3x multiplier) is re-derived here from the deterministic
// day, so a tampered client can't claim all-hard rounds; and the score curve is
// recomputed, so it can't inflate the total. What this design canNOT prove is
// that a guess was actually correct (the answers ship in the client bundle, and
// there's no per-guess server round-trip), so a determined reverse-engineer
// could still submit elapsedSeconds=0. That's the inherent ceiling for a
// client-authoritative-answer game; everything short of it is enforced here.
//
// Guests submit too, for the leaderboard: no session, but a random id their
// browser made up for the day (guestId). Their scores are worked out the same
// way and kept in their own table, with no account or streak involved.
//
// The one other number taken from the client is priorStreak (Dailies finished
// as a guest before signing in). Nothing can verify it, so it's capped at the
// number of days that have existed, and the database only honours it for an
// account's first recorded Daily.

const allCities = citiesV2Json as CityWithPoints[]

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// The slice of Vercel's Node request/response helpers this handler uses.
// Declared locally rather than importing the types from @vercel/node, which
// would pull that package's whole build toolchain into devDependencies.
interface VercelRequest {
  method?: string
  headers: { authorization?: string }
  body?: unknown
}
interface VercelResponse {
  status(code: number): { json(body: unknown): void }
}

interface SubmitBody {
  dateKey: string
  // cityName is absent from clients built before the staleness check existed.
  rounds: { elapsedSeconds: number; wrongGuesses?: number; cityName?: string }[]
  // Consecutive Dailies finished as a guest immediately before this one.
  priorStreak?: number
  // Without a session: who this guest is on the day's leaderboard. With one: the
  // id this browser may already have sent the same run under, before signing in.
  guestId?: string
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    // Misconfiguration, not a client error — surface clearly in logs.
    console.error('submit-daily: missing SUPABASE_URL or SUPABASE_SECRET_KEY')
    return res.status(500).json({ error: 'Server not configured' })
  }

  // --- Validate the payload (cheap checks first) ---------------------------
  // Done before the network getUser call below, so junk requests never reach
  // Supabase Auth.
  const body = req.body as SubmitBody | undefined
  const dateKey = body?.dateKey
  const rounds = body?.rounds

  // Submissions are only accepted for the current Eastern day (or, briefly
  // after midnight, the day that just ended — see MIDNIGHT_GRACE_MS). This
  // both stops back-filling old days and makes the streak math well-defined.
  if (!dateKey || !acceptedDailyDateKeys().includes(dateKey)) {
    return res.status(400).json({ error: 'Submission must be for the current daily date' })
  }
  if (!Array.isArray(rounds)) {
    return res.status(400).json({ error: 'rounds must be an array' })
  }

  // Rebuild the exact day the player saw and re-derive each round's difficulty.
  const cities = buildDailyChallengeCities(allCities, dateKey)
  if (rounds.length !== cities.length) {
    return res.status(400).json({ error: `Expected ${cities.length} rounds` })
  }

  // --- Authenticate the caller from their Supabase JWT ---------------------
  // No token at all is a guest, if they say which one. A token that turns out to
  // be bad is still refused, never treated as a guest.
  const authHeader = req.headers.authorization ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
  const guestId = typeof body?.guestId === 'string' && UUID_RE.test(body.guestId) ? body.guestId : null
  if (!token && !guestId) {
    return res.status(401).json({ error: 'Missing bearer token' })
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  let userId: string | null = null
  if (token) {
    const { data: userData, error: userError } = await admin.auth.getUser(token)
    if (userError || !userData.user) {
      return res.status(401).json({ error: 'Invalid session' })
    }
    userId = userData.user.id
  }

  // --- Reject a client that played a different city set --------------------
  // A tab opened before a deploy that edited Cities_v2.json holds an older
  // draw for today; scoring its times against our cities would apply the wrong
  // multipliers. When every round names its city, any mismatch is refused
  // without writing. Clients that don't send names (an older build during a
  // deploy) are scored as before.
  if (rounds.every(r => typeof r?.cityName === 'string')) {
    const mismatch = cities.findIndex((c, i) => rounds[i].cityName !== c.name)
    if (mismatch !== -1) {
      console.warn('submit-daily: stale client, city mismatch', { dateKey, round: mismatch })
      return res.status(409).json({ error: 'stale_client' })
    }
  }

  // --- Re-score every round server-side ------------------------------------
  const verifiedRounds = cities.map((city, i) => {
    // Only a real, finite number is a time. Number(null) is 0 (an instant,
    // maximum-score guess) and JSON.stringify turns NaN/Infinity into null, so
    // anything else (null, missing, string) is treated as a timeout.
    const raw = rounds[i]?.elapsedSeconds
    const elapsed = typeof raw === 'number' && Number.isFinite(raw)
      ? Math.min(Math.max(raw, 0), ROUND_DURATION)
      : ROUND_DURATION
    // Missing (pre-penalty client) or junk counts as no wrong guesses.
    const rawWrong = rounds[i]?.wrongGuesses
    const wrongGuesses = typeof rawWrong === 'number' && Number.isFinite(rawWrong) && rawWrong > 0
      ? Math.floor(rawWrong)
      : 0
    // scoreRound returns 0 for a timeout — the full clock ran out, or wrong
    // guesses ran the score clock out first — exactly as the client scored it.
    // Anything else is a correct guess on the shared time+penalty+difficulty curve.
    const score = scoreRound(elapsed, city.difficulty, wrongGuesses)
    return { difficulty: city.difficulty, elapsedSeconds: elapsed, wrongGuesses, score }
  })

  const totalScore = verifiedRounds.reduce((sum, r) => sum + r.score, 0)

  // --- A guest: a leaderboard row and nothing else --------------------------
  if (!userId) {
    const { error } = await admin.rpc('submit_guest_daily_run', {
      p_guest_id: guestId,
      p_date_key: dateKey,
      p_total_score: totalScore,
      p_rounds: verifiedRounds,
    })
    if (error) {
      console.error('submit-daily: submit_guest_daily_run failed', error)
      return res.status(500).json({ error: 'Failed to record submission' })
    }
    // A guest's streak is kept by their browser, not here.
    return res.status(200).json({ totalScore, rounds: verifiedRounds, currentStreak: 0, bestStreak: 0 })
  }

  // --- Persist atomically (insert + streak) via the service-role RPC -------
  const rawPrior = body?.priorStreak
  const priorStreak = typeof rawPrior === 'number' && Number.isInteger(rawPrior) && rawPrior > 0
    // Nobody can have played more days than existed before this one.
    ? Math.min(rawPrior, daysBetween(DAILY_CHALLENGE_EPOCH_DATE_KEY, dateKey))
    : 0

  const run = {
    p_user_id: userId,
    p_date_key: dateKey,
    p_total_score: totalScore,
    p_rounds: verifiedRounds,
  }
  // Only named when there is one, so an ordinary submission never depends on
  // whether the migration that added the parameter has been run yet.
  let { data, error } = await admin.rpc(
    'submit_daily_run',
    priorStreak > 0 ? { ...run, p_prior_streak: priorStreak } : run,
  )

  // PGRST202: PostgREST knows no function with that parameter (the migration
  // hasn't been run, or its schema cache is stale).
  if (priorStreak > 0 && error?.code === 'PGRST202') {
    console.error('submit-daily: submit_daily_run does not accept p_prior_streak', error)
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('last_daily_date_key')
      .eq('id', userId)
      .maybeSingle()
    // A carry-over happens only on an account's first recorded Daily. Writing
    // that Daily without it would use it up for good, so unless the account is
    // known to be past that, write nothing and let the client retry.
    if (profileError || !profile?.last_daily_date_key) {
      return res.status(503).json({ error: 'migration_pending' })
    }
    ;({ data, error } = await admin.rpc('submit_daily_run', run))
  }

  if (error) {
    console.error('submit-daily: submit_daily_run failed', error)
    return res.status(500).json({ error: 'Failed to record submission' })
  }

  // The run is the account's now, so the row it had on the leaderboard as a
  // guest's goes, or the player would be listed twice. Not worth failing a
  // recorded Daily over.
  if (guestId) {
    const { error: guestError } = await admin
      .from('guest_daily_results')
      .delete()
      .eq('guest_id', guestId)
      .eq('date_key', dateKey)
    if (guestError) console.error('submit-daily: could not remove the guest row', guestError)
  }

  // The RPC returns a single row: the user's authoritative streak after this run.
  const streak = Array.isArray(data) ? data[0] : data
  return res.status(200).json({
    totalScore,
    rounds: verifiedRounds,
    currentStreak: streak?.current_streak ?? 0,
    bestStreak: streak?.best_streak ?? 0,
  })
}
