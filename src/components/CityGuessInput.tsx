import { memo, useState, useRef, useEffect, useCallback, type KeyboardEvent } from 'react'
import { getSuggestions, type SuggestionPool } from '../utils/suggestionMatching'

function Highlight({ text, query }: { text: string; query: string }) {
  const idx = text.toLowerCase().indexOf(query.toLowerCase())
  if (idx === -1) return <>{text}</>
  return (
    <>
      {text.slice(0, idx)}
      <strong>{text.slice(idx, idx + query.length)}</strong>
      {text.slice(idx + query.length)}
    </>
  )
}

interface CityGuessInputProps {
  onSubmit: (city: string) => boolean
  citySuggestions: SuggestionPool
  placeholder?: string
}

// memo: App re-renders on every 200ms game-timer tick. onSubmit (useCallback
// keyed on the stable submitGuess and the round's city) and citySuggestions (a
// module-level pool) are stable between ticks, so typing state isn't re-run.
// Only mounted while a round is being played, and remounts each round.
export const CityGuessInput = memo(function CityGuessInput({ onSubmit, citySuggestions, placeholder = 'Type a city name…' }: CityGuessInputProps) {
  const [value, setValue] = useState('')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [highlightedIdx, setHighlightedIdx] = useState(0)
  const [wrongFeedback, setWrongFeedback] = useState(false)
  const [shaking, setShaking] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const shakeTimerRef = useRef<number>(0)

  useEffect(() => {
    const results = getSuggestions(value, citySuggestions)
    setSuggestions(results)
    setHighlightedIdx(0)
  }, [value, citySuggestions])

  // Auto-focus on mount — the component remounts at the start of every round,
  // so guessing can begin without a click.
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const item = list.children[highlightedIdx] as HTMLElement | undefined
    if (!item) return
    // Scroll the list element itself rather than item.scrollIntoView(): that
    // can also scroll ancestors, and the overflow:hidden app root can still be
    // scrolled programmatically, shifting the whole page. Same "nearest" logic.
    if (item.offsetTop < list.scrollTop) {
      list.scrollTop = item.offsetTop
    } else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight
    }
  }, [highlightedIdx])

  const triggerShake = useCallback(() => {
    clearTimeout(shakeTimerRef.current)
    setShaking(false)
    // Reset on next tick so re-triggering restarts the animation
    requestAnimationFrame(() => {
      setWrongFeedback(true)
      setShaking(true)
      shakeTimerRef.current = window.setTimeout(() => {
        setShaking(false)
        setWrongFeedback(false)
      }, 500)
    })
  }, [])

  useEffect(() => () => clearTimeout(shakeTimerRef.current), [])

  const accept = useCallback((city: string) => {
    setSuggestions([])
    setHighlightedIdx(0)
    // Clear the box either way: after a wrong guess the player starts typing
    // the next one straight away (the guess itself stays in the hint bubbles).
    setValue('')
    if (!onSubmit(city)) triggerShake()
    inputRef.current?.focus()
  }, [onSubmit, triggerShake])

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (suggestions.length === 0) return
    // Enter that commits an IME composition (Chinese/Japanese input) must not
    // submit a guess; keyCode 229 covers browsers that clear isComposing first.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setHighlightedIdx(i => Math.min(i + 1, suggestions.length - 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setHighlightedIdx(i => Math.max(i - 1, 0))
        break
      case 'Tab':
        // Just close the list and let focus move on normally — accepting here
        // could submit a wrong guess (penalty) as a side effect of tabbing.
        setSuggestions([])
        break
      case 'Enter':
        e.preventDefault()
        // Stop this keydown from bubbling to window — otherwise the same
        // Enter press that submits a correct guess can also be caught by
        // App.tsx's roundResult "Enter advances round" listener once the
        // phase flips, skipping the result popup entirely.
        e.stopPropagation()
        accept(suggestions[highlightedIdx])
        break
      case 'Escape':
        setSuggestions([])
        break
    }
  }

  return (
    <div style={{
      position: 'relative',
      width: 320,
      animation: shaking ? 'shake 0.45s ease-in-out' : 'none',
    }}>
      <input
        ref={inputRef}
        type="text"
        name="city-guess"
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        inputMode="text"
        spellCheck={false}
        data-lpignore="true"
        data-1p-ignore="true"
        style={{
          width: '100%',
          padding: '0.5rem 0.75rem',
          fontSize: 16,
          boxSizing: 'border-box',
          border: wrongFeedback ? '1px solid #ef4444' : '1px solid #555',
          // The list opens upward (the input sits at the screen bottom), so the
          // input's square corners are the top ones' opposite: the bottom.
          borderRadius: suggestions.length > 0 ? '0 0 4px 4px' : 4,
          background: wrongFeedback ? 'rgba(239,68,68,0.15)' : '#1a1a1a',
          color: '#eee',
          outline: 'none',
          transition: 'border-color 0.15s, background 0.15s',
        }}
      />

      {suggestions.length > 0 && (
        <ul
          ref={listRef}
          style={{
            position: 'absolute',
            bottom: '100%',
            left: 0,
            right: 0,
            margin: 0,
            padding: 0,
            listStyle: 'none',
            background: '#1a1a1a',
            border: '1px solid #555',
            borderBottom: 'none',
            borderRadius: '4px 4px 0 0',
            zIndex: 20,
            maxHeight: 'min(280px, 40dvh)',
            overflowY: 'auto',
          }}
        >
          {suggestions.map((city, i) => (
            <li
              key={city}
              onMouseDown={e => { e.preventDefault(); accept(city) }}
              onMouseEnter={() => setHighlightedIdx(i)}
              style={{
                padding: '0.45rem 0.75rem',
                cursor: 'pointer',
                fontSize: 15,
                color: '#eee',
                background: i === highlightedIdx ? '#2d4a7a' : 'transparent',
                borderTop: i > 0 ? '1px solid #2a2a2a' : 'none',
              }}
            >
              <Highlight text={city} query={value} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
})
