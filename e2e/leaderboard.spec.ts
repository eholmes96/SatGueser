import { test, expect, type Page } from '@playwright/test'
import { START, guess, nextRound, startRun, waitForRoundStart } from './harness'
import {
  SUPABASE_BASE_URL, TODAY, YESTERDAY, finishDaily, history, json, seed, signInByLink, stubSubmit, stubSupabase, type Upload,
} from './supabase'

// The Daily leaderboard: who is on it, how they're shown, and when it's loaded.
// The board here is worked out from what the app sent, by the rules of the
// database's daily_leaderboard function.

test.use({ baseURL: SUPABASE_BASE_URL })

interface Line { initial: string | null; total_score: number; is_you: boolean }
type Row = Line & { place: number; players: number }

const MY_SCORE = 5000
const player = (initial: string | null, total_score: number): Line => ({ initial, total_score, is_you: false })

async function stubBoard(page: Page, sent: { uploads: Upload[]; guestUploads: Upload[] }, others: Line[] = []) {
  const requests: { dateKey: string; guestId: string | null }[] = []
  const board = { requests, down: false }
  await page.route('**/rest/v1/rpc/daily_leaderboard', route => {
    const { p_date_key: dateKey, p_guest_id: guestId } = route.request().postDataJSON()
    requests.push({ dateKey, guestId })
    if (board.down) return route.fulfill(json({ message: 'boom' }, 500))
    const token = route.request().headers().authorization
    const accounts = sent.uploads.filter(u => u.recorded)
    // An account's upload takes away the row that run had as a guest's.
    const guests = sent.guestUploads.filter(g => g.recorded && !accounts.some(a => a.body.guestId === g.body.guestId))
    const all = [
      ...others,
      ...accounts.map(u => ({ initial: 'U', total_score: MY_SCORE, is_you: u.token === token })),
      ...guests.map(g => ({ initial: null, total_score: MY_SCORE, is_you: g.body.guestId === guestId })),
    ].sort((a, b) => b.total_score - a.total_score || Number(b.is_you) - Number(a.is_you))
    return route.fulfill(json(all
      .map(line => ({ ...line, place: 1 + all.filter(o => o.total_score > line.total_score).length, players: all.length }))
      .filter((line, i) => i < 10 || line.is_you)))
  })
  return board
}

// The board on the recap of a Daily finished earlier today, which is quicker to
// get to than playing one. `answer` is what the database returns: rows, or null
// for an error.
async function openRecap(page: Page, answer: () => Row[] | null | Promise<Row[] | null>) {
  await seed(page, { daily: history(TODAY, 1) })
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  await page.route('**/rest/v1/rpc/daily_leaderboard', async route => {
    const rows = await answer()
    // The page may have given up on it.
    await route.fulfill(rows ? json(rows) : json({ message: 'boom' }, 500)).catch(() => {})
  })
  await page.clock.install({ time: START })
  return { sent, open: async () => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Start Game' }).click()
    await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
    await expect(page.getByText("Today's Challenge")).toBeVisible()
  } }
}

const row = (place: number, initial: string | null, total_score: number, players: number, is_you = false): Row =>
  ({ place, initial, total_score, players, is_you })
const returnToTab = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })

const leaderboard = (page: Page) => page.getByRole('region', { name: 'Leaderboard' })

// The board as "place icon [You] score" lines.
const lines = (page: Page) => page.getByTestId('leaderboard-row').evaluateAll(rows =>
  rows.map(row => [...row.children].map(cell => cell.textContent).filter(Boolean).join(' ')))

test('a guest is on the board as "?", on the results and on the recap', async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  const board = await stubBoard(page, sent, [player('E', 7000), player(null, 6000), player('B', 5000), player('M', 200)])
  const { plan } = await startRun(page, 'daily')
  await expect(leaderboard(page)).toHaveCount(0)
  await finishDaily(page, plan)

  await expect.poll(() => lines(page)).toEqual(['1 E 7000', '2 ? 6000', '3 ? You 5000', '3 B 5000', '5 M 200'])
  await expect(leaderboard(page)).toContainText('5 players')
  // The same random id both ways, and nothing that says who they are.
  const { guestId } = sent.guestUploads[0].body
  expect(guestId).toMatch(/^[0-9a-f]{8}-[0-9a-f-]{27}$/)
  expect(board.requests.at(-1)).toEqual({ dateKey: TODAY, guestId })

  await page.getByRole('button', { name: 'Back to Menu' }).click()
  await expect(page.getByText("Today's Challenge")).toBeVisible()
  await expect.poll(() => lines(page)).toHaveLength(5)
  // The other modes have no board.
  await page.getByRole('button', { name: 'US Cities' }).click()
  await expect(leaderboard(page)).toHaveCount(0)
  expect(sent.guestUploads).toHaveLength(1)
})

test('a signed-in player is shown by their first letter', async ({ page }) => {
  await seed(page, { user: 'user-a', daily: history(YESTERDAY, 2) })
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  const board = await stubBoard(page, sent, [player('E', 7000)])
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)

  await expect.poll(() => lines(page)).toEqual(['1 E 7000', '2 U You 5000'])
  await expect(leaderboard(page)).not.toContainText('user-a')
  expect(board.requests.at(-1)).toEqual({ dateKey: TODAY, guestId: null })
  expect(sent.guestUploads).toHaveLength(0)
  expect(sent.uploads[0].body).not.toHaveProperty('guestId')
})

test('a guest who then signs in is on the board once, with their letter', async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  await stubBoard(page, sent)
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect.poll(() => lines(page)).toEqual(['1 ? You 5000'])
  await expect(leaderboard(page)).toContainText('1 player')
  await expect(leaderboard(page)).toContainText("You're the first on the board.")

  sent.server.down = true
  await signInByLink(page, 'user-a')
  // Once or twice: signing in by link is announced twice, and the first try may
  // have failed by the second.
  await expect.poll(() => sent.uploads.length).toBeGreaterThan(0)
  expect(sent.uploads[0].body.guestId).toBe(sent.guestUploads[0].body.guestId)
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  // Until the account has the run, the guest's row is still theirs.
  await expect.poll(() => lines(page)).toEqual(['1 ? You 5000'])
  sent.server.down = false
  await page.evaluate(() => { dispatchEvent(new Event('online')) })
  await expect.poll(() => lines(page)).toEqual(['1 U You 5000'])
})

test('a player below the top 10 sees their own row too', async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  await stubBoard(page, sent, Array.from({ length: 14 }, (_, i) => player('ABCDEFGHIJKLMN'[i], 9000 - i)))
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect.poll(() => lines(page)).toHaveLength(11)
  expect((await lines(page)).slice(-2)).toEqual(['10 J 8991', '15 ? You 5000'])
  await expect(leaderboard(page)).toContainText('15 players')
  await expect(leaderboard(page).getByText('⋯')).toBeVisible()
})

test("a score still on its way is noted, and appears when it's in", async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  let answer!: () => void
  sent.server.hold = new Promise<void>(resolve => { answer = resolve })
  await stubBoard(page, sent, [player('E', 7000)])
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect(leaderboard(page)).toContainText("Your score isn't on the board.")
  expect(await lines(page)).toEqual(['1 E 7000'])

  answer()
  await expect.poll(() => lines(page)).toEqual(['1 E 7000', '2 ? You 5000'])
  await expect(leaderboard(page)).not.toContainText("isn't on the board")
  await expect(leaderboard(page).getByText('⋯')).toHaveCount(0)
})

test("a guest's upload that fails is sent again under the same id", async ({ page, context }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  await stubBoard(page, sent)
  const { plan } = await startRun(page, 'daily')
  sent.server.down = true
  await finishDaily(page, plan)
  await expect.poll(() => sent.guestUploads.length).toBe(1)

  sent.server.down = false
  await context.setOffline(true)
  await context.setOffline(false)
  await expect.poll(() => lines(page)).toEqual(['1 ? You 5000'])
  expect(sent.guestUploads).toHaveLength(2)
  expect(sent.guestUploads[1].body).toEqual(sent.guestUploads[0].body)
})

test("a board that can't be loaded says so, and Try again loads it", async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  const board = await stubBoard(page, sent)
  board.down = true
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect(leaderboard(page)).toContainText("Couldn't load the leaderboard.")
  // The results themselves don't depend on it.
  await expect(page.getByRole('button', { name: 'Copy Result' })).toBeVisible()

  board.down = false
  await leaderboard(page).getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => lines(page)).toEqual(['1 ? You 5000'])
  await expect(leaderboard(page)).not.toContainText("Couldn't load")
})

test('the board is loaded again on returning to the tab, and kept if that fails', async ({ page }) => {
  let answer: Row[] | null = [row(1, null, 5000, 1, true)]
  const { open } = await openRecap(page, () => answer)
  await open()
  await expect(leaderboard(page)).toContainText("You're the first on the board.")

  answer = [row(1, null, 5000, 2, true), row(2, 'E', 400, 2)]
  await returnToTab(page)
  await expect.poll(() => lines(page)).toEqual(['1 ? You 5000', '2 E 400'])
  await expect(leaderboard(page)).not.toContainText('the first')

  answer = null
  const failed = page.waitForResponse(r => r.url().includes('daily_leaderboard') && r.status() === 500)
  await returnToTab(page)
  await failed
  // Nothing to poll for: give a wrong change time to show.
  await page.waitForTimeout(300)
  expect(await lines(page)).toEqual(['1 ? You 5000', '2 E 400'])
})

test('a slow first answer does not replace a newer board', async ({ page }) => {
  let first = true
  let asked = false
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const { sent, open } = await openRecap(page, async () => {
    if (!first) return [row(1, 'E', 7000, 2), row(2, null, 5000, 2, true)]
    asked = true
    await held
    return [row(1, 'E', 7000, 1)]
  })
  await open()
  await expect.poll(() => asked).toBe(true)
  // Its own run being sent is another reason to load it: let that pass too.
  await expect.poll(() => sent.guestUploads[0]?.recorded).toBe(true)
  await page.waitForTimeout(200)
  first = false
  await returnToTab(page)
  await expect.poll(() => lines(page)).toEqual(['1 E 7000', '2 ? You 5000'])
  const late = page.waitForResponse(/daily_leaderboard/)
  release()
  await late
  await page.waitForTimeout(300)
  expect(await lines(page)).toEqual(['1 E 7000', '2 ? You 5000'])
})

test('a request that never answers ends in Try again', async ({ page }) => {
  const { open } = await openRecap(page, () => new Promise(() => {}))
  await open()
  await expect(leaderboard(page)).toContainText('Loading…')
  await page.clock.runFor(11_000)
  await expect(leaderboard(page).getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('no board before the Daily is played, or on the results of another mode', async ({ page }) => {
  await stubSupabase(page)
  await stubBoard(page, await stubSubmit(page), [player('E', 7000)])
  const { plan } = await startRun(page, 'us')
  for (const round of plan) {
    await waitForRoundStart(page)
    await guess(page, round.typed, round.displayName)
    await nextRound(page)
  }
  await expect(page.getByText('Game Over')).toBeVisible()
  await expect(leaderboard(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Play Again' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Play Daily Challenge' })).toBeVisible()
  await expect(leaderboard(page)).toHaveCount(0)
})

test('a run that ends after midnight gets the board of the day it was played', async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  const board = await stubBoard(page, sent)
  // Paused a minute later, at 11:59:30pm Eastern.
  const { plan } = await startRun(page, 'daily', { time: new Date('2026-11-18T04:58:30Z') })
  for (const [i, round] of plan.entries()) {
    await waitForRoundStart(page)
    await guess(page, round.typed, round.displayName)
    if (i === 3) await page.clock.fastForward(60_000)
    await nextRound(page)
  }
  await expect.poll(() => lines(page)).toEqual(['1 ? You 5000'])
  expect(new Set(board.requests.map(r => r.dateKey))).toEqual(new Set([TODAY]))
})

for (const screen of ['results', 'recap'] as const) {
  test(`on a phone the board is under the ${screen}, clear of the account button`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 })
    await stubSupabase(page)
    const sent = await stubSubmit(page)
    await stubBoard(page, sent, Array.from({ length: 14 }, (_, i) => player('ABCDEFGHIJKLMN'[i], 9000 - i)))
    const { plan } = await startRun(page, 'daily')
    await finishDaily(page, plan)
    if (screen === 'recap') await page.getByRole('button', { name: 'Back to Menu' }).click()
    await expect.poll(() => lines(page)).toHaveLength(11)

    const mine = page.getByTestId('leaderboard-row').last()
    // Scrolls as far as it goes.
    await mine.evaluate(el => {
      for (let a = el.parentElement; a; a = a.parentElement) a.scrollTop = a.scrollHeight
    })
    const row = (await mine.boundingBox())!
    const button = (await page.getByRole('button', { name: 'Sign in' }).boundingBox())!
    expect(row.x).toBeGreaterThanOrEqual(0)
    expect(row.x + row.width).toBeLessThanOrEqual(390)
    expect(row.y).toBeGreaterThanOrEqual(0)
    expect(row.y + row.height).toBeLessThanOrEqual(button.y)
    const card = (await leaderboard(page).boundingBox())!
    const results = (await page.getByRole('button', { name: 'Copy Result' }).boundingBox())!
    expect(card.y).toBeGreaterThan(results.y + results.height)
  })
}

test('on a phone the results fit their card and the top of the board shows without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  await stubBoard(page, sent)
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  // The card at its tallest, with the high score banner.
  await expect(page.getByText('New High Score!')).toBeVisible()
  const heading = (await leaderboard(page).getByRole('heading').boundingBox())!
  expect(heading.y + heading.height).toBeLessThanOrEqual(664)
  const card = (await page.locator('.results-card').first().boundingBox())!
  for (const row of await page.locator('.score-row').all()) {
    const right = await row.evaluate(el => el.lastElementChild!.getBoundingClientRect().right)
    expect(right).toBeLessThanOrEqual(card.x + card.width - 16)
  }
})

for (const viewport of [{ width: 430, height: 932 }, { width: 820, height: 1180 }]) {
  test(`at ${viewport.width}px the results stay put when the board arrives, and both cards fit`, async ({ page }) => {
    await page.setViewportSize(viewport)
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    const full = [...Array.from({ length: 10 }, (_, i) => row(i + 1, 'A', 9000 - i, 15)), row(15, null, 5000, 15, true)]
    const { open } = await openRecap(page, async () => { await held; return full })
    await open()
    await expect(leaderboard(page)).toContainText('Loading…')
    const button = page.getByRole('button', { name: 'Copy Result' })
    // The title shrinks as the menu opens.
    await expect.poll(async () => {
      const before = (await button.boundingBox())!.y
      await page.waitForTimeout(100)
      return (await button.boundingBox())!.y - before
    }).toBe(0)
    const before = (await button.boundingBox())!.y
    release()
    await expect.poll(() => lines(page)).toHaveLength(11)
    expect((await button.boundingBox())!.y).toBe(before)
    for (const card of await page.locator('.results-card').all()) {
      const box = (await card.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    }
  })
}

test('on a desktop the board is beside the results, all on screen', async ({ page }) => {
  await stubSupabase(page)
  const sent = await stubSubmit(page)
  await stubBoard(page, sent, Array.from({ length: 14 }, (_, i) => player('ABCDEFGHIJKLMN'[i], 9000 - i)))
  const { plan } = await startRun(page, 'daily')
  await finishDaily(page, plan)
  await expect.poll(() => lines(page)).toHaveLength(11)
  const card = (await leaderboard(page).boundingBox())!
  const heading = (await page.getByText('Daily Challenge Complete').boundingBox())!
  expect(card.x).toBeGreaterThan(heading.x + heading.width)
  expect(card.y).toBeGreaterThanOrEqual(0)
  expect(card.x + card.width).toBeLessThanOrEqual(1280)
  expect(card.y + card.height).toBeLessThanOrEqual(800)
})
