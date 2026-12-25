import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTilePrefetcher } from '../src/utils/tilePrefetch'

const MAP_URL = 'https://api.mapbox.com/v4/mapbox.satellite/15/1/2@2x.webp?sku=abc&access_token=pk.x'
const tiles = (...xs: number[]) => xs.map(x => ({ z: 9, x, y: 0, neededAt: x }))

interface Request { x: number; url: string; signal: AbortSignal; answer: (status?: number) => Promise<void>; fail: () => Promise<void> }
let requests: Request[]
const asked = () => requests.map(r => r.x)
const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
  requests = []
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))
    requests.push({
      x: Number(url.match(/\/9\/(\d+)\/0/)![1]), url, signal,
      answer: (status = 200) => { resolve(new Response('tile', { status })); return settle() },
      fail: () => { reject(new TypeError('Failed to fetch')); return settle() },
    })
  }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

function setup({ outstanding = () => 0, fast = false } = {}) {
  const prefetcher = createTilePrefetcher(outstanding, () => fast)
  prefetcher.learn(MAP_URL)
  return prefetcher
}

describe('createTilePrefetcher', () => {
  it("asks for the very URL the map will, tokens and all, or the map's request would miss the cache", () => {
    setup().load(tiles(7))
    expect(requests[0].url).toBe('https://api.mapbox.com/v4/mapbox.satellite/9/7/0@2x.webp?sku=abc&access_token=pk.x')
  })

  it('waits to see a map URL first', () => {
    const prefetcher = createTilePrefetcher(() => 0, () => false)
    prefetcher.load(tiles(1))
    expect(asked()).toEqual([])
    prefetcher.learn(MAP_URL)
    expect(asked()).toEqual([1])
  })

  it('goes in order, a few at a time, and more at a time on a fast connection', async () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1, 2, 3, 4, 5, 6))
    expect(asked()).toEqual([1, 2, 3, 4])
    await requests[0].answer()
    expect(asked()).toEqual([1, 2, 3, 4, 5])

    requests = []
    setup({ fast: true }).load(tiles(1, 2, 3, 4, 5, 6, 7, 8, 9))
    expect(asked()).toHaveLength(8)
  })

  it("lets the map's own requests go first", async () => {
    let outstanding = 2
    setup({ outstanding: () => outstanding }).load(tiles(1))
    await vi.advanceTimersByTimeAsync(1000)
    expect(asked()).toEqual([])
    outstanding = 1
    await vi.advanceTimersByTimeAsync(100)
    expect(asked()).toEqual([1])
  })

  it('on a new list, keeps what it shares with the old one and drops the rest', async () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1, 2, 3, 4, 5))
    prefetcher.load(tiles(3, 8))
    expect(requests.map(r => r.signal.aborted)).toEqual([true, true, false, true, false])
    expect(asked()).toEqual([1, 2, 3, 4, 8])
  })

  it('never downloads a tile twice', async () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1))
    await requests[0].answer()
    prefetcher.load(tiles(1, 2))
    expect(asked()).toEqual([1, 2])
  })

  it('leaves out a tile the map has asked for by itself', async () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1, 2, 3, 4, 5))
    prefetcher.learn(MAP_URL.replace('15/1/2', '9/5/0'))
    await requests[0].answer()
    expect(asked()).toEqual([1, 2, 3, 4])
  })

  it('drops a request that hangs, so that it holds up neither the map nor the rest', async () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1, 2, 3, 4, 5))
    // The map wants the first, and the browser makes it wait for this request.
    prefetcher.learn(MAP_URL.replace('15/1/2', '9/1/0'))
    await vi.advanceTimersByTimeAsync(4900)
    expect(requests[0].signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(requests[0].signal.aborted).toBe(true)
    // Nor is it waited for.
    expect(prefetcher.settled(tiles(1)[0])).toBe(true)
  })

  it('leaves a slow request alone as long as something keeps arriving', async () => {
    let send!: ReadableStreamDefaultController<Uint8Array>
    let aborted = false
    vi.stubGlobal('fetch', async (_: string, { signal }: { signal: AbortSignal }) => {
      signal.addEventListener('abort', () => { aborted = true })
      return new Response(new ReadableStream({ start: controller => { send = controller } }))
    })
    const prefetcher = setup()
    const [tile] = tiles(1)
    prefetcher.load([tile])
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(4000)
      send.enqueue(new Uint8Array(1))
    }
    expect(aborted).toBe(false)
    expect(prefetcher.has(tile)).toBe(false)
    send.close()
    await settle()
    expect(prefetcher.has(tile)).toBe(true)
  })

  it("doesn't take a request for hung while the browser may be putting the map's first", async () => {
    let outstanding = 0
    const prefetcher = setup({ outstanding: () => outstanding })
    prefetcher.load(tiles(1, 2))
    outstanding = 5
    prefetcher.learn(MAP_URL.replace('15/1/2', '9/2/0'))
    await vi.advanceTimersByTimeAsync(8000)
    // Except for one that the map itself is waiting for.
    expect(requests.map(r => r.signal.aborted)).toEqual([false, true])
    outstanding = 0
    await vi.advanceTimersByTimeAsync(5000)
    expect(requests[0].signal.aborted).toBe(true)
  })

  it("doesn't download what the map has already", () => {
    const prefetcher = setup()
    prefetcher.arrived({ z: 9, x: 1, y: 0 })
    prefetcher.load(tiles(1, 2))
    expect(asked()).toEqual([2])
    expect(prefetcher.has(tiles(1)[0])).toBe(true)
  })

  it("starts over when the map's token changes: every address is then a new one", async () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1))
    await requests[0].answer()
    prefetcher.learn(MAP_URL.replace('sku=abc', 'sku=def'))
    prefetcher.load(tiles(1))
    expect(asked()).toEqual([1, 1])
    expect(requests[1].url).toContain('sku=def')
  })

  it('reports a tile as settled once it has arrived, failed or been given up on', async () => {
    const prefetcher = setup()
    const [one, two, last] = tiles(1, 2, 9)
    prefetcher.load(tiles(1, 2, 3, 4, 5, 6, 7, 8, 9))
    expect(prefetcher.settled(one)).toBe(false)
    await requests[0].answer()
    expect(prefetcher.settled(one)).toBe(true)
    await requests[1].answer(503)
    expect(prefetcher.settled(two)).toBe(true)
    expect(prefetcher.settled(last)).toBe(false)

    // Three failures in a row: the connection is gone, so nothing more is asked
    // for and nobody should wait for the rest.
    await requests[2].answer(503)
    await requests[3].answer(503)
    const count = requests.length
    for (const r of requests.slice(4)) await r.fail()
    expect(requests).toHaveLength(count)
    expect(prefetcher.settled(last)).toBe(true)
  })

  it('stops everything', () => {
    const prefetcher = setup()
    prefetcher.load(tiles(1, 2, 3, 4, 5))
    prefetcher.stop()
    expect(requests.every(r => r.signal.aborted)).toBe(true)
    expect(asked()).toHaveLength(4)
  })
})
