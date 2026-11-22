# 0002. Transporte del día de elecciones: carros por coordinador, inventario de confianza y entregas

- Estado: Aceptado (decidido con el usuario el 8 nov 2026, corregido el 10 nov 2026 y aprobado ese día
  con «dale, hazlo así»; programado en la rama `claude/ecstatic-maxwell-ky0tyy`). Los «carros de confianza» como
  inventario que cuenta en el número del coordinador los reemplaza el ADR
  [0016](0016-carros-recomendados.md) (22 nov 2026): ahora son «carros recomendados» a la empresa.
- Maqueta: https://claude.ai/artifact/KGffmXsDSG8mtP8RtNy67C (privada, 13 pantallas). Punto 34 de
  `docs/contexto.md`. La primera página (https://claude.ai/artifact/AGQkgDcTvmnJbvyDiMZkyW) quedó
  vieja en el reparto por líder.

## Contexto

El día de elecciones la campaña pone carros para que algunos líderes lleven a sus afiliados a votar.
Hay carros de una empresa externa y carros de confianza, que consiguen los coordinadores. **La
empresa reparte todos los carros**, los suyos y los de confianza, a puntos de la ciudad, donde un
encargado y su equipo se los entregan a los líderes que van llegando. La empresa usa un volante de
papel (líder, placa, conductor), 2 por entrega: uno para el conductor y otro para el líder, que se lo
da al conductor al final para que cobre. Ese modelo no se cambia. De los carros de la empresa no se
sabe nada antes. Hoy «Transporte» en EVE solo mide la distancia de cada afiliado a su puesto.

## Decisión

- Los puntos son de la plataforma (ver [0005](0005-puntos-de-transporte-de-la-plataforma.md)). Cada
  campaña escoge los suyos y pone en cada uno la hora límite y el encargado (ver
  [0003](0003-rol-encargado-de-punto.md)).
- **Lo define la campaña**: el admin le da a cada coordinador un número fijo de carros y su punto (o
  lo reparte en dos o más puntos). El coordinador lo ve y no lo cambia. El total de cada punto es la
  suma de sus coordinadores.
- **No se reparte por líder.** El día, cualquier líder de un coordinador del punto puede llevarse un
  carro, hasta completar el número de su coordinador. Si ya lo completó, EVE avisa; si el encargado
  lo entrega igual, queda con nota y marcado «de más».
- **Carros de confianza = inventario.** Los anotan los coordinadores en su panel (placa, conductor,
  celular) y cuentan dentro de su número; no pasan de él. El admin pone la fecha de cierre de la
  lista; hasta ese día los coordinadores anotan, corrigen y quitan. Después el admin la descarga en
  Excel para la empresa, con el total de cada punto y los carros de confianza.
- **Entregar un carro**: el líder (por nombre o cédula, entre los de los coordinadores del punto), la
  placa (si es de confianza, EVE la reconoce y pone el conductor) y una sola foto, normalmente del
  carro. Conductor y celular, opcionales. Si el carro llega antes que el líder, se anota solo y queda
  «esperando líder». Queda guardado: carro, líder, su coordinador, foto, quién lo entregó, hora y
  punto.
- **«Necesito más carros»**: el encargado avisa (cuántos y de qué coordinador, opcionales, y una
  nota); el admin lo recibe al instante (ver [0004](0004-avisos-al-instante-y-notificaciones.md)) y
  puede responder. «Ya se solucionó» cierra el aviso.
- **El día, el admin en vivo**: por punto, cuántos deben salir, entregados, esperando líder, sin
  llegar y el estado.
- El volante sigue en papel. EVE guarda la misma información para cuadrar la cuenta de la empresa.

## Alternativas

- Repartir el número de cada coordinador líder por líder (la primera propuesta): el coordinador ya lo
  planea con sus líderes por fuera, y en el punto llega cualquiera de ellos.
- Confirmar cada carro de confianza la semana antes («Va / No va»): de eso se encarga la empresa.
- Que el coordinador pida más carros desde la app: el número es fijo; si hace falta, el admin lo
  cambia.
- Registrar los carros de la empresa antes: la empresa no da placas antes.
- Que cada líder se asigne su carro: no hay control en el punto ni constancia de quién lo entregó.
- Volver digital el volante: la empresa no cambia su modelo.

## Consecuencias

- Tablas nuevas en cada campaña: `transport_point_plans` (punto, hora límite, encargado),
  `transport_coordinator_cars` (coordinador, punto, número), `transport_trusted_cars` (inventario),
  `transport_deliveries` (entregas y carros esperando líder, con su foto), `transport_car_requests`
  (pedidos de carros, respuesta y cierre) y `push_subscriptions`.
- La placa se guarda sin espacios ni guiones, en mayúscula. En el inventario es única en la campaña;
  el día, un carro no se entrega dos veces sin aviso.
- Fotos comprimidas en el celular como las demás de EVE (1280 px, unos 400 KB), en S3. Sin señal
  quedan en el celular y suben después.
- Lo hecho sin señal lleva un `clientId` para no guardarse dos veces.
- Las listas que crecen se leen por partes (`backend-eve/src/shared/in-parts.ts`).
