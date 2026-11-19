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
| 18 nov 2026 | 3 | quick | La rama de la app contra main antes de subir (puntos 55 y 56: Mapa de planeación). | 1 baja (n.º 2), arreglada antes de subir. |
| 19 nov 2026 | 3 | quick | La rama contra main antes de subir (punto 58: Excel por partes, Llamadas por páginas y borrar por filtro, credenciales de a partes, Informes con lo que cuenta, Credenciales y Mapa de a pocos). | Sin hallazgos. |

## Hallazgos

| # | Área | Qué pasa | Gravedad | Estado | Fecha |
|---|---|---|---|---|---|
| 1 | Aislamiento entre campañas | «Cubierto» del Mapa de planeación se guarda en la tabla de puestos, que es una sola para todas las campañas: si una campaña marca un puesto como cubierto, las demás lo ven cubierto y lo pueden desmarcar. Lo encontró la otra sesión al revisar el mapa (punto 55 del contexto), sin auditoría; se propone arreglarlo dentro del punto 55. **Arreglo (18 nov 2026, punto 55, en main):** «Cubierto» y la nota del puesto quedan en una tabla de cada campaña; lo marcado antes se copió una sola vez a cada campaña con afiliados en ese puesto y se apagó en la tabla de puestos. | media | arreglado (18 nov 2026) | 18 nov 2026 |
| 2 | Datos sensibles | En la ficha de un puesto, si el Super Admin marcaba «Cubierto» o escribía la nota entrando como soporte, quedaba su usuario a la vista de todos los que ven el mapa. Lo del Super Admin no se le muestra a la campaña. Encontrado en la revisión rápida antes de subir el punto 55; ahora queda «Soporte de EVE». | baja | arreglado (18 nov 2026, antes de subir a main) | 18 nov 2026 |
