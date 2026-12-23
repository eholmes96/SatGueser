import { describe, expect, it, vi } from 'vitest'
import { acceptedDailyDateKeys, daysBetween, getEasternDateKey, MIDNIGHT_GRACE_MS, previousDateKey } from '../src/utils/easternDate'
import { assignRun, assignStoredRun, getDailyChallengeStorage, getTodayStatus, markDailySynced, recordCompletion, resetDailyChallengeStorage } from '../src/utils/dailyChallengeStorage'
import { getHighScore, highScoreKey, recordHighScore } from '../src/utils/highScores'

describe('Eastern date keys', () => {
  it('rolls over at midnight Eastern, on both sides of the DST change', () => {
    // EDT (UTC-4) on 1 Nov 2026 until 2am; EST (UTC-5) afterwards.
    expect(getEasternDateKey(new Date('2026-11-01T03:59:00Z'))).toBe('2026-10-31')
    expect(getEasternDateKey(new Date('2026-11-01T04:01:00Z'))).toBe('2026-11-01')
    expect(getEasternDateKey(new Date('2026-11-02T04:30:00Z'))).toBe('2026-11-01')
    expect(getEasternDateKey(new Date('2026-11-02T05:01:00Z'))).toBe('2026-11-02')
    expect(getEasternDateKey(new Date('2027-03-14T04:59:00Z'))).toBe('2027-03-13')
  })

  it('accepts the previous day only during the grace period after midnight', () => {
    const midnight = Date.parse('2026-11-17T05:00:00Z') // 00:00 EST
    expect(acceptedDailyDateKeys(midnight + MIDNIGHT_GRACE_MS - 1)).toEqual(['2026-11-17', '2026-11-16'])
    expect(acceptedDailyDateKeys(midnight + MIDNIGHT_GRACE_MS)).toEqual(['2026-11-17', '2026-11-17'])
  })

  it('steps back across month and year boundaries', () => {
    expect(previousDateKey('2026-03-01')).toBe('2026-02-28')
    expect(previousDateKey('2028-03-01')).toBe('2028-02-29')
    expect(previousDateKey('2027-01-01')).toBe('2026-12-31')
  })

  it('counts whole days, including across DST', () => {
    expect(daysBetween('2026-07-06', '2026-07-06')).toBe(0)
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2)
    expect(daysBetween('2026-11-02', '2026-10-31')).toBe(-2)
    expect(daysBetween('2026-07-06', '2027-07-06')).toBe(365)
  })
})

const run = (totalScore: number) => ({
  totalScore,
  rounds: [{ cityName: 'x', displayName: 'X', difficulty: 'easy' as const, score: totalScore, elapsedSeconds: 3, wrongGuesses: 0 }],
})

describe('daily completion record', () => {
  it('starts a streak, extends it on consecutive days and resets after a gap', () => {
    expect(recordCompletion('2026-11-01', run(100)).streak).toBe(1)
    expect(recordCompletion('2026-11-02', run(200)).streak).toBe(2)
    expect(recordCompletion('2026-11-03', run(300)).streak).toBe(3)
    expect(recordCompletion('2026-11-05', run(400)).streak).toBe(1)
  })

  it('ignores a second completion on the same day', () => {
    recordCompletion('2026-11-01', run(100))
    const again = recordCompletion('2026-11-01', run(999))
    expect(again.lastCompleted?.totalScore).toBe(100)
    expect(again.streak).toBe(1)
  })

  it('reports whether today is done', () => {
    expect(getTodayStatus('2026-11-01').completed).toBe(false)
    recordCompletion('2026-11-01', run(100))
    expect(getTodayStatus('2026-11-01')).toMatchObject({ completed: true, record: { totalScore: 100 } })
    expect(getTodayStatus('2026-11-02').completed).toBe(false)
  })

  it('falls back to an empty record for corrupt or foreign data', () => {
    localStorage.setItem('satgueser.dailyChallenge.v1', '{not json')
    expect(getDailyChallengeStorage().streak).toBe(0)
    localStorage.setItem('satgueser.dailyChallenge.v1', JSON.stringify({ version: 99, streak: 50 }))
    expect(getDailyChallengeStorage().streak).toBe(0)
  })

  it('survives a failed localStorage write and still returns the record', () => {
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    try {
      const updated = recordCompletion('2026-11-01', run(100))
      expect(updated).toMatchObject({ streak: 1, lastCompleted: { dateKey: '2026-11-01', totalScore: 100 } })
      expect(() => markDailySynced('2026-11-01', 'user-a', 7)).not.toThrow()
    } finally {
      setItem.mockRestore()
    }
    expect(getTodayStatus('2026-11-01').completed).toBe(false) // nothing was saved
  })

  it('does not count an earlier day as completed today', () => {
    recordCompletion('2026-11-01', run(100))
    expect(getTodayStatus('2026-11-02')).toEqual({ completed: false, record: undefined })
  })

  it('can be reset', () => {
    recordCompletion('2026-11-01', run(100))
    resetDailyChallengeStorage()
    expect(getTodayStatus('2026-11-01').completed).toBe(false)
  })
})

describe('daily sync fields', () => {
  const DAILY_KEY = 'satgueser.dailyChallenge.v1'
  const put = (value: unknown) => localStorage.setItem(DAILY_KEY, JSON.stringify(value))

  it('marks a sent run, with the account and the server streak', () => {
    recordCompletion('2026-11-01', run(100))
    markDailySynced('2026-11-01', 'user-a', 12)
    expect(getDailyChallengeStorage()).toMatchObject({
      account: 'user-a', streak: 12, lastCompleted: { dateKey: '2026-11-01', totalScore: 100, synced: true },
    })
  })

  it('ignores a streak that is not a positive integer', () => {
    recordCompletion('2026-11-01', run(100))
    for (const junk of [0, -1, 2.5, NaN]) markDailySynced('2026-11-01', 'user-a', junk)
    expect(getDailyChallengeStorage()).toMatchObject({ account: 'user-a', streak: 1 })
  })

  it('leaves a later record alone', () => {
    recordCompletion('2026-11-02', run(100))
    const before = getDailyChallengeStorage()
    markDailySynced('2026-11-01', 'user-a', 12)
    expect(getDailyChallengeStorage()).toEqual(before)
  })

  it('keeps account and streak, but marks nothing, when the run itself was never saved', () => {
    recordCompletion('2026-11-01', run(100))
    markDailySynced('2026-11-02', 'user-a', 2)
    const stored = getDailyChallengeStorage()
    expect(stored).toMatchObject({ account: 'user-a', streak: 2 })
    expect(stored.lastCompleted?.synced).toBeUndefined()
  })

  it('carries the account on a consecutive day and drops it when the streak restarts', () => {
    recordCompletion('2026-11-01', run(100))
    markDailySynced('2026-11-01', 'user-a', 5)
    const next = recordCompletion('2026-11-02', run(200))
    expect(next).toMatchObject({ account: 'user-a', streak: 6 })
    expect(next.lastCompleted?.synced).toBeUndefined()
    const restarted = recordCompletion('2026-11-04', run(300))
    expect(restarted.streak).toBe(1)
    expect(restarted.account).toBeUndefined()
    expect(getDailyChallengeStorage().account).toBeUndefined()
  })

  it('counts the days no account has been credited with', () => {
    expect(recordCompletion('2026-11-01', run(100)).unclaimed).toBe(1)
    expect(recordCompletion('2026-11-02', run(100)).unclaimed).toBe(2)
    markDailySynced('2026-11-02', 'user-a', 9)
    expect(getDailyChallengeStorage().unclaimed).toBe(0)
    expect(recordCompletion('2026-11-03', run(100))).toMatchObject({ unclaimed: 1, streak: 10 })
    expect(recordCompletion('2026-11-05', run(100))).toMatchObject({ unclaimed: 1, streak: 1 })
  })

  it('reads a record from an older version as wholly unclaimed', () => {
    put({ version: 1, streak: 4, lastCompleted: { dateKey: '2026-11-01', totalScore: 100, rounds: [] } })
    expect(recordCompletion('2026-11-02', run(100))).toMatchObject({ unclaimed: 5, streak: 5 })
  })

  const base = { version: 1 as const, streak: 4, unclaimed: 3, lastCompleted: { dateKey: '2026-11-02', ...run(100) } }

  it('assigns a finished run to whoever is signed in', () => {
    expect(assignRun(base, null)).toBe(base)
    expect(assignRun(base, 'a')).toEqual({ ...base, account: 'a' })
    const owned = { ...base, account: 'a' }
    expect(assignRun(owned, 'a')).toBe(owned)
    expect(assignRun(owned, 'b')).toEqual({ ...base, account: 'b', unclaimed: 1, streak: 1 })
    expect(assignRun(owned, null)).toStrictEqual({ ...base, unclaimed: 1 })
  })

  it('never reassigns a run the server has, or a history with no run', () => {
    const sent = { ...base, account: 'a', lastCompleted: { ...base.lastCompleted, synced: true } }
    expect(assignRun(sent, 'b')).toBe(sent)
    expect(assignRun(sent, null)).toBe(sent)
    const none = { version: 1 as const, streak: 0 }
    expect(assignRun(none, 'a')).toBe(none)
  })

  it('saves the assignment only when the run itself was saved', () => {
    const yesterday = recordCompletion('2026-11-01', run(100))
    const unsaved = { ...base, account: 'a' }
    expect(assignStoredRun(unsaved, 'b')).toMatchObject({ account: 'b', streak: 1 })
    expect(getDailyChallengeStorage()).toEqual(yesterday)
    const saved = recordCompletion('2026-11-02', run(200))
    assignStoredRun(saved, 'b')
    expect(getDailyChallengeStorage()).toEqual({ ...saved, account: 'b' })
  })

  it('drops a junk sync field without discarding the record', () => {
    const record = { dateKey: '2026-11-01', totalScore: 100, rounds: [] }
    for (const unclaimed of ['2', -1, 1.5, null]) {
      put({ version: 1, streak: 4, account: 7, unclaimed, lastCompleted: { ...record, synced: 'yes' } })
      expect(getDailyChallengeStorage()).toStrictEqual({ version: 1, streak: 4, lastCompleted: record })
    }
  })
})

describe('high scores', () => {
  it('keys by mode and difficulty, with Daily on its own', () => {
    expect(highScoreKey('islands', 'hard')).toBe('islands-hard')
    expect(highScoreKey('daily', null)).toBe('daily')
  })

  it('only records a strictly higher score', () => {
    expect(recordHighScore('us-easy', 0)).toBe(false)
    expect(recordHighScore('us-easy', 500)).toBe(true)
    expect(recordHighScore('us-easy', 500)).toBe(false)
    expect(recordHighScore('us-easy', 400)).toBe(false)
    expect(recordHighScore('us-easy', 600)).toBe(true)
    expect(getHighScore('us-easy')).toBe(600)
    expect(getHighScore('us-hard')).toBe(0)
  })
})

describe('malformed saved data', () => {
  const put = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))
  const DAILY_KEY = 'satgueser.dailyChallenge.v1'
  const good = { dateKey: '2026-11-01', totalScore: 100, rounds: [] }

  it('falls back to the empty daily record on a bad shape', () => {
    const empty = { version: 1, streak: 0 }
    for (const bad of [
      { version: 1, streak: 'x' },
      { version: 1, streak: -1 },
      { version: 1, streak: 1.5 },
      { version: 1, streak: 1, lastCompleted: { ...good, rounds: null } },
      { version: 1, streak: 1, lastCompleted: { ...good, totalScore: 'a' } },
      { version: 1, streak: 1, lastCompleted: { ...good, dateKey: 'yesterday' } },
      { version: 1, streak: 1, lastCompleted: null },
      null,
    ]) {
      put(DAILY_KEY, bad)
      expect(getDailyChallengeStorage()).toEqual(empty)
    }
  })

  it('still loads valid saved data unchanged', () => {
    const saved = { version: 1, streak: 4, lastCompleted: good }
    put(DAILY_KEY, saved)
    expect(getDailyChallengeStorage()).toEqual(saved)
  })

  it('keeps only finite-number high scores', () => {
    put('satgueser.highScores', { 'us-easy': 300, 'us-hard': 'x', 'global-easy': null })
    expect(getHighScore('us-easy')).toBe(300)
    expect(getHighScore('us-hard')).toBe(0)
    expect(getHighScore('global-easy')).toBe(0)
  })
})
