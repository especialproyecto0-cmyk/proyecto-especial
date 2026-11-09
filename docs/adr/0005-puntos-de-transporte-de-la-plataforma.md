# 0005. Puntos de transporte de toda la plataforma

- Estado: Propuesto (decidido con el usuario el 8 nov 2026; falta el «dale» para programarlo)

## Contexto

Los puntos son lugares de la ciudad. Varias campañas de la misma ciudad pueden usar los mismos, y si
cada una los crea aparte salen repetidos con nombres distintos.

## Decisión

- Los puntos van en `public.transport_points` (ciudad, nombre, dirección, ubicación en el mapa o un
  puesto de votación, activo), como `public.voting_places`. Los crea y edita el Super Admin, con
  tiempo.
- Cada campaña guarda en su base lo suyo por punto (`transport_point_plans`): si lo usa, los carros
  proyectados de la empresa, la hora límite y los encargados.
- Dos campañas en el mismo punto no ven lo de la otra.
- El coordinador no crea puntos: solo pone a sus líderes en uno ya creado.

## Alternativas

- Que cada campaña cree sus puntos: repetidos y desordenados.
- Que el coordinador cree puntos: cada uno los llamaría distinto.

## Consecuencias

- Pantalla nueva en el Super Admin: «Puntos de transporte».
- Un punto que alguna campaña usa no se borra: se desactiva.
