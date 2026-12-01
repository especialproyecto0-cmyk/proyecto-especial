import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { changeNotice, cleanRequired, missingFields, missingSummary, requiredText } from './requiredFields.js'
import { PersonFields } from '../pages/PersonFormFields.jsx'
import OptionalPhotoField from '../pages/OptionalPhotoField.jsx'

// «Campos obligatorios al digitar afiliados» (punto 86 de docs/contexto.md)
const EMPTY = { cedula: '', firstName: '', lastName: '', address: '', neighborhood: '', municipality: '', phone: '' }

describe('campos obligatorios: lo que falta', () => {
  it('solo los que se pueden pedir, sin repetidos y en el orden del formulario', () => {
    expect(cleanRequired(['phone', 'neighborhood', 'phone', 'email'])).toEqual(['neighborhood', 'phone'])
    expect(cleanRequired(null)).toEqual([])
  })

  it('cuenta como vacío lo que solo tiene espacios; la foto, si no se escogió', () => {
    const data = { ...EMPTY, neighborhood: '  ', phone: '3001234567' }
    expect(missingFields(data, { required: ['neighborhood', 'phone', 'photo'] })).toEqual(['neighborhood', 'photo'])
    expect(missingFields(data, { required: ['neighborhood', 'phone', 'photo'], hasPhoto: true })).toEqual(['neighborhood'])
    expect(missingFields(data, { required: [] })).toEqual([])
  })

  it('los textos se leen como se dicen', () => {
    expect(missingSummary(['neighborhood', 'phone'])).toBe('Para guardar falta: barrio y celular.')
    expect(missingSummary(['address', 'neighborhood', 'photo'])).toBe('Para guardar falta: dirección, barrio y foto.')
    expect(missingSummary([])).toBe('')
    expect(requiredText(['phone', 'neighborhood'])).toBe('barrio y celular')
    expect(requiredText([])).toBe('ninguno')
    expect(changeNotice('digitizer', 'phone', true)).toBe('Listo: desde ahora, los digitadores no pueden guardar un afiliado sin celular.')
    expect(changeNotice('coordinator', 'neighborhood', false)).toBe('Listo: el barrio vuelve a ser opcional para los coordinadores.')
  })
})

describe('campos obligatorios: el formulario', () => {
  const render = (props) =>
    renderToStaticMarkup(<PersonFields data={EMPTY} onChange={() => {}} omit={['phone2', 'email', 'sex', 'birthDate']} {...props} />)

  it('sin nada pedido, como siempre: sin asterisco ni avisos', () => {
    const html = render({})
    expect(html).toContain('Teléfono celular')
    expect(html).not.toContain('Teléfono celular *')
    expect(html).not.toContain('Barrio *')
    expect(html).not.toContain('Falta el')
  })

  it('lo pedido lleva asterisco y cada campo se puede encontrar para llevar ahí el cursor', () => {
    const html = render({ required: ['neighborhood', 'phone'] })
    expect(html).toContain('Barrio *')
    expect(html).toContain('Teléfono celular *')
    expect(html).not.toContain('Dirección *')
    expect(html).toContain('data-field="neighborhood"')
    expect(html).toContain('data-field="phone"')
  })

  it('después de tocar «Guardar»: lo que falta, en rojo y con su aviso', () => {
    const html = render({ required: ['neighborhood', 'phone'], missing: ['phone'] })
    expect(html).toContain('Falta el celular')
    expect(html).not.toContain('Falta el barrio')
    expect(html).toContain('[&amp;_input]:border-bad')
  })

  it('la foto pedida deja de decir «opcional» y avisa si falta', () => {
    const photo = (props) => renderToStaticMarkup(<OptionalPhotoField file={null} onChange={() => {}} {...props} />)
    expect(photo({})).toContain('Foto (opcional)')
    expect(photo({ required: true })).toContain('Foto *')
    expect(photo({ required: true })).not.toContain('Falta la foto')
    expect(photo({ required: true, missing: true })).toContain('Falta la foto')
  })
})
