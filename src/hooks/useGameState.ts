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
  type DailyChallengeRecord,
} from '../utils/dailyChallengeStorage'
import {
  clearDailyProgress,
  loadDailyProgress,
  restoreDailyRun,
  resumeRoundOf,
  saveDailyProgress,
  snapshotDailyProgress,
} from '../utils/dailyProgress'
import { syncDaily, watchDailySync } from '../lib/submitDaily'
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
  // The names guessed wrong this round, in order (wrongGuesses is its length).
  wrongGuessNames: string[]
  // Seconds already on the clock when this round started: 0, or the saved time
  // of a resumed Daily round. Constant within a round, so the memoized map
  // doesn't re-render for it.
  roundStartElapsed: number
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
  wrongGuessNames: [],
  roundStartElapsed: 0,
  totalScore: 0,
  elapsedSeconds: 0,
  dailyDateKey: null,
}

export interface DailyStatus {
  completed: boolean
  record?: DailyChallengeRecord
  streak: number
  // The round a Daily left partway would resume at; null with none to resume.
  resumeRound: number | null
}

// Re-reads today's Daily status from localStorage for the *current* Eastern
// date. getTodayStatus compares the saved record's dateKey to the key passed
// in, so "completed" only ever means completed today.
function readDailyStatus(): DailyStatus {
  const todayKey = getEasternDateKey()
  const { completed, record } = getTodayStatus(todayKey)
  const progress = completed
    ? null
    : loadDailyProgress(todayKey, buildDailyChallengeCities(allCities, todayKey).map(c => c.name))
  return { completed, record, streak: getDailyChallengeStorage().streak, resumeRound: resumeRoundOf(progress) }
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
  // Seconds on the round clock while it isn't running: 0 for a fresh round, the
  // saved time for a resumed or paused one.
  const heldElapsedRef = useRef(0)
  // True while a live round is waiting for its clock to start or resume (false
  // once it runs, the round ends or the player leaves). startTimer is called by
  // MapReveal after a settle delay, so without this a late or duplicate call
  // could start the clock during a result/menu screen or inside the next round.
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
  // this game's own submitGameResult/syncDaily insert. Resolves to null
  // for guests, an unconfigured backend, or a failed fetch, in which case the
  // high-score effect below falls back to the localStorage record.
  const serverHighScorePromiseRef = useRef<Promise<number | null>>(Promise.resolve(null))

  // Read at mount, then refreshed whenever the menu opens, the tab becomes
  // visible again, or a Daily start is refused (see readDailyStatus) — so a tab
  // left open overnight, or a Daily finished in another tab, doesn't go stale.
  const [dailyStatus, setDailyStatus] = useState<DailyStatus>(readDailyStatus)

  // The true time into the live round, whether or not the clock is running.
  const currentElapsed = useCallback(() => timerStartRef.current !== null
    ? (Date.now() - timerStartRef.current) / 1000
    : heldElapsedRef.current, [])

  // Saves a live Daily so it can be resumed. A no-op in any other mode or phase.
  const saveDaily = useCallback(() => {
    const s = stateRef.current
    if (s.mode !== 'daily' || !s.dailyDateKey || (s.phase !== 'playing' && s.phase !== 'roundResult')) return
    // Recorded at round 5, with the result card still up: leaving it must not
    // write the progress back.
    if (getTodayStatus(s.dailyDateKey).completed) return
    saveDailyProgress(snapshotDailyProgress({
      phase: s.phase,
      dateKey: s.dailyDateKey,
      cityNames: s.cities.map(c => c.name),
      roundElapsedTimes: s.roundElapsedTimes,
      roundWrongGuesses: s.roundWrongGuesses,
      wrongGuessNames: s.wrongGuessNames,
    }, currentElapsed()))
  }, [currentElapsed])

  // Stops the round clock and forgets its start. Called on every transition
  // and wherever a round ends. It also disarms the clock; code that starts a
  // new round re-arms it afterwards.
  const stopClock = useCallback(() => {
    clearInterval(intervalRef.current)
    timerStartRef.current = null
    clockArmedRef.current = false
  }, [])

  // Called by MapReveal once the imagery is showing: starts the clock, or
  // resumes it from the held time. Only starts a clock the current round is
  // waiting for: armed, and the latest state still 'playing'.
  const startTimer = useCallback(() => {
    if (!clockArmedRef.current || stateRef.current.phase !== 'playing') return
    // Armed once: a duplicate onRoundStart is now a no-op.
    clockArmedRef.current = false
    clearInterval(intervalRef.current)
    const startedAt = Date.now() - heldElapsedRef.current * 1000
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

  // Called by MapReveal when the imagery is lost: holds the time until
  // startTimer resumes it.
  const pauseTimer = useCallback(() => {
    if (timerStartRef.current === null || stateRef.current.phase !== 'playing') return
    const held = Math.min(currentElapsed(), ROUND_DURATION)
    stopClock()
    heldElapsedRef.current = held
    clockArmedRef.current = true
    setState(s => s.phase === 'playing' ? { ...s, elapsedSeconds: held } : s)
  }, [currentElapsed, stopClock])

  // Resets state and shows the difficulty selection screen.
  // Called on first "Start Game", on "Play Again" and on leaving a game.
  const startGame = useCallback(() => {
    // Saved before the clock stops: afterwards currentElapsed() would read the
    // held time, not the time played.
    saveDaily()
    stopClock()
    heldElapsedRef.current = 0
    wrongGuessesRef.current = 0
    setDailyStatus(readDailyStatus())
    setState({ ...INITIAL_STATE, phase: 'selectingDifficulty' })
  }, [saveDaily, stopClock])

  // Called when the player picks a difficulty tile — begins the actual game.
  const selectDifficulty = useCallback((difficulty: Difficulty, mode: Mode = 'us') => {
    stopClock()
    clockArmedRef.current = true
    heldElapsedRef.current = 0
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
  // A run left partway resumes where it stopped.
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
    highScoreCheckedRef.current = false
    setIsNewHighScore(false)
    serverHighScorePromiseRef.current = fetchServerHighScore('daily', null)
    const cities = buildDailyChallengeCities(allCities, todayKey)
    const run = restoreDailyRun(loadDailyProgress(todayKey, cities.map(c => c.name)), cities)
    clockArmedRef.current = run.phase === 'playing'
    heldElapsedRef.current = run.elapsedSeconds
    wrongGuessesRef.current = run.wrongGuesses
    setState({
      ...INITIAL_STATE,
      ...run,
      difficulty: null,
      mode: 'daily',
      cities,
      dailyDateKey: todayKey,
    })
  }, [stopClock])

  const submitGuess = useCallback((cityName: string): boolean => {
    // While the clock isn't running (MapReveal still loading, or paused) the
    // round is at the held time: 0s on a fresh round, and on a resumed one the
    // time already played, or a guess made before the imagery shows would be
    // free of it.
    const elapsed = currentElapsed()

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
        const wrongGuessNames = [...s.wrongGuessNames, cityName]
        const wrongGuesses = wrongGuessNames.length
        wrongGuessesRef.current = wrongGuesses
        // Penalties alone can run the score clock out before the zoom ends.
        if (elapsed + wrongGuesses * WRONG_GUESS_PENALTY_SECONDS >= ROUND_DURATION) {
          stopClock()
          return timedOut({ ...s, wrongGuesses, wrongGuessNames }, clampedElapsed)
        }
        return { ...s, wrongGuesses, wrongGuessNames }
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
  }, [currentElapsed, stopClock])

  const nextRound = useCallback(() => {
    setState(s => {
      if (s.phase !== 'roundResult') return s
      // Round boundary: reset the penalty mirror and make sure no clock is
      // left over. Done here, on the real transition, so a stray extra call
      // while a round is live can't wipe its wrong guesses or stop its clock.
      wrongGuessesRef.current = 0
      stopClock()
      heldElapsedRef.current = 0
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
        roundStartElapsed: 0,
        wrongGuesses: 0,
        wrongGuessNames: [],
      }
    })
  }, [stopClock])

  // Keeps the saved Daily close behind the game, for exits that run no code (a
  // crashed or killed tab).
  const wholeSecond = Math.floor(state.elapsedSeconds)
  useEffect(() => { saveDaily() }, [saveDaily, state.phase, state.round, state.wrongGuesses, wholeSecond])

  // A page being left (reload, closed tab, another site) is treated like the ×
  // button. On a real unload only the save matters; if the back/forward cache
  // brings the page back, the player gets Resume rather than a round that timed
  // out while they were away.
  useEffect(() => {
    const onPageHide = () => {
      const { mode, phase } = stateRef.current
      if (mode === 'daily' && (phase === 'playing' || phase === 'roundResult')) startGame()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => window.removeEventListener('pagehide', onPageHide)
  }, [startGame])

  // Browser Back to /blog unmounts the game without a pagehide.
  useEffect(() => () => {
    saveDaily()
    clearInterval(intervalRef.current)
  }, [saveDaily])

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

  // Shows a streak that syncDaily has settled on: the server's, or this player's
  // own when the stored one turned out to be another account's.
  const showStreak = useCallback((streak: number) => {
    setDailyStatus(prev => ({ ...prev, streak }))
  }, [])

  // A Daily is over when its last round is, not when Summary is pressed: closing
  // the tab on that last answer must not lose the day and the streak.
  const dailyFinished = state.mode === 'daily' &&
    (state.phase === 'gameOver' || (state.phase === 'roundResult' && state.round === ROUNDS_PER_GAME))

  // Persists a completed daily run. Kept as its own effect (rather than folded
  // into a setState updater, unlike the interval handling above) so the
  // localStorage write stays a clean side effect separate from state
  // transitions. The phase is deliberately not a dependency: Summary changes
  // nothing else, and running again there would send a failed upload a second
  // time at once, ahead of its retry delay.
  useEffect(() => {
    if (!dailyFinished || !state.dailyDateKey) return
    const rounds = buildRoundResults(state.cities, state.roundScores, state.roundElapsedTimes, state.roundWrongGuesses)
    // recordCompletion swallows localStorage write failures and still returns
    // the updated record, so the status below and the server submission both
    // happen even when the local save doesn't stick.
    const updated = recordCompletion(state.dailyDateKey, { totalScore: state.totalScore, rounds })
    clearDailyProgress(state.dailyDateKey)
    setDailyStatus({ completed: true, record: updated.lastCompleted, streak: updated.streak, resumeRound: null })

    // Settle whose run this is and send it for signed-in players. Non-blocking:
    // guests and network failures fall back to the localStorage streak set
    // above. When the server responds, its authoritative streak (which the
    // streak leaderboard reads) overrides the optimistic local one; syncDaily
    // saves it so a reload shows it too. `updated` is passed in because the save
    // itself may have failed.
    syncDaily(updated, { justPlayed: true, onStreak: showStreak })
  }, [dailyFinished, state.dailyDateKey, state.cities, state.roundScores, state.roundElapsedTimes, state.roundWrongGuesses, state.totalScore, showStreak])

  // Sends a stored Daily the account doesn't have yet (finished offline, or
  // before signing in) whenever it might get through.
  useEffect(() => watchDailySync(showStreak), [showStreak])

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

  // Flags a new personal best on gameOver (a Daily: when its last round ends,
  // so leaving there still records it; the banner is on the game-over screen),
  // once per game — across all five modes, keyed per mode+difficulty (Daily is
  // its own single key). Guarded
  // like the submit effects above so this runs exactly once per game.
  //
  // For signed-in players the server (see serverHighScorePromiseRef) is the
  // source of truth, since a purely localStorage-based check can't see scores
  // set on another device. localStorage is still updated unconditionally as an
  // instant-read cache for the guest/offline/logged-out case, but its own
  // "did I beat it" verdict is only used when there's no server answer.
  useEffect(() => {
    if ((state.phase !== 'gameOver' && !dailyFinished) || !state.mode) return
    if (highScoreCheckedRef.current) return
    highScoreCheckedRef.current = true

    const key = highScoreKey(state.mode, state.difficulty)
    const totalScore = state.totalScore
    serverHighScorePromiseRef.current.then(serverBest => {
      const localIsNew = recordHighScore(key, totalScore)
      setIsNewHighScore(serverBest === null ? localIsNew : totalScore > serverBest)
    })
  }, [dailyFinished, state.phase, state.mode, state.difficulty, state.totalScore])

  return { state, startGame, startTimer, pauseTimer, selectDifficulty, startDailyChallenge, submitGuess, nextRound, dailyStatus, isNewHighScore }
}
