import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.jsx'
import { startUpdateWatch } from './utils/appUpdate.js'

// Si se publica una versión nueva mientras EVE está abierta (ver utils/appUpdate.js)
startUpdateWatch()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
