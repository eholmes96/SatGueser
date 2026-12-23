import { describe, expect, it } from 'vitest'
import { normalize } from '../src/utils/textUtils'

describe('normalize', () => {
  it('drops accents, case and surrounding space', () => {
    expect(normalize('  São Paulo ')).toBe('sao paulo')
    expect(normalize('İzmir')).toBe('izmir')
  })

  it('folds letters that NFD does not decompose', () => {
    expect(normalize('ØøŁłĐđÐðıÆæŒœẞßÞþ')).toBe('oollddddiaeaeoeoessssthth')
  })

  it('folds typographic apostrophes and dashes to the ones on a keyboard', () => {
    expect(normalize('’‘ʻʼ')).toBe("''''")
    expect(normalize('a–b—c‑d')).toBe('a-b-c-d')
  })

  it('collapses runs of whitespace', () => {
    expect(normalize('new   \t york')).toBe('new york')
    expect(normalize('   ')).toBe('')
  })
})
