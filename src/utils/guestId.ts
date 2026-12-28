// The random id a guest's Daily goes under on the leaderboard. It tells the
// server which row is theirs: to send a run again without adding a second one,
// to mark it "You", and to remove it once they sign in and the run becomes their
// account's. A new one is made each day, so it can't link a guest's days.
//
// Kept apart from the Daily record, so replaying the day after a reset (/dev)
// doesn't add another row.

const STORAGE_KEY = 'satgueser.guestId.v1'

interface GuestId { dateKey: string; id: string }

// Covers a browser that won't store it, for as long as the page is open.
let latest: GuestId | null = null

function isGuestId(v: unknown): v is GuestId {
  return !!v && typeof v === 'object' &&
    typeof (v as GuestId).dateKey === 'string' && typeof (v as GuestId).id === 'string'
}

// This browser's id for that day, or null if it hasn't needed one.
export function getGuestId(dateKey: string): string | null {
  let stored: unknown = null
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
  } catch { /* unreadable or junk: as if there were none */ }
  return [stored, latest].filter(isGuestId).find(g => g.dateKey === dateKey)?.id ?? null
}

export function ensureGuestId(dateKey: string): string {
  const existing = getGuestId(dateKey)
  if (existing) return existing
  latest = { dateKey, id: crypto.randomUUID() }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(latest))
  } catch { /* `latest` has it */ }
  return latest.id
}
