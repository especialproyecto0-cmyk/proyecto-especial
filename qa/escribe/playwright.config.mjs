import { defineConfig, devices } from '@playwright/test'
import { join } from 'node:path'
import { APP_URL, QA_DIR } from '../lib/env.mjs'

// Navegador de la QA que escribe (npm run qa -- escribe): contra la copia local, de a una prueba
// por vez y en orden (lo que crea una lo usa la siguiente). Las de celular van en *.celular.spec.mjs.

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  outputDir: join(QA_DIR, 'test-results', 'escribe'),
  reporter: [['list'], ['json', { outputFile: join(QA_DIR, 'report', 'escribe-e2e.json') }]],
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
    {
      name: 'computador',
      testIgnore: /\.celular\.spec\.mjs$/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } },
    },
    {
      name: 'celular',
      testMatch: /\.celular\.spec\.mjs$/,
      use: { ...devices['iPhone 13'], browserName: 'chromium', defaultBrowserType: 'chromium' },
    },
  ],
})
