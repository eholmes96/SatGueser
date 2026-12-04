import worldJson from '../data/worldAirports.json'
import type { SuggestionEntry, SuggestionField } from './suggestionMatching'
import { addGuessCoords } from './guessCoords'

// Every airport you can guess in Airports mode: the 4,000-odd airports with
// scheduled passenger flights in OurAirports, generated into
// data/worldAirports.json by scripts/build-world-airports.mjs. Answers still
// only come from data/airports.json; these are for wrong guesses that get you
// closer. The game's own airports keep their hand-written names.
//
// Loaded on its own (see loadWorldAirportSuggestions in airports.ts) when
// Airports mode is picked, so the list doesn't weigh down the first page
// load. Importing this module also registers every airport's coordinates for
// the wrong-guess distance/direction hint.

interface WorldAirport {
  iata: string
  name: string
  towns: string[]
  official?: string
  country: string
  also?: string[]
  lat: number
  lng: number
}

const world = worldJson as WorldAirport[]

// Generic words aren't searched, or "int" or "air" would match most airports.
const GENERIC = /\b(International|Regional|Domestic|Municipal|Airport|Airfield|Aerodrome|Airstrip)\b/gi
const searchable = (name: string) => name.replace(GENERIC, ' ').replace(/\s+/g, ' ').trim()

const displayName = (a: WorldAirport) => `${a.name} (${a.iata})`

function toEntry(a: WorldAirport): SuggestionEntry {
  const fields: SuggestionField[] = [{ value: a.iata, tier: 0 }]
  for (const town of a.towns) fields.push({ value: town, tier: 1 })
  for (const name of a.official ? [a.name, a.official] : [a.name]) {
    const value = searchable(name)
    if (value) fields.push({ value, tier: 2 })
  }
  for (const place of [a.country, ...(a.also ?? [])]) fields.push({ value: place, tier: 3 })
  return { display: displayName(a), fields }
}

// Ordered large → medium → small airports, then alphabetically (the file's
// order), so bigger airports come first among equally good matches, and the
// game's answers sit where their size puts them: not first.
export const WORLD_AIRPORT_SUGGESTIONS: SuggestionEntry[] = world.map(toEntry)

addGuessCoords(world.map(a => ({ displayName: displayName(a), coords: { lat: a.lat, lng: a.lng } })))
