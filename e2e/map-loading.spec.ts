import { test, expect, type Page, type Route } from '@playwright/test'
import { START, timerWidth } from './harness'

// The round clock only runs while there is a picture to play on. Unlike the
// other specs' empty style, this one has a satellite layer, so the map really
// requests tiles, and each test decides what the "network" does with them.
//
// The clock is still the paused fake one. Tiles load in real time, so tick()
// gives them a moment between steps of game time.

// 'hold' leaves a request unanswered until release().
type TileNet = 'ok' | 'hold' | 'offline' | 403 | 503

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const CORS = { 'access-control-allow-origin': '*' }
const STYLE = {
  version: 8,
  sources: { satellite: { type: 'raster', url: 'mapbox://mapbox.satellite', tileSize: 256 } },
  layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }],
}
// The credits that Mapbox's own satellite source asks for.
const ATTRIBUTION = ['© Mapbox', '© OpenStreetMap', 'Improve this map', '© Maxar'].map(text => `<a href="https://example.com/">${text}</a>`).join(' ')
const TILEJSON = { tilejson: '2.2.0', attribution: ATTRIBUTION, minzoom: 0, maxzoom: 22, tiles: ['https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.png'] }

async function stubMap(page: Page) {
  const net = {
    tiles: 'ok' as TileNet,
    // The same for tiles the game downloads ahead of the map; undefined for no
    // different. (Playwright turns the browser's cache off, so the map asks for
    // those again.)
    ahead: undefined as TileNet | undefined,
    aheadRequested: [] as string[],
    // 'hang' leaves the request unanswered for good, 'hold' until
    // releaseTileJson().
    tileJson: 'ok' as 'ok' | 'offline' | 'hang' | 'hold',
    heldTileJson: [] as Route[],
    // 403: the token isn't allowed on this URL.
    style: 'ok' as 'ok' | 403,
    styleRequests: 0,
    // Every tile URL and TileJSON request, in order.
    requested: [] as string[],
    tileJsonRequests: 0,
    held: [] as Route[],
    // Fails just the next tile asked for.
    failOne: false,
    // Never answers just the next tile asked for: that once, or 'always' that
    // tile, however often.
    hangOne: false as boolean | 'always',
    hungForGood: '',
    release() {
      net.tiles = 'ok'
      net.ahead = undefined
      for (const route of net.held.splice(0)) void serve(route)
    },
    releaseOne() {
      const route = net.held.shift()
      if (route) void serve(route)
    },
    releaseTileJson() {
      net.tileJson = 'ok'
      for (const route of net.heldTileJson.splice(0)) void json(route, TILEJSON)
    },
  }
  const json = (route: Route, body: unknown) => route.fulfill({ contentType: 'application/json', headers: CORS, body: JSON.stringify(body) })
  const serve = (route: Route) => route.fulfill({ contentType: 'image/png', headers: CORS, body: PIXEL })

  await page.route(/mapbox\.com/, route => {
    const url = route.request().url()
    if (url.includes('/styles/')) {
      net.styleRequests++
      return net.style === 'ok' ? json(route, STYLE) : route.fulfill({ status: net.style, headers: CORS, body: '' })
    }
    if (url.includes('mapbox.satellite.json')) {
      net.tileJsonRequests++
      if (net.tileJson === 'hang') return
      if (net.tileJson === 'hold') { net.heldTileJson.push(route); return }
      return net.tileJson === 'ok' ? json(route, TILEJSON) : route.abort('internetdisconnected')
    }
    if (!url.includes('/v4/')) return route.fulfill({ status: 204, headers: CORS, body: '' })
    // mapbox-gl asks for images by type; the game's own download doesn't.
    if (!route.request().headers().accept?.includes('image/webp')) {
      net.aheadRequested.push(new URL(url).pathname)
      const how = net.ahead ?? net.tiles
      if (how === 'hold') { net.held.push(route); return }
      if (how === 'offline') return route.abort('internetdisconnected')
      return typeof how === 'number' ? route.fulfill({ status: how, headers: CORS, body: '' }) : serve(route)
    }
    net.requested.push(new URL(url).pathname)
    if (net.failOne) {
      net.failOne = false
      return route.fulfill({ status: 503, headers: CORS, body: '' })
    }
    const { pathname } = new URL(url)
    if (net.hangOne || net.hungForGood === pathname) {
      if (net.hangOne === 'always') net.hungForGood = pathname
      net.hangOne = false
      return
    }
    if (net.tiles === 'hold') { net.held.push(route); return }
    if (net.tiles === 'offline') return route.abort('internetdisconnected')
    if (typeof net.tiles === 'number') return route.fulfill({ status: net.tiles, headers: CORS, body: '' })
    return serve(route)
  })
  return net
}

async function tick(page: Page, ms: number) {
  for (let t = 0; t < ms; t += 100) {
    await page.clock.runFor(100)
    await page.waitForTimeout(15)
  }
}

// Steps game time until `done`, for at most `ms` of it.
async function tickUntil(page: Page, done: () => Promise<boolean>, ms = 5000) {
  for (let t = 0; t < ms; t += 100) {
    if (await done()) return
    await tick(page, 100)
  }
  expect(await done(), `still not there after ${ms}ms of game time`).toBe(true)
}

// Opens the menu with the game clock paused.
async function open(page: Page, net: Awaited<ReturnType<typeof stubMap>>) {
  await page.clock.install({ time: START })
  await page.addInitScript(() => { Math.random = () => 0.999 })
  await page.goto('/')
  await page.clock.pauseAt(new Date(START.getTime() + 60_000))
  // Let the menu's world view get its tiles first, so that what a test does to
  // the network afterwards only happens to the round's.
  if (net.tileJson === 'ok' && net.style === 'ok') {
    await tickUntil(page, async () => net.requested.length > 0)
    await tick(page, 500)
  }
}

async function play(page: Page, tab = 'US Cities') {
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: tab, exact: true }).click()
  await page.getByRole('button', { name: /^Easy/ }).click()
}

const card = (page: Page) => page.getByText('Satellite image failed to load')
const loading = (page: Page) => page.getByRole('status').filter({ hasText: 'Loading satellite image' })
const retry = (page: Page) => page.getByRole('button', { name: 'Retry' })
const picture = (page: Page) => page.locator('[data-state]')
const clockRuns = async (page: Page) => (await timerWidth(page)) < 99.9

async function expectClockStopped(page: Page, ms: number) {
  const before = await timerWidth(page)
  await tick(page, ms)
  expect(await timerWidth(page)).toBe(before)
}

async function expectClockRunning(page: Page) {
  const before = await timerWidth(page)
  await tick(page, 1000)
  expect(await timerWidth(page)).toBeLessThan(before - 2)
}

test('slow tiles: the clock waits, behind a loading notice, until the picture is there', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.tiles = 'hold'
  await play(page)
  await tick(page, 5000)
  expect(await timerWidth(page)).toBe(100)
  await expect(loading(page)).toBeVisible()
  await expect(picture(page)).toHaveCSS('opacity', '0')

  net.release()
  await tickUntil(page, () => clockRuns(page))
  // The full 30s is still there when the picture arrives.
  expect(await timerWidth(page)).toBeGreaterThan(95)
  await expect(loading(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  await expect(card(page)).toHaveCount(0)
})

test('TileJSON failure: a card and a stopped clock, not a blank screen, and Retry recovers', async ({ page }) => {
  const net = await stubMap(page)
  net.tileJson = 'offline'
  await open(page, net)
  // Real time for the failed request to land before the round starts.
  await expect.poll(() => net.tileJsonRequests).toBeGreaterThan(0)
  await play(page)
  await tick(page, 5000)
  await expect(card(page)).toBeVisible()
  expect(await timerWidth(page)).toBe(100)

  net.tileJson = 'ok'
  await retry(page).click()
  await tickUntil(page, () => clockRuns(page))
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  expect(net.requested.length).toBeGreaterThan(0)
})

test('offline mid-round: the clock pauses, then carries on by itself once tiles load again', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  net.tiles = 'offline'
  await tickUntil(page, async () => (await card(page).count()) > 0, 15_000)
  await expect(picture(page)).toHaveCSS('opacity', '0')
  const paused = await timerWidth(page)
  expect(paused).toBeGreaterThan(40)
  await expectClockStopped(page, 8000)
  await expect(card(page)).toBeVisible()

  // No click and no `online` event.
  net.tiles = 'ok'
  await tickUntil(page, async () => (await timerWidth(page)) < paused, 8000)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  // Carried on from where it paused: not reset, not charged for the outage.
  expect(await timerWidth(page)).toBeGreaterThan(paused - 5)
  await expectClockRunning(page)
})

// Until the replaced source's TileJSON answers there are no tiles, which to
// mapbox-gl looks the same as all of them being loaded.
test('a slow TileJSON after Retry: the clock waits for the picture', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  net.tiles = 'offline'
  await tickUntil(page, async () => (await card(page).count()) > 0, 15_000)
  const paused = await timerWidth(page)

  net.tiles = 'ok'
  net.tileJson = 'hold'
  await retry(page).click()
  await expect.poll(() => net.heldTileJson.length).toBe(1)
  for (let i = 0; i < 6; i++) {
    await tick(page, 500)
    expect(await timerWidth(page)).toBe(paused)
    await expect(picture(page)).toHaveCSS('opacity', '0', { timeout: 0 })
  }

  net.releaseTileJson()
  await tickUntil(page, async () => (await timerWidth(page)) < paused)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  expect(await timerWidth(page)).toBeGreaterThan(paused - 5)
  await expectClockRunning(page)
})

test('Retry asks for the failed tiles again', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.tiles = 503
  const before = net.requested.length
  await play(page)
  await tickUntil(page, async () => (await card(page).count()) > 0)
  expect(await timerWidth(page)).toBe(100)
  const failed = new Set(net.requested.slice(before))
  expect(failed.size).toBeGreaterThan(0)

  // Game time stands still here, so only the button can be what retries.
  net.tiles = 'ok'
  const mark = net.requested.length
  await retry(page).click()
  await expect.poll(async () => {
    await page.clock.runFor(100)
    const again = new Set(net.requested.slice(mark))
    return [...failed].filter(url => !again.has(url))
  }).toEqual([])
  await tickUntil(page, () => clockRuns(page))
  await expect(card(page)).toHaveCount(0)
})

for (const when of ['while loading', 'mid-round'] as const) {
  test(`one failed tile ${when} is not worth a card`, async ({ page }) => {
    const net = await stubMap(page)
    await open(page, net)
    if (when === 'while loading') net.failOne = true
    await play(page)
    await tickUntil(page, () => clockRuns(page))
    if (when === 'mid-round') net.failOne = true
    for (let i = 0; i < 8; i++) {
      await tick(page, 500)
      await expect(card(page)).toHaveCount(0, { timeout: 0 })
    }
    expect(net.failOne, 'a tile did fail').toBe(false)
    await expectClockRunning(page)
  })
}

test('slow but working: the card after 12s, no reload, and the same requests finish the job', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.tiles = 'hold'
  const before = net.requested.length
  const tileJsonBefore = net.tileJsonRequests
  await play(page)
  await tick(page, 11_000)
  await expect(card(page)).toHaveCount(0)
  await tickUntil(page, async () => (await card(page).count()) > 0, 3000)
  expect(await timerWidth(page)).toBe(100)

  // Several automatic-retry intervals: a reload would ask for everything again.
  await tick(page, 10_000)
  const asked = net.requested.slice(before)
  expect(new Set(asked).size).toBe(asked.length)
  expect(net.tileJsonRequests).toBe(tileJsonBefore)

  net.release()
  await tickUntil(page, () => clockRuns(page))
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  expect(net.tileJsonRequests).toBe(tileJsonBefore)
})

test("the token-restricted card isn't replaced by the generic one when the wait times out", async ({ page }) => {
  const net = await stubMap(page)
  net.style = 403
  await open(page, net)
  await expect.poll(() => net.styleRequests).toBeGreaterThan(0)
  await play(page)
  const restricted = page.getByText("Map imagery isn't available on this domain")
  await tick(page, 3000)
  await expect(restricted).toBeVisible()
  await tick(page, 10_000)
  await expect(restricted).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

// Both happen before the map's first 'load', where Retry has only the style to
// ask for again.
for (const what of ['TileJSON', 'menu tile'] as const) {
  test(`a hung ${what}: Retry asks again, and the round starts`, async ({ page }) => {
    const net = await stubMap(page)
    if (what === 'TileJSON') net.tileJson = 'hang'
    else net.hangOne = true
    await open(page, net)
    await expect.poll(() => net.tileJsonRequests).toBeGreaterThan(0)
    await play(page)
    await tickUntil(page, async () => (await card(page).count()) > 0, 15_000)
    expect(await timerWidth(page)).toBe(100)

    net.tileJson = 'ok'
    await retry(page).click()
    await tickUntil(page, () => clockRuns(page))
    await expect(card(page)).toHaveCount(0)
    await expect(picture(page)).toHaveCSS('opacity', '1')
  })
}

for (const [width, height] of [[1280, 800], [390, 664]]) {
  test(`${width}x${height}: one hung tile is asked for again, and the round starts with the whole picture`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const net = await stubMap(page)
    await open(page, net)
    net.hangOne = true
    const mark = net.requested.length
    await play(page)
    await tick(page, 1500)
    expect(net.hangOne, 'a tile was hung').toBe(false)
    expect(await timerWidth(page)).toBe(100)
    const hung = net.requested[mark]
    await tickUntil(page, () => clockRuns(page), 2000)
    expect(net.requested.filter(p => p === hung)).toHaveLength(2)
    await expect(picture(page)).toHaveCSS('opacity', '1')
  })
}

test('one tile that hangs every time: the round starts without it', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.hangOne = 'always'
  await play(page)
  await tick(page, 2500)
  expect(await timerWidth(page)).toBe(100)
  await tickUntil(page, () => clockRuns(page), 2500)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  // Nor does it pause the round later.
  await tick(page, 8000)
  await expect(card(page)).toHaveCount(0)
  await expectClockRunning(page)
})

test("the network coming back mid-round asks again at once for what was never answered", async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)
  net.tiles = 'hold'
  await tickUntil(page, async () => (await picture(page).getAttribute('data-state')) === 'waiting', 15_000)
  await tick(page, 1000)
  // New requests are answered, but the old ones never will be.
  net.tiles = 'ok'
  net.ahead = 'ok'
  await tick(page, 1000)
  await expect(picture(page)).toHaveAttribute('data-state', 'waiting')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await tickUntil(page, async () => (await picture(page).getAttribute('data-state')) === 'running', 1500)
  await expectClockRunning(page)
})

test("an automatic retry that hangs doesn't leave a card without a Retry button", async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)
  net.tiles = 403
  const restricted = page.getByText("Map imagery isn't available on this domain")
  await tickUntil(page, async () => (await restricted.count()) > 0, 10_000)
  await expect(retry(page)).toHaveCount(0)
  net.tileJson = 'hang'
  await tickUntil(page, async () => (await retry(page).count()) > 0, 17_000)
  net.tiles = 'ok'
  net.tileJson = 'ok'
  await retry(page).click()
  await tickUntil(page, async () => (await picture(page).getAttribute('data-state')) === 'running')
})

test("a round doesn't start in a tab that nobody is looking at", async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.tiles = 'hold'
  await play(page)
  await tick(page, 1000)
  const hide = (hidden: boolean) => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { value, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await hide(true)
  net.release()
  await tick(page, 5000)
  expect(await timerWidth(page)).toBe(100)
  await hide(false)
  await tickUntil(page, () => clockRuns(page), 1000)
})

test('every request hanging mid-round pauses the clock, which resumes when they arrive', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  // No errors at all: the requests just stay out.
  net.tiles = 'hold'
  await tickUntil(page, async () => (await card(page).count()) > 0, 15_000)
  await expect(picture(page)).toHaveCSS('opacity', '0')
  const paused = await timerWidth(page)
  expect(paused).toBeGreaterThan(40)
  await expectClockStopped(page, 8000)

  net.release()
  await tickUntil(page, async () => (await timerWidth(page)) < paused)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  expect(await timerWidth(page)).toBeGreaterThan(paused - 5)
  await expectClockRunning(page)
})

// The resumed round lands on the same view, whose requests are still unanswered.
test('leaving a hung round and resuming the Daily asks for its tiles again', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await page.getByRole('button', { name: 'Play Daily Challenge' }).click()
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  net.tiles = 'hold'
  await tickUntil(page, async () => (await card(page).count()) > 0, 15_000)
  const paused = await timerWidth(page)
  await page.getByRole('button', { name: 'Exit to menu' }).click()

  // The network is back, but the held requests are never answered.
  net.tiles = 'ok'
  await page.getByRole('button', { name: /^Resume Daily Challenge/ }).click()
  await tickUntil(page, async () => (await timerWidth(page)) < paused, 5000)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  expect(await timerWidth(page)).toBeGreaterThan(paused - 5)
  await expectClockRunning(page)
})

// Left before any card, or while a retry's requests are still out: no stall is
// on record, but the next round must not wait on the same dead requests.
test("leaving during a retry's wait and resuming the Daily asks for its tiles again", async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await page.getByRole('button', { name: 'Play Daily Challenge' }).click()
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  net.tiles = 'hold'
  await tickUntil(page, async () => (await card(page).count()) > 0, 15_000)
  const paused = await timerWidth(page)
  await retry(page).click()
  await tick(page, 3000)
  await expect(card(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Exit to menu' }).click()

  // The network is back, but the held requests are never answered.
  net.tiles = 'ok'
  await page.getByRole('button', { name: /^Resume Daily Challenge/ }).click()
  await tickUntil(page, async () => (await timerWidth(page)) < paused, 5000)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  expect(await timerWidth(page)).toBeGreaterThan(paused - 5)
  await expectClockRunning(page)
})

// The requests hang too late for the running round to have stalled, so only
// what's still out tells the resumed round to ask again.
test('leaving just as requests start hanging and resuming the Daily asks for its tiles again', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await page.getByRole('button', { name: 'Play Daily Challenge' }).click()
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  net.tiles = 'hold'
  await tickUntil(page, async () => net.held.length >= 4, 10_000)
  await expect(card(page)).toHaveCount(0)
  await expectClockRunning(page)
  const paused = await timerWidth(page)
  await page.getByRole('button', { name: 'Exit to menu' }).click()

  // The network is back, but the held requests are never answered.
  net.tiles = 'ok'
  await page.getByRole('button', { name: /^Resume Daily Challenge/ }).click()
  // The saved time, which the bar last drawn can be a tick behind.
  const resumed = await timerWidth(page)
  expect(Math.abs(resumed - paused)).toBeLessThan(1)
  await tickUntil(page, async () => (await timerWidth(page)) < resumed, 5000)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  await expectClockRunning(page)
})

test('a normal Daily resume, in the same page or a fresh one, reloads nothing', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await page.getByRole('button', { name: 'Play Daily Challenge' }).click()
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 2000)

  let asked = net.tileJsonRequests
  await page.getByRole('button', { name: 'Exit to menu' }).click()
  await page.getByRole('button', { name: /^Resume Daily Challenge/ }).click()
  let resumed = await timerWidth(page)
  await tickUntil(page, async () => (await timerWidth(page)) < resumed)
  expect(net.tileJsonRequests).toBe(asked)

  // Resumed before the new page's first 'load', which is then what starts it.
  net.tileJson = 'hold'
  await page.reload()
  await expect.poll(() => net.heldTileJson.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Start Game' }).click()
  await page.getByRole('button', { name: 'Daily Challenge', exact: true }).click()
  await page.getByRole('button', { name: /^Resume Daily Challenge/ }).click()
  resumed = await timerWidth(page)
  asked = net.tileJsonRequests
  net.releaseTileJson()
  await tickUntil(page, async () => (await timerWidth(page)) < resumed)
  await tick(page, 1000)
  expect(net.tileJsonRequests).toBe(asked)
})

test('leaving before the first load finishes: the next game asks for the style again', async ({ page }) => {
  const net = await stubMap(page)
  net.tileJson = 'hang'
  await open(page, net)
  await expect.poll(() => net.tileJsonRequests).toBeGreaterThan(0)
  await play(page)
  await tick(page, 5000)
  await expect(card(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Exit to menu' }).click()

  net.tileJson = 'ok'
  const before = net.tileJsonRequests
  await page.getByRole('button', { name: /^Easy/ }).click()
  await tickUntil(page, () => clockRuns(page), 5000)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  // Once for the new style's own source, unless that's cancelled before it's
  // sent, and once for the one with larger tiles that replaces it: the round
  // doesn't reload it again on top.
  expect(net.tileJsonRequests - before).toBeLessThanOrEqual(2)
})

for (const height of [400, 664]) {
  test(`390x${height}: a long hint thread gives way to the card, and Retry leaves the guess box focused`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height })
    const net = await stubMap(page)
    await open(page, net)
    await play(page, 'Airports')
    await tickUntil(page, () => clockRuns(page))
    const hint = page.getByRole('button', { name: 'Reveal a hint' })
    await hint.click()
    await hint.click()
    // None of these is among the first Easy airports, the ones drawn.
    const wrong = [['BOO', 'Bodø'], ['TOS', 'Tromsø'], ['RNN', 'Bornholm'], ['LCJ', 'Łódź'], ['DIY', 'Diyarbakır']]
    const input = page.getByPlaceholder(/Type an airport/)
    for (const [code] of wrong) {
      await input.fill(code)
      await page.locator('li').filter({ hasText: `(${code})` }).dispatchEvent('mousedown')
    }
    const newest = page.getByTestId('direction-hint').last()
    await expect(page.getByTestId('direction-hint')).toHaveCount(wrong.length)

    net.tiles = 503
    await tickUntil(page, async () => (await card(page).count()) > 0, 12_000)
    await expect(newest).toBeHidden()

    net.tiles = 'ok'
    await input.focus()
    // A real click: it fails if anything lies over the button.
    await retry(page).click({ timeout: 5000 })
    await expect(input).toBeFocused()
    await tickUntil(page, async () => (await card(page).count()) === 0 && (await newest.isVisible()))
    await expect(newest).toBeInViewport({ ratio: 1 })
  })
}

// Mapbox's terms require its logo and the attribution "i" to stay visible.
for (const [width, height] of [[390, 664], [320, 568], [390, 400], [600, 800], [1024, 700], [1280, 800]]) {
  test(`${width}x${height}: nothing covers the Mapbox logo or the attribution, closed or open`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const net = await stubMap(page)
    await open(page, net)
    // Airports: with the Hint button, the widest guess box.
    await play(page, 'Airports')
    await tickUntil(page, () => clockRuns(page))

    // Points of an element that are off screen or have something else on top.
    // Starts 4px in, past the rounded corners.
    const covered = (selector: string) => page.locator(selector).evaluate(el => {
      const { left, right, top, bottom } = el.getBoundingClientRect()
      const points: string[] = []
      for (let x = left + 4; x <= right - 4; x += 2) {
        for (let y = top + 4; y <= bottom - 4; y += 2) {
          if (!el.contains(document.elementFromPoint(x, y))) points.push(`${Math.round(x)},${Math.round(y)}`)
        }
      }
      return points
    })
    const logo = '.mapboxgl-ctrl-logo', attribution = '.mapboxgl-ctrl-attrib'
    await expect(page.locator(logo)).toBeVisible()
    expect(await covered(logo)).toEqual([])
    expect(await covered(attribution)).toEqual([])

    await page.locator('.mapboxgl-ctrl-attrib-button').click()
    await expect(page.getByRole('link', { name: '© Maxar' })).toBeVisible()
    expect(await covered(logo)).toEqual([])
    expect(await covered(attribution)).toEqual([])
  })
}

// Tile paths as [zoom, x, y].
const parse = (path: string) => path.match(/(\d+)\/(\d+)\/(\d+)@2x/)!.slice(1).map(Number)

test('downloads the rest of the zoom and all of the next round ahead of the map', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  // Two seconds in, the map itself has only needed the first level or two.
  await tick(page, 2000)
  await expect.poll(() => new Set(net.aheadRequested.map(p => parse(p)[0])).size).toBe(6)
  expect(Math.min(...net.requested.map(p => parse(p)[0]).filter(z => z > 4))).toBeGreaterThanOrEqual(14)
  // Two places' worth at the widest level: tiles that aren't neighbours.
  await expect.poll(() => {
    const xs = [...new Set(net.aheadRequested.map(parse).filter(([z]) => z === 10).map(([, x]) => x))].sort((a, b) => a - b)
    return xs.some((x, i) => i > 0 && x - xs[i - 1] > 5)
  }).toBe(true)
  // Each asked for once.
  expect(new Set(net.aheadRequested).size).toBe(net.aheadRequested.length)
})

test('failed downloads ahead go unnoticed: the map asks for those tiles itself', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.ahead = 'offline'
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 6000)
  await expect(card(page)).toHaveCount(0)
  await expect(picture(page)).toHaveAttribute('data-state', 'running')
  // It gave up after a few, rather than hammer a dead connection.
  expect(net.aheadRequested.length).toBeLessThan(10)
})

// What the browser reports for its downloads, made up.
const connection = (page: Page, tilesPerSecond: number) => page.addInitScript(perSecond => {
  window.PerformanceObserver = class {
    callback: PerformanceObserverCallback
    constructor(callback: PerformanceObserverCallback) { this.callback = callback }
    observe() {
      const entries = [0, 1, 2, 3].map(() => ({
        name: 'https://api.mapbox.com/v4/mapbox.satellite/1/0/0@2x.webp', startTime: 0, responseEnd: 4000 / perSecond, transferSize: 50_000,
      }))
      this.callback({ getEntries: () => entries } as unknown as PerformanceObserverEntryList, this as unknown as PerformanceObserver)
    }
    disconnect() {}
    takeRecords() { return [] }
  } as unknown as typeof PerformanceObserver
}, tilesPerSecond)
const slowConnection = (page: Page) => connection(page, 4)

// The zoom level of the round's first tiles says how large they're drawn: 15 for
// normal ones here, one more for sharp, one less for coarse.
for (const [what, density, speed, level] of [
  ['a slow connection gets coarse tiles', 1, 4, 14],
  ['a good one gets normal tiles on a standard screen', 1, 200, 15],
  ['a good one gets sharp tiles on a high-density screen', 2, 200, 16],
  ['a middling one gets normal tiles on a high-density screen', 2, 14, 15],
] as const) {
  test.describe(what, () => {
    test.use({ deviceScaleFactor: density })
    test('from the start of the round', async ({ page }) => {
      await connection(page, speed)
      const net = await stubMap(page)
      await open(page, net)
      const mark = net.requested.length
      await play(page)
      await tickUntil(page, async () => net.requested.length > mark)
      await tick(page, 300)
      expect(Math.max(...net.requested.slice(mark).map(p => parse(p)[0]))).toBe(level)
    })
  })
}

test('a slow connection: the clock waits for a head start, with a percentage, then runs', async ({ page }) => {
  await slowConnection(page)
  const net = await stubMap(page)
  await open(page, net)
  // The opening picture loads, but nothing after it.
  net.ahead = 'hold'
  await play(page)
  await tick(page, 4000)
  expect(await timerWidth(page)).toBe(100)
  await expect(loading(page)).toHaveText(/Loading satellite image… \d+%/)
  await expect(picture(page)).toHaveCSS('opacity', '0')
  await expect(card(page)).toHaveCount(0)

  net.release()
  await tickUntil(page, () => clockRuns(page))
  await expect(loading(page)).toHaveCount(0)
  await expect(picture(page)).toHaveCSS('opacity', '1')
})

test('a slow connection never holds a round back for more than 6s once its picture is there', async ({ page }) => {
  await connection(page, 1)
  const net = await stubMap(page)
  await open(page, net)
  net.ahead = 'hold'
  await play(page)
  // One more tile every half a second: far from enough.
  const trickle = async (ms: number) => {
    for (let t = 0; t < ms; t += 500) {
      net.releaseOne()
      await tick(page, 500)
    }
  }
  await trickle(5500)
  expect(await timerWidth(page)).toBe(100)
  await expect(loading(page)).toBeVisible()
  await trickle(1500)
  expect(await timerWidth(page)).toBeLessThan(100)
  await expect(card(page)).toHaveCount(0)
})

test("downloads ahead that never answer hold the round back for 5s at most", async ({ page }) => {
  await connection(page, 1)
  const net = await stubMap(page)
  await open(page, net)
  net.ahead = 'hold'
  await play(page)
  await tick(page, 4500)
  expect(await timerWidth(page)).toBe(100)
  await tickUntil(page, () => clockRuns(page), 1500)
})

test('falling behind mid-round pauses under the loading notice, not a card, and goes on in coarser tiles', async ({ page }) => {
  const net = await stubMap(page)
  await open(page, net)
  net.ahead = 'offline'
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  await tick(page, 1000)

  const mark = net.requested.length
  net.tiles = 'hold'
  const running = async () => (await picture(page).getAttribute('data-state')) === 'running'
  await tickUntil(page, async () => !(await running()), 10_000)
  await expect(picture(page)).toHaveAttribute('data-state', 'waiting')
  const paused = await timerWidth(page)
  await expectClockStopped(page, 2000)
  await expect(loading(page)).toBeVisible()
  await expect(card(page)).toHaveCount(0)

  // The picture was at level 14 by then. Tiles twice as wide come from one level
  // further out.
  expect(Math.min(...net.requested.slice(mark).map(p => parse(p)[0]))).toBe(13)
  net.release()
  await tickUntil(page, running)
  await expect(picture(page)).toHaveCSS('opacity', '1')
  await expectClockRunning(page)
  expect(await timerWidth(page)).toBeGreaterThan(paused - 8)
})

// Coarse tiles are as wide as three phones, so there may be just the one.
test('a small phone, with one coarse tile for a picture, pauses when it goes missing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 553 })
  await connection(page, 1.5)
  const net = await stubMap(page)
  await open(page, net)
  net.ahead = 'offline'
  await play(page)
  await tickUntil(page, () => clockRuns(page))
  net.tiles = 'hold'
  const asked = net.requested.length
  await tickUntil(page, async () => net.requested.length > asked, 15_000)
  await tickUntil(page, async () => (await picture(page).getAttribute('data-state')) === 'waiting', 2500)
  await expect(loading(page)).toHaveCount(0)
  await expectClockStopped(page, 1000)
})

test('guessing right while the round waits shows the picture behind the result', async ({ page }) => {
  await slowConnection(page)
  const net = await stubMap(page)
  await open(page, net)
  net.ahead = 'hold'
  await play(page)
  await tick(page, 2000)
  // With Math.random stubbed, a game draws the first cities on the list.
  const answer = await page.evaluate(`import('/src/Cities_v2.json?import')
    .then(m => m.default.find(c => c.mode === 'us' && c.difficulty === 'easy').displayName)`) as string
  await page.getByPlaceholder(/Type a city/).fill(answer)
  await page.locator('li').first().dispatchEvent('mousedown')
  await expect(page.getByText('Correct!')).toBeVisible()
  await tick(page, 300)
  await expect(picture(page)).toHaveCSS('opacity', '1')
})
