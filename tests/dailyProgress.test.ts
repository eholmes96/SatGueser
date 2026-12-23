import { describe, expect, it, vi } from 'vitest'
import {
  clearDailyProgress,
  loadDailyProgress,
  restoreDailyRun,
  resumeRoundOf,
  saveDailyProgress,
  snapshotDailyProgress,
  type DailyProgress,
} from '../src/utils/dailyProgress'
import { scoreRound, ROUND_DURATION } from '../src/utils/scoring'

const KEY = 'satgueser.dailyProgress.v1'
const DAY = '2026-11-17'
const NAMES = ['a', 'b', 'c', 'd', 'e']
const CITIES = (['easy', 'medium', 'hard', 'easy', 'medium'] as const).map(difficulty => ({ difficulty }))
const round = { elapsedSeconds: 4, wrongGuesses: 1 }

const progress = (finished = 0, elapsed = 0, guesses: string[] = [], over: Partial<DailyProgress> = {}): DailyProgress => ({
  version: 1,
  dateKey: DAY,
  cityNames: NAMES,
  finished: Array.from({ length: finished }, () => round),
  current: { elapsedSeconds: elapsed, guesses },
  ...over,
})
const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as DailyProgress | null

describe('loadDailyProgress', () => {
  it('returns what was saved for the same date and draw only', () => {
    saveDailyProgress(progress(2, 7.5, ['Paris']))
    expect(loadDailyProgress(DAY, NAMES)).toEqual(progress(2, 7.5, ['Paris']))
    expect(loadDailyProgress('2026-11-18', NAMES)).toBeNull()
    expect(loadDailyProgress(DAY, ['a', 'b', 'c', 'e', 'd'])).toBeNull()
  })

  it('rejects anything malformed', () => {
    const bad: unknown[] = [
      null,
      { ...progress(), version: 2 },
      { ...progress(), finished: null },
      { ...progress(6) },
      { ...progress(), finished: [{ elapsedSeconds: -1, wrongGuesses: 0 }] },
      { ...progress(), finished: [{ elapsedSeconds: 31, wrongGuesses: 0 }] },
      { ...progress(), finished: [{ elapsedSeconds: 3, wrongGuesses: 1.5 }] },
      { ...progress(), finished: [{ elapsedSeconds: 3, wrongGuesses: -1 }] },
      { ...progress(), finished: [null] },
      { ...progress(), current: { elapsedSeconds: '3', guesses: [] } },
      { ...progress(), current: { elapsedSeconds: 30.1, guesses: [] } },
      { ...progress(), current: { elapsedSeconds: 3, guesses: [1] } },
      { ...progress(), current: null },
    ]
    for (const value of bad) {
      localStorage.setItem(KEY, JSON.stringify(value))
      expect(loadDailyProgress(DAY, NAMES)).toBeNull()
    }
    localStorage.setItem(KEY, '{not json')
    expect(loadDailyProgress(DAY, NAMES)).toBeNull()
  })

  it('survives blocked storage', () => {
    const spies = (['getItem', 'setItem', 'removeItem'] as const).map(method =>
      vi.spyOn(localStorage, method).mockImplementation(() => { throw new Error('SecurityError') }))
    try {
      expect(() => saveDailyProgress(progress(1))).not.toThrow()
      expect(loadDailyProgress(DAY, NAMES)).toBeNull()
      expect(() => clearDailyProgress()).not.toThrow()
      expect(() => clearDailyProgress(DAY)).not.toThrow()
    } finally {
      spies.forEach(s => s.mockRestore())
    }
  })
})

describe('saveDailyProgress', () => {
  it('never goes backwards on the same draw', () => {
    saveDailyProgress(progress(2, 10))
    saveDailyProgress(progress(1, 20))
    saveDailyProgress(progress(2, 9))
    expect(stored()).toEqual(progress(2, 10))
    // A wrong guess counts on the score clock.
    saveDailyProgress(progress(2, 10, ['x']))
    saveDailyProgress(progress(2, 12))
    expect(stored()).toEqual(progress(2, 10, ['x']))
    saveDailyProgress(progress(3))
    expect(stored()).toEqual(progress(3))
  })

  it('keeps a later date, and replaces an earlier date or another draw', () => {
    saveDailyProgress(progress(3))
    const redrawn = progress(0, 0, [], { cityNames: ['v', 'w', 'x', 'y', 'z'] })
    saveDailyProgress(redrawn)
    expect(stored()).toEqual(redrawn)
    const next = progress(0, 1, [], { dateKey: '2026-11-18' })
    saveDailyProgress(next)
    saveDailyProgress(progress(4))
    expect(stored()).toEqual(next)
  })
})

describe('clearDailyProgress', () => {
  it('with a date, leaves a later day alone', () => {
    saveDailyProgress(progress(1))
    clearDailyProgress('2026-11-16')
    expect(stored()).not.toBeNull()
    clearDailyProgress(DAY)
    expect(stored()).toBeNull()
    saveDailyProgress(progress(1))
    clearDailyProgress('2026-11-18')
    expect(stored()).toBeNull()
    saveDailyProgress(progress(1))
    clearDailyProgress()
    expect(stored()).toBeNull()
  })
})

describe('snapshotDailyProgress', () => {
  const game = {
    phase: 'playing' as const,
    dateKey: DAY,
    cityNames: NAMES,
    roundElapsedTimes: [4, 4],
    roundWrongGuesses: [1, 1],
    wrongGuessNames: ['Paris'],
  }

  it('keeps the finished rounds when the clock has run past the limit at exit', () => {
    saveDailyProgress(snapshotDailyProgress(game, ROUND_DURATION + 0.1))
    const loaded = loadDailyProgress(DAY, NAMES)
    expect(loaded).toEqual(progress(2, ROUND_DURATION, ['Paris']))
    expect(restoreDailyRun(loaded, CITIES)).toMatchObject({ phase: 'playing', round: 3, roundStartElapsed: ROUND_DURATION })
  })

  it('counts the round on the result screen as finished, with a fresh current', () => {
    expect(snapshotDailyProgress({ ...game, phase: 'roundResult' }, 12)).toEqual(progress(2))
  })
})

describe('restoreDailyRun', () => {
  it('starts a fresh run at round 1', () => {
    expect(restoreDailyRun(null, CITIES)).toEqual({
      phase: 'playing', round: 1, activeCityIndex: 0,
      roundScores: [], roundElapsedTimes: [], roundWrongGuesses: [], totalScore: 0,
      wrongGuesses: 0, wrongGuessNames: [], elapsedSeconds: 0, roundStartElapsed: 0,
    })
  })

  it('restores the finished rounds, rescored, and the current one', () => {
    const scores = [scoreRound(4, 'easy', 1), scoreRound(4, 'medium', 1)]
    expect(restoreDailyRun(progress(2, 11.4, ['Paris', 'Rome']), CITIES)).toEqual({
      phase: 'playing', round: 3, activeCityIndex: 2,
      roundScores: scores, roundElapsedTimes: [4, 4], roundWrongGuesses: [1, 1],
      totalScore: scores[0] + scores[1],
      wrongGuesses: 2, wrongGuessNames: ['Paris', 'Rome'], elapsedSeconds: 11.4, roundStartElapsed: 11.4,
    })
  })

  it('goes to the scorecard when all five are finished', () => {
    const run = restoreDailyRun(progress(5), CITIES)
    expect(run).toMatchObject({ phase: 'gameOver', round: 5, activeCityIndex: 4 })
    expect(run.roundScores).toHaveLength(5)
  })
})

describe('resumeRoundOf', () => {
  it('names the round to resume at, capped at the last', () => {
    expect(resumeRoundOf(null)).toBeNull()
    expect(resumeRoundOf(progress())).toBe(1)
    expect(resumeRoundOf(progress(3))).toBe(4)
    expect(resumeRoundOf(progress(5))).toBe(5)
  })
})
