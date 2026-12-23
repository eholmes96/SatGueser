import { normalize } from './textUtils'

// A single searchable field on a suggestion entry, e.g. an airport's IATA
// code, city, or airport name. Lower tier = higher priority.
export interface SuggestionField {
  value: string
  tier: number
}

// A suggestion candidate: the string shown/accepted in the UI (`display`),
// matched against one or more prioritized `fields`.
export interface SuggestionEntry {
  display: string
  fields: SuggestionField[]
}

// Existing callers (US Cities, Global, Islands, Daily) pass a flat array of
// plain strings — no tiers, just one implicit field per entry. Newer callers
// (Airports) pass fully-shaped entries with multiple prioritized fields.
export type SuggestionPool = string[] | SuggestionEntry[]

export const MIN_CHARS = 3
export const MAX_SUGGESTIONS = 8

function toEntry(item: string | SuggestionEntry): SuggestionEntry {
  return typeof item === 'string'
    ? { display: item, fields: [{ value: item, tier: 0 }] }
    : item
}

// 0 = prefix match (best), 1 = substring match, null = no match at all.
function matchType(normalizedValue: string, normalizedQuery: string): 0 | 1 | null {
  if (normalizedValue.startsWith(normalizedQuery)) return 0
  if (normalizedValue.includes(normalizedQuery)) return 1
  return null
}

// Normalized field values, worked out once per entry: the airport pool has
// about 4,000 entries and several fields each, searched on every keystroke.
const normalizedFields = new WeakMap<SuggestionEntry, string[]>()
function fieldValues(entry: SuggestionEntry): string[] {
  let values = normalizedFields.get(entry)
  if (!values) {
    values = entry.fields.map(f => normalize(f.value))
    normalizedFields.set(entry, values)
  }
  return values
}

// Ranks pool entries against `query` and returns their display strings,
// best matches first, capped at MAX_SUGGESTIONS.
//
// Each entry is reduced to its single best-matching field: a prefix match
// beats a substring match outright; among fields of the same match-type, the
// lower tier number wins. Entries then sort by that (matchType, tier): every
// prefix match comes before any substring match, and within each, by tier.
// So for airports, typing "iran" lists Iran's airports (a country prefix)
// before Tirana (a city substring). Every entry lands in exactly one bucket;
// buckets are concatenated in ascending key order, each preserving the
// pool's insertion order.
//
// Plain strings (or single-field, tier-0 entries) only ever produce
// "prefix matches, then substring matches".
export function getSuggestions(query: string, pool: SuggestionPool): string[] {
  // Padding doesn't count towards the minimum, or "   " and "a  " would list
  // things. A trailing space after letters does, so "el " still finds El Paso.
  const typed = query.trimStart().replace(/\s+/g, ' ')
  if (typed.length < MIN_CHARS) return []
  const q = normalize(query)

  const buckets = new Map<number, string[]>()

  for (const item of pool) {
    const entry = toEntry(item)
    const values = typeof item === 'string' ? [normalize(item)] : fieldValues(entry)

    let bestType: 0 | 1 | null = null
    let bestTier = Infinity
    for (let i = 0; i < entry.fields.length; i++) {
      const type = matchType(values[i], q)
      if (type === null) continue
      const tier = entry.fields[i].tier
      if (bestType === null || type < bestType || (type === bestType && tier < bestTier)) {
        bestType = type
        bestTier = tier
      }
    }
    if (bestType === null) continue

    const key = bestType * 1000 + bestTier
    const bucket = buckets.get(key)
    if (bucket) bucket.push(entry.display)
    else buckets.set(key, [entry.display])
  }

  const result: string[] = []
  for (const key of [...buckets.keys()].sort((a, b) => a - b)) {
    result.push(...buckets.get(key)!)
  }
  return result.slice(0, MAX_SUGGESTIONS)
}
