import { describe, it, expect } from 'vitest'
import { chunks, importSummary, leaderOption, templateFileName, toUploadCount, uploadLabel } from './offlineExcel.js'

describe('digitar sin internet', () => {
  it('cada líder en la lista, con su cédula al final', () => {
    expect(leaderOption({ name: 'ADRIANA RAMOS', cedula: '1045678' })).toBe('ADRIANA RAMOS — 1045678')
  })

  it('el nombre del archivo', () => {
    expect(templateFileName('ANA TORRES')).toBe('plantilla-sin-internet-ana-torres.xlsx')
    expect(templateFileName('José Núñez', true)).toBe('corregir-jose-nunez.xlsx')
  })

  it('cuántas se suben y qué dice el botón', () => {
    expect(toUploadCount({ new: 45, cross: 2, same: 3, error: 1 })).toBe(47)
    expect(uploadLabel({ new: 45, cross: 2 })).toBe('Subir 45 y anotar 2 cruces')
    expect(uploadLabel({ new: 1, cross: 0 })).toBe('Subir 1')
    expect(uploadLabel({ new: 0, cross: 1 })).toBe('Anotar 1 cruce')
    expect(uploadLabel({ new: 3, cross: 0 }, true)).toBe('Pasar a mi planilla 3')
    expect(uploadLabel({ new: 0, cross: 0 })).toBe('Nada para subir')
  })

  it('de a pocas filas', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })

  it('al terminar', () => {
    const results = [{ kind: 'created' }, { kind: 'created' }, { kind: 'cross' }, { kind: 'error' }]
    expect(importSummary(results)).toBe('Entraron 2 · 1 cruce anotado · 1 con error')
    expect(importSummary([{ kind: 'pending' }], true)).toBe('1 quedó en la planilla')
    expect(importSummary([])).toBe('No había nada para subir')
  })
})
