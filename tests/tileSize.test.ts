import { describe, expect, it } from 'vitest'
import { COARSE_TILES, NEXT_ROUND, NORMAL_TILES, pickTileSize, SHARP_TILES, THIS_ROUND } from '../src/utils/tileSize'
import { tilesFrom, zoomPathTiles } from '../src/utils/zoomPath'

// A round in Chicago. One tile is about 50KB, so 1 Mbps is about 2.5 a second.
const pick = (mbps: number | null, { screen = 'laptop', sharp = false, patience = THIS_ROUND, from = 0, have = 0, promising = false } = {}) => {
  const [width, height] = screen === 'laptop' ? [1440, 800] : [390, 664]
  return pickTileSize({
    missing: tileSize => tilesFrom(zoomPathTiles({ lat: 41.88, lng: -87.63, startZoom: 15, endZoom: 10, duration: 30000, width, height, tileSize }), from).slice(have),
    from,
    tilesPerSecond: mbps && mbps * 2.5,
    promising,
    patience,
    sharp,
  })
}

describe('pickTileSize', () => {
  it('starts with normal tiles while the speed is unknown, or sharp ones if it looks good', () => {
    expect(pick(null)).toBe(NORMAL_TILES)
    expect(pick(null, { sharp: true })).toBe(NORMAL_TILES)
    expect(pick(null, { promising: true })).toBe(NORMAL_TILES)
    expect(pick(null, { sharp: true, promising: true })).toBe(SHARP_TILES)
  })

  it('goes coarse when normal tiles would hold the round back too long', () => {
    expect(pick(0.5)).toBe(COARSE_TILES)
    expect(pick(5)).toBe(NORMAL_TILES)
    // A phone's screen takes far fewer.
    expect(pick(1.5)).toBe(COARSE_TILES)
    expect(pick(1.5, { screen: 'phone' })).toBe(NORMAL_TILES)
  })

  it('goes sharp only where the screen can show it and the connection can deliver it', () => {
    expect(pick(50)).toBe(NORMAL_TILES)
    expect(pick(50, { sharp: true })).toBe(SHARP_TILES)
    expect(pick(5, { sharp: true })).toBe(NORMAL_TILES)
    expect(pick(0.5, { sharp: true })).toBe(COARSE_TILES)
  })

  it('aims higher for the next round, which has this one to download in', () => {
    expect(pick(1.5)).toBe(COARSE_TILES)
    expect(pick(1.5, { patience: NEXT_ROUND })).toBe(NORMAL_TILES)
    expect(pick(12, { sharp: true })).toBe(NORMAL_TILES)
    expect(pick(12, { sharp: true, patience: NEXT_ROUND })).toBe(SHARP_TILES)
  })

  it('counts only what is still missing', () => {
    expect(pick(1)).toBe(COARSE_TILES)
    expect(pick(1, { have: 40 })).toBe(NORMAL_TILES)
  })

  it('counts the view that a resumed round starts on', () => {
    // Without that view, normal tiles would look affordable here.
    expect(pick(1.2, { from: 3000 })).toBe(COARSE_TILES)
  })
})
