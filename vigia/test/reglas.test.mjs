import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { FALLAS_PARA_AVISAR, Vigilante, diasParaLlenar, nivelDe, nivelSostenido } from '../src/reglas.mjs'

const HORA = 3600_000
const disco = (valor, extra = {}) => ({ id: 'pg.disco', nombre: 'Disco de Postgres', unidad: '%', valor, aviso: 70, critico: 85, ...extra })

function reloj(inicio = 0) {
  let t = inicio
  return { ahora: () => t, pasar: (ms) => (t += ms) }
}

describe('nivelDe y nivelSostenido', () => {
  it('bien, aviso y crítico según los límites; sin dato si no hay número', () => {
    assert.equal(nivelDe(50, { aviso: 70, critico: 85 }), 'bien')
    assert.equal(nivelDe(70, { aviso: 70, critico: 85 }), 'aviso')
    assert.equal(nivelDe(90, { aviso: 70, critico: 85 }), 'critico')
    assert.equal(nivelDe(null, { aviso: 70 }), 'sin-dato')
    assert.equal(nivelDe(5, { aviso: 10, menorEsPeor: true }), 'aviso')
  })

  it('un pico de un minuto no cuenta si se pide sostenido', () => {
    assert.equal(nivelSostenido(['bien', 'bien', 'critico'], 3), 'bien')
    assert.equal(nivelSostenido(['aviso', 'critico', 'critico'], 3), 'aviso')
    assert.equal(nivelSostenido(['critico', 'critico'], 3), 'bien')
    assert.equal(nivelSostenido(['critico'], 1), 'critico')
  })
})

describe('Vigilante', () => {
  it('avisa al entrar en aviso, al subir a crítico y cuando se normaliza; no repite cada minuto', () => {
    const r = reloj()
    const v = new Vigilante({ ahora: r.ahora })
    assert.deepEqual(v.evaluar([disco(50)]), [])
    let a = v.evaluar([disco(72)])
    assert.equal(a.length, 1)
    assert.equal(a[0].nivel, 'aviso')
    assert.match(a[0].titulo, /Aviso: Disco de Postgres/)
    r.pasar(60_000)
    assert.deepEqual(v.evaluar([disco(73)]), [])
    a = v.evaluar([disco(90)])
    assert.equal(a[0].nivel, 'critico')
    a = v.evaluar([disco(40)])
    assert.equal(a[0].tipo, 'normal')
    assert.match(a[0].titulo, /Normal otra vez/)
  })

  it('recuerda cada 2 horas si sigue mal', () => {
    const r = reloj()
    const v = new Vigilante({ ahora: r.ahora })
    v.evaluar([disco(90)])
    r.pasar(HORA)
    assert.deepEqual(v.evaluar([disco(91)]), [])
    r.pasar(HORA)
    const a = v.evaluar([disco(91)])
    assert.equal(a[0].tipo, 'recordar')
    assert.match(a[0].mensaje, /Sigue igual/)
  })

  it('con sostenido, solo avisa si pasa el límite varias lecturas seguidas', () => {
    const v = new Vigilante()
    const cpu = (valor) => ({ id: 'cpu', nombre: 'CPU', unidad: '%', valor, aviso: 80, sostenido: 3 })
    assert.deepEqual(v.evaluar([cpu(95)]), [])
    assert.deepEqual(v.evaluar([cpu(95)]), [])
    assert.equal(v.evaluar([cpu(95)]).length, 1)
  })

  it('una fuente que no responde avisa a las 5 lecturas y avisa cuando vuelve', () => {
    const v = new Vigilante()
    const falla = { id: 'fuente.railway', nombre: 'Railway', error: 'HTTP 401' }
    for (let i = 1; i < FALLAS_PARA_AVISAR; i++) assert.deepEqual(v.evaluar([falla]), [])
    const a = v.evaluar([falla])
    assert.equal(a[0].nivel, 'aviso')
    assert.match(a[0].mensaje, /no responde en las últimas 5 revisiones \(HTTP 401\)/)
    const b = v.evaluar([{ id: 'fuente.railway', nombre: 'Railway', valor: 0, detalle: 'responde otra vez' }])
    assert.equal(b[0].tipo, 'normal')
  })

  it('una fuente puede pedir avisar antes y como crítico (Postgres)', () => {
    const v = new Vigilante()
    const falla = { id: 'fuente.postgres', nombre: 'Postgres', error: 'rechazó la conexión', avisarTras: 2, nivelFalla: 'critico' }
    assert.deepEqual(v.evaluar([falla]), [])
    assert.equal(v.evaluar([falla])[0].nivel, 'critico')
  })

  it('el disco dice en cuántos días se llena', () => {
    const r = reloj()
    const v = new Vigilante({ ahora: r.ahora })
    // 600 MB de 1.000 y crece 10 MB por hora
    for (let h = 0; h <= 6; h++) {
      const usado = 600 + h * 10
      const a = v.evaluar([disco((usado / 1000) * 100, { usado, total: 1000, detalle: `${usado} MB de 1.000 MB` })])
      if (h === 6) assert.equal(a.length, 0)
      r.pasar(HORA)
    }
    // de 610 MB (hace 6 h) a 670 MB: 10 MB por hora, quedan 330 MB → ~1 día
    const a = v.evaluar([disco(72, { usado: 670, total: 1000, detalle: '670 MB de 1.000 MB' })])
    assert.equal(a[0].mensaje, 'Disco de Postgres: 670 MB de 1.000 MB. A este ritmo se llena en ~1 día.')
  })

  it('el resumen del día cuenta lo que estuvo cerca y vuelve a empezar', () => {
    const v = new Vigilante()
    v.evaluar([disco(50)])
    assert.match(v.resumen().titulo, /todo bien/)
    v.evaluar([disco(80)])
    v.evaluar([disco(50)])
    const r = v.resumen()
    assert.match(r.titulo, /Resumen del día/)
    assert.match(r.mensaje, /Disco de Postgres: llegó a aviso; ahora al 50 %/)
    assert.match(v.resumen().titulo, /todo bien/)
  })

  it('los mensajes no llevan más que el nombre y los números', () => {
    const v = new Vigilante()
    const [a] = v.evaluar([
      { id: 'pg.conexiones', nombre: 'Conexiones a Postgres', valor: 90, aviso: 70, critico: 85, detalle: '90 de 100' },
    ])
    assert.equal(a.mensaje, 'Conexiones a Postgres: 90 de 100.')
  })
})

describe('diasParaLlenar', () => {
  it('sin crecimiento o con pocas lecturas no dice nada', () => {
    assert.equal(diasParaLlenar([{ t: 0, usado: 100 }], 1000, HORA), null)
    assert.equal(
      diasParaLlenar(
        [
          { t: 0, usado: 100 },
          { t: HORA, usado: 100 },
        ],
        1000,
        HORA,
      ),
      null,
    )
  })

  it('con 24 MB por hora y 480 libres, ~0,8 días', () => {
    const d = diasParaLlenar(
      [
        { t: 0, usado: 496 },
        { t: 2 * HORA, usado: 544 },
      ],
      1000,
      2 * HORA,
    )
    assert.ok(Math.abs(d - 456 / 24 / 24) < 0.01)
  })
})
