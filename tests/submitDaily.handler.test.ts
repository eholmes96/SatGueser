import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import citiesV2Json from '../src/Cities_v2.json'
import type { CityWithPoints } from '../src/utils/mapboxUtils'
import { buildDailyChallengeCities } from '../src/utils/dailyChallenge'

// /api/submit-daily with Supabase replaced by a stub: no network, but the real
// handler code (auth check, validation, server-side re-scoring, RPC payload).
const getUser = vi.fn()
const rpc = vi.fn()
// The profile lookup: from('profiles').select(..).eq('id', ..).maybeSingle().
const maybeSingle = vi.fn()
const eq = vi.fn(() => ({ maybeSingle }))
// Removing a guest's row: from('guest_daily_results').delete().eq(..).eq(..).
const removeGuest = vi.fn()
const guestFilters: [string, string][] = []
const filter = {
  eq(column: string, value: string) {
    guestFilters.push([column, value])
    return guestFilters.length < 2 ? filter : removeGuest()
  },
}
const from = vi.fn((_table: string) => ({ select: () => ({ eq }), delete: () => filter }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { getUser }, rpc, from }) }))

const TODAY = '2026-11-17'
const MULT = { easy: 1, medium: 2, hard: 3, extreme: 4 } as const
const difficulties = buildDailyChallengeCities(citiesV2Json as CityWithPoints[], TODAY).map(c => c.difficulty)

type Handler = (req: unknown, res: unknown) => Promise<unknown>
let handler: Handler

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T17:00:00Z`))
  vi.stubEnv('SUPABASE_URL', 'http://supabase.test')
  vi.stubEnv('SUPABASE_SECRET_KEY', 'test-secret')
  handler = (await import('../functions-src/submit-daily')).default as Handler
})

afterAll(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

beforeEach(() => {
  getUser.mockReset().mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
  rpc.mockReset().mockResolvedValue({ data: [{ current_streak: 3, best_streak: 5 }], error: null })
  maybeSingle.mockReset()
  removeGuest.mockReset().mockResolvedValue({ error: null })
  guestFilters.length = 0
  from.mockClear()
  eq.mockClear()
})

async function call(body: unknown, { method = 'POST', token = 'jwt' }: { method?: string; token?: string | null } = {}) {
  let status = 0
  let json: Record<string, unknown> = {}
  const res = { status(code: number) { status = code; return { json(b: Record<string, unknown>) { json = b } } } }
  await handler({ method, headers: token ? { authorization: `Bearer ${token}` } : {}, body }, res)
  return { status, json }
}

const rounds = (...r: { elapsedSeconds: unknown; wrongGuesses?: unknown; cityName?: unknown }[]) => ({ dateKey: TODAY, rounds: r })
const five = (extra: { elapsedSeconds?: unknown } = {}) => Array.from({ length: 5 }, () => ({ elapsedSeconds: 5, ...extra }))
const names = buildDailyChallengeCities(citiesV2Json as CityWithPoints[], TODAY).map(c => c.name)

describe('submit-daily handler', () => {
  it('re-scores every round itself and stores only its own numbers', async () => {
    // Expected scores worked out by hand from the formula, not via scoreRound.
    const base = [1000 - 30 * 3, 1000 - 30 * 5 - 200, 0, 1000 - 30 * 10 - 100, 1000]
    const { status, json } = await call(rounds(
      { elapsedSeconds: 3, wrongGuesses: 0 },
      { elapsedSeconds: 5, wrongGuesses: 2 },
      { elapsedSeconds: 4, wrongGuesses: 8 }, // score clock 30.7s: timed out
      { elapsedSeconds: 10, wrongGuesses: 1 },
      { elapsedSeconds: 0 },
    ))
    const expected = base.map((b, i) => b * MULT[difficulties[i]])
    expect(status).toBe(200)
    expect(json).toMatchObject({ totalScore: expected.reduce((a, b) => a + b, 0), currentStreak: 3, bestStreak: 5 })
    const args = rpc.mock.calls[0]
    expect(args[0]).toBe('submit_daily_run')
    expect(args[1]).toMatchObject({ p_user_id: 'user-1', p_date_key: TODAY, p_total_score: json.totalScore })
    expect(args[1].p_rounds.map((r: { score: number }) => r.score)).toEqual(expected)
    expect(args[1].p_rounds.map((r: { difficulty: string }) => r.difficulty)).toEqual(difficulties)
  })

  it('treats junk wrongGuesses as 0 and clamps elapsed time', async () => {
    const { json } = await call(rounds(
      { elapsedSeconds: 5, wrongGuesses: -5 },
      { elapsedSeconds: 5, wrongGuesses: 'abc' },
      { elapsedSeconds: -3 },
      { elapsedSeconds: 99 },
      { elapsedSeconds: 'fast' },
    ))
    const p = rpc.mock.calls[0][1].p_rounds
    expect(p.map((r: { wrongGuesses: number }) => r.wrongGuesses)).toEqual([0, 0, 0, 0, 0])
    expect(p.map((r: { elapsedSeconds: number }) => r.elapsedSeconds)).toEqual([5, 5, 0, 30, 30])
    expect(p.map((r: { score: number }) => r.score)).toEqual([850, 850, 1000, 0, 0].map((b, i) => b * MULT[difficulties[i]]))
    expect(json.totalScore).toBe(p.reduce((a: number, r: { score: number }) => a + r.score, 0))
  })

  it.each([
    ['a non-POST request', { method: 'GET' }, rounds(), 405],
    ['a missing token', { token: null }, rounds(...five()), 401],
    ['another day', {}, { dateKey: '2026-11-16', rounds: [] }, 400],
    ['rounds that are not an array', {}, { dateKey: TODAY, rounds: 'nope' }, 400],
    ['the wrong number of rounds', {}, rounds({ elapsedSeconds: 1 }), 400],
  ])('rejects %s', async (_label, opts, body, code) => {
    expect((await call(body, opts)).status).toBe(code)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects an invalid session', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } })
    expect((await call(rounds(...five()))).status).toBe(401)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('reports a failed write as a 500', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'duplicate key' } })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await call(rounds(...five()))).status).toBe(500)
  })

  it('does a bad payload check before calling Supabase Auth', async () => {
    for (const body of [rounds(), { dateKey: '2026-11-16', rounds: five() }, { dateKey: TODAY, rounds: 'nope' }]) {
      expect((await call(body)).status).toBe(400)
    }
    expect(getUser).not.toHaveBeenCalled()
  })

  describe('stale client detection', () => {
    const named = (list: unknown[]) => rounds(...list.map(cityName => ({ elapsedSeconds: 5, cityName })))

    it('accepts matching city names', async () => {
      expect((await call(named(names))).status).toBe(200)
      expect(rpc).toHaveBeenCalledTimes(1)
    })

    it('answers 409 stale_client without writing on a mismatch', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrong = [...names]
      wrong[2] = 'Not A Real City'
      const { status, json } = await call(named(wrong))
      expect(status).toBe(409)
      expect(json).toEqual({ error: 'stale_client' })
      expect(rpc).not.toHaveBeenCalled()
    })

    it('scores as before when names are absent', async () => {
      expect((await call(rounds(...five()))).status).toBe(200)
      expect(rpc).toHaveBeenCalledTimes(1)
    })
  })

  describe('midnight grace window', () => {
    const YESTERDAY = '2026-11-16'
    const yesterdayRun = { dateKey: YESTERDAY, rounds: five() }
    afterEach(() => { vi.setSystemTime(new Date(`${TODAY}T17:00:00Z`)) })

    it("accepts yesterday's key for the first 15 minutes after midnight Eastern", async () => {
      vi.setSystemTime(new Date(`${TODAY}T05:10:00Z`)) // 00:10 EST
      expect((await call(yesterdayRun)).status).toBe(200)
      // The row is stamped with the day that was played, scored against that day's cities.
      expect(rpc.mock.calls[0][1].p_date_key).toBe(YESTERDAY)
    })

    it('rejects it once the grace period is over', async () => {
      vi.setSystemTime(new Date(`${TODAY}T05:20:00Z`)) // 00:20 EST
      expect((await call(yesterdayRun)).status).toBe(400)
      expect(rpc).not.toHaveBeenCalled()
    })
  })

  describe('carried-over guest streak', () => {
    const run = (priorStreak?: unknown) => ({ dateKey: TODAY, rounds: five(), priorStreak })
    // 2026-07-06 (the first Daily) to 2026-11-17.
    const DAYS_BEFORE_TODAY = 134
    const missing = { data: null, error: { code: 'PGRST202', message: 'no function' } }
    const ok = { data: [{ current_streak: 1, best_streak: 1 }], error: null }

    it('passes it to the database', async () => {
      expect((await call(run(11))).status).toBe(200)
      expect(rpc.mock.calls[0][1].p_prior_streak).toBe(11)
    })

    it('caps it at the number of days that have existed', async () => {
      await call(run(100_000))
      expect(rpc.mock.calls[0][1].p_prior_streak).toBe(DAYS_BEFORE_TODAY)
    })

    it.each([undefined, null, 0, -4, 2.5, '11', true, {}])('leaves the parameter out for %j', async junk => {
      expect((await call(run(junk))).status).toBe(200)
      expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_prior_streak')
    })

    it('records without it when the migration is missing and the account has played before', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      rpc.mockResolvedValueOnce(missing).mockResolvedValueOnce(ok)
      maybeSingle.mockResolvedValue({ data: { last_daily_date_key: '2026-11-16' }, error: null })
      const { status, json } = await call(run(11))
      expect(status).toBe(200)
      expect(json.currentStreak).toBe(1)
      expect(from).toHaveBeenCalledWith('profiles')
      expect(eq).toHaveBeenCalledWith('id', 'user-1')
      expect(rpc).toHaveBeenCalledTimes(2)
      expect(rpc.mock.calls[1][1]).not.toHaveProperty('p_prior_streak')
    })

    it.each([
      ['has never recorded a Daily', { data: { last_daily_date_key: null }, error: null }],
      ['has no profile row', { data: null, error: null }],
      ['cannot be looked up', { data: null, error: { message: 'boom' } }],
    ])('writes nothing when the migration is missing and the account %s', async (_label, profile) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      rpc.mockResolvedValue(missing)
      maybeSingle.mockResolvedValue(profile)
      const { status, json } = await call(run(11))
      expect(status).toBe(503)
      expect(json).toEqual({ error: 'migration_pending' })
      expect(rpc).toHaveBeenCalledTimes(1)
    })

    it('answers 500 for any other error', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'duplicate key' } })
      expect((await call(run(11))).status).toBe(500)
      expect(rpc).toHaveBeenCalledTimes(1)
      expect(from).not.toHaveBeenCalled()
    })
  })

  describe('guests', () => {
    const GUEST = '3f0c1a52-9f0e-4a55-8f0b-1c2d3e4f5a6b'
    const run = (extra: object = {}) => ({ dateKey: TODAY, rounds: five(), guestId: GUEST, ...extra })

    it('scores the run itself and records it under the id alone', async () => {
      const { status, json } = await call({ ...run(), totalScore: 99_999, priorStreak: 12 }, { token: null })
      const total = difficulties.reduce((sum, d) => sum + 850 * MULT[d], 0)
      expect(status).toBe(200)
      expect(json).toMatchObject({ totalScore: total, currentStreak: 0, bestStreak: 0 })
      expect(getUser).not.toHaveBeenCalled()
      expect(rpc).toHaveBeenCalledTimes(1)
      const [name, args] = rpc.mock.calls[0]
      expect(name).toBe('submit_guest_daily_run')
      expect(args).toEqual({ p_guest_id: GUEST, p_date_key: TODAY, p_total_score: total, p_rounds: args.p_rounds })
      expect(args.p_rounds.map((r: { difficulty: string }) => r.difficulty)).toEqual(difficulties)
      expect(from).not.toHaveBeenCalled()
    })

    it.each([undefined, null, '', 'me', 7, {}, `${GUEST}x`, [GUEST]])('refuses a guest with the id %j', async guestId => {
      expect((await call(run({ guestId }), { token: null })).status).toBe(401)
      expect(rpc).not.toHaveBeenCalled()
    })

    it('never takes a bad session for a guest', async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } })
      expect((await call(run())).status).toBe(401)
      expect(rpc).not.toHaveBeenCalled()
    })

    it.each([
      ['another day', { dateKey: '2026-11-16' }, 400],
      ['a different set of cities', { rounds: names.map(n => ({ elapsedSeconds: 5, cityName: `${n}!` })) }, 409],
    ])('applies the same checks: %s', async (_label, extra, code) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect((await call(run(extra), { token: null })).status).toBe(code)
      expect(rpc).not.toHaveBeenCalled()
    })

    it('reports a failed write as a 500', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no function' } })
      expect((await call(run(), { token: null })).status).toBe(500)
    })

    it("removes the guest's row once the run is recorded for an account", async () => {
      expect((await call(run())).status).toBe(200)
      expect(rpc.mock.calls[0][0]).toBe('submit_daily_run')
      expect(from).toHaveBeenCalledWith('guest_daily_results')
      expect(guestFilters).toEqual([['guest_id', GUEST], ['date_key', TODAY]])
      expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(removeGuest.mock.invocationCallOrder[0])
    })

    it('leaves it alone when recording fails, and answers 200 when only the removal does', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      removeGuest.mockResolvedValue({ error: { message: 'boom' } })
      expect((await call(run())).status).toBe(200)
      from.mockClear()
      rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
      expect((await call(run())).status).toBe(500)
      expect(from).not.toHaveBeenCalled()
    })

    it('touches no guest row for an account that was never a guest here', async () => {
      await call(rounds(...five()))
      expect(from).not.toHaveBeenCalled()
    })
  })

  it('scores a null or missing elapsedSeconds as a timeout, not an instant guess', async () => {
    const { status, json } = await call(rounds(
      { elapsedSeconds: null },
      {} as { elapsedSeconds: unknown },
      { elapsedSeconds: NaN }, // what JSON.stringify(NaN) sends: null
      { elapsedSeconds: '3' },
      { elapsedSeconds: 5, wrongGuesses: null },
    ))
    expect(status).toBe(200)
    const p = rpc.mock.calls[0][1].p_rounds
    expect(p.map((r: { elapsedSeconds: number }) => r.elapsedSeconds)).toEqual([30, 30, 30, 30, 5])
    expect(p.map((r: { score: number }) => r.score)).toEqual([0, 0, 0, 0, 850 * MULT[difficulties[4]]])
    expect(json.totalScore).toBe(850 * MULT[difficulties[4]])
  })
})
