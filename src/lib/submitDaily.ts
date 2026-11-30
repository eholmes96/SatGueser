import { supabase } from './supabase'
import type { DailyRoundResult } from '../utils/dailyChallengeStorage'

// Client half of the daily submission. Sends the finished run to the
// /api/submit-daily Vercel Function, which authenticates the user, re-derives
// the score, and writes the leaderboard row + streak. We deliberately send only
// each round's elapsedSeconds and wrongGuesses — the server recomputes
// difficulty and score, so there's no point shipping (or trusting) the
// client's own totals. The city name rides along only so the server can tell
// when this client drew a different city set than it did (stale_client, 409).
//
// This is best-effort and non-blocking: guests (no Supabase session) simply
// skip it and keep their localStorage record, and a network/server error
// is swallowed so a failed sync never breaks the end-of-game UI.

export interface DailySubmitResult {
  totalScore: number
  currentStreak: number
  bestStreak: number
}

export async function submitDailyRun(
  dateKey: string,
  rounds: DailyRoundResult[]
): Promise<DailySubmitResult | null> {
  if (!supabase) return null

  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return null

    const res = await fetch('/api/submit-daily', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        dateKey,
        rounds: rounds.map(r => ({
          cityName: r.cityName,
          elapsedSeconds: r.elapsedSeconds,
          wrongGuesses: r.wrongGuesses ?? 0,
        })),
      }),
    })
    // A 409 (stale_client) is handled like any other rejection: the local
    // record stays, nothing is shown.
    if (!res.ok) {
      console.warn('submitDailyRun: server rejected submission', res.status)
      return null
    }
    return (await res.json()) as DailySubmitResult
  } catch (err) {
    console.warn('submitDailyRun: request failed', err)
    return null
  }
}
