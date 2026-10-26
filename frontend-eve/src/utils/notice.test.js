import { describe, it, expect } from 'vitest'
import { currentNotice, dismissNotice, errorDetail, onNotice, showError, showInfo, showSuccess } from './notice.js'

function clear() {
  while (currentNotice()) dismissNotice()
}

describe('avisos de la app (en vez de alert del navegador)', () => {
  it('un error dice qué falló y por qué (lo que respondió el servidor)', () => {
    clear()
    showError('No se pudo exportar', { response: { data: { message: 'Esta campaña no tiene afiliados' } } })
    expect(currentNotice()).toEqual({ tone: 'error', title: 'No se pudo exportar', message: 'Esta campaña no tiene afiliados' })
    clear()
  })

  it('sin respuesta del servidor, es la conexión; sin error, solo el título', () => {
    expect(errorDetail(new Error('Network Error'))).toBe('Revisa tu conexión e inténtalo de nuevo.')
    expect(errorDetail({ response: { status: 500, data: {} } })).toBe('')
    expect(errorDetail({ response: { data: { message: ['cédula vacía', 'nombre vacío'] } } })).toBe('cédula vacía\nnombre vacío')
    clear()
    showError('No se pudo guardar')
    expect(currentNotice().message).toBe('')
    clear()
  })

  it('el error puede decir además qué hacer', () => {
    clear()
    showError('La cuenta se creó, pero no se pudo poner el plazo', { response: { data: { message: 'Fecha inválida' } } }, 'Pónselo con «Plazo» en la lista.')
    expect(currentNotice().message).toBe('Fecha inválida\nPónselo con «Plazo» en la lista.')
    clear()
  })

  it('«no hay nada» es informativo y «Listo» es de éxito', () => {
    clear()
    showInfo('No hay nada cargado todavía para exportar')
    expect(currentNotice()).toEqual({ tone: 'info', title: 'No hay nada cargado todavía para exportar', message: '' })
    clear()
    showSuccess('Se aplicaron 3 corrección(es).')
    expect(currentNotice()).toEqual({ tone: 'success', title: 'Listo', message: 'Se aplicaron 3 corrección(es).' })
    clear()
  })

  it('si llegan varios seguidos, salen uno detrás de otro', () => {
    clear()
    const seen = []
    const stop = onNotice((n) => seen.push(n?.title ?? null))
    showError('Primero')
    showError('Segundo')
    expect(currentNotice().title).toBe('Primero')
    dismissNotice()
    expect(currentNotice().title).toBe('Segundo')
    dismissNotice()
    expect(currentNotice()).toBeNull()
    expect(seen).toEqual(['Primero', 'Primero', 'Segundo', null])
    stop()
  })
})
