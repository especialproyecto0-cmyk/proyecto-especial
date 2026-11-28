import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import process from 'node:process'
import { readFileSync } from 'node:fs'

// Número de la versión publicada: cambia con cada publicación (en Vercel, el
// commit). La app lo compara con /version.json para saber si quedó vieja
// mientras alguien la tenía abierta (ver src/utils/appUpdate.js).
const APP_VERSION = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || `local-${Date.now()}`

// Los encabezados de seguridad de las pantallas: los manda Vercel (vercel.json) y, los mismos, el servidor local, para
// ver y probar lo que queda montado. Que otro sitio no pueda meter EVE en un marco (para engañar a alguien con clics
// encima), que el navegador no adivine el tipo de un archivo, que la dirección completa no viaje a otros sitios, y la
// cámara y la ubicación solo para EVE (docs/contexto.md, punto 53, tema 11).
const SECURITY_HEADERS = Object.fromEntries(
  (JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')).headers ?? [])
    .filter((rule) => rule.source === '/(.*)')
    .flatMap((rule) => rule.headers.map((h) => [h.key, h.value])),
)

function versionFile() {
  return {
    name: 'eve-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION }) })
    },
  }
}

// La copia de EVE en el equipo, para que abra sin internet (ver sw/sw.js): el
// sw.js con la lista de lo que se guarda al abrir EVE — la entrada, la
// pantalla del digitador y la del coordinador (Digitar) con todo lo que
// cargan, sus estilos, las letras y los íconos: así abren sin señal aunque
// en ese equipo nunca se hayan abierto con esta versión. Lo demás (informes,
// PDF, mapas…) se guarda al usarlo. Nada del servidor de datos.
const COPY_SCREENS = /(DigitizerDashboard|CoordinatorHome)\.jsx$/
const COPY_PUBLIC = [
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  // Los del modo discreto (ver docs/adr/0011): también abren sin internet
  '/neutral.webmanifest',
  '/neutral/favicon.svg',
  '/neutral/icon-192.png',
  '/neutral/icon-512.png',
  '/neutral/icon-maskable-512.png',
  '/neutral/apple-touch-icon.png',
]
const COPY_MAX_ASSET = 200_000

function appCopy() {
  return {
    name: 'eve-app-copy',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = new Set(COPY_PUBLIC)
      const seen = new Set()
      const add = (chunk) => {
        if (!chunk || seen.has(chunk.fileName)) return
        seen.add(chunk.fileName)
        files.add(`/${chunk.fileName}`)
        for (const css of chunk.viteMetadata?.importedCss ?? []) files.add(`/${css}`)
        for (const imported of chunk.imports) add(bundle[imported])
      }
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && (file.isEntry || COPY_SCREENS.test(file.facadeModuleId ?? ''))) add(file)
        if (file.type === 'asset' && /\.(woff2|svg|png)$/.test(file.fileName) && file.source.length <= COPY_MAX_ASSET) files.add(`/${file.fileName}`)
      }
      const source = readFileSync(new URL('./sw/sw.js', import.meta.url), 'utf8').replace(
        'const COPY = self.__EVE_COPY__',
        `const COPY = ${JSON.stringify({ version: APP_VERSION, files: [...files].sort() })}`,
      )
      if (source.includes('__EVE_COPY__')) this.error('sw.js: no se pudo poner la lista de la copia')
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), versionFile(), appCopy()],
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(APP_VERSION) },
  // El PDF completo de un informe grande se arma en un worker (src/workers/pdfWorker.js);
  // como módulo, para que pueda partir sus dependencias igual que el resto de la app.
  worker: { format: 'es' },
  server: {
    // host: true expone el server en la red local (no solo localhost), para
    // poder abrir la app desde el celular por wifi durante desarrollo —
    // "npm run dev" imprime también la URL de red (ej. http://192.168.1.5:5173).
    host: true,
    headers: SECURITY_HEADERS,
  },
  preview: { headers: SECURITY_HEADERS },
})