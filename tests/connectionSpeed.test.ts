import { afterEach, describe, expect, it, vi } from 'vitest'
import { measureSpeed, watchTileDownloads } from '../src/utils/connectionSpeed'

const KB = 1000
const download = (start: number, end: number, bytes: number, answered = start) => ({ start, answered, end, bytes })

describe('measureSpeed', () => {
  it('is unknown until enough has arrived', () => {
    expect(measureSpeed([])).toBeNull()
    expect(measureSpeed([download(0, 100, 59 * KB)])).toBeNull()
  })

  it('shares the time between downloads that overlap', () => {
    // Four at once, 100KB each, over one second.
    expect(measureSpeed([0, 1, 2, 3].map(() => download(0, 1000, 100 * KB)))!.bytesPerSecond).toBeCloseTo(400 * KB)
  })

  it('leaves out the time when nothing was downloading', () => {
    expect(measureSpeed([download(0, 1000, 100 * KB), download(60_000, 61_000, 100 * KB)])!.bytesPerSecond).toBeCloseTo(100 * KB)
  })

  it('goes by the most recent downloads', () => {
    const fast = Array.from({ length: 20 }, (_, i) => download(i * 100, i * 100 + 100, 100 * KB))
    const slow = Array.from({ length: 8 }, (_, i) => download(5000 + i * 1000, 6000 + i * 1000, 100 * KB))
    expect(measureSpeed([...fast, ...slow])!.bytesPerSecond).toBeCloseTo(100 * KB)
  })

  it("doesn't take the menu's small tiles for the size of a city's", () => {
    const menu = Array.from({ length: 20 }, () => download(0, 1000, 10 * KB))
    expect(measureSpeed(menu)!.tilesPerSecond).toBeCloseTo(4)
    const city = Array.from({ length: 5 }, () => download(0, 1000, 100 * KB))
    expect(measureSpeed(city)!.tilesPerSecond).toBeCloseTo(5)
  })

  it('tells a distant connection from a slow one', () => {
    expect(measureSpeed([download(0, 1000, 100 * KB, 600)])!.distant).toBe(true)
    expect(measureSpeed([download(0, 1000, 100 * KB, 400)])!.distant).toBe(false)
  })

  it("isn't sure of the menu's few bytes if most of the time went on waiting for them", () => {
    const menu = (answered: number) => measureSpeed([24, 24, 11, 9].map(size => download(0, 1000, size * KB, answered)))!
    expect(menu(600).unsure).toBe(true)
    expect(menu(300).unsure).toBe(false)
    expect(measureSpeed([download(0, 1000, 100 * KB, 600)])!.unsure).toBe(false)
  })
})

describe('watchTileDownloads', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const entry = (name: string, transferSize: number, times = {}) => ({ name, transferSize, startTime: 0, requestStart: 1000, responseStart: 1100, responseEnd: 2000, ...times })
  const watch = (entries: object[]) => {
    vi.stubGlobal('PerformanceObserver', class {
      constructor(callback: (list: object) => void) { this.observe = () => callback({ getEntries: () => entries }) }
      observe: () => void
      disconnect() {}
    })
    return watchTileDownloads(url => url.startsWith('tile'))
  }

  it("times tiles from when they were asked for, so that connecting doesn't count", () => {
    expect(watch([entry('tile', 200 * KB)]).speed()!.bytesPerSecond).toBeCloseTo(200 * KB)
  })

  it('goes by the start time where the browser gives no more than that', () => {
    expect(watch([entry('tile', 200 * KB, { requestStart: 0, responseStart: 0 })]).speed()!.bytesPerSecond).toBeCloseTo(100 * KB)
  })

  it('leaves out other files, and tiles that came from the cache', () => {
    expect(watch([entry('style', 200 * KB), entry('tile', 0)]).speed()).toBeNull()
    expect(watch([entry('style', 900 * KB), entry('tile', 0, { responseEnd: 9000 }), entry('tile', 200 * KB)]).speed()!.bytesPerSecond).toBeCloseTo(200 * KB)
  })

  it('leaves the speed unknown in a browser that measures nothing', () => {
    vi.stubGlobal('PerformanceObserver', undefined)
    const downloads = watchTileDownloads(() => true)
    expect(downloads.speed()).toBeNull()
    downloads.stop()
  })
})
