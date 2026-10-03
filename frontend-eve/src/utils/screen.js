// ¿Pantalla de celular? (mismo corte que "md" de Tailwind: menos de 768px).
// Se usa para pedir/pintar menos filas de una vez en el celular, donde 200
// tarjetas seguidas son 20 pantallas de alto; en computador no cambia nada.
export function isPhone() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 767px)').matches
}

export const PHONE_PAGE_SIZE = 30

export function pageSizeForScreen(desktopSize) {
  return isPhone() ? Math.min(PHONE_PAGE_SIZE, desktopSize) : desktopSize
}
