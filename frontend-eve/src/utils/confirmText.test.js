import { describe, it, expect } from 'vitest'
import { splitQuestion } from './confirmText.js'

describe('pregunta para la ventana de confirmar', () => {
  it('la pregunta va de título y lo demás de explicación', () => {
    expect(splitQuestion('¿Quitarle a Ana sus 3 líderes? Dejará de ver esos 27 afiliados.')).toEqual({
      title: '¿Quitarle a Ana sus 3 líderes?',
      message: 'Dejará de ver esos 27 afiliados.',
    })
  })

  it('si es solo la pregunta, no hay explicación', () => {
    expect(splitQuestion('¿Borrar el formato «Día D»?')).toEqual({ title: '¿Borrar el formato «Día D»?', message: '' })
    expect(splitQuestion('Sin signo de pregunta')).toEqual({ title: 'Sin signo de pregunta', message: '' })
  })
})
