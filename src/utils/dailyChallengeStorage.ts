import { previousDateKey } from './easternDate'
import type { Difficulty } from './mapboxUtils'

const STORAGE_KEY = 'satgueser.dailyChallenge.v1'

export interface DailyRoundResult {
  cityName: string
  displayName: string
  difficulty: Difficulty
  score: number
  elapsedSeconds: number
  // Wrong guesses this round (see WRONG_GUESS_PENALTY_SECONDS). Optional:
  // records saved before the penalty existed don't have it.
  wrongGuesses?: number
}

export interface DailyChallengeRecord {
  dateKey: string
  totalScore: number
  rounds: DailyRoundResult[]
}

export interface DailyChallengeStorage {
  version: 1
  lastCompleted?: DailyChallengeRecord
  streak: number
}

const EMPTY_STORAGE: DailyChallengeStorage = { version: 1, streak: 0 }

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

function isValidRecord(r: unknown): r is DailyChallengeRecord {
  if (!r || typeof r !== 'object') return false
  const rec = r as Record<string, unknown>
  return typeof rec.dateKey === 'string' && DATE_KEY_RE.test(rec.dateKey) &&
    typeof rec.totalScore === 'number' && Number.isFinite(rec.totalScore) &&
    Array.isArray(rec.rounds)
}

function isValidStorage(p: unknown): p is DailyChallengeStorage {
  if (!p || typeof p !== 'object') return false
  const s = p as Record<string, unknown>
  if (s.version !== 1) return false
  if (typeof s.streak !== 'number' || !Number.isInteger(s.streak) || s.streak < 0) return false
  return s.lastCompleted === undefined || isValidRecord(s.lastCompleted)
}

// Reads and validates whatever's in localStorage. Anything missing, corrupt,
// from a future/incompatible schema version, or the wrong shape falls back to
// an empty record rather than throwing — this is best-effort client state,
// not a source of truth that needs to fail loudly.
export function getDailyChallengeStorage(): DailyChallengeStorage {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return EMPTY_STORAGE
    const parsed = JSON.parse(raw)
    return isValidStorage(parsed) ? parsed : EMPTY_STORAGE
  } catch {
    return EMPTY_STORAGE
  }
}

// Best-effort write. localStorage can throw (QuotaExceededError, or
// SecurityError in locked-down/private contexts); callers run this inside the
// game-over effect, where an uncaught throw would unmount the whole app and
// skip the server submission. Returns whether the write stuck.
function setDailyChallengeStorage(storage: DailyChallengeStorage): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(storage))
    return true
  } catch {
    return false
  }
}

// Saves the server's authoritative streak over the optimistic local one, so a
// reload doesn't show a stale number. Write-guarded like the rest; ignores
// anything that isn't a non-negative integer.
export function saveStreak(streak: number): void {
  if (!Number.isInteger(streak) || streak < 0) return
  const storage = getDailyChallengeStorage()
  if (storage.streak === streak) return
  setDailyChallengeStorage({ ...storage, streak })
}

// Wipes today's completion (and the streak) so the Daily Challenge can be
// replayed. Dev/testing tool only — never called from the game itself.
export function resetDailyChallengeStorage(): void {
  localStorage.removeItem(STORAGE_KEY)
}

// "Completed" means completed on todayKey specifically: a record from an
// earlier day (e.g. a tab left open past midnight) is not today's completion.
export function getTodayStatus(todayKey: string): { completed: boolean; record?: DailyChallengeRecord } {
  const storage = getDailyChallengeStorage()
  const completed = storage.lastCompleted?.dateKey === todayKey
  return { completed, record: completed ? storage.lastCompleted : undefined }
}

// Persists a finished daily run and updates the streak. Always returns the
// updated record, even if the localStorage write fails (the caller still shows
// it for this session; it just won't survive a reload). Idempotent against
// being called twice for the same day (guards against React StrictMode's
// double-invoked dev effects re-triggering the completion effect).
export function recordCompletion(
  todayKey: string,
  result: { totalScore: number; rounds: DailyRoundResult[] }
): DailyChallengeStorage {
  const storage = getDailyChallengeStorage()
  if (storage.lastCompleted?.dateKey === todayKey) {
    return storage
  }

  const wasConsecutive = storage.lastCompleted?.dateKey === previousDateKey(todayKey)
  const nextStreak = wasConsecutive ? storage.streak + 1 : 1

  const updated: DailyChallengeStorage = {
    version: 1,
    lastCompleted: { dateKey: todayKey, ...result },
    streak: nextStreak,
  }
  setDailyChallengeStorage(updated)
  return updated
}
