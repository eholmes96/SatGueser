import { test, expect, type Locator, type Page } from '@playwright/test'
import { startRun, waitForRoundStart } from './harness'
import {
  SUPABASE_BASE_URL, TODAY, YESTERDAY, finishDaily, history, seed, sessionOf, signInByLink, stored, stubSubmit,
  stubSupabase, tokenOf,
} from './supabase'

// What a signed-in player sees: the guest streak carrying over, Daily uploads,
// failed sign-in links, Stats errors and the account button. The leaderboard has
// its own file.

test.use({ baseURL: SUPABASE_BASE_URL })

test('a guest streak is carried into the account on its first signed-in Daily', async ({ page }) => {
  await seed(page, { user: 'user-a', daily: history(YESTERDAY, 12) })
  await stubSupabase(page)
  const { uploads } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)

  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0].body).toMatchObject({ dateKey: TODAY, priorStreak: 12 })
  await expect.poll(async () => (await stored(page)).account).toBe('user-a')
  expect(await stored(page)).toMatchObject({ streak: 13, lastCompleted: { dateKey: TODAY, synced: true } })
  await expect(page.getByText('13-day streak')).toBeVisible()
})

test('a Daily finished as a guest is uploaded once, after signing in', async ({ page }) => {
  await seed(page, { daily: history(YESTERDAY, 3) })
  await stubSupabase(page)
  const { uploads, guestUploads } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect(page.getByText('4-day streak')).toBeVisible()
  // Until then it's only on the leaderboard, as a guest's.
  await expect.poll(() => guestUploads.length).toBe(1)
  expect(guestUploads[0].body).not.toHaveProperty('priorStreak')
  expect(uploads).toHaveLength(0)

  // The emailed link: a fresh page load with the tokens in the hash.
  await page.goto('about:blank')
  await page.goto(`/#access_token=${tokenOf('user-a')}&refresh_token=refresh&expires_in=86400&token_type=bearer&type=magiclink`)
  await page.clock.resume()
  await expect(page.getByRole('button', { name: 'Account' })).toBeVisible()
  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0].token).toBe(`Bearer ${tokenOf('user-a')}`)
  expect(uploads[0].body).toMatchObject({ dateKey: TODAY, priorStreak: 3 })
  expect(uploads[0].body.rounds.map(r => r.cityName)).toHaveLength(5)
  await expect.poll(async () => (await stored(page)).lastCompleted.synced).toBe(true)

  // Loading the game again finds it already sent.
  await page.reload()
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await expect(page.getByText(/4.day streak/i)).toBeVisible()
  // Time for a second upload to show up, if one were coming.
  await page.waitForTimeout(500)
  expect(uploads).toHaveLength(1)
})

test('an upload that fails is sent again when the connection returns', async ({ page, context }) => {
  await seed(page, { user: 'user-a', daily: history(YESTERDAY, 12) })
  await stubSupabase(page)
  const { uploads, server } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  server.down = true
  await context.setOffline(true)
  await finishDaily(page, plan)
  await expect.poll(() => uploads.length).toBe(1)
  expect((await stored(page)).lastCompleted.synced).toBeUndefined()

  server.down = false
  await context.setOffline(false)
  await expect.poll(() => uploads.length).toBe(2)
  expect(uploads[1].body).toEqual(uploads[0].body)
  expect(uploads[1].body.priorStreak).toBe(12)
  await expect.poll(async () => (await stored(page)).lastCompleted.synced).toBe(true)
  await expect(page.getByText('13-day streak')).toBeVisible()
})

test('a second account on the device plays signed in and uploads without a carried streak', async ({ page }) => {
  await seed(page, { user: 'user-b', daily: history(YESTERDAY, 5, { account: 'user-a', synced: true, unclaimed: 0 }) })
  await stubSupabase(page, { user: 'user-b' })
  const { uploads, server } = await stubSubmit(page)
  let answer!: () => void
  server.hold = new Promise<void>(resolve => { answer = resolve })
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)

  await expect.poll(() => uploads.length).toBe(1)
  // The first account's streak is not this player's, even before the answer.
  await expect(page.getByText(/day streak/)).toHaveCount(0)
  answer()
  expect(uploads[0].token).toBe(`Bearer ${tokenOf('user-b')}`)
  expect(uploads[0].body.dateKey).toBe(TODAY)
  expect(uploads[0].body).not.toHaveProperty('priorStreak')
  await expect.poll(async () => (await stored(page)).account).toBe('user-b')
  expect((await stored(page)).streak).toBe(1)
  // The first account's streak is not shown as this player's.
  await expect(page.getByText(/day streak/)).toHaveCount(0)
})

test("a second account's failed upload is retried, still without the first account's streak", async ({ page, context }) => {
  await seed(page, { user: 'user-b', daily: history(YESTERDAY, 5, { account: 'user-a', synced: true, unclaimed: 0 }) })
  await stubSupabase(page, { user: 'user-b' })
  const { uploads, server } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  server.down = true
  await context.setOffline(true)
  await finishDaily(page, plan)
  await expect.poll(() => uploads.length).toBe(1)

  // The first account's 5 days are not this player's, sent or not.
  await expect(page.getByText(/day streak/)).toHaveCount(0)

  server.down = false
  await context.setOffline(false)
  await expect.poll(() => uploads.length).toBe(2)
  expect(uploads[1].token).toBe(`Bearer ${tokenOf('user-b')}`)
  expect(uploads[1].body).not.toHaveProperty('priorStreak')
  await expect.poll(async () => (await stored(page)).lastCompleted.synced).toBe(true)
})

test("a run finished signed out on someone else's device goes to the next sign-in, without their streak", async ({ page }) => {
  await seed(page, { daily: history(YESTERDAY, 6, { account: 'user-a', synced: true, unclaimed: 0 }) })
  await stubSupabase(page, { user: 'user-p' })
  const { uploads } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect.poll(async () => (await stored(page)).account).toBeUndefined()

  await signInByLink(page, 'user-p')
  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0].token).toBe(`Bearer ${tokenOf('user-p')}`)
  expect(uploads[0].body).not.toHaveProperty('priorStreak')
})

test('30 guest days carry over even though another account once signed in here', async ({ page }) => {
  // 29 of them on the device already, the 30th played now.
  await seed(page, { daily: history(YESTERDAY, 64, { unclaimed: 29 }) })
  await stubSupabase(page, { user: 'user-p' })
  const { uploads } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)

  await signInByLink(page, 'user-p')
  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0].body.priorStreak).toBe(29)
  await expect.poll(async () => (await stored(page)).streak).toBe(30)
})

test("one account's failed upload is not sent to the next, and is sent when it returns", async ({ page }) => {
  await seed(page, { user: 'user-a', daily: history(YESTERDAY, 4, { account: 'user-a', synced: true, unclaimed: 0 }) })
  await stubSupabase(page)
  const { uploads, server } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  server.down = true
  await finishDaily(page, plan)
  await expect.poll(() => uploads.length).toBe(1)

  // Sign A out and B in, as far as the stored session goes.
  const signInAs = async (user: string) => {
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['sb-fakeproj-auth-token', JSON.stringify(sessionOf(user))])
    await page.reload()
    // The upload is deferred by a timer, which the run left stopped.
    await page.clock.resume()
    await expect(page.getByRole('button', { name: 'Account' })).toBeVisible()
  }
  server.down = false
  await signInAs('user-b')
  // Nothing to poll for: give the upload time to happen if it would.
  await page.waitForTimeout(750)
  expect(uploads).toHaveLength(1)

  await signInAs('user-a')
  await expect.poll(() => uploads.length).toBe(2)
  expect(uploads[1].token).toBe(`Bearer ${tokenOf('user-a')}`)
  expect(uploads[1].body).toEqual(uploads[0].body)
})

test('a failed upload is retried after 5s and 30s without any other prompt, then left', async ({ page }) => {
  await seed(page, { user: 'user-a', daily: history(YESTERDAY, 11) })
  await stubSupabase(page)
  const { uploads, server } = await stubSubmit(page)
  const { plan } = await startRun(page, 'daily')
  server.down = true
  await finishDaily(page, plan)
  await expect.poll(() => uploads.length).toBe(1)

  // Each wait starts once the app has seen the failure before it.
  const settle = () => page.waitForTimeout(300)
  await settle()
  await page.clock.fastForward(5_000)
  await expect.poll(() => uploads.length).toBe(2)
  await settle()
  await page.clock.fastForward(30_000)
  await expect.poll(() => uploads.length).toBe(3)
  await settle()
  await page.clock.fastForward(120_000)
  await settle()
  expect(uploads).toHaveLength(3)
  expect(uploads.map(u => u.body.priorStreak)).toEqual([11, 11, 11])
})

test('an expired sign-in link says so and is removed from the address', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await stubSupabase(page)
  await page.goto('/?debug#error=access_denied&error_code=otp_expired&error_description=Call+555-0100+to+recover')
  const popup = page.getByRole('dialog', { name: 'Sign in' })
  await expect(popup).toContainText('That sign-in link has expired or was already used. Enter your email to get a new one.')
  await expect(popup.getByRole('textbox')).toBeVisible()
  // Polled: it scales up as it opens.
  await expect.poll(async () => (await box(popup)).width).toBe(352)
  const dialog = await box(popup)
  expect(dialog.x).toBeGreaterThanOrEqual(0)
  expect(dialog.x + dialog.width).toBeLessThanOrEqual(390)
  // Anyone can craft a link, so its text is never shown.
  await expect(page.locator('body')).not.toContainText('555-0100')
  await expect(page).toHaveURL(`${baseURL}/?debug`)

  await page.reload()
  await expect(page.getByRole('button', { name: 'Start Game' })).toBeVisible()
  await expect(popup).toHaveCount(0)
})

test('any other failed sign-in link gets a general message', async ({ page, baseURL }) => {
  await stubSupabase(page)
  await page.goto('/?error=server_error&error_description=Database+on+fire')
  await expect(page.getByRole('dialog', { name: 'Sign in' })).toContainText("That sign-in link didn't work. Enter your email to get a new one.")
  await expect(page.locator('body')).not.toContainText('on fire')
  await expect(page).toHaveURL(`${baseURL}/`)
})

const LOAD_FAILED = "Couldn't load your stats. Check your connection and try again."

async function openStats(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Stats' }).click()
}

test('Stats that fail to load say so instead of "no games", and Try again recovers', async ({ page }) => {
  await seed(page, { user: 'user-a' })
  let down = true
  // 500, which supabase-js reports at once (it retries dropped requests itself).
  const failing = (rows: unknown[]) => () => down ? { status: 500, body: { message: 'boom' } } : { body: rows }
  await stubSupabase(page, { tables: {
    daily_results: failing([{ date_key: YESTERDAY, total_score: 1234 }]),
    game_results: failing([{ mode: 'us', difficulty: 'easy', total_score: 432 }]),
  } })
  await openStats(page)

  await expect(page.getByText(LOAD_FAILED)).toBeVisible()
  await expect(page.getByText('No Daily Challenge games recorded yet')).toHaveCount(0)
  await page.getByRole('button', { name: 'US Cities' }).click()
  await expect(page.getByText(LOAD_FAILED)).toBeVisible()
  await expect(page.getByText(/games recorded yet/)).toHaveCount(0)

  // Each tab's Try again refetches its own query.
  down = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('432').first()).toBeVisible()
  await page.getByRole('button', { name: 'Daily Challenge' }).click()
  await expect(page.getByText(LOAD_FAILED)).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('1234').first()).toBeVisible()
  await expect(page.getByText(LOAD_FAILED)).toHaveCount(0)
})

async function box(locator: Locator) {
  const b = await locator.boundingBox()
  expect(b).not.toBeNull()
  return b!
}

type Box = Awaited<ReturnType<typeof box>>
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

for (const viewport of [{ width: 390, height: 664 }, { width: 360, height: 640 }]) {
  test(`on a ${viewport.width}px phone the account button covers no game control`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await stubSupabase(page)
    // Islands: a round with a Hint button.
    await startRun(page, 'islands')
    await waitForRoundStart(page)

    const account = page.getByRole('button', { name: 'Sign in' })
    const controls = {
      hint: page.getByRole('button', { name: 'Reveal a hint' }),
      exit: page.getByRole('button', { name: 'Exit to menu' }),
      topBar: page.getByText(/^Score:/).locator('..'),
      guessBox: page.getByPlaceholder(/Type a/),
    }
    const button = await box(account)
    for (const [name, control] of Object.entries(controls)) {
      expect(overlaps(button, await box(control)), `account button over ${name}`).toBe(false)
    }

    // Its menu opens on screen.
    await account.click()
    const menu = await box(page.getByRole('menu'))
    expect(menu.y).toBeGreaterThanOrEqual(button.y + button.height)
    expect(menu.x).toBeGreaterThanOrEqual(0)
    expect(menu.x + menu.width).toBeLessThanOrEqual(viewport.width)
    expect(menu.y + menu.height).toBeLessThanOrEqual(viewport.height)
  })
}
