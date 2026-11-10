import { Chips, CoordinatorField, Field, RangeFields } from './NotebookFilters.jsx'

// Los campos de los filtros de las listas de la libreta (Notas y Reuniones),
// iguales en «Mi libreta» del Visor y en la «Libreta del Visor» del Admin (las
// llaves y lo que se manda al servidor: utils/notebookFilters.js). pickPath:
// dónde se busca el coordinador (el Visor y el Admin tienen su propia ruta).

// ---- Notas ----

// Todas · Por recordar · Atrasadas · Hechas · Sin recordatorio, con cuántas hay
export function NoteStateChips({ f, setF, counts }) {
  return (
    <Chips
      label="Recordatorio"
      scroll
      value={f.estado}
      onChange={(v) => setF({ estado: v })}
      options={[
        ['', 'Todas', counts?.all],
        ['pending', 'Por recordar', counts?.pending],
        ['overdue', 'Atrasadas', counts?.overdue],
        ['done', 'Hechas', counts?.done],
        ['none', 'Sin recordatorio', counts?.none],
      ]}
    />
  )
}

// Los campos de los filtros de Notas (en la ventana del celular o a la vista en el computador).
// mine: en «Mi libreta» («Cuándo la anotaste»); el Admin ve «Cuándo se anotó».
export function NoteFilterFields({ f, setF, roles, pickPath, mine = true }) {
  const whenTitle = mine ? 'Cuándo la anotaste' : 'Cuándo se anotó'
  return (
    <>
      <Field title="Sobre quién">
        <Chips
          label="Sobre quién"
          value={f.sobre}
          onChange={(v) => setF({ sobre: v })}
          options={[
            ['', 'Todas'],
            ['coordinator', 'Coordinadores', roles?.coordinator],
            ['leader', 'Líderes', roles?.leader],
            ['affiliate', 'Afiliados', roles?.affiliate],
            ['loose', 'Sueltas', roles?.loose],
          ]}
        />
      </Field>
      <Field title="La gente de un coordinador" hint="Él, sus líderes y los afiliados de ellos.">
        <CoordinatorField cedula={f.de} name={f.dn} pickPath={pickPath} onChange={(de, dn) => setF({ de, dn })} />
      </Field>
      <Field title={whenTitle}>
        <Chips
          label={whenTitle}
          value={f.anotada}
          onChange={(v) => setF({ anotada: v, ...(v === 'range' ? {} : { desde: '', hasta: '' }) })}
          options={[
            ['', 'Cualquier día'],
            ['today', 'Hoy'],
            ['week', 'Últimos 7 días'],
            ['month', 'Este mes'],
            ['range', 'Desde… hasta…'],
          ]}
        />
        {f.anotada === 'range' && <RangeFields from={f.desde} to={f.hasta} onChange={({ from, to }) => setF({ desde: from, hasta: to })} />}
      </Field>
      <Field title="Orden">
        <Chips
          label="Orden"
          value={f.orden}
          onChange={(v) => setF({ orden: v })}
          options={[
            ['', 'Más nuevas'],
            ['remind', 'Por fecha de recordar'],
          ]}
        />
      </Field>
    </>
  )
}

// ---- Reuniones ----

// Todas · Próximas · Hoy · Pasadas · Sin terminar, con cuántas hay
export function MeetingWhenChips({ f, setF, counts }) {
  return (
    <Chips
      label="Cuándo"
      scroll
      value={f.cuando}
      onChange={(v) => setF({ cuando: v })}
      options={[
        ['', 'Todas', counts?.all],
        ['upcoming', 'Próximas', counts?.upcoming],
        ['today', 'Hoy', counts?.today],
        ['past', 'Pasadas', counts?.past],
        ['unfinished', 'Sin terminar', counts?.unfinished],
      ]}
    />
  )
}

// «12 reuniones con Ana o sus líderes · 64 % llegó en promedio · 30 fotos»
export function MeetingsSummary({ f, summary }) {
  if (!summary || !summary.meetings) return null
  return (
    <p className="text-[13px] text-ink-2">
      <strong className="text-ink">
        {summary.meetings.toLocaleString('es-CO')} {summary.meetings === 1 ? 'reunión' : 'reuniones'}
      </strong>
      {f.con ? ` con ${f.cn || f.con} o sus líderes` : ''}
      {summary.avgPct !== null && summary.avgPct !== undefined ? ` · ${summary.avgPct} % llegó en promedio` : ''}
      {summary.photos ? ` · ${summary.photos.toLocaleString('es-CO')} ${summary.photos === 1 ? 'foto' : 'fotos'}` : ''}
    </p>
  )
}

// Los campos de los filtros de Reuniones
export function MeetingFilterFields({ f, setF, places, pickPath }) {
  const placeOptions = [['', 'Todos'], ...(places ?? []).map((p) => [p.place, p.place, p.meetings])]
  if (f.lugar && !placeOptions.some(([v]) => v === f.lugar)) placeOptions.push([f.lugar, f.lugar])
  return (
    <>
      <Field title="Con un coordinador" hint="Donde estuvo él o sus líderes.">
        <CoordinatorField cedula={f.con} name={f.cn} pickPath={pickPath} onChange={(con, cn) => setF({ con, cn })} />
      </Field>
      <Field title="Asistencia">
        <Chips
          label="Asistencia"
          value={f.asistencia}
          onChange={(v) => setF({ asistencia: v })}
          options={[
            ['', 'Cualquiera'],
            ['low', 'Baja: llegó menos de la mitad'],
          ]}
        />
      </Field>
      <Field title="Fotos">
        <Chips
          label="Fotos"
          value={f.fotos}
          onChange={(v) => setF({ fotos: v })}
          options={[
            ['', 'Con o sin fotos'],
            ['with', 'Con fotos'],
            ['without', 'Sin fotos'],
          ]}
        />
      </Field>
      {placeOptions.length > 1 && (
        <Field title="Lugar">
          <Chips label="Lugar" value={f.lugar} onChange={(v) => setF({ lugar: v })} options={placeOptions} />
        </Field>
      )}
      <Field title="Fechas">
        <RangeFields from={f.rdesde} to={f.rhasta} onChange={({ from, to }) => setF({ rdesde: from, rhasta: to })} />
      </Field>
    </>
  )
}
