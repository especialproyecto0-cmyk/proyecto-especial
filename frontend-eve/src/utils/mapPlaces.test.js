import { describe, expect, it } from 'vitest'
import {
  coveredText,
  directionsUrl,
  filterPlaces,
  groupAffiliates,
  inLocality,
  localitiesOf,
  localityGroups,
  MUNICIPALITY_PREFIX,
  normalize,
  placeExcelRows,
  placeWhere,
  searchPlaces,
  sortPlaces,
} from './mapPlaces.js'

const place = (over = {}) => ({
  key: 'K',
  name: 'IE SAN JOSÉ',
  address: 'CRA 38 # 54-120',
  municipality: 'BARRANQUILLA',
  locality: 'LOCALIDAD SUROCCIDENTE',
  lat: 10.98,
  lng: -74.8,
  covered: false,
  coveredBy: null,
  coveredAt: null,
  note: null,
  count: 10,
  approved: 2,
  uploaded: 5,
  registeredVoters: 100,
  coveragePercent: 10,
  ...over,
})

describe('normalize', () => {
  it('quita tildes, mayúsculas y espacios de más', () => {
    expect(normalize('  José   MARTÍ ')).toBe('jose marti')
    expect(normalize(null)).toBe('')
  })
})

describe('searchPlaces', () => {
  const places = [
    place({ key: 'a', name: 'COLEGIO NACIONAL JOSÉ EUSEBIO CARO' }),
    place({ key: 'b', name: 'IE SAN JOSÉ' }),
    place({ key: 'c', name: 'JOSEFINA CAMACHO' }),
    place({ key: 'd', name: 'IE JOSÉ MARTÍ', empty: true, count: 0 }),
    place({ key: 'e', name: 'IE LAS NIEVES', address: 'CL 30 # JOSÉ MARÍA' }),
    place({ key: 'f', name: 'IE SIMÓN BOLÍVAR' }),
    place({ key: 'g', name: 'ESCUELA NORMAL SAN JOSÉ', empty: true, count: 0 }),
  ]

  it('«jose» encuentra «JOSÉ»: primero el nombre que empieza así, después una palabra, al final la dirección', () => {
    const found = searchPlaces(places, 'jose')
    expect(found.map((p) => p.key)).toEqual(['c', 'a', 'b', 'g', 'd', 'e'])
    expect(found.at(-1).byAddress).toBe(true)
  })

  it('cada palabra al comienzo de una palabra del nombre; los sin afiliados, después de los que tienen', () => {
    expect(searchPlaces(places, 'san jos').map((p) => p.key)).toEqual(['b', 'g'])
  })

  it('sin escribir, nada; y hasta el límite', () => {
    expect(searchPlaces(places, '  ')).toEqual([])
    expect(searchPlaces(places, 'e', 2)).toHaveLength(2)
  })
})

describe('filterPlaces', () => {
  const places = [
    place({ key: 'a', covered: true, locality: 'LOCALIDAD RIOMAR' }),
    place({ key: 'b', covered: false, name: 'IE SAN GABRIEL' }),
    place({ key: 'c', covered: false, locality: null, municipality: 'SOLEDAD' }),
  ]
  it('cubiertos, sin cubrir, localidad y lo escrito', () => {
    expect(filterPlaces(places, { cover: 'covered' }).map((p) => p.key)).toEqual(['a'])
    expect(filterPlaces(places, { cover: 'uncovered' }).map((p) => p.key)).toEqual(['b', 'c'])
    expect(filterPlaces(places, { locality: 'Riomar' }).map((p) => p.key)).toEqual(['a'])
    expect(filterPlaces(places, { locality: 'SOLEDAD' }).map((p) => p.key)).toEqual(['c'])
    expect(filterPlaces(places, { search: 'gabriel' }).map((p) => p.key)).toEqual(['b'])
    expect(filterPlaces(places).map((p) => p.key)).toEqual(['a', 'b', 'c'])
  })
})

describe('sortPlaces', () => {
  const places = [
    place({ key: 'a', name: 'B', count: 5, registeredVoters: 100 }),
    place({ key: 'b', name: 'A', count: 80, registeredVoters: 1000 }),
    place({ key: 'c', name: 'C', count: 1, registeredVoters: null }),
  ]
  it('más afiliados, cobertura más baja (sin votantes al final) y nombre', () => {
    expect(sortPlaces(places, 'count').map((p) => p.key)).toEqual(['b', 'a', 'c'])
    expect(sortPlaces(places, 'coverage').map((p) => p.key)).toEqual(['a', 'b', 'c'])
    expect(sortPlaces(places, 'name').map((p) => p.key)).toEqual(['b', 'a', 'c'])
  })
  it('no cambia la lista de entrada', () => {
    sortPlaces(places, 'name')
    expect(places.map((p) => p.key)).toEqual(['a', 'b', 'c'])
  })
})

describe('localitiesOf', () => {
  it('las localidades limpias, sin repetir y en orden; sin localidad, el municipio', () => {
    const list = [
      place({ locality: 'LOCALIDAD RIOMAR' }),
      place({ locality: 'LOCALIDAD RIOMAR' }),
      place({ locality: null, municipality: 'SOLEDAD' }),
    ]
    expect(localitiesOf(list)).toEqual(['Riomar', 'SOLEDAD'])
  })
})

describe('coveredText', () => {
  const now = new Date('2026-11-18T20:00:00Z')
  it('quién lo marcó o lo quitó y cuándo', () => {
    expect(coveredText(place({ covered: true, coveredBy: 'ANA PÉREZ', coveredAt: '2026-11-18T19:30:00Z' }), now)).toBe(
      'Lo marcó ANA PÉREZ · hace 30 minutos',
    )
    expect(coveredText(place({ covered: false, coveredBy: 'ANA PÉREZ', coveredAt: '2026-11-18T19:59:30Z' }), now)).toBe(
      'Lo quitó ANA PÉREZ · hace un momento',
    )
  })
  it('lo que venía de antes no tiene nombre: nada', () => {
    expect(coveredText(place({ covered: true }), now)).toBe('')
  })
})

describe('directionsUrl', () => {
  it('Google Maps hasta el puesto', () => {
    expect(directionsUrl(place())).toBe('https://www.google.com/maps/dir/?api=1&destination=10.98,-74.8')
  })
})

describe('placeExcelRows', () => {
  it('una fila por puesto, sin cédulas; sin fotos en una campaña Edil', () => {
    const [row] = placeExcelRows([place({ covered: true, coveredBy: 'ANA', coveredAt: '2026-11-12T21:10:00Z', note: 'Entrar por la 54' })])
    expect(row).toMatchObject({
      Puesto: 'IE SAN JOSÉ',
      Localidad: 'Suroccidente',
      Afiliados: 10,
      Votantes: 100,
      'Cobertura %': 10,
      Cubierto: 'Sí',
      'Marcado por': 'ANA',
      Nota: 'Entrar por la 54',
    })
    expect(row.Fecha).toMatch(/12/)
    const [edil] = placeExcelRows([place()], { photos: false })
    expect(edil).not.toHaveProperty('Fotos subidas')
  })
})

describe('groupAffiliates', () => {
  const a = (name, leader, coordinator, mesa = 1) => ({
    cedula: name,
    firstName: name,
    lastName: '',
    mesa,
    leader: leader ? { cedula: leader, name: leader } : null,
    coordinator: coordinator ? { cedula: coordinator, name: coordinator } : null,
  })
  const list = [
    a('LAURA', 'DIEGO', 'CARLOS', 12),
    a('ANA', 'DIEGO', 'CARLOS', 12),
    a('HERNÁN', 'JUAN', 'CARLOS', 14),
    a('PEDRO', 'LUZ', null),
    a('MARÍA', 'LUZ', 'MARÍA G'),
  ]

  it('por coordinador (los sin coordinador al final) y por líder, de más a menos', () => {
    const groups = groupAffiliates(list)
    expect(groups.map((g) => [g.name, g.count])).toEqual([
      ['CARLOS', 3],
      ['MARÍA G', 1],
      ['', 1],
    ])
    expect(groups[0].leaders.map((l) => [l.name, l.count])).toEqual([
      ['DIEGO', 2],
      ['JUAN', 1],
    ])
  })

  it('el buscador: afiliado, líder o mesa', () => {
    expect(groupAffiliates(list, 'hernan')[0].count).toBe(1)
    expect(groupAffiliates(list, 'diego')[0].count).toBe(2)
    expect(groupAffiliates(list, 'mesa 12')[0].count).toBe(2)
    expect(groupAffiliates(list, 'nadie')).toEqual([])
  })
})

describe('placeWhere', () => {
  it('dirección, localidad y municipio, sin repetir', () => {
    expect(placeWhere(place())).toBe('CRA 38 # 54-120 · Suroccidente · BARRANQUILLA')
    expect(placeWhere(place({ address: null, locality: null }))).toBe('BARRANQUILLA')
    expect(placeWhere(place({ locality: 'BARRANQUILLA' }))).toBe('CRA 38 # 54-120 · Barranquilla')
  })
})

describe('localidades agrupadas por municipio (punto 83, n.º 6)', () => {
  const places = [
    { municipality: 'BARRANQUILLA', locality: 'LOCALIDAD NO.1 SUR OCCIDENTE' },
    { municipality: 'BARRANQUILLA', locality: 'RIOMAR' },
    { municipality: 'SOLEDAD', locality: null },
    { municipality: 'SOLEDAD', locality: 'SOLEDAD' },
  ]

  it('el filtro: cada municipio con sus localidades; sin localidades propias, solo el municipio', () => {
    expect(localityGroups(places)).toEqual([
      { municipality: 'BARRANQUILLA', label: 'Barranquilla', localities: ['Riomar', 'Suroccidente'] },
      { municipality: 'SOLEDAD', label: 'Soledad', localities: [] },
    ])
  })

  it('«Todo Barranquilla» deja todo el municipio; una localidad, solo esa', () => {
    expect(places.filter((p) => inLocality(p, `${MUNICIPALITY_PREFIX}BARRANQUILLA`))).toHaveLength(2)
    expect(places.filter((p) => inLocality(p, 'Riomar'))).toHaveLength(1)
    expect(places.filter((p) => inLocality(p, `${MUNICIPALITY_PREFIX}soledad`))).toHaveLength(2)
  })
})
