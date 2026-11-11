# 0010. Movimientos de cada campaña: historial en calendario (solo el Super Admin)

- Estado: Aceptado (10 nov 2026). Ver `docs/contexto.md`, punto 38.

## Contexto

El usuario pidió (10 nov) ver cómo se movió la información de cada campaña, como un calendario: cuánta
información entró, qué Excel se subió y con cuántos registros, qué se borró y qué se volvió a subir.

Había pedazos (el calendario de cada digitador o coordinador, los respaldos «antes de…», «Digitado por» y la
fecha de registro), pero no la vista de toda la campaña. Las cargas de Excel y lo que se crea a mano no
quedaban registrados, y lo borrado ya no se veía.

Decisiones del usuario: **solo lo ve el Super Admin**, y **lo de antes se reconstruye** con la fecha de
registro, marcado como «reconstruido».

## Decisión

- **Cuatro tablas en `public`, con `campaignId`** (`backend-eve/src/movements/movement.entities.ts`), para que
  queden aunque se borre TODO o se restaure un respaldo:
  - `campaign_movements`: lo que se hace de una vez (cargas de Excel, borrados, integraciones,
    restauraciones), con la hora, quién, el archivo, los números y el motivo;
  - `campaign_day_activity`: lo uno por uno, **sumado por día, qué, cómo y quién** (una fila por día y
    persona, no una por registro; se suma con `ON CONFLICT … DO UPDATE`);
  - `campaign_day_totals`: cuántos afiliados, líderes y coordinadores había al cierre de cada día (se mide
    cada hora, después de cada movimiento y, como mucho, cada 10 minutos cuando hay digitación);
  - `campaign_movement_starts`: desde cuándo se registra cada campaña y si ya se reconstruyó lo de antes.
- **Dónde se anota** (`MovementsService`, global; si anotar falla, la acción de la persona sigue igual):
  - **Borrados**: el `BackupBeforeInterceptor`, que ya envuelve todas las rutas que borran, anota el
    movimiento cuando la ruta termina bien, con el mismo texto del respaldo. `DELETION_COUNTS`
    (`movement-rules.ts`) dice qué números guardar de cada una; una prueba revisa que ninguna ruta con
    `@BackupBefore` se quede sin su línea.
  - **Cargas de Excel**: `@RecordUpload('affiliates' | 'leaders' | 'coordinators')` en las rutas
    `bulk-upload` (nuevos, ya estaban, cruces, errores, «volvieron a entrar»; el líder fijo va con su nombre).
  - **Uno por uno**: `create` de afiliados, líderes y coordinadores, y `remove` desde la ficha. Cómo entró sale
    de `EntryOptions` (`entryHow`): a mano, digitado, o el Excel sin internet del digitador.
  - **Integraciones y restauraciones**: integrar una planilla, agregar contactos del Visor, integrar una
    campaña en otra (en la de destino), restaurar un respaldo (con cuántos había antes y cuántos quedaron) y
    restaurar personas. Las planillas y el Visor van en un solo movimiento (no se suman también uno por uno).
- **Una campaña nueva empieza sin historia** (`startFresh` al crearla): si su número ya se usó (una eliminada
  y, al restaurar un respaldo, la secuencia volvió atrás), lo de aquella no se le pega. Una campaña eliminada
  que se restaura con su mismo número recupera su historia.
- **Lo de antes**: la primera vez (en la vuelta de cada hora o al abrirlo), lo que había antes del día de
  arranque sale de `registeredAt` agrupado por día de Colombia y por «Digitado por»; los totales de cada día,
  sumando. Queda marcado «reconstruido» y no incluye lo que se borró antes.
- **Rutas del Super Admin** (`@Roles('superadmin')`): `platform/campaigns/:id/movements/month`, `day`,
  `totals` y `export.xlsx` (Excel por partes).
- **Pantalla**: pestaña «Movimientos» del panel del Super Admin y «Movimientos ›» en la tarjeta de cada
  campaña (`PlatformMovements.jsx`): la curva de afiliados, el calendario del mes con «+N / −N» y puntos por
  tipo, botones por tipo, el detalle del día (al lado en el computador; ventana en el celular) y el Excel.
- **Privacidad**: sin cédulas ni direcciones; del motivo de un borrado por lista se guarda solo el de la lista
  (la nota libre puede traer nombres).

## Alternativas

- Una fila por cada registro que entra: con 300 mil afiliados y 8 meses de digitación serían millones de
  filas para mostrar sumas por día. Se suma por día y persona.
- Guardarlo en cada campaña: «Borrar TODO» y restaurar un respaldo lo borrarían justo cuando más sirve.
- Que lo vea también el Admin de la campaña: el usuario prefirió solo el Super Admin.

## Consecuencias

- Cuatro tablas más en `public` (entran en los respaldos de todo; restaurar lo compartido solo agrega lo que
  falte).
- Una consulta más (corta) al crear o quitar uno por uno, y un conteo de la campaña después de cada movimiento.
- Lo reconstruido es aproximado (lo que hay hoy, no lo que se borró) y así se dice en la pantalla.
- Los números de cada movimiento son los que dio esa acción; el total de cada día es el conteo real.
