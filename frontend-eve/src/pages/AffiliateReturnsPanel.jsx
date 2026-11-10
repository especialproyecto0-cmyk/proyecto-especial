import { useCallback, useEffect, useState } from 'react'
import api from '../api/axios.js'
import useConfirm from '../hooks/useConfirm.jsx'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import { showError } from '../utils/notice.js'
import { RETURNS_PAGE, nowText, pendingText, returnName, returnedText } from '../utils/affiliateReturns.js'

// «Volvieron a entrar» (Validación del Admin): afiliados que se habían eliminado (en Pedagogía, desde
// su ficha o con una lista) y alguien volvió a meter sin pasar por verificación. El Admin decide:
// «Dejarlo» (sigue como afiliado) o «Eliminar otra vez» (con el mismo motivo de antes).
// Quien los digitó no ve nada de esto. La opción del menú solo sale mientras haya alguno.
export default function AffiliateReturnsPanel({ onCountChange }) {
  const { openPerson } = usePersonDetail()
  const [confirm, confirmDialog] = useConfirm()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [busy, setBusy] = useState(null)
  const [notice, setNotice] = useState('')
  // Lo que se escribe en el buscador se pide al dejar de escribir
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const fetchPage = useCallback(
    (offset) =>
      api
        .get('/affiliate-removals/returns', { params: { limit: RETURNS_PAGE, offset, ...(query ? { search: query } : {}) } })
        .then((res) => res.data),
    [query],
  )

  useEffect(() => {
    let alive = true
    fetchPage(0)
      .then((page) => {
        if (!alive) return
        setError('')
        setData(page)
        if (!query) onCountChange?.(page.total)
      })
      .catch(() => alive && setError('No se pudo cargar la lista. Revisa la conexión e inténtalo otra vez.'))
    return () => {
      alive = false
    }
  }, [fetchPage, query, onCountChange])

  async function loadMore() {
    setLoadingMore(true)
    try {
      const page = await fetchPage(data.rows.length)
      setData((prev) => ({ rows: [...prev.rows, ...page.rows.filter((r) => !prev.rows.some((p) => p.id === r.id))], total: page.total }))
    } catch (err) {
      showError('No se pudieron cargar más', err)
    } finally {
      setLoadingMore(false)
    }
  }

  // Ya decidido: sale de la lista (y del número del menú)
  function drop(row, text) {
    setData((prev) => ({ rows: prev.rows.filter((r) => r.id !== row.id), total: Math.max(0, prev.total - 1) }))
    if (!query) onCountChange?.(Math.max(0, (data?.total ?? 1) - 1))
    setNotice(text)
  }

  async function keep(row) {
    setBusy(row.id)
    setNotice('')
    try {
      await api.post(`/affiliate-removals/returns/${row.id}/keep`)
      drop(row, `Listo: ${returnName(row)} sigue como afiliado.`)
    } catch (err) {
      showError('No se pudo guardar', err)
    } finally {
      setBusy(null)
    }
  }

  async function removeAgain(row) {
    const ok = await confirm({
      title: `¿Eliminar otra vez a ${returnName(row)}?`,
      message: 'Deja de ser afiliado y queda en el registro de eliminados con el mismo motivo de antes.',
      confirmLabel: 'Eliminar otra vez',
      danger: true,
    })
    if (!ok) return
    setBusy(row.id)
    setNotice('')
    try {
      const { data: res } = await api.post(`/affiliate-removals/returns/${row.id}/remove`)
      drop(
        row,
        res.removed ? `Listo: ${returnName(row)} se eliminó otra vez.` : `${returnName(row)} ya no estaba como afiliado: sale de la lista.`,
      )
    } catch (err) {
      showError('No se pudo eliminar', err)
    } finally {
      setBusy(null)
    }
  }

  const rows = data?.rows ?? []
  const total = data?.total ?? 0

  return (
    <div className="min-w-0 space-y-5 pb-6 [overflow-wrap:anywhere]">
      <div>
        <h2 className="font-display text-[28px] sm:text-[34px] leading-tight font-bold tracking-title text-ink">Volvieron a entrar</h2>
        <p className="text-[15px] text-ink-2 mt-1 max-w-3xl">
          Afiliados que se habían eliminado y alguien volvió a digitar sin pasar por verificación. Mira por qué se eliminaron y decide si se
          quedan.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por cédula, nombre, líder o quién lo digitó"
          aria-label="Buscar en Volvieron a entrar"
          className="flex-1 min-w-[220px] h-11 rounded-card-sm border border-hairline bg-surface px-3 text-[15px] text-ink"
        />
        {data && <span className="text-[14px] text-ink-2">{pendingText(total)}</span>}
      </div>

      {notice && (
        <p role="status" className="rounded-card-sm bg-green-50 px-4 py-2.5 text-[14px] text-green-900">
          {notice}
        </p>
      )}

      {error ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink">{error}</p>
      ) : !data ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">Cargando…</p>
      ) : rows.length === 0 ? (
        <p className="bg-surface rounded-card shadow-card-sm px-5 py-4 text-[15px] text-ink-2">
          {query
            ? 'Nadie coincide con esa búsqueda.'
            : 'No queda nadie por revisar. Si alguien vuelve a digitar a un afiliado que se había eliminado, sale aquí.'}
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} data-testid="return-row" className="bg-surface rounded-card shadow-card-sm p-4 sm:p-5">
              <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                <div className="flex-1 min-w-[240px] space-y-1.5">
                  <p className="text-[16px] font-semibold text-ink">
                    <button type="button" onClick={() => openPerson(r.personCedula)} className="text-left hover:underline">
                      {returnName(r)}
                    </button>
                    <span className="ml-2 text-[13px] font-normal text-ink-2">CC {r.personCedula}</span>
                  </p>
                  <p className="rounded-card-sm bg-red-50 px-3 py-2 text-[13.5px] font-medium text-red-900">⚠ {r.text}</p>
                  <p className="text-[13.5px] text-ink">{returnedText(r)}</p>
                  <p className="text-[13px] text-ink-2">{nowText(r)}</p>
                </div>
                <div className="flex w-full sm:w-auto gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy === r.id}
                    onClick={() => keep(r)}
                    className="flex-1 sm:flex-none h-11 px-4 rounded-full border border-hairline text-[14px] font-semibold text-ink hover:bg-field disabled:opacity-50"
                  >
                    Dejarlo
                  </button>
                  <button
                    type="button"
                    disabled={busy === r.id}
                    onClick={() => removeAgain(r)}
                    className="flex-1 sm:flex-none h-11 px-4 rounded-full bg-red-600 text-white text-[14px] font-semibold hover:bg-red-700 disabled:opacity-50"
                  >
                    Eliminar otra vez
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {data && rows.length < total && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={loadMore}
          className="w-full h-11 rounded-full text-[15px] font-medium text-accent hover:bg-field disabled:opacity-50"
        >
          {loadingMore ? 'Cargando…' : `Ver más (${(total - rows.length).toLocaleString('es-CO')})`}
        </button>
      )}

      {confirmDialog}
    </div>
  )
}
