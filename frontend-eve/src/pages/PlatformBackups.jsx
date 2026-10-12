import { useState, useEffect, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import api from '../api/axios.js'
import { backupText, campaignWorkbook } from '../utils/backupExcel.js'
import PlatformAmazonCheck from './PlatformAmazonCheck.jsx'

// Super Admin → Respaldos. Cada noche se guarda solo un respaldo de TODO
// (todas las campañas), y antes de cada borrado uno de esa campaña; quedan en
// Amazon S3, fuera de Railway. Desde aquí: ver cuáles hay, bajarlos al
// computador, sacar el Excel completo de una campaña, y restaurar (todo o una
// campaña) — también desde un archivo bajado antes, por si se perdió todo.

const KIND = {
  auto: { label: 'Automático', className: 'bg-gray-100 text-gray-700' },
  manual: { label: 'Manual', className: 'bg-purple-100 text-purple-700' },
  before: { label: 'Antes de un cambio', className: 'bg-amber-100 text-amber-800' },
}
const DAY = 24 * 3600 * 1000

// "5 oct 2026, 3:02 a. m.", en hora de Colombia (siempre UTC-5).
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
function when(iso) {
  const d = new Date(new Date(iso).getTime() - 5 * 3600 * 1000)
  const h = d.getUTCHours()
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${h % 12 || 12}:${mm} ${h < 12 ? 'a. m.' : 'p. m.'}`
}
const number = (n) => Number(n ?? 0).toLocaleString('es-CO')
const mb = (bytes) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`

function ago(iso, now) {
  const hours = Math.floor((now - new Date(iso).getTime()) / 3600_000)
  if (hours < 1) return 'hace menos de una hora'
  if (hours < 48) return `hace ${hours} h`
  return `hace ${Math.floor(hours / 24)} días`
}

function slug(text) {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'campana'
  )
}

// Los respaldos nuevos se llaman con la fecha y hora de Colombia, el tipo y la
// campaña (2026-10-11_15-59-13_manual_todas_5aae): el archivo bajado se llama
// igual, para casarlo con la carpeta de Amazon si toca buscarlo allá.
const readableId = (id) => /^\d{4}-\d{2}-\d{2}_/.test(id)
const backupFileName = (b) => (readableId(b.id) ? `EVE_${b.id}.gz` : `respaldo-eve-${stamp(b.createdAt)}.gz`)

const stamp = (iso) => {
  const local = new Date(new Date(iso).getTime() - 5 * 3600 * 1000).toISOString()
  return `${local.slice(0, 10)}-${local.slice(11, 13)}${local.slice(14, 16)}`
}

// Con responseType blob/arraybuffer, el mensaje de error del servidor llega como bytes.
async function errorMessage(err, fallback) {
  const data = err.response?.data
  if (data instanceof Blob || data instanceof ArrayBuffer) {
    try {
      const text = data instanceof Blob ? await data.text() : new TextDecoder().decode(data)
      return JSON.parse(text).message ?? fallback
    } catch {
      return fallback
    }
  }
  return data?.message ?? fallback
}

function counts(c) {
  if (!c) return ''
  return `${number(c.coordinators)} coord. · ${number(c.leaders)} líderes · ${number(c.affiliates)} afiliados · ${number(c.users)} usuarios`
}

function PlatformBackups() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('') // qué se está haciendo: 'create' | 'upload' | `dl:<id>` | `xl:<id>`
  const [openId, setOpenId] = useState(null)
  const [preloaded, setPreloaded] = useState(null) // inspección que ya trajo la subida
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const res = await api.get('/platform/backups')
      setData({ ...res.data, now: Date.now() }) // "hace cuánto", medido al cargar
      setError('')
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudieron cargar los respaldos')
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  async function handleCreate() {
    setBusy('create')
    try {
      await api.post('/platform/backups')
      await load()
    } catch (err) {
      alert(err.response?.data?.message ?? 'No se pudo hacer el respaldo')
    } finally {
      setBusy('')
    }
  }

  async function handleUpload(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('upload')
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await api.post('/platform/backups/upload', form)
      await load()
      setPreloaded(res.data)
      setOpenId(res.data.meta.id)
    } catch (err) {
      alert(err.response?.data?.message ?? 'No se pudo leer ese archivo')
    } finally {
      setBusy('')
    }
  }

  // Borrar un respaldo (ej. los de prueba). Avisa más fuerte si es el último
  // automático o el de una campaña eliminada (sin él ya no se puede traer).
  async function remove(b) {
    const lines = [`¿Borrar el respaldo del ${when(b.createdAt)}?`]
    if (b.deletedCampaignId) {
      lines.push('', 'Es el de antes de eliminar una campaña: si lo borras, esa campaña y sus fotos ya no se pueden traer de vuelta.')
    } else if (data.lastAuto?.id === b.id) {
      lines.push('', 'Es el último respaldo automático.')
    }
    lines.push('', 'No toca los datos de la app, solo borra esta copia.')
    if (!window.confirm(lines.join('\n'))) return
    setBusy(`rm:${b.id}`)
    try {
      await api.delete(`/platform/backups/${b.id}`)
      if (openId === b.id) setOpenId(null)
      await load()
    } catch (err) {
      alert(err.response?.data?.message ?? 'No se pudo borrar el respaldo')
    } finally {
      setBusy('')
    }
  }

  async function download(b) {
    setBusy(`dl:${b.id}`)
    try {
      const res = await api.get(`/platform/backups/${b.id}/download`, { responseType: 'blob' })
      saveBlob(res.data, backupFileName(b))
    } catch (err) {
      alert(await errorMessage(err, 'No se pudo descargar el respaldo'))
    } finally {
      setBusy('')
    }
  }

  async function excel(b, campaign) {
    setBusy(`xl:${b.id}`)
    try {
      const res = await api.get(`/platform/backups/${b.id}/download`, { responseType: 'arraybuffer' })
      const text = await backupText(res.data)
      const { wb } = campaignWorkbook(XLSX, text, campaign.id)
      XLSX.writeFile(wb, `eve-${slug(campaign.name)}-${stamp(b.createdAt)}.xlsx`, { compression: true })
    } catch (err) {
      alert(await errorMessage(err, err.message || 'No se pudo armar el Excel'))
    } finally {
      setBusy('')
    }
  }

  if (!data) {
    return error ? (
      <p className="text-sm text-gray-500">
        {error}.{' '}
        <button onClick={load} className="text-purple-600 underline">
          Reintentar
        </button>
      </p>
    ) : (
      <p className="text-sm text-gray-500">Cargando respaldos...</p>
    )
  }

  const last = data.lastAuto
  const stale = !last || data.now - new Date(last.createdAt).getTime() > DAY + 2 * 3600 * 1000

  return (
    <div className="space-y-4">
      <div className={`rounded-lg shadow p-4 ${stale ? 'bg-amber-50 border border-amber-200' : 'bg-white'}`}>
        {last ? (
          <p className={`text-sm font-medium ${stale ? 'text-amber-800' : 'text-green-700'}`}>
            {stale ? '⚠' : '✅'} Último respaldo automático: {when(last.createdAt)} ({ago(last.createdAt, data.now)}) · {mb(last.bytes)}
          </p>
        ) : (
          <p className="text-sm font-medium text-amber-800">⚠ Todavía no hay ningún respaldo automático.</p>
        )}
        {data.nightly?.lastError && <p className="text-xs text-red-700 mt-1">El último intento falló: {data.nightly.lastError}</p>}
        <ul className="text-xs text-gray-600 mt-2 space-y-0.5 list-disc pl-4">
          <li>Cada noche (3 a. m.) se guarda solo un respaldo de todas las campañas. Se guardan los de las últimas 2 semanas.</li>
          <li>Antes de cada borrado (Configuración, eliminar campaña, integrar, restaurar) se guarda uno de esa campaña. Duran 30 días.</li>
          <li>
            {data.store === 's3'
              ? 'Quedan en Amazon, fuera de Railway: si algo le pasa a la base de datos, los respaldos siguen ahí.'
              : 'Quedan en una carpeta del servidor (modo de prueba).'}
          </li>
          <li>
            Fotos: siguen en Amazon y el respaldo guarda dónde está cada una; al restaurar, vuelven a aparecer. El censo nacional no va en
            el respaldo (se vuelve a importar del archivo oficial).
          </li>
        </ul>
        <div className="flex flex-wrap gap-2 mt-3">
          <button
            onClick={handleCreate}
            disabled={!!busy}
            className="text-sm bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700 disabled:opacity-50"
          >
            {busy === 'create' ? 'Guardando respaldo...' : 'Hacer respaldo ahora'}
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={!!busy}
            className="text-sm border border-gray-300 text-gray-700 px-4 py-2 rounded hover:bg-gray-50 disabled:opacity-50"
          >
            {busy === 'upload' ? 'Revisando el archivo...' : 'Subir un respaldo desde el computador'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".gz,application/gzip"
            className="hidden"
            onChange={handleUpload}
            aria-label="Archivo del respaldo"
          />
        </div>
        <p className="text-xs text-gray-500 mt-2">
          💡 De vez en cuando, descarga un respaldo y guárdalo en tu computador o en Drive: si un día se pierde todo, con ese archivo se
          recupera.
        </p>
      </div>

      <PlatformAmazonCheck />

      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}

      <div className="space-y-2">
        {data.backups.length === 0 && <p className="text-sm text-gray-500">No hay respaldos guardados todavía.</p>}
        {data.backups.map((b) => (
          <BackupRow
            key={b.id}
            backup={b}
            busy={busy}
            open={openId === b.id}
            onToggle={() => {
              setPreloaded(null)
              setOpenId(openId === b.id ? null : b.id)
            }}
            preloaded={openId === b.id && preloaded?.meta?.id === b.id ? preloaded : null}
            onDownload={() => download(b)}
            onRemove={() => remove(b)}
            onExcel={(c) => excel(b, c)}
            onRestored={load}
          />
        ))}
      </div>
    </div>
  )
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function BackupRow({ backup: b, busy, open, onToggle, preloaded, onDownload, onExcel, onRemove, onRestored }) {
  const [pickExcel, setPickExcel] = useState(false)
  const kind = b.uploaded ? { label: 'Subido', className: 'bg-blue-100 text-blue-700' } : KIND[b.kind]
  const names = b.campaigns.map((c) => c.name).join(', ') + (b.moreCampaigns ? ` y ${b.moreCampaigns} más` : '')
  const secondary = 'text-xs border border-gray-300 text-gray-700 px-3 py-1.5 rounded hover:bg-gray-50 disabled:opacity-50'

  function handleExcel() {
    if (b.campaigns.length === 1) onExcel(b.campaigns[0])
    else setPickExcel((v) => !v)
  }

  return (
    <div className="bg-white rounded-lg shadow p-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-gray-800">{when(b.createdAt)}</p>
            <span className={`text-xs px-2 py-0.5 rounded-full ${kind?.className ?? ''}`}>{kind?.label ?? b.kind}</span>
          </div>
          {b.reason && <p className="text-xs text-amber-800 mt-0.5">Antes de: {b.reason}</p>}
          <p className="text-xs text-gray-500 mt-0.5">
            {b.scope === 'all' ? 'Todas las campañas' : names} · {mb(b.bytes)}
            {b.by ? ` · por ${b.by}` : ''}
          </p>
          {b.scope === 'all' && <p className="text-xs text-gray-400">{names}</p>}
          {b.uploaded && <p className="text-xs text-blue-700">Subido desde el computador: queda aquí unas horas para restaurarlo.</p>}
          <p
            className="text-[11px] text-gray-400 font-mono break-all"
            title="Así se llama la carpeta en Amazon y el archivo al descargarlo"
          >
            {b.id}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button onClick={onDownload} disabled={!!busy} className={secondary}>
            {busy === `dl:${b.id}` ? 'Descargando...' : 'Descargar'}
          </button>
          <button onClick={handleExcel} disabled={!!busy} className={secondary}>
            {busy === `xl:${b.id}` ? 'Armando Excel...' : 'Excel completo'}
          </button>
          <button
            onClick={onToggle}
            className="text-xs bg-amber-600 text-white px-3 py-1.5 rounded hover:bg-amber-700"
            aria-expanded={open}
          >
            {open ? 'Cerrar' : 'Restaurar…'}
          </button>
          <button
            onClick={onRemove}
            disabled={!!busy}
            className="text-xs text-red-600 px-2 py-1.5 rounded hover:bg-red-50 disabled:opacity-50"
            aria-label={`Borrar el respaldo del ${when(b.createdAt)}`}
          >
            {busy === `rm:${b.id}` ? 'Borrando...' : 'Borrar'}
          </button>
        </div>
      </div>
      {busy === `xl:${b.id}` && (
        <p className="text-xs text-gray-500 mt-2">Armando el Excel en este computador; con muchos afiliados puede tardar un minuto.</p>
      )}
      {pickExcel && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-600">Excel completo de:</span>
          {b.campaigns.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setPickExcel(false)
                onExcel(c)
              }}
              disabled={!!busy}
              className="text-xs text-purple-700 border border-purple-200 bg-purple-50 px-2 py-1 rounded hover:bg-purple-100 disabled:opacity-50"
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      {open && <RestorePanel backup={b} preloaded={preloaded} onRestored={onRestored} />}
    </div>
  )
}

// Qué trae el respaldo, cómo están hoy esas campañas, y restaurar.
function RestorePanel({ backup, preloaded, onRestored }) {
  const [info, setInfo] = useState(preloaded)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [shared, setShared] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [result, setResult] = useState(null)

  useEffect(() => {
    let cancelled = false
    const apply = (d) => {
      setInfo(d)
      // Por defecto: todas las campañas del respaldo, y lo compartido si es uno completo.
      setSelected(new Set(d.campaigns.map((c) => c.id)))
      setShared(d.header.scope === 'all')
    }
    if (preloaded) apply(preloaded)
    else
      api
        .get(`/platform/backups/${backup.id}`)
        .then((res) => !cancelled && apply(res.data))
        .catch((err) => !cancelled && setError(err.response?.data?.message ?? 'No se pudo abrir el respaldo'))
    return () => {
      cancelled = true
    }
  }, [backup.id, preloaded])

  async function handleRestore() {
    setRestoring(true)
    setError('')
    try {
      const res = await api.post(`/platform/backups/${backup.id}/restore`, {
        campaignIds: [...selected],
        includeShared: shared,
        confirm,
      })
      setResult(res.data)
      setConfirm('')
      onRestored()
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudo restaurar')
    } finally {
      setRestoring(false)
    }
  }

  if (error && !info) return <p className="text-sm text-red-600 mt-3">{error}</p>
  if (!info) return <p className="text-sm text-gray-500 mt-3">Abriendo el respaldo...</p>

  if (result) {
    const byId = new Map(info.campaigns.map((c) => [c.id, c.name]))
    return (
      <div className="mt-3 bg-green-50 border border-green-200 rounded p-3 text-sm text-green-800">
        <p className="font-medium mb-1">✅ Restaurado</p>
        <ul className="text-xs space-y-0.5">
          {result.campaigns.map((c) => (
            <li key={c.id}>
              {byId.get(c.id)}: {number(c.rows)} filas en {c.tables} tablas
              {result.created.includes(c.id) ? ' (se volvió a crear; si quedó suspendida, reactívala en Campañas)' : ''}
            </li>
          ))}
          {result.sharedInserted > 0 && <li>Lo compartido: {number(result.sharedInserted)} filas que faltaban</li>}
        </ul>
        {result.safetyBackupId && (
          <p className="text-xs mt-2">
            Antes de restaurar se guardó un respaldo de cómo estaba todo (aparece arriba en la lista, «Antes de un cambio»).
          </p>
        )}
      </div>
    )
  }

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const sharedRows = info.shared.reduce((s, t) => s + t.rows, 0)
  const canRestore = (selected.size > 0 || shared) && confirm.trim().toUpperCase() === 'RESTAURAR' && !restoring

  return (
    <div className="mt-3 border-t border-gray-100 pt-3 space-y-3">
      <p className="text-xs text-gray-600">
        Respaldo del <span className="font-medium">{when(info.header.createdAt)}</span> — {number(info.rows)} filas en total. Marca qué
        quieres traer de vuelta:
      </p>
      <div className="space-y-2">
        {info.campaigns.map((c) => (
          <label key={c.id} className="flex items-start gap-2 border border-gray-200 rounded p-2 cursor-pointer hover:bg-gray-50">
            <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} className="mt-1" />
            <span className="min-w-0 text-sm">
              <span className="font-medium text-gray-800">{c.name}</span>
              <span className="block text-xs text-gray-600">En el respaldo: {counts(c.counts)}</span>
              {c.current ? (
                <span className="block text-xs text-gray-500">
                  Hoy{c.current.name !== c.name ? ` («${c.current.name}»)` : ''}: {counts(c.current.counts)}
                </span>
              ) : (
                <span className="block text-xs text-blue-700">Hoy no existe: se vuelve a crear con todo lo del respaldo.</span>
              )}
            </span>
          </label>
        ))}
        {sharedRows > 0 && (
          <label className="flex items-start gap-2 border border-gray-200 rounded p-2 cursor-pointer hover:bg-gray-50">
            <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="mt-1" />
            <span className="text-sm">
              <span className="font-medium text-gray-800">Lo compartido</span>
              <span className="block text-xs text-gray-600">
                Puestos de votación y registros del censo hechos a mano ({number(sharedRows)}). Solo se agregan los que falten; no se borra
                nada.
              </span>
            </span>
          </label>
        )}
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded p-3 text-xs text-amber-900 space-y-2">
        <p>
          Lo que hoy tienen las campañas marcadas se <strong>reemplaza</strong> por lo del respaldo (lo que se haya hecho después se
          pierde). Antes se guarda un respaldo de cómo están hoy, por si te equivocas de respaldo.
        </p>
        <label className="block">
          Escribe <span className="font-mono font-medium">RESTAURAR</span> para confirmar:
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            className="border border-gray-300 rounded px-3 py-2 text-sm sm:flex-1 bg-white"
            aria-label="Escribe RESTAURAR para confirmar"
          />
          <button
            onClick={handleRestore}
            disabled={!canRestore}
            className="text-sm bg-amber-600 text-white px-4 py-2 rounded hover:bg-amber-700 disabled:opacity-50"
          >
            {restoring ? 'Restaurando...' : 'Restaurar'}
          </button>
        </div>
        {selected.size === 0 && !shared && <p className="text-amber-800">Marca al menos una campaña.</p>}
      </div>
      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}
    </div>
  )
}

export default PlatformBackups
