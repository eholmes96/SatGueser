import { useState } from 'react'
import { useRoute } from './hooks/useRoute'
import App from './App'
import { usePageHead } from './hooks/usePageHead'
import { AuthBubble } from './components/AuthBubble'
import { ErrorBoundary } from './components/ErrorBoundary'
import { BlogIndexPage } from './blog/BlogIndexPage'
import { BlogPostPage } from './blog/BlogPostPage'

// Must match index.html (checked in tests/seo.test.ts) — the blog pages
// overwrite these and nothing else restores them when the player comes back.
const DEFAULT_TITLE = 'SatGueser — Guess the Place from Space'
const DEFAULT_DESCRIPTION = 'Watch a satellite view zoom out and guess the city, island or airport. A free browser game with a new Daily Challenge every day.'

function GameHead() {
  usePageHead(DEFAULT_TITLE, DEFAULT_DESCRIPTION, '/')
  return null
}

// Dispatches on the tiny hand-rolled router: the game itself is the
// unrouted default (see useRoute), with /blog and /blog/:slug as the only
// other addressable views.
export function Root() {
  const { route, navigate } = useRoute()
  // Reported by App: true while a round is in progress. Navigating to the
  // blog unmounts App and throws the game away, so the menu link is hidden.
  const [gameActive, setGameActive] = useState(false)

  if (route.view === 'blog-index') return <ErrorBoundary><BlogIndexPage onNavigate={navigate} /></ErrorBoundary>
  if (route.view === 'blog-post') return <ErrorBoundary><BlogPostPage slug={route.slug} onNavigate={navigate} /></ErrorBoundary>

  return (
    <>
      <GameHead />
      <ErrorBoundary>
        <App onGameActiveChange={setGameActive} onNavigate={navigate} />
      </ErrorBoundary>
      <AuthBubble onNavigate={navigate} gameActive={gameActive} />
    </>
  )
}
