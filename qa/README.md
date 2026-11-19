# QA de EVE

Pruebas automáticas que **solo consultan**: no crean, no cambian y no borran registros. La QA que
sí escribe va aparte, solo local y sobre una copia (ver «QA que escribe» más abajo).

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

## QA que escribe (solo local, sobre una copia que se borra)

`npm run qa -- escribe` prueba lo que cambia datos: cargas (Excel y Manual), digitar (coordinador,
ayudante y digitador, con y sin foto, sin señal), verificar, planillas, fotos, censo, formatos,
credenciales, ayudantes, plazos, pedagogos, llamadas y el mapa. `npm run qa` (sin «escribe») no
cambia: solo mira.

Cómo lo hace, sin tocar la base de prueba:

1. Se niega si algo no es local: la API y la app de `qa/.env.qa`, la base (`QA_DATABASE_URL`, o la
   `DATABASE_URL` del servidor) y, si hay fotos, su almacén (`S3_ENDPOINT` del simulador).
2. Copia la base de prueba en una base nueva (`eve_qa_escribe_…`).
3. Prende su propio servidor (puerto 3100) y sus propias pantallas (5273) sobre la copia, con los
   respaldos en una carpeta temporal y sin consultas a Google.
4. Corre `qa/escribe/api` y `qa/escribe/e2e`; cada archivo se niega a correr si no está contra la copia.
5. Al final, pase lo que pase, apaga lo que prendió y borra la copia, la carpeta temporal y las fotos
   que se subieron al simulador. Reporte: `qa/report/escribe.html`.

Necesita: Postgres con sus herramientas (`pg_dump`, `pg_restore`, `createdb`, `dropdb`), el servidor
compilado (si tiene cambios sin compilar, lo compila), las variables del servidor (las mismas con
que corre el servidor local) y, para las fotos, el simulador de S3 prendido. La base de prueba debe
tener los datos de `qa/datos/campana-prueba.mjs`.

```
QA_DATABASE_URL=postgres://postgres@localhost:5433/evesim npm run qa -- escribe
```

Solo algunas: `QA_ESCRIBE_SOLO=car- npm run qa -- escribe` (las que tengan «car-» en el nombre).
Un error conocido de la app queda como prueba pendiente (`test.fixme`) con su explicación, para que
salga en el reporte hasta que se arregle.

## Prueba de escala (solo local, esta sí escribe)

`qa/escala/listas-largas.mjs` revisa que las listas de **más de 65.535 cédulas** (el tope de datos por consulta de Postgres) funcionen en cada camino que las manda a la base: carga de afiliados, cruce con el censo, registros extra del censo, Comparar base externa, carga y lista de llamadas, Transporte, fotos, borrar por lista, limpiar personas sin uso y generar cuentas. Sube 70.000 afiliados y 70.000 llamadas, 5.000 líderes con cuenta, y al final borra lo que creó.

```
QA_ESCALA=1 QA_DATABASE_URL=postgres://postgres@localhost:5433/evesim npm run escala
```

Solo corre con la API y la base en `localhost`. Deja cambios que no se deshacen solos (el cruce con el censo vuelve a cruzar a todos los afiliados de la campaña, y los borrados dejan su respaldo automático): úsala en una base de prueba y restáurala después. No es parte de `npm run qa`. Correrla cuando se toque una consulta que reciba una lista que pueda crecer (de un archivo o de toda la campaña).

## Chequeo de escala de las pantallas (solo local, solo mira)

`qa/escala/pantallas.mjs` abre todas las pantallas del Admin (con sus pestañas y los informes pesados) y las de la gente de campo con la **base grande** (la de `escala/jornada-base.sql`: 287 mil afiliados, cuentas `carga.*`). Las del Admin en computador y las más pesadas también en un celular con el procesador 4 veces más lento; la gente de campo en el celular. De cada una mide cuánto tarda en terminar de pedir datos, cuánto baja, cuántos elementos pinta, y si queda en blanco o con errores. Después baja el Excel de todos los afiliados del Mapa y el de todas las Llamadas mientras otra persona sigue usando EVE, y mide cuánto esperan los demás.

```
QA_CARGA_CLAVE=… npm run escala:pantallas
QA_ESCALA_SOLO=informes,mapa,descargas npm run escala:pantallas
```

Necesita el servidor sobre la base grande y las pantallas en `localhost` (no corre contra otra cosa ni con menos de 200 mil afiliados). La clave de las cuentas `carga.*` va en `QA_CARGA_CLAVE` y no se muestra. Los límites están arriba del archivo (`LIMITS`): «aviso» se mira y se explica; «falla» no se sube a main. Reporte en `qa/report/escala.md` y `escala.json`. Se corre antes de subir a main (ver `CLAUDE.md`), sin la QA corriendo al mismo tiempo.

## Cuando una prueba falla

- **Seguridad de rutas** falla si se agrega una ruta sin `@Roles`, o si cambian los permisos. Si el cambio es a propósito: `cd backend-eve && npx vitest run -u src/qa` y se revisa el archivo `src/qa/__snapshots__/route-permissions.txt` en el cambio.
- El reporte muestra cada falla con su mensaje y en qué punto del checklist cae (`qa/checklist.json`, el mismo de la página del checklist).
