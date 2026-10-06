import { useState } from 'react'
import api from '../api/axios.js'
import { SUGGESTED_FORMATS, captureFormat, currentUser } from '../utils/reportFormats.js'

// Formatos guardados de Informes (ver utils/reportFormats.js): la fila de
// formatos para abrir con un clic, y la barra para guardar el informe abierto como formato.

const normalize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

function FormatChip({ format, reportLabel, onOpen, onDelete }) {
  return (
    <span
      className={`shrink-0 inline-flex items-center rounded-full border text-xs ${
        format.id ? 'border-purple-300 bg-purple-50 text-purple-800' : 'border-gray-200 bg-white text-gray-700'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(format)}
        className="pl-3 pr-2 py-1.5 hover:underline text-left"
        title={`Abre: ${reportLabel}`}
      >
        {format.id ? '★ ' : ''}
        {format.name}
      </button>
      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(format)}
          className="pr-2.5 pl-1 py-1.5 text-purple-400 hover:text-red-600"
          aria-label={`Borrar el formato ${format.name}`}
        >
          ✕
        </button>
      )}
    </span>
  )
}

// Fila de formatos: los del equipo (★) y los sugeridos. Con texto en el buscador, solo los que coinciden.
export function FormatsBar({ formats, reportsBySlug, search, onOpen, onDelete }) {
  const user = currentUser()
  const all = [...formats, ...SUGGESTED_FORMATS].filter((f) => reportsBySlug[f.reportSlug])
  const q = normalize(search.trim())
  const shown = q ? all.filter((f) => normalize(f.name).includes(q) || normalize(reportsBySlug[f.reportSlug].label).includes(q)) : all
  if (shown.length === 0) return null
  const deletable = (f) => f.id && (user?.role === 'admin' || (user?.role === 'supervisor' && f.createdBy === user?.username))

  return (
    <div className="mb-4">
      <p className="text-xs font-medium text-gray-500 mb-1.5">
        {q ? 'Formatos que coinciden' : 'Formatos — el informe ya ordenado y armado, con un clic'}
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 sm:flex-wrap">
        {shown.map((f) => (
          <FormatChip
            key={f.id ?? `s-${f.name}`}
            format={f}
            reportLabel={reportsBySlug[f.reportSlug].label}
            onOpen={onOpen}
            onDelete={deletable(f) ? onDelete : null}
          />
        ))}
      </div>
    </div>
  )
}

// "Guardar formato" del informe abierto (Admin y Supervisor)
export function SaveFormatBar({ report, onSaved }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    setMessage('')
    try {
      const { data } = await api.post('/report-formats', captureFormat(name, report.slug))
      setOpen(false)
      setName('')
      setMessage(`Guardado: «${data.name}». Ya le sale a todo el equipo en Formatos.`)
      onSaved()
    } catch (err) {
      setMessage(err.response?.data?.message ?? 'No se pudo guardar el formato')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mb-3">
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-dashed border-purple-200 rounded-lg px-3 py-2">
          <p className="text-xs text-gray-500">
            ¿Lo vas a usar seguido? Guarda cómo sale (orden, agrupación, columnas y papel) con un nombre. Los filtros se eligen cada vez.
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-xs font-medium text-purple-700 hover:text-purple-900 shrink-0"
          >
            ★ Guardar formato
          </button>
        </div>
      ) : (
        <form onSubmit={save} className="flex flex-wrap items-center gap-2 bg-white border border-purple-200 rounded-lg px-3 py-2">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            placeholder={`Nombre, ej. "${report.label} — Día D"`}
            aria-label="Nombre del formato"
            className="flex-1 min-w-48 border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-purple-400"
          />
          <button
            type="submit"
            disabled={saving || name.trim().length < 2}
            className="bg-purple-600 text-white text-sm px-3 py-1.5 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="text-sm text-gray-500 px-2">
            Cancelar
          </button>
          <p className="w-full text-[11px] text-gray-400">
            Se guarda el orden de este informe y el papel y las columnas de su última vista previa. Lo ve todo el que entra a Informes.
          </p>
        </form>
      )}
      {message && <p className="text-xs text-purple-700 mt-1.5">{message}</p>}
    </div>
  )
}
