import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import PersonLink, { FichaLink } from './PersonLink.jsx'
import { PersonDetailContext } from '../hooks/personDetailContext.js'

const withProvider = (node) => (
  <PersonDetailContext.Provider value={{ openPerson: () => {} }}>{node}</PersonDetailContext.Provider>
)

describe('PersonLink', () => {
  it('con proveedor de fichas y cédula, el nombre es un botón que abre la ficha', () => {
    const html = renderToStaticMarkup(withProvider(<PersonLink cedula="123">ANA PEREZ</PersonLink>))
    expect(html).toContain('<button')
    expect(html).toContain('Ana Perez')
  })

  it('el nombre guardado en mayúsculas sale con mayúscula inicial; lo demás, tal cual (punto 92)', () => {
    expect(renderToStaticMarkup(withProvider(<PersonLink cedula="1">MARÍA DE LA CRUZ</PersonLink>))).toContain('María de la Cruz')
    expect(renderToStaticMarkup(<PersonLink cedula="1">Sin coordinador</PersonLink>)).toContain('Sin coordinador')
    expect(renderToStaticMarkup(withProvider(<PersonLink asIs cedula="1">ANA PEREZ</PersonLink>))).toContain('ANA PEREZ')
  })

  it('sin proveedor (Líder, Coordinador, Pedagogo) es texto plano — nunca un enlace que no lleva a nada', () => {
    const html = renderToStaticMarkup(<PersonLink cedula="123">ANA PEREZ</PersonLink>)
    expect(html).not.toContain('<button')
    expect(html).toContain('Ana Perez')
  })

  it('sin cédula (ej. "Sin coordinador") tampoco es enlace', () => {
    const html = renderToStaticMarkup(withProvider(<PersonLink cedula={null}>Sin coordinador</PersonLink>))
    expect(html).not.toContain('<button')
  })
})

describe('FichaLink', () => {
  it('se muestra solo con proveedor y cédula', () => {
    expect(renderToStaticMarkup(withProvider(<FichaLink cedula="123" />))).toContain('ficha ›')
    expect(renderToStaticMarkup(<FichaLink cedula="123" />)).toBe('')
    expect(renderToStaticMarkup(withProvider(<FichaLink cedula={null} />))).toBe('')
  })
})
