// Downloads map tiles before the map asks for them, into the browser's HTTP
// cache, where the map's own request then finds them. Purely a head start: a
// tile that fails here is simply requested by the map as usual.

import type { PathTile } from './zoomPath'

// Requests at once. A few fill a slow connection, and more would only take from
// the map's own, for tiles already on screen. A fast or distant one spends most
// of its time waiting for answers, so there more is faster.
const PARALLEL = 4
const PARALLEL_MANY = 8
// With this many of the map's own requests still out, they go first.
const MAP_BUSY = 2
// A request that has had nothing arrive for this long is hung. It has to be
// dropped: the browser makes the map's request for the same tile wait for it.
const HUNG_AFTER = 5000
// Failures in a row that mean the connection, not one tile, is the problem.
const GIVE_UP_AFTER = 3

// /z/x/y, before the @2x or the file extension.
const TILE_IN_URL = /\/(\d+\/\d+\/\d+)(?=[@.])/

type TileId = Pick<PathTile, 'z' | 'x' | 'y'>
const keyOf = (tile: TileId) => `${tile.z}/${tile.x}/${tile.y}`

// `mapOutstanding` says how many of the map's own tile requests are unanswered,
// and `runMany` whether this connection is better used by more at once.
export function createTilePrefetcher(mapOutstanding: () => number, runMany: () => boolean) {
  // A tile URL the map really used, with {tile} for its z/x/y. The map adds an
  // access token and a session token, and a different URL would miss the cache.
  let template: string | null = null
  let queue: PathTile[] = []
  let failures = 0
  // Tiles waiting for the map's to finish have nothing else to wake them.
  let timer: ReturnType<typeof setTimeout> | undefined
  const inFlight = new Map<string, AbortController>()
  const loaded = new Set<string>()
  // Not worth asking for until the next load(): failed, or asked for by the map.
  const skipped = new Set<string>()
  const settled = (key: string) => loaded.has(key) || skipped.has(key)

  const download = async (url: string, key: string) => {
    const controller = new AbortController()
    inFlight.set(key, controller)
    let hung: ReturnType<typeof setTimeout> | undefined
    const watch = () => {
      clearTimeout(hung)
      hung = setTimeout(() => {
        // The browser may be holding this one back for the map's.
        if (!skipped.has(key) && mapOutstanding() >= MAP_BUSY) watch()
        else controller.abort()
      }, HUNG_AFTER)
    }
    try {
      watch()
      const response = await fetch(url, { signal: controller.signal, priority: 'low' })
      if (!response.ok) throw new Error(String(response.status))
      // To the end: a body left unread isn't cached.
      const reader = response.body?.getReader()
      while (reader && !(await reader.read()).done) watch()
      loaded.add(key)
      failures = 0
    } catch {
      // Unless it was dropped by load() or stop().
      if (inFlight.get(key) === controller) {
        skipped.add(key)
        if (++failures >= GIVE_UP_AFTER) queue = []
      }
    }
    clearTimeout(hung)
    if (inFlight.get(key) === controller) inFlight.delete(key)
    pump()
  }

  const pump = () => {
    clearTimeout(timer)
    if (!template) return
    const parallel = runMany() ? PARALLEL_MANY : PARALLEL
    while (queue.length && inFlight.size < parallel) {
      if (mapOutstanding() >= MAP_BUSY) {
        timer = setTimeout(pump, 100)
        return
      }
      const key = keyOf(queue.shift()!)
      if (!settled(key) && !inFlight.has(key)) void download(template.replace('{tile}', key), key)
    }
  }

  return {
    // Called with every tile URL the map requests.
    learn(url: string) {
      const [, key] = url.match(TILE_IN_URL) ?? []
      if (!key) return
      skipped.add(key)
      const latest = url.replace(TILE_IN_URL, '/{tile}')
      // The session token changes in time, and what was cached goes with it.
      if (latest !== template) loaded.clear()
      template = latest
      pump()
    },
    // The map has this one itself.
    arrived(tile: TileId) {
      loaded.add(keyOf(tile))
    },
    // Replaces whatever was still to come. Requests out for tiles that are also
    // in the new list carry on; the rest are dropped.
    load(tiles: PathTile[]) {
      const wanted = new Set(tiles.map(keyOf))
      for (const [key, controller] of inFlight) {
        if (wanted.has(key)) continue
        inFlight.delete(key)
        controller.abort()
      }
      failures = 0
      skipped.clear()
      queue = tiles.slice()
      pump()
    },
    stop() {
      clearTimeout(timer)
      queue = []
      const dropped = [...inFlight.values()]
      inFlight.clear()
      dropped.forEach(controller => controller.abort())
    },
    // Whether the browser should have this tile already.
    has: (tile: TileId) => loaded.has(keyOf(tile)),
    // Whether there's anything left to wait for: a failed tile won't come, and
    // neither will the rest once the connection has been given up on.
    settled: (tile: TileId) => settled(keyOf(tile)) || failures >= GIVE_UP_AFTER || (!queue.length && !inFlight.size),
  }
}
