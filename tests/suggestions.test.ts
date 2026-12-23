import { describe, expect, it } from 'vitest'
import { getSuggestions, MAX_SUGGESTIONS, MIN_CHARS } from '../src/utils/suggestionMatching'
import { US_CITIES } from '../src/data/usCities'
import { GLOBAL_CITIES } from '../src/data/globalCities'
import { ISLAND_NAMES } from '../src/utils/islands'
import { AIRPORT_SUGGESTIONS } from '../src/utils/airports'
import { WORLD_AIRPORT_SUGGESTIONS } from '../src/utils/worldAirports'
import { normalize } from '../src/utils/textUtils'
import worldAirportsJson from '../src/data/worldAirports.json'

describe('getSuggestions', () => {
  it(`needs at least ${MIN_CHARS} characters and returns at most ${MAX_SUGGESTIONS}`, () => {
    expect(getSuggestions('Sa', US_CITIES)).toEqual([])
    expect(getSuggestions('san', US_CITIES).length).toBeLessThanOrEqual(MAX_SUGGESTIONS)
  })

  it('puts prefix matches before substring matches', () => {
    const results = getSuggestions('york', GLOBAL_CITIES)
    expect(results.every(r => normalize(r).includes('york'))).toBe(true)
    const pool = ['New York', 'Yorkshire', 'Yorktown']
    expect(getSuggestions('york', pool)).toEqual(['Yorkshire', 'Yorktown', 'New York'])
  })

  it('ignores accents and case', () => {
    expect(getSuggestions('SAO PAULO', GLOBAL_CITIES)).toContain('São Paulo, Brazil')
  })

  it('finds names with letters a plain keyboard does not have', () => {
    const cases = { tromso: 'TOS', bodo: 'BOO', lodz: 'LCJ', wroclaw: 'WRO', diyarbakir: 'DIY', ronne: 'RNN' }
    for (const [query, code] of Object.entries(cases)) {
      expect(getSuggestions(query, WORLD_AIRPORT_SUGGESTIONS).join('\n'), query).toContain(`(${code})`)
    }
  })

  it('finds every airport by a plain-ASCII spelling of its town', () => {
    // Folded here by hand, not with normalize(), so a letter it misses shows up.
    const extra: Record<string, string> = {
      ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ð: 'd', Ð: 'D', ı: 'i', æ: 'ae', Æ: 'Ae',
      œ: 'oe', Œ: 'Oe', ß: 'ss', þ: 'th', Þ: 'Th', '’': "'", '‘': "'", 'ʻ': "'", 'ʼ': "'", '–': '-', '—': '-', '‑': '-',
    }
    const plain = (s: string) => [...s.normalize('NFD').replace(/\p{M}/gu, '')].map(c => extra[c] ?? c).join('')
    const world = worldAirportsJson as { iata: string; towns: string[] }[]
    const missed: string[] = []
    world.forEach((a, i) => {
      const query = plain(a.towns[0])
      // Each entry on its own: in the full list the result limit hides some.
      const entry = WORLD_AIRPORT_SUGGESTIONS[i]
      if (!/^[\x20-\x7e]+$/.test(query) || getSuggestions(query, [entry]).length === 0) missed.push(`${a.iata} ${query}`)
    })
    expect(missed).toEqual([])
  })

  it('matches a curly apostrophe, as phone keyboards type it', () => {
    expect(getSuggestions('o’hare', WORLD_AIRPORT_SUGGESTIONS).join('\n')).toContain('(ORD)')
    expect(getSuggestions('xi’an', WORLD_AIRPORT_SUGGESTIONS).join('\n')).toContain('(XIY)')
    expect(getSuggestions('xi’an', GLOBAL_CITIES)).toContain("Xi'an, China")
  })

  it('does not count padding towards the minimum length', () => {
    expect(getSuggestions('   ', US_CITIES)).toEqual([])
    expect(getSuggestions('a  ', US_CITIES)).toEqual([])
    expect(getSuggestions('  a', US_CITIES)).toEqual([])
    expect(getSuggestions('el ', US_CITIES)[0]).toMatch(/^El Paso/)
  })

  it('ranks an airport by IATA code, then city, then airport name', () => {
    expect(getSuggestions('ord', AIRPORT_SUGGESTIONS)[0]).toMatch(/\(ORD\)$/)
    expect(getSuggestions('lhr', AIRPORT_SUGGESTIONS)[0]).toMatch(/\(LHR\)$/)
    const pool = [
      { display: 'by airport name', fields: [{ value: 'AAA', tier: 0 }, { value: 'Elsewhere', tier: 1 }, { value: 'Dallas Love', tier: 2 }] },
      { display: 'by city', fields: [{ value: 'BBB', tier: 0 }, { value: 'Dallas', tier: 1 }, { value: 'Field', tier: 2 }] },
      { display: 'by code', fields: [{ value: 'DAL', tier: 0 }, { value: 'Nowhere', tier: 1 }, { value: 'Field', tier: 2 }] },
    ]
    expect(getSuggestions('dal', pool)).toEqual(['by code', 'by city', 'by airport name'])
  })

  it('puts a prefix match in any field before a substring match', () => {
    const pool = [
      { display: 'Tirana (TIA)', fields: [{ value: 'TIA', tier: 0 }, { value: 'Tirana', tier: 1 }, { value: 'Albania', tier: 3 }] },
      { display: 'Tehran (IKA)', fields: [{ value: 'IKA', tier: 0 }, { value: 'Tehran', tier: 1 }, { value: 'Iran', tier: 3 }] },
    ]
    expect(getSuggestions('iran', pool)).toEqual(['Tehran (IKA)', 'Tirana (TIA)'])
  })

  it('finds airports by country, and by a few regions and other names', () => {
    const country = (q: string) => getSuggestions(q, WORLD_AIRPORT_SUGGESTIONS)
    expect(country('tuvalu')).toEqual(['Funafuti International Airport (FUN)'])
    expect(country('nepal')).toHaveLength(MAX_SUGGESTIONS)
    expect(country('nepal')).toContain('Kathmandu Tribhuvan International (KTM)')
    expect(country('svalbard')).toEqual(['Longyearbyen Svalbard Airport (LYR)'])
    expect(country('england')).toContain('London Heathrow (LHR)')
    expect(country('faroe')).toEqual(['Faroe Islands Vágar (FAE)'])
  })

  it('does not search generic words like "Airport" or "International"', () => {
    // Only names where the word is really part of the name match
    // (EuroAirport Basel, the town of International Falls).
    expect(getSuggestions('airport', WORLD_AIRPORT_SUGGESTIONS).length).toBeLessThanOrEqual(2)
    expect(getSuggestions('international', WORLD_AIRPORT_SUGGESTIONS).length).toBeLessThanOrEqual(2)
    expect(getSuggestions('regional', WORLD_AIRPORT_SUGGESTIONS)).toEqual([])
  })

  it('returns the same results as before for a fixed set of queries (golden file)', async () => {
    const queries = ['san', 'new', 'por', 'sai', 'st.', 'lon', 'par', 'isl', 'gre', 'mad', 'chi', 'int', 'jfk', 'kef', 'são', 'bay', 'cit']
    const countries = ['nepal', 'iran', 'japan', 'usa', 'scotland', 'french polynesia', 'bahamas', 'canary']
    const pools = { us: US_CITIES, global: GLOBAL_CITIES, islands: ISLAND_NAMES, airports: AIRPORT_SUGGESTIONS }
    const results = Object.fromEntries(
      Object.entries(pools).map(([mode, pool]) => [mode, Object.fromEntries(queries.map(q => [q, getSuggestions(q, pool)]))])
    )
    results.airportsFull = Object.fromEntries([...queries, ...countries].map(q => [q, getSuggestions(q, WORLD_AIRPORT_SUGGESTIONS)]))
    await expect(JSON.stringify(results, null, 1) + '\n').toMatchFileSnapshot('./__golden__/suggestions.json')
  })
})
