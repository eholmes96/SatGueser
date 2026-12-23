import { describe, expect, it } from 'vitest'
import { createImageryHealth, isRestrictedStatus, TILE_FAILURE_LIMIT } from '../src/utils/imageryHealth'

const fail = (h: ReturnType<typeof createImageryHealth>, n: number, status?: number) => {
  for (let i = 0; i < n; i++) h.tileFailed(status)
}
const load = (h: ReturnType<typeof createImageryHealth>, n: number) => {
  for (let i = 0; i < n; i++) h.tileLoaded()
}

describe('usable', () => {
  it('counts no tiles at all as usable: they were all cached', () => {
    expect(createImageryHealth().usable()).toBe(true)
  })

  it('needs at least as many loads as failures', () => {
    const h = createImageryHealth()
    fail(h, 2)
    load(h, 1)
    expect(h.usable()).toBe(false)
    load(h, 1)
    expect(h.usable()).toBe(true)
  })

  it('is never usable while the source is pending or failed', () => {
    const h = createImageryHealth()
    h.sourceReloading()
    expect(h.source()).toBe('pending')
    expect(h.usable()).toBe(false)
    h.sourceFailed()
    expect(h.usable()).toBe(false)
    h.sourceLoaded()
    expect(h.usable()).toBe(true)
  })
})

describe('lost', () => {
  it(`takes ${TILE_FAILURE_LIMIT} failures in a row`, () => {
    const h = createImageryHealth()
    fail(h, TILE_FAILURE_LIMIT - 1)
    expect(h.lost()).toBe(false)
    fail(h, 1)
    expect(h.lost()).toBe(true)
  })

  it('starts the run again after any success', () => {
    const h = createImageryHealth()
    fail(h, TILE_FAILURE_LIMIT - 1)
    load(h, 1)
    fail(h, TILE_FAILURE_LIMIT - 1)
    expect(h.lost()).toBe(false)
  })
})

describe('reset', () => {
  it('zeroes the tile counters', () => {
    const h = createImageryHealth()
    fail(h, TILE_FAILURE_LIMIT, 403)
    h.reset()
    expect(h.usable()).toBe(true)
    expect(h.lost()).toBe(false)
    expect(h.restricted()).toBe(false)
  })

  it("leaves a failed source failed: only the source's own metadata clears it", () => {
    const h = createImageryHealth()
    h.sourceFailed(401)
    h.reset()
    expect(h.source()).toBe('failed')
    expect(h.restricted()).toBe(true)
    h.sourceLoaded()
    expect(h.source()).toBe('ok')
    expect(h.restricted()).toBe(false)
  })
})

describe('needsReload', () => {
  it('remembers a failed tile across new views until a reload', () => {
    const h = createImageryHealth()
    expect(h.needsReload()).toBe(false)
    fail(h, 1)
    load(h, 20)
    h.reset()
    expect(h.needsReload()).toBe(true)
    h.sourceReloading()
    expect(h.needsReload()).toBe(false)
  })

  it('is true for a failed source', () => {
    const h = createImageryHealth()
    h.sourceFailed()
    expect(h.needsReload()).toBe(true)
  })
})

describe('restricted', () => {
  it('means 401 or 403 only', () => {
    expect([401, 403].every(isRestrictedStatus)).toBe(true)
    expect([undefined, 404, 429, 500].some(isRestrictedStatus)).toBe(false)
    const h = createImageryHealth()
    fail(h, 1, 503)
    expect(h.restricted()).toBe(false)
    fail(h, 1, 403)
    expect(h.restricted()).toBe(true)
  })
})

describe('outstanding', () => {
  it('counts requested tiles until they finish or are aborted', () => {
    const h = createImageryHealth()
    const tiles = Array.from({ length: 4 }, () => ({ state: 'loading', aborted: false }))
    tiles.forEach(t => h.tileRequested(t))
    expect(h.outstanding()).toBe(4)
    tiles[0].state = 'loaded'
    tiles[1].state = 'errored'
    tiles[2].aborted = true
    expect(h.outstanding()).toBe(1)
  })

  it('outlives a new view, but not a reload', () => {
    const h = createImageryHealth()
    h.tileRequested({ state: 'loading' })
    h.reset()
    expect(h.outstanding()).toBe(1)
    h.sourceReloading()
    expect(h.outstanding()).toBe(0)
  })
})
