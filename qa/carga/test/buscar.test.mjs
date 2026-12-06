import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { informe } from '../buscar.mjs'

const vacia = {
  id: 23,
  nombre: 'CARGA PRUEBA',
  tipo: 'concejal',
  activa: true,
  existe: true,
  afiliados: 0,
  lideres: 0,
  coordinadores: 0,
  cuentasCarga: 0,
  otrasCuentas: 1,
}
const sembrada = { ...vacia, id: 24, afiliados: 266500, lideres: 3000, coordinadores: 300, cuentasCarga: 1398 }

describe('buscar la campaña de carga', () => {
  it('sin ninguna, dice cómo crearla', () => {
    const [linea] = informe([])
    assert.match(linea, /No hay ninguna campaña que se llame «CARGA…»/)
    assert.match(linea, /Concejal/)
  })
  it('una vacía: su número y que se siembra', () => {
    const lineas = informe([vacia])
    assert.match(lineas[0], /Campaña 23 \(«CARGA PRUEBA», concejal\): vacía, lista para sembrar/)
    assert.equal(lineas.at(-1), '→ Pon CARGA_CAMPANA=23 y TAREA=sembrar.')
  })
  it('una ya sembrada: su número y que sigue el humo', () => {
    const lineas = informe([sembrada])
    assert.match(lineas[0], /ya sembrada \(266500 afiliados.*1398 cuentas carga\.\*\)/)
    assert.equal(lineas.at(-1), '→ Pon CARGA_CAMPANA=24. Ya está sembrada: sigue con TAREA=humo.')
  })
  it('una Edil, suspendida, con datos o sin base no sirve, y dice por qué', () => {
    assert.match(informe([{ ...vacia, tipo: 'edil' }])[0], /tipo Concejal/)
    assert.match(informe([{ ...vacia, activa: false }])[0], /suspendida: actívala/)
    assert.match(informe([{ ...vacia, afiliados: 5 }])[0], /no está vacía/)
    assert.match(informe([{ id: 9, nombre: 'CARGA', tipo: 'concejal', activa: true, existe: false }])[0], /todavía no existe/)
    for (const c of [{ ...vacia, tipo: 'edil' }, { ...vacia, activa: false }, { ...vacia, afiliados: 5 }])
      assert.equal(informe([c]).at(-1), '→ Ninguna sirve todavía: mira arriba por qué.')
  })
  it('con varias, no escoge sola', () => {
    assert.match(informe([vacia, sembrada]).at(-1), /Hay varias/)
  })
  it('no escribe nada más que número, nombre, tipo y cuántos (ni el código de seguridad)', () => {
    const texto = informe([{ ...vacia, securityCode: 'ZQ81XK', responsable: 'Juan Perez' }]).join('\n')
    assert.doesNotMatch(texto, /ZQ81XK|Juan/)
  })
})
