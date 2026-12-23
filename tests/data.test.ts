import { describe, expect, it } from 'vitest'
import citiesV2Json from '../src/Cities_v2.json'
import airportsJson from '../src/data/airports.json'
import busiestExtraJson from '../src/data/busiestAirportsExtra.json'
import type { CityWithPoints, Mode } from '../src/utils/mapboxUtils'
import { US_CITIES } from '../src/data/usCities'
import { GLOBAL_CITIES } from '../src/data/globalCities'
import { playableIslands, ISLAND_NAMES } from '../src/utils/islands'
import { playableAirports, AIRPORT_SUGGESTIONS } from '../src/utils/airports'
import { WORLD_AIRPORT_SUGGESTIONS } from '../src/utils/worldAirports'
import worldAirportsJson from '../src/data/worldAirports.json'
import { haversineMiles } from '../src/utils/geo'
import { getDifficulties } from '../src/utils/difficultyConfig'
import { getGuessCoords } from '../src/utils/guessCoords'
import { getSuggestions } from '../src/utils/suggestionMatching'
import { normalize } from '../src/utils/textUtils'
import { ROUNDS_PER_GAME } from '../src/hooks/useGameState'
import { DAILY_CITIES } from '../src/data/dailyCities'
import { dedupeCitiesByCanonicalKey } from '../src/utils/dailyChallenge'

const cities = citiesV2Json as CityWithPoints[]
const POOLS: Record<Mode, CityWithPoints[]> = {
  us: cities.filter(c => c.mode === 'us'),
  global: cities.filter(c => c.mode === 'global'),
  islands: playableIslands,
  airports: playableAirports,
}
const AUTOCOMPLETE: Record<Mode, string[]> = {
  us: US_CITIES,
  global: GLOBAL_CITIES,
  islands: ISLAND_NAMES,
  airports: AIRPORT_SUGGESTIONS.map(e => e.display),
}
const MODES = Object.keys(POOLS) as Mode[]

describe.each(MODES)('%s dataset', mode => {
  const pool = POOLS[mode]

  it(`has at least ${ROUNDS_PER_GAME} entries in every tier the mode offers, and nothing outside them`, () => {
    const tiers = getDifficulties(mode)
    for (const tier of tiers) {
      expect(pool.filter(c => c.difficulty === tier).length, `${mode} ${tier}`).toBeGreaterThanOrEqual(ROUNDS_PER_GAME)
    }
    for (const c of pool) expect(tiers, c.name).toContain(c.difficulty)
  })

  it('has unique names and display names', () => {
    expect(new Set(pool.map(c => c.name)).size).toBe(pool.length)
    expect(new Set(pool.map(c => normalize(c.displayName))).size).toBe(pool.length)
  })

  it('has at least one point per entry, all with valid coordinates', () => {
    for (const c of pool) {
      expect(c.points.length, c.name).toBeGreaterThan(0)
      for (const p of c.points) {
        expect(Math.abs(p.lat), c.name).toBeLessThanOrEqual(90)
        expect(Math.abs(p.lng), c.name).toBeLessThanOrEqual(180)
      }
    }
  })

  it('lets every answer be typed and picked from autocomplete', () => {
    const suggestions = mode === 'airports' ? AIRPORT_SUGGESTIONS : AUTOCOMPLETE[mode]
    for (const c of pool) {
      expect(AUTOCOMPLETE[mode], c.displayName).toContain(c.displayName)
      const typed = mode === 'airports' ? c.displayName.match(/\(([A-Z]{3})\)$/)![1] : c.displayName
      expect(getSuggestions(typed, suggestions), c.displayName).toContain(c.displayName)
    }
  })

  it('has coordinates for every autocomplete entry (for the wrong-guess hint)', () => {
    for (const name of AUTOCOMPLETE[mode]) expect(getGuessCoords(name), name).not.toBeNull()
  })
})

describe('islands and airports', () => {
  it('carry two hints and a sensible zoom range', () => {
    for (const c of [...playableIslands, ...playableAirports]) {
      expect(c.hints, c.name).toHaveLength(2)
      expect(c.startZoom!, c.name).toBeGreaterThan(c.endZoom!)
    }
  })
})

describe('airports', () => {
  const airports = airportsJson as { name: string; iata: string; city: string; airportName: string; displayName: string }[]

  it('follow the naming convention', () => {
    for (const a of airports) {
      expect(a.iata, a.name).toMatch(/^[A-Z]{3}$/)
      expect(a.name).toBe(a.iata.toLowerCase())
      expect(a.displayName).toBe(`${a.city} ${a.airportName} (${a.iata})`)
    }
  })

  it('never list the same IATA code twice in the autocomplete', () => {
    for (const pool of [AIRPORT_SUGGESTIONS, WORLD_AIRPORT_SUGGESTIONS]) {
      const codes = pool.map(e => e.display.match(/\(([A-Z]{3})\)$/)![1])
      expect(new Set(codes).size).toBe(codes.length)
    }
    expect(busiestExtraJson.length).toBeGreaterThan(0)
  })
})

describe('full airport guess list (worldAirports.json)', () => {
  const world = worldAirportsJson as { iata: string; name: string; towns: string[]; country: string; lat: number; lng: number }[]
  const displays = WORLD_AIRPORT_SUGGESTIONS.map(e => e.display)

  it('has thousands of airports, each code and name once, with valid coordinates', () => {
    expect(world.length).toBeGreaterThan(3500)
    expect(new Set(world.map(a => a.iata)).size).toBe(world.length)
    expect(new Set(displays.map(normalize)).size).toBe(displays.length)
    for (const a of world) {
      expect(a.iata, a.name).toMatch(/^[A-Z]{3}$/)
      expect(a.name.trim(), a.iata).toBe(a.name)
      expect(a.towns.length, a.iata).toBeGreaterThan(0)
      expect(a.country, a.iata).toBeTruthy()
      expect(Math.abs(a.lat), a.iata).toBeLessThanOrEqual(90)
      expect(Math.abs(a.lng), a.iata).toBeLessThanOrEqual(180)
    }
  })

  // Some OurAirports names carry a second script, which a player can't read
  // or type; fix those in scripts/airport-name-fixes.json.
  it('writes every name in Latin script', () => {
    const rows = worldAirportsJson as { iata: string; name: string; towns: string[]; official?: string; also?: string[] }[]
    const latin = /^[\u0020-\u024f\u1e00-\u1eff\u2000-\u206f]*$/
    const bad = rows.flatMap(a => [a.name, ...a.towns, a.official ?? '', ...(a.also ?? [])]
      .filter(s => !latin.test(s))
      .map(s => `${a.iata} ${s}`))
    expect(bad).toEqual([])
  })

  it('includes every airport from the smaller built-in list under the same name', () => {
    for (const e of AIRPORT_SUGGESTIONS) expect(displays, e.display).toContain(e.display)
  })

  it('lets every airport be picked by typing its code, and gives it hint coordinates', () => {
    for (const a of WORLD_AIRPORT_SUGGESTIONS) {
      const code = a.display.match(/\(([A-Z]{3})\)$/)![1]
      expect(getSuggestions(code, WORLD_AIRPORT_SUGGESTIONS)[0], a.display).toBe(a.display)
      expect(getGuessCoords(a.display), a.display).not.toBeNull()
    }
  })

  // The point of the list: a wrong guess near the answer should be possible.
  it('has airports to guess near every answer', () => {
    for (const answer of playableAirports) {
      const near = (miles: number) => world.filter(a => a.iata !== answer.name.toUpperCase() && haversineMiles(answer.points[0], a) <= miles).length
      expect(near(300) >= 3 || near(1000) >= 20, answer.displayName).toBe(true)
    }
  })
})

describe('guess pools', () => {
  // normalize() is also the key for answer matching and guessCoords, so two
  // names it folds together would count as the same guess.
  it.each([
    ['US', US_CITIES],
    ['Global', GLOBAL_CITIES],
    ['Daily', DAILY_CITIES],
    ['Islands', ISLAND_NAMES],
    ['small airport list', AIRPORT_SUGGESTIONS.map(e => e.display)],
    ['full airport list', WORLD_AIRPORT_SUGGESTIONS.map(e => e.display)],
  ])('%s: display names stay distinct once normalized', (_pool, names) => {
    const keys = names.map(normalize)
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
  })
})

describe('Daily autocomplete pool', () => {
  const drawable = dedupeCitiesByCanonicalKey(cities.filter(c => c.mode === 'us' || c.mode === 'global'))
  const drawableNames = new Set(drawable.map(c => c.displayName))
  const dropped = cities.filter(c => (c.mode === 'us' || c.mode === 'global') && !drawableNames.has(c.displayName))

  it('contains every displayName the Daily can draw', () => {
    for (const c of drawable) expect(DAILY_CITIES, c.displayName).toContain(c.displayName)
  })

  it('contains none of the deduped "-global" twins', () => {
    expect(dropped.length).toBeGreaterThan(0)
    for (const c of dropped) expect(DAILY_CITIES, c.displayName).not.toContain(c.displayName)
  })

  it('has coordinates for every entry', () => {
    for (const name of DAILY_CITIES) expect(getGuessCoords(name), name).not.toBeNull()
  })
})
