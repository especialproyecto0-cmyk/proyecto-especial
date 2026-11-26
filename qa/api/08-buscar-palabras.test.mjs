import { describe, it, before } from 'node:test'
import assert from 'node:assert/strict'
import { getOk } from '../lib/api.mjs'
import { CONFIGURED_ROLES } from '../lib/env.mjs'

// Buscar como busca la gente (docs/contexto.md, punto 75): un nombre y un apellido, en cualquier
// orden y sin tildes, encuentran a la persona aunque tenga más nombres en medio; la cédula, con o sin
// puntos. Solo mira (consultas del Admin). Los mensajes no llevan cédulas.

const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
const words = (s) => fold(s).split(/\s+/).filter((w) => w.length >= 3)
const dotted = (cedula) => String(cedula).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

let target = null

before(async () => {
  if (!CONFIGURED_ROLES.includes('admin')) return
  // Un afiliado con un nombre y un apellido de 3 letras o más (para buscar el primero y el último, al revés)
  const page = await getOk('/affiliates/page?limit=200', 'admin')
  for (const a of page.rows ?? []) {
    const first = words(a.person?.firstName)
    const last = words(a.person?.lastName)
    if (first.length && last.length) {
      target = { cedula: a.personCedula, query: `${last[last.length - 1]} ${first[0]}` }
      break
    }
  }
})

describe('Buscar palabra por palabra', { skip: !CONFIGURED_ROLES.includes('admin') && 'sin usuario Admin' }, () => {
  it('[ent-palabras] Buscar: el apellido y el primer nombre, al revés y sin tildes, la encuentran', async (t) => {
    if (!target) return t.skip('no hay afiliados con nombre y apellido')
    const found = await getOk(`/lookup/search?q=${encodeURIComponent(target.query)}`, 'admin')
    assert.ok(Array.isArray(found) && found.length > 0, 'Buscar no encontró nada con el apellido y el nombre al revés')
    const all = JSON.stringify(found)
    assert.ok(all.includes(target.cedula), 'Buscar no trajo a esa persona con el apellido y el nombre al revés')
  })

  it('[ent-palabras] Organización › Afiliados y Llamadas buscan igual', async (t) => {
    if (!target) return t.skip('no hay afiliados con nombre y apellido')
    const q = encodeURIComponent(target.query)
    const page = await getOk(`/affiliates/page?limit=50&search=${q}`, 'admin')
    assert.ok(
      (page.rows ?? []).some((r) => r.personCedula === target.cedula),
      'Organización › Afiliados no la encontró con el apellido y el nombre al revés',
    )
    const calls = await getOk(`/calls/affiliates/page?limit=50&search=${q}`, 'admin')
    assert.ok(JSON.stringify(calls).includes(target.cedula), 'Llamadas no la encontró con el apellido y el nombre al revés')
  })

  it('[ent-palabras] la cédula con puntos la encuentra; palabras que no están juntas no traen a nadie', async (t) => {
    if (!target) return t.skip('no hay afiliados con nombre y apellido')
    const byCedula = await getOk(`/lookup/search?q=${encodeURIComponent(dotted(target.cedula))}`, 'admin')
    assert.ok(JSON.stringify(byCedula).includes(target.cedula), 'Buscar no la encontró con la cédula escrita con puntos')
    const none = await getOk(`/affiliates/page?limit=5&search=${encodeURIComponent(`${target.query} zzqxw`)}`, 'admin')
    assert.equal(none.total, 0, 'Con una palabra que nadie tiene no debe salir nadie')
  })
})
