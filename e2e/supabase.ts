import { expect, type Page } from '@playwright/test'
import { guess, nextRound, waitForRoundStart, type RoundPlan } from './harness'

// Setup for the tests that need a backend. They run on the second dev server
// (see playwright.config.ts), which has Supabase configured with a made-up
// project. Nothing reaches the network: every request to it and to
// /api/submit-daily is answered here.

export const SUPABASE_BASE_URL = `http://localhost:${Number(process.env.E2E_PORT ?? 5179) + 1}`

const STORAGE_KEY = 'satgueser.dailyChallenge.v1'
// The fake clock starts on this day (see START in the harness).
export const TODAY = '2026-11-17'
export const YESTERDAY = '2026-11-16'
// Far enough past both the fake clock and the real one.
const EXPIRES_AT = Date.parse('2030-01-01T00:00:00Z') / 1000

const userOf = (id: string) => ({ id, email: `${id}@example.com`, aud: 'authenticated', role: 'authenticated' })

export function tokenOf(id: string) {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: id, exp: EXPIRES_AT })}.sig`
}

export const sessionOf = (id: string) => ({
  access_token: tokenOf(id),
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: 86400,
  expires_at: EXPIRES_AT,
  user: userOf(id),
})

// A finished Daily already on this device.
export const history = (dateKey: string, streak: number, extra: { account?: string; synced?: boolean; unclaimed?: number } = {}) => ({
  version: 1,
  streak,
  ...(extra.account && { account: extra.account }),
  ...(extra.unclaimed !== undefined && { unclaimed: extra.unclaimed }),
  lastCompleted: {
    dateKey,
    totalScore: 500,
    rounds: Array.from({ length: 5 }, (_, i) => ({ cityName: `c${i}`, displayName: `City ${i}`, difficulty: 'easy', score: 100, elapsedSeconds: 1 })),
    ...(extra.synced && { synced: true }),
  },
})

// Puts a session and/or Daily history in localStorage before the app first
// loads. Only once per tab, so a reload keeps what the app has since written.
export async function seed(page: Page, { user, daily }: { user?: string; daily?: object }) {
  const entries: Record<string, string> = {}
  if (user) entries['sb-fakeproj-auth-token'] = JSON.stringify(sessionOf(user))
  if (daily) entries[STORAGE_KEY] = JSON.stringify(daily)
  await page.addInitScript(items => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v)
  }, entries)
}

export const json = (body: unknown, status = 200) => ({
  status,
  contentType: 'application/json',
  headers: { 'access-control-allow-origin': '*' },
  body: JSON.stringify(body),
})

// The Supabase project. `tables` overrides what a table read returns.
export async function stubSupabase(page: Page, { user = 'user-a', tables = {} as Record<string, () => { status?: number; body: unknown }> } = {}) {
  await page.route(/fakeproj\.supabase\.co/, route => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/auth/v1/user') return route.fulfill(json(userOf(user)))
    const table = tables[pathname.replace('/rest/v1/', '')]?.()
    return route.fulfill(json(table?.body ?? [], table?.status))
  })
}

export interface Upload {
  token: string
  body: { dateKey: string; priorStreak?: number; guestId?: string; rounds: { cityName: string }[] }
  // Whether the server has answered that it's recorded.
  recorded: boolean
}

// Stands in for /api/submit-daily. An account has no Daily recorded yet, so its
// streak is whatever it carries over plus this run; a guest (no token) is only
// put on the leaderboard. While `server.down` the request fails as it would with
// no connection; `server.hold` keeps it unanswered until that resolves.
export async function stubSubmit(page: Page) {
  const uploads: Upload[] = []
  const guestUploads: Upload[] = []
  const server: { down: boolean; hold?: Promise<void> } = { down: false }
  await page.route('**/api/submit-daily', async route => {
    const token = route.request().headers().authorization ?? ''
    const upload: Upload = { token, body: route.request().postDataJSON(), recorded: false }
    ;(token ? uploads : guestUploads).push(upload)
    await server.hold
    if (server.down) return route.abort('internetdisconnected')
    upload.recorded = true
    const streak = token ? (upload.body.priorStreak ?? 0) + 1 : 0
    return route.fulfill(json({ totalScore: 100, currentStreak: streak, bestStreak: streak }))
  })
  return { uploads, guestUploads, server }
}

export const stored = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), STORAGE_KEY)

// Guesses all five rounds of a run started with startRun(page, 'daily').
export async function finishDaily(page: Page, plan: RoundPlan[]) {
  for (const round of plan) {
    await waitForRoundStart(page)
    await guess(page, round.typed, round.displayName)
    await nextRound(page)
  }
  await expect(page.getByText('Daily Challenge Complete')).toBeVisible()
}

// Loads the game and follows the emailed link to sign in.
export async function signInByLink(page: Page, user: string) {
  await page.goto('about:blank')
  await page.goto(`/#access_token=${tokenOf(user)}&refresh_token=refresh&expires_in=86400&token_type=bearer&type=magiclink`)
  await page.clock.resume()
  await expect(page.getByRole('button', { name: 'Account' })).toBeVisible()
}
