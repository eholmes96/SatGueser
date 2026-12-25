// Which map tiles a round's zoom-out will need, and when. The camera path is
// fixed (straight up from one point), so all of it is known before it starts.

import { easeOutQuadInverse } from './easing'

export interface PathTile {
  z: number
  x: number
  y: number
  // Milliseconds into the zoom at which the tile first comes into view.
  neededAt: number
}

export interface ZoomPath {
  lng: number
  lat: number
  startZoom: number
  endZoom: number
  duration: number
  // The map's size, in CSS pixels.
  width: number
  height: number
  // The raster source's tileSize.
  tileSize: number
}

// mapbox-gl's own unit: the whole world is this many pixels wide at zoom 0.
const WORLD_SIZE = 512

// Soonest needed first.
export function zoomPathTiles({ lng, lat, startZoom, endZoom, duration, width, height, tileSize }: ZoomPath): PathTile[] {
  const mercatorX = (lng + 180) / 360
  const sin = Math.sin(lat * Math.PI / 180)
  const mercatorY = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)
  const span = startZoom - endZoom
  const timeAt = (zoom: number) => span > 0 ? easeOutQuadInverse((startZoom - zoom) / span) * duration : 0

  // Smaller tiles come from a deeper level: 256px ones from one level further in.
  const offset = Math.log2(WORLD_SIZE / tileSize)
  const levelAt = (zoom: number) => Math.max(0, Math.round(zoom + offset))

  const tiles: PathTile[] = []
  for (let z = levelAt(startZoom); z >= levelAt(endZoom); z--) {
    // The part of the zoom that shows this level.
    const from = Math.min(startZoom, z + 0.5 - offset)
    const to = Math.max(endZoom, z - 0.5 - offset)
    const count = 2 ** z
    const centerX = mercatorX * count
    const centerY = mercatorY * count
    // Half the view, in tiles of this level, at a given zoom.
    const reach = (pixels: number, zoom: number) => pixels / 2 / (WORLD_SIZE * 2 ** (zoom - z))
    // The zoom at which the view's edge gets as far as `distance` tiles out.
    const zoomReaching = (pixels: number, distance: number) => distance > 0 ? z + Math.log2(pixels / 2 / WORLD_SIZE / distance) : from
    const reachX = reach(width, to)
    const reachY = reach(height, to)
    for (let y = Math.max(0, Math.floor(centerY - reachY)); y <= Math.min(count - 1, Math.floor(centerY + reachY)); y++) {
      for (let x = Math.floor(centerX - reachX); x <= Math.floor(centerX + reachX); x++) {
        const visibleFrom = Math.min(
          from,
          zoomReaching(width, Math.max(x - centerX, centerX - x - 1)),
          zoomReaching(height, Math.max(y - centerY, centerY - y - 1)),
        )
        // The world repeats sideways, so a view over the date line wraps round.
        tiles.push({ z, x: ((x % count) + count) % count, y, neededAt: timeAt(visibleFrom) })
      }
    }
  }
  return tiles.sort((a, b) => a.neededAt - b.neededAt)
}

// What a round starting at `ms` needs from a whole path: the view at that moment
// and all that follows.
export function tilesFrom(path: PathTile[], ms: number): PathTile[] {
  const level = path.filter(tile => tile.neededAt <= ms).at(-1)?.z ?? Infinity
  return path.filter(tile => tile.z <= level)
}

// A tile should be there this long before it's needed: the map still has to
// read, decode and draw it.
const LEAD_MS = 500

// How many more of `pending` (soonest first) must arrive before the zoom can go
// on from `now` with every later one arriving in time, at `tilesPerSecond`.
export function tilesToWaitFor(pending: PathTile[], now: number, tilesPerSecond: number): number {
  let wait = 0
  pending.forEach((tile, i) => {
    const arrivingMeanwhile = Math.max(0, tile.neededAt - LEAD_MS - now) / 1000 * tilesPerSecond
    wait = Math.max(wait, i + 1 - arrivingMeanwhile)
  })
  return Math.ceil(wait)
}

// The same, in milliseconds.
export const waitTime = (pending: PathTile[], now: number, tilesPerSecond: number) =>
  tilesToWaitFor(pending, now, tilesPerSecond) / tilesPerSecond * 1000
