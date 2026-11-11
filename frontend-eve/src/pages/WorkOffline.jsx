import { useEffect, useState } from 'react'
import { appCopyReady, onAppCopyReady } from '../utils/appCopy.js'
import { canPromptInstall, isInstalled, isIos, onInstallChange, promptInstall } from '../utils/installApp.js'
import { keptSince } from '../utils/offlineData.js'
import { whenText } from '../utils/digitizers.js'

// Trabajar sin internet con EVE en el equipo (paso 2; ver utils/appCopy.js):
// - InstallCard: arriba en la pantalla del digitador, «Instala EVE en este
//   equipo» (se puede dejar para después).
// - DeviceReady: en «Sin internet», si este equipo ya abre EVE sin internet,
//   desde cuándo tiene sus planillas guardadas y cómo instalarla.
// Los demás roles tienen su aviso de «sin conexión» en NoSignalBanner.jsx.

const LATER_KEY = 'eve:instalarDespues'
const LATER_MS = 14 * 24 * 60 * 60 * 1000

function useInstall() {
  const [, setTick] = useState(0)
  useEffect(() => onInstallChange(() => setTick((t) => t + 1)), [])
  return { installed: isInstalled(), canPrompt: canPromptInstall(), ios: isIos() }
}

function laterUntil() {
  try {
    return Number(localStorage.getItem(LATER_KEY) || 0)
  } catch {
    return 0
  }
}

function IosSteps() {
  return (
    <ol className="mt-2 space-y-1 text-[13px] text-ink list-decimal pl-5">
      <li>
        Toca <b>Compartir</b> (el cuadrado con la flecha, abajo en Safari).
      </li>
      <li>
        Escoge <b>«Agregar a inicio»</b>.
      </li>
      <li>Ábrelo desde el ícono de la app y entra con tu usuario (con internet esa primera vez).</li>
    </ol>
  )
}

export function InstallCard() {
  const { installed, canPrompt, ios } = useInstall()
  const [hidden, setHidden] = useState(() => laterUntil() > Date.now())
  const [steps, setSteps] = useState(false)
  if (installed || hidden || !(canPrompt || ios)) return null

  function later() {
    setHidden(true)
    try {
      localStorage.setItem(LATER_KEY, String(Date.now() + LATER_MS))
    } catch {
      // sin almacenamiento: se esconde por ahora
    }
  }

  return (
    <section aria-label="Instalar la app" className="rounded-card bg-surface shadow-card-sm p-4 flex flex-wrap items-center gap-3">
      <img src="/icon-192.png" alt="" className="w-11 h-11 rounded-[10px] shrink-0" />
      <div className="flex-1 min-w-[12rem]">
        <p className="text-[15px] font-semibold text-ink">Instala la app en este equipo</p>
        <p className="text-[13px] text-ink-2">Queda con su ícono y abre aunque se vaya el internet.</p>
        {steps && <IosSteps />}
      </div>
      <div className="flex gap-2 grow sm:grow-0">
        {canPrompt ? (
          <button
            type="button"
            onClick={promptInstall}
            className="h-10 px-4 rounded-full bg-accent text-white text-[14px] font-medium hover:bg-accent-hover grow sm:grow-0"
          >
            Instalar
          </button>
        ) : (
          !steps && (
            <button
              type="button"
              onClick={() => setSteps(true)}
              className="h-10 px-4 rounded-full bg-accent text-white text-[14px] font-medium hover:bg-accent-hover grow sm:grow-0"
            >
              Cómo instalar
            </button>
          )
        )}
        <button type="button" onClick={later} className="h-10 px-4 rounded-full text-[14px] font-medium text-ink-2 hover:bg-field">
          Ahora no
        </button>
      </div>
    </section>
  )
}

// owner: ownerOf(user); needs: lo que tiene que estar guardado para trabajar
// sin internet (su cuenta y sus planillas)
export function DeviceReady({ owner, needs }) {
  const { installed, canPrompt, ios } = useInstall()
  const [ready, setReady] = useState(appCopyReady)
  useEffect(() => onAppCopyReady(() => setReady(appCopyReady())), [])
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
  const since = keptSince(owner, needs)
  const allSet = ready && since

  return (
    <section aria-label="Este equipo" className="rounded-card bg-surface shadow-card-sm p-4 space-y-3">
      <div className={`rounded-card-sm border px-3 py-2.5 ${allSet ? 'border-ok/40 bg-ok/10' : 'border-amber-300 bg-amber-50'}`}>
        <p className="text-[15px] font-semibold text-ink">
          {allSet
            ? '✓ Este equipo ya abre la app sin internet'
            : supported
              ? 'Preparando este equipo para abrir la app sin internet…'
              : 'Este navegador no puede guardar la app para abrirla sin internet'}
        </p>
        <p className="text-[13px] text-ink-2 mt-0.5">
          {allSet
            ? `Si se va el internet, abre la app aquí mismo (en este navegador o desde el ícono) y sigue digitando: se sube solo cuando vuelva. Tus planillas guardadas: ${whenText(since)}`
            : supported
              ? 'Deja la app abierta un momento con internet.'
              : 'Si se va el internet en este equipo, usa el Excel de abajo.'}
        </p>
      </div>
      {installed ? (
        <p className="text-[13px] text-ink-2">✓ La app está instalada en este equipo.</p>
      ) : canPrompt ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[12rem] text-[13px] text-ink-2">Instálalo: queda con su ícono, como una app.</p>
          <button
            type="button"
            onClick={promptInstall}
            className="h-10 px-4 rounded-full bg-accent text-white text-[14px] font-medium hover:bg-accent-hover"
          >
            Instalar la app
          </button>
        </div>
      ) : (
        ios && (
          <div className="text-[13px] text-ink-2">
            <p>En iPhone, instálalo para que no se borre lo guardado si pasas días sin abrir la app:</p>
            <IosSteps />
          </div>
        )
      )}
      <p className="text-[12px] text-ink-2">
        En un equipo donde nunca has abierto la app no funciona sin internet: ahí usa el Excel de abajo.
      </p>
    </section>
  )
}
