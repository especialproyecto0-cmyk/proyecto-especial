import { describe, expect, it } from 'vitest'
import { MAX_SHEETS, countText, dataOnlyHidden, partsFor, peopleOf, sheetsFilename } from './personSheetsPick.js'
import { partsOfSheets, sheetParts, withoutParts } from './personSheet.js'

describe('Fichas para imprimir: qué sale', () => {
  it('las casillas según a quién, con la foto si la campaña tiene fotos', () => {
    expect(partsFor('leaders', true).map((p) => p.label)).toEqual([
      'Foto',
      'Datos personales',
      'Dónde vota',
      'Como líder',
      'Sus afiliados (la lista)',
    ])
    expect(partsFor('coordinators', false).map((p) => p.id)).toEqual(['personal', 'voting', 'coordinator', 'leaders'])
    expect(partsFor('affiliates', true).map((p) => p.label)).toEqual(['Foto', 'Datos personales', 'Como afiliado'])
  })

  it('«Solo los datos» quita la foto, los totales y las listas', () => {
    expect(dataOnlyHidden(partsFor('leaders', true))).toEqual(['photo', 'leader', 'affiliates'])
  })
})

describe('Fichas para imprimir: de quién', () => {
  it('en orden alfabético, con su cédula', () => {
    const rows = [
      { personCedula: '2', person: { firstName: 'ZOILA', lastName: 'RÍOS' } },
      { personCedula: '1', person: { firstName: 'ÁNGEL', lastName: 'PÉREZ' } },
    ]
    expect(peopleOf(rows)).toEqual([
      { cedula: '1', name: 'ÁNGEL PÉREZ' },
      { cedula: '2', name: 'ZOILA RÍOS' },
    ])
  })

  it('cuántas salen; más del tope o ninguna no deja seguir', () => {
    expect(countText(42, 'los líderes de Carlos Ruiz', ['photo', 'affiliates'])).toEqual({
      ok: true,
      text: 'Salen 42 fichas',
      detail: 'los líderes de Carlos Ruiz, en orden alfabético, una por hoja · sin foto ni listas',
    })
    expect(countText(1, 'los afiliados de Ana', []).text).toBe('Salen 1 ficha')
    expect(countText(MAX_SHEETS + 1, 'x', []).ok).toBe(false)
    expect(countText(340, 'x', []).text).toMatch(/^Son 340: el máximo es 100 por archivo/)
    expect(countText(0, 'x', [])).toEqual({ ok: false, text: 'No hay a quién: escoge otro.' })
  })

  it('el nombre del archivo', () => {
    expect(sheetsFilename('leaders', 'CARLOS RUIZ ORTIZ', '2026-11-02')).toBe('fichas_lideres_carlos_ruiz_ortiz_2026-11-02.pdf')
    expect(sheetsFilename('coordinators', '', '2026-11-02')).toBe('fichas_coordinadores_2026-11-02.pdf')
  })
})

describe('La ficha impresa: sus partes', () => {
  const sheet = {
    name: 'ANA PÉREZ',
    subtitle: 'CC 1 · Líder',
    blocks: [
      { id: 'personal', title: 'Datos personales', fields: [['Cédula', '1']] },
      { id: 'voting', title: 'Dónde vota', fields: [['Mesa', '12']] },
      { id: 'leader', title: 'Como líder', fields: [['Afiliados', '2']] },
      {
        id: 'affiliates',
        title: 'Sus afiliados',
        table: [{ Afiliado: 'Luis' }, { Afiliado: 'Marta' }, { Afiliado: 'TOTAL: 2 afiliados' }],
      },
    ],
  }

  it('las que tiene esa ficha, con cuántos en las listas', () => {
    expect(sheetParts(sheet, true).map((p) => p.label)).toEqual([
      'Foto',
      'Datos personales',
      'Dónde vota',
      'Como líder',
      'Sus afiliados · 2',
    ])
    expect(sheetParts(sheet, false)[0].id).toBe('personal')
  })

  it('las de muchas fichas juntas, sin repetir', () => {
    const other = { ...sheet, blocks: [sheet.blocks[0], { id: 'coordinator', title: 'Como coordinador', fields: [] }] }
    expect(partsOfSheets([sheet, other], false).map((p) => p.id)).toEqual(['personal', 'voting', 'coordinator', 'leader', 'affiliates'])
  })

  it('quitar partes deja el nombre y la cédula', () => {
    const out = withoutParts(sheet, ['affiliates', 'voting'])
    expect(out.blocks.map((b) => b.id)).toEqual(['personal', 'leader'])
    expect(out.name).toBe('ANA PÉREZ')
    expect(withoutParts(sheet, [])).toBe(sheet)
  })
})
