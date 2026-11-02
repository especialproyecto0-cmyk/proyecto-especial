import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import { useCampaignHas } from '../hooks/campaignContext.js'
import { sheetPhoto } from '../utils/sheetPhoto.js'
// La fecha de Colombia sin cargar las herramientas de Excel/PDF al abrir Informes (pesan con datos lentos)
import { bogotaDateInput } from '../utils/accessDeadline.js'
import {
  MAX_SHEETS,
  WHO,
  alsoCounts,
  alsoText,
  countText,
  dataOnlyShown,
  isShown,
  partsFor,
  peopleOf,
  sheetsFilename,
  toggleShown,
} from '../utils/personSheetsPick.js'

// Informes › Fichas para imprimir: muchas fichas en un solo PDF, una por hoja, iguales a «Imprimir
// ficha» (ver utils/personSheetPdf.js). 1) De quién: los coordinadores, los líderes de un
// coordinador o los afiliados de un líder. 2) Qué sale en cada ficha (por defecto, todo); si alguno
// tiene otro rol (una coordinadora que también es líder), sus partes salen aparte, con cuántos son, y
// sale solo lo marcado. Cada ficha se pide al servidor (de a 4 a la vez), por eso hay un tope por
// archivo (MAX_SHEETS).

const AT_ONCE = 4

function Preparing({ done, total, onCancel }) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Preparando las fichas"
        className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-3"
      >
        <p className="text-lg font-semibold text-gray-800">Preparando las fichas…</p>
        <div className="h-2 rounded-full bg-gray-200 overflow-hidden" aria-hidden="true">
          <div className="h-full bg-purple-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <p role="status" className="text-sm text-gray-700">
          <b>
            {done.toLocaleString('es-CO')} de {total.toLocaleString('es-CO')}
          </b>{' '}
          · cuando estén todas, se abre la vista previa para revisarlas y descargar el PDF
        </p>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="text-sm px-4 py-2 rounded border border-gray-300 text-gray-700 hover:bg-gray-50"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}

export default function PersonSheetsReport() {
  const hasPhotos = useCampaignHas('photos')
  const hasCalls = useCampaignHas('calls')
  const hasPersonPhotos = useCampaignHas('personPhotos')
  const [who, setWho] = useState('leaders')
  const [coordinators, setCoordinators] = useState(null)
  const [leaders, setLeaders] = useState(null)
  const [coordinator, setCoordinator] = useState('')
  const [leader, setLeader] = useState('')
  const [affiliates, setAffiliates] = useState(null)
  // Lo marcado: null es todo (también las partes de otro rol que aparezcan al escoger)
  const [shown, setShown] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const cancelled = useRef(false)

  useEffect(() => {
    Promise.all([api.get('/coordinators'), api.get('/leaders')])
      .then(([c, l]) => {
        setCoordinators(c.data ?? [])
        setLeaders(l.data ?? [])
      })
      .catch(() => setError('No se pudo cargar la lista. Vuelve a intentarlo.'))
  }, [])

  // Los afiliados del líder escogido
  useEffect(() => {
    if (who !== 'affiliates' || !leader) return undefined
    let alive = true
    api
      .get(`/affiliates/by-leader/${encodeURIComponent(leader)}`)
      .then((res) => alive && setAffiliates(res.data ?? []))
      .catch(() => alive && setAffiliates([]))
    return () => {
      alive = false
    }
  }, [who, leader])

  const coordinatorList = useMemo(() => peopleOf(coordinators), [coordinators])
  const leadersOfCoordinator = useMemo(
    () => peopleOf((leaders ?? []).filter((l) => l.coordinatorCedula === coordinator)),
    [leaders, coordinator],
  )
  const people = useMemo(() => {
    if (who === 'coordinators') return coordinatorList
    if (who === 'leaders') return coordinator ? leadersOfCoordinator : []
    return leader && affiliates ? peopleOf(affiliates) : []
  }, [who, coordinatorList, coordinator, leadersOfCoordinator, leader, affiliates])
  const also = useMemo(() => alsoCounts(who, people, coordinators, leaders), [who, people, coordinators, leaders])
  const parts = useMemo(() => partsFor(who, hasPersonPhotos, also), [who, hasPersonPhotos, also])

  const coordinatorName = coordinatorList.find((c) => c.cedula === coordinator)?.name ?? ''
  const leaderName = leadersOfCoordinator.find((l) => l.cedula === leader)?.name ?? ''
  const whoText =
    who === 'coordinators'
      ? 'los coordinadores'
      : who === 'leaders'
        ? `los líderes de ${coordinatorName}`
        : `los afiliados de ${leaderName}`
  const ready = who === 'coordinators' || (who === 'leaders' ? Boolean(coordinator) : Boolean(leader && affiliates))
  const summary = ready ? countText(people.length, whoText, parts, shown) : null

  function pickWho(id) {
    setWho(id)
    setShown(null)
    setLeader('')
    setAffiliates(null)
  }

  async function generate() {
    cancelled.current = false
    const total = people.length
    setProgress({ done: 0, total })
    const withPhoto = hasPersonPhotos && isShown(shown, 'photo')
    const out = new Array(total)
    let next = 0
    let done = 0
    async function worker() {
      while (next < total && !cancelled.current) {
        const i = next++
        const { cedula } = people[i]
        const [detail, photo] = await Promise.all([
          api.get(`/lookup/person/${encodeURIComponent(cedula)}`).then((r) => r.data),
          withPhoto ? sheetPhoto(cedula) : null,
        ])
        out[i] = { detail, photo }
        done += 1
        if (!cancelled.current) setProgress({ done, total })
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, total) }, worker))
      if (cancelled.current) return
      const { printPersonSheets } = await import('../utils/personSheetPdf.js')
      const ofName = who === 'leaders' ? coordinatorName : who === 'affiliates' ? leaderName : ''
      printPersonSheets(out, { hasPhotos, hasCalls }, { filename: sheetsFilename(who, ofName, bogotaDateInput()), keepParts: shown })
    } catch {
      setError('No se pudieron preparar todas las fichas. Vuelve a intentarlo.')
    } finally {
      setProgress(null)
    }
  }

  const select =
    'w-full sm:w-72 border border-gray-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-purple-400'
  const pill = 'text-xs px-2.5 py-1 rounded-full border border-purple-200 text-purple-700 hover:bg-purple-50'
  const box = (p) => {
    const on = isShown(shown, p.id)
    return (
      <label
        key={p.id}
        className={`flex items-center gap-2.5 text-sm rounded-lg border px-3 py-2.5 cursor-pointer ${
          on ? 'border-purple-200 bg-purple-50/50 text-gray-800' : 'border-gray-200 text-gray-600'
        }`}
      >
        <input
          type="checkbox"
          checked={on}
          onChange={() => setShown((s) => toggleShown(s, parts, p.id))}
          className="accent-purple-600 w-4 h-4"
        />
        {p.label}
      </label>
    )
  }
  const otherRoles = ['coordinator', 'leader']
    .map((role) => ({ role, parts: parts.filter((p) => p.group === role) }))
    .filter((g) => g.parts.length > 0)

  return (
    <div>
      <div className="bg-white rounded-lg shadow p-4 mb-4 space-y-4">
        <div>
          <p className="font-medium text-gray-800 mb-1">Fichas para imprimir</p>
          <p className="text-xs text-gray-500">
            Muchas fichas en un solo PDF, una por hoja, iguales a «Imprimir ficha». Escoges de quién y qué sale en cada una. Hasta{' '}
            {MAX_SHEETS} por archivo.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-800">1. ¿De quién?</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="De quién">
            {Object.entries(WHO).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={who === id}
                onClick={() => pickWho(id)}
                className={`text-sm px-3.5 py-2 rounded-full border ${
                  who === id
                    ? 'border-purple-600 bg-purple-50 text-purple-700 font-medium'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {who !== 'coordinators' && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 sm:flex-none">
                <label htmlFor="fichas-coordinador" className="block text-xs text-gray-500 mb-1">
                  Coordinador
                </label>
                <select
                  id="fichas-coordinador"
                  value={coordinator}
                  onChange={(e) => {
                    setCoordinator(e.target.value)
                    setLeader('')
                    setAffiliates(null)
                  }}
                  className={select}
                >
                  <option value="">{coordinators ? 'Escoge un coordinador' : 'Cargando…'}</option>
                  {coordinatorList.map((c) => (
                    <option key={c.cedula} value={c.cedula}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {who === 'affiliates' && (
                <div className="min-w-0 flex-1 sm:flex-none">
                  <label htmlFor="fichas-lider" className="block text-xs text-gray-500 mb-1">
                    Líder
                  </label>
                  <select
                    id="fichas-lider"
                    value={leader}
                    disabled={!coordinator}
                    onChange={(e) => {
                      setLeader(e.target.value)
                      setAffiliates(null)
                    }}
                    className={`${select} disabled:bg-gray-50 disabled:text-gray-400`}
                  >
                    <option value="">{coordinator ? 'Escoge un líder' : 'Primero el coordinador'}</option>
                    {leadersOfCoordinator.map((l) => (
                      <option key={l.cedula} value={l.cedula}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-gray-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium text-gray-800">2. ¿Qué sale en cada ficha?</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShown(null)} className={pill}>
                Todo
              </button>
              <button type="button" onClick={() => setShown(dataOnlyShown())} className={pill}>
                Solo los datos
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{parts.filter((p) => !p.group).map(box)}</div>
          {otherRoles.map((g) => (
            <div key={g.role} className="space-y-2 pt-1">
              <p className="text-xs text-gray-600">{alsoText(g.role, also[g.role], people.length)}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{g.parts.map(box)}</div>
            </div>
          ))}
          <p className="text-xs text-gray-500">Sale lo que marques, en todas. El nombre y la cédula salen siempre.</p>
        </div>

        <div className="border-t border-gray-100 pt-4 flex flex-wrap items-center justify-between gap-3">
          {summary ? (
            <p className={`text-sm ${summary.ok ? 'text-gray-800' : 'text-amber-800'}`}>
              <b className="font-semibold">{summary.text}</b>
              {summary.detail && <span className="text-gray-500"> · {summary.detail}</span>}
            </p>
          ) : (
            <p className="text-sm text-gray-500">
              {who === 'leaders'
                ? 'Escoge un coordinador.'
                : who === 'affiliates'
                  ? leader
                    ? 'Cargando…'
                    : 'Escoge un coordinador y un líder.'
                  : 'Cargando…'}
            </p>
          )}
          <button
            type="button"
            onClick={generate}
            disabled={!summary?.ok || Boolean(progress)}
            className="text-sm font-medium px-5 py-2.5 rounded-lg bg-purple-600 text-white hover:bg-purple-700 disabled:opacity-40"
          >
            Ver las fichas
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
      <p className="text-xs text-gray-500">
        Para listas largas (por ejemplo, todos los afiliados de un coordinador) están los informes de Planillas.
      </p>
      {progress && (
        <Preparing
          done={progress.done}
          total={progress.total}
          onCancel={() => {
            cancelled.current = true
            setProgress(null)
          }}
        />
      )}
    </div>
  )
}
