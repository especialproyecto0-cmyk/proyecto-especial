import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../api/axios.js'
import { usePersonDetail } from '../hooks/personDetailContext.js'
import useShowMore from '../hooks/useShowMore.js'
import { FilterChips, ShowMoreButton } from './ListControls.jsx'
import { MONTHS } from '../utils/birthdays.js'
import { initials } from '../utils/accountName.js'
import {
  staffBirthdays,
  BIRTHDAY_FILTERS,
  upcomingBirthdays,
  nextAfterToday,
  groupByDays,
  dayLabel,
  fullDayLabel,
  monthBirthdays,
  countsByDay,
  splitCurrentMonth,
  groupByDay,
  roleShort,
  whatsappUrl,
  telUrl,
} from '../utils/birthdayCalendar.js'
import { titleCaseName } from '../utils/homeSummary.js'

// Cumpleaños de coordinadores y líderes (Buscar y cumpleaños). Antes era el
// calendario y debajo TODO el mes en orden de día: con ~70 cumpleaños en un
// mes, los de hoy quedaban a 3 pantallas de bajar. Ahora el calendario dice
// cuántos cumplen cada día (tocar un día muestra solo esos) y el resto del mes
// queda plegado; debajo, hoy (con llamar y WhatsApp) y los próximos 7 días.
// En computador van lado a lado: hoy y los próximos a la izquierda, el
// calendario a la derecha. Usa lo que /leaders y /coordinators ya traen.

const WEEKDAY_LABELS = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
const capitalize = (text) => text[0].toUpperCase() + text.slice(1)
// "Grupo Norte" ya dice "Grupo": no se repite
const groupLabel = (name) => (/^grupo\b/i.test(name) ? name : `Grupo ${name}`)

function RoleBadges({ roles }) {
  return roles.map((role) => (
    <span
      key={role}
      className={`inline-block text-[11.5px] font-semibold px-2 py-px rounded-full ${
        role === 'Coordinador' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'
      }`}
    >
      {role}
    </span>
  ))
}

function ContactButtons({ person }) {
  const tel = telUrl(person.phone)
  const wa = whatsappUrl(person.phone, person.firstName)
  if (!tel && !wa) return <p className="text-[12.5px] text-ink-2 mt-1.5">Sin celular registrado</p>
  return (
    <div className="flex flex-wrap gap-1.5 mt-2">
      {tel && (
        <a
          href={tel}
          className="h-9 px-3 rounded-full border border-gray-300 bg-surface text-[13.5px] font-medium text-ink inline-flex items-center gap-1.5 hover:bg-field"
          aria-label={`Llamar a ${person.name}`}
        >
          <span aria-hidden="true">📞</span> Llamar
        </a>
      )}
      {wa && (
        <a
          href={wa}
          target="_blank"
          rel="noopener noreferrer"
          className="h-9 px-3 rounded-full bg-[#1fa855] text-white text-[13.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#178c46]"
          aria-label={`Escribirle por WhatsApp a ${person.name}`}
        >
          <span aria-hidden="true">💬</span> WhatsApp
        </a>
      )}
    </div>
  )
}

// Los de hoy, grandes y con cómo felicitarlos
function TodayCard({ list, next, today, onOpen }) {
  return (
    <section aria-labelledby="cumple-hoy" className="rounded-card p-4 border border-pink-200 bg-gradient-to-br from-pink-50 to-orange-50">
      <div className="flex justify-between items-baseline">
        <h4 id="cumple-hoy" className="text-[12px] font-bold uppercase tracking-wide text-pink-700">
          Hoy · {dayLabel(today, 0, today).replace('Hoy · ', '')} de {MONTHS[today.getMonth()]}
        </h4>
        {list.length > 0 && <span className="text-[13px] text-ink-2">{list.length}</span>}
      </div>
      {list.length === 0 ? (
        <p className="text-[14px] text-ink-2 mt-2">
          Hoy nadie cumple años.
          {next && (
            <>
              {' '}
              El próximo:{' '}
              <button type="button" onClick={() => onOpen(next)} className="text-accent hover:underline">
                {titleCaseName(next.name)}
              </button>
              ,{' '}
              {next.next.days === 1
                ? 'mañana'
                : `el ${fullDayLabel(next.next.date.getFullYear(), next.next.date.getMonth() + 1, next.next.date.getDate()).toLocaleLowerCase('es')}`}
              .
            </>
          )}
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-black/5">
          {list.map((p) => (
            <li key={p.cedula} className="flex gap-3 py-3">
              <span
                aria-hidden="true"
                className={`shrink-0 w-10 h-10 rounded-full text-[13px] font-bold flex items-center justify-center ${
                  p.roles.includes('Coordinador') ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'
                }`}
              >
                {initials(p)}
              </span>
              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => onOpen(p)}
                  className="text-left text-[15px] font-semibold leading-snug text-ink hover:underline break-words"
                >
                  {titleCaseName(p.name)}
                </button>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] text-ink-2">
                  <RoleBadges roles={p.roles} />
                  {p.next.turns && <span>· cumple {p.next.turns}</span>}
                  {p.roles.includes('Coordinador')
                    ? p.groupName && <span>· {groupLabel(p.groupName)}</span>
                    : p.coordinatorName && <span>· Coord. {titleCaseName(p.coordinatorName)}</span>}
                </div>
                <ContactButtons person={p} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// Un renglón corto: nombre, y a la derecha rol y años que cumple
function PersonRow({ person, turns, onOpen }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(person)}
        className="w-full min-h-11 flex items-center justify-between gap-3 py-2 text-left text-[14.5px] text-ink hover:bg-field rounded"
      >
        <span className="min-w-0 break-words">{titleCaseName(person.name)}</span>
        <span className="shrink-0 text-[12.5px] text-ink-2 whitespace-nowrap">
          {roleShort(person.roles)}
          {turns ? ` · ${turns}` : ''}
        </span>
      </button>
    </li>
  )
}

function DayGroup({ title, count, children }) {
  return (
    <div className="mt-3 first:mt-1">
      <p className="flex justify-between text-[12.5px] font-semibold text-ink border-b border-hairline pb-1">
        {title} <span className="font-normal text-ink-2">{count}</span>
      </p>
      <ul className="divide-y divide-hairline">{children}</ul>
    </div>
  )
}

function UpcomingCard({ groups, today, onOpen }) {
  const total = groups.reduce((sum, g) => sum + g.people.length, 0)
  return (
    <section aria-labelledby="cumple-proximos" className="bg-surface rounded-card shadow-card-sm p-4">
      <div className="flex justify-between items-baseline">
        <h4 id="cumple-proximos" className="text-[15px] font-semibold text-ink">
          Próximos 7 días
        </h4>
        <span className="text-[13px] text-ink-2">{total}</span>
      </div>
      {total === 0 ? (
        <p className="text-[14px] text-ink-2 mt-2">Nadie cumple en los próximos 7 días.</p>
      ) : (
        groups.map((g) => (
          <DayGroup key={g.days} title={dayLabel(g.date, g.days, today)} count={g.people.length}>
            {g.people.map((p) => (
              <PersonRow key={p.cedula} person={p} turns={p.next.turns} onOpen={onOpen} />
            ))}
          </DayGroup>
        ))
      )}
    </section>
  )
}

// Lista agrupada por día, de a 20 ("Ver más")
function MonthList({ list, year, month, resetKey, onOpen }) {
  const { visible, remaining, showMore } = useShowMore(list, resetKey)
  return (
    <>
      {groupByDay(visible).map((g) => (
        <DayGroup key={g.day} title={fullDayLabel(year, month, g.day)} count={list.filter((p) => p.day === g.day).length}>
          {g.people.map((p) => (
            <PersonRow key={p.cedula} person={p} turns={p.turns} onOpen={onOpen} />
          ))}
        </DayGroup>
      ))}
      <ShowMoreButton remaining={remaining} onClick={showMore} />
    </>
  )
}

// "Más adelante en octubre (20) ▸" — plegado hasta que se toque
function Collapsible({ title, list, year, month, onOpen }) {
  const [open, setOpen] = useState(false)
  if (list.length === 0) return null
  return (
    <div className="border-t border-hairline first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full min-h-12 flex justify-between items-center text-[14.5px] font-medium text-ink"
      >
        {title}
        <span className="text-ink-2 font-normal">
          {list.length} {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <div className="pb-3">
          <MonthList list={list} year={year} month={month} resetKey={title} onOpen={onOpen} />
        </div>
      )}
    </div>
  )
}

function CalendarCard({ monthList, year, month, today, selectedDay, onSelectDay, onPrev, onNext, onOpen }) {
  const counts = countsByDay(monthList)
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth() + 1
  const isPastMonth = year < today.getFullYear() || (year === today.getFullYear() && month < today.getMonth() + 1)
  const daysInMonth = new Date(year, month, 0).getDate()
  const firstWeekday = new Date(year, month - 1, 1).getDay()
  const cells = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]
  const monthName = capitalize(MONTHS[month - 1])
  const selectedList = selectedDay ? monthList.filter((p) => p.day === selectedDay) : []
  const { passed, later } = isCurrentMonth ? splitCurrentMonth(monthList, today) : { passed: [], later: [] }

  return (
    <section aria-labelledby="cumple-mes" className="bg-surface rounded-card shadow-card-sm p-4">
      <div className="flex justify-between items-center">
        <h4 id="cumple-mes" className="text-[15px] font-semibold text-ink">
          {monthName} {year}
        </h4>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Mes anterior"
            className="w-9 h-9 rounded-full border border-hairline text-ink hover:bg-field"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={onNext}
            aria-label="Mes siguiente"
            className="w-9 h-9 rounded-full border border-hairline text-ink hover:bg-field"
          >
            ›
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-[3px] mt-3">
        {WEEKDAY_LABELS.map((w, i) => (
          <div key={i} className="text-center text-[11px] font-semibold text-ink-2 py-0.5">
            {w}
          </div>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <div key={`vacio-${i}`} />
          const count = counts.get(d) ?? 0
          const isToday = isCurrentMonth && d === today.getDate()
          const past = isPastMonth || (isCurrentMonth && d < today.getDate())
          const selected = selectedDay === d
          const look = isToday
            ? 'bg-pink-700 text-white font-bold'
            : selected
              ? 'bg-purple-50 text-purple-700 font-bold ring-2 ring-purple-600'
              : past
                ? 'text-gray-300'
                : 'text-ink'
          const badge = isToday ? 'bg-white text-pink-700' : past ? 'bg-gray-100 text-gray-400' : 'bg-pink-100 text-pink-700'
          const body = (
            <>
              <span className="block leading-none pt-1">{d}</span>
              {count > 0 && (
                <span className={`mx-auto mt-1 block w-fit min-w-4 px-1 rounded-full text-[10px] font-bold leading-[14px] ${badge}`}>
                  {count}
                </span>
              )}
            </>
          )
          return count > 0 ? (
            <button
              key={d}
              type="button"
              onClick={() => onSelectDay(selected ? null : d)}
              aria-pressed={selected}
              aria-label={`${d} de ${MONTHS[month - 1]}: ${count === 1 ? 'cumple 1' : `cumplen ${count}`}`}
              className={`h-11 rounded-[10px] text-[13.5px] text-center ${look} ${isToday ? '' : 'hover:bg-field'}`}
            >
              {body}
            </button>
          ) : (
            <div key={d} className={`h-11 rounded-[10px] text-[13.5px] text-center ${look}`}>
              {body}
            </div>
          )
        })}
      </div>

      {selectedDay ? (
        <div className="mt-3">
          <div className="flex justify-between items-center">
            <p className="text-[14px] font-semibold text-ink">
              {fullDayLabel(year, month, selectedDay)} · {selectedList.length}
            </p>
            <button type="button" onClick={() => onSelectDay(null)} className="min-h-9 text-[13px] text-accent hover:underline">
              Ver todo el mes
            </button>
          </div>
          <ul className="divide-y divide-hairline">
            {selectedList.map((p) => (
              <PersonRow key={p.cedula} person={p} turns={p.turns} onOpen={onOpen} />
            ))}
          </ul>
        </div>
      ) : monthList.length === 0 ? (
        <p className="text-[14px] text-ink-2 mt-3">Nadie cumple años en {MONTHS[month - 1]} (o no tiene fecha de nacimiento registrada).</p>
      ) : isCurrentMonth ? (
        <div className="mt-2">
          <Collapsible title={`Más adelante en ${MONTHS[month - 1]}`} list={later} year={year} month={month} onOpen={onOpen} />
          <Collapsible title="Ya cumplieron este mes" list={passed} year={year} month={month} onOpen={onOpen} />
        </div>
      ) : (
        <div className="mt-2">
          <MonthList list={monthList} year={year} month={month} resetKey={`${year}-${month}`} onOpen={onOpen} />
        </div>
      )}
    </section>
  )
}

// Tarjeta con el detalle de quien cumple años — coordinador, grupo,
// dirección, y llamar o escribirle por WhatsApp de una vez desde el celular.
function BirthdayDetailModal({ person, today, onClose }) {
  const personDetail = usePersonDetail()
  const turns = person.next?.turns ?? person.turns
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={person.name}
        className="bg-surface rounded-card p-5 max-w-sm w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-2 gap-2">
          <p className="font-semibold text-ink text-lg leading-snug">{titleCaseName(person.name)}</p>
          <button type="button" onClick={onClose} className="min-h-9 text-sm text-accent hover:underline shrink-0">
            Cerrar
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mb-3 text-[13px] text-ink-2">
          <RoleBadges roles={person.roles} />
          <span>
            · {fullDayLabel(today.getFullYear(), person.birth.month, person.birth.day).replace(/^\S+ /, '')}
            {turns ? ` · cumple ${turns}` : ''}
          </span>
        </div>
        <div className="space-y-1.5 text-sm text-ink-2">
          <p>
            <span className="text-gray-400">Cédula:</span> {person.cedula}
          </p>
          <p>
            <span className="text-gray-400">Celular:</span> {person.phone || 'No registrado'}
          </p>
          <p>
            <span className="text-gray-400">Dirección:</span> {person.address || 'No registrada'}
          </p>
          <p>
            <span className="text-gray-400">Barrio:</span> {person.neighborhood || 'No registrado'}
          </p>
          {person.roles.includes('Líder') && person.coordinatorName && (
            <p>
              <span className="text-gray-400">Coordinador:</span> {titleCaseName(person.coordinatorName)}
            </p>
          )}
          <p>
            <span className="text-gray-400">Grupo:</span> {person.groupName ?? 'Sin grupo'}
          </p>
        </div>
        <ContactButtons person={person} />
        {personDetail && (
          <button
            type="button"
            onClick={() => {
              onClose()
              personDetail.openPerson(person.cedula)
            }}
            className="mt-4 w-full h-11 text-sm bg-purple-50 text-purple-700 rounded-lg hover:bg-purple-100"
          >
            Ver ficha completa
          </button>
        )}
      </div>
    </div>
  )
}

// focus: bajar hasta aquí apenas carguen (cuando se llega desde el aviso de Inicio)
function BirthdayCalendar({ focus = false }) {
  const [leaders, setLeaders] = useState([])
  const [coordinators, setCoordinators] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState('todos')
  const [selectedDay, setSelectedDay] = useState(null)
  const [openPerson, setOpenPerson] = useState(null)

  const today = useMemo(() => new Date(), [])
  const [view, setView] = useState({ year: today.getFullYear(), month: today.getMonth() + 1 })

  // Después de cargar (y de que el panel suba al cambiar de pantalla), una sola vez
  const sectionRef = useRef(null)
  const focused = useRef(false)
  useEffect(() => {
    if (!focus || loading || focused.current) return
    focused.current = true
    requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ block: 'start' }))
  }, [focus, loading])

  useEffect(() => {
    Promise.all([api.get('/leaders'), api.get('/coordinators')])
      .then(([leadersRes, coordsRes]) => {
        setLeaders(leadersRes.data)
        setCoordinators(coordsRes.data)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  const people = useMemo(() => staffBirthdays(leaders, coordinators), [leaders, coordinators])
  const filterDef = BIRTHDAY_FILTERS.find((f) => f.id === filter)
  const shown = people.filter(filterDef.match)
  const upcoming = upcomingBirthdays(shown, today, 7)
  const todayList = upcoming.filter((p) => p.next.days === 0)
  const nextGroups = groupByDays(upcoming.filter((p) => p.next.days > 0))
  const monthList = monthBirthdays(shown, view.year, view.month)
  const chips = BIRTHDAY_FILTERS.map((f) => ({
    id: f.id,
    label: f.label,
    count: monthBirthdays(people.filter(f.match), view.year, view.month).length,
  }))

  function moveMonth(step) {
    setSelectedDay(null)
    setView(({ year, month }) => {
      const index = year * 12 + (month - 1) + step
      return { year: Math.floor(index / 12), month: (index % 12) + 1 }
    })
  }

  return (
    <section ref={sectionRef} id="cumpleanos" aria-labelledby="cumple-titulo" className="space-y-3 scroll-mt-4">
      <div className="bg-surface rounded-card shadow-card-sm p-4">
        <h3 id="cumple-titulo" className="text-lg font-semibold text-ink">
          <span aria-hidden="true">🎂</span> Cumpleaños
        </h3>
        <p className="text-[13px] text-ink-2">Coordinadores y líderes · los números son de {MONTHS[view.month - 1]}</p>
        <FilterChips
          options={chips}
          active={filter}
          onSelect={(id) => {
            setFilter(id)
            setSelectedDay(null)
          }}
          className="mt-3"
        />
      </div>

      {loading ? (
        <p className="text-sm text-ink-2 px-1">Cargando...</p>
      ) : error ? (
        <p className="text-sm text-red-600 bg-red-50 rounded-lg px-4 py-3">
          No se pudieron cargar los cumpleaños. Recarga la página para intentar de nuevo.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 md:items-start">
          {/* En celular, el calendario primero y debajo a quién llamar; en computador, a la derecha */}
          <div className="md:order-last">
            <CalendarCard
              monthList={monthList}
              year={view.year}
              month={view.month}
              today={today}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
              onPrev={() => moveMonth(-1)}
              onNext={() => moveMonth(1)}
              onOpen={setOpenPerson}
            />
          </div>
          <div className="space-y-3">
            <TodayCard
              list={todayList}
              next={todayList.length ? null : nextAfterToday(shown, today)}
              today={today}
              onOpen={setOpenPerson}
            />
            <UpcomingCard groups={nextGroups} today={today} onOpen={setOpenPerson} />
          </div>
        </div>
      )}

      {openPerson && <BirthdayDetailModal person={openPerson} today={today} onClose={() => setOpenPerson(null)} />}
    </section>
  )
}

export default BirthdayCalendar
