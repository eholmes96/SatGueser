import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { primaryButtonCompactStyle } from './buttonStyles'

// Catches render errors below it so one bad component shows a recoverable
// card instead of blanking the whole page. Reload is the only recovery: a
// render error can leave game/map state half-built.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Render error:', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        overflowY: 'auto',
        background: '#111',
      }}>
        <div style={{
          background: 'rgba(10,10,10,0.9)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 20,
          padding: '2rem 2.5rem',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '1rem',
          boxSizing: 'border-box',
          maxWidth: 'calc(100vw - 2rem)',
          margin: 'auto',
          textAlign: 'center',
          color: '#fff',
        }}>
          <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 700 }}>Something went wrong</h2>
          <p style={{ margin: 0, fontSize: 14, color: '#aaa', lineHeight: 1.4 }}>
            An unexpected error occurred. Reloading usually fixes it.
          </p>
          <button onClick={() => window.location.reload()} style={primaryButtonCompactStyle}>
            Reload
          </button>
        </div>
      </div>
    )
  }
}
