import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepararSql } from '../sembrar.mjs'

const SQL = readFileSync(new URL('../../escala/jornada-base.sql', import.meta.url), 'utf8')
const HASH = `$2b$10$${'a'.repeat(53)}`

describe('la semilla de la campaña de carga', () => {
  const sql = prepararSql(SQL, { campana: 23, cuentasLider: 1000, hash: HASH })

  it('va a la campaña pedida, no a la 1', () => {
    assert.match(sql, /SET search_path TO "campaign_23";/)
    assert.match(sql, /WHERE id = 23;/)
    const sinComentarios = sql.replace(/--.*$/gm, '')
    assert.doesNotMatch(sinComentarios, /campaign_1\b/)
  })
  it('con 1.000 líderes con cuenta y el hash de la clave', () => {
    assert.match(sql, /generate_series\(1, 1000\) i;/)
    assert.ok(sql.includes(`'${HASH}'`))
  })
  it('sin comandos ni variables de psql, y sin romper los ::text', () => {
    assert.doesNotMatch(sql, /^\s*\\/m)
    assert.doesNotMatch(sql, /(?<!:):(campana|cuentas_lider|"esquema"|'hash')/)
    assert.match(sql, /\(2000000000 \+ c\)::text/)
  })
  it('se niega con valores raros', () => {
    assert.throws(() => prepararSql(SQL, { campana: '1; DROP', cuentasLider: 1000, hash: HASH }))
    assert.throws(() => prepararSql(SQL, { campana: 23, cuentasLider: 1000, hash: "x'; DROP TABLE users; --" }))
  })
})
