import { useState, useEffect, useMemo } from 'react'
import api from '../api/axios.js'
import { fullName } from '../utils/pedagogyUtils.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import PersonLink from './PersonLink.jsx'
import useHashRoute from '../hooks/useHashRoute.js'

const MONTH_NAMES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]
const WEEKDAY_LABELS = ['D', 'L', 'M', 'M', 'J', 'V', 'S']

const ROLE_BADGE = {
  coordinator: { label: 'Coordinador', className: 'bg-purple-100 text-purple-700' },
  leader: { label: 'Líder', className: 'bg-blue-100 text-blue-700' },
  affiliate: { label: 'Afiliado', className: 'bg-green-100 text-green-700' },
  person: { label: 'Sin rol asignado', className: 'bg-gray-100 text-gray-600' },
}

// birthDate viene como 'YYYY-MM-DD' — se parte el string en vez de usar
// new Date() para no arrastrar líos de huso horario con una fecha sin hora,
// y porque solo interesan mes y día (el cumpleaños se repite cada año).
function parseBirthDate(birthDate) {
  if (!birthDate) return null
  const [, month, day] = birthDate.split('-').map(Number)
  if (!month || !day) return null
  return { month, day }
}

// Tarjeta con el detalle de quien cumple años — coordinador, grupo,
// dirección, y el teléfono como link "tel:" para poder llamar de una vez
// desde el celular. Se arma con los datos que /leaders y /coordinators ya
// traen, sin pedirle nada más al backend.
function BirthdayDetailModal({ birthday, onClose }) {
  const personDetail = usePersonDetail()
  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl p-5 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3 gap-2">
          <p className="font-semibold text-gray-800 text-lg">{birthday.name}</p>
          <button onClick={onClose} className="text-sm text-purple-600 hover:underline shrink-0">
            Cerrar
          </button>
        </div>
        <span
          className={`inline-block text-xs px-2 py-0.5 rounded-full font-medium mb-3 ${ROLE_BADGE[birthday.role === 'Líder' ? 'leader' : 'coordinator'].className}`}
        >
          {birthday.role}
        </span>
        <div className="space-y-1.5 text-sm">
          <p className="text-gray-600">
            <span className="text-gray-400">Cédula:</span> {birthday.cedula}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Celular:</span>{' '}
            {birthday.phone ? (
              <a href={`tel:${birthday.phone}`} className="text-purple-600 font-medium hover:underline">
                {birthday.phone}
              </a>
            ) : (
              'No registrado'
            )}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Dirección:</span> {birthday.address || 'No registrada'}
          </p>
          <p className="text-gray-600">
            <span className="text-gray-400">Barrio:</span> {birthday.neighborhood || 'No registrado'}
          </p>
          {birthday.role === 'Líder' && (
            <p className="text-gray-600">
              <span className="text-gray-400">Coordinador:</span> {birthday.coordinatorName}
            </p>
          )}
          <p className="text-gray-600">
            <span className="text-gray-400">Grupo:</span> {birthday.groupName ?? 'Sin grupo'}
          </p>
        </div>
        {personDetail && (
          <button
            onClick={() => {
              onClose()
              personDetail.openPerson(birthday.cedula)
            }}
            className="mt-4 w-full text-sm bg-purple-50 text-purple-700 rounded-lg py-2 hover:bg-purple-100"
          >
            Ver ficha completa
          </button>
        )}
      </div>
    </div>
  )
}

// Calendario del mes con un puntico en los días que alguien cumple años —
// usa datos que /leaders y /coordinators ya traen (birthDate de cada
// Persona), sin necesidad de ningún endpoint nuevo.
function BirthdayCalendar() {
  const [leaders, setLeaders] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedBirthday, setSelectedBirthday] = useState(null)

  const today = useMemo(() => new Date(), [])
  const [viewMonth, setViewMonth] = useState(today.getMonth() + 1)
  const [viewYear, setViewYear] = useState(today.getFullYear())

  useEffect(() => {
    Promise.all([api.get('/leaders'), api.get('/coordinators')]).then(([leadersRes, coordsRes]) => {
      setLeaders(leadersRes.data)
      setCoordinators(coordsRes.data)
      setLoading(false)
    })
  }, [])

  const coordinatorsById = useMemo(() => new Map(coordinators.map((c) => [c.personCedula, c])), [coordinators])

  const birthdays = useMemo(() => {
    const list = []
    for (const l of leaders) {
      const parsed = parseBirthDate(l.person?.birthDate)
      if (!parsed) continue
      const coordinator = coordinatorsById.get(l.coordinatorCedula)
      list.push({
        cedula: l.personCedula,
        name: fullName(l.person),
        role: 'Líder',
        phone: l.person?.phone,
        address: l.person?.address,
        neighborhood: l.person?.neighborhood,
        coordinatorName: fullName(l.coordinator?.person),
        groupName: coordinator?.group?.name ?? null,
        ...parsed,
      })
    }
    for (const c of coordinators) {
      const parsed = parseBirthDate(c.person?.birthDate)
      if (!parsed) continue
      list.push({
        cedula: c.personCedula,
        name: fullName(c.person),
        role: 'Coordinador',
        phone: c.person?.phone,
        address: c.person?.address,
        neighborhood: c.person?.neighborhood,
        groupName: c.group?.name ?? null,
        ...parsed,
      })
    }
    return list
  }, [leaders, coordinators, coordinatorsById])

  const isCurrentMonth = viewMonth === today.getMonth() + 1 && viewYear === today.getFullYear()
  // Un Coordinador pesa más que un Líder — si el mismo día tiene a alguien
  // con los dos roles (la misma persona puede ser Coordinador y Líder a la
  // vez), el de Coordinador sale primero.
  const birthdaysThisMonth = birthdays
    .filter((b) => b.month === viewMonth)
    .sort((a, b) => a.day - b.day || (a.role === b.role ? 0 : a.role === 'Coordinador' ? -1 : 1))
  const birthdaysByDay = new Map()
  for (const b of birthdaysThisMonth) {
    if (!birthdaysByDay.has(b.day)) birthdaysByDay.set(b.day, [])
    birthdaysByDay.get(b.day).push(b)
  }

  const daysInMonth = new Date(viewYear, viewMonth, 0).getDate()
  const firstWeekday = new Date(viewYear, viewMonth - 1, 1).getDay()
  const cells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]

  function goPrevMonth() {
    if (viewMonth === 1) {
      setViewMonth(12)
      setViewYear((y) => y - 1)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  function goNextMonth() {
    if (viewMonth === 12) {
      setViewMonth(1)
      setViewYear((y) => y + 1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="font-medium text-gray-800">Cumpleaños de Líderes y Coordinadores</p>
        <div className="flex items-center gap-2 text-sm">
          <button type="button" onClick={goPrevMonth} className="px-2 py-1 rounded hover:bg-gray-100 text-gray-500">
            ‹
          </button>
          <span className="font-medium text-gray-700 w-36 text-center">
            {MONTH_NAMES[viewMonth - 1]} {viewYear}
          </span>
          <button type="button" onClick={goNextMonth} className="px-2 py-1 rounded hover:bg-gray-100 text-gray-500">
            ›
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-gray-500">Cargando...</p>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-1 mb-4">
            {WEEKDAY_LABELS.map((w, i) => (
              <div key={i} className="text-center text-xs text-gray-400 font-medium py-1">
                {w}
              </div>
            ))}
            {cells.map((d, i) => {
              if (d === null) return <div key={`empty-${i}`} />
              const isToday = isCurrentMonth && d === today.getDate()
              const dayBirthdays = birthdaysByDay.get(d)
              return (
                <div
                  key={d}
                  title={dayBirthdays ? dayBirthdays.map((b) => b.name).join(', ') : undefined}
                  className={`relative text-center text-sm rounded py-1.5 ${isToday ? 'bg-purple-600 text-white font-semibold' : 'text-gray-700'}`}
                >
                  {d}
                  {dayBirthdays && (
                    <span
                      className={`absolute left-1/2 -translate-x-1/2 bottom-0.5 h-1.5 w-1.5 rounded-full ${isToday ? 'bg-white' : 'bg-pink-500'}`}
                    />
                  )}
                </div>
              )
            })}
          </div>

          {birthdaysThisMonth.length === 0 ? (
            <p className="text-sm text-gray-400">
              Nadie cumple años en {MONTH_NAMES[viewMonth - 1]} (o no tiene fecha de nacimiento registrada).
            </p>
          ) : (
            <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg overflow-hidden">
              {birthdaysThisMonth.map((b) => {
                const isToday = isCurrentMonth && b.day === today.getDate()
                return (
                  <button
                    key={`${b.role}-${b.cedula}`}
                    onClick={() => setSelectedBirthday(b)}
                    className={`w-full flex flex-col gap-1 px-3 py-2 text-left hover:bg-gray-50 ${isToday ? 'bg-pink-50' : ''}`}
                  >
                    <span className="text-sm text-gray-800 font-medium">{b.name}</span>
                    <span className="flex items-center justify-between">
                      <span
                        className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${ROLE_BADGE[b.role === 'Líder' ? 'leader' : 'coordinator'].className}`}
                      >
                        {b.role}
                      </span>
                      <span className={`text-xs ${isToday ? 'text-pink-600 font-semibold' : 'text-gray-500'}`}>
                        {isToday ? '¡Hoy!' : `Día ${b.day}`}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}

      {selectedBirthday && <BirthdayDetailModal birthday={selectedBirthday} onClose={() => setSelectedBirthday(null)} />}
    </div>
  )
}

function ResultCard({ result }) {
  const badge = ROLE_BADGE[result.type]
  const p = result.person
  return (
    <div className="border border-gray-200 rounded-lg p-3">
      <div className="flex items-center justify-between mb-1 gap-2">
        <PersonLink cedula={p.cedula} className="font-medium">
          {fullName(p)}
        </PersonLink>
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${badge.className}`}>{badge.label}</span>
      </div>
      <p className="text-xs text-gray-400 mb-2">
        CC {p.cedula}
        {p.phone && (
          <>
            {' — Tel: '}
            <a href={`tel:${p.phone}`} className="text-purple-600 font-medium hover:underline">
              {p.phone}
            </a>
          </>
        )}
        {p.address && ` — ${p.address}`}
        {p.neighborhood && ` (${p.neighborhood})`}
      </p>

      {result.type === 'coordinator' && (
        <p className="text-sm text-gray-600">
          Grupo: {result.groupName ?? 'Sin grupo'} — {result.leaderCount} líder(es), {result.affiliateCount} afiliado(s)
        </p>
      )}
      {result.type === 'leader' && (
        <p className="text-sm text-gray-600">
          Coordinador: {result.coordinatorName} — Grupo: {result.groupName ?? 'Sin grupo'} — {result.affiliateCount} afiliado(s)
        </p>
      )}
      {result.type === 'affiliate' && (
        <p className="text-sm text-gray-600">
          Líder: {result.leaderName} — Coordinador: {result.coordinatorName} — Grupo: {result.groupName ?? 'Sin grupo'}
        </p>
      )}
      {result.type === 'person' && (
        <p className="text-sm text-gray-400">No tiene rol asignado en el sistema (ni Afiliado, ni Líder, ni Coordinador).</p>
      )}
    </div>
  )
}

// Buscador por cualquier campo (cédula, nombre, celular, email, dirección,
// barrio) — pensado para "consulta tal número" sin tener que saber de
// antemano si es Afiliado, Líder o Coordinador; el resultado ya trae toda
// la cadena (ver LookupService en el backend).
// initialQuery: lo que se escribió en el buscador de arriba antes de darle
// Enter (llega por la URL, ?q=...) — se vuelve a aplicar si cambia.
function GeneralSearch({ initialQuery = '' }) {
  const [query, setQuery] = useState(initialQuery)
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery)
  if (initialQuery !== prevInitialQuery) {
    setPrevInitialQuery(initialQuery)
    setQuery(initialQuery)
  }
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      Promise.resolve().then(() => {
        setResults([])
        setSearched(false)
      })
      return
    }

    Promise.resolve().then(() => setLoading(true))
    const id = setTimeout(() => {
      api.get('/lookup/search', { params: { q: trimmed } }).then((res) => {
        setResults(res.data)
        setSearched(true)
        setLoading(false)
      })
    }, 350)
    return () => clearTimeout(id)
  }, [query])

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <p className="font-medium text-gray-800 mb-1">Buscar</p>
      <p className="text-xs text-gray-500 mb-3">
        Por cédula, nombre, celular, email, dirección o barrio — entre Afiliados, Líderes y Coordinadores.
      </p>
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Consultar un número de cédula, celular, nombre..."
        className="w-full border border-gray-300 rounded px-3 py-2 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-purple-400"
      />

      {loading && <p className="text-sm text-gray-500">Buscando...</p>}
      {!loading && searched && results.length === 0 && <p className="text-sm text-gray-400">No se encontró nada con eso.</p>}
      {!loading && results.length > 0 && (
        <div className="space-y-2">
          {results.map((r) => (
            <ResultCard key={`${r.type}-${r.person.cedula}`} result={r} />
          ))}
        </div>
      )}
    </div>
  )
}

function ViewerSearchPanel() {
  const route = useHashRoute()
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-800">Buscar y Cumpleaños</h2>
        <p className="text-sm text-gray-500">Consulta cualquier dato de un Afiliado, Líder o Coordinador, y mira quién cumple años este mes.</p>
      </div>

      <GeneralSearch initialQuery={route.query.q ?? ''} />
      <BirthdayCalendar />
    </div>
  )
}

export default ViewerSearchPanel
