# 0004. Avisos al instante y notificaciones al celular

- Estado: Aceptado (decidido con el usuario el 8 nov 2026, ajustado el 10 nov 2026 y aprobado ese día
  con «dale, hazlo así»; programado en la rama `claude/ecstatic-maxwell-ky0tyy`)

## Contexto

Hoy las pantallas de EVE preguntan cada 20 a 30 segundos si hay algo nuevo
(`frontend-eve/src/hooks/useVisibleInterval.js`), y no hay notificaciones. El día de elecciones un
punto sin carros no puede esperar, y el coordinador o el admin pueden tener el celular bloqueado. Para
la temporada se planean dos servidores en Railway.

## Decisión

- Pantallas abiertas: el servidor les manda cada cambio en el momento por una conexión abierta
  (eventos del servidor: `@Sse` de NestJS; `EventSource` en la pantalla).
- Entre servidores: el que guarda el cambio lo anuncia con `NOTIFY` de Postgres y los demás lo
  escuchan con `LISTEN` (una conexión por servidor, fuera del pool).
- Celular bloqueado o app cerrada: notificación (Web Push con claves VAPID, desde el service worker
  que ya existe), solo para lo importante: un punto pide carros («Necesito más carros», al admin), el
  admin le responde (al punto) y un punto que lleva mucho rato sin entregar.
- Al volver la señal, la pantalla se pone al día sola. Si la conexión no se puede abrir, pregunta cada
  60 segundos.
- Las alertas se siguen calculando en el servidor, como las del coordinador
  (`backend-eve/src/digitizers/coordinator-alerts.ts`).

## Alternativas

- Seguir preguntando cada 20 a 30 segundos: llega tarde y carga más el servidor.
- WebSocket: sirve para hablar en las dos direcciones, que aquí no hace falta, y es más difícil de
  mantener.
- Un servicio externo de mensajes: otro proveedor y otro costo.
- SMS o WhatsApp automáticos: cuestan por mensaje. Queda el botón de WhatsApp a mano.

## Consecuencias

- Claves VAPID en Railway (nunca en el chat), anotadas en `docs/por-checar-al-montar.md` cuando se
  programe.
- Cada persona da permiso una vez en su celular. En iPhone, solo con EVE instalada (iOS 16.4 o más).
- Revisar que Railway no corte las conexiones largas: el servidor manda una señal de vida cada 25
  segundos.
