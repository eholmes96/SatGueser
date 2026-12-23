import { useEffect } from 'react'

// Keeps the CSS variable --visible-height on <html> at the height the player
// can actually see. iOS doesn't shrink dvh when the keyboard opens, only the
// visual viewport, so a cap in dvh would fill what's left of the screen.
export function useVisibleHeight() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    // × scale: pinch-zooming shrinks the visual viewport too, and shouldn't
    // change the layout.
    const update = () => root.style.setProperty('--visible-height', `${viewport.height * viewport.scale}px`)
    update()
    viewport.addEventListener('resize', update)
    return () => {
      viewport.removeEventListener('resize', update)
      root.style.removeProperty('--visible-height')
    }
  }, [])
}
