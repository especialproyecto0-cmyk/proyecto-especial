import { expect, test } from '@playwright/test'
import { PRIVATE, RUN, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, sqlCopy } from '../lib.mjs'

// Fotos, puestos y censo (los «por validar» 8 a 10 de la pasada 1 de la fase 4 de seguridad; docs/contexto.md, punto
// 53), en campañas nuevas de la copia: lo que debe pasar. Sin capturas, ni videos, ni trazas.
test.use(PRIVATE)

const F = 81

test('[val-censo-distancia] Quitarle el censo a una campaña también borra la distancia a pie (que guarda dónde queda su puesto)', async () => {
  const C = await makeCampaign('QA CENSO DISTANCIA')
  await ok('POST', '/groups', C.admin, { code: `D${RUN}`, name: `GRUPO DISTANCIA ${RUN}` })
  const c = await makeCoordinator(F, 1, { as: C.admin })
  const l = await makeLeader(F, 2, c.cedula, { as: C.admin })
  const a = await makeAffiliate(F, 3, l.cedula, { as: C.admin })
  const schema = `campaign_${Number(C.id)}`
  // Como queda después de cruzar y de «Distancia a pie»: su puesto y el camino medido (la llave lleva dónde queda el puesto)
  const place = sqlCopy(`SELECT key FROM public.voting_places WHERE lat IS NOT NULL ORDER BY key LIMIT 1`)
  expect(place, 'hay algún puesto con coordenadas en la copia').toBeTruthy()
  sqlCopy(
    `UPDATE ${schema}.affiliates SET "votingPlaceKey" = '${place.replace(/'/g, "''")}', "crossStatus" = 'found', "crossedAt" = now(),
       "walkMeters" = 850, "walkSeconds" = 620, "walkKey" = '4.60000,-74.08000|4.61000,-74.07000', "walkAt" = now()
     WHERE "personCedula" = '${a.cedula}'`,
  )

  await ok('POST', `/platform/census/campaigns/${C.id}/off`, 'superadmin')
  let state = null
  for (let i = 0; i < 60 && state !== 'done'; i++) {
    state = (await ok('GET', `/platform/census/campaigns/${C.id}/off`, 'superadmin')).state
    if (state !== 'done') await new Promise((r) => setTimeout(r, 500))
  }
  expect(state, 'terminó de quitar el censo').toBe('done')
  const row = sqlCopy(
    `SELECT concat_ws(',', "votingPlaceKey" IS NULL, "walkKey" IS NULL, "walkMeters" IS NULL, "walkSeconds" IS NULL, "walkAt" IS NULL)
       FROM ${schema}.affiliates WHERE "personCedula" = '${a.cedula}'`,
  )
  expect(row, 'sin puesto, y sin la distancia ni la llave con dónde queda').toBe('t,t,t,t,t')
})
