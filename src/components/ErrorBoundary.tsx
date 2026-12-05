import { Component, type ReactNode } from 'react'
import { Mascot } from './Mascot'

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) { console.error(error) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="screen stack center gap-16" style={{ justifyContent: 'center' }}>
        <Mascot layers={2} width={110} />
        <h1 className="t-lg">Algo se quemó en la sartén</h1>
        <p className="t-body mute">Recarga la app para seguir.</p>
        <button type="button" className="btn" onClick={() => location.reload()}>Recargar</button>
      </div>
    )
  }
}
