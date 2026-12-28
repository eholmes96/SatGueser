import { useCallback, useEffect, useRef, useState } from 'react'
import { isSupabaseConfigured } from '../lib/supabase'
import { fetchDailyLeaderboard, type LeaderboardRow } from '../lib/fetchDailyLeaderboard'
import { onDailySent } from '../lib/submitDaily'
import { getDailyChallengeStorage } from '../utils/dailyChallengeStorage'
import { secondaryButtonStyle } from './buttonStyles'

// The day's top scores, shown with a player's own Daily results (the game-over
// screen, and the recap when they come back). Players are only an icon: the
// first letter of their email, or "?" for a guest.
export function DailyLeaderboard({ dateKey }: { dateKey: string }) {
  // Without a backend there is no board.
  return isSupabaseConfigured ? <Leaderboard key={dateKey} dateKey={dateKey} /> : null
}

function Leaderboard({ dateKey }: { dateKey: string }) {
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const latestRequest = useRef(0)

  const load = useCallback(async () => {
    const request = ++latestRequest.current
    setFailed(false)
    const result = await fetchDailyLeaderboard(dateKey)
    if (request !== latestRequest.current) return
    // A failed refresh leaves the board that's already up.
    if (result) setRows(result)
    else setFailed(true)
  }, [dateKey])

  // Loaded again when this player's run reaches the server, which can be after
  // the results are on screen, and on returning to the tab.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    load()
    const stopListening = onDailySent(load)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopListening()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const you = rows?.find(row => row.is_you)

  return (
    <section aria-label="Leaderboard" className="results-card" style={{
      background: 'rgba(10,10,10,0.85)',
      backdropFilter: 'blur(10px)',
      WebkitBackdropFilter: 'blur(10px)',
    }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '1rem' }}>
        <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700, color: '#fff' }}>Leaderboard</h2>
        {!!rows?.length && (
          <span style={{ fontSize: 13, color: '#888', whiteSpace: 'nowrap' }}>
            {rows[0].players} {rows[0].players === 1 ? 'player' : 'players'}
          </span>
        )}
      </div>

      {rows && rows.length > 0 && (
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {rows.map((row, i) => (
            // Rows have nothing of their own to be told apart by; the order is enough.
            <Row key={i} row={row} afterGap={i > 0 && row.is_you && row.place > i + 1} />
          ))}
        </ol>
      )}

      {!rows && !failed && <p style={noteStyle}>Loading…</p>}
      {!rows && failed && (
        <>
          <p style={noteStyle}>Couldn't load the leaderboard.</p>
          <button onClick={load} style={{ ...secondaryButtonStyle, alignSelf: 'center' }}>Try again</button>
        </>
      )}
      {rows && !you && isUnsent(dateKey) && <p style={noteStyle}>Your score isn't on the board.</p>}
      {you?.players === 1 && <p style={noteStyle}>You're the first on the board.</p>}
    </section>
  )
}

function Row({ row, afterGap }: { row: LeaderboardRow; afterGap: boolean }) {
  return (
    <>
      {afterGap && <li aria-hidden="true" style={{ textAlign: 'center', color: '#666', lineHeight: 1 }}>⋯</li>}
      <li data-testid="leaderboard-row" style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.75rem',
        padding: '0.25rem 0.6rem',
        borderRadius: 8,
        background: row.is_you ? 'rgba(74,222,128,0.14)' : 'none',
      }}>
        <span style={{ minWidth: '1.5rem', textAlign: 'right', fontSize: 13, color: '#888' }}>{row.place}</span>
        <PlayerIcon initial={row.initial} />
        <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: '#eee' }}>{row.is_you && 'You'}</span>
        <span style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>{row.total_score}</span>
      </li>
    </>
  )
}

// The same look as the account button: green with a letter when signed in.
function PlayerIcon({ initial }: { initial: string | null }) {
  return (
    <span role="img" aria-label={initial ? `Player ${initial}` : 'Guest'} style={{
      width: 28,
      height: 28,
      flex: '0 0 auto',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: '50%',
      fontSize: 14,
      fontWeight: 700,
      background: initial ? '#4ade80' : 'rgba(255,255,255,0.14)',
      color: initial ? '#0a0a0a' : '#ccc',
    }}>
      {initial ?? '?'}
    </span>
  )
}

// Whether the server doesn't have this browser's run for that day: it's still on
// its way, or was too late or refused.
function isUnsent(dateKey: string): boolean {
  const last = getDailyChallengeStorage().lastCompleted
  return last?.dateKey === dateKey && !last.synced && !last.sentAsGuest
}

const noteStyle: React.CSSProperties = { margin: 0, fontSize: 13, color: '#888', textAlign: 'center' }
