import { useState } from 'react'
import api from '../api/axios.js'
import { browserUploadError, corsHint, tinyPng } from '../utils/s3Check.js'

// Super Admin › Respaldos: probar la conexión con Amazon S3 (la cuenta nueva
// donde van a quedar las fotos y los respaldos). El servidor sube, lee y
// borra un archivo de prueba en los dos buckets; el navegador sube una
// imagencita directo a Amazon (eso prueba el CORS). No toca fotos ni
// respaldos de verdad: todo va en pruebas/ y se borra.
function PlatformAmazonCheck() {
  const [running, setRunning] = useState(false)
  const [steps, setSteps] = useState(null)

  async function browserStep() {
    const origin = window.location.origin
    const label = 'Subida desde el navegador (CORS)'
    let ticket
    try {
      ticket = (await api.post('/platform/storage/s3-check/browser-ticket')).data
    } catch (err) {
      return { id: 'browser', label, ok: false, detail: err.response?.data?.message || 'El servidor no pudo dar el permiso de subida.' }
    }
    const form = new FormData()
    for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v)
    form.append('file', await tinyPng())
    let res
    try {
      res = await fetch(ticket.url, { method: 'POST', body: form })
    } catch {
      return { id: 'browser', label, ok: false, detail: corsHint(origin) }
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return { id: 'browser', label, ok: false, detail: browserUploadError({ status: res.status, body, origin }) }
    }
    try {
      const { data } = await api.post('/platform/storage/s3-check/browser-verify', { key: ticket.key })
      return { id: 'browser', label, ok: data.ok, detail: data.detail }
    } catch (err) {
      return { id: 'browser', label, ok: false, detail: err.response?.data?.message || 'No se pudo comprobar la subida.' }
    }
  }

  async function run() {
    setRunning(true)
    setSteps(null)
    try {
      const { data } = await api.post('/platform/storage/s3-check')
      const list = [...data.steps]
      setSteps([...list, { id: 'browser', label: 'Subida desde el navegador (CORS)', ok: null, detail: 'Probando...' }])
      if (data.steps[0]?.ok) list.push(await browserStep())
      setSteps(list)
    } catch (err) {
      setSteps([{ id: 'error', label: 'Servidor', ok: false, detail: err.response?.data?.message || 'No se pudo hacer la prueba.' }])
    } finally {
      setRunning(false)
    }
  }

  const allOk = steps && !running && steps.every((s) => s.ok)
  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800">Amazon S3 (en preparación)</p>
          <p className="text-xs text-gray-500 mt-0.5">
            Comprueba que la cuenta de Amazon quedó bien conectada: las llaves y los buckets desde el servidor, y la subida directa desde el
            navegador. No toca fotos ni respaldos de verdad.
          </p>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={running}
          className="text-sm bg-gray-800 text-white px-4 py-2 rounded hover:bg-gray-900 disabled:opacity-50 shrink-0"
        >
          {running ? 'Probando...' : 'Probar conexión con Amazon'}
        </button>
      </div>
      {steps && (
        <ul className="mt-3 space-y-1.5" aria-label="Resultado de la prueba con Amazon">
          {steps.map((s) => (
            <li key={s.id} className="flex items-start gap-2 text-sm">
              <span aria-hidden="true" className="shrink-0 w-5 text-center">
                {s.ok === null ? '⏳' : s.ok ? '✅' : '❌'}
              </span>
              <span className="min-w-0">
                <span className="font-medium text-gray-800">{s.label}:</span> <span className="text-gray-700 break-words">{s.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {allOk && <p className="text-sm text-green-700 font-medium mt-3">Todo bien: la cuenta de Amazon está lista para la Fase 1.</p>}
    </div>
  )
}

export default PlatformAmazonCheck
