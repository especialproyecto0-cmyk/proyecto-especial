import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import { useCensusOn } from '../hooks/campaignContext.js'
import NoCensusNotice from './NoCensusNotice.jsx'
import { Badge, Kpi, inputClass, primaryButton, secondaryButton } from './transportUi.jsx'
import { showError, showSuccess } from '../utils/notice.js'
import { titleCaseName } from '../utils/homeSummary.js'
import { searchUrl } from '../utils/walkDistance.js'
import { searchMatcher } from '../utils/search.js'

// Transporte › Puestos de votación (docs/contexto.md, punto 44): dónde quedó cada puesto de
// la campaña. Sin el puesto bien ubicado no se puede medir el camino a pie de sus afiliados.
// «Buscar con Google» ubica los que faltan; el Admin puede mover uno en el mapa (solo para su
// campaña, hallazgo n.º 9) y entonces sus afiliados se vuelven a medir con el próximo «Calcular».

const MapPointSheet = lazy(() => import('./MapPointSheet.jsx'))
const n = (value) => (value ?? 0).toLocaleString('es-CO')
const PAGE = 60

const STATUS = {
  exact: { label: 'Exacto', tone: 'ok' },
  street: { label: 'Solo la calle', tone: 'warn' },
  none: { label: 'Sin ubicar', tone: 'bad' },
}

function LocateSheet({ missing, onClose, onDone }) {
  const [working, setWorking] = useState(false)
  async function locate() {
    setWorking(true)
    try {
      const r = await api.post('/transport/walk/places/locate')
      onDone(r.data)
    } catch (err) {
      showError('No se pudieron buscar los puestos', err)
      setWorking(false)
    }
  }
  return (
    <Sheet
      title="Buscar los puestos con Google"
      subtitle={missing === 1 ? '1 puesto sin ubicar exacto' : `${n(missing)} puestos sin ubicar exacto`}
      onClose={working ? () => {} : onClose}
    >
      <div className="space-y-3">
        <ul className="list-disc space-y-1 pl-5 text-[14px] text-ink-2">
          <li>
            Google busca cada puesto primero por su dirección y el municipio y, si no lo encuentra exacto, por su nombre. Cada búsqueda usa 1
            de las 10.000 gratis del mes (como mucho 2 por puesto).
          </li>
          <li>Solo queda el que encuentre exacto y en el municipio del puesto. Los demás siguen igual y se pueden poner a mano en el mapa.</li>
          <li>
            Un puesto que ya se buscó y no salió no se vuelve a buscar aquí en 30 días: así no se gasta dos veces. Para probar uno ya, usa
            «Preguntarle a Google» al ponerlo en el mapa.
          </li>
        </ul>
        {working && (
          <p role="status" className="rounded-card-sm bg-accent/5 px-3.5 py-2.5 text-[14px] text-ink">
            Buscando… puede tardar uno o dos minutos. No cierres esta ventana.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} disabled={working} className={secondaryButton}>
            Cancelar
          </button>
          <button type="button" onClick={locate} disabled={working} className={primaryButton}>
            {working ? 'Buscando…' : 'Buscar con Google'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}

// Sin censo (el Super Admin se lo quitó a la campaña, punto 67) no hay puestos de sus afiliados
export default function TransportPlacesPanel(props) {
  return useCensusOn() ? (
    <PlacesPanel {...props} />
  ) : (
    <NoCensusNotice because="Sin el cruce no se sabe en qué puestos votan los afiliados de la campaña." />
  )
}

function PlacesPanel({ readOnly = false }) {
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [locating, setLocating] = useState(false)
  const [moving, setMoving] = useState(null)

  const load = useCallback(
    () =>
      api
        .get('/transport/walk/places')
        .then((r) => setData(r.data))
        .catch((err) => showError('No se pudieron cargar los puestos', err)),
    [],
  )
  useEffect(() => {
    load()
  }, [load])

  const list = useMemo(() => {
    const match = searchMatcher(query)
    return (data?.places ?? []).filter((p) => (!status || p.status === status) && (!match || match(p.name, p.municipality, p.address)))
  }, [data, status, query])

  const counts = data?.counts ?? { exact: 0, street: 0, none: 0 }
  const missing = counts.street + counts.none
  const missingAffiliates = (data?.places ?? []).filter((p) => p.status !== 'exact').reduce((s, p) => s + p.affiliates, 0)

  if (!data) return <p className="text-[14px] text-ink-2">Cargando…</p>
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-[1_1_420px]">
            <h2 className="text-[18px] font-semibold text-ink">Puestos de votación</h2>
            <p className="text-[14px] text-ink-2">
              Dónde queda cada puesto de los afiliados de la campaña. Hasta que un puesto no esté exacto, no se mide el camino a pie de sus
              afiliados.
            </p>
          </div>
          {!readOnly && missing > 0 && (
            <button type="button" onClick={() => setLocating(true)} className={primaryButton}>
              Buscar con Google…
            </button>
          )}
        </div>
        {missing > 0 ? (
          <p className="rounded-card-sm bg-amber-50 px-3.5 py-2.5 text-[14px] text-amber-900">
            {missing === 1 ? 'Falta 1 puesto' : `Faltan ${n(missing)} puestos`} por ubicar exacto:{' '}
            {missingAffiliates === 1 ? '1 afiliado espera' : `${n(missingAffiliates)} afiliados esperan`}
            para que se les mida el camino.
          </p>
        ) : (
          <p className="rounded-card-sm bg-green-50 px-3.5 py-2.5 text-[14px] text-green-900">
            Todos los puestos de la campaña están ubicados.
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi value={counts.exact} label="exactos" tone="ok" />
        <Kpi value={counts.street} label="solo la calle" tone={counts.street ? 'warn' : undefined} />
        <Kpi value={counts.none} label="sin ubicar" tone={counts.none ? 'bad' : undefined} />
        <Kpi value={data.withoutPlace} label="afiliados sin puesto: no se han cruzado con el censo" />
      </div>

      <section aria-label="Puestos" className="space-y-3 rounded-card bg-surface p-4 shadow-card-sm">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[12px] text-ink-2">
            Buscar
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setShown(PAGE)
              }}
              placeholder="Nombre del puesto, municipio o dirección"
              className={inputClass}
            />
          </label>
        </div>
        <div role="group" aria-label="Cuáles ver" className="flex gap-1.5 overflow-x-auto pb-1">
          {[
            { id: '', label: 'Todos', count: data.places.length },
            { id: 'none', label: 'Sin ubicar', count: counts.none },
            { id: 'street', label: 'Solo la calle', count: counts.street },
            { id: 'exact', label: 'Exactos', count: counts.exact },
          ].map((c) => (
            <button
              key={c.id || 'all'}
              type="button"
              aria-pressed={status === c.id}
              onClick={() => {
                setStatus(c.id)
                setShown(PAGE)
              }}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] ${status === c.id ? 'bg-ink font-semibold text-white' : 'border border-hairline bg-surface text-ink'}`}
            >
              {c.label} {n(c.count)}
            </button>
          ))}
        </div>
        {list.length === 0 ? (
          <p className="text-[14px] text-ink-2">Ningún puesto con ese filtro.</p>
        ) : (
          <ul className="divide-y divide-hairline">
            {list.slice(0, shown).map((p) => (
              <li key={p.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3">
                <div className="min-w-0 flex-[1_1_260px]">
                  <b className="block text-[14px] text-ink">{titleCaseName(p.name)}</b>
                  <span className="block text-[12px] text-ink-2">
                    {[p.address, p.municipality && titleCaseName(p.municipality)].filter(Boolean).join(' · ') || 'Sin dirección'}
                  </span>
                  {p.manual && p.placedBy && <span className="block text-[12px] text-ink-2">Puesto a mano por {p.placedBy}</span>}
                </div>
                <span className="text-[13px] text-ink-2">{p.affiliates === 1 ? '1 afiliado' : `${n(p.affiliates)} afiliados`}</span>
                <Badge tone={STATUS[p.status].tone}>{p.manual ? 'A mano' : STATUS[p.status].label}</Badge>
                {!readOnly && (
                  <button type="button" onClick={() => setMoving(p)} className={`${secondaryButton} min-h-9 px-3 text-[13px]`}>
                    {p.status === 'exact' ? 'Mover en el mapa' : 'Poner en el mapa'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {list.length > shown && (
          <button type="button" onClick={() => setShown((s) => s + PAGE)} className={secondaryButton}>
            Ver {n(Math.min(PAGE, list.length - shown))} más · van {n(shown)} de {n(list.length)}
          </button>
        )}
      </section>

      {locating && (
        <LocateSheet
          missing={missing}
          onClose={() => setLocating(false)}
          onDone={async (r) => {
            setLocating(false)
            if (r.problem) showError('Se detuvo la búsqueda', undefined, `Alcanzó a ubicar ${n(r.located)}. ${r.problem}`)
            else
              showSuccess(
                r.located === r.tried
                  ? `Quedaron ubicados los ${n(r.located)} puestos.`
                  : `Quedaron ubicados ${n(r.located)} de ${n(r.tried)}. Los demás Google no los encontró exactos: ponlos en el mapa.`,
                'Listo',
              )
            await load()
          }}
        />
      )}
      {moving && (
        <Suspense fallback={null}>
          <MapPointSheet
            title={moving.status === 'exact' ? 'Mover el puesto en el mapa' : 'Poner el puesto en el mapa'}
            subtitle={`${titleCaseName(moving.name)}${moving.municipality ? ` · ${titleCaseName(moving.municipality)}` : ''}`}
            start={moving.point}
            approximate={moving.status !== 'exact'}
            approximateNote="En naranja, donde lo dejó la carga inicial: solo por la calle, puede estar lejos."
            help="Busca el puesto en el mapa (acerca con + y arrastra) y toca justo la entrada."
            note={`Al guardarlo se vuelve a medir el camino de ${moving.affiliates === 1 ? 'su afiliado' : `sus ${n(moving.affiliates)} afiliados`} con el próximo «Calcular». Solo cambia para tu campaña.`}
            saveLabel="Guardar el puesto"
            address={moving.address ? [moving.address, moving.municipality && titleCaseName(moving.municipality)].filter(Boolean).join(' · ') : null}
            noAddress={`Sin dirección: solo se sabe el nombre${moving.municipality ? ` y el municipio (${titleCaseName(moving.municipality)})` : ''}. Búscalo por el nombre.`}
            search={searchUrl([moving.name, moving.address, moving.municipality, 'Colombia'])}
            ask={async () => (await api.post(`/transport/walk/places/${encodeURIComponent(moving.key)}/locate`)).data}
            askMissing={`Google no lo encontró exacto${moving.municipality ? ` en ${titleCaseName(moving.municipality)}` : ''}. Búscalo con «Buscarlo en Google Maps ↗» y tócalo en el mapa.`}
            onClose={() => setMoving(null)}
            onSave={async (point) => {
              await api.patch(`/transport/walk/places/${encodeURIComponent(moving.key)}`, point)
              setMoving(null)
              showSuccess('El puesto quedó en ese punto.', 'Listo')
              await load()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
