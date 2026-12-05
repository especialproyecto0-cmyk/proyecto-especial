import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { numero, resumen } from '../k6/resumen.js'

const trend = (p95, count = 10) => ({ values: { med: p95 / 2, 'p(95)': p95, 'p(99)': p95 * 1.2, max: p95 * 2, count } })

describe('el resumen', () => {
  it('números a la colombiana', () => {
    assert.equal(numero(1234567), '1.234.567')
    assert.equal(numero(0.256, 2), '0,26')
    assert.equal(numero(null), '—')
  })
  it('por acción, lo que se acepta y el resultado', () => {
    const data = {
      state: { testRunDurationMs: 1_800_000 },
      metrics: {
        http_reqs: { values: { count: 45000 } },
        iterations: { values: { count: 9000 } },
        vus_max: { values: { max: 300 } },
        http_req_failed: { values: { rate: 0.0002 }, thresholds: { 'rate<0.001': { ok: true } } },
        'http_req_duration{tipo:diario}': { ...trend(620), thresholds: { 'p(95)<500': { ok: false } } },
        'http_req_duration{accion:dig_guardar}': { ...trend(140), thresholds: { 'max>=0': { ok: true } } },
        'http_req_failed{accion:dig_guardar}': { values: { rate: 0 } },
      },
    }
    const t = resumen(data, 'jornada')
    assert.match(t, /Prueba de carga: jornada/)
    assert.match(t, /Duró 30 min 0 s/)
    assert.match(t, /45\.000 pedidos \(25,0 por segundo\)/)
    assert.match(t, /Digitador: guardar afiliado\s+10\s+70\s+140/)
    assert.match(t, /✗ http_req_duration\{tipo:diario\}: p\(95\)<500/)
    assert.doesNotMatch(t, /max>=0/)
    assert.match(t, /RESULTADO: NO PASÓ/)
  })
  it('el quiebre muestra cada nivel y dónde se frenó', () => {
    const data = {
      state: { testRunDurationMs: 600_000 },
      metrics: {
        iterations: { values: { count: 900 } },
        'http_req_duration{etapa:400,tipo:diario}': { ...trend(900), thresholds: { 'p(95)<2000': { ok: true } } },
        'http_req_duration{etapa:600,tipo:diario}': { ...trend(2400), thresholds: { 'p(95)<2000': { ok: false } } },
      },
    }
    const t = resumen(data, 'quiebre')
    assert.match(t, /400 personas/)
    assert.match(t, /RESULTADO: se frenó con 600 personas .*aguantó bien hasta 400/)
  })
  it('si k6 se detuvo antes de empezar, no dice que pasó', () => {
    const data = { state: { testRunDurationMs: 1000 }, metrics: { http_reqs: { values: { count: 1 } } } }
    assert.match(resumen(data, 'humo'), /RESULTADO: NO CORRIÓ/)
  })
})
