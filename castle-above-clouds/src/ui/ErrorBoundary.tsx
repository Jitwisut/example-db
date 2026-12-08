import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary] Uncaught UI error:', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: '2rem',
            background: '#090d19',
            color: '#f5f2ea',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <section
            style={{
              maxWidth: '28rem',
              width: '100%',
              padding: '1.5rem',
              borderRadius: '14px',
              background: 'rgba(20, 26, 46, 0.92)',
              border: '1px solid rgba(242, 194, 123, 0.35)',
              display: 'grid',
              gap: '0.85rem',
            }}
          >
            <h1 style={{ margin: 0, fontSize: '1.25rem' }}>Castle Above Clouds</h1>
            <p style={{ margin: 0, opacity: 0.85, lineHeight: 1.55 }}>
              เกิดข้อผิดพลาดที่ไม่คาดคิดในหน้าจอแอปพลิเคชัน / An unexpected display error occurred.
            </p>
            {this.state.message ? (
              <pre
                style={{
                  margin: 0,
                  padding: '0.6rem',
                  borderRadius: '8px',
                  background: 'rgba(0, 0, 0, 0.35)',
                  fontSize: '0.78rem',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {this.state.message}
              </pre>
            ) : null}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => this.setState({ hasError: false, message: '' })}
              >
                ลองใหม่ / Retry
              </button>
              <button type="button" className="btn" onClick={() => window.location.reload()}>
                รีโหลดหน้า / Reload
              </button>
            </div>
          </section>
        </main>
      )
    }

    return this.props.children
  }
}
