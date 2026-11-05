import { describe, it, expect } from 'vitest'
import {
  NO_COORDINATOR,
  coordinatorOptions,
  leaderOptions,
  optionLabel,
  keepIfListed,
  filterByPeople,
  notFoundRows,
  notFoundGroups,
} from './notFoundReport.js'

const person = (firstName, lastName, phone) => ({ firstName, lastName, phone })
const maria = { coordinatorCedula: '52418903', coordinator: { personCedula: '52418903', person: person('MARÍA', 'GÓMEZ') } }
const carlos = { coordinatorCedula: '80112345', coordinator: { personCedula: '80112345', person: person('CARLOS', 'RUIZ') } }
const affiliate = (cedula, leaderCedula, leader, coordinator) => ({
  personCedula: cedula,
  person: person(`N${cedula}`, `A${cedula}`, cedula === '1' ? '3104567788' : ''),
  leaderCedula,
  leader: { ...coordinator, person: person(leader, 'L') },
})

// Ya ordenados como en pantalla: coordinador y líder
const list = [
  affiliate('1', '10', 'LUIS', maria),
  affiliate('2', '10', 'LUIS', maria),
  affiliate('3', '11', 'SANDRA', maria),
  affiliate('4', '20', 'PEDRO', carlos),
  { personCedula: '5', person: person('N5', 'A5'), leaderCedula: '30', leader: { person: person('SIN', 'COORD') } },
]
const options = { nameHeader: 'Nombre Afiliado' }

describe('filtros por coordinador y líder', () => {
  it('coordinadores de la A a la Z con cuántos tiene cada uno; «Sin coordinador» al final', () => {
    expect(coordinatorOptions(list)).toEqual([
      { key: '80112345', name: 'CARLOS RUIZ', count: 1 },
      { key: '52418903', name: 'MARÍA GÓMEZ', count: 3 },
      { key: NO_COORDINATOR, name: 'Sin coordinador', count: 1 },
    ])
    expect(optionLabel({ name: 'MARÍA GÓMEZ', count: 1250 })).toBe('MARÍA GÓMEZ (1.250)')
  })

  it('los líderes de un coordinador, y filtrar por ellos', () => {
    const ofMaria = filterByPeople(list, '52418903', '')
    expect(ofMaria.map((a) => a.personCedula)).toEqual(['1', '2', '3'])
    expect(leaderOptions(ofMaria).map((o) => [o.name, o.count])).toEqual([
      ['LUIS L', 2],
      ['SANDRA L', 1],
    ])
    expect(filterByPeople(list, '52418903', '11').map((a) => a.personCedula)).toEqual(['3'])
    expect(filterByPeople(list, NO_COORDINATOR, '').map((a) => a.personCedula)).toEqual(['5'])
    expect(filterByPeople(list, '', '')).toEqual(list)
  })

  it('si el filtro elegido ya no está en la lista, vuelve a «todos»', () => {
    const coords = coordinatorOptions(list)
    expect(keepIfListed('52418903', coords)).toBe('52418903')
    expect(keepIfListed('99', coords)).toBe('')
  })
})

describe('filas del Excel y del PDF', () => {
  it('todo junto, sin subtotales: como antes, con el TOTAL', () => {
    const rows = notFoundRows(list, options)
    expect(rows).toHaveLength(6)
    expect(rows[0]).toEqual({
      '#': 1,
      'CC Afiliado': '1',
      'Nombre Afiliado': 'N1 A1',
      Teléfono: '3104567788',
      'CC Líder': '10',
      'Nombre Líder': 'LUIS L',
      'CC Coordinador': '52418903',
      'Nombre Coordinador': 'MARÍA GÓMEZ',
    })
    expect(rows[5]['Nombre Afiliado']).toBe('TOTAL: 5 no encontrados')
    expect(rows[5]['Nombre Líder']).toBe('4 líderes')
  })

  it('con subtotal por líder: los de cada líder juntos y el número sigue', () => {
    const rows = notFoundRows(list.slice(0, 3), { ...options, subtotals: true })
    expect(rows.map((r) => [r['#'], r['Nombre Afiliado']])).toEqual([
      [1, 'N1 A1'],
      [2, 'N2 A2'],
      ['', 'Subtotal LUIS L: 2 no encontrados'],
      [3, 'N3 A3'],
      ['', 'Subtotal SANDRA L: 1 no encontrado'],
      ['', 'TOTAL: 3 no encontrados'],
    ])
  })

  it('agrupa por líder aunque la lista venga ordenada por otra cosa', () => {
    const mixed = [list[0], list[2], list[1]]
    const rows = notFoundRows(mixed, { ...options, subtotals: true })
    expect(rows.map((r) => r['CC Afiliado'] || r['Nombre Afiliado'])).toEqual([
      '1',
      '2',
      'Subtotal LUIS L: 2 no encontrados',
      '3',
      'Subtotal SANDRA L: 1 no encontrado',
      'TOTAL: 3 no encontrados',
    ])
  })

  it('sin afiliados no hay TOTAL', () => {
    expect(notFoundRows([], options)).toEqual([])
  })

  it('una hoja por coordinador, de la A a la Z, sin las columnas del coordinador y con su propio total', () => {
    const groups = notFoundGroups(list, { ...options, subtotals: true })
    expect(groups.map((g) => [g.sheetName, g.sectionTitle])).toEqual([
      ['CARLOS RUIZ 2345', 'Coordinador: CARLOS RUIZ (CC 80112345)'],
      ['MARÍA GÓMEZ 8903', 'Coordinador: MARÍA GÓMEZ (CC 52418903)'],
      ['Sin coordinador', 'Sin coordinador'],
    ])
    const maria = groups[1].rows
    expect(Object.keys(maria[0])).not.toContain('CC Coordinador')
    expect(maria.at(-1)['Nombre Afiliado']).toBe('TOTAL MARÍA GÓMEZ: 3 no encontrados')
    expect(maria.at(-1)['Nombre Líder']).toBe('2 líderes')
    expect(maria[0]['#']).toBe(1)
  })
})
