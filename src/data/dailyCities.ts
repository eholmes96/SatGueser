import citiesV2Json from '../Cities_v2.json'
import type { CityWithPoints } from '../utils/mapboxUtils'
import { dedupeCitiesByCanonicalKey } from '../utils/dailyChallenge'
import { US_CITIES } from './usCities'
import { GLOBAL_CITIES } from './globalCities'

// Autocomplete pool for the Daily Challenge. The Daily draw dedupes
// "-global" twins to the US entry (so "New York" is drawable, "New York, USA"
// is not), and submitGuess needs an exact displayName match — so offering the
// dropped twins would let a player pick the right place and be marked wrong.
// Derived from the same dedupe the draw uses, so it can't drift from it.
const allCities = citiesV2Json as CityWithPoints[]
const kept = new Set(dedupeCitiesByCanonicalKey(allCities).map(c => c.displayName))
const droppedTwins = new Set(allCities.map(c => c.displayName).filter(n => !kept.has(n)))

export const DAILY_CITIES: string[] = [...US_CITIES, ...GLOBAL_CITIES].filter(n => !droppedTwins.has(n))
