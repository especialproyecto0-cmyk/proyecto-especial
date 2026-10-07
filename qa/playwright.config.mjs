import { defineConfig, devices } from '@playwright/test'
import { APP_URL } from './lib/env.mjs'

// Pruebas de punta a punta: un navegador entra con cada rol y recorre la app.
// Solo consultan: e2e/lib.mjs bloquea en el navegador cualquier intento de
// guardar, cambiar o borrar (y la prueba lo reporta).

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 2,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'report/e2e.json' }]],
  use: {
    baseURL: APP_URL,
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    geolocation: { latitude: 10.9685, longitude: -74.7813 }, // Barranquilla
    permissions: ['geolocation'],
  },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
    // Medidas de un iPhone 13, en el navegador que hay instalado
    { name: 'celular', use: { ...devices['iPhone 13'], browserName: 'chromium', defaultBrowserType: 'chromium' } },
  ],
})
