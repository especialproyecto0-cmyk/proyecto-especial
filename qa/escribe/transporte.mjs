// Lo que comparten las pruebas de Transporte (47 en el computador y 48 en el celular): una campaña nueva
// solo para la prueba, con sus coordinadores y líderes, puntos de la plataforma y lo que arma el admin.
import { FOTOS } from '../datos/fotos-prueba.mjs'
import { RUN, loginAs, makeCampaign, makeCoordinator, makeLeader, ok } from './lib.mjs'

// El día de hoy en Colombia: el día de elecciones de la prueba (así lo anotado cuenta, no es práctica)
export const todayCol = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10)

// Una foto de verdad (JPEG) para la entrega, como la que toma el celular
export const carPhoto = () => ({ name: 'carro.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(FOTOS[0], 'base64') })

// Un punto de la plataforma, como lo crea el Super Admin (nombre único por corrida)
export async function makePoint(F, n, extra = {}) {
  return ok('POST', '/platform/transport-points', 'superadmin', {
    city: 'Bogotá',
    name: `Punto QA ${F}-${n} ${RUN}`,
    address: `Calle ${F} # ${n}-${RUN.slice(-2)}`,
    zone: 'Kennedy',
    ...extra,
  })
}

// La campaña con 2 coordinadores (3 líderes cada uno)
export async function campaignWithPeople(F, label) {
  const C = await makeCampaign(label)
  await ok('POST', '/groups', C.admin, { code: `T${F}${RUN}`, name: `GRUPO ${label} ${RUN}` })
  const c1 = await makeCoordinator(F, 1, { as: C.admin, firstName: 'COORD UNO' })
  const c2 = await makeCoordinator(F, 2, { as: C.admin, firstName: 'COORD DOS' })
  const leaders1 = [await makeLeader(F, 11, c1.cedula, { as: C.admin, firstName: 'ANA' }), await makeLeader(F, 12, c1.cedula, { as: C.admin, firstName: 'BETO' }), await makeLeader(F, 13, c1.cedula, { as: C.admin, firstName: 'CAMILA' })]
  const leaders2 = [await makeLeader(F, 21, c2.cedula, { as: C.admin, firstName: 'DIEGO' }), await makeLeader(F, 22, c2.cedula, { as: C.admin, firstName: 'ELENA' })]
  return { C, c1, c2, leaders1, leaders2 }
}

// Todo lo del admin por la API: día de elecciones hoy, 2 puntos, carros por coordinador, encargado y el usuario del punto
export async function plannedPoint(F, label) {
  const base = await campaignWithPeople(F, label)
  const { C, c1, c2 } = base
  const A = await makePoint(F, 1)
  const B = await makePoint(F, 2)
  await ok('PATCH', '/transport/plan/settings', C.admin, { electionDay: todayCol() })
  await ok('POST', `/transport/plan/points/${A.id}`, C.admin)
  await ok('POST', `/transport/plan/points/${B.id}`, C.admin)
  await ok('PUT', `/transport/plan/coordinators/${c1.cedula}`, C.admin, { splits: [{ pointId: A.id, cars: 2 }] })
  await ok('PUT', `/transport/plan/coordinators/${c2.cedula}`, C.admin, { splits: [{ pointId: A.id, cars: 3 }, { pointId: B.id, cars: 1 }] })
  await ok('PATCH', `/transport/plan/points/${A.id}`, C.admin, { deadline: '06:30', managerName: 'Sofía Cárdenas', managerPhone: '3105550198' })
  const account = await ok('POST', `/transport/plan/points/${A.id}/user`, C.admin)
  const login = await loginAs(account.username, account.password)
  if (login.status >= 300) throw new Error(`El usuario del punto no pudo entrar: HTTP ${login.status}`)
  return { ...base, A, B, point: { token: login.body.access_token, user: login.body.user } }
}
