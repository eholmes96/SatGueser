import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { MAPBOX_TOKEN, DEFAULT_START_ZOOM, DEFAULT_END_ZOOM, type City } from '../utils/mapboxUtils'
import { easeOutQuad } from '../utils/easing'
import { createImageryHealth, isRestrictedStatus, TILE_FAILURE_LIMIT, type RequestedTile } from '../utils/imageryHealth'

mapboxgl.accessToken = MAPBOX_TOKEN

// The shortest wait after the camera snap before the round timer/zoom
// animation begins, however quickly the tiles arrive. Short: readiness is
// checked properly, so anything more is a black screen at the start of a round.
const SETTLE_DELAY = 100
// How often a waiting round checks whether its imagery is ready.
const POLL_INTERVAL = 50
// After this long, a few tiles still missing from an otherwise loaded picture
// no longer hold the round back.
const STRAGGLER_WAIT = 3000
// Tiles loaded for each one still missing before starting without it.
const STRAGGLER_RATIO = 4
// A running round pauses when this long passes with requests piling up
// unanswered and no tile arriving.
const HUNG_TIMEOUT = 5000
const HUNG_CHECK_INTERVAL = 500
// Say something once a wait is long enough to look like nothing is happening.
const SLOW_NOTICE_DELAY = 1000
// Give up waiting and offer Retry. The tiles are still watched after this.
const LOAD_TIMEOUT = 12000
// How often a round stalled on failed requests tries them again by itself.
const AUTO_RETRY_INTERVAL = 3000

const STYLE_URL = 'mapbox://styles/mapbox/satellite-v9'
// For a first load that never completed. diff: false, or setting the same URL
// requests nothing again and a hung TileJSON or tile stays hung. (The cast:
// the types require font options that the map fills in itself.)
const FRESH_STYLE = { diff: false } as Parameters<mapboxgl.Map['setStyle']>[1]

// Hosts whose failures never affect the imagery (telemetry pings).
const BENIGN_ERROR_HOSTS = ['events.mapbox.com']

interface MapRevealProps {
  city: City | undefined
  // Incremented by the parent exactly once per round start. The map is a
  // single persistent instance, so we can't rely on `city` identity alone
  // to detect a new round (the same city can recur across separate games).
  roundToken: number
  duration?: number
  // Seconds already on the round's clock when it starts (a resumed Daily).
  // Read once, at round start.
  startElapsed: number
  // Whether the round is live. Only a live round can stall or show a card.
  playing: boolean
  // Start the round clock, or resume it after onRoundPause.
  onRoundStart?: () => void
  onRoundPause: () => void
  // Whether a card or the loading notice is up, so the parent can keep its own
  // overlays off it. Must be stable (memo).
  onCoverChange: (covered: boolean) => void
  onError?: (message: string) => void
  debug?: boolean
}

// waiting: no picture yet, clock stopped. running: picture shown, zoom and
// clock going. stalled: picture lost or never arrived, clock paused.
type MapState = 'idle' | 'waiting' | 'running' | 'stalled'

// memo: App re-renders on every 200ms game-timer tick, but every prop passed
// here (the city from state.cities, the roundToken, the useCallback'd
// startTimer and pauseTimer, the stable setMapError, numbers and booleans) is
// unchanged between ticks, so the map component skips those renders entirely.
export const MapReveal = memo(function MapReveal({ city, roundToken, duration = 30000, startElapsed, playing, onRoundStart, onRoundPause, onCoverChange, onError, debug }: MapRevealProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const rafRef = useRef<number>(0)
  // Set exactly once, on the map's one-and-only 'load' event. We deliberately
  // don't use map.loaded() to gate later rounds — that reflects "style loaded
  // AND current-viewport tiles loaded AND no transition in progress", which
  // can go false again after any jumpTo. Since 'load' never fires a second
  // time, waiting on it again would stall that round's camera jump forever.
  const styleReadyRef = useRef(false)
  const [debugInfo, setDebugInfo] = useState({ lng: 0, lat: 0, zoom: 0 })
  // Drives the friendly "couldn't load the satellite image" retry card.
  // Mode-agnostic — MapReveal only ever sees a City's lat/lng, so this
  // applies identically in every mode (US, global, islands, airports, daily).
  const [loadError, setLoadError] = useState(false)
  // Set when Mapbox returns a 403 (token valid, but restricted to specific
  // URLs — the current domain isn't on the token's allow-list, whether
  // that's a Vercel preview's random URL or a production domain the token
  // hasn't been updated for yet). Retrying can't fix a URL restriction, so
  // this gets its own message with no Retry button, distinct from transient
  // load failures.
  const [tokenRestricted, setTokenRestricted] = useState(false)
  // Set when the map can't be constructed at all (no token, or no WebGL).
  // Rendering a card instead keeps the rest of the app (menus, blog, account
  // bubble) alive — an uncaught throw here would blank the whole React tree.
  const [mapUnavailable, setMapUnavailable] = useState<'no-token' | 'no-webgl' | null>(null)
  const [mapState, setMapState] = useState<MapState>('idle')
  const [slow, setSlow] = useState(false)

  // Lives as long as the map, because a failed source or tile does too.
  const [health] = useState(createImageryHealth)
  // Whether the map has drawn since the last jump or TileJSON answer. Until it
  // has, areTilesLoaded() may still be describing the previous view.
  const renderedRef = useRef(false)
  // An error before the first 'load', which nothing but a new style request fixes.
  const preloadFailedRef = useRef(false)
  // The last round was left without its picture, so its requests may never
  // answer. A resumed round lands on the same view and would wait on them again.
  const unansweredRef = useRef(false)
  // The current round's controls, for listeners that outlive a round.
  const roundRef = useRef<{ retry: (manual: boolean) => void; tileFailed: (status?: number) => void } | null>(null)

  const startElapsedRef = useRef(startElapsed)
  useEffect(() => { startElapsedRef.current = startElapsed }, [startElapsed])
  const playingRef = useRef(playing)
  useEffect(() => { playingRef.current = playing }, [playing])
  const onRoundPauseRef = useRef(onRoundPause)
  useEffect(() => { onRoundPauseRef.current = onRoundPause }, [onRoundPause])
  const cityRef = useRef(city)
  useEffect(() => { cityRef.current = city }, [city])
  const onRoundStartRef = useRef(onRoundStart)
  useEffect(() => { onRoundStartRef.current = onRoundStart }, [onRoundStart])
  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError }, [onError])

  // Initialize ONE map instance for the lifetime of the app — this is the
  // only Mapbox "map load" the whole game session incurs.
  useEffect(() => {
    if (!containerRef.current) return

    let map: mapboxgl.Map
    try {
      // mapboxgl throws synchronously for a missing token, and for browsers
      // without WebGL (or with it blocked/disabled).
      if (!MAPBOX_TOKEN) throw new Error('An API access token is required')
      map = new mapboxgl.Map({
        container: containerRef.current,
        style: STYLE_URL,
        center: [0, 20],
        zoom: 1,
        attributionControl: false,
        interactive: false,
        dragPan: false,
        scrollZoom: false,
        boxZoom: false,
        dragRotate: false,
        keyboard: false,
        doubleClickZoom: false,
        touchZoomRotate: false,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (import.meta.env.DEV) console.debug('MAP_INIT_FAILED', err)
      setMapUnavailable(/access token/i.test(message) ? 'no-token' : 'no-webgl')
      return
    }
    // Bottom-left (beside the Mapbox logo): the account bubble sits fixed at
    // the bottom-right and would cover a bottom-right attribution "i" button,
    // which Mapbox's terms require to stay visible.
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-left')
    map.once('load', () => {
      styleReadyRef.current = true
      // A pre-load error card may be showing from a transient failure.
      setLoadError(false)
      setTokenRestricted(false)
    })
    map.on('error', (e) => {
      // AbortError fires for routine canceled tile fetches (e.g. the camera
      // moved again before a previous request finished) — not a real failure.
      if (e.error?.name === 'AbortError') return

      // Mapbox's AJAXError carries an HTTP status + the failing request's URL
      // that aren't in the public ErrorLike type, so this reads them
      // defensively rather than via `any`. A network failure has neither.
      const { status, url } = (e.error as { status?: number; url?: string } | undefined) ?? {}

      // Background telemetry can independently fail (e.g. 403) without the
      // imagery being affected at all, at any point — always benign.
      if (url && BENIGN_ERROR_HOSTS.some(h => url.includes(h))) {
        if (import.meta.env.DEV) console.debug('MAP_ERR (ignored, benign host):', e.error?.message, url)
        return
      }

      // A tile failure names its tile and source; a TileJSON failure only the
      // source. Recorded before the pre-load return below, because 'load' still
      // fires after a failed TileJSON and the round must know about it then.
      const { tile, sourceId } = e as { tile?: unknown; sourceId?: string }
      if (sourceId && !tile) health.sourceFailed(status)

      // Before the first 'load' the style/TileJSON/token itself is what failed:
      // 'load' will never fire, so nothing else would ever tell the player.
      // Treat every error as fatal until the style is ready.
      if (!styleReadyRef.current) {
        onErrorRef.current?.(`MAP_ERR (pre-load): ${e.error?.message ?? 'unknown map error'}`)
        preloadFailedRef.current = true
        if (isRestrictedStatus(status)) {
          setTokenRestricted(true)
        } else {
          setLoadError(true)
        }
        return
      }

      // After load, the map instance also fires 'error' for requests that have
      // nothing to do with the visible imagery (sprite/glyph fetches, etc.).
      // Ignored errors are not forwarded to onError — that surfaces to players
      // as a diagnostics overlay.
      if (!sourceId) {
        if (import.meta.env.DEV) console.debug('MAP_ERR (ignored, no source):', e.error?.message, url ?? 'n/a')
        return
      }

      onErrorRef.current?.(`MAP_ERR: ${e.error?.message ?? 'unknown map error'}`)
      if (tile) {
        health.tileFailed(status)
        roundRef.current?.tileFailed(status)
      }
    })
    map.on('sourcedata', (e) => {
      // The TileJSON arrived, so the tiles are about to be requested afresh.
      if (e.sourceDataType === 'metadata') {
        health.sourceLoaded()
        renderedRef.current = false
      }
      // A 404 also arrives here, as 'errored': neither a load nor a failure.
      const { tile } = e as { tile?: { state?: string } }
      if (tile?.state === 'loaded') health.tileLoaded()
    })
    map.on('sourcedataloading', (e) => {
      const { tile } = e as { tile?: RequestedTile }
      if (tile) health.tileRequested(tile)
    })
    map.on('render', () => { renderedRef.current = true })
    const handleOnline = () => {
      if (roundRef.current) roundRef.current.retry(false)
      else if (!styleReadyRef.current && preloadFailedRef.current) map.setStyle(STYLE_URL, FRESH_STYLE)
    }
    window.addEventListener('online', handleOnline)
    mapRef.current = map

    return () => {
      window.removeEventListener('online', handleOnline)
      cancelAnimationFrame(rafRef.current)
      map.remove()
      mapRef.current = null
    }
  }, [health])

  // Snap to the round's city and run the zoom-out reveal — fires exactly
  // once per round via roundToken, independent of whether the city repeats.
  // One rule throughout: the imagery is visible and zooming if and only if the
  // round clock is running.
  useEffect(() => {
    if (roundToken === 0) return
    const map = mapRef.current
    const activeCity = cityRef.current
    if (!map || !activeCity) {
      onErrorRef.current?.(`ROUND_START_NO_TARGET: map=${!!map} city=${!!activeCity} token=${roundToken}`)
      return
    }

    cancelAnimationFrame(rafRef.current)

    // Islands and airports carry their own reveal bounds (islands vary hugely
    // in size); cities leave these undefined and fall back to the shared
    // 15→10 defaults.
    const startZoom = activeCity.startZoom ?? DEFAULT_START_ZOOM
    const endZoom = activeCity.endZoom ?? DEFAULT_END_ZOOM
    const zoomAt = (ms: number) => startZoom - easeOutQuad(Math.min(ms / duration, 1)) * (startZoom - endZoom)

    let state: MapState = 'waiting'
    // Time into the zoom while it isn't running. Measured with Date.now(), like
    // the round clock: rAF timestamps stop in a hidden tab, so a stall there
    // would leave the zoom behind the clock.
    let zoomMs = startElapsedRef.current * 1000
    let startedAt = 0
    // Stalled on failed requests, which only a reload can fix. A stall that is
    // merely slow leaves this false and keeps watching the tiles in flight.
    let broken = false
    let pollTimer = 0
    let retryTimer = 0
    let hungTimer = 0

    const enter = (next: MapState) => {
      state = next
      setMapState(next)
    }
    const clearCard = () => {
      setLoadError(false)
      setTokenRestricted(false)
    }
    const showCard = () => {
      // Both are set: an automatic retry leaves the previous card up.
      const restricted = health.restricted()
      setTokenRestricted(restricted)
      setLoadError(!restricted)
    }
    const stopTimers = () => {
      clearInterval(pollTimer)
      clearInterval(retryTimer)
      clearInterval(hungTimer)
    }

    // Requests that hang raise no error, so a running round has to look for
    // them. One missing tile isn't worth stopping for, like one failed one.
    const watchForHang = () => {
      let since = Date.now()
      let seen = health.loads()
      hungTimer = window.setInterval(() => {
        // Counted from when the requests piled up, not from the last tile:
        // late in a round the zoom can go seconds without needing one.
        if (!playingRef.current || health.outstanding() < TILE_FAILURE_LIMIT || health.loads() !== seen) {
          since = Date.now()
          seen = health.loads()
          return
        }
        if (Date.now() - since < HUNG_TIMEOUT) return
        // Merely slow as far as anyone knows: no reload, just wait for them.
        stall(false)
        health.reset()
        wait()
      }, HUNG_CHECK_INTERVAL)
    }

    const run = () => {
      stopTimers()
      clearCard()
      enter('running')
      onRoundStartRef.current?.()
      startedAt = Date.now() - zoomMs
      const tick = () => {
        const ms = Date.now() - startedAt
        map.setZoom(zoomAt(ms))
        if (ms < duration) rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)
      watchForHang()
    }

    const stall = (failed: boolean) => {
      if (state === 'running') {
        cancelAnimationFrame(rafRef.current)
        zoomMs = Date.now() - startedAt
      }
      clearInterval(hungTimer)
      onRoundPauseRef.current()
      enter('stalled')
      // A card from a failed first load says more than this stall can (it may
      // be the token restriction), so it stays.
      if (styleReadyRef.current || !preloadFailedRef.current) showCard()
      broken = failed
      if (failed) clearInterval(pollTimer)
      clearInterval(retryTimer)
      retryTimer = window.setInterval(() => {
        // areTilesLoaded() so that a retry never cancels requests still out.
        if (broken && playingRef.current && navigator.onLine !== false && styleReadyRef.current
          && health.source() !== 'pending' && map.areTilesLoaded()) retry(false)
      }, AUTO_RETRY_INTERVAL)
    }

    // Polls rather than listening for 'idle', which doesn't fire when every
    // tile errored and can fire early.
    const wait = () => {
      clearInterval(pollTimer)
      setSlow(false)
      const began = Date.now()
      pollTimer = window.setInterval(() => {
        const waited = Date.now() - began
        if (waited >= SLOW_NOTICE_DELAY) setSlow(true)
        const due = waited >= SETTLE_DELAY && styleReadyRef.current
        const settled = due && health.source() === 'ok' && renderedRef.current && map.areTilesLoaded()
        // A few hung tiles shouldn't keep a mostly loaded picture from the
        // player.
        const goodEnough = due && waited >= STRAGGLER_WAIT && renderedRef.current && health.usable()
          && health.loads() > 0 && health.loads() >= STRAGGLER_RATIO * health.outstanding()
        if ((settled && health.usable()) || goodEnough) run()
        // Settled but mostly failed, or no TileJSON to get tiles from.
        else if (settled || (due && health.source() === 'failed')) stall(true)
        else if (state === 'waiting' && waited >= LOAD_TIMEOUT) stall(false)
      }, POLL_INTERVAL)
    }

    // Refetches the TileJSON and every tile, errored ones included. By replacing
    // the source: source.reload() doesn't cancel requests still out, and hung
    // ones would keep every request slot, leaving the new ones queued for good.
    const reloadSources = () => {
      const style = map.getStyle()
      const rasters = Object.entries(style?.sources ?? {}).filter(([, s]) => s.type === 'raster')
      // With nothing to reload there'd be no answer to end 'pending'.
      if (rasters.length) health.sourceReloading()
      for (const [id, source] of rasters) {
        const layers = style!.layers.flatMap((layer, i, all) =>
          'source' in layer && layer.source === id ? [{ layer, before: all[i + 1]?.id }] : [])
        layers.forEach(({ layer }) => map.removeLayer(layer.id))
        map.removeSource(id)
        map.addSource(id, source)
        // Last first, so that the layer each goes before is already back.
        layers.reverse().forEach(({ layer, before }) => map.addLayer(layer, before))
      }
      unansweredRef.current = false
    }

    // manual: the Retry button. It swaps the card for the loading notice, so
    // the press visibly does something; automatic retries leave the card up
    // rather than make it blink every few seconds.
    const retry = (manual: boolean) => {
      const preload = !styleReadyRef.current
      if (preload ? !manual && !preloadFailedRef.current && state !== 'stalled' : state !== 'stalled') return
      if (manual) {
        clearCard()
        enter('waiting')
        preloadFailedRef.current = false
      }
      broken = false
      if (preload) {
        // The first load never completed, so there is no source to reload:
        // re-request the style.
        map.setStyle(STYLE_URL, FRESH_STYLE)
      } else {
        health.reset()
        renderedRef.current = false
        reloadSources()
        map.triggerRepaint()
      }
      wait()
    }

    const begin = () => {
      stopTimers()
      broken = false
      clearCard()
      enter('waiting')
      health.reset()
      renderedRef.current = false
      map.jumpTo({ center: [activeCity.lng, activeCity.lat], zoom: zoomAt(zoomMs) })
      // A resumed round can land on the very view whose tiles failed, which
      // would count as loaded, or never answered, which would be waited on again.
      // It may have been left before the hang showed, so what's still out counts
      // too; a jump to a new view cancels those by itself.
      const stuck = zoomMs > 0 && health.outstanding() >= TILE_FAILURE_LIMIT
      if (health.needsReload() || unansweredRef.current || stuck) reloadSources()
      wait()
    }

    roundRef.current = {
      retry,
      // A lone failure does nothing; once the round is over, nothing does.
      tileFailed: status => {
        if (state === 'running' && playingRef.current && (isRestrictedStatus(status) || health.lost())) stall(true)
      },
    }

    // Kept so cleanup can remove it: otherwise two round starts before the
    // first 'load' would leave two listeners and both would run begin.
    let loadHandler: (() => void) | null = null
    if (styleReadyRef.current) {
      begin()
    } else {
      // Any card from a failed style request stays up: it's still true.
      enter('waiting')
      // No source to replace yet, so requests the last round left unanswered
      // take a new style request, as in retry.
      if (unansweredRef.current) {
        unansweredRef.current = false
        map.setStyle(STYLE_URL, FRESH_STYLE)
      }
      wait()
      loadHandler = () => {
        styleReadyRef.current = true
        begin()
      }
      map.once('load', loadHandler)
    }

    return () => {
      if (loadHandler) map.off('load', loadHandler)
      // Left without a picture, whether or not the card had come up yet.
      if (state !== 'running') unansweredRef.current = true
      stopTimers()
      cancelAnimationFrame(rafRef.current)
      roundRef.current = null
    }
  }, [roundToken, duration, health])

  // Re-attempts loading the current round's imagery without touching its score
  // or round — only the clock waits until there's a picture again.
  const handleRetry = useCallback(() => { roundRef.current?.retry(true) }, [])

  // Diagnostic readout only — polls the map's live center/zoom so a stalled
  // round (state advanced but the camera didn't move) is visible on screen.
  useEffect(() => {
    if (!debug) return
    const id = window.setInterval(() => {
      const map = mapRef.current
      if (!map) return
      const c = map.getCenter()
      setDebugInfo({ lng: c.lng, lat: c.lat, zoom: map.getZoom() })
    }, 300)
    return () => clearInterval(id)
  }, [debug])

  const loadingNotice = playing && mapState === 'waiting' && slow && !loadError && !tokenRestricted && !mapUnavailable
  const failureCard = playing && (loadError || tokenRestricted)
  const covered = loadingNotice || failureCard || mapUnavailable !== null
  // Layout effect, so the parent's overlays are gone in the same frame.
  useLayoutEffect(() => { onCoverChange(covered) }, [covered, onCoverChange])

  return (
    // inset: 0 (not 100vh): on iOS, 100vh extends under the browser toolbar and
    // would hide the bottom-left attribution/logo.
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}>
      {/* Fades in only: a fade out would show the next round's city before its clock starts. */}
      <div
        ref={containerRef}
        data-state={mapState}
        style={{
          position: 'absolute',
          inset: 0,
          opacity: mapState === 'running' ? 1 : 0,
          transition: mapState === 'running' ? 'opacity 0.2s' : 'none',
        }}
      />
      {loadingNotice && (
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
          <p role="status" style={{
            margin: 0,
            padding: '0.6rem 1.1rem',
            borderRadius: 12,
            background: 'rgba(10,10,10,0.9)',
            fontSize: 14,
            color: '#aaa',
          }}>
            Loading satellite image…
          </p>
        </div>
      )}
      {mapUnavailable && (
        // No full-screen backdrop and no pointer capture, unlike the load-error
        // card: the rest of the UI (menus, blog, account) stays usable.
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1,
        }}>
          <div style={{
            background: 'rgba(10,10,10,0.9)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            borderRadius: 20,
            padding: '2rem 2.5rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem',
            maxWidth: 340,
            textAlign: 'center',
          }}>
            <p style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: '#fff' }}>
              {mapUnavailable === 'no-token' ? "The map isn't configured" : "Can't show the satellite map"}
            </p>
            <p style={{ margin: 0, fontSize: 13, color: '#aaa' }}>
              {mapUnavailable === 'no-token'
                ? 'This site is missing its Mapbox access token, so satellite imagery is unavailable.'
                : "This browser couldn't start the map (WebGL is unavailable). Try another browser or device."}
            </p>
          </div>
        </div>
      )}
      {failureCard && (
        <div style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(0,0,0,0.55)',
          pointerEvents: 'auto',
          zIndex: 200,
        }}>
          <div style={{
            background: 'rgba(10,10,10,0.9)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            borderRadius: 20,
            padding: '2rem 2.5rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem',
            maxWidth: 340,
            textAlign: 'center',
          }}>
            {tokenRestricted ? (
              <>
                <p style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: '#fff' }}>
                  Map imagery isn't available on this domain
                </p>
                <p style={{ margin: 0, fontSize: 13, color: '#aaa' }}>
                  The Mapbox token doesn't allow this URL yet. If this domain was just added, it can take a
                  few minutes to take effect.
                </p>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: '#fff' }}>
                  Satellite image failed to load
                </p>
                <p style={{ margin: 0, fontSize: 13, color: '#aaa' }}>
                  The clock is paused. Check your connection, or try again.
                </p>
                <button
                  // Keeps focus (and a phone's keyboard) on the guess box.
                  onMouseDown={e => e.preventDefault()}
                  onClick={handleRetry}
                  style={{
                    marginTop: '0.5rem',
                    padding: '0.55rem 1.5rem',
                    fontSize: 15,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: '1px solid rgba(255,255,255,0.3)',
                    background: 'rgba(255,255,255,0.15)',
                    color: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  Retry
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {debug && (
        <div style={{
          position: 'absolute',
          top: 8,
          left: 8,
          fontSize: 11,
          fontFamily: 'monospace',
          color: '#0f0',
          background: 'rgba(0,0,0,0.6)',
          padding: '4px 8px',
          borderRadius: 4,
          zIndex: 999,
        }}>
          token={roundToken} city={cityRef.current?.name ?? 'none'} styleReady={String(styleReadyRef.current)}
          <br />
          map: {debugInfo.lat.toFixed(3)},{debugInfo.lng.toFixed(3)} z{debugInfo.zoom.toFixed(2)}
        </div>
      )}
    </div>
  )
})
