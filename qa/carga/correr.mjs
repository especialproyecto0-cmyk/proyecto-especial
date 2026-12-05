// La entrada del servicio «carga» en Railway (y en local): TAREA dice qué corre.
//   sembrar   → la campaña de carga con la semilla grande (sembrar.mjs)
//   humo | jornada | pico | quiebre | aguante → k6 con ese escenario (k6/carga.js)
//   simulacro → bloqueo, consulta larga y deadlock para las alarmas del vigía (simulacro.mjs)
// Antes de nada revisa las variables (lib/guardas.js). Nunca escribe la clave.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { CON_K6, revisarVariables } from './lib/guardas.js'

const env = process.env
const malas = revisarVariables(env)
if (malas.length) {
  console.error(`No corre. Falta o está mal:\n- ${malas.join('\n- ')}`)
  process.exit(2)
}
const tarea = env.TAREA.trim()
console.log(`Tarea «${tarea}» en la campaña de carga ${env.CARGA_CAMPANA} · ${new Date().toISOString()}`)

try {
  if (tarea === 'sembrar') await (await import('./sembrar.mjs')).sembrar(env)
  else if (tarea === 'simulacro') await (await import('./simulacro.mjs')).simulacro(env)
  else if (CON_K6.includes(tarea)) {
    const k6 = spawn(env.K6_BIN || 'k6', ['run', '--no-color', '--quiet', '--include-system-env-vars', 'k6/carga.js'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env,
      stdio: 'inherit',
    })
    const codigo = await new Promise((r) => k6.on('close', r))
    const QUE = { 0: 'pasó lo que se acepta', 99: 'no pasó algún límite (ver el resumen)', 108: 'se detuvo: no es la campaña de carga' }
    console.log(`k6 terminó (código ${codigo}): ${QUE[codigo] ?? 'ver arriba'}.`)
    process.exit(codigo ?? 1)
  }
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
