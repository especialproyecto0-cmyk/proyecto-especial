import { useEffect, useRef, useState } from 'react'
import useIsPhone from '../hooks/useIsPhone.js'
import Sheet from './Sheet.jsx'

// El botón ⋯ con las acciones que no van a la vista: en el computador, un
// menú que se abre debajo; en el celular, una ventana que sube desde abajo
// con botones grandes. items: [{ label, onClick, danger?, disabled? }]
function MoreMenu({ label, title, items, className = '' }) {
  const phone = useIsPhone()
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const menu = useRef(null)

  function close(focus = true) {
    setOpen(false)
    if (focus) button.current?.focus()
  }

  // En el computador: se cierra al tocar afuera, con Escape o con Tab, y se
  // mueve con las flechas
  useEffect(() => {
    if (!open || phone) return
    menu.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus()
    const onDown = (e) => {
      if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open, phone])

  function onKeyDown(e) {
    const options = [...(menu.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') ?? [])]
    const at = options.indexOf(document.activeElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab') setOpen(false)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      options[(at + step + options.length) % options.length]?.focus()
    }
  }

  function choose(item) {
    close(false)
    item.onClick()
  }

  return (
    <div className={`relative shrink-0 ${className}`}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        aria-haspopup={phone ? 'dialog' : 'menu'}
        aria-expanded={open}
        className="w-9 h-9 rounded-full text-gray-600 text-xl leading-none hover:bg-gray-100"
      >
        ⋯
      </button>
      {open && phone && (
        <Sheet title={title} onClose={() => close()}>
          <div className="space-y-2">
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={item.disabled}
                onClick={() => choose(item)}
                className={`w-full h-12 px-4 rounded-xl text-left text-[15px] font-medium disabled:opacity-50 ${
                  item.danger ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {open && !phone && (
        <div
          ref={menu}
          role="menu"
          aria-label={title}
          onKeyDown={onKeyDown}
          className="absolute right-0 top-full mt-1 z-30 w-64 rounded-lg bg-white shadow-lg ring-1 ring-black/5 py-1"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => choose(item)}
              className={`w-full px-4 py-2 text-left text-sm disabled:opacity-50 focus:outline-none ${
                item.danger ? 'text-red-700 hover:bg-red-50 focus:bg-red-50' : 'text-gray-800 hover:bg-gray-100 focus:bg-gray-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default MoreMenu
