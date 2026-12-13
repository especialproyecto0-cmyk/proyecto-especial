import { LogoutButton } from './AccountControls.jsx'
import { PersonAvatar } from './PersonPhotoPicker.jsx'
import { titleCaseName } from '../utils/homeSummary.js'

// El aviso va aparte: también lo usa el de «Sin conexión», que está en todas las pantallas
export { NoticeBox } from './NoticeBox.jsx'

// Piezas de las pantallas de campo (el coordinador y su ayudante; punto 79): la misma página en todas
// las pestañas, con el encabezado fijo arriba y las pestañas abajo, y las mismas tarjetas, filas,
// etiquetas, avisos y barras. Todo con los colores, bordes y letras de index.css.

const n = (value) => (value ?? 0).toLocaleString('es-CO')

// La página: arriba la foto, el nombre de la pestaña, el nombre de la persona y Salir; abajo las
// pestañas (solo si hay más de una). En computador las pestañas van debajo del encabezado.
// tabs: [{ id, label, short, count, alert }]: short es el texto corto de abajo; count, el número
// (solo si es mayor que 0); alert, el número en rojo (algo por hacer).
// roleSwitch: «Ver como», si también es Líder.
export function FieldPage({ title, name, onLogout, pill, logoutMessage, avatar, tabs = [], activeTab, onTab, roleSwitch, children }) {
  const withTabs = tabs.length > 1
  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-hairline">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center gap-3">
          {avatar}
          <div className="flex-1 min-w-0">
            <p className="font-display text-[19px] font-bold tracking-title text-ink leading-tight truncate">{title}</p>
            <p className="text-[12px] text-ink-2 truncate">{name}</p>
          </div>
          {pill}
          <LogoutButton onLogout={onLogout} message={logoutMessage} />
        </div>
      </header>
      {withTabs && <BottomTabs tabs={tabs} active={activeTab} onSelect={onTab} />}
      <main className={`max-w-5xl mx-auto px-4 py-4 space-y-3 ${withTabs ? 'pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6' : ''}`}>
        {roleSwitch}
        {children}
      </main>
    </div>
  )
}

// Las pestañas: en el celular, una barra fija abajo con ícono, nombre corto y número (como las apps del
// celular); en computador, una fila debajo del encabezado.
export function BottomTabs({ tabs, active, onSelect, label = 'Qué ver' }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 bg-surface/95 backdrop-blur border-t border-hairline pb-[env(safe-area-inset-bottom)] print:hidden md:sticky md:top-14 md:bottom-auto md:border-t-0 md:border-b md:pb-0">
      <div role="tablist" aria-label={label} className="max-w-5xl mx-auto flex md:px-4 md:gap-1">
        {tabs.map((tab) => {
          const selected = tab.id === active
          const count = tab.count > 0 ? tab.count : 0
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={count ? `${tab.label}, ${n(count)}` : tab.label}
              onClick={() => onSelect(tab.id)}
              className={`relative flex-1 min-w-0 h-14 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition md:flex-none md:flex-row md:h-11 md:gap-2 md:px-3 md:text-[14px] ${
                selected ? 'text-accent' : 'text-ink-2 hover:text-ink'
              }`}
            >
              <span className="relative" aria-hidden="true">
                <TabIcon id={tab.id} />
                {count > 0 && (
                  <span
                    className={`absolute -top-1.5 left-[calc(100%-6px)] min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold leading-[18px] text-center ${
                      tab.alert ? 'bg-bad text-white' : 'bg-ink-2 text-white'
                    }`}
                  >
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </span>
              <span aria-hidden="true" className="max-w-full truncate px-1 md:px-0">
                <span className="md:hidden">{tab.short ?? tab.label}</span>
                <span className="hidden md:inline">{tab.label}</span>
              </span>
              {selected && <span aria-hidden="true" className="hidden md:block absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

const ICONS = {
  // «Mis afiliados» del líder que digita (punto 91): una persona con su lista
  affiliates: (
    <>
      <circle cx="8.5" cy="8.5" r="3.2" />
      <path d="M3 19.5c0-3.2 2.5-5.5 5.5-5.5s5.5 2.3 5.5 5.5" />
      <path d="M15.5 8h5M15.5 12h5M17.5 16h3" />
    </>
  ),
  digit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </>
  ),
  notIn: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v5.5M12 16.3v.2" />
    </>
  ),
  leaders: (
    <>
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M3 19.5c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6" />
      <circle cx="17" cy="9.5" r="2.5" />
      <path d="M16.6 14c2.5.2 4.4 2.3 4.4 5" />
    </>
  ),
  transport: (
    <>
      <path d="M3.5 17.5v-4.6L5.6 7.4A2 2 0 0 1 7.5 6h9a2 2 0 0 1 1.9 1.4l2.1 5.5v4.6" />
      <path d="M3.5 13h17M3.5 17.5h17" />
      <path d="M6 17.5v1.5M18 17.5v1.5" />
      <circle cx="7.5" cy="15.2" r=".6" />
      <circle cx="16.5" cy="15.2" r=".6" />
    </>
  ),
  activities: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="m9 15 2 2 4-4" />
    </>
  ),
}

function TabIcon({ id }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="w-6 h-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICONS[id] ?? <circle cx="12" cy="12" r="8" />}
    </svg>
  )
}

// La tarjeta: esquinas de 18 px y sombra suave; label, el rótulo en mayúsculas de arriba.
export function Card({ label, action, className = '', children }) {
  return (
    <section className={`rounded-card bg-surface shadow-card-sm p-4 ${className}`}>
      {(label || action) && (
        <div className="flex items-center gap-2 mb-3">
          {label && <h2 className="flex-1 min-w-0 text-[12px] font-semibold uppercase tracking-wide text-ink-2">{label}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}

// La etiqueta de estado, en cuatro tonos: gris (sin empezar o neutro), naranja (a medias o por
// revisar), verde (listo) y rojo (un problema).
const TAG_TONES = {
  gray: 'bg-ink-2/10 text-ink-2',
  orange: 'bg-warn/10 text-warn',
  green: 'bg-ok/10 text-ok',
  red: 'bg-bad/10 text-bad',
  blue: 'bg-accent/10 text-accent',
}
export function StatusTag({ tone = 'gray', children }) {
  return (
    <span
      className={`inline-flex items-center shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-medium ${TAG_TONES[tone] ?? TAG_TONES.gray}`}
    >
      {children}
    </span>
  )
}

// La barra de avance, siempre azul.
export function ProgressBar({ percent, label, className = '' }) {
  const value = Math.max(0, Math.min(100, Math.round(percent ?? 0)))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className={`w-full h-2 rounded-full bg-field overflow-hidden ${className}`}
    >
      <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${value}%` }} />
    </div>
  )
}

// La fila de una persona: su foto o sus iniciales, el nombre, una línea debajo y algo a la derecha.
export function PersonRow({ photo, name, sub, right, children }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <PersonAvatar src={photo} name={name} size="w-10 h-10 text-[13px]" />
      <div className="flex-1 min-w-0">
        <p className="text-[15px] font-semibold text-ink truncate">{titleCaseName(name)}</p>
        {sub && <div className="text-[13px] text-ink-2">{sub}</div>}
        {children}
      </div>
      {right}
    </div>
  )
}
