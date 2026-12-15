import { describe, it, expect } from 'vitest'
import { parseHash, formatHash, parseFichaStack, screenFromPath, pathForScreen, ITEM_SLUGS, tabFromQuery } from './hashRoute.js'

describe('parseHash / formatHash', () => {
  it('ida y vuelta con ruta, filtro y ficha', () => {
    const hash = '#/organizacion/lideres?coordinador=1001&ficha=1001%2C2001'
    const route = parseHash(hash)
    expect(route).toEqual({ path: ['organizacion', 'lideres'], query: { coordinador: '1001', ficha: '1001,2001' } })
    expect(formatHash(route)).toBe(hash)
  })

  it('URL vacía o solo "#" no rompe nada', () => {
    expect(parseHash('')).toEqual({ path: [], query: {} })
    expect(parseHash('#')).toEqual({ path: [], query: {} })
    expect(parseHash('#/')).toEqual({ path: [], query: {} })
  })

  it('los parámetros vacíos no se escriben (cerrar la ficha la saca de la URL)', () => {
    expect(formatHash({ path: ['informes'], query: { ficha: '', otro: null } })).toBe('#/informes')
  })

  it('un % suelto en la URL (pegada a mano) no tumba la app', () => {
    expect(parseHash('#/buscar?q=50%').query.q).toBe('50%')
  })
})

// Hallazgo n.º 117: un enlace con «../» en la ficha hacía pedir otra cosa al servidor a nombre de quien lo abría
describe('parseFichaStack: cada ficha es una sola cédula', () => {
  it('descarta lo que no es un tramo de la dirección', () => {
    expect(parseFichaStack(parseHash('#/inicio?ficha=..%2F..%2Fmap%2Fexport.xlsx%3F,1001,..').query.ficha)).toEqual(['1001'])
    expect(parseFichaStack('.,1001,a\\b,c?d,e#f,2002')).toEqual(['1001', '2002'])
  })

  it('codificada, la cédula no sale de /lookup/person/', () => {
    const path = new URL(`/lookup/person/${encodeURIComponent('../../map/export.xlsx?')}`, 'http://x').pathname
    expect(path.startsWith('/lookup/person/')).toBe(true)
    expect(path.slice('/lookup/person/'.length).includes('/')).toBe(false)
  })
})

describe('parseFichaStack', () => {
  it('separa las cédulas de la ficha en cascada', () => {
    expect(parseFichaStack('1001,2001, 3001')).toEqual(['1001', '2001', '3001'])
    expect(parseFichaStack(undefined)).toEqual([])
  })
})

describe('screenFromPath / pathForScreen', () => {
  it('cada pantalla del menú tiene su palabra en la URL y vuelve a la misma pantalla', () => {
    for (const item of Object.keys(ITEM_SLUGS)) {
      expect(screenFromPath(pathForScreen(item)).item).toBe(item)
    }
  })

  it('subpestañas de Organización y Cargas', () => {
    expect(pathForScreen('organization', 'leaders')).toEqual(['organizacion', 'lideres'])
    expect(screenFromPath(['organizacion', 'lideres'])).toEqual({ item: 'organization', sub: 'leaders' })
    expect(screenFromPath(['cargas', 'exportar'])).toEqual({ item: 'uploads', sub: 'export' })
  })

  it('Digitadores es su propia opción, y el enlace viejo (Cargas › Digitadores) sigue llevando allá', () => {
    expect(pathForScreen('digitizers')).toEqual(['digitadores'])
    expect(screenFromPath(['digitadores'])).toEqual({ item: 'digitizers', sub: null })
    expect(screenFromPath(['cargas', 'digitadores'])).toEqual({ item: 'digitizers' })
    // «Carros de confianza» ahora es «Carros recomendados» (punto 65): el link viejo sigue llevando ahí
    expect(pathForScreen('transport', 'trusted')).toEqual(['transporte', 'recomendados'])
    expect(screenFromPath(['transporte', 'recomendados'])).toEqual({ item: 'transport', sub: 'trusted' })
    expect(screenFromPath(['transporte', 'confianza'])).toEqual({ item: 'transport', sub: 'trusted' })
    expect(screenFromPath(['verificar-campana'])).toEqual({ item: 'verifyCampaign', sub: null })
  })

  it('lo que no existe se reconoce como null (el dashboard pone la pantalla por defecto)', () => {
    expect(screenFromPath(['no-existe'])).toEqual({ item: null, sub: null })
    expect(screenFromPath(['organizacion', 'no-existe'])).toEqual({ item: 'organization', sub: null })
    expect(screenFromPath([])).toEqual({ item: null, sub: null })
  })
  it('Pedagogía: una sola pantalla con Líderes | Afiliados, y los links viejos siguen sirviendo', () => {
    expect(pathForScreen('pedagogy', 'affiliates')).toEqual(['pedagogia', 'afiliados'])
    expect(screenFromPath(['pedagogia', 'lideres'])).toEqual({ item: 'pedagogy', sub: 'leaders' })
    expect(screenFromPath(['pedagogia-lideres'])).toEqual({ item: 'pedagogy', sub: 'leaders' })
    expect(screenFromPath(['pedagogia-afiliados'])).toEqual({ item: 'pedagogy', sub: 'affiliates' })
  })
})

describe('tabFromQuery', () => {
  const slugs = { assignments: 'asignaciones', flagged: 'marcados' }
  it('de la palabra de la URL a la pestaña interna', () => {
    expect(tabFromQuery('marcados', slugs, 'assignments')).toBe('flagged')
  })
  it('sin parámetro o con uno desconocido, la de por defecto', () => {
    expect(tabFromQuery(undefined, slugs, 'assignments')).toBe('assignments')
    expect(tabFromQuery('no-existe', slugs, 'assignments')).toBe('assignments')
  })
})
