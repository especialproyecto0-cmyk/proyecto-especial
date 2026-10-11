import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import '@fontsource-variable/inter'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/newsreader'
import './index.css'
import App from './App.jsx'
import { startUpdateWatch } from './utils/appUpdate.js'

// Propuestas de diseño (ver index.css): ?tema=cupertino|noche|editorial lo
// prueba y lo recuerda en este navegador; ?tema= (vacío) vuelve al de siempre.
function applyTheme() {
  const THEMES = ['cupertino', 'noche', 'editorial']
  let theme = null
  try {
    const asked = new URLSearchParams(window.location.search).get('tema')
    if (asked !== null) localStorage.setItem('eve-tema', asked)
    theme = asked ?? localStorage.getItem('eve-tema')
  } catch {
    // sin almacenamiento (modo privado): el tema de siempre
  }
  if (THEMES.includes(theme)) document.documentElement.dataset.theme = theme
}
applyTheme()

// Si se publica una versión nueva mientras EVE está abierta (ver utils/appUpdate.js)
startUpdateWatch()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
