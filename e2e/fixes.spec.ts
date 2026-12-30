import { test, expect, type Page } from '@playwright/test'
import { guess, nextRound, playUntil, roundResult, startRun, timerWidth, waitForRoundStart } from './harness'

// Regression tests for the November 2026 audit's bug fixes (see
// docs/audit-2026-11.md, section 1). Each test names the finding it covers.

const suggestionTexts = (page: Page) => page.locator('li').allTextContents()

test('DATA-1: Daily suggestions never offer the ", USA" twin of a US city', async ({ page }) => {
  await startRun(page, 'daily')
  const input = page.getByPlaceholder(/Type a/)
  for (const city of ['New York', 'San Francisco', 'Boston', 'Philadelphia', 'Los Angeles', 'Houston', 'Atlanta', 'Phoenix', 'Dallas']) {
    await input.fill(city)
    const texts = await suggestionTexts(page)
    expect(texts, city).toContain(city)
    expect(texts, city).not.toContain(`${city}, USA`)
  }
})

for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`UI-2: suggestions open above the input and stay on screen (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await startRun(page, 'us')
    const input = page.getByPlaceholder(/Type a/)
    await input.fill('san')
    const inputTop = (await input.boundingBox())!.y
    const rows = await page.locator('li').evaluateAll(els => els.map(e => e.getBoundingClientRect()).map(r => ({ top: r.top, bottom: r.bottom })))
    expect(rows.length).toBeGreaterThan(3)
    // Every row is fully visible (the list scrolls inside itself if needed) and above the input.
    const visible = rows.filter(r => r.top >= 0 && r.bottom <= inputTop + 1)
    expect(visible.length).toBeGreaterThanOrEqual(Math.min(rows.length, 5))
    for (const r of rows) expect(r.bottom).toBeLessThanOrEqual(inputTop + 1)
  })
}

test('UI-5: Tab closes the suggestions without submitting a guess', async ({ page }) => {
  const { plan } = await startRun(page, 'us')
  await waitForRoundStart(page)
  await playUntil(page, 3)
  const before = await timerWidth(page)
  const input = page.getByPlaceholder(/Type a/)
  await input.fill(plan[0].wrong[0].typed)
  await expect(page.locator('li').first()).toBeVisible()
  await input.press('Tab')
  await expect(page.locator('li')).toHaveCount(0)
  await expect(page.getByTestId('direction-hint')).toHaveCount(0)
  expect(await timerWidth(page)).toBeCloseTo(before, 1)
})

test('the guess box clears after a wrong guess, ready for the next one', async ({ page }) => {
  const { plan } = await startRun(page, 'us')
  await waitForRoundStart(page)
  await playUntil(page, 3)
  const input = page.getByPlaceholder(/Type a/)
  // Keyboard path: type part of a wrong answer, arrow to it, press Enter.
  const wrong = plan[0].wrong[0]
  await input.fill(wrong.typed.slice(0, 4))
  const idx = (await suggestionTexts(page)).indexOf(wrong.name)
  expect(idx, `${wrong.name} is suggested`).toBeGreaterThanOrEqual(0)
  for (let i = 0; i < idx; i++) await input.press('ArrowDown')
  await input.press('Enter')
  await expect(page.getByTestId('direction-hint')).toHaveText([wrong.hint])
  await expect(input).toHaveValue('')
  await expect(input).toBeFocused()
  await expect(page.locator('li')).toHaveCount(0)
  // Mouse path.
  await guess(page, plan[0].wrong[1].typed, plan[0].wrong[1].name)
  await expect(page.getByTestId('direction-hint')).toHaveCount(2)
  await expect(input).toHaveValue('')
})

test("ENG-5: a blocked browser storage doesn't blank the Daily game-over", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('blocked', 'QuotaExceededError') }
  })
  const { plan } = await startRun(page, 'daily')
  for (const r of plan) {
    await waitForRoundStart(page)
    await playUntil(page, 3)
    await guess(page, r.typed, r.displayName)
    expect((await roundResult(page)).points).toBeGreaterThan(0)
    await nextRound(page)
  }
  await expect(page.getByText('Daily Challenge Complete')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy Result' })).toBeVisible()
})

test("UI-4: if the map can't start, a card explains it and the menus keep working", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (/webgl/i.test(type)) return null
      return (original as (...a: unknown[]) => unknown).call(this, type, ...rest)
    } as typeof original
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'US Cities', exact: true }).click()
  await page.getByRole('button', { name: /^Easy/ }).click()
  await expect(page.getByText("Can't show the satellite map")).toBeVisible()
  await page.getByRole('button', { name: 'Exit to menu' }).click()
  await expect(page.getByText('Select Difficulty')).toBeVisible()
})

test('UI-1 / APP-2: the map diagnostics only appear with ?debug', async ({ page }) => {
  await startRun(page, 'us')
  await waitForRoundStart(page)
  await expect(page.getByText(/styleReady=/)).toHaveCount(0)
})

test('UI-1 / APP-2: ?debug still shows the owner diagnostics', async ({ page }) => {
  await startRun(page, 'us', { path: '/?debug' })
  await waitForRoundStart(page)
  await expect(page.getByText(/styleReady=/)).toBeVisible()
})

test('APP-1: with the OS in light mode, page titles stay readable and the page stays dark', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'light' })
  const page = await context.newPage()
  await page.goto('/blog')
  const styles = await page.locator('h1').first().evaluate(h => ({ color: getComputedStyle(h).color, bg: getComputedStyle(document.documentElement).backgroundColor }))
  expect(styles.color).toBe('rgb(243, 244, 246)')
  expect(styles.bg).toBe('rgb(17, 17, 17)')
  await context.close()
})

test("V-1 / APP-5: on a small phone the × doesn't cover the round counter and the cards fit", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const { plan } = await startRun(page, 'us')
  await waitForRoundStart(page)
  const exit = (await page.getByRole('button', { name: 'Exit to menu' }).boundingBox())!
  const counter = (await page.getByText(/^Round 1\/5$/).boundingBox())!
  const overlaps = exit.x < counter.x + counter.width && counter.x < exit.x + exit.width && exit.y < counter.y + counter.height && counter.y < exit.y + exit.height
  expect(overlaps).toBe(false)
  for (const r of plan) {
    await waitForRoundStart(page)
    await playUntil(page, 3)
    await guess(page, r.typed, r.displayName)
    await roundResult(page)
    await nextRound(page)
  }
  const card = (await page.locator('.results-card', { hasText: 'Game Over' }).boundingBox())!
  expect(card.x).toBeGreaterThanOrEqual(0)
  expect(card.x + card.width).toBeLessThanOrEqual(360)
})

test('APP-4 / BLOG-2: the Blog link is hidden mid-game, and the tab title resets after the blog', async ({ page }) => {
  await startRun(page, 'us')
  // These tests run with Supabase off, where Blog is the menu's only item: with
  // it hidden mid-game there's nothing to open, so the bubble isn't shown.
  await expect(page.getByRole('menuitem', { name: 'Blog' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Exit to menu' }).click()
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Blog' }).click()
  await expect(page).toHaveTitle(/Tips & Tricks/)
  await page.getByText('← Back to game').click()
  await expect(page).toHaveTitle('SatGueser — Guess the Place from Space')
})

// Real time, and clicked from inside the page: the title's 750ms hide timer has
// to come due between the click on × and React re-rendering, a window of a few
// milliseconds that neither the fake clock nor a driven mouse can aim at.
test('× at any moment just after starting leaves the menu on screen', async ({ page }) => {
  await page.route(/mapbox\.com/, route => route.request().url().includes('/styles/')
    ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: 8, sources: {}, layers: [] }) })
    : route.fulfill({ status: 204, body: '' }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Start Game' }).click()
  await expect(page.getByRole('button', { name: /^Easy/ })).toBeVisible()
  // A slow phone's CPU: React takes longer to re-render, which widens the
  // window the race needs.
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: 8 })

  const blankAt = await page.evaluate(async () => {
    const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    const button = (name: RegExp) => [...document.querySelectorAll('button')]
      .find(b => name.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))
    const blank: number[] = []
    for (let delay = 600; delay <= 1000; delay += 50) {
      const started = performance.now()
      button(/^Easy/)!.click()
      while (performance.now() - started < delay) await sleep(1)
      button(/Exit to menu/)!.click()
      await sleep(1000)
      if (!button(/^Easy/)) {
        blank.push(delay)
        break
      }
    }
    return blank
  })
  expect(blankAt, 'delays (ms) after which × left nothing on screen').toEqual([])
})

test('the opening screen links to the blog, and each view sets its own canonical address', async ({ page }) => {
  await page.route(/mapbox\.com/, route => route.fulfill({ status: 204, body: '' }))
  await page.goto('/')
  const canonical = page.locator('link[rel="canonical"]')
  // Survives only if the page isn't reloaded.
  await page.evaluate(() => { document.body.dataset.sameDocument = 'yes' })

  await page.getByRole('link', { name: 'Tips & Tricks' }).click()
  await expect(canonical).toHaveAttribute('href', 'https://satgueser.app/blog')
  await page.getByRole('link', { name: /How to spot|spot cities/i }).first().click()
  await expect(canonical).toHaveAttribute('href', /\/blog\/2026-/)
  await page.getByRole('link', { name: '← Back to Tips & Tricks' }).click()
  await page.getByRole('link', { name: '← Back to game' }).click()
  await expect(canonical).toHaveAttribute('href', 'https://satgueser.app/')
  await expect(page.locator('body')).toHaveAttribute('data-same-document', 'yes')
})
