import { Component } from 'react'

// Si una pantalla no abre: sin conexión (la copia de EVE en el equipo trae la
// del digitador; las demás necesitan internet la primera vez, ver
// utils/appCopy.js) o un error. En vez de quedar en blanco, lo dice y deja
// volver a intentar.
class ScreenBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
        <div role="alert" className="max-w-sm w-full rounded-card bg-surface shadow-card p-6 text-center">
          <p className="text-[17px] font-semibold text-ink">{offline ? 'Sin conexión' : 'No se pudo abrir esta pantalla'}</p>
          <p className="text-[14px] text-ink-2 mt-1">
            {offline ? 'Esta pantalla necesita internet. Vuelve a intentar cuando haya señal.' : 'Revisa la conexión y vuelve a intentar.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 h-11 px-5 rounded-full bg-accent text-white text-[15px] font-medium hover:bg-accent-hover"
          >
            Volver a intentar
          </button>
        </div>
      </div>
    )
  }
}

export default ScreenBoundary
