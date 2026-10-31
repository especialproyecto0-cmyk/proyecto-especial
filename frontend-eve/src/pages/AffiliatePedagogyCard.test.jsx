import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import AffiliatePedagogyCard from './AffiliatePedagogyCard.jsx'

const base = { personCedula: '1045685962', person: { firstName: 'MARÍA FERNANDA', lastName: 'GÓMEZ DE LA HOZ' }, hasPhoto: false }
const closedFlag = { open: false, reason: '', comment: '', saving: false, error: '' }
const render = (affiliate, props = {}) =>
  renderToStaticMarkup(<AffiliatePedagogyCard affiliate={affiliate} query="" flag={closedFlag} {...props} />)

describe('tarjeta del afiliado (Pedagogía de Afiliados)', () => {
  it('sin foto: nombre completo, Tomar foto (cámara), Galería y Marcar para eliminar', () => {
    const html = render(base)
    expect(html).toContain('MARÍA FERNANDA GÓMEZ DE LA HOZ')
    expect(html).not.toContain('truncate')
    expect(html).toContain('📷 Tomar foto')
    expect(html).toContain('capture="environment"')
    expect(html).toContain('🖼️ Galería')
    expect(html).toContain('Marcar para eliminar')
    expect(html).toContain('Sin foto')
  })

  it('con foto suya: Tomar otra, Galería y Quitar foto; ya no se puede marcar', () => {
    const html = render({ ...base, hasPhoto: true, photoUrl: 'u', thumbUrl: 't', uploadedAt: new Date().toISOString() })
    expect(html).toContain('📷 Tomar otra')
    expect(html).toContain('Quitar foto')
    expect(html).toContain('Tomada hoy a las')
    expect(html).not.toContain('Marcar para eliminar')
  })

  it('con foto de otro pedagogo: sin botones, dice quién la subió', () => {
    const html = render({ ...base, hasPhoto: true, photoUrl: 'u', uploadedByOther: true, uploadedByName: 'JUAN ROJAS' })
    expect(html).toContain('La subió JUAN ROJAS')
    expect(html).not.toContain('Tomar')
    expect(html).not.toContain('Quitar foto')
  })

  it('marcado para eliminar: el motivo y Quitar marca', () => {
    const html = render({ ...base, flagReason: 'fallecio' })
    expect(html).toContain('Para eliminar · Falleció')
    expect(html).toContain('Quitar marca')
    expect(html).not.toContain('Tomar foto')
  })

  it('subiendo: los botones se cambian por "Subiendo foto…"', () => {
    const html = render(base, { uploading: true })
    expect(html).toContain('Subiendo foto…')
    expect(html).not.toContain('Tomar foto')
  })

  it('marcando: opciones grandes; "Marcar" no se puede sin motivo', () => {
    const html = render(base, { flag: { ...closedFlag, open: true } })
    expect(html).toContain('¿Por qué se marca para eliminar?')
    expect(html).toContain('type="radio"')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>🚩 Marcar<\/button>/)
  })

  it('dónde encontrarlo: dirección con barrio y el celular para llamar; sin datos no sale nada', () => {
    const html = render({ ...base, person: { ...base.person, address: 'CALLE 15 #5-5', neighborhood: 'EL PRADO', phone: '3001112233' } })
    expect(html).toContain('CALLE 15 #5-5 · EL PRADO')
    expect(html).toContain('href="tel:3001112233"')
    expect(html).toContain('aria-label="Llamar a MARÍA FERNANDA GÓMEZ DE LA HOZ al 300 111 2233"')
    expect(render(base)).not.toContain('📍')
    expect(render(base)).not.toContain('tel:')
  })

  it('resalta lo buscado', () => {
    expect(render(base, { query: 'gomez' })).toContain('<mark class="bg-yellow-200 text-inherit rounded-sm">GÓMEZ</mark>')
  })
})
