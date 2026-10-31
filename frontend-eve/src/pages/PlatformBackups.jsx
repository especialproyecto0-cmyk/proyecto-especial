import { useState, useEffect, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import api from '../api/axios.js'
import { backupText, campaignWorkbook } from '../utils/backupExcel.js'
import {
  KINDS,
  agoText,
  backupIcon,
  backupTitle,
  campaignOptionLabel,
  campaignOptions,
  copyAge,
  expiryText,
  filterBackups,
  fullText,
  groupByDay,
  kindCounts,
  newestFull,
  number,
  protection,
  scopeText,
  shortDate,
  size,
  timeText,
  whenText,
  ofText,
  COPY_STALE_DAYS,
} from '../utils/backupList.js'
import useIsPhone from '../hooks/useIsPhone.js'
import useConfirm from '../hooks/useConfirm.jsx'
import PlatformAmazonCheck from './PlatformAmazonCheck.jsx'
import BackupRestoreSheet from './BackupRestoreSheet.jsx'
import PersonRestoreSheet from './PersonRestoreSheet.jsx'
import MoreMenu from './MoreMenu.jsx'
import Sheet from './Sheet.jsx'

// Super Admin → Respaldos. Cada noche se guarda solo un respaldo de TODO
// (todas las campañas), y antes de cada borrado uno de esa campaña; quedan en
// Amazon S3, fuera de Railway. Arriba, de un vistazo, si estás protegido (el
// de anoche, Amazon y la copia en tu computador); abajo, la lista por día:
// restaurar (por pasos, viendo qué vuelve y qué se pierde), bajar el
// archivo, sacar el Excel de una campaña o borrarlo. «Restaurar personas»
// trae solo unas cédulas, sin tocar lo demás (ver PersonRestoreSheet).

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

const stamp = (iso) => {
  const local = new Date(new Date(iso).getTime() - 5 * 3600 * 1000).toISOString()
  return `${local.slice(0, 10)}-${local.slice(11, 13)}${local.slice(14, 16)}`
}

// Los respaldos nuevos se llaman con la fecha y hora de Colombia, el tipo y la
// campaña (2026-10-11_15-59-13_manual_todas_5aae): el archivo bajado se llama
// igual, para casarlo con la carpeta de Amazon si toca buscarlo allá.
const readableId = (id) => /^\d{4}-\d{2}-\d{2}_/.test(id)
const backupFileName = (b) => (readableId(b.id) ? `EVE_${b.id}.gz` : `respaldo-eve-${stamp(b.createdAt)}.gz`)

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

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function PlatformBackups() {
  const phone = useIsPhone()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('') // qué se está haciendo: 'create' | 'upload' | `dl:<id>` | `xl:<id>` | `rm:<id>`
  const [toast, setToast] = useState(null) // { tone: 'ok' | 'error', text }
  // { kind: 'restore', backup, preloaded? } | { kind: 'details' | 'excel', backup } | { kind: 'amazon' }
  const [dialog, setDialog] = useState(null)
  const [how, setHow] = useState(false)
  const [kind, setKind] = useState('all')
  const [campaignId, setCampaignId] = useState(null)
  const [confirm, confirmDialog] = useConfirm()
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    try {
      const res = await api.get('/platform/backups')
      setData({ ...res.data, now: new Date().toISOString() }) // "hace cuánto", medido al cargar
      setError('')
    } catch (err) {
      setError(err.response?.data?.message ?? 'No se pudieron cargar los respaldos')
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial async estándar (setState llega después del await)
    load()
  }, [load])

  // Los avisos de que algo salió bien se quitan solos; los errores, no
  useEffect(() => {
    if (toast?.tone !== 'ok') return
    const timer = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(timer)
  }, [toast])

  const fail = (text) => setToast({ tone: 'error', text })

  async function create() {
    setBusy('create')
    try {
      await api.post('/platform/backups')
      await load()
      setToast({ tone: 'ok', text: 'Listo: se guardó un respaldo de todas las campañas.' })
    } catch (err) {
      fail(err.response?.data?.message ?? 'No se pudo hacer el respaldo')
    } finally {
      setBusy('')
    }
  }

  async function upload(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy('upload')
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await api.post('/platform/backups/upload', form)
      await load()
      setDialog({ kind: 'restore', backup: res.data.meta, preloaded: res.data })
    } catch (err) {
      fail(err.response?.data?.message ?? 'No se pudo leer ese archivo')
    } finally {
      setBusy('')
    }
  }

  async function download(b) {
    setBusy(`dl:${b.id}`)
    try {
      const res = await api.get(`/platform/backups/${b.id}/download`, { responseType: 'blob' })
      saveBlob(res.data, backupFileName(b))
      setToast({ tone: 'ok', text: `Se bajó ${backupFileName(b)}. Guárdalo fuera del computador también (Drive o una USB).` })
      await load()
    } catch (err) {
      fail(await errorMessage(err, 'No se pudo descargar el respaldo'))
    } finally {
      setBusy('')
    }
  }

  async function excel(b, campaign) {
    setDialog(null)
    setBusy(`xl:${b.id}`)
    try {
      const res = await api.get(`/platform/backups/${b.id}/download`, { params: { for: 'excel' }, responseType: 'arraybuffer' })
      const text = await backupText(res.data)
      const { wb } = campaignWorkbook(XLSX, text, campaign.id)
      XLSX.writeFile(wb, `eve-${slug(campaign.name)}-${stamp(b.createdAt)}.xlsx`, { compression: true })
    } catch (err) {
      fail(await errorMessage(err, err.message || 'No se pudo armar el Excel'))
    } finally {
      setBusy('')
    }
  }

  // Borrar un respaldo (ej. los de prueba). Avisa más fuerte si es el de una
  // campaña eliminada (sin él ya no se puede traer) o el último con datos.
  async function remove(b) {
    const gone = b.onlyCopy ? b.campaigns.find((c) => c.id === b.deletedCampaignId)?.name : null
    let message = 'No toca los datos de la app, solo borra esta copia.'
    if (b.onlyCopy)
      message = `Es el de antes de eliminar la campaña «${gone ?? ''}»: si lo borras, esa campaña y sus fotos ya no se pueden traer de vuelta.`
    else if (b.lastWithData) message = `Es el último de cada noche con afiliados. ${message}`
    const ok = await confirm({
      title: `¿Borrar el respaldo ${ofText(b.createdAt, data.now)}?`,
      message,
      confirmLabel: b.onlyCopy ? 'Borrar para siempre' : 'Borrar',
      danger: true,
    })
    if (!ok) return
    setBusy(`rm:${b.id}`)
    try {
      await api.delete(`/platform/backups/${b.id}`)
      await load()
      setToast({ tone: 'ok', text: 'Se borró el respaldo.' })
    } catch (err) {
      fail(err.response?.data?.message ?? 'No se pudo borrar el respaldo')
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

  const actions = {
    restore: (b) => setDialog({ kind: 'restore', backup: b }),
    people: (b) => setDialog({ kind: 'people', backup: b }),
    details: (b) => setDialog({ kind: 'details', backup: b }),
    download,
    excel: (b) => (b.campaigns.length === 1 ? excel(b, b.campaigns[0]) : setDialog({ kind: 'excel', backup: b })),
    remove,
  }

  return (
    <div className="space-y-4">
      <Status
        data={data}
        phone={phone}
        busy={busy}
        how={how}
        onHow={() => setHow((v) => !v)}
        onCreate={create}
        onUpload={() => fileRef.current?.click()}
        onDownload={download}
        onAmazon={() => setDialog({ kind: 'amazon' })}
      />
      <input
        ref={fileRef}
        type="file"
        accept=".gz,application/gzip"
        className="hidden"
        onChange={upload}
        aria-label="Archivo del respaldo"
      />
      {busy === 'upload' && <p className="text-sm text-gray-600">Revisando el archivo…</p>}
      {data.backups.length > 0 && (
        <section aria-label="Restaurar personas" className="bg-white rounded-lg shadow p-4 flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[220px]">
            <p className="text-[15px] font-semibold text-gray-900">¿Se borró o se dañó alguien?</p>
            <p className="text-sm text-gray-600">
              Trae de un respaldo a una persona o una lista (con sus afiliados, si era líder), sin restaurar toda la campaña.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDialog({ kind: 'people', backup: null })}
            className="h-10 px-4 rounded-full border border-purple-600 text-purple-700 text-sm font-semibold hover:bg-purple-50"
          >
            Restaurar personas…
          </button>
        </section>
      )}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{error}</p>}

      <BackupList
        data={data}
        phone={phone}
        busy={busy}
        kind={kind}
        onKind={setKind}
        campaignId={campaignId}
        onCampaign={setCampaignId}
        actions={actions}
      />

      {dialog?.kind === 'restore' && (
        <BackupRestoreSheet
          key={dialog.backup.id}
          backup={dialog.backup}
          preloaded={dialog.preloaded ?? null}
          now={data.now}
          onClose={() => setDialog(null)}
          onRestored={load}
        />
      )}
      {dialog?.kind === 'people' && (
        <PersonRestoreSheet
          backups={data.backups}
          live={data.campaigns}
          now={data.now}
          initialBackup={dialog.backup}
          onClose={() => setDialog(null)}
          onRestored={load}
        />
      )}
      {dialog?.kind === 'details' && <DetailsSheet backup={dialog.backup} now={data.now} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'excel' && (
        <Sheet
          title="Excel de una campaña"
          subtitle={`Del respaldo ${ofText(dialog.backup.createdAt, data.now)}`}
          onClose={() => setDialog(null)}
        >
          <p className="text-sm text-gray-600">Se arma en este computador; con muchos afiliados puede tardar un minuto.</p>
          <div className="mt-3 space-y-2">
            {dialog.backup.campaigns.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => excel(dialog.backup, c)}
                className="w-full flex items-center justify-between gap-3 h-12 px-4 rounded-xl bg-gray-100 text-left text-[15px] font-medium text-gray-800 hover:bg-gray-200"
              >
                <span className="truncate">{c.name}</span>
                <span className="text-xs font-normal text-gray-500 shrink-0">{number(c.affiliates)} afiliados</span>
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {dialog?.kind === 'amazon' && (
        <Sheet title="Revisar la conexión con Amazon" onClose={() => setDialog(null)} wide>
          <PlatformAmazonCheck />
        </Sheet>
      )}
      {confirmDialog}
      {toast && <Toast toast={toast} onClose={() => setToast(null)} />}
    </div>
  )
}

const HEADLINE = {
  ok: { tone: 'text-green-700', text: '✓ Todo protegido' },
  local: { tone: 'text-amber-700', text: '⚠ Modo de prueba' },
  none: { tone: 'text-amber-700', text: '⚠ Todavía no hay respaldo de cada noche' },
  stale: { tone: 'text-amber-700', text: '⚠ Anoche no se hizo el respaldo' },
  error: { tone: 'text-red-700', text: '⚠ El respaldo de cada noche está fallando' },
}

// Arriba: ¿estás protegido? El de anoche, Amazon, y la copia en tu computador
function Status({ data, phone, busy, how, onHow, onCreate, onUpload, onDownload, onAmazon }) {
  const state = protection(data)
  const problem = state !== 'ok'
  const head = HEADLINE[state]
  const last = data.lastAuto
  const autoCount = data.backups.filter((b) => b.kind === 'auto' && !b.uploaded).length
  const copy = copyAge(data.lastCopy, data.now)
  const newest = newestFull(data.backups)
  const s3 = data.store === 's3'

  const sub = {
    ok: 'Los respaldos quedan en Amazon, fuera del servidor.',
    local: 'Los respaldos quedan en una carpeta del servidor, no en Amazon.',
    none: 'El primero se hace solo a las 3 a. m. Si no quieres esperar, haz uno ahora.',
    stale: last
      ? `El último es ${ofText(last.createdAt, data.now)} (${agoText(last.createdAt, data.now)}). Revisa la conexión con Amazon o haz uno ahora.`
      : '',
    error: `El último intento falló: ${data.nightly?.lastError}`,
  }[state]

  const createButton = (
    <button
      type="button"
      onClick={onCreate}
      disabled={!!busy}
      className={`h-10 px-4 rounded-full bg-purple-600 text-white text-sm font-semibold hover:bg-purple-700 disabled:opacity-50 ${phone ? 'w-full mt-3' : 'shrink-0'}`}
    >
      {busy === 'create' ? 'Guardando respaldo…' : 'Hacer respaldo ahora'}
    </button>
  )
  // En el celular, "Hacer respaldo ahora" va en ⋯ si todo está bien (el de cada noche se hace solo)
  // …y Amazon también, si está conectado (arriba ya lo dice)
  const amazonInMenu = phone && s3
  const menu = [
    ...(phone && !problem ? [{ label: 'Hacer respaldo ahora', onClick: onCreate, disabled: !!busy }] : []),
    ...(amazonInMenu ? [{ label: 'Revisar la conexión con Amazon', onClick: onAmazon }] : []),
    { label: '⬆ Subir un respaldo desde el computador', onClick: onUpload, disabled: !!busy },
  ]

  return (
    <section aria-label="Estado de los respaldos" className="bg-white rounded-lg shadow p-4">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 className={`text-lg font-semibold ${head.tone}`}>{head.text}</h2>
          <p className="text-sm text-gray-600 mt-0.5 break-words">
            {sub}{' '}
            <button type="button" onClick={onHow} aria-expanded={how} className="text-purple-700 underline whitespace-nowrap">
              ¿Cómo funcionan?
            </button>
          </p>
        </div>
        {!phone && createButton}
        <MoreMenu label="Más opciones de respaldos" title="Respaldos" items={menu} />
      </div>
      {phone && problem && createButton}

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <Stat
          label="Respaldo de cada noche"
          warn={state === 'none' || state === 'stale' || state === 'error'}
          value={last ? `${whenText(last.createdAt, data.now).replace(/^./, (c) => c.toUpperCase())}` : 'Todavía no hay'}
          detail={`${autoCount} guardado${autoCount === 1 ? '' : 's'} · se guardan 2 semanas`}
        />
        {!amazonInMenu && (
          <Stat
            label="Amazon"
            warn={!s3}
            value={s3 ? 'Conectado ✓' : 'Carpeta del servidor'}
            action={
              <button type="button" onClick={onAmazon} className="text-sm text-purple-700 underline">
                Revisar conexión
              </button>
            }
          />
        )}
        <Stat
          label="Copia en tu computador"
          warn={copy.stale}
          value={
            copy.days === null ? 'Ninguna todavía' : copy.days === 0 ? 'De hoy' : copy.days === 1 ? 'De ayer' : `De hace ${copy.days} días`
          }
          detail={
            data.lastCopy ? (
              <>
                Respaldo del {shortDate(data.lastCopy.backupCreatedAt, data.now)}
                {copy.stale && <span className="block">Conviene bajar uno cada {COPY_STALE_DAYS} días</span>}
              </>
            ) : (
              'Baja uno y guárdalo en Drive o una USB'
            )
          }
          action={
            newest && (
              <button
                type="button"
                onClick={() => onDownload(newest)}
                disabled={!!busy}
                className="text-sm text-purple-700 underline disabled:opacity-50"
              >
                {busy === `dl:${newest.id}` ? 'Descargando…' : '⬇ Descargar el más reciente'}
              </button>
            )
          }
        />
      </div>

      {how && (
        <ul className="mt-4 rounded-lg bg-gray-50 p-3 pl-7 text-sm text-gray-700 space-y-1.5 list-disc">
          <li>Cada noche (3 a. m.) se guarda solo un respaldo de todas las campañas. Se guardan los de las últimas 2 semanas.</li>
          <li>
            Antes de cada borrado grande (Configuración, eliminar o integrar una campaña, restaurar…) se guarda uno de esa campaña. Esos y
            los que haces a mano duran 30 días; si se juntan más de 60, se van los más viejos (menos el de una campaña eliminada, que
            siempre dura sus 30 días).
          </li>
          <li>
            {s3
              ? 'Quedan en Amazon, fuera del servidor: si algo le pasa a la base de datos, los respaldos siguen ahí.'
              : 'Quedan en una carpeta del servidor (modo de prueba).'}
          </li>
          <li>
            Fotos: siguen en Amazon y el respaldo guarda dónde está cada una; al restaurar, vuelven a aparecer. El censo nacional no va en
            el respaldo (se vuelve a importar del archivo oficial).
          </li>
          <li>
            De vez en cuando, baja uno y guárdalo en Drive o una USB: si un día se pierde todo, se recupera con ese archivo (⋯ › Subir un
            respaldo desde el computador).
          </li>
        </ul>
      )}
    </section>
  )
}

function Stat({ label, value, detail, action, warn = false }) {
  return (
    <div className={`rounded-lg px-3 py-2.5 ${warn ? 'bg-amber-50 ring-1 ring-amber-200' : 'bg-gray-50'}`}>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-[15px] font-semibold ${warn ? 'text-amber-800' : 'text-gray-900'}`}>{value}</p>
      {detail && <p className={`text-xs ${warn ? 'text-amber-800' : 'text-gray-500'}`}>{detail}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

// Abajo: la lista por día, con filtros por tipo y por campaña
function BackupList({ data, phone, busy, kind, onKind, campaignId, onCampaign, actions }) {
  const counts = kindCounts(data.backups)
  // Las de hoy y, aparte, las eliminadas (solo quedan en respaldos)
  const options = campaignOptions(data.backups, data.campaigns)
  const campaigns = [...options.current, ...options.gone]
  const liveIds = data.campaigns ? new Set(data.campaigns.map((c) => c.id)) : null
  // Si el filtro elegido se quedó sin respaldos (ej. se borró el último subido), se ven todos
  const activeKind = counts[kind] ? kind : 'all'
  const activeCampaign = campaigns.some((c) => c.id === campaignId) ? campaignId : null
  const groups = groupByDay(filterBackups(data.backups, activeKind, activeCampaign), data.now)

  return (
    <section aria-label="Respaldos guardados" className="bg-white rounded-lg shadow p-4">
      {data.backups.length === 0 ? (
        <p className="text-sm text-gray-500 text-center py-6">No hay respaldos guardados todavía.</p>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div
              role="group"
              aria-label="Tipo de respaldo"
              className="flex flex-1 gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap"
            >
              {KINDS.filter((k) => counts[k.id]).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  aria-pressed={activeKind === k.id}
                  onClick={() => onKind(k.id)}
                  className={`shrink-0 h-8 px-3 rounded-full text-sm whitespace-nowrap ${
                    activeKind === k.id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {k.label} <span className={activeKind === k.id ? 'text-white/70' : 'text-gray-500'}>{counts[k.id]}</span>
                </button>
              ))}
            </div>
            {campaigns.length > 1 && (
              <select
                aria-label="Campaña"
                value={activeCampaign ?? ''}
                onChange={(e) => onCampaign(e.target.value === '' ? null : Number(e.target.value))}
                className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm sm:w-80"
              >
                <option value="">Todas las campañas</option>
                {options.current.length > 0 && (
                  <optgroup label={options.gone.length > 0 ? 'Campañas de hoy' : 'Campañas'}>
                    {options.current.map((c) => (
                      <option key={c.id} value={c.id}>
                        {campaignOptionLabel(c, data.now)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {options.gone.length > 0 && (
                  <optgroup label="Eliminadas (solo quedan en respaldos)">
                    {options.gone.map((c) => (
                      <option key={c.id} value={c.id}>
                        {campaignOptionLabel(c, data.now)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
          </div>

          {groups.length === 0 && (
            <p className="text-sm text-gray-500 text-center py-6">No hay respaldos de esa campaña con este filtro.</p>
          )}
          {groups.map((g) => (
            <div key={g.key} className="mt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{g.title}</h3>
              <ul className="divide-y divide-gray-100">
                {g.items.map((b) => (
                  <BackupRow key={b.id} backup={b} now={data.now} phone={phone} busy={busy} actions={actions} liveIds={liveIds} />
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

function Tags({ backup: b, now }) {
  const expiry = expiryText(b, now)
  if (b.onlyCopy)
    return (
      <span
        className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-700 ring-1 ring-red-200"
        title="Es el de antes de eliminar la campaña. Si se borra o vence, la campaña y sus fotos ya no se pueden traer."
      >
        única forma de traerla{expiry ? ` · ${expiry}` : ''}
      </span>
    )
  if (b.lastWithData)
    return (
      <span
        className="text-xs px-2 py-0.5 rounded-full bg-green-50 text-green-800 ring-1 ring-green-200"
        title="Es el último de cada noche con afiliados: no se borra solo."
      >
        🔒 último con datos
      </span>
    )
  if (!expiry) return null
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full ${b.uploaded ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>
      {expiry}
    </span>
  )
}

function BackupRow({ backup: b, now, phone, busy, actions, liveIds }) {
  const when = ofText(b.createdAt, now)
  const special = b.onlyCopy || b.lastWithData
  const progress =
    busy === `dl:${b.id}`
      ? 'Descargando…'
      : busy === `xl:${b.id}`
        ? 'Armando el Excel en este computador; con muchos afiliados puede tardar un minuto…'
        : busy === `rm:${b.id}`
          ? 'Borrando…'
          : ''
  const menu = [
    ...(phone ? [{ label: 'Restaurar…', onClick: () => actions.restore(b) }] : []),
    { label: '👤 Restaurar personas de este respaldo…', onClick: () => actions.people(b) },
    { label: '⬇ Descargar el archivo', onClick: () => actions.download(b), disabled: !!busy },
    {
      label: b.campaigns.length === 1 ? `📊 Excel de ${b.campaigns[0].name}` : '📊 Excel de una campaña…',
      onClick: () => actions.excel(b),
      disabled: !!busy,
    },
    { label: 'Ver detalles', onClick: () => actions.details(b) },
    { label: 'Borrar este respaldo', onClick: () => actions.remove(b), danger: true, disabled: !!busy },
  ]
  const kindIcon = b.uploaded ? 'bg-blue-50' : b.kind === 'before' ? 'bg-amber-50' : b.kind === 'manual' ? 'bg-purple-50' : 'bg-indigo-50'

  return (
    <li className="flex items-start sm:items-center gap-3 py-3">
      <span aria-hidden="true" className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-base ${kindIcon}`}>
        {backupIcon(b)}
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-900 break-words">
          {timeText(b.createdAt)}
          {phone ? <span className="block font-normal text-gray-800">{backupTitle(b)}</span> : ` · ${backupTitle(b)}`}
        </p>
        {phone ? (
          // En el celular, una sola línea: de qué campañas y cuándo vence (el tamaño y quién, en Ver detalles)
          <>
            <p className="text-xs text-gray-500 break-words">
              {scopeText(b, liveIds)}
              {!special && expiryText(b, now) ? ` · ${expiryText(b, now)}` : ''}
            </p>
            {special && (
              <div className="mt-1 flex flex-wrap">
                <Tags backup={b} now={now} />
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-gray-500 break-words">
            {scopeText(b, liveIds)} · {size(b.bytes)}
            {b.by ? ` · por ${b.by}` : ''}
          </p>
        )}
        {progress && (
          <p role="status" className="mt-1 text-xs text-purple-700">
            {progress}
          </p>
        )}
      </div>
      {!phone && <Tags backup={b} now={now} />}
      {!phone && (
        <button
          type="button"
          onClick={() => actions.restore(b)}
          aria-label={`Restaurar el respaldo ${when}`}
          className="shrink-0 h-9 px-4 rounded-full border border-amber-500 text-amber-800 text-sm font-medium hover:bg-amber-50"
        >
          Restaurar…
        </button>
      )}
      <MoreMenu label={`Más opciones del respaldo ${when}`} title={`Respaldo ${when}`} items={menu} />
    </li>
  )
}

// Todo lo de un respaldo, incluido su nombre técnico (la carpeta en Amazon)
function DetailsSheet({ backup: b, now, onClose }) {
  const rows = [
    ['Cuándo', fullText(b.createdAt)],
    ['Qué es', backupTitle(b)],
    ['Quién', b.by ?? 'Automático'],
    ['Campañas', b.campaigns.map((c) => `${c.name} (${number(c.affiliates)} afiliados)`).join(', ')],
    ['Tamaño', size(b.bytes)],
    [
      'Se borra solo',
      b.expiresAt
        ? `${fullText(b.expiresAt)}${b.kind === 'auto' && !b.uploaded ? ' (aprox.)' : ''}`
        : 'No, mientras sea el último con datos',
    ],
    ['En tu computador', b.downloadedAt ? `Lo bajaste ${agoText(b.downloadedAt, now)}` : 'Nunca se ha descargado'],
  ]
  return (
    <Sheet title="Detalles del respaldo" subtitle={whenText(b.createdAt, now)} onClose={onClose}>
      <dl className="space-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[7.5rem_1fr] gap-2">
            <dt className="text-gray-500">{k}</dt>
            <dd className="text-gray-900 break-words">{v}</dd>
          </div>
        ))}
        <div className="grid grid-cols-[7.5rem_1fr] gap-2">
          <dt className="text-gray-500">Nombre</dt>
          <dd>
            <span className="font-mono text-xs text-gray-900 break-all">{b.id}</span>
            <span className="block text-xs text-gray-500">Así se llama la carpeta en Amazon y el archivo al descargarlo.</span>
          </dd>
        </div>
      </dl>
    </Sheet>
  )
}

function Toast({ toast, onClose }) {
  const error = toast.tone === 'error'
  return (
    <div
      role={error ? 'alert' : 'status'}
      className={`fixed z-[80] bottom-4 inset-x-4 sm:inset-x-auto sm:right-4 sm:w-96 rounded-lg shadow-lg px-4 py-3 text-sm flex items-start gap-3 ${
        error ? 'bg-red-700 text-white' : 'bg-gray-900 text-white'
      }`}
    >
      <p className="flex-1 min-w-0 break-words">{toast.text}</p>
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar aviso"
        className="shrink-0 -mr-1 w-6 h-6 rounded-full text-white/80 hover:text-white"
      >
        ×
      </button>
    </div>
  )
}

export default PlatformBackups
