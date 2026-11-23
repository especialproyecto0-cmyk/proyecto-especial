import { expect, test } from '@playwright/test'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { QA_DIR } from '../../lib/env.mjs'
import { FOTOS } from '../../datos/fotos-prueba.mjs'
import { PRIVATE, RUN, accountFor, leaderUploadsPhoto, makeAffiliate, makeCampaign, makeCoordinator, makeLeader, ok, putPersonPhoto, sqlCopy, upload } from '../lib.mjs'

// «Borrar TODO» y volver a subir con las mismas cédulas (docs/contexto.md, punto 66): las fotos del volante
// vuelven solas con su decisión de Revisión de Fotos, también la del líder como su propio afiliado, y la
// foto de la persona sigue. En una campaña nueva solo para esta prueba (usa su código de seguridad: sin
// capturas, ni videos, ni trazas).
test.use(PRIVATE)

const F = 67
const XLSX = createRequire(join(QA_DIR, '..', 'frontend-eve', 'package.json'))('xlsx')
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const photo = (i = 0) => Buffer.from(FOTOS[i % FOTOS.length], 'base64')
const xlsx = (rows) => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Hoja1')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}

test('[con-fotos-vuelven] BORRAR TODO y volver a subir por Excel: las fotos del volante vuelven con su revisión, también la del líder', async () => {
  const t = await makeCampaign('QA FOTOS VUELVEN')
  const group = { code: `V${RUN}`, name: `GRUPO FOTOS ${RUN}` }
  await ok('POST', '/groups', t.admin, group)
  const c = await makeCoordinator(F, 1, { as: t.admin })
  const l = await makeLeader(F, 2, c.cedula, { as: t.admin })
  const a = [await makeAffiliate(F, 3, l.cedula, { as: t.admin }), await makeAffiliate(F, 4, l.cedula, { as: t.admin }), await makeAffiliate(F, 5, l.cedula, { as: t.admin })]
  const leader = await accountFor(t.admin, l.cedula, 'leader')

  // El líder sube los volantes: el suyo (es su propio afiliado) y los de sus tres afiliados
  for (const [i, cedula] of [l.cedula, ...a.map((x) => x.cedula)].entries()) await leaderUploadsPhoto(cedula, photo(i), leader)
  // El Admin revisa: aprueba el del líder y el primero, rechaza el segundo; el tercero queda sin revisar
  await ok('PATCH', `/affiliates/${l.cedula}/review`, t.admin, { decision: 'approved' })
  await ok('PATCH', `/affiliates/${a[0].cedula}/review`, t.admin, { decision: 'approved' })
  await ok('PATCH', `/affiliates/${a[1].cedula}/review`, t.admin, { decision: 'rejected' })
  // Y la foto de la persona del líder
  await putPersonPhoto(l.cedula, photo(5), t.admin)

  const s = `campaign_${t.id}`
  const state = () =>
    sqlCopy(`select "personCedula" || '|' || "photoStatus" || '|' || ("photoPath" is not null) from ${s}.affiliates order by 1`)
  const before = state()
  expect(before.split('\n'), 'antes: el líder y sus tres afiliados con foto').toEqual(
    [
      `${l.cedula}|approved|true`,
      `${a[0].cedula}|approved|true`,
      `${a[1].cedula}|rejected|true`,
      `${a[2].cedula}|uploaded|true`,
    ].sort(),
  )

  // BORRAR TODO (con el código de seguridad de la campaña de prueba)
  await ok('DELETE', '/system/wipe-all', t.admin, { specialCode: t.code })
  expect(Number(sqlCopy(`select count(*) from ${s}.affiliates`)), 'quedó sin afiliados').toBe(0)

  // Se vuelve a subir: el grupo y el coordinador, los líderes por Excel y los afiliados por Excel
  await ok('POST', '/groups', t.admin, group)
  await ok('POST', '/coordinators', t.admin, c)
  const leaders = await upload('/leaders/bulk-upload', t.admin, {
    name: 'lideres.xlsx',
    type: XLSX_TYPE,
    bytes: xlsx([{ CEDULA: l.cedula, NOMBRES: l.firstName, APELLIDOS: l.lastName, COORDINA: c.cedula }]),
  })
  expect(leaders.status, JSON.stringify(leaders.data)?.slice(0, 200)).toBeLessThan(300)
  const affiliates = await upload('/affiliates/bulk-upload', t.admin, {
    name: 'afiliados.xlsx',
    type: XLSX_TYPE,
    bytes: xlsx(a.map((x) => ({ LIDER: l.cedula, CEDULA: x.cedula, NOMBRES: x.firstName, APELLIDOS: x.lastName }))),
  })
  expect(affiliates.status, JSON.stringify(affiliates.data)?.slice(0, 200)).toBeLessThan(300)

  // Las fotos vuelven solas (en segundo plano, después de la carga), cada una con su decisión
  await expect.poll(state, { message: 'las fotos del volante volvieron con su revisión', timeout: 30_000 }).toBe(before)
  // La foto de la persona del líder sigue
  expect(sqlCopy(`select "photoPath" is not null from ${s}.persons where cedula = '${l.cedula}'`), 'la foto de la persona sigue').toBe('t')
})
