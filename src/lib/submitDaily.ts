import { supabase } from './supabase'
import {
  assignStoredRun,
  getDailyChallengeStorage,
  markDailySynced,
  markSentAsGuest,
} from '../utils/dailyChallengeStorage'
import { acceptedDailyDateKeys } from '../utils/easternDate'
import { ensureGuestId, getGuestId } from '../utils/guestId'

// Client half of the daily submission. Sends the finished run to the
// /api/submit-daily Vercel Function, which authenticates the user, re-derives
// the score, and writes the leaderboard row + streak. We deliberately send only
// each round's elapsedSeconds and wrongGuesses — the server recomputes
// difficulty and score, so there's no point shipping (or trusting) the
// client's own totals. The city name rides along only so the server can tell
// when this client drew a different city set than it did (stale_client, 409).
//
// Guests (no Supabase session) send theirs too, under a random id, so that they
// are on the leaderboard. That changes nothing else about the run: their streak
// stays in localStorage, and signing in later still gives the run to the account.
//
// This is best-effort and non-blocking: a network/server error is swallowed so a
// failed sync never breaks the end-of-game UI. The record stays marked unsent,
// so syncDaily can send it again (on its own after a few seconds, then on
// watchDailySync's triggers) for as long as the server still accepts its date.

export interface DailySubmitResult {
  totalScore: number
  // Both 0 for a guest, whose streak the server doesn't keep.
  currentStreak: number
  bestStreak: number
}

// Requests in flight, runs the server has refused for good during this page
// load, and the retries left for failed ones, all keyed by user (or 'guest') and
// date.
const inFlight = new Map<string, Promise<DailySubmitResult | null>>()
const rejected = new Set<string>()
const retries = new Map<string, { failures: number; timer?: ReturnType<typeof setTimeout> }>()

// A phone locked during an upload comes back to a request that is still dying:
// the return to the tab joins it, so none of watchDailySync's triggers would try
// again once it has failed.
const RETRY_DELAYS_MS = [5_000, 30_000]

type OnStreak = (streak: number) => void

// Called whenever the server has just accepted a run, so the leaderboard on
// screen can show it. Returns a cleanup function.
const sentListeners = new Set<() => void>()
export function onDailySent(listener: () => void): () => void {
  sentListeners.add(listener)
  return () => { sentListeners.delete(listener) }
}

function retryLater(key: string, onStreak?: OnStreak) {
  const retry = retries.get(key) ?? { failures: 0 }
  if (retry.timer !== undefined || retry.failures >= RETRY_DELAYS_MS.length) return
  retry.timer = setTimeout(() => {
    retry.timer = undefined
    // Reads storage afresh and applies every skip rule, so it does no harm if
    // something else has sent the run meanwhile.
    syncDaily(getDailyChallengeStorage(), { onStreak })
  }, RETRY_DELAYS_MS[retry.failures++])
  retries.set(key, retry)
}

// Sends the stored Daily if it still needs sending and belongs to whoever is
// playing: the signed-in account, or a guest (see DailyChallengeStorage).
// `storage` is a parameter because at game over the save itself may have failed,
// and the run must still be sent. `justPlayed` means this player has this moment
// finished the run, signed in or not. `onStreak` gets the streak to show whenever
// this call learns a new one.
export async function syncDaily(
  storage = getDailyChallengeStorage(),
  { justPlayed = false, onStreak }: { justPlayed?: boolean; onStreak?: OnStreak } = {}
): Promise<DailySubmitResult | null> {
  if (!supabase) return null

  try {
    const { data: { session }, error } = await supabase.auth.getSession()
    // An expired session that can't be refreshed (offline) comes back as no
    // session plus an error. Who is playing is unknown, not "a guest".
    if (error) return null

    let run = storage
    if (justPlayed) {
      run = assignStoredRun(storage, session?.user.id ?? null)
      // Straight away, so another player's number doesn't stay on screen while
      // the request is out (or after it fails).
      if (run.streak !== storage.streak) onStreak?.(run.streak)
    }
    const userId = session?.user.id

    const last = run.lastCompleted
    if (!last || last.synced) return null
    if (!session && last.sentAsGuest) return null
    if (!acceptedDailyDateKeys().includes(last.dateKey)) return null
    // An account's run must not land in another one, nor on the leaderboard as a
    // guest's once its owner has signed out.
    if (run.account !== undefined && run.account !== userId) return null

    const key = `${userId ?? 'guest'}:${last.dateKey}`
    if (rejected.has(key)) return null
    let request = inFlight.get(key)
    if (!request) {
      // The days before this run that no account has had yet. The server only
      // honours them on an account's first Daily.
      const priorStreak = session ? (run.unclaimed ?? run.streak) - 1 : 0
      // With a session, only if this browser has had one today: the server then
      // removes the guest's row, so the player isn't listed twice.
      const guestId = session ? getGuestId(last.dateKey) : ensureGuestId(last.dateKey)

      request = (async () => {
        try {
          const res = await fetch('/api/submit-daily', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(session && { Authorization: `Bearer ${session.access_token}` }),
            },
            body: JSON.stringify({
              dateKey: last.dateKey,
              rounds: last.rounds.map(r => ({
                cityName: r.cityName,
                elapsedSeconds: r.elapsedSeconds,
                wrongGuesses: r.wrongGuesses ?? 0,
              })),
              ...(priorStreak > 0 && { priorStreak }),
              ...(guestId && { guestId }),
            }),
          })
          if (!res.ok) {
            // A bad payload or a stale client will be refused the same way again.
            if (res.status === 400 || res.status === 409) rejected.add(key)
            else retryLater(key, onStreak)
            console.warn('syncDaily: server rejected submission', res.status)
            return null
          }
          const result = (await res.json()) as DailySubmitResult
          if (userId) markDailySynced(last.dateKey, userId, result.currentStreak)
          else markSentAsGuest(last.dateKey)
          clearTimeout(retries.get(key)?.timer)
          retries.delete(key)
          sentListeners.forEach(listener => listener())
          return result
        } catch (err) {
          console.warn('syncDaily: request failed', err)
          retryLater(key, onStreak)
          return null
        } finally {
          inFlight.delete(key)
        }
      })()
      inFlight.set(key, request)
    }

    const result = await request
    // A guest's streak is the one in this browser.
    if (session && result && result.currentStreak >= 1) onStreak?.(result.currentStreak)
    return result
  } catch (err) {
    console.warn('syncDaily: failed', err)
    return null
  }
}

// Retries the stored Daily whenever it might now get through: on sign-in (or a
// session found at load), on reconnecting, and on returning to the tab. Returns
// a cleanup function.
export function watchDailySync(onStreak: OnStreak): () => void {
  if (!supabase) return () => {}

  let stopped = false
  const attempt = () => {
    if (stopped) return
    syncDaily(getDailyChallengeStorage(), { onStreak: streak => { if (!stopped) onStreak(streak) } })
  }

  const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
    // Deferred: calling supabase.auth from inside this callback can deadlock.
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') setTimeout(attempt, 0)
  })
  const onVisibility = () => {
    if (document.visibilityState === 'visible') attempt()
  }
  window.addEventListener('online', attempt)
  document.addEventListener('visibilitychange', onVisibility)

  return () => {
    stopped = true
    subscription.unsubscribe()
    window.removeEventListener('online', attempt)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
