import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import '@fontsource-variable/inter'
import './index.css'
import App from './App.jsx'
import { startUpdateWatch } from './utils/appUpdate.js'
import { registerAppCopy } from './utils/appCopy.js'
import { watchInstall } from './utils/installApp.js'
import api from './api/axios.js'

// Si se publica una versión nueva mientras EVE está abierta (ver utils/appUpdate.js);
// api: para saber cuándo se guardó algo (no se actualiza sola con algo a medias)
startUpdateWatch({ api })
// La copia de EVE en el equipo, para que abra sin internet (ver utils/appCopy.js)
registerAppCopy()
watchInstall()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
