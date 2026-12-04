import type { CityPoint, CityWithPoints, Difficulty } from './mapboxUtils'
import type { SuggestionEntry } from './suggestionMatching'
import type { LatLng } from './geo'
import airportsJson from '../data/airports.json'
import busiestExtraJson from '../data/busiestAirportsExtra.json'

// Airports mode. The shape is a superset of CityWithPoints
// (name/displayName/difficulty/mode/points) plus airport metadata
// (city/airportName/iata/country) and per-airport zoom — airports vary in
// how tightly the terminal complex sits relative to surrounding development,
// so like islands they carry their own startZoom/endZoom rather than sharing
// one fixed city default.

export interface Airport {
  name: string
  city: string
  airportName: string
  iata: string
  displayName: string
  difficulty: Difficulty
  mode: 'airports'
  country: string
  startZoom: number
  endZoom: number
  hints: string[]
  points: CityPoint[]
}

export const airports = airportsJson as Airport[]

// The game-facing pool. Shaped as CityWithPoints — carrying per-airport zoom
// + hints — so it flows through the exact same round-building path as
// Cities_v2 and Islands (pickFromDifficulty -> resolveRoundCities -> MapReveal).
export const playableAirports: CityWithPoints[] = airports.map(a => ({
  name: a.name,
  displayName: a.displayName,
  difficulty: a.difficulty,
  mode: a.mode,
  country: a.country,
  points: a.points,
  startZoom: a.startZoom,
  endZoom: a.endZoom,
  hints: a.hints,
}))

// The autocomplete pool is deliberately larger than the playable set: players
// can type any of the world's busiest airports and have it recognized, even
// though only the entries above are ever actual round answers — guessing one
// of the extras just registers as a normal wrong guess. Real playable
// airports always win a IATA collision with the extra list, since only they
// carry real gameplay data.
interface BusiestAirportRef {
  city: string
  airportName: string
  iata: string
  lat: number
  lng: number
}

const busiestExtra = busiestExtraJson as BusiestAirportRef[]
const playableIata = new Set(airports.map(a => a.iata.toUpperCase()))
const dedupedExtra = busiestExtra.filter(a => !playableIata.has(a.iata.toUpperCase()))

function toSuggestionEntry(a: { city: string; airportName: string; iata: string; displayName?: string }): SuggestionEntry {
  return {
    display: a.displayName ?? `${a.city} ${a.airportName} (${a.iata})`,
    fields: [
      { value: a.iata, tier: 0 },
      { value: a.city, tier: 1 },
      { value: a.airportName, tier: 2 },
    ],
  }
}

export const AIRPORT_SUGGESTIONS: SuggestionEntry[] = [
  ...airports.map(toSuggestionEntry),
  ...dedupedExtra.map(toSuggestionEntry),
]

// The full list of guessable airports (about 4,000, see utils/worldAirports.ts),
// fetched as its own chunk the first time Airports mode is picked. Until it
// arrives, AIRPORT_SUGGESTIONS above stands in. A failed load is retried on
// the next call.
let worldPool: Promise<SuggestionEntry[]> | null = null
export function loadWorldAirportSuggestions(): Promise<SuggestionEntry[]> {
  worldPool ??= import('./worldAirports').then(
    m => m.WORLD_AIRPORT_SUGGESTIONS,
    err => { worldPool = null; throw err },
  )
  return worldPool
}

// Coordinates for the extra (non-playable) airports, so guessing one of them
// still gets the wrong-guess distance/direction hint — same treatment as
// every other guessable name (see utils/guessCoords.ts). Approximate
// (~2 decimal) city/airport-level precision, consistent with the curated
// city coordinate lists — this only needs to support "how far and which
// way," not pinpoint accuracy.
export const EXTRA_AIRPORT_COORDS: { displayName: string; coords: LatLng }[] = dedupedExtra.map(a => ({
  displayName: `${a.city} ${a.airportName} (${a.iata})`,
  coords: { lat: a.lat, lng: a.lng },
}))
