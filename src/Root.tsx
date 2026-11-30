import { useEffect, useState } from 'react'
import { useRoute } from './hooks/useRoute'
import App from './App'
import { AuthBubble } from './components/AuthBubble'
import { ErrorBoundary } from './components/ErrorBoundary'
import { BlogIndexPage } from './blog/BlogIndexPage'
import { BlogPostPage } from './blog/BlogPostPage'

// Must match the <title> in index.html — the blog pages overwrite
// document.title and nothing else restores it when the player comes back.
const DEFAULT_TITLE = 'SatGueser — Guess the Place from Space'

// Dispatches on the tiny hand-rolled router: the game itself is the
// unrouted default (see useRoute), with /blog and /blog/:slug as the only
// other addressable views.
export function Root() {
  const { route, navigate } = useRoute()
  // Reported by App: true while a round is in progress. Navigating to the
  // blog unmounts App and throws the game away, so the menu link is hidden.
  const [gameActive, setGameActive] = useState(false)

  useEffect(() => {
    if (route.view === 'game') document.title = DEFAULT_TITLE
  }, [route.view])

  if (route.view === 'blog-index') return <ErrorBoundary><BlogIndexPage onNavigate={navigate} /></ErrorBoundary>
  if (route.view === 'blog-post') return <ErrorBoundary><BlogPostPage slug={route.slug} onNavigate={navigate} /></ErrorBoundary>

  return (
    <>
      <ErrorBoundary>
        <App onGameActiveChange={setGameActive} />
      </ErrorBoundary>
      <AuthBubble onNavigate={navigate} hideBlogLink={gameActive} />
    </>
  )
}
