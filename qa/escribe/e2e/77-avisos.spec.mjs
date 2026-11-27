import { expect, test } from '@playwright/test'
import { request } from '../../lib/api.mjs'
import { PRIVATE, RUN, loginAs, makeCampaign, ok, sqlCopy } from '../lib.mjs'

// Avisos al celular (hallazgos n.º 45, 46 y 47; docs/contexto.md, punto 53, tanda 5), en campañas nuevas de la copia.
// La copia no tiene las claves de los avisos (no se manda nada de verdad): se revisa qué guarda el servidor y la consulta
// que decide a quién se le manda. Maneja pases: sin capturas, ni videos, ni trazas. Cada prueba va por su lado.
test.use(PRIVATE)

const as = (token, method, path, body) => request(method, path, { token, body })
// Lo que dice un pase, sin la firma: qué sesión lleva
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
const keys = { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', auth: 'tBHItJI5svbpez7KI4CCXg' }
const endpoint = (tag) => `https://fcm.googleapis.com/fcm/send/qa-${RUN}-${tag}`
const subsIn = (campaignId, url) =>
  Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(campaignId)}.push_subscriptions WHERE endpoint = '${url.replace(/'/g, "''")}'`))

test('[avi-destino] Los avisos solo van a los servicios de avisos, aunque la dirección venga escrita rara (n.º 45)', async () => {
  const C = await makeCampaign('QA AVISOS DESTINO')
  for (const raw of [
    'https://fcm.googleapis.com\\@127.0.0.1:9/fcm/send/x',
    'https://fcm.googleapis.com\\@127.0.0.1/x',
    'https://updates.push.services.mozilla.com\\@10.0.0.1/wpush/v2/x',
  ]) {
    const r = await as(C.admin.token, 'POST', '/transport/push/subscribe', { endpoint: raw, keys })
    expect(r.status, raw).toBe(400)
  }
  expect(Number(sqlCopy(`SELECT count(*) FROM campaign_${Number(C.id)}.push_subscriptions`)), 'no se guardó ninguna').toBe(0)
  // La de siempre, sí
  expect((await as(C.admin.token, 'POST', '/transport/push/subscribe', { endpoint: endpoint('ok'), keys })).status).toBeLessThan(300)
})

test('[avi-navegador-compartido] En un navegador compartido, los avisos son solo de quien los activó último (n.º 46)', async () => {
  const A = await makeCampaign('QA AVISOS A')
  const B = await makeCampaign('QA AVISOS B')
  const shared = endpoint('compartido')
  await ok('POST', '/transport/push/subscribe', A.admin, { endpoint: shared, keys })
  expect(subsIn(A.id, shared)).toBe(1)
  // Su pase vence y en el mismo navegador entra el Admin de otra campaña, que abre Transporte
  await ok('POST', '/transport/push/subscribe', B.admin, { endpoint: shared, keys })
  expect(subsIn(B.id, shared)).toBe(1)
  expect(subsIn(A.id, shared), 'la otra campaña ya no le manda a ese navegador').toBe(0)
})

test('[avi-cerrar-vencida] «Cerrar las otras» también corta los avisos de una sesión que ya se había vencido (n.º 46)', async () => {
  const A = await makeCampaign('QA AVISOS VENCIDA')
  const old = claims(A.admin.token).sid
  await ok('POST', '/transport/push/subscribe', A.admin, { endpoint: endpoint('vencida'), keys })
  // Esa sesión se venció sin «Cerrar sesión»; desde otro equipo entra y cierra las otras
  sqlCopy(`UPDATE public.login_sessions SET "expiresAt" = now() - interval '1 minute' WHERE id = '${old}'`)
  const again = await loginAs(A.credentials.username, A.credentials.password)
  await ok('POST', '/auth/sessions/close-others', { token: again.body.access_token })
  expect(sqlCopy(`SELECT "closedAt" IS NOT NULL FROM public.login_sessions WHERE id = '${old}'`), 'la vencida quedó cerrada').toBe('t')
})

test('[avi-cerrada-30-dias] Un equipo cerrado con «Cerrar» no vuelve a recibir avisos cuando se limpia su sesión (n.º 47)', async () => {
  const { LIVE_SUBSCRIPTIONS } = await import(new URL('../../../backend-eve/dist/transport/transport-push.service.js', import.meta.url).href)
  const A = await makeCampaign('QA AVISOS CERRADA')
  const sid = claims(A.admin.token).sid
  const url = endpoint('cerrada')
  await ok('POST', '/transport/push/subscribe', A.admin, { endpoint: url, keys })
  // La consulta de verdad del servidor, en la campaña de la prueba (psql responde «SET» y después el número)
  const live = () =>
    Number(
      sqlCopy(`SET search_path TO campaign_${Number(A.id)}, public; SELECT count(*) FROM (${LIVE_SUBSCRIPTIONS}) x WHERE x.endpoint = '${url}'`)
        .split('\n')
        .pop(),
    )
  expect(live(), 'con la sesión abierta, recibe').toBe(1)
  // Se cierra; a los 30 días se limpia la fila de esa sesión
  sqlCopy(`UPDATE public.login_sessions SET "closedAt" = now(), "closedHow" = 'other' WHERE id = '${sid}'`)
  expect(live(), 'cerrada, no').toBe(0)
  sqlCopy(`DELETE FROM public.login_sessions WHERE id = '${sid}'`)
  expect(live(), 'y tampoco cuando ya no está su sesión').toBe(0)
})
