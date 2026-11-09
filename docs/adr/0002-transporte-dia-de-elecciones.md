# 0002. Transporte del día de elecciones: puntos, cupos, carros y entregas

- Estado: Propuesto (decidido con el usuario el 8 nov 2026; falta el «dale» para programarlo)
- Propuesta completa, con el flujo y la maqueta: https://claude.ai/artifact/AGQkgDcTvmnJbvyDiMZkyW
  (privada). Punto 34 de `docs/contexto.md`.

## Contexto

El día de elecciones la campaña reparte carros a algunos líderes para llevar a sus afiliados a
votar. Hay carros de una empresa externa y carros de confianza, recomendados por un coordinador o un
líder. Los carros llegan a puntos de la ciudad, donde de 1 a 3 personas los reparten. La empresa usa
un volante de papel (líder, placa, conductor), 2 por entrega: uno para el conductor y otro para el
líder, que se lo da al conductor al final para que cobre. Ese modelo no se cambia. Hoy «Transporte»
en EVE solo mide la distancia de cada afiliado a su puesto.

## Decisión

- Los puntos son de la plataforma (ver [0005](0005-puntos-de-transporte-de-la-plataforma.md)). Cada
  campaña escoge los suyos y pone en cada uno los carros proyectados de la empresa, la hora límite y
  de 1 a 3 encargados (ver [0003](0003-rol-encargado-de-punto.md)).
- El admin da un cupo de carros a cada coordinador. El cupo cuenta todos los carros: empresa y
  confianza.
- El coordinador pone a cada líder suyo en un punto y dice cuántos carros necesita. La suma no pasa
  de su cupo.
- Los carros de confianza se registran antes, aunque sea meses antes (placa, conductor, celular,
  quién lo recomendó, para qué líder). Se pueden editar o dar de baja, y se confirman la semana antes.
- Los carros de la empresa no se conocen antes: el punto solo tiene el número proyectado, y cada carro
  se anota al llegar.
- En el punto, el encargado anota los carros apenas llegan y los entrega buscando al líder por nombre
  o cédula («Confirmar entrega»), o lo entrega de una al anotarlo. Queda guardado: carro, líder, quién
  lo entregó, hora y punto.
- El volante sigue en papel. EVE guarda la misma información para cuadrar la cuenta de la empresa.

## Alternativas

- Registrar los carros de la empresa antes: la empresa no da placas antes.
- Que cada líder se asigne su carro: no hay control en el punto ni constancia de quién lo entregó.
- Volver digital el volante: la empresa no cambia su modelo.

## Consecuencias

- Tablas nuevas en cada campaña: `transport_point_plans`, `transport_point_staff`,
  `transport_coordinator_quotas`, `transport_leader_needs`, `transport_vehicles`,
  `transport_assignments`, `transport_alert_dismissals` y `push_subscriptions`.
- La placa se guarda sin espacios ni guiones, en mayúscula, y es única en la campaña.
- Un carro nunca tiene dos entregas abiertas (índice único parcial).
- Lo hecho sin señal lleva un `clientId` para no guardarse dos veces.
- Las listas que crecen se leen por partes (`backend-eve/src/shared/in-parts.ts`).
