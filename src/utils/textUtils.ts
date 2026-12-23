// Letters NFD doesn't split into a base letter plus accents, so stripping the
// marks leaves them as they are and "tromso" would never find Tromsø.
const PLAIN_LETTERS: Record<string, string> = {
  ø: 'o', ł: 'l', đ: 'd', ð: 'd', ı: 'i', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th',
}

export function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[øłđðıæœßþ]/g, c => PLAIN_LETTERS[c])
    // Phone keyboards type curly apostrophes, and names mix in en dashes;
    // either way it should match the plain key.
    .replace(/[’‘ʻʼ]/g, "'")
    .replace(/[–—‑]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
}
