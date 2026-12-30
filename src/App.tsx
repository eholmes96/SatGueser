import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { useGameState, ROUNDS_PER_GAME } from './hooks/useGameState'
import { useVisibleHeight } from './hooks/useVisibleHeight'
import type { City, GameMode } from './utils/mapboxUtils'
import type { SuggestionPool } from './utils/suggestionMatching'
import { MapReveal } from './components/MapReveal'
import { CityGuessInput } from './components/CityGuessInput'
import { DailyRecapCard } from './components/DailyRecapCard'
import { DailyLeaderboard } from './components/DailyLeaderboard'
import { ScoreBreakdown } from './components/ScoreBreakdown'
import { DifficultyBadge } from './components/DifficultyBadge'
import { HowToPlay } from './components/HowToPlay'
import { secondaryButtonStyle, primaryButtonLargeStyle, primaryButtonCompactStyle, primaryButtonWideStyle } from './components/buttonStyles'
import { US_CITIES } from './data/usCities'
import { GLOBAL_CITIES } from './data/globalCities'
import { DAILY_CITIES } from './data/dailyCities'
import { ISLAND_NAMES } from './utils/islands'
import { buildShareText } from './utils/dailyChallenge'
import { buildDirectionalHint } from './utils/geo'
import { getGuessCoords } from './utils/guessCoords'
import { DIFFICULTY_CONFIG, DIFFICULTY_SCORE_MULTIPLIER, getDifficulties, getDifficultyDesc } from './utils/difficultyConfig'
import { AIRPORT_SUGGESTIONS, loadWorldAirportSuggestions } from './utils/airports'
import { ROUND_DURATION, WRONG_GUESS_PENALTY_SECONDS } from './utils/scoring'

// Airports is intentionally excluded from DAILY_CITIES (data/dailyCities.ts) — it never
// joins the Daily Challenge pool. Its autocomplete searches IATA code, then
// town, then airport name, then country (see suggestionMatching.ts), over
// about 4,000 airports, loaded when the mode is picked (utils/worldAirports.ts);
// the smaller AIRPORT_SUGGESTIONS stands in until then.

// Autocomplete pool per mode. A Record keyed by GameMode (rather than a
// ternary chain) makes TypeScript flag any new mode that lacks a pool. These
// are module-level so each pool's identity is stable across renders, which
// keeps the memoized CityGuessInput from re-rendering on every timer tick.
const SUGGESTION_POOLS: Record<GameMode, SuggestionPool> = {
  daily: DAILY_CITIES,
  us: US_CITIES,
  global: GLOBAL_CITIES,
  islands: ISLAND_NAMES,
  airports: AIRPORT_SUGGESTIONS,
}

// Guess-input placeholder per mode (the e2e tests find the input by /Type a/).
const INPUT_PLACEHOLDERS: Record<GameMode, string> = {
  daily: 'Type a city name…',
  us: 'Type a city name…',
  global: 'Type a city name…',
  islands: 'Type an island name…',
  airports: 'Type an airport, city or code…',
}

// Owner's diagnostic tool: add ?debug to the URL to surface map errors on
// screen and show MapReveal's debug readout. Read once — never on for players.
const DEBUG_ENABLED = new URLSearchParams(window.location.search).has('debug')

type TitleMode = 'idle' | 'difficulty' | 'hiding' | 'gone'

// Single source of truth for available modes — add a new entry here (plus
// its GameMode union member in mapboxUtils.ts and its data source) and it
// shows up in the toggle automatically, no other list to keep in sync.
// Object key order drives the toggle's render order, so 'daily' is listed
// first to satisfy "Daily Challenge is the first option."
const MODE_CONFIG: Record<GameMode, { label: string }> = {
  daily: { label: 'Daily Challenge' },
  us: { label: 'US Cities' },
  global: { label: 'Global' },
  islands: { label: 'Islands' },
  airports: { label: 'Airports' },
}
const MODES = Object.keys(MODE_CONFIG) as GameMode[]

// A revealed place hint or a wrong guess's direction hint appears as a
// "received" text-message bubble (rounded, with the bottom-left corner squared
// off as the tail), stacked above the guess row.
const hintBubbleStyle: React.CSSProperties = {
  maxWidth: 340,
  alignSelf: 'flex-start',
  // Semi-transparent + backdrop blur (like the other HUD panels) — this also
  // promotes the bubble to a compositing layer so it paints ABOVE the Mapbox
  // WebGL canvas; a plain opaque div renders under it.
  background: 'rgba(58,58,60,0.82)',
  backdropFilter: 'blur(6px)',
  WebkitBackdropFilter: 'blur(6px)',
  color: '#f5f5f5',
  fontSize: 14,
  lineHeight: 1.35,
  padding: '0.5rem 0.85rem',
  borderRadius: 18,
  borderBottomLeftRadius: 5,
  boxShadow: '0 1px 3px rgba(0,0,0,0.45)',
}

const hintButtonStyle = (disabled: boolean): React.CSSProperties => ({
  flex: '0 0 auto',
  padding: '0.5rem 0.85rem',
  fontSize: 13,
  fontWeight: 700,
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,0.25)',
  background: disabled ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.14)',
  color: disabled ? '#666' : '#fff',
  cursor: disabled ? 'default' : 'pointer',
  whiteSpace: 'nowrap',
})

// One bubble of the round's thread: a revealed place hint, or the distance and
// direction of a wrong guess.
type ThreadEntry = { kind: 'hint' | 'direction'; text: string }

// The bubble for a wrong guess. A guessed name with no known coords (shouldn't
// happen — every autocomplete pool carries coords) gets none, just the
// existing shake-only feedback.
function directionEntries(cityName: string, target: City): ThreadEntry[] {
  const coords = getGuessCoords(cityName)
  return coords ? [{ kind: 'direction', text: buildDirectionalHint(coords, target, cityName) }] : []
}

function App({ onGameActiveChange, onNavigate }: {
  onGameActiveChange?: (active: boolean) => void
  onNavigate: (path: string) => void
}) {
  const { state, startGame, startTimer, pauseTimer, selectDifficulty, startDailyChallenge, submitGuess, nextRound, dailyStatus, isNewHighScore } = useGameState()
  const activeCity = state.cities[state.activeCityIndex]
  // The bar tracks the score clock, so it drops on each penalized wrong guess
  // while the zoom (MapReveal) keeps running on true time.
  const penaltySeconds = state.wrongGuesses * WRONG_GUESS_PENALTY_SECONDS
  const timeLeft = Math.max(0, ROUND_DURATION - state.elapsedSeconds - penaltySeconds)
  const timerPct = Math.max(0, (timeLeft / ROUND_DURATION) * 100)
  const barColor = timerPct > 66 ? '#22c55e' : timerPct > 33 ? '#f59e0b' : '#dc2626'

  const [titleMode, setTitleMode] = useState<TitleMode>('idle')

  // Controls the difficulty-selection screen's mode toggle only. The
  // authoritative mode for the running game is state.mode, set by
  // useGameState once selectDifficulty/startDailyChallenge is called.
  const [selectedMode, setSelectedMode] = useState<GameMode>('us')
  const difficultyTiers = getDifficulties(selectedMode)

  // Airports' full guess list, fetched once the mode is picked. Set once, so
  // the pool's identity stays stable for the memoized CityGuessInput.
  const [airportPool, setAirportPool] = useState<SuggestionPool>(AIRPORT_SUGGESTIONS)
  const wantAirports = selectedMode === 'airports' || state.mode === 'airports'
  useEffect(() => {
    if (!wantAirports) return
    let live = true
    // On failure the smaller built-in list stays; the next pick retries.
    loadWorldAirportSuggestions().then(pool => { if (live) setAirportPool(pool) }, () => {})
    return () => { live = false }
  }, [wantAirports])

  // This round's hint bubbles, oldest first: place hints (islands, airports) and
  // one distance/direction hint per wrong guess (all modes), e.g. "2,445 mi ⬅️
  // away from Los Angeles", so the player can see how they're converging. One
  // list, so whichever was added last is at the bottom. Purely presentational,
  // so it lives here rather than in GameState; reset at each round start below.
  const [thread, setThread] = useState<ThreadEntry[]>([])
  const hintsShown = thread.filter(e => e.kind === 'hint').length

  // The thread scrolls when it outgrows its cap. Its outer element is
  // column-reverse, where 0 is the bottom: go back there for each new entry,
  // in case the player had scrolled up.
  const threadRef = useRef<HTMLDivElement>(null)
  // While the map has a card or notice up the thread is taken away, or on a
  // short screen it would lie over the Retry button.
  const [mapCovered, setMapCovered] = useState(false)
  useLayoutEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = 0
  }, [thread, mapCovered])
  useVisibleHeight()

  // Shared by the daily game-over screen and the pre-game recap card.
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const handleCopyResult = useCallback(async () => {
    if (!dailyStatus.record) return
    const text = buildShareText(dailyStatus.record.dateKey, dailyStatus.record, dailyStatus.streak)
    let ok = true
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      ok = false
    }
    // Re-click restarts the 1.5s label reset instead of stacking timeouts.
    clearTimeout(copyTimeoutRef.current)
    setCopied(ok)
    setCopyFailed(!ok)
    copyTimeoutRef.current = setTimeout(() => { setCopied(false); setCopyFailed(false) }, 1500)
  }, [dailyStatus.record, dailyStatus.streak])
  useEffect(() => () => clearTimeout(copyTimeoutRef.current), [])

  // Title stays visible (shrunk above the difficulty picker) until the game
  // actually starts, at which point it animates up and away.
  useEffect(() => {
    if (state.phase === 'idle') {
      setTitleMode('idle')
    } else if (state.phase === 'selectingDifficulty') {
      setTitleMode('difficulty')
    } else {
      setTitleMode(prev => (prev === 'gone' ? 'gone' : 'hiding'))
    }
  }, [state.phase])

  useEffect(() => {
    if (titleMode !== 'hiding') return
    // Only from 'hiding': leaving the game just as this comes due must not take
    // the menu away with it.
    const t = setTimeout(() => setTitleMode(m => (m === 'hiding' ? 'gone' : m)), 750)
    return () => clearTimeout(t)
  }, [titleMode])

  // The map is a single persistent instance, so we can't key a remount off
  // the active city (the same city can recur across separate games). Instead
  // bump roundToken every time we transition INTO 'playing' — that uniquely
  // identifies each round start for MapReveal's snap+animate effect.
  const [roundToken, setRoundToken] = useState(0)
  const prevPhaseRef = useRef(state.phase)
  useEffect(() => {
    if (state.phase === 'playing' && prevPhaseRef.current !== 'playing') {
      setRoundToken(t => t + 1)
      // A fresh thread. A resumed Daily round already has wrong guesses, whose
      // hints come back; a new round has none.
      setThread(state.wrongGuessNames.flatMap(name => directionEntries(name, activeCity)))
    }
    prevPhaseRef.current = state.phase
  }, [state.phase, state.wrongGuessNames, activeCity])

  // Wraps submitGuess to derive the directional hint on a wrong guess. Safe to
  // read activeCity from the closure: a wrong guess never changes the active
  // city (at most the wrong-guess count), so the captured value is still the
  // current round's target.
  const handleGuess = useCallback((cityName: string): boolean => {
    const correct = submitGuess(cityName)
    if (!correct && activeCity) {
      setThread(prev => [...prev, ...directionEntries(cityName, activeCity)])
    }
    return correct
  }, [submitGuess, activeCity])

  const revealHint = () => setThread(prev => {
    const text = activeCity?.hints?.[prev.filter(e => e.kind === 'hint').length]
    return text ? [...prev, { kind: 'hint', text }] : prev
  })

  // The Next Round button never receives focus (the guess input it replaces
  // is unmounted), so Enter alone wouldn't trigger it without this listener.
  useEffect(() => {
    if (state.phase !== 'roundResult') return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.defaultPrevented) return
      // Leave Enter to whatever owns it: form fields and focused buttons
      // (the sign-in popup's email box, menu items) and open dialogs/menus.
      // Plain Enter with focus on the page body still advances.
      const target = e.target instanceof Element ? e.target : null
      if (target?.closest('input, textarea, select, button, [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="menu"]')) return
      e.preventDefault()
      nextRound()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [state.phase, nextRound])

  // Owner diagnostics (?debug only) — surfaces map/round errors on screen so a
  // stuck round can be reported with an actual message. Without the param the
  // errors are ignored here and no debug UI appears.
  const [mapError, setMapError] = useState<string | null>(null)

  // Tells Root a round is in progress so it can hide the account menu's blog
  // link (navigating to the blog unmounts App and loses the game).
  const gameActive = state.phase === 'playing' || state.phase === 'roundResult'
  useEffect(() => { onGameActiveChange?.(gameActive) }, [gameActive, onGameActiveChange])

  // The menu shows today's results in place of Play once the Daily is done.
  const showRecap = titleMode === 'difficulty' && selectedMode === 'daily' && dailyStatus.completed && !!dailyStatus.record

  const showMap = state.phase === 'playing' || state.phase === 'roundResult' || state.phase === 'gameOver'
  const showTopBar = state.phase === 'playing' || state.phase === 'roundResult'
  const lastScore = state.roundScores[state.roundScores.length - 1]
  const lastElapsed = state.roundElapsedTimes[state.roundElapsedTimes.length - 1] ?? 0

  return (
    <div style={{
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      width: '100vw',
      height: '100dvh',
      overflow: 'hidden',
      background: '#111',
    }}>

      {/* Full-screen satellite map — single persistent instance for the whole session */}
      <div style={{
        position: 'absolute',
        inset: 0,
        opacity: showMap ? 1 : 0,
        transition: 'opacity 0.3s',
        pointerEvents: 'none',
      }}>
        <MapReveal
          city={activeCity}
          nextCity={state.cities[state.activeCityIndex + 1]}
          roundToken={roundToken}
          duration={ROUND_DURATION * 1000}
          startElapsed={state.roundStartElapsed}
          playing={state.phase === 'playing'}
          onRoundStart={startTimer}
          onRoundPause={pauseTimer}
          onCoverChange={setMapCovered}
          onError={DEBUG_ENABLED ? setMapError : undefined}
          debug={DEBUG_ENABLED}
        />
      </div>

      {/* Exit — returns to the difficulty/mode selection screen. selectedMode
          is untouched by startGame(), so the mode toggle there still reflects
          whichever mode this game was playing. */}
      {showTopBar && (
        <button
          onClick={startGame}
          aria-label="Exit to menu"
          style={{
            position: 'absolute',
            top: '1rem',
            left: '1rem',
            width: 36,
            height: 36,
            fontSize: 18,
            lineHeight: '36px',
            textAlign: 'center',
            padding: 0,
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            border: '1px solid rgba(255,255,255,0.2)',
            borderRadius: 12,
            color: '#fff',
            cursor: 'pointer',
            zIndex: 10,
          }}
        >
          ×
        </button>
      )}

      {DEBUG_ENABLED && mapError && (
        <div style={{
          position: 'absolute',
          top: 8,
          left: 8,
          maxWidth: 480,
          fontSize: 12,
          fontFamily: 'monospace',
          color: '#fff',
          background: 'rgba(220,38,38,0.9)',
          padding: '6px 10px',
          borderRadius: 6,
          zIndex: 1000,
        }}>
          {mapError}
        </div>
      )}

      {/* Title + difficulty picker — title shrinks and moves above the
          difficulty options, then slides up and fades once the game starts */}
      {titleMode !== 'gone' && (
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          // Scrollable on short screens; vertical centring comes from auto
          // margins on the first/last child (justify-content would clip the
          // top of content taller than the screen, e.g. the Daily recap).
          overflowY: 'auto',
          gap: titleMode === 'difficulty' ? '2.5rem' : '2rem',
          transform: titleMode === 'hiding' ? 'translateY(-100px)' : 'translateY(0)',
          opacity: titleMode === 'hiding' ? 0 : 1,
          transition: 'transform 0.75s ease-in, opacity 0.75s ease-in',
          pointerEvents: titleMode === 'hiding' ? 'none' : 'auto',
        }}>
          <h1 className={showRecap ? 'menu-title above-results' : 'menu-title'} style={{
            fontSize: titleMode === 'difficulty' ? '2.5rem' : '5rem',
            fontWeight: 800,
            color: '#fff',
            flex: '0 0 auto',
            letterSpacing: '-0.03em',
            textShadow: '0 2px 24px rgba(0,0,0,0.6)',
            transition: 'font-size 0.5s ease',
          }}>
            SatGueser
          </h1>

          {titleMode === 'idle' && (
            <>
              <button
                onClick={startGame}
                style={{ ...primaryButtonLargeStyle, flex: '0 0 auto' }}
              >
                Start Game
              </button>
              <HowToPlay onNavigate={onNavigate} />
            </>
          )}

          {titleMode === 'difficulty' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2rem', marginBottom: 'auto', flex: '0 0 auto' }}>
              <div style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'center',
                gap: '0.25rem',
                rowGap: 4,
                maxWidth: 'calc(100vw - 2rem)',
                boxSizing: 'border-box',
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.12)',
                padding: 4,
                // Caps to a full pill on one row; a rounded rect once it wraps.
                borderRadius: 22,
              }}>
                {MODES.map(m => (
                  <button
                    key={m}
                    onClick={() => setSelectedMode(m)}
                    style={{
                      padding: '0.35rem 1rem',
                      fontSize: 12,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      whiteSpace: 'nowrap',
                      borderRadius: 999,
                      border: 'none',
                      cursor: 'pointer',
                      background: selectedMode === m ? '#fff' : 'transparent',
                      color: selectedMode === m ? '#111' : '#aaa',
                      transition: 'background 0.15s, color 0.15s',
                    }}
                  >
                    {MODE_CONFIG[m].label}
                  </button>
                ))}
              </div>

              {selectedMode === 'daily' ? (
                dailyStatus.completed && dailyStatus.record ? (
                  <div className="daily-results">
                    <DailyRecapCard
                      record={dailyStatus.record}
                      streak={dailyStatus.streak}
                      onCopy={handleCopyResult}
                      copied={copied}
                      copyFailed={copyFailed}
                    />
                    <DailyLeaderboard dateKey={dailyStatus.record.dateKey} />
                  </div>
                ) : (
                  <button
                    onClick={startDailyChallenge}
                    style={primaryButtonLargeStyle}
                  >
                    {dailyStatus.resumeRound ? (
                      <>
                        Resume Daily Challenge
                        <span style={{ display: 'block', fontSize: 13, fontWeight: 500, opacity: 0.7 }}>
                          Round {dailyStatus.resumeRound} of {ROUNDS_PER_GAME}
                        </span>
                      </>
                    ) : 'Play Daily Challenge'}
                  </button>
                )
              ) : (
                <>
                  <p style={{
                    margin: 0,
                    color: '#888',
                    fontSize: 12,
                    fontWeight: 600,
                    textTransform: 'uppercase',
                    letterSpacing: '0.12em',
                  }}>
                    Select Difficulty
                  </p>

                  <div style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'center',
                    gap: 'clamp(0.5rem, 3vw, 1rem)',
                    // Two tiles per row: 2+1 for three tiers, 2x2 for four.
                    width: '100%',
                    maxWidth: 'min(400px, 100vw)',
                    padding: '0 1rem',
                    boxSizing: 'border-box',
                  }}>
                    {difficultyTiers.map(d => {
                      const cfg = DIFFICULTY_CONFIG[d]
                      return (
                        <button
                          key={d}
                          onClick={() => selectDifficulty(d, selectedMode)}
                          style={{
                            padding: 'clamp(1rem, 4vw, 1.5rem) clamp(1rem, 5vw, 2rem)',
                            width: 'calc(50% - clamp(0.25rem, 1.5vw, 0.5rem))',
                            boxSizing: 'border-box',
                            background: cfg.bg,
                            border: `1px solid ${cfg.border}`,
                            borderRadius: 14,
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '0.4rem',
                            transition: 'background 0.15s',
                          }}
                        >
                          <span style={{ fontSize: '1.1rem', fontWeight: 700, color: cfg.accent }}>
                            {cfg.label}
                          </span>
                          <span style={{ fontSize: 12, color: '#888', fontWeight: 400 }}>
                            {getDifficultyDesc(d, selectedMode)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Top bar row — a fixed-size flex child (not position:absolute) so it
          stays in normal flow above the compressible map row below. This is
          what keeps it on-screen when the iOS keyboard shrinks the viewport,
          instead of the browser scrolling the whole page to chase the input. */}
      <div style={{
        flex: '0 0 auto',
        display: 'flex',
        justifyContent: 'center',
        // On phones (< 600px) the bar is nearly full width and would sit under
        // the absolute × exit button (top 1rem + 36px), so drop it below the
        // button. The clamp is a media-query-free switch: (600px - 100vw) is
        // hugely positive on narrow screens (-> 3.5rem) and negative on wide
        // ones (-> the usual 1.25rem), leaving desktop unchanged.
        paddingTop: showTopBar ? 'clamp(1.25rem, calc((600px - 100vw) * 1000), 3.5rem)' : 0,
        pointerEvents: 'none',
      }}>
        {showTopBar && (
          <div style={{
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(6px)',
            WebkitBackdropFilter: 'blur(6px)',
            borderRadius: 12,
            padding: '0.6rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            maxWidth: 'calc(100vw - 2rem)',
            color: '#fff',
            pointerEvents: 'auto',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap' }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>Round {state.round}/{ROUNDS_PER_GAME}</span>
              {state.difficulty && <DifficultyBadge difficulty={state.difficulty} size="sm" />}
            </div>

            <div style={{ width: 'min(220px, 30vw)', height: 8, background: 'rgba(255,255,255,0.2)', borderRadius: 4, overflow: 'hidden' }}>
              <div data-testid="timer-fill" style={{
                width: `${timerPct}%`,
                height: '100%',
                background: barColor,
                borderRadius: 4,
                transition: 'width 0.2s linear, background-color 0.5s ease',
              }} />
            </div>

            <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap' }}>
              Score: {state.totalScore}
            </span>
          </div>
        )}
      </div>

      {/* Map row — reserves the space between the top and bottom bars. The
          actual satellite imagery is the fixed full-bleed layer above; this
          spacer is what makes flex:1 absorb the keyboard's height reduction
          instead of the top/bottom bars getting squeezed or pushed off-screen. */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', pointerEvents: 'none' }} />

      {/* Bottom bar row — guess input (playing only), same fixed-size flex
          treatment as the top bar row above. The padding is the strip that
          Mapbox's logo and attribution sit in (see index.css). */}
      <div style={{
        flex: '0 0 auto',
        display: 'flex',
        justifyContent: 'center',
        paddingBottom: state.phase === 'playing' ? '2rem' : 0,
        pointerEvents: 'none',
      }}>
        {state.phase === 'playing' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', pointerEvents: 'auto', maxWidth: '92vw' }}>
            {/* The round's hints as one text thread. column-reverse around a
                single inner column keeps the newest (bottom) end in view when
                the cap shrinks (keyboard opening) or a resumed round restores
                several at once. */}
            {thread.length > 0 && (
              <div ref={threadRef} style={{
                // Not visibility: hidden — the empty space would still take
                // clicks.
                display: mapCovered ? 'none' : 'flex',
                flexDirection: 'column-reverse',
                overflowY: 'auto',
                maxHeight: 'calc(var(--visible-height, 100dvh) * 0.35)',
              }}>
                <div style={{ flex: '0 0 auto', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {thread.map((entry, i) => (
                    <div key={i} data-testid={entry.kind === 'hint' ? 'place-hint' : 'direction-hint'} style={hintBubbleStyle}>
                      {entry.text}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              background: 'rgba(0,0,0,0.6)',
              backdropFilter: 'blur(6px)',
              WebkitBackdropFilter: 'blur(6px)',
              borderRadius: 12,
              padding: '0.75rem 1.25rem',
            }}>
              <CityGuessInput
                onSubmit={handleGuess}
                citySuggestions={state.mode === 'airports' ? airportPool : SUGGESTION_POOLS[state.mode ?? 'us']}
                placeholder={INPUT_PLACEHOLDERS[state.mode ?? 'us']}
              />
              {activeCity?.hints && activeCity.hints.length > 0 && (
                <button
                  onClick={revealHint}
                  disabled={hintsShown >= activeCity.hints.length}
                  style={hintButtonStyle(hintsShown >= activeCity.hints.length)}
                  aria-label="Reveal a hint"
                >
                  Hint {hintsShown}/{activeCity.hints.length}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Round result card */}
      {state.phase === 'roundResult' && activeCity && (
        // Scrollable on short screens; the card centres via margin: 'auto'
        // (flex centring would clip the top of a card taller than the screen).
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          overflowY: 'auto',
          background: 'rgba(0,0,0,0.45)',
        }}>
          <div style={{
            background: 'rgba(10,10,10,0.85)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            borderRadius: 20,
            padding: '2rem 2.75rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.6rem',
            // Content-box sizing, as before: at least 300px of content on
            // desktop, capped on phones so content + 2 × 2.75rem padding stays
            // inside a 1rem screen margin.
            minWidth: 'min(300px, calc(100vw - 7.5rem))',
            maxWidth: 'calc(100vw - 7.5rem)',
            margin: 'auto',
            textAlign: 'center',
          }}>
            <span style={{
              fontSize: 12,
              fontWeight: 700,
              color: lastScore === 0 ? '#f87171' : '#4ade80',
              textTransform: 'uppercase',
              letterSpacing: '0.12em',
            }}>
              {lastScore === 0 ? "Time's Up" : 'Correct!'}
            </span>
            <p style={{ margin: 0, fontSize: '2rem', fontWeight: 800, color: '#fff', letterSpacing: '-0.02em' }}>
              {activeCity.displayName}
            </p>
            {lastScore > 0 && (
              <p style={{ margin: 0, fontSize: 14, color: '#aaa' }}>{lastElapsed.toFixed(1)}s</p>
            )}
            <p style={{ margin: '0.25rem 0 0.75rem', fontSize: '1.75rem', fontWeight: 700, color: lastScore === 0 ? '#f87171' : '#4ade80' }}>
              {lastScore === 0 ? '0' : `+${lastScore}`} pts
              {lastScore > 0 && DIFFICULTY_SCORE_MULTIPLIER[activeCity.difficulty] > 1 && (
                <span style={{ fontSize: '1rem', fontWeight: 600, color: '#888', marginLeft: '0.4rem' }}>
                  ×{DIFFICULTY_SCORE_MULTIPLIER[activeCity.difficulty]}
                </span>
              )}
            </p>
            <button onClick={nextRound} style={secondaryButtonStyle}>
              {state.round >= ROUNDS_PER_GAME ? 'Summary' : 'Next Round →'}
            </button>
          </div>
        </div>
      )}

      {/* Game over overlay */}
      {state.phase === 'gameOver' && (
        // Scrollable on short screens; the content centres via margin: 'auto'
        // (flex centring would clip the top of content taller than the screen).
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          overflowY: 'auto',
          background: 'rgba(0,0,0,0.75)',
        }}>
          {/* The card, with the leaderboard beside or below it after a Daily. */}
          <div className={state.mode === 'daily' ? 'daily-results' : undefined} style={state.mode === 'daily' ? undefined : { margin: 'auto' }}>
            <div className="results-card" style={{
              background: 'rgba(10,10,10,0.9)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
              alignItems: 'center',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700, color: '#fff' }}>
                  {state.mode === 'daily' ? 'Daily Challenge Complete' : 'Game Over'}
                </h2>
                {state.difficulty && <DifficultyBadge difficulty={state.difficulty} size="md" />}
              </div>

              {/* New personal best for this mode+difficulty (all modes). */}
              {isNewHighScore && (
                <div style={{
                  alignSelf: 'stretch',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  padding: '0.5rem 1rem',
                  borderRadius: 10,
                  background: 'linear-gradient(90deg, rgba(59,130,246,0.22), rgba(37,99,235,0.34))',
                  border: '1px solid rgba(96,165,250,0.6)',
                  color: '#dbeafe',
                  fontWeight: 800,
                  fontSize: 15,
                  letterSpacing: '0.02em',
                }}>
                  <span style={{ fontSize: 20 }} aria-hidden="true">🏅</span>
                  New High Score!
                </div>
              )}

              {/* Per-round breakdown. Daily mixes tiers, so it labels each round's
                  difficulty; other modes are a single tier and omit it. */}
              <ScoreBreakdown
                rows={state.cities.map((city, i) => ({
                  key: city.name,
                  displayName: city.displayName,
                  difficulty: city.difficulty,
                  elapsedSeconds: state.roundElapsedTimes[i],
                  wrongGuesses: state.roundWrongGuesses[i] ?? 0,
                  score: state.roundScores[i] ?? 0,
                }))}
                showDifficulty={state.mode === 'daily'}
                showMultiplier
                scoreMinWidth={state.mode === 'daily' ? 84 : 52}
              />

              {/* Total */}
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.25rem' }}>
                <span style={{ color: '#888', fontSize: 13 }}>Total</span>
                <span style={{ color: '#fff', fontSize: '2rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
                  {state.totalScore}
                </span>
                <span style={{ color: '#888', fontSize: 13 }}>pts</span>
              </div>

              {state.mode === 'daily' && dailyStatus.streak > 1 && (
                <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#f59e0b' }}>
                  🔥 {dailyStatus.streak}-day streak
                </p>
              )}

              {state.mode === 'daily' ? (
                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button onClick={handleCopyResult} style={secondaryButtonStyle}>
                    {copied ? 'Copied!' : copyFailed ? "Couldn't copy" : 'Copy Result'}
                  </button>
                  <button onClick={startGame} style={primaryButtonCompactStyle}>
                    Back to Menu
                  </button>
                </div>
              ) : (
                <button onClick={startGame} style={primaryButtonWideStyle}>
                  Play Again
                </button>
              )}
            </div>
            {state.mode === 'daily' && state.dailyDateKey && <DailyLeaderboard dateKey={state.dailyDateKey} />}
          </div>
        </div>
      )}
    </div>
  )
}

export default App
