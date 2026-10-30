import { describe, expect, it } from 'vitest'
import { cedulaFromName, chunks, imageType, isJunk, isZip, notSavedRows, planUpload, sortFiles } from './personPhotoBulk.js'

describe('Fotos de personas en bloque', () => {
  it('la cédula sale del nombre del archivo', () => {
    expect(cedulaFromName('1045000000.jpg')).toBe('1045000000')
    expect(cedulaFromName('fotos/CC 1.045.000.000.JPG')).toBe('1045000000')
    expect(cedulaFromName('1045000000 (1).jpeg')).toBe('1045000000')
    expect(cedulaFromName('foto de ana.jpg')).toBeNull()
    expect(cedulaFromName('12345678901.jpg')).toBeNull()
  })
  it('qué archivos son fotos y cuáles se ignoran', () => {
    expect(imageType('a.JPG')).toBe('image/jpeg')
    expect(imageType('a.png')).toBe('image/png')
    expect(imageType('a.pdf')).toBeNull()
    expect(isZip('fotos.ZIP')).toBe(true)
    expect(isJunk('__MACOSX/fotos/._1045.jpg')).toBe(true)
    expect(isJunk('fotos/.DS_Store')).toBe(true)
    expect(isJunk('fotos/1045.jpg')).toBe(false)
  })
  it('separa las que sirven de las que no, y no repite cédulas', () => {
    const { ok, skipped } = sortFiles([{ name: '1045.jpg' }, { name: 'notas.pdf' }, { name: 'sin cedula.jpg' }, { name: 'otra/1045.png' }])
    expect(ok.map((i) => i.cedula)).toEqual(['1045'])
    expect(skipped.map((s) => s.reason)).toEqual([
      'No es una foto (jpg, png o webp)',
      'El nombre no tiene una cédula',
      'Repetida: ya viene en 1045.jpg',
    ])
  })
  it('con lo que dice el servidor: a quién se le pone, quién ya tenía y quién no es de la campaña', () => {
    const ok = [{ cedula: '1' }, { cedula: '2' }, { cedula: '3' }]
    const plan = planUpload(ok, {
      people: [
        { cedula: '1', name: 'ANA', hasPhoto: false },
        { cedula: '2', name: 'LUIS', hasPhoto: true },
      ],
      missing: ['3'],
    })
    expect(plan.toSave.map((i) => i.cedula)).toEqual(['1'])
    expect(plan.hadPhoto.map((i) => i.cedula)).toEqual(['2'])
    expect(plan.missing.map((i) => i.cedula)).toEqual(['3'])
  })
  it('de a pocas, y el Excel de las que no quedaron', () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(notSavedRows([{ items: [{ name: 'x/1045.jpg', cedula: '1045' }], reason: 'Sin nadie con esa cédula' }])).toEqual([
      { ARCHIVO: '1045.jpg', CEDULA: '1045', MOTIVO: 'Sin nadie con esa cédula' },
    ])
  })
})
