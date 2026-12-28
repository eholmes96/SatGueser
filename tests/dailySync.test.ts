import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assignStoredRun, getDailyChallengeStorage, markDailySynced, recordCompletion, resetDailyChallengeStorage } from '../src/utils/dailyChallengeStorage'

// syncDaily / watchDailySync with Supabase and fetch replaced: who gets which
// stored run, what goes with it, and when it is retried. The storage is the
// real one (on the in-memory localStorage).
const mock = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('../src/lib/supabase', () => ({ get supabase() { return mock.client } }))

const TODAY = '2026-11-17'
const YESTERDAY = '2026-11-16'

let session: { access_token: string; user: { id: string } } | null
let authCallback: (event: string) => void
const unsubscribe = vi.fn()
const fetchMock = vi.fn()
let sync: typeof import('../src/lib/submitDaily')

const signIn = (id: string) => { session = { access_token: `jwt-${id}`, user: { id } } }
const respond = (status: number, currentStreak = 1) =>
  new Response(JSON.stringify({ totalScore: 100, currentStreak, bestStreak: currentStreak }), { status })
const sentBody = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body as string)
const sentToken = (call = 0) => fetchMock.mock.calls[call][1].headers.Authorization
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

const run = {
  totalScore: 100,
  rounds: [{ cityName: 'x', displayName: 'X', difficulty: 'easy' as const, score: 100, elapsedSeconds: 3, wrongGuesses: 2 }],
}

const daysBefore = (n: number) => new Date(Date.parse(`${TODAY}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

// `days` consecutive guest completions ending `ago` days before today.
function playUpToToday(days: number, ago = 0) {
  for (let i = days - 1; i >= 0; i--) recordCompletion(daysBefore(i + ago), run)
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date(`${TODAY}T17:00:00Z`))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  session = null
  mock.client = {
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (cb: (event: string) => void) => {
        authCallback = cb
        return { data: { subscription: { unsubscribe } } }
      },
    },
  }
  unsubscribe.mockReset()
  fetchMock.mockReset().mockImplementation(async () => respond(200))
  vi.stubGlobal('fetch', fetchMock)
  // A fresh module per test: what's in flight or refused is module state.
  vi.resetModules()
  sync = await import('../src/lib/submitDaily')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('syncDaily', () => {
  it('does nothing without Supabase or a completed run', async () => {
    expect(await sync.syncDaily()).toBeNull() // nothing completed
    signIn('a')
    expect(await sync.syncDaily()).toBeNull()
    playUpToToday(1)
    mock.client = null
    vi.resetModules()
    expect(await (await import('../src/lib/submitDaily')).syncDaily()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the run and records the server answer', async () => {
    playUpToToday(1)
    signIn('a')
    fetchMock.mockImplementation(async () => respond(200, 9))
    expect(await sync.syncDaily()).toMatchObject({ currentStreak: 9 })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/submit-daily')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer jwt-a')
    expect(sentBody()).toEqual({ dateKey: TODAY, rounds: [{ cityName: 'x', elapsedSeconds: 3, wrongGuesses: 2 }] })
    expect(getDailyChallengeStorage()).toMatchObject({ account: 'a', streak: 9, lastCompleted: { synced: true } })
    // Already synced for this user.
    expect(await sync.syncDaily()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends a date only while the server still accepts it', async () => {
    recordCompletion(YESTERDAY, run)
    signIn('a')
    expect(await sync.syncDaily()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    vi.setSystemTime(new Date(`${TODAY}T05:10:00Z`)) // 00:10 EST
    expect(await sync.syncDaily()).not.toBeNull()
  })

  it('sends the guest days before this run as priorStreak, once', async () => {
    playUpToToday(12)
    signIn('a')
    await sync.syncDaily()
    expect(sentBody().priorStreak).toBe(11)
  })

  it('sends no priorStreak for a history that already belongs to the account', async () => {
    recordCompletion(YESTERDAY, run)
    markDailySynced(YESTERDAY, 'a', 5)
    recordCompletion(TODAY, run)
    signIn('a')
    await sync.syncDaily()
    expect(sentBody()).not.toHaveProperty('priorStreak')
  })

  it("lets a second account upload a run it just played on the first one's device", async () => {
    recordCompletion(YESTERDAY, run)
    markDailySynced(YESTERDAY, 'a', 5)
    const updated = recordCompletion(TODAY, run)
    signIn('b')
    await sync.syncDaily(updated, { justPlayed: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody()).not.toHaveProperty('priorStreak')
    expect(getDailyChallengeStorage().account).toBe('b')
  })

  it('retries that run later, still without priorStreak, if the request failed', async () => {
    recordCompletion(YESTERDAY, run)
    markDailySynced(YESTERDAY, 'a', 5)
    const updated = recordCompletion(TODAY, run)
    signIn('b')
    fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    expect(await sync.syncDaily(updated, { justPlayed: true })).toBeNull()
    expect(getDailyChallengeStorage()).toMatchObject({ account: 'b', streak: 1 })
    expect(await sync.syncDaily()).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sentBody(1)).not.toHaveProperty('priorStreak')
  })

  it("does not upload one account's unsent run to another", async () => {
    signIn('a')
    fetchMock.mockImplementationOnce(async () => respond(500))
    await sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true })
    signIn('b')
    expect(await sync.syncDaily()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    signIn('a')
    expect(await sync.syncDaily()).not.toBeNull()
  })

  it("gives a run finished signed out on an account's device to the next sign-in", async () => {
    recordCompletion(YESTERDAY, run)
    markDailySynced(YESTERDAY, 'a', 5)
    const onStreak = vi.fn()
    await sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true, onStreak })
    expect(onStreak).not.toHaveBeenCalled() // the number on screen keeps counting
    expect(getDailyChallengeStorage()).toMatchObject({ streak: 6, unclaimed: 1 })
    signIn('p')
    await sync.syncDaily()
    expect(sentToken(1)).toBe('Bearer jwt-p')
    expect(sentBody(1)).not.toHaveProperty('priorStreak')
  })

  it("carries 30 guest days to a new account on a device another once used", async () => {
    recordCompletion(daysBefore(40), run)
    markDailySynced(daysBefore(40), 'q', 5)
    playUpToToday(30)
    signIn('p')
    await sync.syncDaily()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sentBody().priorStreak).toBe(29)
  })

  it('keeps the carry-over when the first upload fails', async () => {
    playUpToToday(11, 1)
    signIn('a')
    fetchMock.mockRejectedValueOnce(new TypeError('offline'))
    await sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true })
    await sync.syncDaily()
    expect(sentBody(1).priorStreak).toBe(11)
  })

  it('carries over a record saved by the old version', async () => {
    localStorage.setItem('satgueser.dailyChallenge.v1', JSON.stringify({
      version: 1, streak: 8, lastCompleted: { dateKey: TODAY, ...run },
    }))
    signIn('a')
    await sync.syncDaily()
    expect(sentBody().priorStreak).toBe(7)
  })

  it('tells the screen right away when the stored streak was another account\'s', async () => {
    recordCompletion(YESTERDAY, run)
    markDailySynced(YESTERDAY, 'a', 5)
    signIn('b')
    let answer!: (r: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>(resolve => { answer = resolve }))
    const onStreak = vi.fn()
    const done = sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true, onStreak })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(onStreak.mock.calls).toEqual([[1]])
    answer(respond(200, 3))
    await done
    expect(onStreak.mock.calls).toEqual([[1], [3]])
  })

  it('leaves ownership alone while the session cannot be read', async () => {
    recordCompletion(YESTERDAY, run)
    markDailySynced(YESTERDAY, 'a', 5)
    const updated = recordCompletion(TODAY, run)
    mock.client = { auth: { getSession: async () => ({ data: { session: null }, error: new Error('offline') }) } }
    vi.resetModules()
    await (await import('../src/lib/submitDaily')).syncDaily(updated, { justPlayed: true })
    expect(getDailyChallengeStorage()).toEqual(updated)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends a finished run even when saving it failed', async () => {
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    const updated = recordCompletion(TODAY, run)
    signIn('a')
    expect(await sync.syncDaily(updated, { justPlayed: true })).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    setItem.mockRestore()
  })

  it.each([400, 409])('does not try again after a %i', async status => {
    playUpToToday(1)
    signIn('a')
    fetchMock.mockImplementation(async () => respond(status))
    expect(await sync.syncDaily()).toBeNull()
    expect(await sync.syncDaily()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Only that user's run is given up on.
    signIn('b')
    await sync.syncDaily()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([401, 500, 503])('tries again after a %i', async status => {
    playUpToToday(1)
    signIn('a')
    fetchMock.mockImplementationOnce(async () => respond(status))
    expect(await sync.syncDaily()).toBeNull()
    expect(getDailyChallengeStorage().lastCompleted?.synced).toBeUndefined()
    expect(await sync.syncDaily()).not.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps one request in flight per user and date', async () => {
    playUpToToday(1)
    signIn('a')
    let answer!: (r: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>(resolve => { answer = resolve }))
    const first = sync.syncDaily()
    const second = sync.syncDaily()
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    answer(respond(200, 2))
    expect(await first).toMatchObject({ currentStreak: 2 })
    expect(await second).toMatchObject({ currentStreak: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("a guest's run", () => {
  it('is sent once, under a random id and without a streak', async () => {
    playUpToToday(3)
    expect(await sync.syncDaily()).not.toBeNull()
    expect(sentToken()).toBeUndefined()
    expect(sentBody()).toEqual({
      dateKey: TODAY,
      rounds: [{ cityName: 'x', elapsedSeconds: 3, wrongGuesses: 2 }],
      guestId: expect.stringMatching(UUID),
    })
    // Still a guest's, streak and all.
    expect(getDailyChallengeStorage()).toMatchObject({ streak: 3, unclaimed: 3, lastCompleted: { sentAsGuest: true } })
    expect(getDailyChallengeStorage()).not.toHaveProperty('account')
    expect(getDailyChallengeStorage().lastCompleted).not.toHaveProperty('synced')
    expect(await sync.syncDaily()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('still goes to the account that signs in, with its streak and the id to replace', async () => {
    playUpToToday(3)
    await sync.syncDaily()
    signIn('a')
    await sync.syncDaily()
    expect(sentToken(1)).toBe('Bearer jwt-a')
    expect(sentBody(1)).toMatchObject({ priorStreak: 2, guestId: sentBody().guestId })
    expect(getDailyChallengeStorage()).toMatchObject({ account: 'a', lastCompleted: { synced: true } })
    // Signed out again, it's the account's and stays off the board as a guest's.
    session = null
    await sync.syncDaily()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("is never made of an account's run whose owner has signed out", async () => {
    signIn('a')
    fetchMock.mockImplementationOnce(async () => respond(500))
    await sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true })
    session = null
    expect(await sync.syncDaily()).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps its id when it is sent again or the day is replayed, but not the next day', async () => {
    playUpToToday(1)
    fetchMock.mockImplementationOnce(async () => respond(500))
    await sync.syncDaily()
    expect(getDailyChallengeStorage().lastCompleted?.sentAsGuest).toBeUndefined()
    await sync.syncDaily()
    resetDailyChallengeStorage()
    await sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true })
    vi.setSystemTime(new Date('2026-11-18T17:00:00Z'))
    await sync.syncDaily(recordCompletion('2026-11-18', run), { justPlayed: true })
    const ids = fetchMock.mock.calls.map((_, i) => sentBody(i).guestId)
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).toBe(ids[0])
    expect(ids[3]).toMatch(UUID)
    expect(ids[3]).not.toBe(ids[0])
  })

  it('keeps its id for as long as the page is open when it cannot be stored', async () => {
    // An older day's id is still readable, as when the storage is full.
    localStorage.setItem('satgueser.guestId.v1', JSON.stringify({ dateKey: YESTERDAY, id: 'old' }))
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    const updated = recordCompletion(TODAY, run)
    await sync.syncDaily(updated)
    await sync.syncDaily(updated)
    expect(sentBody().guestId).toMatch(UUID)
    expect(sentBody(1).guestId).toBe(sentBody().guestId)
  })

  it.each(['junk', '{"dateKey":"2026-11-17"}', 'null', '[]'])('makes a new id when the stored one is %s', async stored => {
    localStorage.setItem('satgueser.guestId.v1', stored)
    playUpToToday(1)
    await sync.syncDaily()
    expect(sentBody().guestId).toMatch(UUID)
  })
})

describe('onDailySent', () => {
  it("fires when a run is recorded, a guest's or an account's, and not otherwise", async () => {
    const onSent = vi.fn()
    const stop = sync.onDailySent(onSent)
    playUpToToday(1)
    fetchMock.mockImplementationOnce(async () => respond(500))
    await sync.syncDaily()
    expect(onSent).toHaveBeenCalledTimes(0)
    await sync.syncDaily()
    expect(onSent).toHaveBeenCalledTimes(1)
    signIn('a')
    await sync.syncDaily()
    expect(onSent).toHaveBeenCalledTimes(2)
    await sync.syncDaily() // nothing left to send
    expect(onSent).toHaveBeenCalledTimes(2)

    stop()
    localStorage.clear()
    playUpToToday(1)
    await sync.syncDaily()
    expect(onSent).toHaveBeenCalledTimes(2)
  })
})

describe('retrying a failed upload', () => {
  const calls = async (ms: number, n: number) => {
    await vi.advanceTimersByTimeAsync(ms)
    expect(fetchMock).toHaveBeenCalledTimes(n)
  }

  beforeEach(() => {
    playUpToToday(1)
    signIn('a')
    fetchMock.mockImplementation(async () => respond(500))
  })

  it('tries again after 5s, then 30s, then stops', async () => {
    await sync.syncDaily()
    await calls(4_999, 1)
    await calls(1, 2)
    await calls(29_999, 2)
    await calls(1, 3)
    await calls(600_000, 3)
    // A later trigger still sends, without starting the timers over.
    await sync.syncDaily()
    await calls(600_000, 4)
  })

  it('reports the streak of a retry that gets through', async () => {
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('offline') })
    fetchMock.mockImplementation(async () => respond(200, 6))
    const onStreak = vi.fn()
    await sync.syncDaily(undefined, { onStreak })
    await calls(5_000, 2)
    expect(onStreak.mock.calls).toEqual([[6]])
    await calls(600_000, 2)
  })

  it("tries a guest's run again too", async () => {
    session = null
    await sync.syncDaily()
    await calls(5_000, 2)
    await calls(30_000, 3)
  })

  it('sends nothing more once something else has sent the run', async () => {
    await sync.syncDaily()
    fetchMock.mockImplementation(async () => respond(200))
    await sync.syncDaily()
    await calls(600_000, 2)
  })

  it('applies the ownership rule to the retry', async () => {
    await sync.syncDaily(getDailyChallengeStorage(), { justPlayed: true })
    signIn('b')
    await calls(600_000, 1)
  })

  it.each([400, 409])('does not retry a %i', async status => {
    fetchMock.mockImplementation(async () => respond(status))
    await sync.syncDaily()
    await calls(600_000, 1)
  })
})

// The ownership rule, case by case. The history ends at a 3-day streak; then
// today's run is finished by a guest, A or B, the next day or after a gap.
// Every upload fails, so what is stored is what the rule decided, not the server.
describe('who owns the run just finished', () => {
  const histories = {
    'a guest\'s': (ago: number) => playUpToToday(3, ago),
    'synced to A': (ago: number) => {
      playUpToToday(3, ago)
      markDailySynced(daysBefore(ago), 'a', 3)
    },
    'A\'s, upload failed': (ago: number) => {
      playUpToToday(3, ago)
      assignStoredRun(getDailyChallengeStorage(), 'a')
    },
  }

  // [history, player, days back to it, account, unclaimed, streak, priorStreak
  // sent (null: a guest's, sent for the leaderboard only; 0: sent without one)]
  it.each([
    ['a guest\'s', null, 1, undefined, 4, 4, null],
    ['a guest\'s', 'a', 1, 'a', 4, 4, 3],
    ['a guest\'s', 'b', 1, 'b', 4, 4, 3],
    ['synced to A', null, 1, undefined, 1, 4, null],
    ['synced to A', 'a', 1, 'a', 1, 4, 0],
    ['synced to A', 'b', 1, 'b', 1, 1, 0],
    ['A\'s, upload failed', null, 1, undefined, 1, 4, null],
    ['A\'s, upload failed', 'a', 1, 'a', 4, 4, 3],
    ['A\'s, upload failed', 'b', 1, 'b', 1, 1, 0],
    ['a guest\'s', null, 2, undefined, 1, 1, null],
    ['a guest\'s', 'a', 2, 'a', 1, 1, 0],
    ['a guest\'s', 'b', 2, 'b', 1, 1, 0],
    ['synced to A', null, 2, undefined, 1, 1, null],
    ['synced to A', 'a', 2, 'a', 1, 1, 0],
    ['synced to A', 'b', 2, 'b', 1, 1, 0],
    ['A\'s, upload failed', null, 2, undefined, 1, 1, null],
    ['A\'s, upload failed', 'a', 2, 'a', 1, 1, 0],
    ['A\'s, upload failed', 'b', 2, 'b', 1, 1, 0],
  ] as const)('history %s, played by %s %i day(s) later', async (history, player, ago, account, unclaimed, streak, prior) => {
    histories[history](ago)
    if (player) signIn(player)
    fetchMock.mockImplementation(async () => respond(500))
    await sync.syncDaily(recordCompletion(TODAY, run), { justPlayed: true })

    const stored = getDailyChallengeStorage()
    expect([stored.account, stored.unclaimed, stored.streak]).toEqual([account, unclaimed, streak])
    expect(sentToken()).toBe(player ? `Bearer jwt-${player}` : undefined)
    expect(sentBody().priorStreak ?? 0).toBe(prior ?? 0)
    // An id the server would take for a guest only ever goes with a guest's run.
    expect('guestId' in sentBody()).toBe(prior === null)
  })
})

describe('watchDailySync', () => {
  let win: EventTarget
  let doc: EventTarget & { visibilityState: string }

  beforeEach(() => {
    win = new EventTarget()
    doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
    vi.stubGlobal('window', win)
    vi.stubGlobal('document', doc)
    playUpToToday(1)
    signIn('a')
    // Keeps failing, so every trigger is a new attempt.
    fetchMock.mockImplementation(async () => respond(500))
  })

  const attempts = async (n: number) => {
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(n)
  }

  it('tries on sign-in, reconnect and return to the tab, until cleaned up', async () => {
    const onSynced = vi.fn()
    const stop = sync.watchDailySync(onSynced)
    authCallback('INITIAL_SESSION')
    expect(fetchMock).not.toHaveBeenCalled() // deferred out of the auth callback
    await attempts(1)
    authCallback('TOKEN_REFRESHED')
    await attempts(1)
    authCallback('SIGNED_IN')
    await attempts(2)
    doc.dispatchEvent(new Event('visibilitychange'))
    await attempts(2)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    await attempts(3)
    fetchMock.mockImplementation(async () => respond(200, 4))
    win.dispatchEvent(new Event('online'))
    await attempts(4)
    await vi.waitFor(() => expect(onSynced).toHaveBeenCalledWith(4))

    stop()
    expect(unsubscribe).toHaveBeenCalled()
    localStorage.clear()
    playUpToToday(1)
    win.dispatchEvent(new Event('online'))
    doc.dispatchEvent(new Event('visibilitychange'))
    authCallback('SIGNED_IN')
    await attempts(4)
  })

  it('does nothing without Supabase', async () => {
    mock.client = null
    vi.resetModules()
    const stop = (await import('../src/lib/submitDaily')).watchDailySync(vi.fn())
    win.dispatchEvent(new Event('online'))
    await attempts(0)
    stop()
  })
})
