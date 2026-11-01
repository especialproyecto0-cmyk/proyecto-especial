# QA de EVE

Pruebas automáticas que **solo consultan**: no crean, no cambian y no borran registros.

| Tipo | Dónde | Qué revisa |
|---|---|---|
| Unitarias de la app | `frontend-eve/src/**/*.test.js` | Reglas de cálculo: informes, totales, orden, cumpleaños, permisos del menú, vista previa… |
| Unitarias y seguridad del servidor | `backend-eve/src/**/*.spec.ts` | Servicios, validaciones y **seguridad de rutas** (`src/qa/route-security.spec.ts`): toda ruta pide sesión y dice qué roles la usan; la matriz de permisos queda guardada y no cambia sin revisarla. |
| API | `qa/api/` | Con el servidor corriendo: entrada, matriz rol × ruta, que cada rol de campo vea solo lo suyo, cuadre de cifras entre pantallas, campaña Edil y Super Admin. |
| Navegador | `qa/e2e/` | Un navegador entra con cada rol (en computador y en tamaño celular) y recorre cada pantalla, cada informe y su vista previa: sin errores, sin rechazos del servidor y sin salirse de la pantalla. |

## Cómo garantiza que no cambia nada

- Las pruebas de la API hacen consultas (`GET`). Con `QA_WRITE_PROBES=1` también comprueban que un rol **sin permiso** sea rechazado al intentar cambiar algo, siempre contra un registro que no existe. Nunca prueban rutas como "borrar todo". Al final comparan que las cifras de la campaña no cambiaron.
- En el navegador, todo intento de guardar se **bloquea** antes de salir (y la prueba lo reporta). Solo se deja pasar la entrada (`/auth/login`).

## Cómo correrlo

1. Ten corriendo la API y la app (local o en un servidor de prueba).
2. `cd qa && npm install` (la primera vez).
3. Copia `.env.example` a `.env.qa` y pon un usuario por rol de una **campaña de prueba**. El rol sin usuario se salta.
4. `npm run qa`: corre todo y deja el reporte en `qa/report/index.html`.

Por partes: `npm run qa -- unit`, `npm run qa -- api`, `npm run qa -- e2e`.

Contra producción: usa `QA_WRITE_PROBES=0` (así queda por defecto), y cuentas de prueba creadas para QA.

## Datos de la campaña de prueba (solo local, esto sí escribe)

Las pruebas del navegador usan las pantallas como lo haría cada persona (filtros, fichas, fotos,
cruces, cumpleaños, informes, el mapa…). Para que tengan algo que revisar, la campaña de prueba
necesita datos de todo eso. `qa/datos/campana-prueba.mjs` la llena una vez: censo cruzado (puestos,
mesas y localidades), fotos de personas, de volantes (aprobadas, rechazadas y por revisar) y de
visitas, llamadas, cédulas cruzadas entre líderes, cumpleaños, visitas del pedagogo, afiliados
marcados para eliminar, puestos ubicados en el mapa y dos afiliados sin cruzar.

```
QA_DATOS=1 QA_DATABASE_URL=postgres://postgres@localhost:5433/evesim node datos/campana-prueba.mjs
```

Solo corre con la API y la base en `localhost`. Sube el censo como Super Admin (reemplaza el censo
de toda la base local). Se corre una vez sobre la base de prueba y después se guarda una copia de esa
base. Lo que una prueba necesite y la campaña no tenga, la prueba lo salta diciendo por qué (en el
reporte sale «Se saltó»), sin contarlo como revisado.

## Prueba de escala (solo local, esta sí escribe)

`qa/escala/listas-largas.mjs` revisa que las listas de **más de 65.535 cédulas** (el tope de datos por consulta de Postgres) funcionen en cada camino que las manda a la base: carga de afiliados, cruce con el censo, registros extra del censo, Comparar base externa, carga y lista de llamadas, Transporte, fotos, borrar por lista, limpiar personas sin uso y generar cuentas. Sube 70.000 afiliados y 70.000 llamadas, 5.000 líderes con cuenta, y al final borra lo que creó.

```
QA_ESCALA=1 QA_DATABASE_URL=postgres://postgres@localhost:5433/evesim npm run escala
```

Solo corre con la API y la base en `localhost`. Deja cambios que no se deshacen solos (el cruce con el censo vuelve a cruzar a todos los afiliados de la campaña, y los borrados dejan su respaldo automático): úsala en una base de prueba y restáurala después. No es parte de `npm run qa`. Correrla cuando se toque una consulta que reciba una lista que pueda crecer (de un archivo o de toda la campaña).

## Cuando una prueba falla

- **Seguridad de rutas** falla si se agrega una ruta sin `@Roles`, o si cambian los permisos. Si el cambio es a propósito: `cd backend-eve && npx vitest run -u src/qa` y se revisa el archivo `src/qa/__snapshots__/route-permissions.txt` en el cambio.
- El reporte muestra cada falla con su mensaje y en qué punto del checklist cae (`qa/checklist.json`, el mismo de la página del checklist).
