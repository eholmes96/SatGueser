// Builds src/data/worldAirports.json: every airport you can guess in Airports
// mode (answers never come from this file, only from src/data/airports.json).
//
// Source: OurAirports (https://ourairports.com/data/, public domain). Download
// the two CSVs into one folder, then run:
//
//   curl -O https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
//   curl -O https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/countries.csv
//   node scripts/build-world-airports.mjs <that folder>
//
// Kept: open airports (large/medium/small) with a 3-letter IATA code and
// scheduled passenger service, plus every airport already in airports.json or
// busiestAirportsExtra.json (those keep their hand-written names).
//
// Each entry gets a display name in the game's "Place Airport-name (CODE)"
// style, built from OurAirports' airport name and municipality by the rules
// in labelFor() below; scripts/airport-name-fixes.json overrides the ones the
// rules get wrong. The file is ordered large → medium → small airports, then
// alphabetically, and the autocomplete keeps that order within each match
// rank, so bigger airports are suggested first.

import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = process.argv[2]
if (!srcDir) {
  console.error('usage: node scripts/build-world-airports.mjs <folder with airports.csv and countries.csv>')
  process.exit(1)
}

// --- CSV (RFC 4180: quoted fields, doubled quotes, newlines inside quotes) ---
function parseCsv(text) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  const [header, ...body] = rows.filter(r => r.length > 1)
  return body.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])))
}
const readCsv = name => parseCsv(readFileSync(join(srcDir, name), 'utf8'))
const readJson = path => JSON.parse(readFileSync(join(root, path), 'utf8'))

const allRows = readCsv('airports.csv')
const countryName = new Map(readCsv('countries.csv').map(c => [c.code, c.name]))
const playable = readJson('src/data/airports.json')
const hubs = readJson('src/data/busiestAirportsExtra.json')
const fixes = readJson('scripts/airport-name-fixes.json')

// --- Country search terms -----------------------------------------------------
// The country (from countries.csv) is searchable, plus these extra names.
const COUNTRY_RENAME = {
  EH: 'Western Sahara',
  PS: 'Palestine',
}
const COUNTRY_ALSO = {
  US: ['USA'],
  AE: ['UAE'],
  CZ: ['Czechia'],
  CI: ['Ivory Coast'],
  SZ: ['Swaziland'],
  MM: ['Burma'],
  TL: ['East Timor'],
  TR: ['Türkiye'],
  CD: ['DR Congo'],
  NL: ['Holland'],
  CV: ['Cabo Verde'],
}
// Regions people think of as places in their own right (and the UK's
// nations, since the game names London as "London, England").
const REGION_ALSO = {
  'GB-ENG': 'England', 'GB-SCT': 'Scotland', 'GB-WLS': 'Wales', 'GB-NIR': 'Northern Ireland',
  'NO-21': 'Svalbard', 'US-HI': 'Hawaii', 'US-AK': 'Alaska',
  'ES-CN': 'Canary Islands', 'ES-IB': 'Balearic Islands', 'PT-20': 'Azores', 'PT-30': 'Madeira',
  'IT-82': 'Sicily', 'IT-88': 'Sardinia', 'FR-20R': 'Corsica', 'AU-TAS': 'Tasmania',
}

// --- Names ------------------------------------------------------------------
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const words = s => norm(s).split(/[^a-z0-9']+/).filter(Boolean)
// True if `needle`'s words appear consecutively in `hay`.
const containsWords = (hay, needle) => {
  const h = words(hay).join(' '), n = words(needle).join(' ')
  return n.length > 0 && ` ${h} `.includes(` ${n} `)
}
// "Venezia" vs "Venice", "Genova" vs "Genoa", "Milano" vs "Milan".
const sameish = (a, b) => {
  const x = norm(a), y = norm(b)
  return x.length >= 4 && y.length >= 4 && x.slice(0, 3) === y.slice(0, 3) && Math.abs(x.length - y.length) <= 2
}

// Municipality → its parts: "Kemi / Tornio" → [Kemi, Tornio];
// "Gqeberha (Port Elizabeth)" → [Gqeberha, Port Elizabeth];
// "Foggia (FG)" → [Foggia] (Italian province codes dropped).
function townParts(municipality) {
  return municipality
    .replace(/\(\s*[A-Z]{2}\s*\)/g, '')
    .split(/\/|,|\(|\)| - /)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(p => p.length > 1)
}

// Every municipality OurAirports lists, with where its airfields are: a name
// that starts with a place within 100 km ("Lyon Saint-Exupéry Airport", under
// Colombier-Saugnieu) already says where it is, so it doesn't get its town
// put in front. The distance check stops a person's name that is also a town
// somewhere else ("Austin Straubel", in Green Bay) from counting.
const placeSpots = new Map()
for (const r of allRows) {
  for (const p of townParts(r.municipality)) {
    if (norm(p).length < 4) continue
    const key = words(p).join(' ')
    if (!placeSpots.has(key)) placeSpots.set(key, [])
    placeSpots.get(key).push([Number(r.latitude_deg), Number(r.longitude_deg)])
  }
}
function km(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180
  const h = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lng2 - lng1) * rad / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}
function leadingPlace(label, r) {
  const lat = Number(r.latitude_deg), lng = Number(r.longitude_deg)
  const w = words(label)
  for (let n = Math.min(4, w.length); n >= 1; n--) {
    const spots = placeSpots.get(w.slice(0, n).join(' '))
    if (spots?.some(([a, b]) => km(lat, lng, a, b) <= 100)) {
      return label.split(/\s+/).filter(t => words(t).length).slice(0, n).join(' ')
    }
  }
  return null
}

const GENERIC_TAIL = /\s+(Regional|Domestic|Municipal|National|Air Base|Airbase|Air Force Base)$/i
const AIRPORT_WORD = /\b(Airport|Airfield|Aerodrome|Airstrip|Airpark|International|Intl\.?)(?=\s|$|,)/gi
const ISLAND_WORDS = new Set(['island', 'islands', 'isla', 'ile', 'city', 'atoll', 'town'])

// True if every word of `core` is (roughly) a word of some town: the name is
// just the place again, as in "Jeju International Airport" under "Jeju City"
// or "Phú Quốc International Airport" under "Phu Quoc Island".
const justTheTown = (core, towns) => {
  const cw = words(core).filter(w => !ISLAND_WORDS.has(w))
  return cw.length > 0 && towns.some(t => {
    const tw = words(t)
    return cw.every(w => tw.some(x => x === w || sameish(x, w)))
  })
}

// OurAirports name + municipality → { label, towns }.
//   "Joensuu Airport" / Joensuu                → "Joensuu Airport"
//   "Guilin Liangjiang International Airport"  → "Guilin Liangjiang"
//   "Hosea Kutako International Airport" / Windhoek → "Windhoek Hosea Kutako"
//   "Lyon Saint-Exupéry Airport" / Colombier-Saugnieu → "Lyon Saint-Exupéry"
function labelFor(r) {
  // "Cam Ranh International Airport / Cam Ranh Air Base": keep the first name;
  // "Castlegar/West Kootenay Regional Airport": slash → space.
  // alternative name; "Lerwick / Tingwall Airport": keep both halves.
  const segs = r.name.split(' / ').filter((seg, i) => i === 0 || !/Air Base|Airbase|Air Force|AFB|Naval/i.test(seg))
  const first = (segs.length > 1 && !/\b(Airport|Airfield|Aerodrome|Airstrip)\b/i.test(segs[0]) ? segs.slice(0, 2).join(' ') : segs[0])
    .replace(/\s*\/\s*/g, ' ')
    .replace(/\([^)]*\)/g, ' ').replace(/["“”]/g, '').replace(/\s[-–]\s?|\s?[-–]\s/g, ' ')
    .replace(/\s+/g, ' ').trim()
  let core = first.replace(/,/g, ' ').replace(AIRPORT_WORD, ' ').replace(/\s+/g, ' ').trim()
  while (GENERIC_TAIL.test(core)) core = core.replace(GENERIC_TAIL, '').trim()

  let towns = townParts(r.municipality)
  if (towns.length === 0) towns = [core || first.replace(AIRPORT_WORD, '').trim()]
  const town = towns[0]

  // Nothing distinctive beyond the town: keep the plain name ("Monroe Regional Airport").
  if (!core || justTheTown(core, towns)) {
    return { label: towns.some(t => containsWords(first, t)) || justTheTown(core, towns) ? first : `${town} ${first}`, towns }
  }
  const lead = leadingPlace(core, r)
  // The name is only a place, just not this municipality ("Turin Airport" under Caselle Torinese).
  if (lead && norm(lead) === norm(core)) return { label: first, towns: [...towns, lead] }
  const bare = t => words(t).filter(w => !/^(island|islands|isla|ile|atoll)$/.test(w)).join(' ') || t
  if (towns.some(t => containsWords(core, t) || containsWords(core, bare(t))) || lead || sameish(town, core.split(' ')[0])) {
    const extra = lead && !towns.some(t => norm(t) === norm(lead)) ? [lead] : []
    return { label: core, towns: [...towns, ...extra] }
  }
  return { label: `${town} ${core}`, towns }
}

// --- Build ------------------------------------------------------------------
const SIZE = { large_airport: 0, medium_airport: 1, small_airport: 2 }
const handNamed = new Map()
for (const a of hubs) handNamed.set(a.iata, { label: `${a.city} ${a.airportName}`, town: a.city })
for (const a of playable) handNamed.set(a.iata, { label: `${a.city} ${a.airportName}`, town: a.city })

const byIata = new Map()
for (const r of allRows) {
  const iata = r.iata_code.trim()
  if (!/^[A-Z]{3}$/.test(iata) || !(r.type in SIZE)) continue
  if (r.scheduled_service !== 'yes' && !handNamed.has(iata)) continue
  // A code used twice: prefer the one with scheduled service, then the bigger.
  const rank = x => (x.scheduled_service === 'yes' ? 0 : 10) + SIZE[x.type]
  const prev = byIata.get(iata)
  if (!prev || rank(r) < rank(prev)) byIata.set(iata, r)
}
for (const iata of handNamed.keys()) {
  if (!byIata.has(iata)) throw new Error(`${iata} (already in the game) is not in OurAirports`)
}

const out = []
for (const [iata, r] of byIata) {
  const hand = handNamed.get(iata)
  const fix = fixes[iata] ?? {}
  const auto = labelFor(r)
  const label = hand?.label ?? fix.label ?? auto.label
  const towns = [...new Set([...(hand ? [hand.town] : []), ...(fix.towns ?? auto.towns)])]
  // The OurAirports name stays searchable when the label shortened or replaced it.
  const official = r.name.trim()
  const country = COUNTRY_RENAME[r.iso_country] ?? countryName.get(r.iso_country)
  if (!country) throw new Error(`${iata}: unknown country ${r.iso_country}`)
  const also = [...(COUNTRY_ALSO[r.iso_country] ?? []), ...(REGION_ALSO[r.iso_region] ? [REGION_ALSO[r.iso_region]] : [])]
  const entry = { iata, name: label, towns }
  // Only when it adds search words the label and towns don't already have.
  const GENERIC_WORDS = new Set(['airport', 'airfield', 'aerodrome', 'airstrip', 'international', 'regional', 'domestic', 'municipal', 'intl'])
  const have = new Set([label, ...towns].flatMap(words))
  if (words(official).some(w => !GENERIC_WORDS.has(w) && !have.has(w))) entry.official = official
  entry.country = country
  if (also.length) entry.also = also
  entry.lat = Math.round(Number(r.latitude_deg) * 1000) / 1000
  entry.lng = Math.round(Number(r.longitude_deg) * 1000) / 1000
  out.push({ size: SIZE[r.type], entry })
}

for (const iata of Object.keys(fixes)) if (iata !== '_comment' && !byIata.has(iata)) throw new Error(`fix for unknown code ${iata}`)

out.sort((a, b) => a.size - b.size || a.entry.name.localeCompare(b.entry.name, 'en') || a.entry.iata.localeCompare(b.entry.iata))
const json = '[\n' + out.map(o => JSON.stringify(o.entry)).join(',\n') + '\n]\n'
writeFileSync(join(root, 'src/data/worldAirports.json'), json)
const counts = out.reduce((c, o) => (c[o.size]++, c), [0, 0, 0])
console.log(`wrote ${out.length} airports (large ${counts[0]}, medium ${counts[1]}, small ${counts[2]}) to src/data/worldAirports.json`)
