import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LoginCode, LoginSetup, RecoveryCodes } from './TwoFactorScreens.jsx'

const noop = () => {}

describe('verificación en dos pasos (pantallas)', () => {
  it('al entrar: el código de 6 números con teclado de números, y la salida si no tiene el celular', () => {
    const html = renderToStaticMarkup(<LoginCode ticket="t" onDone={noop} onRestart={noop} />)
    expect(html).toContain('Verificación en dos pasos')
    expect(html).toContain('inputMode="numeric"')
    expect(html).toContain('autoComplete="one-time-code"')
    expect(html).toContain('¿No tienes el celular? Usa un código de respaldo')
    expect(html).toMatch(/<button type="submit" disabled=""[^>]*>Entrar<\/button>/)
  })

  it('la primera vez: explica por qué y prepara el QR', () => {
    const html = renderToStaticMarkup(<LoginSetup ticket="t" username="jorge.super" onDone={noop} onRestart={noop} />)
    expect(html).toContain('Protege tu cuenta de Super Admin')
    expect(html).toContain('Preparando tu código…')
  })

  it('los códigos de respaldo: se ven, se descargan o copian, y no sigue sin confirmar que los guardó', () => {
    const html = renderToStaticMarkup(
      <RecoveryCodes codes={['AAAA-BBBB', 'CCCC-DDDD']} username="jorge.super" continueLabel="Entrar a EVE" onContinue={noop} />,
    )
    expect(html).toContain('AAAA-BBBB')
    expect(html).toContain('data-secret')
    expect(html).toContain('Descargar')
    expect(html).toContain('Copiar')
    expect(html).toContain('Ya los guardé en un lugar seguro, fuera del celular.')
    expect(html).toMatch(/<button type="button" disabled=""[^>]*>Entrar a EVE<\/button>/)
  })
})
