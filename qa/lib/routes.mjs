import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { QA_DIR } from './env.mjs'

// La matriz ruta × roles del servidor, la misma que revisa la prueba
// backend-eve/src/qa/route-security.spec.ts (sale de los @Roles del código).
// Así la prueba de la API no tiene una lista aparte que se pueda desactualizar.

const FILE = join(QA_DIR, '..', 'backend-eve', 'src', 'qa', '__snapshots__', 'route-permissions.txt')

export function loadRoutes() {
  return readFileSync(FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const m = /^(\S+)\s+(\S+)\s+(.*)$/.exec(line)
      const roles = m[3].trim() === '(cualquiera con sesión)' ? null : m[3].split(',').map((s) => s.trim())
      return { method: m[1], path: m[2], roles }
    })
}
