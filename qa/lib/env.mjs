import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// Configuración de QA: qa/.env.qa (ver .env.example) y, encima, las variables
// de entorno (para correrlo en otra máquina sin tocar el archivo).

export const QA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

function readEnvFile() {
  const file = join(QA_DIR, '.env.qa')
  if (!existsSync(file)) return {}
  const out = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (m && !line.trim().startsWith('#')) out[m[1]] = m[2]
  }
  return out
}

const env = { ...readEnvFile(), ...process.env }

export const API_URL = (env.QA_API_URL || 'http://localhost:3000').replace(/\/$/, '')
export const APP_URL = (env.QA_APP_URL || 'http://localhost:5173').replace(/\/$/, '')
export const WRITE_PROBES = env.QA_WRITE_PROBES === '1'

// Los roles de EVE, con la variable que trae su usuario
export const ROLE_VARS = {
  admin: 'QA_ADMIN',
  supervisor: 'QA_SUPERVISOR',
  viewer: 'QA_VIEWER',
  coordinator: 'QA_COORDINATOR',
  leader: 'QA_LEADER',
  reviewer: 'QA_REVIEWER',
  pedagogo: 'QA_PEDAGOGO',
  pedagogo_afiliados: 'QA_PEDAGOGO_AFILIADOS',
  llamador: 'QA_LLAMADOR',
  superadmin: 'QA_SUPERADMIN',
}

function parseCredential(value) {
  if (!value) return null
  const i = value.indexOf(':')
  if (i < 1) return null
  return { username: value.slice(0, i), password: value.slice(i + 1) }
}

export function credentialFor(role) {
  return parseCredential(env[ROLE_VARS[role]])
}

export const EDIL_ADMIN = parseCredential(env.QA_EDIL_ADMIN)

// La clave de la app de autenticación del Super Admin (verificación en dos
// pasos): la que sale en «Escribe la clave a mano» al activarla
export const SUPERADMIN_2FA = (env.QA_SUPERADMIN_2FA || '').replace(/\s/g, '')
// La sesión del Super Admin que abrió run.mjs, para no pedir un código en cada
// archivo de pruebas (un código no vale dos veces)
export const SUPERADMIN_SESSION = env.QA_SUPERADMIN_SESSION || ''

// Los roles que tienen usuario configurado
export const CONFIGURED_ROLES = Object.keys(ROLE_VARS).filter((r) => credentialFor(r))
