import { describe, expect, it } from 'vitest'
import { addressKey, alertsDetail, alertsTitle, fakePhone, phoneKey, typingWarnings } from './coordinatorAlerts.js'

const leader = { phone: '3157094821', address: 'CALLE 1 #1-1' }
const me = { phone: '3204445566', address: 'CARRERA 50 #10-20' }
const sent = (over) => ({ id: Math.random(), firstName: 'ANA', phone: '3014785236', address: 'CALLE 9 #9-9', ...over })

describe('cómo se comparan (igual que en el servidor)', () => {
  it('celular y dirección', () => {
    expect(phoneKey('+57 301 478 5236')).toBe('3014785236')
    expect(addressKey('calle 15 # 5 - 5, apto 301')).toEqual({
      full: 'CALLE 15 #5-5, APTO 301',
      base: 'CALLE 15 #5-5',
      hasComplement: true,
    })
    expect(fakePhone('3000000000')).toBe(true)
    expect(fakePhone('3014785236')).toBe(false)
  })
})

describe('el aviso mientras digita', () => {
  it('el celular del líder, el suyo o uno inventado', () => {
    expect(typingWarnings({ phone: '315 709 4821' }, { leader, me })).toEqual([
      { field: 'phone', tone: 'bad', text: 'Ese es el celular del líder. Escribe el de la persona.' },
    ])
    expect(typingWarnings({ phone: '3204445566' }, { leader, me })[0].text).toBe('Ese es tu celular. Escribe el de la persona.')
    expect(typingWarnings({ phone: '3001234567' }, { leader, me })[0].text).toBe('Ese celular parece inventado. Escribe el de la persona.')
  })

  it('el mismo celular: al tercero (con 3 desde los que se avisa), con los nombres', () => {
    const others = [sent({ firstName: 'ANA MARIA' }), sent({ firstName: 'LUIS' })]
    expect(typingWarnings({ phone: '3014785236' }, { others: others.slice(0, 1), leader, me })).toEqual([])
    expect(typingWarnings({ phone: '3014785236' }, { others, leader, me })[0].text).toBe(
      'Este celular ya lo pusiste en 2 afiliados de este líder (Ana, Luis). ¿Seguro es el de esta persona?',
    )
    // Al corregir, no se cuenta a sí mismo
    expect(typingWarnings({ phone: '3014785236' }, { others, leader, me, skipId: others[0].id })).toEqual([])
  })

  it('la dirección: sin apartamento, desde el tercero le pide el apto; con apartamento, desde el sexto', () => {
    const building = [sent({ address: 'CALLE 15 #5-5' }), sent({ address: 'calle 15 # 5-5' })]
    expect(typingWarnings({ address: 'CALLE 15 #5-5' }, { others: building, leader, me })[0].text).toBe(
      'Ya pusiste esta dirección en 2 afiliados de este líder (Ana, Ana). Si es un edificio o un conjunto, agrega el apto o la casa.',
    )
    const flat = Array.from({ length: 5 }, () => sent({ address: 'CALLE 15 #5-5, APTO 301' }))
    expect(typingWarnings({ address: 'CALLE 15 #5-5, APTO 301' }, { others: flat.slice(0, 4), leader, me })).toEqual([])
    expect(typingWarnings({ address: 'CALLE 15 #5-5, APTO 301' }, { others: flat, leader, me })[0].text).toBe(
      'Esta dirección, con el mismo apartamento, ya la pusiste en 5 afiliados de este líder (Ana, Ana, Ana y 2 más).',
    )
    expect(typingWarnings({ address: 'CALLE 15 #5-5, APTO 302' }, { others: flat, leader, me })).toEqual([])
    expect(typingWarnings({ address: 'Calle 1 #1-1' }, { leader, me })[0].text).toBe(
      'Esa es la dirección del líder. Escribe la de la persona.',
    )
  })

  it('con los números que puso el admin', () => {
    const others = [sent()]
    expect(typingWarnings({ phone: '3014785236' }, { others, leader, me, settings: { phoneMin: 2, addressMin: 6 } })).toHaveLength(1)
  })
})

describe('para el admin', () => {
  it('el recuadro del ⚠ de cada coordinador: el total y todos los tipos, del más común al menos', () => {
    expect(alertsTitle({ withAlerts: 1047, kinds: {} })).toBe('1.047 registros con alertas')
    expect(alertsTitle({ withAlerts: 1, kinds: {} })).toBe('1 registro con alerta')
    expect(alertsDetail({ withAlerts: 0, kinds: {} })).toEqual([])
    expect(alertsDetail({ withAlerts: 47, kinds: { phone_repeated: 20, address_incomplete: 18, phone_fake: 3, cedula_sequence: 5, raro: 9, phone_own: 0 } })).toEqual([
      { kind: 'phone_repeated', label: 'celular repetido', count: 20 },
      { kind: 'address_incomplete', label: 'dirección sin apartamento', count: 18 },
      { kind: 'cedula_sequence', label: 'cédulas seguidas', count: 5 },
      { kind: 'phone_fake', label: 'celular inventado', count: 3 },
    ])
  })
})
