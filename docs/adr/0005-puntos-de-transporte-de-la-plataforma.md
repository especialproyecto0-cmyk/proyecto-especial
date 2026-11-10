# 0005. Puntos de transporte de toda la plataforma

- Estado: Aceptado (decidido con el usuario el 8 nov 2026, ajustado el 10 nov 2026 y aprobado ese día
  con «dale, hazlo así»; programado en la rama `claude/ecstatic-maxwell-ky0tyy`)

## Contexto

Los puntos son lugares de la ciudad. Varias campañas de la misma ciudad pueden usar los mismos, y si
cada una los crea aparte salen repetidos con nombres distintos.

## Decisión

- Los puntos van en `public.transport_points` (ciudad, nombre, dirección, ubicación en el mapa o un
  puesto de votación, activo), como `public.voting_places`. Los crea y edita el Super Admin, con
  tiempo.
- Cada campaña guarda en su base lo suyo por punto (`transport_point_plans`): si lo usa, la hora
  límite y el encargado. Los carros de cada punto salen de los coordinadores que el admin pone ahí.
- Dos campañas en el mismo punto no ven lo de la otra.
- El coordinador no crea ni escoge puntos: el admin le pone el suyo.

## Alternativas

- Que cada campaña cree sus puntos: repetidos y desordenados.
- Que el coordinador cree puntos: cada uno los llamaría distinto.

## Consecuencias

- Pantalla nueva en el Super Admin: «Puntos de transporte».
- Un punto que alguna campaña usa no se borra: se desactiva.
