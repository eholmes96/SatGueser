import { supabase } from './supabase'
import { getGuestId } from '../utils/guestId'

// One line of the board, as the daily_leaderboard database function returns it
// (see supabase/migrations). One letter is all it says about who a player is.
export interface LeaderboardRow {
  // Equal scores share a place.
  place: number
  // First letter of the player's email; null for a guest.
  initial: string | null
  total_score: number
  is_you: boolean
  // Everyone on the board, not only the rows returned. The same on every row.
  players: number
}

const TIMEOUT_MS = 10_000

// That day's top 10, plus this player's own row if it's further down. Null if it
// couldn't be loaded.
export async function fetchDailyLeaderboard(dateKey: string): Promise<LeaderboardRow[] | null> {
  if (!supabase) return null
  try {
    // A signed-in player is recognised by their session. The guest id goes along
    // for one who finished before signing in and whose run isn't the account's
    // yet: once it is, the guest's row is gone.
    const { data, error } = await supabase
      .rpc('daily_leaderboard', { p_date_key: dateKey, p_guest_id: getGuestId(dateKey) })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
    if (error) {
      console.warn('fetchDailyLeaderboard: query failed', error.message)
      return null
    }
    return data as LeaderboardRow[]
  } catch (err) {
    console.warn('fetchDailyLeaderboard: request failed', err)
    return null
  }
}
