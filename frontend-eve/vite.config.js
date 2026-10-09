import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import process from 'node:process'

// Número de la versión publicada: cambia con cada publicación (en Vercel, el
// commit). La app lo compara con /version.json para saber si quedó vieja
// mientras alguien la tenía abierta (ver src/utils/appUpdate.js).
const APP_VERSION = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || `local-${Date.now()}`

function versionFile() {
  return {
    name: 'eve-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION }) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile()],
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(APP_VERSION) },
  // El PDF completo de un informe grande se arma en un worker (src/workers/pdfWorker.js);
  // como módulo, para que pueda partir sus dependencias igual que el resto de la app.
  worker: { format: 'es' },
  server: {
    // host: true expone el server en la red local (no solo localhost), para
    // poder abrir la app desde el celular por wifi durante desarrollo —
    // "npm run dev" imprime también la URL de red (ej. http://192.168.1.5:5173).
    host: true,
  },
})