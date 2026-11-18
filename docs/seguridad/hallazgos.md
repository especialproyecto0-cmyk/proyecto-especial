# Hallazgos de seguridad de EVE

Resumen de lo que encuentran las auditorías (`docs/plan-seguridad.md`). Una fila por hallazgo, en palabras simples y
**sin datos**: nada de cédulas, celulares, direcciones, claves, códigos de campaña ni pasos para aprovecharlo. Los
informes completos de cada corrida quedan fuera del repositorio, en la carpeta temporal de la sesión que la hizo.

- Gravedad (solo los confirmados): crítica, alta, media, baja o informativa.
- Estado: confirmado (falta arreglarlo), por validar (falta un dato para saber si es real), arreglado (con la fecha y
  el cambio), descartado.

## Corridas

| Fecha | Fase | Perfil | Qué se revisó | Resultado |
|---|---|---|---|---|
| — | — | — | Todavía no se ha corrido ninguna. | — |

## Hallazgos

| # | Área | Qué pasa | Gravedad | Estado | Fecha |
|---|---|---|---|---|---|
| 1 | Aislamiento entre campañas | «Cubierto» del Mapa de planeación se guarda en la tabla de puestos, que es una sola para todas las campañas: si una campaña marca un puesto como cubierto, las demás lo ven cubierto y lo pueden desmarcar. Lo encontró la otra sesión al revisar el mapa (punto 55 del contexto), sin auditoría; se propone arreglarlo dentro del punto 55. **Arreglo (18 nov 2026, en la rama, falta subir a main):** «Cubierto» y la nota del puesto quedan en una tabla de cada campaña; lo marcado antes se copió una sola vez a cada campaña con afiliados en ese puesto y se apagó en la tabla de puestos. | media | arreglado en la rama | 18 nov 2026 |
