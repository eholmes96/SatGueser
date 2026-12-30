import { useCallback, useEffect, useState, type MouseEvent } from 'react'

// The game itself has no URL (see main.tsx) — this only ever needs to tell
// "/blog"-ish paths apart from everything else, so a routing library would be
// a lot of machinery for two routes. pushState + a popstate listener gives
// back/forward and shareable post links without one.

export type Route =
  | { view: 'game' }
  | { view: 'blog-index' }
  | { view: 'blog-post'; slug: string }

function parse(pathname: string): Route {
  const [first, second] = pathname.split('/').filter(Boolean)
  if (first !== 'blog') return { view: 'game' }
  return second ? { view: 'blog-post', slug: second } : { view: 'blog-index' }
}

// For a real link, which crawlers can follow and players can open in a new tab,
// that still changes page without reloading on a plain click.
export function followLink(navigate: (path: string) => void) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(e.currentTarget.pathname)
  }
}

export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parse(window.location.pathname))

  useEffect(() => {
    const onPopState = () => setRoute(parse(window.location.pathname))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((path: string) => {
    window.history.pushState(null, '', path)
    setRoute(parse(path))
  }, [])

  return { route, navigate }
}
