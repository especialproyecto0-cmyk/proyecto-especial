# 0001. Registrar las decisiones grandes con ADR

- Estado: Aceptado (8 nov 2026, lo decidió el usuario)

## Contexto

Las decisiones de EVE están en `docs/contexto.md` (§8 Decisiones tomadas, §9 Propuestas y
pendientes, §10 Historial). Sirve para el día a día, pero en las decisiones de arquitectura (dónde
viven los datos, cómo se avisa, roles nuevos) no queda por qué se escogió una opción y se dejaron las
otras.

## Decisión

Las decisiones grandes de arquitectura se escriben en `docs/adr/NNNN-titulo.md`, cortas, con: Estado,
Contexto, Decisión, Alternativas y Consecuencias. `contexto.md` §8 enlaza cada ADR en una línea. Lo
demás (pantallas, textos, ajustes) sigue solo en `contexto.md`.

## Alternativas

- Seguir solo con `contexto.md`: se pierde el porqué.
- Un ADR para todo: demasiado papeleo para cambios pequeños.

## Consecuencias

- Un archivo más por decisión grande, que se sube junto con el cambio.
- Un ADR no se borra: si la decisión cambia, se escribe otro que lo reemplaza y el viejo queda
  «Reemplazado por NNNN».
