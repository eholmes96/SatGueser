import { describe, expect, it } from 'vitest'
import { easeOutQuad, easeOutQuadInverse } from '../src/utils/easing'
import { tilesFrom, tilesToWaitFor, waitTime, zoomPathTiles, type PathTile, type ZoomPath } from '../src/utils/zoomPath'

const key = ({ z, x, y }: PathTile) => `${z}/${x}/${y}`

// The slow, obvious way: the tiles in view at one moment.
function inView({ lng, lat, startZoom, endZoom, duration, width, height, tileSize }: ZoomPath, ms: number) {
  const zoom = startZoom - easeOutQuad(ms / duration) * (startZoom - endZoom)
  const z = Math.max(0, Math.round(zoom + Math.log2(512 / tileSize)))
  const world = 512 * 2 ** zoom
  const phi = lat * Math.PI / 180
  const cx = (lng + 180) / 360 * world
  const cy = (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2 * world
  const size = world / 2 ** z
  const keys: string[] = []
  for (let y = Math.max(0, Math.floor((cy - height / 2) / size)); y <= Math.min(2 ** z - 1, Math.floor((cy + height / 2) / size)); y++) {
    for (let x = Math.floor((cx - width / 2) / size); x <= Math.floor((cx + width / 2) / size); x++) {
      keys.push(`${z}/${((x % 2 ** z) + 2 ** z) % 2 ** z}/${y}`)
    }
  }
  return keys
}

const base = { duration: 30000, startZoom: 15, endZoom: 10, width: 1440, height: 800, tileSize: 512 }
const CASES: Record<string, ZoomPath> = {
  'a city on a laptop': { ...base, lat: 41.88, lng: -87.63 },
  'sharp tiles': { ...base, lat: 41.88, lng: -87.63, tileSize: 256 },
  'coarse tiles': { ...base, lat: 41.88, lng: -87.63, tileSize: 1024 },
  'a phone, south of the equator': { ...base, lat: -33.87, lng: 151.21, width: 390, height: 664 },
  'an airport, with a tight range': { ...base, lat: 64.13, lng: -21.94, startZoom: 16.4, endZoom: 12 },
  'an island across the date line': { ...base, lat: -16.8, lng: 179.98, startZoom: 9.3, endZoom: 5 },
  'a big island, almost out to the whole world': { ...base, lat: 72, lng: -40, startZoom: 5, endZoom: 3, width: 1920, height: 1080 },
}

describe('zoomPathTiles', () => {
  for (const [name, path] of Object.entries(CASES)) {
    it(`lists every tile the zoom shows, when it first shows it, and no others: ${name}`, () => {
      const tiles = zoomPathTiles(path)
      const listed = new Map<string, number>()
      for (const tile of tiles) listed.set(key(tile), Math.min(listed.get(key(tile)) ?? Infinity, tile.neededAt))

      const step = 20
      const firstSeen = new Map<string, number>()
      for (let ms = 0; ms <= path.duration; ms += step) {
        for (const k of inView(path, ms)) if (!firstSeen.has(k)) firstSeen.set(k, ms)
      }
      expect([...firstSeen.keys()].filter(k => !listed.has(k)), 'shown but not listed').toEqual([])
      for (const [k, ms] of firstSeen) {
        expect(listed.get(k)!, k).toBeLessThanOrEqual(ms + 0.01)
        expect(listed.get(k)!, k).toBeGreaterThan(ms - step - 0.01)
      }
      // A corner can pass through view between two steps; nothing more.
      expect([...listed.keys()].filter(k => !firstSeen.has(k)).length).toBeLessThanOrEqual(1)
    })
  }

  it('puts the soonest needed first', () => {
    const times = zoomPathTiles(CASES['a city on a laptop']).map(t => t.neededAt)
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(times[0]).toBe(0)
  })

  it('needs half as many tiles or fewer for each step up in size', () => {
    for (const [width, height] of [[1440, 800], [390, 664]]) {
      const count = (tileSize: number) => zoomPathTiles({ ...CASES['a city on a laptop'], width, height, tileSize }).length
      expect(count(256) / count(512)).toBeGreaterThan(2)
      expect(count(512) / count(1024)).toBeGreaterThan(1.9)
    }
  })

  it('copes with a view that never zooms', () => {
    const tiles = zoomPathTiles({ ...base, lat: 10, lng: 10, endZoom: 15 })
    expect(tiles.length).toBeGreaterThan(0)
    expect(tiles.every(t => t.neededAt === 0)).toBe(true)
  })
})

describe('easeOutQuadInverse', () => {
  it('undoes easeOutQuad', () => {
    for (const t of [0, 0.1, 0.5, 0.9, 1]) expect(easeOutQuadInverse(easeOutQuad(t))).toBeCloseTo(t)
  })
})

describe('tilesToWaitFor', () => {
  const pending = (...neededAt: number[]) => neededAt.map((ms, x) => ({ z: 1, x, y: 0, neededAt: ms }))

  it('waits for nothing when nothing is pending, or everything will be in time', () => {
    expect(tilesToWaitFor([], 0, 1)).toBe(0)
    expect(tilesToWaitFor(pending(2000, 3000, 4000), 0, 1)).toBe(0)
  })

  it('waits for just enough: no later tile is then late, and one fewer would not do', () => {
    const lead = 500
    const list = pending(600, 800, 1500, 1600, 1700, 5000, 9000, 9100, 9200)
    for (const now of [0, 700]) {
      for (const rate of [0.5, 1, 2, 5]) {
        const inTimeAfter = (k: number) => list.every((t, i) => i < k || (i + 1 - k) / rate * 1000 <= Math.max(0, t.neededAt - lead - now) + 1e-6)
        const k = tilesToWaitFor(list, now, rate)
        expect(inTimeAfter(k), `rate ${rate}`).toBe(true)
        if (k > 0) expect(inTimeAfter(k - 1), `rate ${rate}`).toBe(false)
      }
    }
  })

  it('says how long that takes', () => {
    // The third has to be there half a second early, at 1.5s.
    expect(waitTime(pending(0, 0, 2000), 0, 1)).toBe(2000)
    expect(waitTime(pending(0, 0, 2000), 0, 0.5)).toBe(6000)
  })
})

describe('tilesFrom', () => {
  const path = zoomPathTiles(CASES['a city on a laptop'])

  it('is the whole path for a round that starts at the beginning', () => {
    expect(tilesFrom(path, 0)).toEqual(path)
  })

  it('is the view at that moment and everything after it, for a resumed one', () => {
    for (const ms of [3000, 10_000, 29_000]) {
      const from = new Set(tilesFrom(path, ms).map(key))
      const needed = new Set<string>()
      for (let t = ms; t <= 30_000; t += 20) for (const k of inView(CASES['a city on a laptop'], t)) needed.add(k)
      expect([...needed].filter(k => !from.has(k))).toEqual([])
      expect(from.size).toBeLessThan(path.length)
      expect(from.size - needed.size).toBeLessThanOrEqual(1)
    }
  })
})
