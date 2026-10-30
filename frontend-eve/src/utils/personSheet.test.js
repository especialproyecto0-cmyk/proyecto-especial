import { describe, expect, it } from 'vitest'
import { personSheet, personSheetFilename, photoBox } from './personSheet.js'

const counts = (affiliates, inCensus) => ({
  affiliates,
  inCensus,
  notFound: affiliates - inCensus,
  notCrossed: 0,
  photoApproved: 0,
  photoPending: 0,
})
const person = {
  cedula: '123',
  firstName: 'ANA MARÍA',
  lastName: 'PÉREZ',
  phone: '3001234567',
  birthDate: '1980-10-07',
  sex: 'F',
  email: null,
}

describe('personSheet', () => {
  it('afiliado: datos personales, de quién depende y dónde vota; lo vacío no sale', () => {
    const sheet = personSheet(
      {
        person,
        coordinator: null,
        leader: null,
        affiliate: {
          leader: { cedula: '2', name: 'BETO DIAZ' },
          coordinator: { cedula: '1', name: 'ANA ROJAS' },
          group: { code: 'G1', name: 'Norte' },
          isSelf: false,
          crossStatus: 'found',
          votingPlace: 'COLEGIO X',
          votingTable: '7',
          votingMunicipality: 'BARRANQUILLA',
          photoStatus: 'approved',
          registeredAt: '2026-01-02T10:00:00Z',
          calls: { total: 0, last: null },
        },
      },
      { hasPhotos: false, hasCalls: true },
    )
    expect(sheet.name).toBe('ANA MARÍA PÉREZ')
    expect(sheet.subtitle).toBe('CC 123 · Afiliado')
    const personal = Object.fromEntries(sheet.blocks[0].fields)
    expect(personal).toMatchObject({ Cédula: '123', Celular: '3001234567', Sexo: 'Mujer' })
    expect(personal.Nacimiento).toMatch(/^07\/10\/1980 \(\d+ años\)$/)
    expect(personal).not.toHaveProperty('Email')
    const affiliate = Object.fromEntries(sheet.blocks[1].fields)
    expect(sheet.blocks[1].title).toBe('Como afiliado')
    expect(affiliate).toMatchObject({ Grupo: 'Norte', Líder: 'BETO DIAZ (CC 2)', 'Puesto de votación': 'COLEGIO X', Mesa: '7' })
    expect(affiliate.Llamadas).toBe('Nadie lo ha llamado todavía')
    expect(affiliate).not.toHaveProperty('Foto del volante') // campaña sin fotos
  })

  it('sin censo: lo dice en vez de dejar el puesto en blanco', () => {
    const sheet = personSheet({
      person,
      coordinator: null,
      leader: null,
      affiliate: { isSelf: false, crossStatus: 'not_found', photoStatus: 'pending', calls: { total: 0 } },
    })
    expect(Object.fromEntries(sheet.blocks[1].fields)['Puesto de votación']).toBe('No apareció en el censo')
  })

  it('coordinador: sus líderes con TOTAL', () => {
    const sheet = personSheet({
      person,
      coordinator: {
        group: { code: 'G1', name: 'Norte' },
        totals: { ...counts(30, 20), leaders: 2 },
        leaders: [
          { cedula: '2', name: 'BETO', phone: null, counts: counts(10, 5) },
          { cedula: '3', name: 'CARLA', phone: '300', counts: counts(20, 15) },
        ],
      },
      leader: null,
      affiliate: null,
    })
    expect(sheet.subtitle).toBe('CC 123 · Coordinador')
    const table = sheet.blocks.find((b) => b.title === 'Sus líderes').table
    expect(table).toHaveLength(3)
    expect(table[0]).toMatchObject({ '#': 1, Líder: 'BETO', Afiliados: 10, '% en censo': '50%' })
    expect(table.at(-1)).toMatchObject({ Líder: 'TOTAL: 2 líderes', Afiliados: 30, 'En censo': 20, '% en censo': '67%' })
    expect(Object.fromEntries(sheet.blocks.find((b) => b.title === 'Como coordinador').fields)['En censo']).toBe('20 de 30 (67%)')
  })

  it('líder que es su propio afiliado: "Dónde vota" y sus afiliados con TOTAL', () => {
    const sheet = personSheet(
      {
        person,
        coordinator: null,
        leader: {
          coordinator: { cedula: '1', name: 'ANA ROJAS' },
          group: null,
          pedagogyStatus: null,
          totals: counts(1, 1),
          affiliates: [
            {
              cedula: '123',
              name: 'ANA MARÍA PÉREZ',
              isSelf: true,
              crossStatus: 'found',
              photoStatus: 'approved',
              votingPlace: 'COLEGIO X',
              votingTable: '7',
            },
          ],
        },
        affiliate: { isSelf: true, crossStatus: 'found', votingPlace: 'COLEGIO X', photoStatus: 'approved', calls: { total: 3 } },
      },
      { hasPhotos: true, hasCalls: true },
    )
    expect(sheet.subtitle).toBe('CC 123 · Líder')
    expect(sheet.blocks.map((b) => b.title)).toEqual(['Datos personales', 'Dónde vota', 'Como líder', 'Sus afiliados'])
    expect(Object.fromEntries(sheet.blocks[1].fields)).not.toHaveProperty('Llamadas')
    const table = sheet.blocks[3].table
    expect(table[0]).toMatchObject({ Afiliado: 'ANA MARÍA PÉREZ (él mismo)', Censo: 'En censo', Foto: 'Foto aprobada' })
    expect(table.at(-1)).toMatchObject({ Afiliado: 'TOTAL: 1 afiliado', Censo: '1 en censo', Cédula: '' })
  })

  it('no dice 100% en censo si falta alguno', () => {
    const sheet = personSheet({
      person,
      coordinator: null,
      leader: { coordinator: null, group: null, pedagogyStatus: null, totals: counts(301, 300), affiliates: [] },
      affiliate: null,
    })
    expect(Object.fromEntries(sheet.blocks[1].fields)['En censo']).toBe('300 de 301 (99%)')
  })

  it('nombre de archivo sin tildes ni espacios', () => {
    expect(personSheetFilename({ person }, '2026-10-07')).toBe('ficha_ana_maria_perez_2026-10-07.pdf')
  })
})

describe('la foto en el PDF de la ficha', () => {
  it('cabe en su caja sin deformarse', () => {
    expect(photoBox(320, 400, 72, 90)).toEqual({ width: 72, height: 90 })
    expect(photoBox(400, 300, 72, 90)).toEqual({ width: 72, height: 54 })
    expect(photoBox(100, 400, 72, 90)).toEqual({ width: 22.5, height: 90 })
    expect(photoBox(0, 0, 72, 90)).toEqual({ width: 72, height: 90 })
  })
})
