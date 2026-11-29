import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { BottomTabs, FieldPage, ProgressBar, StatusTag } from './FieldUi.jsx'
import { NoticeBox } from './NoticeBox.jsx'

const tabs = [
  { id: 'digit', label: 'Digitar', count: 3, alert: true },
  { id: 'notIn', label: 'Lo que no entró', short: 'No entró', count: 0 },
  { id: 'leaders', label: 'Mis líderes' },
  { id: 'activities', label: 'Actividades', count: 1234 },
]

describe('la página de campo (punto 79)', () => {
  it('con una sola pestaña no hay barra; con más, sí, con la escogida marcada', () => {
    const one = renderToStaticMarkup(
      <FieldPage title="Digitar" name="Ana" onLogout={() => {}} tabs={tabs.slice(0, 1)} activeTab="digit">
        hola
      </FieldPage>,
    )
    expect(one).not.toContain('role="tablist"')
    expect(one).toContain('Digitar')
    expect(one).toContain('Salir')
    const many = renderToStaticMarkup(
      <FieldPage title="Mis líderes" name="Ana" onLogout={() => {}} tabs={tabs} activeTab="leaders" onTab={() => {}}>
        hola
      </FieldPage>,
    )
    expect(many).toContain('role="tablist" aria-label="Qué ver"')
    expect(many).toMatch(/aria-selected="true" aria-label="Mis líderes"/)
    expect(many).toMatch(/aria-selected="false" aria-label="Digitar, 3"/)
  })

  it('el número: solo si es mayor que 0, en rojo si es algo por hacer y 99+ si no cabe', () => {
    const html = renderToStaticMarkup(<BottomTabs tabs={tabs} active="digit" onSelect={() => {}} />)
    expect(html).toContain('aria-label="Lo que no entró"')
    expect(html).toContain('aria-label="Actividades, 1.234"')
    expect(html).toContain('99+')
    expect(html).toMatch(/bg-bad text-white[^>]*>3</)
    // En el celular, el texto corto
    expect(html).toContain('No entró')
  })
})

describe('las piezas', () => {
  it('la etiqueta en sus cuatro tonos y la barra siempre azul, de 0 a 100', () => {
    expect(renderToStaticMarkup(<StatusTag tone="green">Aprobado</StatusTag>)).toContain('text-ok')
    expect(renderToStaticMarkup(<StatusTag tone="nada">X</StatusTag>)).toContain('text-ink-2')
    const bar = renderToStaticMarkup(<ProgressBar percent={140} label="Avance" />)
    expect(bar).toContain('aria-valuenow="100"')
    expect(bar).toContain('bg-accent')
  })

  it('el aviso con título, texto y botón', () => {
    const html = renderToStaticMarkup(
      <NoticeBox tone="warn" title="Se cerró" action={<button type="button">×</button>}>
        Habla con el admin
      </NoticeBox>,
    )
    expect(html).toContain('bg-warn/10')
    expect(html).toContain('Se cerró')
    expect(html).toContain('Habla con el admin')
    expect(html).toContain('<button type="button">×</button>')
  })
})
