import { useState, useRef, useCallback, useEffect } from 'react'
import citiesV2Json from '../Cities_v2.json'
import type { City, CityWithPoints, Difficulty, GameMode, Mode } from '../utils/mapboxUtils'
import { normalize } from '../utils/textUtils'
import { shuffle, resolveRoundCities } from '../utils/roundBuilding'
import { playableIslands } from '../utils/islands'
import { playableAirports } from '../utils/airports'
import { getEasternDateKey } from '../utils/easternDate'
import { buildDailyChallengeCities } from '../utils/dailyChallenge'
import { scoreRound, ROUND_DURATION, WRONG_GUESS_PENALTY_SECONDS } from '../utils/scoring'
import {
  getDailyChallengeStorage,
  getTodayStatus,
  recordCompletion,
  saveStreak,
  type DailyChallengeRecord,
} from '../utils/dailyChallengeStorage'
import { submitDailyRun } from '../lib/submitDaily'
import { submitGameResult } from '../lib/submitGameResult'
import { fetchServerHighScore } from '../lib/fetchHighScore'
import { recordHighScore, highScoreKey } from '../utils/highScores'

const allCities = citiesV2Json as CityWithPoints[]

export type { Difficulty }
export type GamePhase = 'idle' | 'selectingDifficulty' | 'playing' | 'roundResult' | 'gameOver'

export interface GameState {
  phase: GamePhase
  difficulty: Difficulty | null
  mode: GameMode | null
  round: number
  cities: City[]
  activeCityIndex: number
  roundScores: number[]
  roundElapsedTimes: number[]
  // Wrong guesses per finished round, and the running count for the current
  // one (each costs WRONG_GUESS_PENALTY_SECONDS on the score clock).
  roundWrongGuesses: number[]
  wrongGuesses: number
  totalScore: number
  // True time into the round — what the zoom runs on. The score clock is this
  // plus wrongGuesses * WRONG_GUESS_PENALTY_SECONDS.
  elapsedSeconds: number
  // Eastern-time date key captured once when a daily-challenge run starts,
  // so completion is stamped with the day that was actually played even if
  // the run happens to straddle the midnight-ET rollover.
  dailyDateKey: string | null
}

export const ROUNDS_PER_GAME = 5

const MAX_COUNTRY_RETRY = 30

function hasConsecutiveSameCountry(cities: CityWithPoints[]): boolean {
  for (let i = 1; i < cities.length; i++) {
    if (cities[i].country && cities[i - 1].country &&
        cities[i].country === cities[i - 1].country) {
      return true
    }
  }
  return false
}

function pickFromDifficulty(
  mode: Mode,
  difficulty: Difficulty,
  excludeNames: Set<string>
): CityWithPoints[] {
  // Islands draw from their own pool (data/islands.json via playableIslands);
  // Airports draw from theirs (data/airports.json via playableAirports);
  // every other mode draws from Cities_v2. Both share the mode+difficulty
  // filter and the dedupe/top-up/shuffle logic below.
  const source = mode === 'islands' ? playableIslands : mode === 'airports' ? playableAirports : allCities
  const fullPool = source.filter(
    c => c.mode === mode && c.difficulty === difficulty
  )
  let workingPool = fullPool.filter(c => !excludeNames.has(c.name))

  // If excluding last game's cities leaves too few to fill a game,
  // top back up from the excluded set rather than fail.
  if (workingPool.length < ROUNDS_PER_GAME) {
    const needed = ROUNDS_PER_GAME - workingPool.length
    const excludedCities = fullPool.filter(c => excludeNames.has(c.name))
    workingPool = [...workingPool, ...shuffle(excludedCities).slice(0, needed)]
  }

  let selection = shuffle(workingPool).slice(0, ROUNDS_PER_GAME)
  for (
    let attempt = 0;
    attempt < MAX_COUNTRY_RETRY && hasConsecutiveSameCountry(selection);
    attempt++
  ) {
    selection = shuffle(workingPool).slice(0, ROUNDS_PER_GAME)
  }
  return selection
}

// Whether a typed/picked name matches the active city's answer. Shared by
// submitGuess's pre-check and its state updater so both always agree.
function isCorrectGuess(cityName: string, city: City): boolean {
  return normalize(cityName) === normalize(city.displayName)
}

// Per-round results in the shape both the daily-completion effect and the
// game-result effect persist/submit.
function buildRoundResults(
  cities: City[],
  roundScores: number[],
  roundElapsedTimes: number[],
  roundWrongGuesses: number[]
) {
  return cities.map((c, i) => ({
    cityName: c.name,
    displayName: c.displayName,
    difficulty: c.difficulty,
    score: roundScores[i] ?? 0,
    // A missing time must not read as an instant guess: default to a timeout.
    elapsedSeconds: roundElapsedTimes[i] ?? ROUND_DURATION,
    wrongGuesses: roundWrongGuesses[i] ?? 0,
  }))
}

// Ends the current round as a 0-point timeout. elapsedSeconds is the true time
// (kept for the scorecard); the round may have ended early on penalties.
function timedOut(s: GameState, trueElapsed: number): GameState {
  return {
    ...s,
    phase: 'roundResult',
    roundScores: [...s.roundScores, 0],
    roundElapsedTimes: [...s.roundElapsedTimes, trueElapsed],
    roundWrongGuesses: [...s.roundWrongGuesses, s.wrongGuesses],
    elapsedSeconds: trueElapsed,
  }
}

const INITIAL_STATE: GameState = {
  phase: 'idle',
  difficulty: null,
  mode: null,
  round: 0,
  cities: [],
  activeCityIndex: 0,
  roundScores: [],
  roundElapsedTimes: [],
  roundWrongGuesses: [],
  wrongGuesses: 0,
  totalScore: 0,
  elapsedSeconds: 0,
  dailyDateKey: null,
}

export interface DailyStatus {
  completed: boolean
  record?: DailyChallengeRecord
  streak: number
}

// Re-reads today's Daily status from localStorage for the *current* Eastern
// date. getTodayStatus compares the saved record's dateKey to the key passed
// in, so "completed" only ever means completed today.
function readDailyStatus(): DailyStatus {
  const { completed, record } = getTodayStatus(getEasternDateKey())
  return { completed, record, streak: getDailyChallengeStorage().streak }
}

export function useGameState() {
  const [state, setState] = useState<GameState>(INITIAL_STATE)
  // Latest committed state, so submitGuess can decide its return value up front
  // instead of relying on a setState updater having run synchronously (React
  // only does that when the fiber has no pending work).
  const stateRef = useRef(state)
  stateRef.current = state
  const timerStartRef = useRef<number | null>(null)
  const intervalRef = useRef<number>(0)
  // True from the moment a round enters 'playing' until its clock starts (or
  // the round ends / the player leaves). startTimer is called by MapReveal
  // after a settle delay, so without this a late or duplicate call could start
  // the clock during a result/menu screen or inside the next round.
  const clockArmedRef = useRef(false)
  // Mirrors state.wrongGuesses for the timer interval, which can't see state.
  // Reset at round boundaries (not in startTimer), so a wrong guess made in
  // the moment before the clock starts still counts once it does.
  const wrongGuessesRef = useRef(0)
  // Tracks each mode+difficulty combo's last game's cities separately, so
  // switching modes/tiers doesn't cross-contaminate exclusions.
  const lastGameCitiesRef = useRef<Record<string, Set<string>>>({})
  // Guards the US/Global/Islands/Airports result insert so a re-render (or
  // StrictMode's double-invoked effects) can't record the same finished game
  // twice. game_results has no unique constraint, so this dedup must live
  // here; it's reset when a new non-daily game starts (selectDifficulty).
  const gameResultSubmittedRef = useRef(false)
  // Whether the just-finished game set a new personal best (per mode+difficulty),
  // for the game-over "new high score" banner. Set once on gameOver, guarded by
  // highScoreCheckedRef against StrictMode's double-invoked effects (recordHighScore
  // both reads and writes, so it must run exactly once); reset when a game starts.
  const [isNewHighScore, setIsNewHighScore] = useState(false)
  const highScoreCheckedRef = useRef(false)
  // Signed-in players' true best lives in Supabase, not localStorage (which
  // goes stale the moment they play on a second device). Kicked off at game
  // start — well before gameOver, and before this game's own row is written —
  // so by the time it's awaited it both has an answer and can't race with
  // this game's own submitGameResult/submitDailyRun insert. Resolves to null
  // for guests, an unconfigured backend, or a failed fetch, in which case the
  // high-score effect below falls back to the localStorage record.
  const serverHighScorePromiseRef = useRef<Promise<number | null>>(Promise.resolve(null))

  // Read at mount, then refreshed whenever the menu opens, the tab becomes
  // visible again, or a Daily start is refused (see readDailyStatus) — so a tab
  // left open overnight, or a Daily finished in another tab, doesn't go stale.
  const [dailyStatus, setDailyStatus] = useState<DailyStatus>(readDailyStatus)

  // Stops the round clock and forgets its start. Called on every transition
  // and wherever a round ends. It also disarms the clock; code that starts a
  // new round re-arms it afterwards.
  const stopClock = useCallback(() => {
    clearInterval(intervalRef.current)
    timerStartRef.current = null
    clockArmedRef.current = false
  }, [])

  // Called by MapReveal once the map has settled. Only starts a clock the
  // current round is waiting for: armed, and the latest state still 'playing'.
  const startTimer = useCallback(() => {
    if (!clockArmedRef.current || stateRef.current.phase !== 'playing') return
    // Armed once: a duplicate onRoundStart is now a no-op.
    clockArmedRef.current = false
    clearInterval(intervalRef.current)
    const startedAt = Date.now()
    timerStartRef.current = startedAt

    intervalRef.current = window.setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000
      const penalized = elapsed + wrongGuessesRef.current * WRONG_GUESS_PENALTY_SECONDS

      if (penalized >= ROUND_DURATION) {
        stopClock()
        const trueElapsed = Math.min(elapsed, ROUND_DURATION)
        setState(s => s.phase === 'playing' ? timedOut(s, trueElapsed) : s)
      } else {
        setState(s => s.phase === 'playing' ? { ...s, elapsedSeconds: elapsed } : s)
      }
    }, 200)
  }, [stopClock])

  // Resets state and shows the difficulty selection screen.
  // Called both on first "Start Game" and on "Play Again".
  const startGame = useCallback(() => {
    stopClock()
    wrongGuessesRef.current = 0
    setDailyStatus(readDailyStatus())
    setState({ ...INITIAL_STATE, phase: 'selectingDifficulty' })
  }, [stopClock])

  // Called when the player picks a difficulty tile — begins the actual game.
  const selectDifficulty = useCallback((difficulty: Difficulty, mode: Mode = 'us') => {
    stopClock()
    clockArmedRef.current = true
    wrongGuessesRef.current = 0
    gameResultSubmittedRef.current = false
    highScoreCheckedRef.current = false
    setIsNewHighScore(false)
    serverHighScorePromiseRef.current = fetchServerHighScore(mode, difficulty)
    const key = `${mode}-${difficulty}`
    const excludeNames = lastGameCitiesRef.current[key] ?? new Set<string>()
    const pickedCities = pickFromDifficulty(mode, difficulty, excludeNames)
    lastGameCitiesRef.current[key] = new Set(pickedCities.map(c => c.name))
    const cities = resolveRoundCities(pickedCities)
    setState({
      ...INITIAL_STATE,
      phase: 'playing',
      difficulty,
      mode,
      round: 1,
      cities,
    })
  }, [stopClock])

  // Called when the player picks the Daily Challenge option. No difficulty
  // choice — the day's fixed 5-city set is deterministic per Eastern date.
  // Defensively re-checks completion (the UI already gates this via
  // dailyStatus, this is belt-and-suspenders) so it can't be double-started.
  const startDailyChallenge = useCallback(() => {
    const todayKey = getEasternDateKey()
    if (getTodayStatus(todayKey).completed) {
      // The UI offered Play from a stale status (tab open past midnight is the
      // other direction; this one is a Daily finished in another tab). Resync
      // so the screen shows what's true instead of Play silently doing nothing.
      setDailyStatus(readDailyStatus())
      return
    }

    stopClock()
    clockArmedRef.current = true
    wrongGuessesRef.current = 0
    highScoreCheckedRef.current = false
    setIsNewHighScore(false)
    serverHighScorePromiseRef.current = fetchServerHighScore('daily', null)
    const cities = buildDailyChallengeCities(allCities, todayKey)
    setState({
      ...INITIAL_STATE,
      phase: 'playing',
      difficulty: null,
      mode: 'daily',
      round: 1,
      cities,
      dailyDateKey: todayKey,
    })
  }, [stopClock])

  const submitGuess = useCallback((cityName: string): boolean => {
    // Before the clock starts (MapReveal's settle delay / first map load) the
    // round is at 0s — otherwise one quick wrong guess would count as a full
    // 30s plus penalty and end the round on the spot.
    const elapsed = timerStartRef.current !== null
      ? (Date.now() - timerStartRef.current) / 1000
      : 0

    // Decide the return value before setState: true only for a correct guess on
    // a live round that still scores > 0 (a correct guess after the score clock
    // ran out is finished as a timeout below and returns false). The updater
    // re-checks with the same helper and remains the source of truth for the
    // state transition.
    const cur = stateRef.current
    let wasCorrect = false
    if (cur.phase === 'playing') {
      const curCity = cur.cities[cur.activeCityIndex]
      if (isCorrectGuess(cityName, curCity)) {
        wasCorrect = scoreRound(Math.min(elapsed, ROUND_DURATION), curCity.difficulty, cur.wrongGuesses) > 0
      }
    }

    setState(s => {
      if (s.phase !== 'playing') return s
      const active = s.cities[s.activeCityIndex]

      const clampedElapsed = Math.min(elapsed, ROUND_DURATION)

      if (!isCorrectGuess(cityName, active)) {
        const wrongGuesses = s.wrongGuesses + 1
        wrongGuessesRef.current = wrongGuesses
        // Penalties alone can run the score clock out before the zoom ends.
        if (elapsed + wrongGuesses * WRONG_GUESS_PENALTY_SECONDS >= ROUND_DURATION) {
          stopClock()
          return timedOut({ ...s, wrongGuesses }, clampedElapsed)
        }
        return { ...s, wrongGuesses }
      }

      // The round is over: stop the clock and disarm it, so a settle timeout
      // still pending (a correct guess before the clock started) can't start
      // it during the result screen.
      stopClock()

      // Same function the daily-submit server re-scores with. 0 means the
      // score clock had already run out (a guess landing between interval
      // ticks), so finish it as the timeout the server will also see.
      const score = scoreRound(clampedElapsed, active.difficulty, s.wrongGuesses)
      if (score === 0) return timedOut(s, clampedElapsed)

      const newTotal = s.totalScore + score
      return {
        ...s,
        phase: 'roundResult',
        roundScores: [...s.roundScores, score],
        roundElapsedTimes: [...s.roundElapsedTimes, clampedElapsed],
        roundWrongGuesses: [...s.roundWrongGuesses, s.wrongGuesses],
        totalScore: newTotal,
        elapsedSeconds: clampedElapsed,
      }
    })
    return wasCorrect
  }, [stopClock])

  const nextRound = useCallback(() => {
    setState(s => {
      if (s.phase !== 'roundResult') return s
      // Round boundary: reset the penalty mirror and make sure no clock is
      // left over. Done here, on the real transition, so a stray extra call
      // while a round is live can't wipe its wrong guesses or stop its clock.
      wrongGuessesRef.current = 0
      stopClock()
      if (s.round >= ROUNDS_PER_GAME) {
        return { ...s, phase: 'gameOver' }
      }
      // The next round waits for its own onRoundStart.
      clockArmedRef.current = true
      return {
        ...s,
        phase: 'playing',
        round: s.round + 1,
        activeCityIndex: s.activeCityIndex + 1,
        elapsedSeconds: 0,
        wrongGuesses: 0,
      }
    })
  }, [stopClock])

  useEffect(() => () => { clearInterval(intervalRef.current) }, [])

  // Coming back to the tab (possibly the next day, or after a Daily finished
  // elsewhere) refreshes the Daily status. Only on the menu screens: mid-game
  // the in-memory status is what the game-over screen shows, and a re-read
  // there could clobber it (e.g. if the local save failed).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const phase = stateRef.current.phase
      if (phase === 'idle' || phase === 'selectingDifficulty') setDailyStatus(readDailyStatus())
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // Persists a completed daily run exactly once, on the transition into
  // 'gameOver' for a mode==='daily' game. Kept as its own effect (rather
  // than folded into a setState updater, unlike the interval handling above)
  // so the localStorage write stays a clean side effect separate from state
  // transitions. recordCompletion is itself idempotent per day, so this is
  // safe even if the effect fires more than once for the same completion.
  useEffect(() => {
    if (state.phase !== 'gameOver' || state.mode !== 'daily' || !state.dailyDateKey) return
    const rounds = buildRoundResults(state.cities, state.roundScores, state.roundElapsedTimes, state.roundWrongGuesses)
    // recordCompletion swallows localStorage write failures and still returns
    // the updated record, so the status below and the server submission both
    // happen even when the local save doesn't stick.
    const updated = recordCompletion(state.dailyDateKey, { totalScore: state.totalScore, rounds })
    setDailyStatus({ completed: true, record: updated.lastCompleted, streak: updated.streak })

    // Sync to the server for signed-in players. Non-blocking: guests and
    // network failures fall back to the localStorage streak set above. When the
    // server responds, its authoritative streak (which the streak leaderboard
    // reads) overrides the optimistic local one, and is saved so a reload
    // shows it too. A real response always has a streak >= 1.
    submitDailyRun(state.dailyDateKey, rounds).then(result => {
      if (result && result.currentStreak > 0) {
        saveStreak(result.currentStreak)
        setDailyStatus(prev => ({ ...prev, streak: result.currentStreak }))
      }
    })
  }, [state.phase, state.mode, state.dailyDateKey, state.cities, state.roundScores, state.roundElapsedTimes, state.roundWrongGuesses, state.totalScore])

  // Records a finished US/Global/Islands/Airports game to the player's
  // personal history exactly once, on the transition into 'gameOver'. These
  // modes aren't a leaderboard, so this is a plain best-effort insert (see
  // submitGameResult) rather than the validated /api/submit-daily path the
  // Daily Challenge uses. The ref guard prevents a duplicate row if this
  // effect re-runs for the same completion.
  useEffect(() => {
    if (state.phase !== 'gameOver' || !state.difficulty) return
    if (state.mode !== 'us' && state.mode !== 'global' && state.mode !== 'islands' && state.mode !== 'airports') return
    if (gameResultSubmittedRef.current) return
    gameResultSubmittedRef.current = true

    const rounds = buildRoundResults(state.cities, state.roundScores, state.roundElapsedTimes, state.roundWrongGuesses)
    submitGameResult(state.mode, state.difficulty, state.totalScore, rounds)
  }, [state.phase, state.mode, state.difficulty, state.cities, state.roundScores, state.roundElapsedTimes, state.roundWrongGuesses, state.totalScore])

  // Flags a new personal best on gameOver, once per game — across all five
  // modes, keyed per mode+difficulty (Daily is its own single key). Guarded
  // like the submit effects above so this runs exactly once per game.
  //
  // For signed-in players the server (see serverHighScorePromiseRef) is the
  // source of truth, since a purely localStorage-based check can't see scores
  // set on another device. localStorage is still updated unconditionally as an
  // instant-read cache for the guest/offline/logged-out case, but its own
  // "did I beat it" verdict is only used when there's no server answer.
  useEffect(() => {
    if (state.phase !== 'gameOver' || !state.mode) return
    if (highScoreCheckedRef.current) return
    highScoreCheckedRef.current = true

    const key = highScoreKey(state.mode, state.difficulty)
    const totalScore = state.totalScore
    serverHighScorePromiseRef.current.then(serverBest => {
      const localIsNew = recordHighScore(key, totalScore)
      setIsNewHighScore(serverBest === null ? localIsNew : totalScore > serverBest)
    })
  }, [state.phase, state.mode, state.difficulty, state.totalScore])

  return { state, startGame, startTimer, selectDifficulty, startDailyChallenge, submitGuess, nextRound, dailyStatus, isNewHighScore }
}
