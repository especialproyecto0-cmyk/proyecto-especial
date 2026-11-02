import { describe, expect, it } from 'vitest'
import {
  MAX_SHEETS,
  alsoCounts,
  alsoText,
  countText,
  dataOnlyShown,
  isShown,
  partsFor,
  peopleOf,
  sheetsFilename,
  toggleShown,
} from './personSheetsPick.js'
import { hiddenExcept, partsOfSheets, sheetParts, withoutParts } from './personSheet.js'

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

  it('«Solo los datos» deja los datos personales y dónde vota', () => {
    expect(dataOnlyShown()).toEqual(['personal', 'voting'])
  })

  it('si alguno tiene otro rol, sus partes salen aparte', () => {
    const parts = partsFor('coordinators', true, { leader: 1, coordinator: 0 })
    expect(parts.map((p) => p.label)).toEqual([
      'Foto',
      'Datos personales',
      'Dónde vota',
      'Como coordinador',
      'Sus líderes (la lista)',
      'Como líder',
      'Sus afiliados (la lista)',
    ])
    expect(parts.filter((p) => p.group).map((p) => [p.id, p.group])).toEqual([
      ['leader', 'leader'],
      ['affiliates', 'leader'],
    ])
    // Su propio rol no se repite
    expect(partsFor('leaders', false, { leader: 3, coordinator: 0 }).map((p) => p.id)).toEqual([
      'personal',
      'voting',
      'leader',
      'affiliates',
    ])
    expect(partsFor('affiliates', false, { leader: 1, coordinator: 1 }).map((p) => p.id)).toEqual([
      'personal',
      'voting',
      'coordinator',
      'leaders',
      'leader',
      'affiliates',
    ])
  })

  it('cuántos de la lista tienen otro rol', () => {
    const people = [{ cedula: '1' }, { cedula: '2' }, { cedula: '3' }]
    const coordinators = [{ personCedula: '1' }]
    const leaders = [{ personCedula: '1' }, { personCedula: '3' }, { personCedula: '9' }]
    expect(alsoCounts('coordinators', people, coordinators, leaders)).toEqual({ coordinator: 0, leader: 2 })
    expect(alsoCounts('leaders', people, coordinators, leaders)).toEqual({ coordinator: 1, leader: 0 })
    expect(alsoCounts('affiliates', people, coordinators, leaders)).toEqual({ coordinator: 1, leader: 2 })
    expect(alsoCounts('affiliates', people, null, null)).toEqual({ coordinator: 0, leader: 0 })
  })

  it('el aviso encima de esas casillas', () => {
    expect(alsoText('leader', 1, 9)).toBe('1 de los 9 también es líder. En su ficha sale además:')
    expect(alsoText('leader', 2, 9)).toBe('2 de los 9 también son líderes. En sus fichas sale además:')
    expect(alsoText('coordinator', 4, 4)).toBe('Los 4 también son coordinadores. En sus fichas sale además:')
    expect(alsoText('leader', 1, 1)).toBe('También es líder. En su ficha sale además:')
  })

  it('marcar y desmarcar: todo es null, también lo que aparezca después', () => {
    const parts = partsFor('leaders', true)
    expect(isShown(null, 'leader')).toBe(true)
    const noPhoto = toggleShown(null, parts, 'photo')
    expect(noPhoto).toEqual(['personal', 'voting', 'leader', 'affiliates'])
    expect(isShown(noPhoto, 'photo')).toBe(false)
    // Una parte de otro rol que aparece después no sale si ya se escogió qué sale
    expect(isShown(noPhoto, 'coordinator')).toBe(false)
    expect(toggleShown(noPhoto, parts, 'photo')).toBeNull()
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
    const parts = partsFor('leaders', true)
    expect(countText(42, 'los líderes de Carlos Ruiz', parts, ['personal', 'voting', 'leader'])).toEqual({
      ok: true,
      text: 'Salen 42 fichas',
      detail: 'los líderes de Carlos Ruiz, en orden alfabético, una por hoja · sin foto ni listas',
    })
    expect(countText(1, 'los afiliados de Ana', parts, null)).toEqual({
      ok: true,
      text: 'Salen 1 ficha',
      detail: 'los afiliados de Ana, en orden alfabético, una por hoja',
    })
    expect(countText(5, 'x', parts, ['photo', 'personal', 'voting', 'leader']).detail).toMatch(/· sin listas$/)
    expect(countText(5, 'x', parts, dataOnlyShown()).detail).toMatch(/· solo los datos$/)
    expect(countText(5, 'x', parts, []).detail).toMatch(/· solo el nombre y la cédula$/)
    // Con dos roles, «sin listas» solo si no sale ninguna de las dos
    const two = partsFor('coordinators', false, { leader: 1 })
    expect(countText(5, 'x', two, ['personal', 'voting', 'coordinator', 'leaders', 'leader']).detail).not.toMatch(/sin listas/)
    expect(countText(MAX_SHEETS + 1, 'x', parts, null).ok).toBe(false)
    expect(countText(340, 'x', parts, null).text).toMatch(/^Son 340: el máximo es 100 por archivo/)
    expect(countText(0, 'x', parts, null)).toEqual({ ok: false, text: 'No hay a quién: escoge otro.' })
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

  it('sale solo lo marcado: a una coordinadora que también es líder no le sale «Como líder» si no se marcó', () => {
    const coordinatorAndLeader = {
      ...sheet,
      blocks: [sheet.blocks[0], { id: 'coordinator', title: 'Como coordinador', fields: [] }, ...sheet.blocks.slice(1)],
    }
    const parts = partsOfSheets([coordinatorAndLeader], true)
    const hidden = hiddenExcept(parts, ['photo', 'personal'])
    expect(hidden).toEqual(['voting', 'coordinator', 'leader', 'affiliates'])
    expect(withoutParts(coordinatorAndLeader, hidden).blocks.map((b) => b.id)).toEqual(['personal'])
    // Todo: no se quita nada
    expect(hiddenExcept(parts, null)).toEqual([])
  })

  it('quitar partes deja el nombre y la cédula', () => {
    const out = withoutParts(sheet, ['affiliates', 'voting'])
    expect(out.blocks.map((b) => b.id)).toEqual(['personal', 'leader'])
    expect(out.name).toBe('ANA PÉREZ')
    expect(withoutParts(sheet, [])).toBe(sheet)
  })
})
