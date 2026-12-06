import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  CONFIRMACION,
  CUENTA_DE_SEMILLA_SQL,
  esCuentaDeSemilla,
  esNombreDeCarga,
  revisarCampana,
  revisarParaSembrar,
  revisarParaSimulacro,
  revisarSembrada,
  revisarVariables,
} from '../lib/guardas.js'

const base = {
  CARGA_CONFIRMO: CONFIRMACION,
  CARGA_CAMPANA: '23',
  QA_CARGA_CLAVE: 'x',
  CARGA_DESTINO: 'https://eve.example',
  DATABASE_URL: 'postgresql://u@h/db',
}

describe('variables', () => {
  it('cada tarea con todo lo suyo, corre', () => {
    for (const TAREA of ['ninguna', 'buscar', 'humo', 'jornada', 'pico', 'quiebre', 'aguante', 'sembrar', 'simulacro', 'fotos', 'cerrar'])
      assert.deepEqual(revisarVariables({ ...base, TAREA }), [], TAREA)
  })
  it('sin la confirmación exacta, nada corre', () => {
    assert.equal(revisarVariables({ ...base, TAREA: 'humo', CARGA_CONFIRMO: undefined }).length, 1)
    assert.equal(revisarVariables({ ...base, TAREA: 'humo', CARGA_CONFIRMO: 'si' }).length, 1)
    assert.equal(revisarVariables({ ...base, TAREA: 'sembrar', CARGA_CONFIRMO: CONFIRMACION.toLowerCase() }).length, 1)
  })
  it('una tarea que no existe, sin campaña, sin clave, sin destino o sin base', () => {
    assert.match(revisarVariables({ ...base, TAREA: 'borrar' })[0], /TAREA/)
    assert.match(revisarVariables({ ...base, TAREA: 'pico', CARGA_CAMPANA: '0' })[0], /CARGA_CAMPANA/)
    assert.match(revisarVariables({ ...base, TAREA: 'pico', CARGA_CAMPANA: '2x' })[0], /CARGA_CAMPANA/)
    assert.match(revisarVariables({ ...base, TAREA: 'pico', QA_CARGA_CLAVE: '' })[0], /QA_CARGA_CLAVE/)
    assert.match(revisarVariables({ ...base, TAREA: 'pico', CARGA_DESTINO: 'eve.example' })[0], /CARGA_DESTINO/)
    assert.match(revisarVariables({ ...base, TAREA: 'sembrar', DATABASE_URL: '' })[0], /DATABASE_URL/)
    // El simulacro no entra a EVE: no pide la clave ni el destino
    assert.deepEqual(revisarVariables({ ...base, TAREA: 'simulacro', QA_CARGA_CLAVE: '', CARGA_DESTINO: '' }), [])
  })
  it('en pausa (ninguna) no pide nada; buscar solo pide la base', () => {
    assert.deepEqual(revisarVariables({ TAREA: 'ninguna' }), [])
    assert.deepEqual(revisarVariables({ TAREA: ' ninguna ' }), [])
    assert.deepEqual(revisarVariables({ TAREA: 'buscar', DATABASE_URL: 'postgresql://u@h/db' }), [])
    assert.match(revisarVariables({ TAREA: 'buscar' })[0], /DATABASE_URL/)
    // Las que escriben o entran a EVE siguen pidiendo la confirmación y el número
    assert.equal(revisarVariables({ TAREA: 'sembrar', DATABASE_URL: 'postgresql://u@h/db', QA_CARGA_CLAVE: 'x' }).length, 2)
  })
})

describe('las cuentas de la semilla', () => {
  it('son solo las que crea jornada-base.sql, no el responsable de la campaña', () => {
    const deLaSemilla = ['carga.admin1', 'carga.admin3', 'carga.dig.01', 'carga.ver.15', 'carga.llam.30', 'carga.ped.10']
    for (const u of [...deLaSemilla, 'carga.coord.300', 'carga.lider.0001']) assert.ok(esCuentaDeSemilla(u), u)
    for (const u of ['carga.prueba', 'carga.prueba2', 'carga.admin', 'carga.lider.', 'xcarga.admin1', 'carga.admin1x', 'carga', null])
      assert.ok(!esCuentaDeSemilla(u), String(u))
  })
  it('la misma regla en SQL, sin comillas sueltas', () => {
    assert.match(CUENTA_DE_SEMILLA_SQL, /^username ~ '\^carga\\\.\(admin\[0-9\]\+\|/)
    assert.equal(CUENTA_DE_SEMILLA_SQL.split("'").length, 3)
  })
})

describe('la campaña de carga', () => {
  it('se llama «CARGA…»', () => {
    assert.ok(esNombreDeCarga('CARGA PRUEBA'))
    assert.ok(esNombreDeCarga(' carga 2'))
    assert.ok(!esNombreDeCarga('CARGAMENTO'))
    assert.ok(!esNombreDeCarga('CAMPAÑA CARGA'))
    assert.ok(!esNombreDeCarga(null))
  })
  it('k6 se niega si la cuenta es de otra campaña o la campaña no es de carga', () => {
    assert.equal(revisarCampana({ id: 23, name: 'CARGA PRUEBA' }, '23'), null)
    assert.match(revisarCampana({ id: 16, name: 'CARGA PRUEBA' }, '23'), /no de la 23/)
    assert.match(revisarCampana({ id: 23, name: 'JUAN PEREZ CONCEJO' }, '23'), /no es una campaña de carga/)
    assert.match(revisarCampana(null, '23'), /no dice/)
  })
  it('se siembra solo una campaña de carga vacía, una vez', () => {
    const vacia = { existe: true, nombre: 'CARGA PRUEBA', afiliados: 0, lideres: 0, coordinadores: 0, cuentasCarga: 0, otrasCuentas: 1 }
    assert.equal(revisarParaSembrar(vacia), null)
    assert.match(revisarParaSembrar({ ...vacia, existe: false }), /no existe/)
    assert.match(revisarParaSembrar({ ...vacia, nombre: 'CAMPAÑA REAL' }), /CARGA/)
    assert.match(revisarParaSembrar({ ...vacia, cuentasCarga: 1400 }), /ya está sembrada/)
    assert.match(revisarParaSembrar({ ...vacia, afiliados: 5 }), /no está vacía/)
    assert.match(revisarParaSembrar({ ...vacia, otrasCuentas: 3 }), /solo puede tener la de su Admin/)
  })
  it('el simulacro, solo en una campaña de carga ya sembrada', () => {
    assert.equal(revisarParaSimulacro({ existe: true, nombre: 'CARGA PRUEBA', cuentasCarga: 1400 }), null)
    assert.match(revisarParaSimulacro({ existe: true, nombre: 'CARGA PRUEBA', cuentasCarga: 0 }), /no está sembrada/)
    assert.match(revisarParaSimulacro({ existe: true, nombre: 'REAL', cuentasCarga: 1400 }), /CARGA/)
  })
})

describe('fotos y cerrar', () => {
  it('fotos entra a EVE: pide la dirección, la clave y la base', () => {
    const malas = revisarVariables({ TAREA: 'fotos', CARGA_CONFIRMO: CONFIRMACION, CARGA_CAMPANA: '22' })
    assert.equal(malas.length, 3)
    assert.match(malas.join(' '), /QA_CARGA_CLAVE/)
    assert.match(malas.join(' '), /CARGA_DESTINO/)
    assert.match(malas.join(' '), /DATABASE_URL/)
  })
  it('cerrar solo pide la base (la clave nueva es al azar)', () => {
    assert.deepEqual(
      revisarVariables({ TAREA: 'cerrar', CARGA_CONFIRMO: CONFIRMACION, CARGA_CAMPANA: '22', DATABASE_URL: 'postgres://u@h/db' }),
      [],
    )
    assert.equal(revisarVariables({ TAREA: 'cerrar', CARGA_CAMPANA: '22', DATABASE_URL: 'postgres://u@h/db' }).length, 1)
  })
  it('las dos solo en la campaña de carga ya sembrada', () => {
    assert.equal(revisarSembrada({ nombre: 'CARGA PRUEBA', existe: true, cuentasCarga: 1398 }, 'las fotos'), null)
    assert.match(revisarSembrada({ nombre: 'Campaña principal', existe: true, cuentasCarga: 5 }, 'las fotos'), /las fotos solo corre/)
    assert.match(revisarSembrada({ nombre: 'CARGA PRUEBA', existe: true, cuentasCarga: 0 }, 'cerrar'), /no está sembrada/)
    assert.match(revisarSembrada({ nombre: 'CARGA PRUEBA', existe: false }, 'cerrar'), /no existe/)
  })
})
