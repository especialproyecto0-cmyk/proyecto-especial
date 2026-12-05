import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACCIONES,
  armarReparto,
  corridaDe,
  cuentasDisponibles,
  escenario,
  etapaDelQuiebre,
  horaDelAguante,
  MEZCLAS,
  nivelesDelQuiebre,
  quienEs,
  ROLES,
  umbrales,
} from '../k6/escenarios.js'

const repartir = (mezcla, gente, env) => {
  const reparto = armarReparto(MEZCLAS[mezcla])
  const cuentas = cuentasDisponibles(env)
  return Array.from({ length: gente }, (_, i) => quienEs(i + 1, reparto, MEZCLAS[mezcla], cuentas))
}
const contar = (lista) => lista.reduce((c, p) => ({ ...c, [p.rol]: (c[p.rol] ?? 0) + 1 }), {})

describe('reparto de la gente', () => {
  it('la jornada: 300 personas con la mezcla normal y sin repetir cuenta', () => {
    const gente = repartir('normal', 300)
    assert.deepEqual(contar(gente), MEZCLAS.normal)
    const cuentas = new Set(gente.map((p) => `${p.rol}.${p.cuenta}`))
    assert.equal(cuentas.size, 300)
  })
  it('el pico: 1.000 personas; con 1.000 líderes con cuenta no se repite ningún líder', () => {
    const gente = repartir('pico', 1000)
    assert.deepEqual(contar(gente), MEZCLAS.pico)
    const lideres = gente.filter((p) => p.rol === 'lider').map((p) => p.cuenta)
    assert.equal(new Set(lideres).size, lideres.length)
    assert.ok(Math.max(...lideres) <= 1000)
    // Coordinadores: 300 sobre las 150 cuentas que digitan, dos sesiones por cuenta
    const coords = gente.filter((p) => p.rol === 'coordinador').map((p) => p.cuenta)
    assert.ok(Math.max(...coords) <= 150)
  })
  it('mientras sube, la proporción se parece a la mezcla (no entran primero todos de un rol)', () => {
    const primeros = contar(repartir('normal', 100))
    assert.ok(primeros.lider > 50 && primeros.lider < 85, `líderes ${primeros.lider}`)
    assert.ok(primeros.coordinador > 8, `coordinadores ${primeros.coordinador}`)
  })
  it('el quiebre pasa de las cuentas que hay: las repite, sin salirse del rango', () => {
    const gente = repartir('pico', 3000)
    const cuentas = cuentasDisponibles({})
    for (const p of gente) assert.ok(p.cuenta >= 1 && p.cuenta <= cuentas[p.rol], `${p.rol} ${p.cuenta}`)
    for (const rol of ROLES) assert.ok(gente.some((p) => p.rol === rol))
  })
})

describe('escenarios', () => {
  it('cada uno con su gente y su duración', () => {
    const humo = Object.values(MEZCLAS.humo).reduce((a, b) => a + b, 0)
    assert.equal(escenario('humo').etapas.at(-1).target, humo)
    assert.equal(escenario('jornada').etapas.at(-1).target, 300)
    assert.equal(escenario('jornada', { GENTE: '60', MINUTOS: '3' }).etapas.at(-1).duration, '3m')
    assert.equal(escenario('pico').etapas[0].target, 1000)
    assert.equal(escenario('aguante').etapas.at(-1).duration, '480m')
    assert.throws(() => escenario('otro'), /desconocido/)
  })
  it('el quiebre sube de 200 en 200 hasta 3.000, cada nivel 2 min', () => {
    const niveles = nivelesDelQuiebre({})
    assert.equal(niveles[0], 200)
    assert.equal(niveles.at(-1), 3000)
    assert.equal(escenario('quiebre').etapas.length, niveles.length * 2)
    assert.equal(etapaDelQuiebre(10_000, niveles), 'subiendo')
    assert.equal(etapaDelQuiebre(60_000, niveles), '200')
    assert.equal(etapaDelQuiebre(125_000, niveles), 'subiendo')
    assert.equal(etapaDelQuiebre(200_000, niveles), '400')
    assert.equal(etapaDelQuiebre(99_999_999, niveles), '3000')
  })
  it('la hora del aguante', () => {
    assert.equal(horaDelAguante(0), '1')
    assert.equal(horaDelAguante(3_600_000), '2')
  })
  it('la corrida de las cédulas: una por escenario, de 4 a 9', () => {
    assert.equal(corridaDe('humo'), '4')
    assert.equal(corridaDe('aguante'), '8')
    assert.equal(corridaDe('jornada', { CORRIDA: '9' }), '9')
    assert.throws(() => corridaDe('jornada', { CORRIDA: '2' }), /4 al 9/)
  })
})

describe('lo que se acepta', () => {
  it('la jornada: lo diario p95 < 0,5 s, errores < 0,1 % y sin 5xx; cada acción sale en el resumen', () => {
    const u = umbrales('jornada')
    assert.deepEqual(u['http_req_duration{tipo:diario}'], ['p(95)<500'])
    assert.deepEqual(u.http_req_failed, ['rate<0.001'])
    assert.deepEqual(u.errores_5xx, ['count==0'])
    for (const accion of Object.keys(ACCIONES)) assert.ok(u[`http_req_duration{accion:${accion}}`], accion)
    for (const [k, v] of Object.entries(u)) assert.ok(v.length > 0, k)
  })
  it('el quiebre se frena solo en cada nivel', () => {
    const u = umbrales('quiebre')
    const r = u['http_req_duration{etapa:1000,tipo:diario}'][0]
    assert.equal(r.threshold, 'p(95)<2000')
    assert.equal(r.abortOnFail, true)
    assert.equal(u['http_req_failed{etapa:1000}'][0].threshold, 'rate<0.01')
  })
  it('el aguante, hora por hora', () => {
    const u = umbrales('aguante', { HORAS: '8' })
    assert.ok(u['http_req_duration{hora:1,tipo:diario}'])
    assert.ok(u['http_req_duration{hora:8,tipo:diario}'])
  })
})
