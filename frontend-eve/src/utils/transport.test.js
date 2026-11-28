import { describe, expect, it } from 'vitest'
import {
  applyPending,
  carsText,
  cedulaLabel,
  isChosenNow,
  toggleChosen,
  dateTimeLabel,
  minutesLabel,
  shortDate,
  cedulaTail,
  daysUntil,
  dayLabel,
  directionsUrl,
  fold,
  fromLocalInput,
  initials,
  normalizePlate,
  pct,
  phoneLabel,
  plateLabel,
  plateTyping,
  pointAddress,
  pointMapState,
  searchLeaders,
  timeLabel,
  clockLabel,
  titleName,
  toLocalInput,
} from './transport.js'

describe('placas', () => {
  it('como el servidor', () => {
    expect(normalizePlate('kfm-482')).toBe('KFM482')
    expect(normalizePlate('ABC12D')).toBe('ABC12D')
    expect(normalizePlate('ABCDEF')).toBeNull()
    expect(normalizePlate('')).toBeNull()
  })
  it('se ven con espacio y se escriben en mayúscula', () => {
    expect(plateLabel('KFM482')).toBe('KFM 482')
    expect(plateTyping('kfm4')).toBe('KFM 4')
    expect(plateTyping('kfm-48299')).toBe('KFM 4829')
  })
})

describe('textos', () => {
  it('celular de 10 números con espacios', () => {
    expect(phoneLabel('3005550142')).toBe('300 555 0142')
  })
  it('nombres', () => {
    expect(titleName('MARÍA FERNANDA GIL')).toBe('María Fernanda Gil')
    expect(initials('María Fernanda Gil')).toBe('MG')
    expect(initials('')).toBe('?')
    expect(fold('Álvaro Núñez')).toBe('alvaro nunez')
  })
  it('cédula sin mostrarla entera', () => {
    expect(cedulaTail('52123418')).toBe('termina en 418')
  })
  it('carros y porcentajes', () => {
    expect(carsText(1)).toBe('1 carro')
    expect(carsText(3)).toBe('3 carros')
    expect(pct(22, 30)).toBe(73)
    expect(pct(5, 0)).toBe(0)
  })
})

describe('fechas de Colombia', () => {
  it('la hora', () => {
    expect(timeLabel('2027-10-31T14:12:00Z')).toMatch(/^9:12/)
  })
  it('la hora límite del punto, como se lee', () => {
    expect(clockLabel('06:30')).toBe('6:30 a. m.')
    expect(clockLabel('18:05')).toBe('6:05 p. m.')
    expect(clockLabel('00:15')).toBe('12:15 a. m.')
    expect(clockLabel('12:00')).toBe('12:00 p. m.')
    expect(clockLabel('06:30:00')).toBe('6:30 a. m.')
    expect(clockLabel('')).toBe('')
    expect(clockLabel(null)).toBe('')
    expect(clockLabel('25:00')).toBe('')
  })
  it('el día', () => {
    expect(dayLabel('2027-10-31')).toContain('31 de octubre')
  })
  it('cuántos días faltan', () => {
    expect(daysUntil('2027-10-31', new Date('2027-10-25T15:00:00Z'))).toBe(6)
    expect(daysUntil('2027-10-31', new Date('2027-11-01T03:00:00Z'))).toBe(0)
  })
  it('fecha corta, fecha con hora y minutos', () => {
    expect(shortDate('2027-10-23T23:00:00Z')).toBe('23 oct')
    expect(dateTimeLabel('2027-10-23T23:00:00Z')).toMatch(/^sáb 23 oct, 6:00/)
    expect(minutesLabel(45)).toBe('45 min')
    expect(minutesLabel(120)).toBe('2 h')
    expect(minutesLabel(920)).toBe('15 h 20 min')
  })
  it('ida y vuelta del campo de fecha y hora', () => {
    expect(toLocalInput('2027-10-23T23:00:00Z')).toBe('2027-10-23T18:00')
    expect(fromLocalInput('2027-10-23T18:00')).toBe('2027-10-23T23:00:00.000Z')
  })
})

describe('buscar líderes guardados en el celular', () => {
  const leaders = [
    ['52123418', 'ANA MILENA SUÁREZ', '1'],
    ['80111222', 'WILMAR ORTIZ', '2'],
    ['52999000', 'MARÍA FERNANDA GIL', '1'],
  ]
  it('por nombre, sin tildes y en cualquier orden', () => {
    expect(searchLeaders(leaders, 'suarez ana').map((l) => l[0])).toEqual(['52123418'])
    expect(searchLeaders(leaders, 'maria').map((l) => l[0])).toEqual(['52999000'])
  })
  it('por cédula: desde 3 cifras, primero las que empiezan así', () => {
    expect(searchLeaders(leaders, '521').map((l) => l[0])).toEqual(['52123418'])
    expect(searchLeaders(leaders, '5').length).toBe(0)
    expect(searchLeaders(leaders, '2.12').map((l) => l[0])).toEqual(['52123418'])
    expect(searchLeaders([...leaders, ['10521000', 'LUIS PEÑA', '2']], '521').map((l) => l[0])).toEqual(['52123418', '10521000'])
  })
  it('nombre y apellido salteados', () => {
    expect(searchLeaders(leaders, 'ana suarez').map((l) => l[0])).toEqual(['52123418'])
  })
  it('nada si no escribe', () => {
    expect(searchLeaders(leaders, '  ')).toEqual([])
  })
})

describe('lo que sigue en fila sin señal se ve en el punto', () => {
  const state = {
    counts: { need: 30, delivered: 22, waiting: 1, missing: 7 },
    coordinators: [{ cedula: 'A', name: 'ANA BELTRÁN', cars: 10, delivered: 5, remaining: 5 }],
    waiting: [{ clientId: 'w1', plate: 'GZX715', arrivedAt: '2027-10-31T13:52:00Z' }],
    recent: [],
    request: null,
  }
  it('una entrega del que esperaba: sale de esperando y suma al coordinador', () => {
    const out = applyPending(state, [
      {
        id: 'c1',
        kind: 'delivery',
        at: '2027-10-31T14:10:00Z',
        body: { plate: 'GZX715', leaderCedula: '52123418', leaderDisplay: 'ANA MILENA SUÁREZ', coordinatorCedula: 'A', by: 'Daniel' },
        photo: {},
      },
    ])
    expect(out.counts).toEqual({ need: 30, delivered: 23, waiting: 0, missing: 7 })
    expect(out.coordinators[0]).toMatchObject({ delivered: 6, remaining: 4 })
    expect(out.recent[0]).toMatchObject({ plate: 'GZX715', leaderName: 'ANA MILENA SUÁREZ', pending: true, hasPhoto: true })
    expect(state.counts.delivered).toBe(22)
  })
  it('un carro que llega sin líder queda esperando', () => {
    const out = applyPending(state, [{ id: 'w2', kind: 'delivery', at: '2027-10-31T14:12:00Z', body: { plate: 'MNB204', by: 'Laura' } }])
    expect(out.counts.waiting).toBe(2)
    expect(out.counts.missing).toBe(6)
  })
  it('lo que el servidor ya tiene no se cuenta dos veces', () => {
    const op = { id: 'w1', kind: 'delivery', at: 'x', body: { plate: 'GZX715', by: 'Laura' } }
    expect(applyPending(state, [op]).counts.waiting).toBe(1)
    expect(
      applyPending(state, [{ ...op, id: 'c9', sent: true, body: { ...op.body, leaderCedula: '1', coordinatorCedula: 'A' } }]).counts
        .delivered,
    ).toBe(22)
  })
  it('pedir carros y «Ya se solucionó»', () => {
    const pedido = applyPending(state, [{ id: 'q1', kind: 'request', at: '2027-10-31T14:12:00Z', body: { howMany: 5, by: 'Daniel' } }])
    expect(pedido.request).toMatchObject({ howMany: 5, pending: true })
    expect(applyPending({ ...state, request: { id: 3 } }, [{ id: 'r1', kind: 'resolve', at: 'x', body: {} }]).request).toBeNull()
  })
})

describe('la dirección del punto', () => {
  const point = { address: 'Cra 71D con Cl 6 Sur', zone: 'Kennedy', city: 'BOGOTÁ', lat: 4.62, lng: -74.15, active: true }
  it('en una línea', () => {
    expect(pointAddress(point)).toBe('Cra 71D con Cl 6 Sur · Kennedy')
    expect(pointAddress({ address: 'Calle 1', zone: null })).toBe('Calle 1')
    expect(pointAddress(null)).toBe('')
  })
  it('cómo llegar: por la ubicación o, si no tiene, por la dirección', () => {
    expect(directionsUrl(point)).toBe('https://www.google.com/maps/dir/?api=1&destination=4.62,-74.15')
    expect(directionsUrl({ ...point, lat: null, lng: null })).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=Cra%2071D%20con%20Cl%206%20Sur%2C%20Kennedy%2C%20BOGOT%C3%81',
    )
    expect(directionsUrl(null)).toBeNull()
  })
  it('el color en el mapa', () => {
    expect(pointMapState({ point, managerName: 'Sofía' })).toBe('ok')
    expect(pointMapState({ point, managerName: null })).toBe('noManager')
    expect(pointMapState({ point: { ...point, active: false }, managerName: 'Sofía' })).toBe('off')
  })
})

describe('carros recomendados', () => {
  it('la cédula con puntos de miles', () => {
    expect(cedulaLabel('79123456')).toBe('79.123.456')
    expect(cedulaLabel('1019876543')).toBe('1.019.876.543')
    expect(cedulaLabel(null)).toBe('')
  })
  it('escoger y quitar solo cuenta lo que de verdad cambia', () => {
    let c = { added: new Set(), removed: new Set() }
    c = toggleChosen(c, 'A', false, true)
    c = toggleChosen(c, 'B', true, false)
    c = toggleChosen(c, 'C', true, true)
    expect([...c.added]).toEqual(['A'])
    expect([...c.removed]).toEqual(['B'])
    expect(isChosenNow(c, 'A', false)).toBe(true)
    expect(isChosenNow(c, 'B', true)).toBe(false)
    expect(isChosenNow(c, 'C', true)).toBe(true)
    // Volver a como estaba deshace el cambio
    c = toggleChosen(c, 'A', false, false)
    c = toggleChosen(c, 'B', true, true)
    expect(c.added.size + c.removed.size).toBe(0)
  })
})
