import { useEffect, useRef } from 'react'

// Los avisos de arriba (soporte del Super Admin, plazo de acceso) van juntos y
// pegados arriba al bajar por la página. Su alto queda en la variable CSS
// --top-banners-h, para que lo que también se pega arriba (el buscador del
// Pedagogo de Afiliados) quede justo debajo y no tapado por el aviso.
function TopBanners({ children }) {
  const ref = useRef(null)

  useEffect(() => {
    const el = ref.current
    const root = document.documentElement
    const update = () => root.style.setProperty('--top-banners-h', `${el.offsetHeight}px`)
    update()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      observer.disconnect()
      root.style.removeProperty('--top-banners-h')
    }
  }, [])

  return (
    <div ref={ref} className="sticky top-0 z-[60] print:hidden">
      {children}
    </div>
  )
}

export default TopBanners
