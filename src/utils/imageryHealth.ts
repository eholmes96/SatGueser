// The counting rules behind MapReveal's "is there a picture to play on?"
// Kept apart from the map so they can be unit-tested: the map feeds in what
// happened to each tile and to the raster source, and asks for a verdict.

// The source's TileJSON: 'pending' while a reload's request is out, 'failed'
// when it couldn't be fetched. A failed source has no tiles at all, which to
// mapbox-gl looks the same as every tile being loaded.
export type RasterSourceState = 'ok' | 'pending' | 'failed'

// Tile failures in a row, with no success between, that mean the connection is
// gone. One missing tile isn't worth stopping a round for.
export const TILE_FAILURE_LIMIT = 4

// The token is valid but not allowed on this URL, or not valid at all.
export const isRestrictedStatus = (status: number | undefined) => status === 401 || status === 403

// The parts of a mapbox-gl tile read here. There is no event for a cancelled
// request, but the map sets `aborted` on its tile.
export interface RequestedTile {
  state?: string
  aborted?: boolean
}

export function createImageryHealth() {
  // Tiles asked for and not yet seen to have finished. Survives reset(): a
  // request still out after a camera move is still out.
  const requested = new Set<RequestedTile>()
  let loads = 0
  let failures = 0
  let failuresInRow = 0
  let tileRestricted = false
  let source: RasterSourceState = 'ok'
  let sourceRestricted = false
  // Unlike the counters, survives reset(): mapbox-gl keeps an errored tile and
  // never refetches it on a camera move, so only a reload gets rid of it.
  let failedSinceReload = false

  return {
    // A new view (a camera jump or a reload) starts its counts from zero. The
    // source state stays: only the source itself can change that.
    reset() {
      loads = 0
      failures = 0
      failuresInRow = 0
      tileRestricted = false
    },
    tileLoaded() {
      loads++
      failuresInRow = 0
    },
    tileFailed(status?: number) {
      failures++
      failuresInRow++
      failedSinceReload = true
      if (isRestrictedStatus(status)) tileRestricted = true
    },
    sourceReloading() {
      source = 'pending'
      sourceRestricted = false
      failedSinceReload = false
      // The reload drops these tiles and asks for them again.
      requested.clear()
    },
    sourceLoaded() {
      source = 'ok'
      sourceRestricted = false
    },
    sourceFailed(status?: number) {
      source = 'failed'
      sourceRestricted = isRestrictedStatus(status)
    },
    tileRequested(tile: RequestedTile) {
      requested.add(tile)
    },
    // How many requests are still unanswered. A hung one raises no event at all,
    // so this is the only sign of it.
    outstanding() {
      for (const tile of requested) {
        if (tile.state !== 'loading' || tile.aborted) requested.delete(tile)
      }
      return requested.size
    },
    loads: () => loads,
    source: () => source,
    restricted: () => tileRestricted || sourceRestricted,
    // Whether what has settled is worth showing. No tiles either way means
    // they were all cached.
    usable: () => source === 'ok' && loads >= failures,
    // Whether a running round has lost its connection.
    lost: () => failuresInRow >= TILE_FAILURE_LIMIT,
    // Whether the map may be holding something only a reload will refetch.
    needsReload: () => source === 'failed' || failedSinceReload,
  }
}
