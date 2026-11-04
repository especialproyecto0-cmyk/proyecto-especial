import assert from 'node:assert/strict'
import { test } from 'node:test'
import { API_URL } from '../../lib/env.mjs'
import { COPY, getOk } from '../lib.mjs'

// Antes de escribir nada: que de verdad esté contra la copia local que armó escribe/run.mjs.

test('La QA que escribe está contra la copia local y no contra la base de prueba', async () => {
  assert.match(COPY, /^eve_qa_escribe_\d+$/)
  assert.match(API_URL, /^http:\/\/localhost:\d+$/)
  assert.notEqual(API_URL, 'http://localhost:3000', 'no debe ser el servidor de todos los días')
  const groups = await getOk('/groups', 'admin')
  assert.ok(Array.isArray(groups))
})
