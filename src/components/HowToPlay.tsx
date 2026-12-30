import { ROUNDS_PER_GAME } from '../hooks/useGameState'
import { followLink } from '../hooks/useRoute'
import { ROUND_DURATION } from '../utils/scoring'

// Under Start Game on the opening screen: what the game is, for a new player and
// for search engines, which see only this screen. The link to the blog is how
// they find it (the account menu's is a button, which they don't press).
export function HowToPlay({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <section style={{
      flex: '0 0 auto',
      marginBottom: 'auto',
      maxWidth: 460,
      // Clear of the account button on a phone.
      padding: '0 1.25rem 4.5rem',
      textAlign: 'center',
      fontSize: 14,
      lineHeight: 1.6,
      color: '#9ca3af',
    }}>
      <h2 style={{ fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.12em', color: '#d4d4d4' }}>
        How to play
      </h2>
      <p>
        A satellite view starts zoomed in and pulls back over {ROUND_DURATION} seconds. Name the
        place as fast as you can: the sooner you get it, the more points. A game is {ROUNDS_PER_GAME} rounds.
      </p>
      <p style={{ marginTop: '0.75rem' }}>
        Take the free Daily Challenge, or practice on US cities, global cities, islands and airports.
      </p>
      <p style={{ marginTop: '0.75rem' }}>
        <a href="/blog" onClick={followLink(onNavigate)} style={{ color: '#4ade80' }}>Tips &amp; Tricks</a>
      </p>
    </section>
  )
}
