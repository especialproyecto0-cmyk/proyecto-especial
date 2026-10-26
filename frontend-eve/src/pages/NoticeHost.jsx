import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { currentNotice, dismissNotice, onNotice } from '../utils/notice.js'

// Muestra los avisos de la app (ver utils/notice.js) con el mismo aspecto de
// ConfirmDialog, y un solo botón: «Entendido». Va una sola vez, en App.
// Escape o tocar afuera también lo cierran.
function NoticeHost() {
  const [notice, setNotice] = useState(currentNotice)
  useEffect(() => onNotice(setNotice), [])
  if (!notice) return null
  return <NoticeDialog notice={notice} onClose={dismissNotice} />
}

const ICON_COLOR = { error: 'text-red-600', info: 'text-gray-500', success: 'text-green-600' }

function NoticeIcon({ tone }) {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 mt-px ${ICON_COLOR[tone] ?? ICON_COLOR.info}`}
    >
      {tone === 'success' ? (
        <path d="M5 13l4 4L19 7" />
      ) : tone === 'error' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5v.01" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 7.5v.01" />
        </>
      )}
    </svg>
  )
}

export function NoticeDialog({ notice, onClose }) {
  const id = useId()
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[80] p-4" onClick={onClose}>
      <div
        role={notice.tone === 'error' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={notice.message ? `${id}-text` : undefined}
        className="bg-surface rounded-card p-5 max-w-sm w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex gap-3 items-start">
          <NoticeIcon tone={notice.tone} />
          <div className="min-w-0">
            <p id={`${id}-title`} className="text-[17px] font-semibold text-ink">
              {notice.title}
            </p>
            {notice.message && (
              <p id={`${id}-text`} className="text-sm text-ink-2 mt-1.5 whitespace-pre-line break-words">
                {notice.message}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="mt-5 w-full h-11 px-4 rounded-lg bg-accent hover:bg-accent-hover text-white text-[15px] font-medium"
        >
          Entendido
        </button>
      </div>
    </div>,
    document.body,
  )
}

export default NoticeHost
