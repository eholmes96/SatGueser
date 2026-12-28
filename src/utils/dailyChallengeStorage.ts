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
  // The server has this run, as an account's.
  synced?: boolean
  // The server has it as a guest's, for the leaderboard only. It still goes to
  // the next account that signs in.
  sentAsGuest?: boolean
}

export interface DailyChallengeStorage {
  version: 1
  lastCompleted?: DailyChallengeRecord
  streak: number
  // Who owns what: a run or streak day that has been credited to an account is
  // that account's. Anything played signed out and not yet credited goes to the
  // next account that signs in. Anything a signed-in player finishes is that
  // player's, even if the upload fails.
  //
  // The user id the latest run belongs to. Unset means it is a guest's.
  account?: string
  // How many consecutive Dailies ending at lastCompleted no account has been
  // credited with. Missing (saved by an older version) means all of them.
  unclaimed?: number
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

// The sync fields are bookkeeping: a junk value is dropped on its own rather
// than costing the player their record and streak.
function dropJunkSyncFields(storage: DailyChallengeStorage): DailyChallengeStorage {
  if (storage.account !== undefined && typeof storage.account !== 'string') delete storage.account
  const { unclaimed } = storage
  if (unclaimed !== undefined && !(Number.isInteger(unclaimed) && unclaimed >= 0)) delete storage.unclaimed
  const last = storage.lastCompleted
  if (last?.synced !== undefined && typeof last.synced !== 'boolean') delete last.synced
  if (last?.sentAsGuest !== undefined && typeof last.sentAsGuest !== 'boolean') delete last.sentAsGuest
  return storage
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
    return isValidStorage(parsed) ? dropJunkSyncFields(parsed) : EMPTY_STORAGE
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

// Records a successful sync of dateKey's run, in one write. If the stored
// record is for an earlier day (saving this run failed), the account and streak
// are still right but that record isn't what the server received; a later
// record is left alone altogether.
export function markDailySynced(dateKey: string, userId: string, streak: number): void {
  const storage = getDailyChallengeStorage()
  const last = storage.lastCompleted
  // 'YYYY-MM-DD' keys compare correctly as strings.
  if (last && last.dateKey > dateKey) return
  setDailyChallengeStorage({
    ...storage,
    account: userId,
    unclaimed: 0,
    streak: Number.isInteger(streak) && streak >= 1 ? streak : storage.streak,
    ...(last?.dateKey === dateKey && { lastCompleted: { ...last, synced: true } }),
  })
}

// Records that dateKey's run is on the leaderboard as a guest's.
export function markSentAsGuest(dateKey: string): void {
  const storage = getDailyChallengeStorage()
  const last = storage.lastCompleted
  if (last?.dateKey === dateKey) setDailyChallengeStorage({ ...storage, lastCompleted: { ...last, sentAsGuest: true } })
}

// Settles who the run just finished belongs to, given who is signed in (null for
// nobody). Pure.
export function assignRun(storage: DailyChallengeStorage, userId: string | null): DailyChallengeStorage {
  // A run the server already has was credited then, and stays with that account
  // (another tab can reach game over on a day that is already recorded).
  if (!storage.lastCompleted || storage.lastCompleted.synced) return storage
  const { account, ...guest } = storage
  if (userId === null) {
    // The days before this one stay with their account. The number on screen
    // keeps counting; only this day is a guest's.
    return account === undefined ? storage : { ...guest, unclaimed: 1 }
  }
  if (account === userId) return storage
  // The stored streak was another account's, so this player's starts over.
  if (account !== undefined) return { ...guest, account: userId, unclaimed: 1, streak: 1 }
  // A guest's earlier days are now this player's to carry over, even if this
  // upload fails.
  return { ...storage, account: userId }
}

// assignRun for the run in `run`, saved if that run is the stored one. If saving
// it failed, what's stored is an earlier day's and is left alone.
export function assignStoredRun(run: DailyChallengeStorage, userId: string | null): DailyChallengeStorage {
  const stored = getDailyChallengeStorage()
  const saved = run.lastCompleted !== undefined && stored.lastCompleted?.dateKey === run.lastCompleted.dateKey
  const assigned = assignRun(saved ? stored : run, userId)
  if (saved && assigned !== stored) setDailyChallengeStorage(assigned)
  return assigned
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
    unclaimed: wasConsecutive ? (storage.unclaimed ?? storage.streak) + 1 : 1,
    // A streak that restarts holds nothing from the old account's history.
    ...(wasConsecutive && storage.account !== undefined && { account: storage.account }),
  }
  setDailyChallengeStorage(updated)
  return updated
}
