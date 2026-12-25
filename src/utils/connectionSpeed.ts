// Measures how fast map tiles are really arriving, from the browser's own
// timing of each request (Mapbox allows this with Timing-Allow-Origin).

// Only the most recent downloads count, so a change of network shows up.
const RECENT_BYTES = 750_000
// Too little to tell anything from. The menu's four tiles are about 70KB.
const ENOUGH_BYTES = 60_000
// So few bytes that waiting for the answers hides how fast they then came.
const FEW_BYTES = 100_000

export interface Download {
  start: number
  // When the answer began to arrive.
  answered: number
  end: number
  bytes: number
}

// A city's tile, on average. The menu's are mostly sea and far smaller, so its
// average alone would promise too much for the first round.
const TYPICAL_TILE_BYTES = 50_000

export interface Speed {
  bytesPerSecond: number
  tilesPerSecond: number
  // Whether downloads spend most of their time waiting for an answer to begin.
  // More of them at once then go faster in total.
  distant: boolean
  // Whether too little has arrived to say more than "probably not slow".
  unsure: boolean
}

// The speed while anything was downloading, or null for not known yet.
// Overlapping downloads share the time, and gaps between them don't count.
export function measureSpeed(downloads: Download[]): Speed | null {
  let bytes = 0
  let from = downloads.length
  while (from > 0 && bytes < RECENT_BYTES) bytes += downloads[--from].bytes
  if (bytes < ENOUGH_BYTES) return null

  const recent = downloads.slice(from).sort((a, b) => a.start - b.start)
  let busy = 0
  let until = -Infinity
  for (const { start, end } of recent) {
    busy += Math.max(0, end - Math.max(start, until))
    until = Math.max(until, end)
  }
  if (busy <= 0) return null
  const bytesPerSecond = bytes / busy * 1000
  const total = (time: (d: Download) => number) => recent.reduce((sum, d) => sum + time(d), 0)
  const distant = total(d => d.answered - d.start) > total(d => d.end - d.start) / 2
  return {
    bytesPerSecond,
    tilesPerSecond: bytesPerSecond / Math.max(TYPICAL_TILE_BYTES, bytes / recent.length),
    distant,
    unsure: distant && bytes < FEW_BYTES,
  }
}

export function watchTileDownloads(isTile: (url: string) => boolean) {
  let downloads: Download[] = []
  let observer: PerformanceObserver | undefined
  try {
    observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        // No transfer means it came from the cache, which says nothing about
        // the network.
        if (!isTile(entry.name) || !entry.transferSize) continue
        // From when it was sent: connecting comes before that, and only once.
        const start = entry.requestStart || entry.startTime
        downloads.push({ start, answered: entry.responseStart || start, end: entry.responseEnd, bytes: entry.transferSize })
      }
      downloads = downloads.slice(-200)
    })
    observer.observe({ type: 'resource', buffered: true })
  } catch {
    // No support: the speed stays unknown, and nothing waits on it.
  }
  return {
    speed: () => measureSpeed(downloads),
    stop: () => observer?.disconnect(),
  }
}
