import { test, expect, type Page } from '@playwright/test'
import { MULTIPLIER, START, guess, nextRound, playUntil, roundResult, startRun, timerWidth, waitForRoundStart, type RoundPlan } from './harness'

// A Daily left partway resumes: finished rounds are locked in and the current
// round carries on with its clock where it stopped.

// The bar with `elapsed` seconds played and `wrong` wrong guesses.
const widthAt = (elapsed: number, wrong = 0) => ((30 - elapsed - wrong * (10 / 3)) / 30) * 100

const resumeButton = (page: Page) => page.getByRole('button', { name: /^Resume Daily Challenge/ })
const mapState = (page: Page) => page.locator('[data-state]')
// The ?debug readout's camera zoom.
const zoom = async (page: Page) => Number((await page.getByText(/styleReady=/).textContent())!.match(/ z([\d.]+)$/)![1])

// Keeps the browser from drawing, so the map can't report a picture and the
// round can't start: the camera and clock can be read as they were restored.
// Held frames are run on release, or the map would wait for them for ever.
async function holdFrames(page: Page) {
  await page.evaluate(() => {
    const real = window.requestAnimationFrame
    const held: FrameRequestCallback[] = []
    window.requestAnimationFrame = callback => held.push(callback)
    Object.assign(window, {
      releaseFrames: () => {
        window.requestAnimationFrame = real
        for (const callback of held.splice(0)) real.call(window, callback)
      },
    })
  })
}
const releaseFrames = (page: Page) => page.evaluate(() => (window as unknown as { releaseFrames: () => void }).releaseFrames())

async function openDailyMenu(page: Page) {
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
}

async function playRound(page: Page, round: RoundPlan, seconds = 3) {
  await waitForRoundStart(page)
  await playUntil(page, seconds)
  await guess(page, round.typed, round.displayName)
  return (await roundResult(page)).points
}

// Round 1 won at 3.0s, then round 2 played to 6.6s with one wrong guess at
// 4.0s. 6.6 is between whole seconds on purpose: only a save made while
// leaving has it.
async function playIntoRoundTwo(page: Page) {
  const run = await startRun(page, 'daily', { path: '/?debug' })
  const first = await playRound(page, run.plan[0])
  await nextRound(page)
  await waitForRoundStart(page)
  await playUntil(page, 4)
  await guess(page, run.plan[1].wrong[0].typed, run.plan[1].wrong[0].name)
  await page.clock.runFor(2600)
  return { ...run, first }
}

// Presses Resume and checks round 2 comes back as it was left, then finishes it.
async function resumeRoundTwo(page: Page, plan: RoundPlan[], first: number) {
  await expect(resumeButton(page)).toContainText('Round 2 of 5')
  // Time spent away costs nothing.
  // Skipped, not played: the old round's zoom is still running behind the menu,
  // and drawing a minute of it keeps the browser busy for seconds afterwards.
  await page.clock.fastForward(59_000)
  await page.clock.runFor(1000)
  await holdFrames(page)
  await resumeButton(page).click()

  await expect(page.getByText(/^Round 2\/5$/)).toBeVisible()
  await expect(page.getByText(`Score: ${first}`)).toBeVisible()
  await expect(page.getByTestId('direction-hint')).toHaveText([plan[1].wrong[0].hint])
  await expect(mapState(page)).toHaveAttribute('data-state', 'waiting')
  expect(await timerWidth(page)).toBeCloseTo(widthAt(6.6, 1), 1)
  // The camera is where the zoom had got to (15 → 10, ease-out, 6.6 of 30s),
  // not back at the start. 400ms covers the debug readout's refresh.
  await page.clock.runFor(400)
  expect(await zoom(page)).toBeCloseTo(13.04, 1)
  expect(await timerWidth(page)).toBeCloseTo(widthAt(6.6, 1), 1)
  await expect(mapState(page)).toHaveAttribute('data-state', 'waiting')
  await releaseFrames(page)

  // Clock and zoom carry on from there: 1.4s more makes 8.0s.
  await waitForRoundStart(page)
  await playUntil(page, 1.4)
  expect(await timerWidth(page)).toBeCloseTo(widthAt(8, 1), 1)
  expect(await zoom(page)).toBeLessThan(13)
  await guess(page, plan[1].typed, plan[1].displayName)
  const second = await roundResult(page)
  expect(second.text).toContain('8.0s')
  expect(second.points).toBe(660 * MULTIPLIER[plan[1].difficulty])
  await expect(page.getByText(`Score: ${first + second.points}`)).toBeVisible()
}

test('leaving mid-round with × resumes the same round, clock, guesses and score', async ({ page }) => {
  const { plan, first } = await playIntoRoundTwo(page)
  await page.getByRole('button', { name: 'Exit to menu' }).click()
  await resumeRoundTwo(page, plan, first)
})

test('reloading mid-round resumes the same round, clock, guesses and score', async ({ page }) => {
  const { plan, first } = await playIntoRoundTwo(page)
  await page.reload()
  await openDailyMenu(page)
  await resumeRoundTwo(page, plan, first)
})

test('browser Back to the blog mid-round resumes too', async ({ page }) => {
  const { plan, first } = await playIntoRoundTwo(page)
  // What Back does when the previous history entry is the blog.
  await page.evaluate(() => {
    history.pushState(null, '', '/blog')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.getByText('← Back to game').click()
  await openDailyMenu(page)
  await resumeRoundTwo(page, plan, first)
})

test('a guess made before the picture is back is scored at the saved time, not 0s', async ({ page }) => {
  const { plan } = await startRun(page, 'daily')
  await waitForRoundStart(page)
  await playUntil(page, 10)
  await page.getByRole('button', { name: 'Exit to menu' }).click()
  await resumeButton(page).click()
  // The game clock hasn't moved since Resume, so the round clock can't have.
  await expect(mapState(page)).toHaveAttribute('data-state', 'waiting')
  await guess(page, plan[0].typed, plan[0].displayName)
  const result = await roundResult(page)
  expect(result.text).toContain('10.0s')
  expect(result.points).toBe(700 * MULTIPLIER[plan[0].difficulty])
})

test("restarting can't get back to round 1 or win back its time", async ({ page }) => {
  const { plan } = await startRun(page, 'daily')
  await waitForRoundStart(page)
  await playUntil(page, 10)
  // Out and in again and again, leaving before the clock has restarted.
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Exit to menu' }).click()
    await expect(resumeButton(page)).toContainText('Round 1 of 5')
    await resumeButton(page).click()
    expect(await timerWidth(page)).toBeCloseTo(widthAt(10), 1)
  }
  await guess(page, plan[0].typed, plan[0].displayName)
  const { points } = await roundResult(page)
  // Leaving on the result card keeps the round finished.
  await page.reload()
  await openDailyMenu(page)
  await expect(page.getByRole('button', { name: 'Play Daily Challenge' })).toHaveCount(0)
  await expect(resumeButton(page)).toContainText('Round 2 of 5')
  await resumeButton(page).click()
  await expect(page.getByText(/^Round 2\/5$/)).toBeVisible()
  await expect(page.getByText(`Score: ${points}`)).toBeVisible()
  await expect(page.getByTestId('direction-hint')).toHaveCount(0)
  expect(await timerWidth(page)).toBeCloseTo(100, 1)
})

// Plays all five rounds, stopping on the last result card, before Summary.
async function playAllFive(page: Page, plan: RoundPlan[]) {
  const points: number[] = []
  for (const [i, round] of plan.entries()) {
    points.push(await playRound(page, round))
    if (i < 4) await nextRound(page)
  }
  await expect(page.getByRole('button', { name: 'Summary' })).toBeVisible()
  return points
}

const storedDaily = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('satgueser.dailyChallenge.v1')!))

async function expectRecorded(page: Page, points: number[]) {
  const { lastCompleted } = await storedDaily(page)
  expect(lastCompleted).toMatchObject({ dateKey: '2026-11-17', totalScore: points.reduce((a, b) => a + b, 0) })
  expect(lastCompleted.rounds.map((r: { score: number }) => r.score)).toEqual(points)
}

test('leaving on the last result card with × shows the recap: the run is already recorded', async ({ page }) => {
  const { plan } = await startRun(page, 'daily')
  const points = await playAllFive(page, plan)
  await expectRecorded(page, points)
  await page.getByRole('button', { name: 'Exit to menu' }).click()

  await expect(page.getByText("Today's Challenge")).toBeVisible()
  await expect(resumeButton(page)).toHaveCount(0)
  await expectRecorded(page, points)
  // Leaving wrote no progress back.
  expect(await page.evaluate(() => localStorage.getItem('satgueser.dailyProgress.v1'))).toBeNull()
})

test("closing the tab on the last answer keeps the day, and the next day's run keeps the streak", async ({ page, context }) => {
  const { plan } = await startRun(page, 'daily')
  const points = await playAllFive(page, plan)
  // No Summary, no ×, and no unload handlers either.
  await page.close()

  const next = await context.newPage()
  const nextPlan = await startRun(next, 'daily', { time: new Date(START.getTime() + 24 * 3600_000) })
  await expectRecorded(next, points)
  await playAllFive(next, nextPlan.plan)
  expect((await storedDaily(next)).streak).toBe(2)
  await next.getByRole('button', { name: 'Summary' }).click()
  await expect(next.getByText('🔥 2-day streak')).toBeVisible()
})

// Only reachable when the completion couldn't be saved at round 5.
test('a saved run with all five rounds finished resumes to the scorecard and records it', async ({ page }) => {
  const { plan } = await startRun(page, 'daily')
  const points = await playAllFive(page, plan)
  await page.evaluate(({ cityNames }) => {
    localStorage.removeItem('satgueser.dailyChallenge.v1')
    localStorage.setItem('satgueser.dailyProgress.v1', JSON.stringify({
      version: 1,
      dateKey: '2026-11-17',
      cityNames,
      finished: cityNames.map(() => ({ elapsedSeconds: 3, wrongGuesses: 0 })),
      current: { elapsedSeconds: 0, guesses: [] },
    }))
  }, { cityNames: await page.evaluate<string[]>(`(async () => {
    const cities = (await import('/src/Cities_v2.json?import')).default
    const { buildDailyChallengeCities } = await import('/src/utils/dailyChallenge.ts')
    return buildDailyChallengeCities(cities, '2026-11-17').map(c => c.name)
  })()`) })
  await page.reload()
  await openDailyMenu(page)
  await resumeButton(page).click()

  await expect(page.getByText('Daily Challenge Complete')).toBeVisible()
  await expect(page.getByText(String(points.reduce((a, b) => a + b, 0)), { exact: true })).toBeVisible()
  for (const r of plan) await expect(page.getByText(r.displayName, { exact: true })).toBeVisible()
  await expectRecorded(page, points)
  await page.getByRole('button', { name: 'Back to Menu' }).click()
  await expect(page.getByText("Today's Challenge")).toBeVisible()
  await expect(resumeButton(page)).toHaveCount(0)
})

test('with nothing to resume, the button still says Play', async ({ page }) => {
  await page.goto('/')
  await openDailyMenu(page)
  await expect(page.getByRole('button', { name: 'Play Daily Challenge' })).toBeVisible()
  await expect(resumeButton(page)).toHaveCount(0)
})
