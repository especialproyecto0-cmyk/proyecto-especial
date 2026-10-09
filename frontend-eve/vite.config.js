import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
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