import { ROUND_DURATION, WRONG_GUESS_PENALTY_SECONDS, scoreRound } from './scoring'
import type { Difficulty } from './mapboxUtils'

// A Daily left partway: saved as it's played, so leaving (×, reload, browser
// Back) locks in the finished rounds and resumes the current one with its
// clock where it stopped, instead of dealing a fresh attempt at the same five
// cities.

const STORAGE_KEY = 'satgueser.dailyProgress.v1'

// Scores are deliberately not stored: they're recomputed with scoreRound.
export interface DailyProgress {
  version: 1
  dateKey: string
  cityNames: string[]                                          // the day's 5, in order
  finished: { elapsedSeconds: number; wrongGuesses: number }[] // 0–5 rounds
  current: { elapsedSeconds: number; guesses: string[] }       // the round after those
}

function isElapsed(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= ROUND_DURATION
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every(s => typeof s === 'string')
}

function isProgress(p: unknown): p is DailyProgress {
  if (!p || typeof p !== 'object') return false
  const { version, dateKey, cityNames, finished, current } = p as Record<string, unknown>
  if (version !== 1 || typeof dateKey !== 'string' || !isStringArray(cityNames)) return false
  if (!Array.isArray(finished) || finished.length > cityNames.length) return false
  const roundsOk = finished.every(r => !!r && typeof r === 'object' &&
    isElapsed((r as Record<string, unknown>).elapsedSeconds) &&
    Number.isInteger((r as Record<string, unknown>).wrongGuesses) &&
    (r as { wrongGuesses: number }).wrongGuesses >= 0)
  if (!roundsOk || !current || typeof current !== 'object') return false
  const c = current as Record<string, unknown>
  return isElapsed(c.elapsedSeconds) && isStringArray(c.guesses)
}

function readStored(): DailyProgress | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isProgress(parsed) ? parsed : null
  } catch {
    return null
  }
}

function sameCities(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i])
}

// Null for another date, or for a different draw of the same date (a deploy
// changed the dataset): the saved rounds were about other cities.
export function loadDailyProgress(dateKey: string, cityNames: string[]): DailyProgress | null {
  const stored = readStored()
  return stored && stored.dateKey === dateKey && sameCities(stored.cityNames, cityNames) ? stored : null
}

const currentScoreClock = (p: DailyProgress) =>
  p.current.elapsedSeconds + p.current.guesses.length * WRONG_GUESS_PENALTY_SECONDS

// Never goes backwards, so a second tab that is behind can't roll the run back
// (and hand the player time or rounds again).
export function saveDailyProgress(p: DailyProgress): void {
  const stored = readStored()
  if (stored) {
    // 'YYYY-MM-DD' keys compare correctly as strings.
    if (stored.dateKey > p.dateKey) return
    if (stored.dateKey === p.dateKey && sameCities(stored.cityNames, p.cityNames)) {
      const ahead = stored.finished.length - p.finished.length
      if (ahead > 0 || (ahead === 0 && currentScoreClock(stored) > currentScoreClock(p))) return
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p))
  } catch {
    // Best-effort, like the completion record: the game goes on unsaved.
  }
}

// With a dateKey: only removes progress for that date or an earlier one, so a
// tab finishing yesterday's run after midnight can't delete today's.
export function clearDailyProgress(dateKey?: string): void {
  if (dateKey !== undefined) {
    const stored = readStored()
    if (stored && stored.dateKey > dateKey) return
  }
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage is blocked, so there is nothing saved to remove either.
  }
}

// What to save for a live Daily. `currentElapsed` is the round clock now. On
// the result screen the round just played already counts as finished.
export function snapshotDailyProgress(
  game: {
    phase: 'playing' | 'roundResult'
    dateKey: string
    cityNames: string[]
    roundElapsedTimes: number[]
    roundWrongGuesses: number[]
    wrongGuessNames: string[]
  },
  currentElapsed: number
): DailyProgress {
  // The round only ends on the next timer tick, so the clock can read just
  // past the limit; load would reject that and restart the whole Daily.
  const clamp = (seconds: number) => Math.min(Math.max(seconds, 0), ROUND_DURATION)
  return {
    version: 1,
    dateKey: game.dateKey,
    cityNames: game.cityNames,
    finished: game.roundElapsedTimes.map((elapsed, i) => ({
      elapsedSeconds: clamp(elapsed),
      wrongGuesses: game.roundWrongGuesses[i] ?? 0,
    })),
    current: game.phase === 'playing'
      ? { elapsedSeconds: clamp(currentElapsed), guesses: game.wrongGuessNames }
      : { elapsedSeconds: 0, guesses: [] },
  }
}

// The game state a Daily starts in, given what was saved (null: a fresh run).
// With every round finished it goes straight to the scorecard.
export function restoreDailyRun(progress: DailyProgress | null, cities: { difficulty: Difficulty }[]) {
  const finished = progress?.finished ?? []
  const done = finished.length >= cities.length
  const current = !done && progress ? progress.current : { elapsedSeconds: 0, guesses: [] }
  const roundScores = finished.map((r, i) => scoreRound(r.elapsedSeconds, cities[i].difficulty, r.wrongGuesses))
  const activeCityIndex = done ? cities.length - 1 : finished.length
  return {
    phase: done ? 'gameOver' as const : 'playing' as const,
    round: activeCityIndex + 1,
    activeCityIndex,
    roundScores,
    roundElapsedTimes: finished.map(r => r.elapsedSeconds),
    roundWrongGuesses: finished.map(r => r.wrongGuesses),
    totalScore: roundScores.reduce((sum, score) => sum + score, 0),
    wrongGuesses: current.guesses.length,
    wrongGuessNames: current.guesses,
    elapsedSeconds: current.elapsedSeconds,
    roundStartElapsed: current.elapsedSeconds,
  }
}

// The round number the menu offers to resume at, or null with nothing saved.
export function resumeRoundOf(progress: DailyProgress | null): number | null {
  return progress ? Math.min(progress.finished.length + 1, progress.cityNames.length) : null
}
