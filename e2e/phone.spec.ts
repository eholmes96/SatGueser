import { test, expect, type Locator, type Page } from '@playwright/test'
import { guess, startRun, type RoundPlan } from './harness'

// A phone with its keyboard open has about 400px of page left, or less, and a
// round's hint thread keeps growing. The newest hint and the guess box have to
// stay where the player can see them.

const EIGHT = 8 // wrong guesses that still leave the round live

// How much of an element can be seen: its box, cut down by the window and by
// every ancestor that scrolls or clips.
const visibleBox = (locator: Locator) => locator.evaluate(el => {
  const rect = el.getBoundingClientRect()
  let top = Math.max(rect.top, 0), bottom = Math.min(rect.bottom, innerHeight)
  let left = Math.max(rect.left, 0), right = Math.min(rect.right, innerWidth)
  for (let a = el.parentElement; a; a = a.parentElement) {
    if (getComputedStyle(a).overflowY === 'visible') continue
    const box = a.getBoundingClientRect()
    top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom)
    left = Math.max(left, box.left); right = Math.min(right, box.right)
  }
  return { top, bottom, hidden: rect.height - Math.max(0, bottom - top) + rect.width - Math.max(0, right - left) }
})

async function expectFullyVisible(locator: Locator, what: string) {
  await expect.poll(async () => (await visibleBox(locator)).hidden, { message: `pixels of ${what} out of sight` }).toBeLessThan(1)
}

const guessBox = (page: Page) => page.getByPlaceholder(/Type an airport/)
const newestWrongGuess = (page: Page) => page.getByTestId('direction-hint').last()

async function wrongGuesses(page: Page, round: RoundPlan, count: number) {
  for (let i = 0; i < count; i++) {
    const w = round.wrong[i % round.wrong.length]
    await guess(page, w.typed, w.name)
  }
}

const revealHint = (page: Page) => page.getByRole('button', { name: 'Reveal a hint' }).click()

// An Airports round (two place hints) on a paused clock, with the thread at its
// longest: both hints, then eight wrong guesses.
async function fullThread(page: Page) {
  const { plan } = await startRun(page, 'airports')
  await revealHint(page)
  await revealHint(page)
  await expect(page.getByRole('button', { name: 'Reveal a hint' })).toHaveText('Hint 2/2')
  await wrongGuesses(page, plan[0], EIGHT)
  await expect(page.getByTestId('direction-hint')).toHaveCount(EIGHT)
  return plan
}

for (const viewport of [{ width: 390, height: 400 }, { width: 360, height: 330 }]) {
  test(`${viewport.width}x${viewport.height}: a full thread leaves the top bar, newest hint and guess box on screen`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await fullThread(page)
    await expectFullyVisible(page.getByText(/^Round 1\/5$/), 'the round counter')
    await expectFullyVisible(page.getByTestId('timer-fill').locator('..'), 'the timer')
    await expectFullyVisible(page.getByRole('button', { name: 'Exit to menu' }), 'the × button')
    await expectFullyVisible(newestWrongGuess(page), 'the newest hint')
    await expectFullyVisible(guessBox(page), 'the guess box')
  })
}

test('the newest entry is at the bottom of the thread, and comes into view when it arrives', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 400 })
  const { plan } = await startRun(page, 'airports')
  // The round's first place hint, to find its bubble by what it says.
  const hintText = await page.evaluate(`(async (name) => {
    const { playableAirports } = await import('/src/utils/airports.ts')
    return playableAirports.find(a => a.displayName === name).hints[0]
  })(${JSON.stringify(plan[0].displayName)})`) as string
  const hint = page.getByText(hintText, { exact: true })
  const guesses = page.getByTestId('direction-hint')

  await wrongGuesses(page, plan[0], 6)
  await expect(guesses).toHaveCount(6)
  // A place hint revealed after wrong guesses goes below them.
  await revealHint(page)
  await expectFullyVisible(hint, 'the hint just revealed')
  expect((await hint.boundingBox())!.y).toBeGreaterThan((await guesses.last().boundingBox())!.y)

  // Scrolled up to reread the first one, then another guess.
  await guesses.first().evaluate(el => el.scrollIntoView({ block: 'nearest' }))
  await expectFullyVisible(guesses.first(), 'the oldest entry, scrolled to')
  await wrongGuesses(page, plan[0], 1)
  await expect(guesses).toHaveCount(7)
  await expectFullyVisible(guesses.last(), 'the newest entry')
  expect((await guesses.last().boundingBox())!.y).toBeGreaterThan((await hint.boundingBox())!.y)
})

test('a keyboard that only shrinks the visual viewport: the thread stays short and in the visible part', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await fullThread(page)
  // What iOS does when the keyboard opens: the layout (and dvh) stay, only the
  // visual viewport gets shorter.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => 400 })
    window.visualViewport!.dispatchEvent(new Event('resize'))
  })

  // The height of the part of the thread that shows.
  const threadHeight = async () => {
    const boxes = await Promise.all((await page.getByTestId('direction-hint').all()).map(visibleBox))
    const shown = boxes.filter(b => b.bottom > b.top)
    return Math.max(...shown.map(b => b.bottom)) - Math.min(...shown.map(b => b.top))
  }
  // 35% of 400.
  await expect.poll(threadHeight).toBeLessThanOrEqual(140)

  // The bottom 400px of the 664 is what the player sees.
  for (const [locator, what] of [[newestWrongGuess(page), 'the newest hint'], [guessBox(page), 'the guess box']] as const) {
    await expectFullyVisible(locator, what)
    expect((await visibleBox(locator)).top, what).toBeGreaterThanOrEqual(664 - 400)
  }
})

test('shrinking the window after the hints arrived keeps the newest one in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await fullThread(page)
  await expectFullyVisible(newestWrongGuess(page), 'the newest hint')
  await page.setViewportSize({ width: 390, height: 400 })
  await expectFullyVisible(newestWrongGuess(page), 'the newest hint')
  await expectFullyVisible(guessBox(page), 'the guess box')
})
