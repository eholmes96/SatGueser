import { useState, useEffect, useRef, useCallback } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { StatsPage } from './StatsPage'

// A small persistent control that lives in the bottom-right corner on every
// screen (top-right during a game on a phone, see index.css). Clicking it
// always opens a small menu (Blog, plus either "Sign in" or Stats/Sign out
// depending on session) — Blog needs to be reachable by signed-out visitors
// too, so the old "guest click jumps straight to the email popup" behavior
// became a menu item instead. Signed in, the bubble becomes an initial-avatar;
// "Sign in" opens a centered popup asking for an email, and we send a Supabase
// magic link.
//
// Entirely self-contained: it manages its own session via supabase.auth and
// renders nothing when Supabase isn't configured (guest-only builds), so the
// game keeps working without a backend.

const ACCENT = '#4ade80'

type Popup = 'closed' | 'email' | 'sent'

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

// A sign-in link that fails redirects back with these in the URL hash (or the
// query string).
const LINK_ERROR_PARAMS = ['error', 'error_code', 'error_description']

// The message to show for a failed sign-in link, or null if the URL carries no
// error. Both messages are ours: anyone can craft a link, so text from the URL
// is never shown.
function readLinkError(): string | null {
  if (!isSupabaseConfigured) return null
  const { search, hash } = window.location
  const params = [new URLSearchParams(search), new URLSearchParams(hash.slice(1))]
  if (!params.some(p => LINK_ERROR_PARAMS.some(key => p.has(key)))) return null
  return params.some(p => p.get('error_code') === 'otp_expired')
    ? "That sign-in link has expired or was already used. Enter your email to get a new one."
    : "That sign-in link didn't work. Enter your email to get a new one."
}

// Drops the error params so a reload doesn't complain again. Filters the raw
// text rather than re-serialising, which would turn ?debug into ?debug=.
function stripLinkError() {
  const strip = (part: string) => part.slice(1).split('&')
    .filter(pair => pair && !LINK_ERROR_PARAMS.includes(pair.split('=')[0]))
    .join('&')
  const { pathname, search, hash } = window.location
  const query = strip(search)
  const fragment = strip(hash)
  window.history.replaceState(window.history.state, '', pathname + (query && `?${query}`) + (fragment && `#${fragment}`))
}

export function AuthBubble({ onNavigate, gameActive = false }: { onNavigate: (path: string) => void; gameActive?: boolean }) {
  const [session, setSession] = useState<Session | null>(null)
  // Read once on mount, before the effect below cleans the URL.
  const [linkError] = useState(readLinkError)
  const [popup, setPopup] = useState<Popup>(linkError ? 'email' : 'closed')
  const [menuOpen, setMenuOpen] = useState(false)
  const [showStats, setShowStats] = useState(false)
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(linkError)
  const emailInputRef = useRef<HTMLInputElement>(null)

  // Track the session: current value on mount, then live updates (the magic
  // link redirect resolves to a SIGNED_IN event once the URL hash is parsed).
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s)
      if (s) setPopup('closed')
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (linkError) stripLinkError()
  }, [linkError])

  // Close popup/menu on Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setPopup('closed'); setMenuOpen(false) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Focus the email field when the popup opens to it.
  useEffect(() => {
    if (popup === 'email') emailInputRef.current?.focus()
  }, [popup])

  const sendMagicLink = useCallback(async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabase || sending) return
    const trimmed = email.trim()
    if (!isValidEmail(trimmed)) { setError('Enter a valid email address.'); return }
    setSending(true)
    setError(null)
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmed,
      options: { emailRedirectTo: window.location.origin },
    })
    setSending(false)
    if (error) { setError(error.message); return }
    setPopup('sent')
  }, [email, sending])

  // Local scope: signs out this device only (the default 'global' scope would
  // sign the player out everywhere). On failure (e.g. offline) the menu stays
  // open with the error shown, since the player is still signed in.
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const signOut = useCallback(async () => {
    if (!supabase) return
    setSignOutError(null)
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) { setSignOutError(error.message); return }
    setMenuOpen(false)
  }, [])

  const userEmail = session?.user.email ?? ''
  const initial = userEmail.charAt(0).toUpperCase() || '?'

  // In a guest-only build (no Supabase) Blog is the menu's only item, so with
  // it hidden mid-game the bubble would open an empty menu — hide it instead.
  if (gameActive && !isSupabaseConfigured) return null

  // Position and size come from index.css: they depend on the screen width,
  // which inline styles can't test.
  const inGame = gameActive ? ' in-game' : ''

  return (
    <>
      {/* The bubble itself — always opens the menu now, since Blog needs to
          be reachable by signed-out visitors (and guest-only builds with no
          Supabase configured at all), not just an "email popup" shortcut. */}
      <button
        className={`account-button${inGame}`}
        onClick={() => { setSignOutError(null); setMenuOpen(o => !o) }}
        aria-label={session ? 'Account' : isSupabaseConfigured ? 'Sign in' : 'Menu'}
        style={{
          position: 'fixed',
          zIndex: 50,
          borderRadius: '50%',
          border: `1px solid ${session ? ACCENT : 'rgba(255,255,255,0.2)'}`,
          background: session ? ACCENT : 'rgba(20,20,20,0.85)',
          color: session ? '#0a0a0a' : '#e5e5e5',
          fontSize: '1.05rem',
          fontWeight: 700,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 14px rgba(0,0,0,0.4)',
          backdropFilter: 'blur(6px)',
          transition: 'transform 0.15s, background 0.2s',
        }}
        onMouseDown={e => (e.currentTarget.style.transform = 'scale(0.92)')}
        onMouseUp={e => (e.currentTarget.style.transform = 'scale(1)')}
        onMouseLeave={e => (e.currentTarget.style.transform = 'scale(1)')}
      >
        {session ? initial : (
          // Person glyph
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        )}
      </button>

      {/* Menu — Blog is always available; auth-related items only appear
          when Supabase is actually configured (guest-only builds just get
          Blog, since there's nothing to sign into). */}
      {menuOpen && (
        <>
          <div onClick={() => setMenuOpen(false)} style={backdropStyle(false)} />
          <div
            role="menu"
            className={`account-menu${inGame}`}
            style={{
              position: 'fixed',
              zIndex: 60,
              minWidth: '13rem',
              background: '#1a1a1a',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: '0.75rem',
              padding: '0.5rem',
              boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            }}
          >
            {/* Hidden mid-round: opening the blog unmounts the game and loses it. */}
            {!gameActive && (
              <button
                onClick={() => { setMenuOpen(false); onNavigate('/blog') }}
                role="menuitem"
                style={{ ...menuItemStyle, color: '#e5e5e5' }}
              >
                Blog
              </button>
            )}

            {isSupabaseConfigured && session && (
              <>
                <button
                  onClick={() => { setMenuOpen(false); setShowStats(true) }}
                  role="menuitem"
                  style={{ ...menuItemStyle, color: '#e5e5e5' }}
                >
                  Stats
                </button>
                <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '0.35rem 0.3rem' }} />
                <div style={{ padding: '0.5rem 0.6rem', fontSize: '0.72rem', color: '#9ca3af' }}>Signed in as</div>
                <div style={{ padding: '0 0.6rem 0.5rem', fontSize: '0.85rem', color: '#e5e5e5', wordBreak: 'break-all' }}>{userEmail}</div>
                <button onClick={signOut} role="menuitem" style={menuItemStyle}>Sign out</button>
                {signOutError && <div style={{ ...errorStyle, padding: '0 0.6rem 0.4rem' }}>{signOutError}</div>}
              </>
            )}

            {isSupabaseConfigured && !session && (
              <button
                onClick={() => { setMenuOpen(false); setPopup('email') }}
                role="menuitem"
                style={{ ...menuItemStyle, color: '#e5e5e5' }}
              >
                Sign in
              </button>
            )}
          </div>
        </>
      )}

      {/* Centered email popup — grows out of the bubble's corner */}
      {popup !== 'closed' && (
        <>
          <div onClick={() => setPopup('closed')} style={backdropStyle(true)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sign in"
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              zIndex: 70,
              width: 'calc(100vw - 2rem)',
              maxWidth: '22rem',
              // Or the padding is added to the width and it overflows a phone.
              boxSizing: 'border-box',
              transform: 'translate(-50%, -50%)',
              transformOrigin: 'bottom right',
              background: '#161616',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: '1rem',
              padding: '1.5rem',
              boxShadow: '0 20px 60px rgba(0,0,0,0.6)',
              animation: 'authPopIn 0.18s ease-out',
            }}
          >
            <style>{`@keyframes authPopIn { from { opacity: 0; transform: translate(-50%,-50%) scale(0.85) } to { opacity: 1; transform: translate(-50%,-50%) scale(1) } }`}</style>

            {popup === 'email' && (
              <form onSubmit={sendMagicLink}>
                <h2 style={{ margin: 0, fontSize: '1.1rem', color: '#f5f5f5' }}>Save your streak</h2>
                <p style={{ margin: '0.4rem 0 1rem', fontSize: '0.85rem', color: '#9ca3af', lineHeight: 1.4 }}>
                  Sign in to keep your streak across devices. On the leaderboard, other players only
                  see the first letter of your email.
                </p>
                <input
                  ref={emailInputRef}
                  type="email"
                  value={email}
                  onChange={e => { setEmail(e.target.value); setError(null) }}
                  placeholder="you@email.com"
                  autoComplete="email"
                  style={inputStyle}
                />
                {error && <div style={errorStyle}>{error}</div>}
                <button type="submit" disabled={sending} style={primaryButtonStyle(sending)}>
                  {sending ? 'Sending…' : 'Email me a link'}
                </button>
              </form>
            )}

            {popup === 'sent' && (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📬</div>
                <h2 style={{ margin: 0, fontSize: '1.1rem', color: '#f5f5f5' }}>Check your email</h2>
                <p style={{ margin: '0.5rem 0 1rem', fontSize: '0.85rem', color: '#9ca3af', lineHeight: 1.4 }}>
                  We sent a sign-in link to <span style={{ color: '#e5e5e5' }}>{email.trim()}</span>. Click it to finish
                  — you can close this once you're signed in.
                </p>
                <button onClick={() => setPopup('email')} style={linkButtonStyle}>Use a different email</button>
              </div>
            )}
          </div>
        </>
      )}

      {/* Full-screen player stats, opened from the menu */}
      {showStats && <StatsPage onClose={() => setShowStats(false)} />}
    </>
  )
}

const backdropStyle = (dim: boolean): React.CSSProperties => ({
  position: 'fixed',
  inset: 0,
  zIndex: dim ? 65 : 55,
  background: dim ? 'rgba(0,0,0,0.5)' : 'transparent',
})

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '0.7rem 0.8rem',
  fontSize: '0.95rem',
  color: '#f5f5f5',
  background: '#0e0e0e',
  border: '1px solid rgba(255,255,255,0.15)',
  borderRadius: '0.6rem',
  outline: 'none',
}

const primaryButtonStyle = (disabled: boolean): React.CSSProperties => ({
  width: '100%',
  marginTop: '0.75rem',
  padding: '0.7rem',
  fontSize: '0.95rem',
  fontWeight: 700,
  color: '#0a0a0a',
  background: ACCENT,
  border: 'none',
  borderRadius: '0.6rem',
  cursor: disabled ? 'default' : 'pointer',
  opacity: disabled ? 0.6 : 1,
})

const linkButtonStyle: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: ACCENT,
  fontSize: '0.85rem',
  cursor: 'pointer',
  textDecoration: 'underline',
}

const menuItemStyle: React.CSSProperties = {
  width: '100%',
  textAlign: 'left',
  padding: '0.55rem 0.6rem',
  fontSize: '0.85rem',
  color: '#f87171',
  background: 'none',
  border: 'none',
  borderRadius: '0.5rem',
  cursor: 'pointer',
}

const errorStyle: React.CSSProperties = {
  marginTop: '0.5rem',
  fontSize: '0.78rem',
  color: '#f87171',
}
