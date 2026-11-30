import { memo, useCallback, useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import { MAPBOX_TOKEN, DEFAULT_START_ZOOM, DEFAULT_END_ZOOM, type City } from '../utils/mapboxUtils'
import { easeOutQuad } from '../utils/easing'

mapboxgl.accessToken = MAPBOX_TOKEN

// Time to let the first tiles paint after the camera snap before the round
// timer/zoom animation begins — replaces the old full-image preload wait.
const SETTLE_DELAY = 500

const STYLE_URL = 'mapbox://styles/mapbox/satellite-v9'

// Hosts whose failures never affect the imagery (telemetry pings).
const BENIGN_ERROR_HOSTS = ['events.mapbox.com']

interface MapRevealProps {
  city: City | undefined
  // Incremented by the parent exactly once per round start. The map is a
  // single persistent instance, so we can't rely on `city` identity alone
  // to detect a new round (the same city can recur across separate games).
  roundToken: number
  duration?: number
  onRoundStart?: () => void
  onError?: (message: string) => void
  debug?: boolean
}

// memo: App re-renders on every 200ms game-timer tick, but every prop passed
// here (the city from state.cities, the roundToken, the useCallback'd
// startTimer, the stable setMapError, a boolean) is referentially stable
// between ticks, so the map component skips those renders entirely.
export const MapReveal = memo(function MapReveal({ city, roundToken, duration = 30000, onRoundStart, onError, debug }: MapRevealProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const rafRef = useRef<number>(0)
  const settleTimerRef = useRef<number>(0)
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
      // defensively rather than via `any`.
      const { status, url } = (e.error as { status?: number; url?: string } | undefined) ?? {}

      // Background telemetry can independently fail (e.g. 403) without the
      // imagery being affected at all, at any point — always benign.
      if (url && BENIGN_ERROR_HOSTS.some(h => url.includes(h))) {
        if (import.meta.env.DEV) console.debug('MAP_ERR (ignored, benign host):', e.error?.message, url)
        return
      }

      // Before the first 'load' the style/TileJSON/token itself is what failed:
      // 'load' will never fire, so nothing else would ever tell the player.
      // Treat every error as fatal until the style is ready.
      const isTileRequest = !!url && url.includes('/v4/mapbox.satellite/')
      if (!styleReadyRef.current) {
        onErrorRef.current?.(`MAP_ERR (pre-load): ${e.error?.message ?? 'unknown map error'}`)
        if (status === 401 || status === 403) {
          setTokenRestricted(true)
        } else {
          setLoadError(true)
        }
        return
      }

      // After load, the map instance also fires 'error' for requests that have
      // nothing to do with the visible imagery (sprite/glyph fetches, etc.).
      // Scoping to the satellite tile endpoint (the only tile source this app
      // uses) avoids an unrelated failure blocking the round with a false
      // "this domain isn't allowed" error. Ignored errors are not forwarded to
      // onError — that surfaces to players as a diagnostics overlay.
      if (!isTileRequest) {
        if (import.meta.env.DEV) console.debug('MAP_ERR (ignored, non-tile):', e.error?.message, url ?? 'n/a')
        return
      }

      onErrorRef.current?.(`MAP_ERR: ${e.error?.message ?? 'unknown map error'}`)
      if (status === 403) {
        setTokenRestricted(true)
      } else {
        setLoadError(true)
      }
    })
    mapRef.current = map

    return () => {
      cancelAnimationFrame(rafRef.current)
      clearTimeout(settleTimerRef.current)
      map.remove()
      mapRef.current = null
    }
  }, [])

  // Snap to the round's city and run the zoom-out reveal — fires exactly
  // once per round via roundToken, independent of whether the city repeats.
  useEffect(() => {
    if (roundToken === 0) return
    const map = mapRef.current
    const activeCity = cityRef.current
    if (!map || !activeCity) {
      onErrorRef.current?.(`ROUND_START_NO_TARGET: map=${!!map} city=${!!activeCity} token=${roundToken}`)
      return
    }

    cancelAnimationFrame(rafRef.current)
    clearTimeout(settleTimerRef.current)
    setLoadError(false)
    setTokenRestricted(false)

    // Islands and airports carry their own reveal bounds (islands vary hugely
    // in size); cities leave these undefined and fall back to the shared
    // 15→10 defaults.
    const startZoom = activeCity.startZoom ?? DEFAULT_START_ZOOM
    const endZoom = activeCity.endZoom ?? DEFAULT_END_ZOOM

    const beginRound = () => {
      map.jumpTo({ center: [activeCity.lng, activeCity.lat], zoom: startZoom })

      settleTimerRef.current = window.setTimeout(() => {
        onRoundStartRef.current?.()

        let startTime: number | null = null
        const tick = (timestamp: number) => {
          if (startTime === null) startTime = timestamp
          const elapsed = timestamp - startTime
          const t = Math.min(elapsed / duration, 1)
          const eased = easeOutQuad(t)
          map.setZoom(startZoom - eased * (startZoom - endZoom))

          if (t < 1) {
            rafRef.current = requestAnimationFrame(tick)
          }
        }
        rafRef.current = requestAnimationFrame(tick)
      }, SETTLE_DELAY)
    }

    // Kept so cleanup can remove it: otherwise two round starts before the
    // first 'load' would leave two listeners and both would run beginRound.
    let loadHandler: (() => void) | null = null
    if (styleReadyRef.current) {
      beginRound()
    } else {
      loadHandler = () => {
        styleReadyRef.current = true
        beginRound()
      }
      map.once('load', loadHandler)
    }

    return () => {
      if (loadHandler) map.off('load', loadHandler)
      cancelAnimationFrame(rafRef.current)
      clearTimeout(settleTimerRef.current)
    }
  }, [roundToken, duration])

  // Re-attempts loading the current round's imagery without touching game
  // state (score/timer/round are untouched — this only retries the map).
  const handleRetry = useCallback(() => {
    setLoadError(false)
    const map = mapRef.current
    const activeCity = cityRef.current
    if (map && !styleReadyRef.current) {
      // The first load never completed, so there is no style to re-render:
      // re-request it (a jumpTo would just repeat the same failed state).
      setTokenRestricted(false)
      map.setStyle(STYLE_URL)
    } else if (map && activeCity) {
      map.jumpTo({ center: [activeCity.lng, activeCity.lat], zoom: map.getZoom() })
    }
  }, [])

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

  return (
    // inset: 0 (not 100vh): on iOS, 100vh extends under the browser toolbar and
    // would hide the bottom-left attribution/logo.
    <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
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
      {(loadError || tokenRestricted) && (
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
                  This can happen with a spotty connection or a brief Mapbox hiccup.
                </p>
                <button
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
