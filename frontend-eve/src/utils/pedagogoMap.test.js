import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  initialsOf,
  shortName,
  longName,
  isOnline,
  mapLabels,
  sortForList,
  pedagogosText,
  pinHtml,
  readShowNames,
  saveShowNames,
} from './pedagogoMap.js'

describe('initialsOf', () => {
  it('toma la primera letra del nombre y del primer apellido', () => {
    expect(initialsOf({ firstName: 'ANA MARÍA', lastName: 'GÓMEZ PÉREZ' })).toBe('AG')
    expect(initialsOf({ firstName: 'ángel', lastName: 'ñañez' })).toBe('ÁÑ')
  })

  it('salta las partículas del apellido', () => {
    expect(initialsOf({ firstName: 'LUZ', lastName: 'DE LA HOZ' })).toBe('LH')
  })

  it('con un solo dato, una letra; sin nada, un signo de pregunta', () => {
    expect(initialsOf({ firstName: 'PEDRO', lastName: '' })).toBe('P')
    expect(initialsOf({ firstName: '', lastName: '' })).toBe('?')
    expect(initialsOf(null)).toBe('?')
  })

  it('no deja pasar signos sueltos', () => {
    expect(initialsOf({ firstName: '<img', lastName: '"x' })).toBe('IX')
  })
})

describe('shortName y longName', () => {
  it('nombre y primer apellido, con mayúscula inicial', () => {
    expect(shortName({ firstName: 'ANA MARÍA', lastName: 'GÓMEZ PÉREZ' })).toBe('Ana Gómez')
  })

  it('el primer apellido lleva sus partículas', () => {
    expect(shortName({ firstName: 'LUZ', lastName: 'DE LA HOZ MARTÍNEZ' })).toBe('Luz de la Hoz')
  })

  it('sin nombre', () => {
    expect(shortName({ firstName: '', lastName: '' })).toBe('Sin nombre')
    expect(longName(undefined)).toBe('Sin nombre')
  })

  it('el nombre completo con mayúscula inicial', () => {
    expect(longName({ firstName: 'ANA MARÍA', lastName: 'GÓMEZ PÉREZ' })).toBe('Ana María Gómez Pérez')
  })
})

describe('isOnline', () => {
  const now = new Date('2026-12-14T15:00:00Z').getTime()

  it('en línea si su último latido fue hace menos de 90 s', () => {
    expect(isOnline({ lastSeenAt: '2026-12-14T14:59:00Z' }, now)).toBe(true)
    expect(isOnline({ lastSeenAt: '2026-12-14T14:58:00Z' }, now)).toBe(false)
    expect(isOnline({ lastSeenAt: null }, now)).toBe(false)
  })
})

describe('mapLabels', () => {
  it('el nombre corto, y el completo cuando dos se llamarían igual', () => {
    const labels = mapLabels([
      { personCedula: '1', person: { firstName: 'ANA', lastName: 'GÓMEZ PÉREZ' } },
      { personCedula: '2', person: { firstName: 'ANA LUCÍA', lastName: 'GÓMEZ RUIZ' } },
      { personCedula: '3', person: { firstName: 'JORGE', lastName: 'DÍAZ' } },
    ])
    expect(labels.get('1')).toBe('Ana Gómez Pérez')
    expect(labels.get('2')).toBe('Ana Lucía Gómez Ruiz')
    expect(labels.get('3')).toBe('Jorge Díaz')
  })
})

describe('sortForList', () => {
  it('primero los que están en línea, y cada grupo por nombre', () => {
    const sorted = sortForList([
      { name: 'Pedro Castro', online: false },
      { name: 'Ángela Ruiz', online: false },
      { name: 'Marta Ruiz', online: true },
      { name: 'ana Gómez', online: true },
    ])
    expect(sorted.map((it) => it.name)).toEqual(['ana Gómez', 'Marta Ruiz', 'Ángela Ruiz', 'Pedro Castro'])
  })
})

describe('pedagogosText', () => {
  it('cuenta en singular y en plural', () => {
    expect(pedagogosText(1)).toBe('1 pedagogo')
    expect(pedagogosText(8)).toBe('8 pedagogos')
  })
})

describe('pinHtml', () => {
  it('escapa todo lo que va en el HTML de la bolita', () => {
    const html = pinHtml({ initials: 'A<', label: 'Ana <i>x</i>', name: 'Ana "<b>"', online: true, selected: true })
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('<i>')
    expect(html).toContain('A&lt;')
    expect(html).toContain('Ana &lt;i&gt;x&lt;/i&gt;')
    expect(html).toContain('Ana &quot;&lt;b&gt;&quot;, en línea')
  })

  it('lleva las iniciales, el nombre al lado y lo que lee el lector de pantalla', () => {
    const html = pinHtml({ initials: 'AG', label: 'Ana Gómez', name: 'Ana María Gómez Pérez', online: true, selected: false })
    expect(html).toContain('<span class="eve-pin eve-pin--online" aria-hidden="true">AG</span>')
    expect(html).toContain('<span class="eve-pin-name" aria-hidden="true">Ana Gómez</span>')
    expect(html).toContain('<span class="eve-pin-sr">Ana María Gómez Pérez, en línea</span>')
  })

  it('gris cuando está desconectado y resaltada cuando está escogida', () => {
    const off = pinHtml({ initials: 'PC', label: 'Pedro Castro', name: 'Pedro Castro', online: false, selected: false })
    expect(off).toContain('eve-pin--offline')
    expect(off).not.toContain('selected')
    expect(off).toContain('desconectado')
    const picked = pinHtml({ initials: 'PC', label: 'Pedro Castro', name: 'Pedro Castro', online: false, selected: true })
    expect(picked).toContain('eve-pin--selected')
    expect(picked).toContain('eve-pin-name--selected')
  })
})

describe('readShowNames y saveShowNames', () => {
  let store
  beforeEach(() => {
    store = new Map()
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('prendido de entrada y recuerda si lo apagaron', () => {
    expect(readShowNames()).toBe(true)
    saveShowNames(false)
    expect(readShowNames()).toBe(false)
    saveShowNames(true)
    expect(readShowNames()).toBe(true)
  })

  it('si el navegador no deja guardar, queda prendido y no se rompe', () => {
    const blocked = () => {
      throw new Error('bloqueado')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    expect(() => saveShowNames(false)).not.toThrow()
    expect(readShowNames()).toBe(true)
  })

  it('sin localStorage (fuera del navegador), queda prendido', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(() => saveShowNames(false)).not.toThrow()
    expect(readShowNames()).toBe(true)
  })
})
