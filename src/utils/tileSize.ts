// How sharp a round's picture can be on this connection.

import { waitTime, type PathTile } from './zoomPath'

// The size a tile is drawn at, in CSS pixels, sharpest first. Every tile is the
// same 512px image, so each step down this list needs a third to a half of the data.
// NORMAL is all a standard screen can show. SHARP is for high-density screens on
// a fast connection, and COARSE is soft, but better than blank, for a connection
// that can't keep up with NORMAL.
export const SHARP_TILES = 256
export const NORMAL_TILES = 512
export const COARSE_TILES = 1024

// How many milliseconds a round may be held back for tiles of each size.
export type Patience = Record<number, number>
export const THIS_ROUND: Patience = { [SHARP_TILES]: 1000, [NORMAL_TILES]: 5000, [COARSE_TILES]: Infinity }
// The next round has the rest of this one to download in as well.
export const NEXT_ROUND: Patience = { [SHARP_TILES]: 4000, [NORMAL_TILES]: 15000, [COARSE_TILES]: Infinity }

interface Conditions {
  // What still has to be downloaded for a round in tiles of a size.
  missing: (tileSize: number) => PathTile[]
  // Milliseconds into the zoom at which the round starts.
  from: number
  // null while the connection hasn't been measured, and then whether there's
  // reason to think that it's fast.
  tilesPerSecond: number | null
  promising: boolean
  patience: Patience
  // Whether the screen can show more than NORMAL, and the player wants it.
  sharp: boolean
}

// The sharpest tiles that won't hold the round back for too long.
export function pickTileSize({ missing, from, tilesPerSecond, promising, patience, sharp }: Conditions): number {
  if (tilesPerSecond === null) return sharp && promising ? SHARP_TILES : NORMAL_TILES
  const sizes = sharp ? [SHARP_TILES, NORMAL_TILES] : [NORMAL_TILES]
  return sizes.find(size => waitTime(missing(size), from, tilesPerSecond) <= patience[size]) ?? COARSE_TILES
}
