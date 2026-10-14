import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LogoutButton } from './AccountControls.jsx'
import { initials, personName } from '../utils/accountName.js'
import Header from './Header.jsx'

const coord = { username: 'coord2.apellido2', role: 'coordinator', firstName: 'COORDINADOR', lastName: 'APELLIDO2' }

describe('quién está adentro', () => {
  it('nombre e iniciales', () => {
    expect(personName(coord)).toBe('COORDINADOR APELLIDO2')
    expect(initials(coord)).toBe('CA')
    expect(personName({ username: 'jorge.super' })).toBe('jorge.super')
    expect(initials({ username: 'jorge.super' })).toBe('JO')
  })
})

describe('Salir', () => {
  it('es un botón que se ve, con el texto que le toca', () => {
    expect(renderToStaticMarkup(<LogoutButton onLogout={() => {}} />)).toMatch(/<button[^>]*>.*Salir<\/button>/)
    expect(renderToStaticMarkup(<LogoutButton onLogout={() => {}} label="Cerrar sesión" />)).toContain('Cerrar sesión')
  })
})

describe('encabezado de Líder y Coordinador', () => {
  it('con un solo rol: nombre, rol, Salir y el título; sin "Ver como"', () => {
    const html = renderToStaticMarkup(<Header title="Mis Afiliados" user={{ ...coord, role: 'leader' }} onLogout={() => {}} />)
    expect(html).toContain('COORDINADOR APELLIDO2')
    expect(html).toContain('Líder')
    expect(html).toContain('Salir')
    expect(html).toContain('Mis Afiliados')
    expect(html).not.toContain('Ver como')
  })

  it('con los dos roles: "Ver como" con los dos, marcado el actual', () => {
    const html = renderToStaticMarkup(
      <Header title="Mis Líderes" user={{ ...coord, otherRole: 'leader' }} onLogout={() => {}} onSwitchRole={() => {}} />,
    )
    expect(html).toContain('Ver como')
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*Coordinador/)
    expect(html).toMatch(/aria-pressed="false"[^>]*>.*Líder/)
  })
})
