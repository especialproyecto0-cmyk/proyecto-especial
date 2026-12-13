import { useEffect, useState } from 'react'
import api from '../api/axios.js'
import Sheet from './Sheet.jsx'
import NotebookPersonSearch from './NotebookPersonSearch.jsx'
import { ROLE_LABEL, hasGroups, meetingWhen } from '../utils/notebook.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Armar la lista de una reunión juntando grupos: «Líderes de…» (uno o varios
// coordinadores, con ellos o sin ellos), coordinadores (todos o algunos),
// personas sueltas y la lista de otra reunión. Lo usan «Nueva reunión»
// (MeetingForm) y «+ Agregar» al pasar lista (MeetingAddSheet).
// buttons: cuáles botones de agregar se muestran. inList: cédulas que ya están
// en la lista (salen «Ya está»). notMeeting: la reunión que no se puede copiar
// (la misma). disabled: sin señal (no se puede buscar).
export default function MeetingGroupsPicker({
  groups,
  onChange,
  buttons = ['leadersOf', 'coordinators', 'people', 'copy'],
  inList = null,
  notMeeting = null,
  disabled = false,
}) {
  const [sheet, setSheet] = useState(null)
  const update = (patch) => onChange({ ...groups, ...patch })
  const removeFrom = (key, cedula) => update({ [key]: groups[key].filter((x) => x.cedula !== cedula) })
  const excludeFor = (picked) => new Set([...(inList ?? []), ...picked.map((x) => x.cedula)])

  const chip = 'min-h-8 inline-flex items-center gap-1 pl-2.5 pr-1 rounded-full bg-accent/10 text-accent text-[13px] font-medium'
  const labels = {
    leadersOf: '+ Líderes de…',
    coordinators: '+ Coordinadores',
    people: '+ Una persona de la campaña',
    copy: 'Copiar otra reunión',
  }

  return (
    <div className="space-y-2">
      {groups.leadersOf.length > 0 && (
        <GroupCard title="Líderes de" onRemove={() => update({ leadersOf: [] })}>
          <div className="flex flex-wrap gap-1.5">
            {groups.leadersOf.map((c) => (
              <span key={c.cedula} className={chip}>
                {titleCaseName(c.name)} · {c.leaders}
                <RemoveChip label={`Quitar a ${c.name}`} onClick={() => removeFrom('leadersOf', c.cedula)} />
              </span>
            ))}
            <button
              type="button"
              onClick={() => setSheet('leadersOf')}
              disabled={disabled}
              className="min-h-8 px-2.5 rounded-full border border-dashed border-accent text-accent text-[13px] font-semibold disabled:opacity-50"
            >
              + Coordinador
            </button>
          </div>
          <label className="flex items-center gap-2 min-h-9 text-[14px] text-ink">
            <input
              type="checkbox"
              checked={groups.withCoordinator}
              onChange={(e) => update({ withCoordinator: e.target.checked })}
              className="w-[18px] h-[18px] accent-accent"
            />
            Incluir también {groups.leadersOf.length === 1 ? 'a su coordinador' : `a los ${groups.leadersOf.length} coordinadores`}
          </label>
        </GroupCard>
      )}

      {(groups.coordinators.length > 0 || groups.allCoordinators) && (
        <GroupCard title="Coordinadores" onRemove={() => update({ coordinators: [], allCoordinators: false })}>
          {groups.allCoordinators ? (
            <p className="text-[14px] text-ink">Todos los coordinadores de la campaña (sin sus líderes).</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {groups.coordinators.map((c) => (
                <span key={c.cedula} className={chip}>
                  {titleCaseName(c.name)}
                  <RemoveChip label={`Quitar a ${c.name}`} onClick={() => removeFrom('coordinators', c.cedula)} />
                </span>
              ))}
              <button
                type="button"
                onClick={() => setSheet('coordinators')}
                disabled={disabled}
                className="min-h-8 px-2.5 rounded-full border border-dashed border-accent text-accent text-[13px] font-semibold disabled:opacity-50"
              >
                + Otro · Todos
              </button>
            </div>
          )}
        </GroupCard>
      )}

      {groups.people.length > 0 && (
        <GroupCard title="Personas sueltas" onRemove={() => update({ people: [] })}>
          <div className="flex flex-wrap gap-1.5">
            {groups.people.map((p) => (
              <span key={p.cedula} className={`${chip} bg-field text-ink`}>
                {titleCaseName(p.name)} · {(ROLE_LABEL[p.role] ?? '').toLowerCase()}
                <RemoveChip label={`Quitar a ${p.name}`} onClick={() => removeFrom('people', p.cedula)} />
              </span>
            ))}
            <button
              type="button"
              onClick={() => setSheet('people')}
              disabled={disabled}
              className="min-h-8 px-2.5 rounded-full border border-dashed border-accent text-accent text-[13px] font-semibold disabled:opacity-50"
            >
              + Buscar en la campaña
            </button>
          </div>
        </GroupCard>
      )}

      {groups.copyFrom && (
        <GroupCard title="La lista de otra reunión" onRemove={() => update({ copyFrom: null })}>
          <p className="text-[14px] text-ink">
            {groups.copyFrom.name} · {meetingWhen(groups.copyFrom.startsAt)} · {groups.copyFrom.total} en la lista
          </p>
        </GroupCard>
      )}

      <div className="space-y-1.5">
        <span className="block text-[13px] text-ink">
          {hasGroups(groups) ? 'Agregar otro grupo:' : 'Escoge con quién se arma la lista:'}
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {buttons.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSheet(key)}
              disabled={disabled}
              className="min-h-11 rounded-card-sm border border-hairline bg-surface text-[14px] font-medium text-ink hover:bg-field disabled:opacity-50"
            >
              {labels[key]}
            </button>
          ))}
        </div>
      </div>

      {(sheet === 'leadersOf' || sheet === 'coordinators') && (
        <CoordinatorsSheet
          mode={sheet}
          picked={groups[sheet]}
          exclude={excludeFor(groups[sheet])}
          inList={inList}
          onPick={(c) => update({ [sheet]: [...groups[sheet], c], ...(sheet === 'coordinators' ? { allCoordinators: false } : {}) })}
          onAll={() => {
            update({ coordinators: [], allCoordinators: true })
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'people' && (
        <Sheet title="Una persona de la campaña" subtitle="Coordinador, líder o afiliado" onClose={() => setSheet(null)}>
          <NotebookPersonSearch
            label="Buscar"
            placeholder="Nombre o cédula"
            exclude={excludeFor(groups.people)}
            onPick={(p) => update({ people: [...groups.people, { cedula: p.cedula, name: p.name, role: p.role }] })}
            autoFocus
          />
          <PickedLine names={groups.people.map((p) => p.name)} onDone={() => setSheet(null)} />
        </Sheet>
      )}
      {sheet === 'copy' && (
        <CopySheet
          notMeeting={notMeeting}
          onPick={(m) => {
            update({ copyFrom: m })
            setSheet(null)
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  )
}

function GroupCard({ title, onRemove, children }) {
  return (
    <div className="bg-surface border border-hairline rounded-card-sm p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[14px] font-semibold text-ink">{title}</span>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Quitar el grupo «${title}»`}
          className="ml-auto w-9 h-9 -mr-1.5 -my-1.5 rounded-full text-ink-2 text-xl leading-none hover:bg-field"
        >
          ×
        </button>
      </div>
      {children}
    </div>
  )
}

function RemoveChip({ label, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="w-7 h-7 rounded-full leading-none text-[16px] hover:bg-accent/10">
      ×
    </button>
  )
}

function PickedLine({ names, onDone }) {
  return (
    <div className="mt-3 flex items-center gap-2">
      <p className="flex-1 min-w-0 text-[13px] text-ink-2 truncate">
        {names.length ? `Escogidos: ${names.join(', ')}` : 'Escoge uno o varios.'}
      </p>
      <button type="button" onClick={onDone} className="min-h-10 px-4 rounded-full bg-accent text-white text-[14px] font-semibold">
        Listo
      </button>
    </div>
  )
}

// Escoger coordinadores: para traer a sus líderes, o solos (o todos). Los que ya
// están en la lista (inList) salen «Ya está»; «Todos» dice cuántos faltan.
function CoordinatorsSheet({ mode, picked, exclude, inList, onPick, onAll, onClose }) {
  const [total, setTotal] = useState(null)
  useEffect(() => {
    if (mode !== 'coordinators') return
    api
      .get('/notebook/pick', { params: { kind: 'coordinator' } })
      .then((res) => setTotal(res.data.total))
      .catch(() => {})
  }, [mode])
  const leadersMode = mode === 'leadersOf'
  return (
    <Sheet
      title={leadersMode ? 'Líderes de…' : 'Coordinadores'}
      subtitle={
        leadersMode
          ? 'Escoge uno o varios coordinadores: vienen todos sus líderes'
          : 'Solo los coordinadores, sin sus líderes (para traer sus líderes, usa «Líderes de…»)'
      }
      onClose={onClose}
    >
      {mode === 'coordinators' && total > 0 && (
        <button
          type="button"
          onClick={onAll}
          className="w-full mb-3 min-h-11 rounded-card-sm bg-accent/10 text-accent text-[14px] font-semibold"
        >
          {inList?.size
            ? `Todos los coordinadores (${total.toLocaleString('es-CO')}): los que ya están no se repiten`
            : `Traer a todos los coordinadores (${total.toLocaleString('es-CO')})`}
        </button>
      )}
      <NotebookPersonSearch
        kind="coordinator"
        label="Buscar coordinador"
        placeholder="Nombre o cédula"
        exclude={leadersMode ? new Set(picked.map((c) => c.cedula)) : exclude}
        onPick={(c) => onPick({ cedula: c.cedula, name: c.name, leaders: c.leaders })}
      />
      <PickedLine names={picked.map((c) => c.name)} onDone={onClose} />
    </Sheet>
  )
}

// «Copiar otra reunión»: la misma lista de una reunión anterior
function CopySheet({ notMeeting, onPick, onClose }) {
  const [state, setState] = useState({ rows: null, error: '' })
  useEffect(() => {
    api
      .get('/notebook/meetings', { params: { limit: 30 } })
      .then((res) => setState({ rows: res.data.rows.filter((m) => m.id !== notMeeting), error: '' }))
      .catch(() => setState({ rows: [], error: 'No se pudieron cargar tus reuniones.' }))
  }, [notMeeting])
  return (
    <Sheet title="Copiar otra reunión" subtitle="Trae la misma lista de personas" onClose={onClose}>
      {state.rows === null && <p className="text-[14px] text-ink-2">Cargando…</p>}
      {state.error && <p className="text-[14px] text-bad">{state.error}</p>}
      {state.rows?.length === 0 && !state.error && <p className="text-[14px] text-ink-2">Todavía no tienes otras reuniones para copiar.</p>}
      {state.rows?.length > 0 && (
        <ul className="border border-hairline rounded-card-sm divide-y divide-hairline max-h-80 overflow-y-auto">
          {state.rows.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => onPick(m)} className="w-full min-h-12 px-3 py-2 text-left hover:bg-field">
                <span className="block text-[15px] font-medium text-ink">{titleCaseName(m.name)}</span>
                <span className="block text-[13px] text-ink-2">
                  {[m.place, meetingWhen(m.startsAt)].filter(Boolean).join(' · ')} · {m.total} en la lista
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
