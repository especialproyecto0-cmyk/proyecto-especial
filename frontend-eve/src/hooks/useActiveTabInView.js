import { useEffect, useState } from 'react'

// En el celular las pestañas van en una fila que se desliza de lado: si la
// activa quedó fuera de la vista (ej. entraste por un link a "Marcados"), la
// fila se corre sola hasta mostrarla. Solo mueve la fila, no la página.
// La pestaña activa se marca con aria-selected="true" o data-active="true".
// Devuelve un ref de callback: funciona aunque la fila aparezca después
// (cuando la pantalla termina de cargar).
export default function useActiveTabInView(activeKey) {
  const [row, setRow] = useState(null)
  useEffect(() => {
    const active = row?.querySelector('[aria-selected="true"], [data-active="true"]')
    if (!active) return
    const rowBox = row.getBoundingClientRect()
    const tabBox = active.getBoundingClientRect()
    if (tabBox.left < rowBox.left || tabBox.right > rowBox.right) {
      row.scrollBy({ left: tabBox.left - rowBox.left - (rowBox.width - tabBox.width) / 2 })
    }
  }, [row, activeKey])
  return setRow
}
