# Contexto de EVE

Para cualquier persona, o sesión de Claude con cualquier cuenta, que empiece a trabajar en el
proyecto: qué es EVE, cómo trabajamos, qué tiene, qué decidimos y qué está pendiente. **Se lee
al empezar** y **se actualiza en cada entrega y cada vez que se propone o se decide algo**
(sección 9). Las reglas de trabajo obligatorias están en `CLAUDE.md`; lo que hay que revisar el día
del montaje, en `docs/por-checar-al-montar.md`; las decisiones grandes de arquitectura, con su
porqué, en `docs/adr/`.

Última actualización: 9 de noviembre de 2026.

## 1. Qué es EVE

Plataforma para campañas electorales en Colombia (concejo y edil). Organiza la gente de una
campaña en cadena — **Grupo → Coordinador → Líder → Afiliado** —, la cruza con el censo electoral
(dónde vota cada uno: puesto, mesa, localidad), valida con fotos y llamadas, y saca informes listos
para imprimir.

- Escala para la que se diseña todo: campañas de **200–300 mil afiliados**, con digitadores
  trabajando todos los días durante **8 meses o más** (los 8 meses son aproximados: la campaña puede
  durar más), y cientos de personas conectadas a la vez. Nada en la app depende de una fecha de fin.
- Varias campañas en el mismo servidor, cada una en su propia base (`campaign_N`), más una base
  común (`public`) con usuarios, censo, puestos de votación, barrios y lo del Super Admin.
- Se usa en computador y, sobre todo en campo, en celular. Se instala como app y algunas partes
  funcionan sin internet.

## 2. Cómo trabajamos

- Siempre en español, claro y sin palabras técnicas; desde el lado de quien usa la pantalla.
- **Proponer y explicar antes de programar**, con recomendación. Solo se empieza con «dale».
  Cuando hay pantallas nuevas, primero una **maqueta** (un lienzo de diseño en claude.ai).
- Textos para el coordinador: dicen «el admin». Nunca `alert`/`confirm`/`prompt` del navegador:
  ventanas de la app.
- Trabajo en la rama de la sesión. **A main solo cuando el dueño dice «súbelo a main»** y con la
  QA completa pasada. Antes de entregar: pruebas, lint, compilación, revisión en el navegador en
  computador y celular (con capturas) y la QA completa.
- Claves: nunca se piden, aceptan ni muestran en el chat. No se muestra el código de seguridad de
  una campaña (tampoco en capturas). `qa/.env.qa` no se sube.
- **Medir con la base grande antes de entregar** (desde el 19 nov 2026, punto 59): toda pantalla, lista o
  descarga nueva o cambiada que muestre, cuente o baje «de todos» se abre con la base de 287 mil afiliados, en
  computador y en el celular lento, y los números van con la entrega. Antes de subir a main, además de la QA, el
  chequeo de escala (`cd qa && npm run escala:pantallas`) sin «falla».
- Al terminar algo: decir qué se hizo, qué pasó en la QA y preguntar «¿Lo subo a main?».
- Decisión grande de arquitectura (dónde viven los datos, cómo se avisa, roles o servicios nuevos):
  además de anotarla aquí, un ADR corto en `docs/adr/` (ver `docs/adr/README.md`). Desde el 8 nov 2026.
- **Desde el 9 nov 2026 se usa también la sesión de la rama `claude/ecstatic-maxwell-ky0tyy`**: las
  dos sesiones (esta y la de `claude/dreamy-mendel-nnvhaw`) pueden mover el código. Antes de empezar
  algo y antes de subir a main, cada una trae main y mira lo que subió la otra, para no pisarse. (Del 5
  al 9 nov solo la de `claude/dreamy-mendel-nnvhaw` movía el código.) **Quién hace qué desde el 23 nov 2026
  (punto 69):** la de `claude/ecstatic-maxwell-ky0tyy`, la seguridad (auditoría, arreglos con «dale»,
  `docs/seguridad/` y `docs/plan-seguridad.md`); la de `claude/dreamy-mendel-nnvhaw`, lo demás de la app.
- **Presentación: sábado 7 nov 2026, 4 p. m.** Hasta entonces, cuidar que Railway quede estable (ver
  el punto 30).

## 3. Roles y qué ve cada uno

| Rol | Qué hace |
|---|---|
| Super Admin | La plataforma: campañas, censo nacional, cruzar listas, integrar campañas, respaldos, barrios y ciudades, solicitudes de digitación, seguridad. Entra con verificación en dos pasos (obligatoria). |
| Admin | Todo lo de su campaña. También verifica él mismo lo de los coordinadores (Cargas › Digitadores › Verificar). |
| Supervisor | Consulta e informes (guarda formatos), y edita y borra en Organización (para eso fue creado; confirmado por el usuario el 23 nov 2026, punto 69). Ve Llamadas solo para consultar. No ve Cargas, Revisión de fotos, Censo, Transporte, Credenciales ni Configuración. |
| Visor | Solo consulta: Inicio, Organización, Buscar, Informes, Gráficas, Pedagogía, Transporte y Mapa. No edita ni guarda formatos. |
| Coordinador | Su panel en el celular: digitar afiliados de sus líderes (lo revisa un verificador), «Lo que no entró», «Mis Líderes» (lo que el admin le habilite), con plazo y, si se pide, su foto antes de digitar. |
| Líder | Sus afiliados: sube la foto del volante (la aprobada ya no se cambia), ve dónde vota cada uno. |
| Digitador | Equipo del admin: digita en «modo directo» o en planillas que integra el admin; puede «Verificar» lo de los coordinadores; trabaja sin señal. |
| Ayudante de coordinador | Digita para UN coordinador, como él: solo sus líderes, con su plazo, y lo revisa su verificador. Lo crea y lo quita el admin; el coordinador ve su usuario y su contraseña. |
| Revisor de fotos | Aprueba o rechaza fotos de volantes. |
| Pedagogo de Líderes | Visita líderes de sus coordinadores: nota, fotos del líder y de la casa, correcciones de dirección y celular. Puede exigírsele la ubicación. |
| Pedagogo de Afiliados | Rondas de visita a afiliados: foto, marcar para eliminar con motivo; tarjetas con dirección y celular para llamar. |
| Llamador | Llama a los afiliados de sus coordinadores y anota el resultado. |

## 4. Qué tiene EVE (módulos y reglas importantes)

**Personas y cruces**
- Una persona es una cédula; puede ser coordinador, líder y afiliado a la vez. Sus datos son uno solo.
- Un afiliado es de **un solo líder por campaña: el primero que lo ingresa se queda con él**. Los
  demás intentos quedan como «cruces» (cruzado ingresado / no ingresado) y se ven en la ficha y en el
  informe de Cruces.
- La ficha de una persona se abre encima de cualquier pantalla: datos, foto, dónde vota, sus
  líderes o afiliados, cruces, fotos, «Imprimir ficha». En la del coordinador: «Fotos de sus líderes»
  (plegable, visor y hoja en PDF).

**Cargas y exportes** (admin)
- Excel de coordinadores, líderes y afiliados (leídos por partes, a gran escala), «Manual» con foto
  opcional, «Fotos de personas» en bloque y «Exportar».
- **Digitadores**: asignados a coordinadores; calendario de actividad; límite de velocidad; sin
  señal (cola y plantilla de Excel); planillas que el admin integra.
- **Coordinadores que digitan**: plazo, foto obligatoria opcional, en línea; lo digitado lo revisa
  un verificador (uno por uno o en tabla): ✓, ✗ con motivo, «Devolver para corregir»; el admin
  integra lo verificado. Alertas de datos raros (solo avisan). Calendario por coordinador.
- **El admin verifica** en Cargas › Digitadores › «Verificar»: la misma pantalla del verificador,
  con lo de todos los coordinadores (primero «Solo tú · sin verificador», después «Con verificador ·
  puedes ayudar»). Queda «EL ADMIN» como quien verificó y no se le suma a ningún verificador. Si dos
  abren el mismo registro, gana el primero y al otro le sale «Este ya lo verificó …». El número rojo
  de «Cargas y exportes» es lo que espera de coordinadores sin verificador.
- **Ayudantes del coordinador**: el admin le da cuentas a un coordinador que tiene mucho por digitar
  («+ Ayudantes» en Digitadores › Coordinadores). Digitan por el mismo camino que él y cada registro
  dice quién lo digitó; el coordinador ve «Tus ayudantes para digitar» con usuario, contraseña,
  «Copiar» y «Mandar por WhatsApp». Su contraseña se guarda cifrada con `SUPERADMIN_2FA_KEY`.

**Fotos**
- Del volante (la sube el líder; Revisión de fotos aprueba o rechaza), de la persona (admin,
  supervisor, en bloque, «puestas por coordinadores»), de registro (digitador) y de visitas
  (pedagogos). Van directo del celular a Amazon con permisos firmados.

**Censo** (`censo.dbf` y `divipol.dbf`, los sube el Super Admin; sirven a todas las campañas)
- El admin «cruza» su campaña: cada afiliado queda en censo (puesto, mesa, localidad), no
  encontrado o sin cruzar. La Edil cruza sola al cargar. Registros a mano para cédulas que faltan.

**Informes y Gráficas**
- Catálogo de informes con buscador, asistente «¿Qué informe necesito?», recientes, formatos
  guardados y sugeridos, vista previa de PDF y Excel (papel, orientación, letra, columnas; se
  recuerda), imprimir, compartir y descargar.
- Los datos de Informes se arman una vez para todos: muestran lo de hasta hace 2 minutos (entre 2 y
  15 minutos sale enseguida y se rearma por detrás); Exportar trae siempre lo de ese momento.
  Formato liviano (`?v=2`).

**Campo**: Pedagogía (líderes y afiliados), Llamadas, Transporte (piloto: distancia al puesto,
con Google), Mapa de planeación (puestos con prioridad, cubiertos, sin ubicar, Excel).

**Administración**: Credenciales (generar, staff, carga masiva, plazos, suspender, desbloquear) y
Configuración (interruptores y borrados). Todo borrado grande pide el **código de seguridad** de la
campaña y hace antes un **respaldo automático**.

**Super Admin**: crear, suspender, editar y eliminar campañas; cambiar el código de seguridad;
integrar una campaña en otra (toda o personas específicas, con fotos), con **verificación previa
opcional** persona por persona; respaldos (hacer, subir, restaurar toda o solo personas); cruzar
una lista de cédulas contra todas las campañas; barrios y ciudades; censo nacional.

**Campaña Edil**: lista blanca en el servidor (`backend-eve/src/tenancy/campaign-features.ts`):
organización, cargas y exportes, informes, gráficas, mapa, buscar y la foto de cada persona. Sin
fotos de volante, credenciales, pedagogía, llamadas, transporte, censo propio ni comparar.

**Seguridad**: 5 intentos fallidos y 15 minutos de pausa por usuario (100 por conexión),
«Desbloquear» en Credenciales; verificación en dos pasos del Super Admin con códigos de respaldo;
cada ruta del servidor dice qué roles la usan (la QA lo revisa). **Dónde tienes tu sesión
abierta**: el admin, el supervisor y el visor (abajo en el menú) y el Super Admin (Seguridad) ven
en qué equipos entraron (equipo, navegador o app, cuándo entraron y cuándo la usaron) y cierran
uno o «las otras»; el equipo cerrado sale al siguiente clic con «Tu sesión en este equipo se cerró
desde otro equipo». Cada entrada dura 8 horas; «Cerrar sesión» la saca de la lista. Los roles de
campo no la tienen. No se guarda la IP.

## 5. Cómo está hecho

- `backend-eve/`: NestJS + TypeORM + Postgres. Una base por campaña (`campaign_N`) y `public`.
  Las listas que pueden crecer van a la base por partes (`backend-eve/src/shared/in-parts.ts`).
- `frontend-eve/`: React + Vite + Tailwind, se instala como app (funciona sin internet en partes).
- `qa/`: pruebas de la API, del navegador (computador y celular) y de escala. `qa/carga/`: las pruebas de carga (k6)
  que corren en Railway como el servicio «carga» contra producción, solo sobre la campaña inventada «CARGA PRUEBA»
  (punto 88; `qa/carga/README.md`).
- `vigia/`: el vigía, un servicio aparte de EVE que mira Railway, Postgres y que EVE responda, y avisa al celular
  (punto 76, ADR 0019, `vigia/README.md`). No importa nada de EVE.
- Fotos y respaldos en Amazon S3 (`S3_BUCKET_IMAGENES`, `S3_BUCKET_RESPALDOS`); producción en
  Railway (ver `docs/por-checar-al-montar.md`).
- Variables del servidor (solo los nombres): `DATABASE_URL`, `JWT_SECRET`, `PORT`, `CORS_ORIGIN`,
  `SUPERADMIN_USERNAME`, `SUPERADMIN_PASSWORD`, `SUPERADMIN_2FA_RESET`, `TENANT_POOL_MAX`,
  `BACKUP_STORE`, `BACKUP_DIR`, `BACKUP_AUTO`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY`, `S3_ENDPOINT`, `S3_BUCKET_IMAGENES`, `S3_BUCKET_RESPALDOS`,
  `GOOGLE_MAPS_API_KEY`, `NOMINATIM_URL`, `LOGIN_IP_LIMIT`, `CLIENT_MODE`, `CENSO_FULL` y, si las fotos van por
  CloudFront (punto 89), `CLOUDFRONT_DOMAIN`, `CLOUDFRONT_KEY_PAIR_ID` y `CLOUDFRONT_PRIVATE_KEY`.
- Para entender el código: Graphify primero (ver `CLAUDE.md`).

## 6. Ambiente de pruebas y QA

- Local: Postgres con una base de prueba (`evesim`), el servidor (`backend-eve`, `node dist/main.js`),
  las pantallas (`vite` en el 5173) y un simulador de Amazon (`moto_server` en el 4566, con los
  baldes `eve-fotos-local` y `eve-respaldos-local`). El simulador guarda en memoria: si se reinicia,
  hay que volver a crear los baldes y poner las fotos.
- `qa/.env.qa` (no se sube): un usuario por rol de una **campaña de prueba**.
- `qa/datos/campana-prueba.mjs` llena la campaña de prueba (censo, fotos, llamadas, cruces,
  cumpleaños, visitas, marcados, mapa). Solo local, con `QA_DATOS=1`.
- `cd qa && npm run qa`: unitarias, API y navegador; reporte en `qa/report/index.html`, con cuántos
  puntos de `qa/checklist.json` revisa sola. Hoy: **145 de 202** (los 57 restantes cambian datos o
  les faltan datos de prueba).
- Escala (escriben, solo local): `qa/escala/listas-largas.mjs` (listas de más de 65.535),
  `qa/escala/jornada.mjs` (un día de trabajo simulado) y `qa/escala/pesadas.mjs` (tareas pesadas del
  admin en plena jornada).
- Chequeo de escala de las pantallas (solo mira, solo local, con la base grande): `qa/escala/pantallas.mjs`
  (`npm run escala:pantallas`). Abre todas las pantallas del Admin y de la gente de campo en computador y en el
  celular lento, baja los Excel grandes mientras otro usa EVE, y avisa o falla según los límites del archivo.
  Reporte en `qa/report/escala.md`. Se corre antes de subir a main.

## 7. Lo medido a gran escala (computador local, octubre–noviembre 2026)

- Jornada «fuerte» (~750 personas a la vez, 250–287 mil afiliados): sin errores; lo más lento del
  día a día por debajo de 0,3 s; Informes en ~0,9 s la mitad de las veces.
- Tareas pesadas en plena jornada: Excel de 20.000 en 3,8 s; 500 fotos en 5 s; cruce con el censo en
  18 s; exportar 3 a la vez en 7 s; respaldo de todas las campañas (20 MB) en 10 s. El servidor llegó
  a ~920 MB.
- Potencia recomendada para la campaña real: EVE 2 vCPU / 2 GB; base 4 vCPU / 4 GB;
  `max_connections` de Postgres en Railway = 500 (revisado).

## 8. Decisiones tomadas

- Informes muestran lo de hasta hace 2 minutos (15 con lo armado por detrás); Exportar, lo de ese
  momento. Formato liviano para la app nueva; la vieja abierta sigue recibiendo el de antes.
- Verificar una campaña antes de integrarla es **opcional**, por campaña, y va de arriba abajo
  (coordinador → líderes → afiliados).
- Fotos opcionales en Manual y en el digitador; al integrar una campaña pasan las fotos.
- El Supervisor ve Llamadas solo para consultar.
- Alertas de datos raros: por ahora solo avisan (ver pendientes con los jefes).
- La QA nunca escribe contra la base real; las pruebas que escriben son solo locales y dejan la base
  como estaba.
- De las ideas de lo que podría faltar (1 nov 2026) quedaba el **historial de lo delicado** (hecho el 14
  nov 2026, punto 11); las demás (día de elecciones, testigos, dos pasos del admin, datos personales)
  no van por ahora. (El día de elecciones se reabrió el 8 nov 2026 como propuesta: punto 34.)
- **Decisiones grandes de arquitectura en ADR cortos** (`docs/adr/`, desde el 8 nov 2026), con su
  porqué y las opciones que se dejaron:
  - [0001](adr/0001-registrar-decisiones-con-adr.md) Registrar las decisiones grandes con ADR
    (aceptado).
  - [0002](adr/0002-transporte-dia-de-elecciones.md) Transporte del día de elecciones: carros por
    coordinador, inventario de confianza y entregas (aceptado, punto 34).
  - [0003](adr/0003-rol-encargado-de-punto.md) Rol «Encargado de punto»: un usuario por punto, en
    varios celulares (aceptado).
  - [0004](adr/0004-avisos-al-instante-y-notificaciones.md) Avisos al instante y notificaciones al
    celular (aceptado).
  - [0005](adr/0005-puntos-de-transporte-de-la-plataforma.md) Puntos de transporte de toda la
    plataforma (aceptado).
  - [0006](adr/0006-libreta-del-visor.md) «Mi libreta» del Visor: notas privadas y reuniones con lista
    de asistencia (aceptado, punto 36).
  - [0007](adr/0007-libreta-del-visor-para-el-admin.md) Lo que el Admin ve de «Mi libreta» del Visor:
    las reuniones para mirar y las notas solo con el código de seguridad (aceptado, punto 36).
  - [0008](adr/0008-rastro-de-afiliados-eliminados.md) El rastro de los afiliados eliminados y la
    alerta si vuelven a entrar (aceptado, punto 37).
  - [0009](adr/0009-contactos-del-visor.md) Contactos del Visor y «Del Visor» del Admin, con envío en
    bloque (aceptado, punto 36).
  - [0010](adr/0010-movimientos-de-cada-campana.md) Movimientos de cada campaña: historial en calendario,
    solo el Super Admin (aceptado, punto 38).
  - [0011](adr/0011-modo-discreto.md) Modo discreto: que la gente de fuera no vea el nombre EVE (aceptado,
    punto 41).
  - [0012](adr/0012-historial-de-lo-delicado.md) Historial de lo delicado: quién descargó, borró, pasó o
    cambió permisos; nada del Super Admin para el Admin (aceptado, punto 11).
  - [0014](adr/0014-auxiliar-del-visor.md) El Auxiliar del Visor: una cuenta propia que trabaja en la libreta de
    su Visor, ve solo sus notas y borra solo lo suyo (aceptado, punto 60).
  - [0015](adr/0015-modo-discreto-en-toda-la-app.md) Modo discreto en toda la app: un solo interruptor del Super Admin
    (aceptado, punto 61; reemplaza la parte «por campaña» del 0011).

## 9. Propuestas y pendientes

Cada idea que se propone queda aquí con su estado: **Aprobada** (con «dale»), **Por definir** o
**Hecha** (con fecha). Al hacerla, se pasa al historial.

1. **Ayudantes del coordinador** — **Hecha** (1 nov 2026, en main). Maqueta:
   https://claude.ai/artifact/7BPUADPxUvydWZTSsToLeZ (privada; para que otro la vea hay que
   compartirla desde el menú «Compartir» de la página). El admin también ve la contraseña de cada
   ayudante (decidido).
   - El admin crea, desde Cargas › Digitadores › Coordinadores («Ayudantes»), cuentas que digitan
     para un coordinador, solo sus líderes, por el mismo camino que lo del coordinador (verificador
     y luego el admin integra). El coordinador no puede pedirlos ni crearlos.
   - El coordinador ve en su panel «Tus ayudantes para digitar» con usuario y contraseña a la vista,
     «Copiar» y «Mandar por WhatsApp». Si no tiene, la tarjeta no existe.
   - Nombre opcional (si no: «Ayudante N de Carlos»), usuario tipo `carlos.ruiz.ay1`, sin tope de
     ayudantes, sin foto obligatoria, el mismo plazo del coordinador.
   - Cada registro dice quién lo digitó; el calendario del coordinador lo separa; las alertas se
     cuentan por ayudante.
   - El admin suspende, cambia la contraseña o quita cuando quiera; al quitarlo se le cierra la
     sesión y lo digitado se queda.
   - La contraseña se guarda cifrada con una llave del servidor (no se puede leer de la base) y solo
     se le muestra al coordinador y al admin.
   - Al borrar un coordinador (Configuración) sus ayudantes no se borran, como las demás cuentas: si
     se vuelve a subir con la misma cédula, siguen funcionando; mientras tanto no pueden digitar.
2. **Error: un Excel con una cédula de otro líder le cambia el nombre a esa persona** — **Hecha (1
   nov 2026).** La fila «Cruzado no ingresado» ya no toca a la persona (antes le pisaba nombres,
   celular y fecha de nacimiento, y le llenaba lo vacío); las que entran se actualizan como siempre.
3. **Error: el censo se cae si trae una cédula repetida** — **Hecha (1 nov 2026).** Se queda la
   última vez que aparece cada cédula y la importación sigue; al terminar, la pantalla del censo dice
   cuántas venían repetidas.
4. **QA fases 2 y 3** — **Hechas y en main (4 nov 2026)**, con estas condiciones del usuario:
   va en un comando aparte (`npm run qa -- escribe`) que se niega si no es local, y `npm run qa` queda
   igual, solo mirando; nada a main hasta «súbelo a main», aunque solo cambie `qa/` (Railway puede
   reiniciarse y cortar una carga); si sale un error de verdad en la app, se le cuenta al usuario y
   no se arregla aquí (lo arregla la otra sesión); antes de subir, traer lo último de main, QA
   completa y anotarlo aquí; `qa/.env.qa` no se toca ni se sube, y nada de claves en el chat.
   **Fase 2: hecha y en main (4 nov 2026).** `npm run qa -- escribe`
   (`qa/escribe/`): copia la base de prueba, prende su propio servidor (3100) y pantallas (5273), corre
   las pruebas y borra todo al final; se niega si la API, la app, la base o el almacén de fotos no son
   locales. 43 pruebas que cambian datos (47 puntos de la lista; con la QA que mira, 184 de 210):
   Organización (grupos, editar y transferir en la ficha, buscar, la lista de coordinadores con más de
   una página), Cargas (Excel de coordinadores, líderes y afiliados, archivo equivocado, bloqueo
   mientras sube, Manual con y sin foto, dirección y celular, Exportar), Credenciales (generar, staff,
   carga masiva, filtros), ayudantes, el coordinador y su ayudante digitando (con foto, sin foto y sin
   señal, la regla de la foto), verificar, plazos, planillas de coordinadores («No entraron», «Por
   verificar después»), digitador con fotos en directo y en planilla, revisión de fotos (Admin y
   revisor), foto del líder en el celular, formatos, censo (DBF, cruce, registros a mano, base
   externa), mapa, llamadas, pedagogos (nota con fotos, corrección, marcar para eliminar, asignar) y
   un coordinador que también es líder. Sin automatizar todavía: Transporte (calcula con Google, que
   la copia tiene apagado a propósito), recorrer el catálogo de Informes, y lo de la fase 3.
   **Fase 3: hecha y en main (4 nov 2026)** (aprobada con «dale, hazlo así»).
   Mismas reglas. Lo destructivo, solo en campañas que crea la prueba en la copia (las que existen no
   se tocan); sin capturas, videos ni trazas en esas pruebas, y al terminar se tapan los códigos de
   seguridad en todo lo que deja la corrida. `30-configuracion`: los borrados de Configuración con el
   código (con el código mal no borra nada), el historial, «Ocultar a los Líderes los afiliados sin
   censo», BORRAR CREDENCIALES, BORRAR TODO con su respaldo y cerrar la sesión abierta en otro equipo.
   `31-superadmin`: crear Concejal y Edil, suspender, editar, nueva contraseña, cambiar el código y
   eliminar. `32-integrar`: toda la campaña (vista previa con los motivos, repetirla), fotos y
   personas específicas. `33-verificar-campana`: integrar con la verificación prendida y el calendario
   del verificador. `34-respaldos`: restaurar. `35-edil`: la carga se cruza sola. `36-dos-pasos` (y
   `37`, celular): activar, código de respaldo, códigos equivocados y Seguridad, con Super Admins que
   existen solo en la copia. Con las dos QA juntas quedan cubiertos los 210 puntos de la lista.
   Transporte calcula con Google (apagado en la copia): su prueba solo mira; calcular, a mano en Railway.
   Una QA aparte que sí escribe, solo local, sobre una copia de la
   base de prueba con su propio servidor (se borra al terminar): fase 2, lo del día a día (cargas,
   digitar, fotos, censo, formatos, ficha, paneles de campo); fase 3, lo delicado (Configuración,
   Credenciales, Super Admin, verificación en dos pasos, Edil). Incluir ahí un coordinador que
   también sea líder y registros que «no entraron» (hoy sin datos para probarlos).
5. **Prueba de carga en Railway, en un ambiente aparte** — Pendiente, para hacerla con el compañero
   (detalle en `docs/por-checar-al-montar.md`).
   - El usuario preguntó por k6 (11 nov). Propuesta: seguir con la jornada simulada (`qa/escala/jornada.mjs`)
     para el día normal, y usar k6 para lo que ella no cubre:
     - el pico: miles entrando a la vez, como la mañana del día de elecciones;
     - el aguante: 8 horas seguidas;
     - el punto de quiebre: subir hasta que falle.
   - Siempre en el ambiente aparte, con datos inventados. Los frenos por conexión ven a k6 como una sola
     conexión: se suben solo en ese ambiente.
6. **Para decidir con los jefes** — ~~¿Celular y dirección obligatorios cuando digita el coordinador?~~ Resuelto con el
   punto 86 (1 dic 2026): el Admin lo escoge campo por campo, para coordinadores y digitadores.
   ¿Las alertas de datos raros solo avisan o también frenan?
7. **A futuro (solo si la base crece mucho)** — Respaldos por partes en vez de completos en memoria.
8. **Montaje** — Los puntos de `docs/por-checar-al-montar.md`.
9. **Verificar desde el panel del admin** — **Hecha** (1 nov 2026, en main). Maqueta: https://claude.ai/artifact/9gwVv6A4wpTgW5ug8Mf4aA (privada). Antes solo un
   digitador con permiso de verificar revisaba lo de los coordinadores y sus ayudantes; el admin solo
   integraba. Lo que se hizo:
   - Nueva pestaña «Verificar» en Cargas › Digitadores, con cuántos esperan. Es la misma pantalla
     del verificador (uno por uno o tabla, los mismos botones, avisos y «Digitó: …»), en computador
     y en celular.
   - El admin puede verificar lo de cualquier coordinador, sin asignarse: arriba los que no tienen
     verificador («Solo tú») y después los que sí tienen («Puedes ayudar»). «Sin verificador» pasa a
     decir «Lo verificas tú» (más corto que en la maqueta, para que quepa en la columna), y el aviso
     de Coordinadores lleva a «Verificarlos tú ›».
   - Si el admin y el verificador abren el mismo registro, gana el primero que decide; al otro le
     sale «Este ya lo verificó …» y sigue con el siguiente.
   - Lo que decide el admin queda «Verificó: el admin»: no se le suma a ningún verificador (su
     calendario y sus números son solo su trabajo). Lo «Correcto» se integra en Planillas como hoy.
   - El número rojo de «Cargas y exportes» cuenta solo lo de coordinadores sin verificador (lo que
     nadie más puede verificar); la pestaña «Verificar (N)» dice todo lo que espera.

10. **Campañas de más de 8 meses** — **Por definir** (propuesta del 1 nov 2026). Revisado: no hay
    fechas fijas; los plazos pueden quedar sin fecha; los respaldos se rotan solos (14 de cada noche
    y los demás 30 días, máximo 60); los calendarios llegan hasta 5 años. Dos cosas a cuidar:
    - La tira de meses del calendario mostraba «oct», «nov»… sin el año: pasado un año se repetían.
      **Hecho** (1 nov 2026, en main): si pasa de un año a otro, el primer mes y cada enero dicen
      el año («dic 2025», «ene 2026»); sirve para coordinadores y digitadores.
    - El respaldo se arma completo en memoria y crece con lo que se va digitando (en la prueba,
      20 MB en 10 s). Propuesta: mirar su tamaño cada mes en Respaldos y, si crece mucho, hacer el
      punto 7 (respaldos por partes).

11. **Historial de lo delicado** — **Hecho, en main (15 nov 2026; ADR 0012)**,
    con «Dale hazlo» sobre la maqueta https://claude.ai/artifact/Q5KV9SX1e7dH6Cizvq7wBk (privada). Idea del 1 nov 2026: quién borró,
    movió, cambió permisos o exportó datos (Excel con celulares y direcciones), para saber quién fue si algo
    se pierde o se filtra. Antes solo quedaban los borrados, en Movimientos (punto 38), para el Super Admin.
    - **Decidido (14 nov 2026)**:
      - Lo ve el Admin, el de su campaña (también lo suyo); el Super Admin, el de todas. El Supervisor, el
        Visor y los de campo no lo ven. Nadie lo puede borrar ni cambiar.
      - **Al Admin no le sale nada de lo que hace el Super Admin** («Solo que no avise si el súper admin se
        metió en la campaña o algo así, no me gustaría»): ni que entró como soporte ni lo que hizo adentro.
        Eso solo lo ve el Super Admin. Tampoco antes le salía: el aviso «Soporte en…» solo lo ve el Super
        Admin en su propio equipo.
      - Se guarda mientras exista la campaña y un año más.
      - Aviso de descargas grandes en el Inicio del Admin, desde 1.000 personas con celular o dirección; el
        número se cambia en Configuración (0 = no avisar).
    - **Admin › Administración › «Historial»**: arriba, lo de los últimos 7 días (descargas e impresiones,
      borrados, cuentas y permisos, traspasos; cada cuadro filtra). Botones por tipo, «Quién», fechas (7 o 30
      días, este mes, desde el principio o escogidas) y buscador. La lista va por día, de a 50: hora, quién y
      su rol, qué hizo en palabras, cuántas personas, si llevaba celular o dirección y desde qué equipo. Al
      tocar una acción, el detalle (al lado en el computador; en una ventana en el celular): el informe, el
      archivo, las columnas, la pantalla, cuándo y desde dónde; en los borrados, el motivo y el respaldo.
      «Ver todo lo de <persona>» y «Descargar el historial (Excel)».
    - **El aviso del Inicio**: «Laura Gómez descargó 12.430 personas con celular y dirección», cuándo, qué y
      desde qué equipo, con «Ver en el historial» (abre esa acción) y «Entendido» (lo quita para quien lo
      tocó). Nunca por lo del mismo Admin ni por algo del Super Admin.
    - **Configuración › «Avisarme de descargas grandes»**: el número (1.000 por defecto). Una Edil no cambia
      la Configuración: queda en 1.000.
    - **Super Admin › Seguridad**, con dos pestañas: «Tu cuenta» (lo de antes: dos pasos y sesiones) e
      «Historial de las campañas», con la campaña (también las borradas) y «Solo descargas de más de 1.000
      personas con celular o dirección». Lo suyo dice «Tú» y «Solo lo ves tú».
    - **Qué se anota**:
      - descargas, impresiones y «Compartir» de Excel y PDF desde la vista previa (los 34 informes y los
        que vengan): la vista previa le dice al servidor el archivo, cuántas filas y qué columnas;
      - los Excel que arma el servidor: afiliados por puesto del mapa (lo pueden bajar varios roles, con
        celulares), plan de transporte, Verificación y lo que digitó un digitador o un coordinador;
      - los borrados grandes (desde el respaldo de antes, con cuántos, el motivo y «Quedó un respaldo») y los
        de uno en uno (un afiliado, un líder, un coordinador);
      - traspasos: pasar asignaciones a otro digitador, pasar un líder a otro coordinador o un afiliado a
        otro líder;
      - cuentas: crear (una o en bloque), cambiar la clave, suspender, reactivar, plazo de acceso,
        desbloquear, quitar la cuenta; lo mismo de los digitadores;
      - permisos de los coordinadores («Digitar» con su plazo, «Ver lo que no entró», «Mis Líderes», quién
        lo verifica);
      - Configuración (cada interruptor, con antes y ahora);
      - las entradas de soporte del Super Admin y lo que haga adentro (solo en su historial); eliminar una
        campaña;
      - la verificación en dos pasos del Admin (punto 48): lo que hace el Super Admin (prenderla, apagarla,
        quitársela) solo en su historial; lo que hace el propio Admin (activarla, cambiar de celular, sacar códigos
        de respaldo nuevos) lo ven él y el Super Admin, nunca los códigos (desde el 17 nov 2026).
    - **Qué no se anota**: cédulas, celulares ni direcciones (cualquier número de 6 cifras o más queda
      tapado antes de guardar); tampoco lo de todos los días, como digitar o mirar una ficha.
    - **Ojo**: la vista previa avisa desde la app. Alguien que llame la API directo con herramientas propias
      no queda anotado como descarga (sí queda lo que haga por las rutas marcadas).
    - Escala: una fila por acción, no por persona. Índice por campaña y fecha, la lista de a 50 y el Excel
      por partes de 5.000 (hasta 100.000). Lo de campañas eliminadas se borra al año, cada hora y por partes.

12. **Dónde tienes tu sesión abierta** — **Hecho** (2 nov 2026, en main).
    Antes cualquiera podía tener la sesión abierta en varios equipos a la vez; cada entrada dura 8
    horas; «Cerrar sesión» cerraba solo ese equipo, y lo único que cerraba todas era cambiar la
    contraseña. El admin no veía dónde la tenía abierta.
    - Abajo en el menú, junto al nombre: «Abierta en 3 equipos ›» abre la lista (computador y
      celular): equipo, navegador o app, a qué hora entró, cuándo la usó por última vez y «Este
      equipo».
    - «Cerrar» en cada uno y «Cerrar las otras N», con ventana para confirmar; el equipo cerrado
      ve al entrar «Tu sesión en este equipo se cerró desde otro equipo».
    - «¿No reconoces alguno? Ciérralo y cambia tu contraseña» (el admin, en Credenciales; el
      supervisor y el visor se la piden al admin; el Super Admin, en Railway). El admin que se da
      contraseña nueva a sí mismo sigue adentro en ese equipo y los demás se cierran.
    - «Cerrar sesión» saca ese equipo de la lista. El Super Admin dando soporte en una campaña no ve
      ni cierra las sesiones del admin.
    - No se guarda la IP (como hoy en los intentos de entrar). No va: dejar una sola sesión (el
      admin usa computador y celular).
    - Para quién (decidido el 2 nov 2026): **admin, supervisor, visor y Super Admin**, los roles
      con más poder y por donde se puede sacar información. El Super Admin la ve en Seguridad, en
      lugar de «Cerrar mis otras sesiones», y cerrar le pide el código de 6 números como hoy. Los
      roles de campo no la tienen, ni el admin les cierra la sesión desde Credenciales.

13. **«Cuándo fue» sin cifras enormes** — **Hecho** (2 nov 2026, en main).
    El mapa de los pedagogos decía «Desconectado — actualizado hace 43200 minutos», y Credenciales y
    el Mapa de planeación «hace 240 d». Ahora, en hora de Colombia: «hace 12 minutos», «hoy a las
    3:40 p. m.», «ayer a las 6:15 p. m.», «el martes a las 9:10 a. m.» (esta semana) y, más atrás,
    «el 12 de octubre» (con el año si no es este). En el mapa: «Desconectado · última ubicación: …».

14. **Ayudantes: foto del líder, lista plegable y filtro** — **Hecho** (2 nov 2026, en main). Maqueta: https://claude.ai/artifact/EJfFxkaLBpvijyBoZkz8dq (privada). El
    ayudante ve «La foto la toma Carlos desde su celular» (sin explicar por qué).
    - Con «Foto obligatoria para digitar» prendida, hoy el ayudante digita aunque el líder no tenga
      foto (y aunque el coordinador no haya puesto la suya). Propuesta: igual que el coordinador. Los
      líderes sin foto le salen con «Le falta la foto · se la toma Carlos» y no los puede digitar; la
      foto la toma el coordinador (el ayudante no sube fotos). Si al coordinador le falta su propia
      foto, el ayudante tampoco digita hasta que la ponga. Se revisa también en el servidor.
    - Panel del coordinador: «Tus ayudantes para digitar» queda cerrado en una línea («· 12 · 3 en
      línea · hoy digitaron 64»); al abrirlo, una fila por ayudante y, al tocar uno, su usuario y
      contraseña con Copiar y WhatsApp (uno a la vez); con muchos, «Ver los otros N».
    - Credenciales: el filtro de rol suma «Ayudante de coordinador» y «Digitador» (no estaban), y
      cada ayudante dice de qué coordinador es.

15. **Fichas: escoger qué sale y muchas a la vez** — **Hecho** (2 nov 2026, en main). Maqueta: https://claude.ai/artifact/QnvzTwyBkygbafWkt46rhi (privada).
    - «Imprimir ficha»: en la vista previa, «Qué sale: 3 de 5 ▾» (como «Columnas» en los informes):
      casillas con las partes que tiene esa ficha (Foto, Datos personales, Dónde vota, Como
      coordinador, Sus líderes, Como líder, Sus afiliados, con cuántos), atajos «Todo» y «Solo los
      datos»; el PDF cambia al instante. Siempre arranca con todo; el nombre y la cédula salen siempre.
    - Informes › «Fichas para imprimir»: 1) de quién (los coordinadores, los líderes de un
      coordinador o los afiliados de un líder); 2) qué sale en cada ficha (las mismas casillas, según
      a quién); un PDF con una ficha por hoja, por la misma vista previa. Hasta 100 por archivo (si son
      más, pide escoger un coordinador o un líder); mientras se arman dice «12 de 42» y se puede
      cancelar. Para listas largas siguen los informes de Planillas.
16. **Revisión de lo nuevo de la otra sesión (f2aa36c..cd0d3b2)** — **Hecha (2 nov 2026, en main).** Sin
    huecos de seguridad: el ayudante solo digita (lo frena el RolesGuard aunque una ruta se olvide) y
    su coordinador sale de la base en cada petición; las contraseñas cifradas nunca salen en las
    listas de usuarios; las rutas de ayudantes son solo del Admin; una sesión cerrada desde otro
    equipo deja de servir en la siguiente petición; el verificador solo alcanza lo de sus
    coordinadores. Arreglado (aprobado el 2 nov): la prueba «Cargar una lista» de barrios fallaba a
    veces (cargaba el servicio dentro de la prueba y con la máquina ocupada pasaba de 5 s), y el
    aviso al arrancar sin `SUPERADMIN_2FA_KEY` ahora dice que también las contraseñas de los
    ayudantes quedan con la llave de desarrollo. Para saber: como el coordinador conoce la
    contraseña de su ayudante, podría entrar como él; «quién digitó» no prueba quién lo hizo (no le
    da más permisos).
17. **Fichas para imprimir: personas con dos roles** — **Hecho (2 nov 2026, en main).** Error que vio el usuario: escogiendo solo Foto y Datos personales, a la primera coordinadora
    le salían también «Como líder» y «Sus afiliados» (también es líder), porque esas partes no tenían
    casilla. Arreglo: si alguno de la lista tiene otro rol, sus casillas salen aparte con «1 de los 9
    también es líder. En su ficha sale además:»; sale solo lo marcado (lo que no tiene casilla no sale;
    «Todo» saca todo y «Solo los datos» deja datos personales y dónde vota, también a quien tiene dos
    roles). Prueba de QA `[inf-fichas-roles]`.
18. **Guía de pruebas a mano (el usuario, en Railway)** — **Hecha (2 nov 2026).** Página:
    https://claude.ai/artifact/JbjrWSB8CLNWY9o7fP5Ewr (privada). 9 sesiones y 266 pasos (272 el 5 nov), armados con
    `qa/checklist.json` y lo nuevo, para 3 portátiles, un iPhone y un Android: 0 Preparar, 1 Armar la
    campaña (con el Excel de 40 mil del usuario), 2 Entrada y seguridad, 3 Consultar con 40 mil,
    4 Digitadores, 5 Coordinadores que digitan, 6 Campo, 7 Super Admin y borrados, 8 Celulares y
    cierre. Cada paso se marca ✓ / ✗ / No aplica con nota y captura; todo queda en la base de la
    página (colección `pasos`, con id del paso; `extras` para lo que no está en la guía).
    - **Cómo seguir:** cuando el usuario diga «revisa la sesión N», leer `pasos` y `extras` con
      ArtifactData, proponer los arreglos y, hechos y con QA, escribir en cada paso
      `arreglo: {texto, fecha}` (la página lo muestra «Volver a probar» hasta que lo vuelva a marcar).
    - Se prueba en campañas de prueba (PRUEBA EVE, PRUEBA EVE 2, PRUEBA EDIL), sin subir el censo ni
      tocar Barrios y ciudades (son de toda la plataforma); `SUPERADMIN_2FA_KEY` ya está en Railway.
19. **Error: el coordinador que también es líder no ve «Ver como» en «Digitar»** — **Hecho (5 nov
    2026, en main; aprobado con «dale, hazlo así»).** **Cambiado el 6 nov 2026 (punto 31):** el usuario no lo quiere así;
    ahora «Ver como» sale solo con «Mis Líderes». «Ver como» sale también en «Digitar», en «Lo
    que no entró» y en «Todavía no tienes nada habilitado» (al Ayudante no). Sin fixme en la prueba.
    Lo encontró la QA que escribe (4 nov 2026). El cambio «Ver como:
    Coordinador | Líder» solo sale en «Mis Líderes»: en «Digitar» y en «Lo que no entró» no aparece,
    porque esa pantalla (`DigitPage`, en `CoordinatorHome.jsx`) no recibe `onSwitchRole`. Si el Admin
    no le prende «Mis Líderes», nunca puede pasar a su panel de líder. La prueba `[coo-rol] Desde
    «Digitar»…` (`qa/escribe/e2e/15-dos-roles.spec.mjs`) está como `test.fixme`: al arreglarlo, quitarle
    el fixme.
20. **Error: con «Ocultar a los Líderes los afiliados sin censo» prendido, «Fichas para imprimir» le
    esconde afiliados al Admin** — **Hecho (5 nov 2026, en main).** `/affiliates/by-leader` aplica
    los interruptores solo al Líder y al Coordinador (sus paneles); el Admin, el Supervisor y el Visor
    ven a todos. Sin fixme en la prueba. Lo encontró la QA que escribe, fase 3 (4 nov 2026). Informes › «Fichas para imprimir» › «Los afiliados de un líder» pide
    la lista a `/affiliates/by-leader/:cédula`, la misma del panel del líder, que quita a los que no
    están en el censo (y, con «Mostrar a los Líderes solo los afiliados de un municipio», a los de
    otros municipios). Los informes deben mostrar a todos. En la prueba, un líder con 3 afiliados (uno
    en el censo, uno que no y él mismo) daba «Salen 1 ficha». La prueba `[con-ocultar] Con el
    interruptor prendido, Fichas para imprimir…` (`qa/escribe/e2e/30-configuracion.spec.mjs`) está como
    `test.fixme`: al arreglarlo, quitarle el fixme.
21. **Lo que notó la QA fase 3** — **Hecho (5 nov 2026, en main; aprobado con «dale, hazlo
    así»):** «BORRAR CREDENCIALES» pide el código de seguridad, guarda un respaldo antes («Borrar
    credenciales») y el servidor quita todas las cuentas menos las de Admin en una sola orden
    (`POST /users/delete-all-access`); los borrados dicen «(contando al líder)» / «(contando a cada
    líder como afiliado suyo)»; plurales con `utils/plural.js` en Configuración, Integrar y Llamadas
    («1 líder», «Se borró 1 nota», «Llevas 1 afiliado y ninguno de sus 3 líderes»). Lo que se había
    visto (4 nov 2026):
    - «BORRAR CREDENCIALES» (Credenciales) no pide el código de seguridad, y todos los demás borrados
      sí. Además, la pantalla quita las cuentas de a una (una petición por cuenta): con miles de líderes
      son miles de peticiones desde el navegador, y si se corta a la mitad quedan unas sí y otras no.
      Propuesta: que pida el código y que el servidor las quite todas de una vez, por partes.
    - En los borrados, cada líder cuenta también como afiliado suyo (se registra solo): «Se borrarán:
      3 afiliados» cuando en su lista se ven 2. Está bien contado, pero puede confundir; se podría
      decir «3 afiliados (contando al líder)».
    - Textos con el plural cuando es uno: «Se borrarán: 1 líderes y 2 afiliados» (Configuración) y
      «Llevas ninguno de sus líderes y 1 afiliados» (Integrar › Personas específicas).
22. **Error: ordenar por cédula pone «1, 10, 2…»** — **Hecho (5 nov 2026, en main; aprobado con «dale, arregla
    el orden por cédula»).** Coordinadores y Líderes comparan la cédula como número en la pantalla
    (`utils/cedulaOrder.js`); Afiliados, en el servidor, por el largo y después la cédula, los dos en la
    dirección escogida, con su índice (`affiliates_cedula_order`, lo arma `ensureSearchIndex` al
    arrancar). Medido con 300 mil: la primera página pasó de 0,18 s sin índice a 0,0003 s con él. Lo
    encontró la QA que escribe (`[org-coord]`, `qa/escribe/e2e/14-listas.spec.mjs`) en una base con
    cédulas de distinto largo. Organización › Coordinadores y Líderes ordenan la cédula como texto en
    la pantalla (`CoordinatorsPanel.jsx`, `LeadersPanel.jsx`), y Afiliados en el servidor
    (`orderByFor` en `affiliates/affiliate-page.ts`, `a."personCedula"`). Con cédulas reales de 7 a 10
    números quedan mezcladas. Propuesta: comparar como número (primero el largo, después la cédula),
    en las tres listas; en Afiliados, medir con 300 mil antes de entregar.
23. **«No encontrados en censo» por coordinador** — **Hecho, en main** (idea del usuario, 5 nov
    2026, en la guía de pruebas, paso 3.62). Se hizo la versión sencilla que pidió el usuario al ver la
    maqueta (https://claude.ai/artifact/9qoxD52FJWrWnzn3k2xrLQ, privada): «no me refería algo tan
    complejo… el botón de por hoja o todo junto, y ya el filtro coordinadores, líderes». Quedó:
    filtros **Coordinador** y **Líder** al lado de Grupo y Buscar (solo salen los que tienen no
    encontrados, con cuántos; Líder se habilita al escoger un coordinador, porque con miles de líderes
    la lista no serviría); **«Todo junto» | «Por coordinador (hoja/página aparte)»**, como en Coordinador
    por Localidad y Cruces (Excel: una hoja por coordinador, de la A a la Z; PDF: cada uno en su
    página, sin las columnas del coordinador y con su TOTAL); casilla **«Subtotal por líder»**
    (prendida; los de cada líder van juntos en el orden elegido, con su subtotal). La lista en pantalla
    es la de antes, solo filtrada, con «N no encontrados · de N líderes». Se dejó por fuera de la
    maqueta: la hoja «Resumen» y la lista agrupada en pantalla. Código: `utils/notFoundReport.js` (con
    su prueba) y `pages/NotFoundReport.jsx`; QA: `[rep-noenc]` en `qa/e2e/informes-uso.spec.mjs`.
24. **Entrar con el usuario vacío no cuenta para la pausa** — **Hecho, en main** («dale, hazlo
    así», 5 nov 2026). Lo encontró la QA al correrla dos veces en menos de 15 minutos: `[ent-login]`
    manda entradas sin usuario, y el «usuario vacío» juntaba 5 fallos y respondía 429 («Demasiados
    intentos») en vez de 401. Ahora, sin usuario (vacío o solo espacios), no hay cuenta que poner en
    pausa: responde el fallo de siempre y no cuenta por usuario; por conexión sí cuenta, igual que
    antes. Código: `guard` en `backend-eve/src/auth/login-attempts.service.ts`, con sus pruebas.
25. **Verificar otra campaña: en equipo, ver los repetidos, tabla de trabajo, integrar con progreso**
    — **Hecho y en main (5 nov 2026; aprobado con «dale, hazlo así, haz todo esto que hablamos»;
    subido con «súbelo a main»).** Quedó como la maqueta, con estos detalles: los atajos son 1 ✓ · 2 ⚠ · 3 ✗ ·
    4 ↩ · S saltar (con números, porque los botones son «Correcto», «No aparece», «No entra» y
    «Devolver»); «Ver los N» sale en el celular repetido (desde 2) y en la dirección repetida (desde
    3), igual que esos avisos; las verificaciones que ya estaban prendidas quedan en «Solo» con su
    equipo vacío y sus asignaciones como coordinadores fijos; «Personas específicas» tapa la pantalla
    mientras integra (sin pasos: su resultado detallado sigue igual); un resultado de integración de
    antes sale como aviso, sin tapar la pantalla; una campaña Edil puede verificarse (ve su
    «Verificación») pero no verificar a otras. `#/por-corregir` lleva a «Verificación». Código:
    `campaign-verify/verify-team.service.ts` (equipo y paquetes), `verify-origin.service.ts` (la
    campaña de origen), `campaign-ops.service.ts › startIntegration`; pantallas `VerifyTeamPanel`,
    `VerifyTeamTab`, `CampaignWorkTable`, `VerifyGroupSheet`, `RejectForm`, `IntegrationProgress`,
    `VerifyOriginPanel`. QA: `qa/escribe/e2e/38` (API), `39` (computador) y `40` (celular); cuatro
    puntos nuevos en la lista (214).
    **Ajustes pedidos por el usuario (5 nov 2026, subidos a main):** «Ver los N»
    muestra el celular y la dirección cada uno en su columna con título (salía el otro dato y parecía
    al revés); los avisos de celular y dirección repetidos usan los números de la campaña destino
    (Digitadores › Coordinadores; de fábrica 3 y 6) en vez de números fijos; sin «No está en el
    censo» (el cruce es después); ⚠ «No aparece en ningún sistema» en cada fila de la tabla, en la
    barra de varios y en «Ver los N»; la tabla usa el ancho de la pantalla (hasta 1.600 px), con
    nombres y direcciones en dos líneas. El reparto queda como está (por líder con «Solo», o un
    coordinador fijo entero): el usuario no quiere «líderes fijos». Miniatura de la foto de la
    persona (la de registro; la del volante no, es otro ejercicio) en cada fila de la tabla, en las
    tarjetas del celular y en «Ver los N»: se toca y se ve grande; sin foto dice «Sin foto»
    (`campaign-verify/verify-photos.ts`, `PersonPhotoThumb.jsx`). Lo nuevo de un líder va al
    paquete de quien lo tiene (aprobado con «dale hazlo»): antes el paquete era fijo y un afiliado
    agregado después a ese líder le salía a otro como un paquete aparte de una o dos personas. Ahora,
    mientras el paquete esté abierto (le falta por decidir) y tenga menos de 200, lo nuevo de ese
    líder (o coordinador) se le suma al final de la lista en unos 30 s (la pantalla pregunta cada
    30 s, también en «Uno por uno», sin cambiar la persona que está mirando), con el aviso «Llegó 1
    persona nueva a tu paquete…», y el menú lo cuenta. A los demás del equipo no se les reparte
    mientras tanto. Si ya lo terminó, no se le guarda: sale para el siguiente que pida. Las nuevas
    no cuentan como actividad para «a los cuántos días vuelve». Medido con 288 mil: revisar si hay
    nuevas tarda milisegundos (`verify-team.service.ts`: `topUpPacket`, `freeOf`; QA
    `qa/escribe/e2e/41` y `39`). Verificado en la rama (e2e4025, con las miniaturas): pruebas del
    servidor 811 y de pantallas 631, lint sin errores, compilación bien; QA que mira 3687 pasaron,
    0 fallaron, 17 saltadas; QA que escribe 81 pasaron, 0 fallaron (214 puntos). Propuesta original (idea del usuario, 5 nov 2026): Lo que vio el usuario:
    con una campaña grande, un verificador por coordinador es demasiado trabajo; el aviso «la misma
    dirección la tienen 9 personas más» no deja ver cuáles son; la tabla solo deja devolver; al
    integrar solo cambia el botón («Integrando…») y da miedo moverse; y la campaña destino no puede
    repartir el trabajo (solo el Super Admin, en Integrar). Hoy: `campaign_verify_assignments` es un
    verificador por coordinador de la campaña de origen; la lista del verificador trae 500 por vez;
    integrar es una sola petición (todo o nada, con respaldo antes), que sigue en el servidor aunque
    se cierre la pestaña, pero no se ve cómo va. Maqueta (9 pantallas):
    https://claude.ai/artifact/B6qwHtNXs934hW9scBwRAL (privada). Propuesta:
    - **Equipo que verifica, con reparto solo:** se escogen los verificadores y cada uno recibe su
      «paquete»: el siguiente líder con sus afiliados (los líderes muy grandes, en paquetes de 200),
      de arriba hacia abajo. Al terminar le llega el siguiente; nadie repite ni espera, y el más rápido
      hace más. Un paquete quieto 2 días (o con «Liberar») vuelve a la bolsa. Se puede seguir dando un
      coordinador a alguien en particular.
    - **La campaña destino reparte desde su panel:** con «Verificar antes de integrar» prendido, su
      Admin ve el avance, escoge el equipo y libera paquetes. El Super Admin sigue prendiéndolo y
      decidiendo cuándo integrar.
    - **«Ver los N» en cada aviso** (misma dirección, mismo celular, ya está en la destino): abre el
      grupo con su estado y quién lo decidió; desde ahí, marcar varios y devolver, «No entra» o aprobar.
    - **Tabla de trabajo:** todas las columnas; corregir en la celda (Enter guarda y baja, Esc
      cancela; la cédula no se corrige, se devuelve); ✓ ✗ ↩ en cada fila; marcar varios y aprobar,
      «No entra» o devolver. Aprobar de a varios solo los que no tienen aviso (los de aviso se miran).
      Atajos en «Uno por uno»: A aprobar, N no entra, D devolver, S saltar.
    - **Integrar con pantalla de progreso:** corre como trabajo del servidor; una pantalla con los
      pasos (respaldo, personas, coordinadores y líderes, afiliados, fotos), cuánto va y «puedes
      cerrar esta ventana: sigue en el servidor»; al volver se ve cómo va o el resumen; si falla, no
      entró nada y se puede intentar otra vez.
    - **La campaña de origen ve todo** (lo pidió el usuario el 5 nov 2026; pantallas 10 a 12 de la
      maqueta): «Por corregir» pasa a llamarse «Verificación», con el número de por corregir en el
      menú, y trae cuatro pestañas. **Resumen**: entraron, aprobados que esperan, por corregir, no
      entraron y por verificar; la última integración; una tabla por coordinador (con Excel) y por qué
      no entraron, por motivo. **Por corregir**: como hoy. **No entraron**: cada uno con su motivo y
      nota, filtros por motivo y coordinador, y Excel; si el motivo se puede corregir (la cédula no
      coincide, mal escrita, repetido, datos inventados), «Corregir y pedir revisión» con una nota, y
      vuelve a «Por verificar» marcado «La campaña pide revisarlo otra vez»; lo definitivo (fallecido,
      menor, policía o militar, cédula cancelada) solo se informa. **Entraron**: los que ya están en la
      destino (con su mismo líder, como cruce o «ya estaba») y los aprobados que esperan integrar.
      Se muestra «lo decidió «Campaña X»», no el nombre del verificador, para que nadie presione a un
      digitador de la otra campaña. Listas por páginas y Excel armado en el servidor por partes.

26. **Verificar otra campaña: devolver o «No entra» por la foto** — **Hecho, en main** (idea del
    usuario, 5 nov 2026; aprobado con «dale»). Antes el verificador veía la foto de registro pero no
    tenía cómo decir que estaba mal. No hay botones nuevos: son opciones dentro de los que ya están, en
    «Uno por uno», la tabla, el celular y «Ver los N». (1) ↩ Devolver tiene «La foto» (no se ve la
    cara, borrosa, es de otra persona o falta), sola o con otros datos. En «Por corregir» la campaña
    de origen ve la foto que tiene y «Cambiar la foto» (cámara o galería; es la misma de su ficha);
    «Guardar y mandar a verificar» no se deja tocar hasta que tenga una nueva, y el servidor también
    lo revisa («Te pidieron cambiar la foto…»). Vuelve al verificador con «Revisa la foto.». (2) ✗ No
    entra tiene «La foto es falsa o repetida» (foto de una foto, de internet, la misma cara en varias
    personas), que se puede pedir revisar; en «No entraron» se puede cambiar la foto al pedirlo. Sin
    foto no es motivo para «No entra». Cambiar la foto de alguien ya aprobado no lo devuelve a
    verificar (si la campaña sube fotos de a miles, mandaría miles otra vez a la cola). Queda para
    después, si se quiere: el aviso «La misma foto en N personas». Código: `verify-rules.ts`
    (`CAMPAIGN_RETURN_FIELDS.photo`, `REVIEWABLE_REASONS`), `coordinator-digit.rules.ts`
    (`fake_photo`), `campaign-verify.service.ts` (`correct`, `returnsList`), `verify-origin.service.ts`,
    `ReplacePersonPhoto.jsx`, `utils/campaignVerify.js` (`CAMPAIGN_REJECT_OPTIONS`). QA:
    `qa/escribe/e2e/41` (servidor), `39` (computador: poner la foto en «Por corregir») y `40` (celular).
    Verificado en la rama (2c4634f): pruebas del servidor 813 y de pantallas 633, lint sin errores,
    compilación bien; QA que mira 3691 pasaron, 0 fallaron, 17 saltadas; QA que escribe 82 pasaron,
    0 fallaron.

27. **Ordenar el menú: la verificación a la vista y «Digitadores» aparte** — **Hecho, en main**
    (idea del usuario, 5 nov 2026; maqueta https://claude.ai/artifact/QHy33tjUvzSCvawZvjGo6B, aprobada
    con «mucho mejor dale»). Antes: para prender «Verificar antes de integrar» había que entrar a
    Integrar y escoger origen y destino; no había una lista de las verificaciones que van; y «Cargas y
    exportes» mezclaba mover datos con manejar el equipo (Digitadores adentro, con «Verificar «X»» a
    tres pasos y el número de «Verificar» en Cargas). Ahora: (1) Super Admin › **Verificación**
    (pestaña propia, antes de Integrar): una tarjeta por verificación con cuánto va, por verificar,
    por corregir, no entraron, listos para entrar, verificadores, hoy y última integración; «Ver cómo
    va» (el reparto de siempre), «Integrar lo verificado (N)» (abre Integrar con las dos campañas ya
    escogidas) y «Apagar…» (con confirmación); las apagadas con «Prender otra vez». «+ Nueva
    verificación»: origen, destino y en palabras qué va a pasar; avisa si esa campaña ya la verifica
    otra. En Integrar queda una línea: «✓ Verificación prendida: pasa solo lo aprobado» o «Sin
    verificación: pasa todo…», con «Ver cómo va ›» / «Ir a Verificación ›». (2) Admin: **Cargas y
    exportes** con Excel, Manual, Fotos y Exportar; **Digitadores** opción propia del menú (Personas)
    con el número de por verificar; **Verificar «X»** opción propia en Validación, solo mientras esa
    campaña verifica a otra (si son varias, «Verificar otras campañas»). Direcciones: `#/digitadores`
    y `#/verificar-campana`; `#/cargas/digitadores` sigue llevando a Digitadores. En el computador,
    las pestañas que no caben pasan al siguiente renglón (en el celular siguen en una fila que se
    desliza). Servidor: `GET /platform/verify/list` (`VerifyTeamService.list`). Pantallas:
    `PlatformVerifications.jsx` (nuevo), `PlatformIntegrate.jsx` (`VerifyLine`), `PlatformDashboard.jsx`,
    `StaffDashboard.jsx`, `utils/navigation.js` (`labels`), `utils/hashRoute.js`, `UploadsPanel.jsx`,
    `DigitizersPanel.jsx`, `SubTabs.jsx`. QA: `33` (prender desde Verificación y saltar a Integrar),
    `39` (el admin entra por el menú; el Super Admin por Verificación), y las demás con la dirección
    nueva. Verificado en la rama (ae883da): pruebas del servidor 813 y de pantallas 636, lint sin
    errores, compilación bien; revisado con capturas (Super Admin › Verificación y el admin entrando
    por el menú); QA que mira 3708 pasaron, 0 fallaron, 17 saltadas; QA que escribe 82 pasaron, 0
    fallaron.

    **Revisado con el usuario (6 nov 2026): el menú se queda así.** «Verificar «X»» sigue en
    Validación (con varias campañas es una sola opción, «Verificar otras campañas», y adentro se
    escoge cuál; en la práctica serán unas 5). «Comparar base externa» también se queda donde está (se
    pensó quitarla del menú o pasarla a Análisis, y el usuario prefirió dejarla).

28. **Historial de digitación del coordinador: verlo y descargarlo (PDF y Excel)** — **Hecho, en main** (idea
    del usuario, 5 nov 2026; maqueta https://claude.ai/artifact/VEuH7ajUcGZkMJ9ypVYHL4, aprobada con
    «perfecto hazlo»). En la actividad del coordinador (Digitadores › Coordinadores › 📅) y en la del
    digitador (Digitadores › Equipo › 📅), arriba: «Calendario | Historial», «Ver datos personales» y
    «⬇ Descargar». **Historial**: todo lo que digitó (el coordinador, él y sus ayudantes; el digitador,
    también lo que verificó de coordinadores y de otras campañas), lo más nuevo primero, de a 50, con
    buscar por nombre o cédula, botones con cuántos hay de cada estado (o de qué hizo), «Lo digitó» y
    desde/hasta; en el computador una tabla (cuándo, persona, líder, quién lo digitó, cómo va con el
    motivo, quién lo revisó) y en el celular tarjetas. **Descargar**: de qué fechas (todo, un plazo o
    desde/hasta) y en qué formato. El Excel lo arma el servidor por partes (de a 10.000): «Por día»,
    «Todo lo que digitó» y «Plazos» (el digitador, también «Lo que verificó»). El PDF es un resumen
    que arma la pantalla con lo del calendario: totales, plazos y la tabla día por día (la lista de
    cada persona va en el Excel, para no sacar cientos de páginas). Escape en «Descargar» cierra solo
    esa ventana (antes cerraba las dos). Servidor: `digitizers/activity-history.ts`,
    `CoordinatorDigitService.historyOf/historyExcel`, `DigitizersService.historyOf/historyExcel`; rutas
    `GET /coordinator-access/:c/activity/history|export.xlsx` y `GET /digitizers/:c/activity/history|
    export.xlsx` (solo admin). Pantallas: `ActivityHistory.jsx`, `ActivityDownload.jsx`,
    `utils/activityHistory.js`, `utils/activityPdf.js`, `Sheet.jsx`. QA: `06` ([car-historial]: filtros,
    Excel y PDF), `33` (el del digitador, con lo verificado de otra campaña) y `42` (celular); punto
    nuevo en la lista (215).

29. **La cédula de un líder o coordinador que la otra campaña devolvió o dejó por fuera** — **El
    texto, hecho; cambiarla, por definir** (visto el 5 nov 2026). Ahora dice la verdad: «no se cambia
    aquí: de ella dependen sus afiliados o líderes y su usuario» (antes mandaba a Organización, que no
    tiene esa opción). En «Por corregir» y en «No entraron» la cédula de un afiliado se cambia ahí
    mismo (queda con su líder y su foto); la de un líder o coordinador hoy no se puede cambiar en EVE.
    Es raro (los líderes y coordinadores son gente conocida), pero cambiarla implica mover a sus
    afiliados o líderes, su usuario y lo demás que lo nombra. **Pendiente: el usuario lo decide a futuro**
    («no lo hagamos mejor, igual me parece innecesario por ahora», 6 nov 2026). Lo que se propuso (para
    cuando se retome, con maqueta primero; ~1 día con las dos QA): «Cambiar la cédula» de un líder o
    coordinador en la ficha (Organización › Editar) y en la verificación («Corregir la cédula» en «Por
    corregir» y «No entraron»); el servidor lo cambia todo de una vez (unas 16 tablas lo nombran: sus
    afiliados o líderes, su usuario, planillas, llamadas, pedagogía, asignaciones, historial), con código
    de seguridad y respaldo antes; si la nueva ya es de otra persona de la campaña, avisa y no sigue; en la
    ficha queda «Cédula cambiada: antes X». Por qué importa: al integrar, un afiliado aprobado solo entra
    si su líder quedó aprobado (`onlyVerified` en `verify-rules.ts`), así que un líder con la cédula mal
    deja esperando a todos sus afiliados. Mientras tanto, a mano: crear el líder con la cédula buena,
    pasarle sus afiliados uno por uno (Editar › Transferir) y borrar el malo.

30. **Preparar la presentación del sábado 7 nov 2026, 4 p. m.** — **Propuesta (por definir)**, 5 nov 2026:
    - Desde el viernes al mediodía, nada nuevo grande: solo arreglos de lo que el usuario encuentre en
      Railway, cada uno con su QA.
    - El último «súbelo a main», a más tardar el viernes en la noche: al montar, Railway reinicia, y el
      sábado no se sube nada.
    - Un guion de la demostración: qué se muestra, en qué orden, con qué usuario y en qué equipo, sobre
      la campaña de prueba ya cargada.
    - El sábado en la mañana, una revisión corta en Railway: entrar con cada rol, un informe, digitar en
      el celular y verificar.
    - **Guion de la demostración (6 nov 2026):** https://claude.ai/artifact/KaT6sPJvfaKt3kBdZFMG45
      (privado). Por las 5 facetas de cómo se mueve la campaña, como las dijo el usuario: 1. Digitación
      (cargue de información), 2. Verificación de líderes (pedagogo de líderes), 3. Verificación de
      pedagogos (pedagogo de afiliados, por rondas), 4. Día de las elecciones (los líderes suben los
      volantes y los coordinadores siguen a sus líderes), 5. Debate (el equipo revisa los volantes en
      Revisión de fotos e Informes). Para el equipo de la campaña, en palabras fáciles: cada faceta con
      qué decir, qué mostrar en vivo (usuario y equipo) y una frase para cerrar; antes de empezar y
      preguntas probables. En el iPhone, un coordinador que también es líder («Ver como»), para no
      escribir contraseñas delante de nadie.
31. **Coordinador que también es líder: «Ver como» solo con «Mis Líderes»** — **Hecho, en main**
    («dale, hazlo así», 6 nov 2026). El usuario lo vio en Railway: con solo «Digitar» le salía «Ver
    como: Coordinador | Líder» y pasaba al panel de líder (el de los volantes), y eso es de otra faceta.
    Ahora: con solo «Digitar» (y «Lo que no entró») ve solo eso; con «Mis Líderes», «Ver como» sale en
    «Mis Líderes» y también en «Digitar»; sin nada habilitado, «Todavía no tienes nada habilitado», sin
    pasar a líder. Quien solo es líder no cambia. Código: `canSwitchToLeader` en
    `utils/roleSwitch.js` (con su prueba) y `CoordinatorHome.jsx`. QA: `[coo-rol]` en
    `qa/escribe/e2e/15-dos-roles.spec.mjs` y el punto `coo-rol` de `qa/checklist.json`. Queda para
    hablar: una persona tiene un solo usuario; si sus credenciales se crearon como líder, al entrar llega
    primero a su panel de líder (el cambio a coordinador sigue arriba).
32. **Fotos en el celular: «Cámara» y «Galería» en todas** — **Hecho, en main** (lo vio el usuario en
    Android el 6 nov 2026: en «Digitar» del coordinador siempre abría la galería). Con un solo botón sin
    `capture`, Android abre solo la galería y no deja tomar la foto (el iPhone sí ofrece las dos). Se
    revisaron todas las fotos: ya tenían sus dos botones la foto propia y la del líder, la ficha, Fotos de
    personas, el volante del líder, la pedagogía de líderes y de afiliados, y «Cambiar la foto» de la
    verificación. Faltaban y quedaron con Cámara y Galería en el celular: la foto del afiliado en
    «Digitar» (ahora usa `OptionalPhotoField`, como Cargas › Manual y la planilla), la ventana «Agregar /
    Cambiar la foto» de lo enviado y de «Corregir» (`PhotoSheet` en `CoordinatorHome.jsx`), y
    «Cambiar» de `OptionalPhotoField` (en el celular vuelve a mostrar Cámara y Galería, con «Dejar la
    que está»). En el computador sigue un solo botón para escoger el archivo. Prueba nueva:
    `OptionalPhotoField.phone.test.jsx`; QA: `[coo-digitar]` revisa que «Cámara» abra la cámara.

33. **Verificar lo de los coordinadores igual que verificar otra campaña** — **Hecho, en main**
    («súbelo a main», viernes 6 nov 2026 a las 10:48 a. m., antes de la presentación). Lo
    pidió el usuario el 6 nov 2026: en Digitadores › Verificar (el digitador verificador y el Admin)
    seguía la tabla vieja. Sin el reparto automático en paquetes: cada coordinador sigue con su
    verificador, que asigna el Admin. Ahora:
    - «Uno por uno» con atajos (1 ✓ · 2 ⚠ · 3 ✗ · 4 ↩ · S saltar, cuando no se está escribiendo en un
      dato) y «Ver los N» en las alertas de grupo (el mismo celular o la misma dirección, la mitad en la
      misma dirección, cédulas seguidas).
    - «Tabla»: la misma de verificar otra campaña (`CampaignWorkTable` con un adaptador,
      `utils/verifyAdapters.js`): todas las columnas, la foto en miniatura (se pide aparte, solo la de
      las filas que se ven), corregir en la celda (Enter guarda y baja, Esc cancela, «corregido ·
      Deshacer»), ✓ ⚠ ✗ ↩ en cada fila, marcar varios y decidir (✓ y ⚠ de a varios solo a los que no
      tienen alerta), filtro por líder y tarjetas en el celular. En «Tabla» los coordinadores se
      escogen arriba, para que la tabla use todo el ancho. Con el Admin (menú lateral), la tabla va del
      ancho de la página.
    - «Ver los N» (`VerifyGroupSheet`, el mismo de otra campaña): los del mismo coordinador con ese
      dato, cómo va cada uno y quién lo decidió; se deciden o devuelven los que siguen por verificar.
    - «Deshacer» una decisión deja el registro como estaba antes de tocarlo (lo corregido en la tabla
      o al decidir, y los nombres como los escribió el coordinador). Si el coordinador vuelve a escribir
      un dato, ese ya no se «deshace».
    Servidor (`coordinator-digit.service.ts`): `POST /coordinator-verify/decide`, `drafts/:id/fix` y
    `unfix`, `GET group` y `photos`; la columna nueva `verifierFixes` en `digitizer_drafts` (se crea sola).
    Se quitó la tabla vieja (`VerifyTable.jsx`). QA: `[car-verificar]` usa la tabla nueva (corregir en
    la celda, «Deshacer» y la tecla 1) y `[car-verificar-tabla]` nueva (tarjeta con foto en el celular,
    ✓ de a varios sin los de alerta, «Ver los 4» con ✗ y «Ver los 3» de cédulas seguidas con ↩).

34. **Transporte del día de elecciones: carros por coordinador, inventario de confianza y entregas** —
    **Hecho, en main (10 nov 2026, «me avisas cuando termines y subes a main»)**: decidido con
    el usuario el 8 nov 2026, corregido el 10 nov (cambió el modelo: ya no se reparte por líder) y aprobado
    ese día («dale, hazlo así»). Maqueta con 13 pantallas: https://claude.ai/artifact/KGffmXsDSG8mtP8RtNy67C
    (privada). Decisiones grandes en los ADR 0002 a 0005 (`docs/adr/`, aceptados). La primera página
    (https://claude.ai/artifact/AGQkgDcTvmnJbvyDiMZkyW) quedó vieja en el reparto por líder y en los
    ayudantes. Hoy «Transporte» es solo el piloto que mide la distancia al puesto. El modelo de la
    empresa no cambia: un volante de papel (líder, placa, conductor), 2 por entrega, uno para el
    conductor y otro para el líder, que se lo da al conductor al final para que cobre. **La empresa
    reparte todos los carros**, los suyos y los de confianza.
    - **Puntos de toda la plataforma**: los crea el Super Admin, con tiempo (`public`, como los puestos
      de votación). El admin escoge los de su campaña y pone en cada uno la hora límite y el encargado.
      Dos campañas en el mismo punto no ven lo de la otra.
    - **Carros por coordinador, los define la campaña**: el admin le da a cada coordinador un **número
      fijo** (si le dan 3, son 3) y su punto; si hace falta, lo reparte en dos puntos (8 en uno y 4 en
      otro). El coordinador lo ve y no lo cambia. El total de cada punto es la suma de sus coordinadores
      (3 de a 10 = 30). **No se reparte por líder**: el día, cualquier líder de ese coordinador puede
      llevarse uno hasta completar su número (de 70 líderes vienen 10, porque así lo planeó él).
    - **Carros de confianza = inventario**: los anotan los coordinadores en su panel (placa, conductor,
      celular) y **cuentan dentro de su número** (Jorge tiene 10 y anotó 3: la empresa pone 7); no
      pasan de su número. Una placa va una sola vez en la campaña (si dos coordinadores la anotan, el
      admin decide). El admin pone la **fecha de cierre** de la lista; después la descarga en Excel
      para la empresa (el total de cada punto y los carros de confianza) y, si cambia algo después,
      EVE le recuerda mandarla otra vez.
    - **Carros de la empresa: no se sabe nada antes**; se anotan en el punto ese día.
    - **Encargado de punto, rol nuevo**: un usuario por punto, abierto en varios celulares a la vez. La
      primera vez, cada celular pregunta «¿Quién usa este celular?»; así cada entrega queda con quién la
      hizo, sin crear cuentas ese día. Solo ve su punto. Propuesta: sirve desde 3 días antes para
      practicar (lo de práctica no cuenta) hasta la medianoche del día de elecciones.
    - **Entregar un carro, en segundos**: el líder (por nombre o cédula; solo salen los de los
      coordinadores del punto, con «le quedan N de 10»), la placa (si es de confianza, EVE la reconoce y
      pone el conductor) y **una sola foto, normalmente del carro**; conductor y celular, opcionales. Si
      el carro llega antes que el líder: «Llegó un carro, todavía sin líder», y queda esperando. Si el
      coordinador ya completó su número, EVE avisa; si se entrega igual, queda con nota y marcado «de
      más». Los volantes se llenan como siempre.
    - **«Necesito más carros»**: el encargado dice cuántos y de qué coordinador (opcional) y una nota.
      Al admin le llega al instante y como notificación, y puede responder («Van 5 en camino»). El botón
      verde **«Ya se solucionó»** cierra el aviso. Llega al instante con la app abierta (eventos del
      servidor y `LISTEN/NOTIFY` entre servidores) y como notificación con el celular bloqueado (Web
      Push).
    - **El día, el admin en vivo**: por punto, cuántos deben salir, entregados, esperando líder, sin
      llegar y el estado (pidió carros, sin entregas hace un rato, solucionado); el detalle por
      coordinador, las entregas con su foto y a quién llamar.
    - Sin señal: el celular guarda el punto, los líderes de sus coordinadores y lo anotado (con las
      fotos), y lo sube después sin repetirse.
    - Salió con la aclaración del 10 nov: el reparto por líder, confirmar «Va / No va» cada carro de
      confianza, «pedir más cupo», la planilla de papel y la pantalla del líder.
    - **Cómo quedó programado (10 nov 2026):**
      - Super Admin › «Puntos de transporte»: crear (con mapa), corregir, desactivar; no repite nombre en
        la ciudad. Admin › Transporte con el día de elecciones arriba y 5 pestañas: Puntos (totales, «Para
        revisar», encargado, hora límite y el usuario del punto con su contraseña), Carros por
        coordinador (número fijo, uno o varios puntos, pregunta al bajar), Carros de confianza (fecha de
        cierre, placas repetidas, Excel para la empresa con 3 hojas), El día (en vivo, avisos, responder,
        detalle con fotos) y Distancia al puesto (la de antes; escondida en modo cliente). El Visor lo
        mira sin cambiar nada (sin la contraseña del punto). En el celular, Puntos y El día van en tarjetas.
      - Coordinador › Transporte (sale si tiene carros, aunque tenga «Mis Líderes» apagado): su número,
        su punto, su hora y sus carros de confianza (anotar, corregir, quitar hasta el cierre).
      - Encargado de punto (rol `encargado_punto`): solo rutas de su punto; «¿Quién usa este celular?»;
        entregar (líder de la lista guardada en el celular, placa, foto obligatoria; reconoce la de
        confianza y avisa si la placa ya se entregó hoy), carro sin líder, «de más» con pregunta,
        «Corregir» en los primeros 30 min, «Necesito más carros», respuesta del admin y «Ya se
        solucionó». Todo pasa por una fila en el celular (IndexedDB, con la foto) y sube solo.
      - Avisos al instante con eventos del servidor + `LISTEN/NOTIFY` (probado entre dos servidores) y Web
        Push (claves VAPID en Railway: ver `docs/por-checar-al-montar.md`).
    - **No va (decidido con el usuario el 10 nov 2026):** el cierre y el cobro (volantes devueltos, cuadre
      con la cuenta de la empresa). Eso lo maneja la empresa externa; EVE se queda en la planeación y el día.
    - Pregunta abierta: ¿el Supervisor ve Transporte (hoy no)?
    - **Gráfica de cómo funciona hoy** (21 nov 2026, pedida por el usuario): quién hace qué de principio a fin, la
      entrega de un carro en el punto y «Necesito más carros», sacada del código:
      https://claude.ai/artifact/FitLdQkXYwDB2d3yVne6rV (privada).
    - **Flujo para probar, al día** (28 nov 2026, pedido por el usuario: «hazme un flujo bien explicado como está hecho
      transporte hoy en la app, para probar… con los actores, por día, la línea de tiempo, un ejemplo»): sacado del
      código de main, ya con los carros recomendados (punto 65) y los arreglos de los avisos (n.º 45 a 47). Tiene los 7
      actores, la línea de tiempo de las semanas antes al cierre del día, una mañana de ejemplo en un punto (con los
      contadores después de cada paso) y 24 pasos para probar con lo que debe pasar:
      https://claude.ai/artifact/1xoE5161JesfDs5dmWoNYQ (privada).
    - **Aclaración del usuario (19 nov 2026), propuesta sin aprobar:** «Los carros recomendados que crea el
      coordinador pueden ir a cualquier líder, indiferentemente quien lo crea; no van al mismo coordinador; entonces un
      coordinador puede crear los carros que quiera» (el mensaje llegó cortado). Hoy el día ya funciona así: la placa de
      confianza se reconoce en cualquier punto y la entrega cuenta para el coordinador del líder que se la lleva. Lo que
      choca es la planeación: no deja anotar más que su número («Ya anotaste tus N carros…»), sin carros no deja anotar,
      y los de confianza se restan del número de quien los anotó, en su punto («tiene 10, anotó 3: la empresa pone
      7»). Propuesta: sin tope por coordinador; cada carro de confianza con el punto donde va a llegar (por defecto el
      del coordinador) y se resta de lo que pone la empresa en ese punto, no del número del coordinador; la placa una
      sola vez en la campaña (si otro ya la anotó, se dice quién); corregir o quitar solo quien lo anotó (y el admin).
      Preguntas al usuario: ¿restan de lo que pone la empresa (por punto) o la empresa manda todos y los de confianza
      son de más? ¿Puede anotar un coordinador sin carros asignados?
      - **Respuestas del usuario (19 nov 2026):** «El punto no lo define el coordinador, lo define la empresa, al
        momento de registrarlo»; «los carros recomendados están en la misma pool de carros de la empresa, la empresa lo
        maneja»; un coordinador sin carros asignados **sí** puede anotar. **Propuesta ajustada (falta el «dale»):** los
        de confianza son una lista de toda la campaña que se le pasa a la empresa; no tienen punto ni se restan del
        número de nadie; el punto se sabe el día, cuando el encargado registra el carro (como ya funciona). Sin tope por
        coordinador; Transporte le sale a todo coordinador mientras la lista esté abierta (sin carros: solo sus carros
        de confianza); la placa una sola vez en la campaña («Esa placa ya está en la lista de la campaña»); se quitan
        «de confianza / la empresa pone» por coordinador y por punto, y la pregunta al bajarle el número a un
        coordinador; arriba, el total de la campaña («se necesitan 300 · 45 de confianza en la lista»); el Excel con
        Puntos (lo que debe salir de cada uno), Por coordinador y Carros de confianza (con quién lo recomendó).
      - **Aclaración del usuario (22 nov 2026):** «cualquiera puede meter carros de confianza, o sea el coordinador
        obvio si le habilitamos la opción, ya que los maneja la empresa; nosotros solo recomendamos gente para que pueda
        trabajar con la empresa». **Propuesta (falta el «dale»):** lo de arriba, más: se llaman **«Carros
        recomendados»**; el Admin decide **quién puede recomendar** en la pestaña («Todos los coordinadores» o «Solo los
        que escojas», con buscador y casillas), sin importar si el coordinador tiene carros; sin tope; se quita todo
        lo de «cuentan dentro de su número». El día, el punto sigue reconociendo la placa («Recomendado por …»).
        Preguntas: ¿quién habilita (todos o uno por uno)? ¿La empresa necesita la cédula del conductor? Primero la
        maqueta.
        - **Respuesta (22 nov 2026):** «sí, la cédula también». Maqueta con 7 pantallas (resumen, coordinador,
          recomendar, el día en el punto, Admin, escoger quién recomienda y el Excel), con las dos formas de habilitar
          («Todos» o «Solo los que escojas»), el Admin también agrega («La campaña») y los ya anotados quedan con «Falta
          la cédula»: https://claude.ai/artifact/4MrcAaY8G2Dge1FNeJ9rTZ (privada). **«dale» (22 nov 2026): hecho,
          ver el punto 65 y el ADR 0017.**

35. **Costos de los servicios y CloudFront** — **Propuesta** (7 nov 2026; el usuario decide después de
    la presentación; no toca la app). Calculado para 6 campañas que llegan poco a poco a 200 mil
    personas y 300 mil fotos en 10 meses, ~100 personas en línea a diario (o 300) y un día grande de
    ~1.000, sin Google Maps (solo lo gratis). Servicios: Railway (servidor y base), Vercel Pro (las
    pantallas, US$20 al mes por persona que publica; el gratis no permite uso comercial) y Amazon S3
    (fotos y respaldos). Con 100 diarias: ~$132.000 el primer mes, ~$239.000 el último, ~$1,79
    millones en 10 meses (~$2,14 millones con un 20 % de colchón por banco e IVA), con la TRM de
    $3.240. Railway es lo que más pesa (cobra cada minuto de procesador y memoria); el día grande suma
    poco (~$9.000). Fotos: ~20 peticiones por persona por hora (18 miniaturas y 2 grandes); con 100
    diarias ~600 mil peticiones y ~30 GB al mes; con 300 diarias ~1,8–2 millones y ~89–98 GB, justo en
    el límite gratis de S3 (100 GB al mes). Excel con fórmulas (promedio, mes a mes, detalle,
    peticiones de fotos y supuestos con fuentes): se le entregó al usuario, no está en el repositorio.
    Recomendación:
    - Quedarse con Railway, Vercel y Amazon (un servidor propio ahorra poco y hay que administrarlo).
    - **CloudFront por uso** (no el plan fijo) delante de las fotos, antes de los meses fuertes: trae
      gratis 10 millones de peticiones y 1 TB al mes; con 300 diarias cuesta ~$700 al mes (lo que va a
      S3). El fijo «Gratis» se queda corto (~1 millón de peticiones) y el «Pro» son US$15 fijos; solo
      conviene con unas 10 veces más tráfico. Hay que crearlo en Amazon y cambiar la firma de los
      enlaces de las fotos (`photoViewUrl` en `backend-eve/src/storage/photo-storage.ts`), con su QA
      (ver `docs/por-checar-al-montar.md`, CloudFront). **Programado el 7 dic 2026 en una rama: punto 89.**
    - Alarmas de gasto: AWS Budgets (aviso en US$10 al mes), límite y alerta de consumo en Railway, tope
      de ~300 direcciones al día en Google Cloud.
    - Medir el uso real en Railway › Usage y hacer la prueba de carga en un ambiente aparte (punto 5)
      con 300 a diario y 1.000 de golpe, antes de agosto.
    - El día grande: una segunda copia del servidor 2 o 3 días y revisar `max_connections`.
    - Versionado de las fotos en S3 con regla de 90 días.
    - Presupuesto: reservar ~$300.000 al mes (con colchón) para 300 diarias.
    - **Actualizado el 20 nov 2026** (pedido del usuario: 10 meses, enero a octubre de 2027, a máxima
      capacidad desde el primer mes, 300 mil fotos, 300 mil registros, 300 conectadas al día y ~1.000 el día
      de elecciones; 6 horas de uso por persona; servidor 2 vCPU/2 GB y base 4 vCPU/4 GB al 25 % de uso
      promedio; CloudFront; sin Google pagado; TRM $3.240; IVA 19 %, banco 3 % e imprevistos 10 %):
      **~$436.000 al mes esperado** (~US$135), enero ~$492.000 por el dominio y octubre ~$460.000 por el día
      de elecciones y la segunda copia del servidor; ~$4,36 millones en 10 meses. **Techo** (todo lo asignado
      usado las 24 horas): ~$932.000 al mes. Railway es el 75 % y Vercel el 20 %; las fotos con CloudFront
      quedan dentro de lo gratis. Google pagado para toda la campaña, si se activa: ~US$3.900 una vez (con
      impuestos). Excel con fórmulas y supuestos editables: se le entregó al usuario, no está en el repositorio.
    Orden propuesto: alarmas y medición; después CloudFront y el versionado; en agosto, lo del día grande.
    - **Actualizado el 25 nov 2026, progresivo** (pedido del usuario: «una simulación real desde enero a octubre
      progresivo… 300 mil afiliados, 300 mil fotos… cuenta abrir la foto, cerrar… Vercel el plan de 20 dólares, Railway
      el plan de 20 dólares… cuánto me podría gastar cada mes realista, algo fácil de entender… genérame un Excel»).
      La gente y las fotos entran poco a poco (5 % de los afiliados en enero → 100 % en octubre; 40 personas
      conectadas al día en enero → 300 desde agosto; 1.000 el día de elecciones), 6 horas de uso por persona, 26 días
      al mes. Railway cobra lo que de verdad se usa (procesador y memoria por minuto), no lo asignado: memoria y
      procesador sacados de lo medido (la base grande ocupa ~1,5 KB por afiliado; el servidor llegó a ~0,9 GB con 750 a
      la vez). Fotos: 20 miniaturas y 3 fotos abiertas por hora de uso, más 5 miniaturas y 2 aperturas por cada foto
      nueva (revisión y verificación); cerrar una foto no hace ninguna petición. **Resultado:** ~$177.000 a
      ~$278.000 al mes (US$40 a US$64), ~$2,21 millones en los 10 meses; si el uso se duplica, hasta ~$494.000 en
      octubre (~$3,46 millones en total). Railway pasa de los US$20 del plan desde abril (US$41 en octubre); Vercel,
      US$20 fijos; Amazon, US$0,2 a US$3 (en octubre las fotos vistas, ~94 GB, quedan justo debajo de los 100 GB
      gratis). Más bajo que el del 20 nov porque aquel suponía todo a capacidad completa desde enero y pagar el 25 %
      de máquinas grandes todo el mes. Precios publicados a mediados de 2026 (desde la sesión no se pudieron abrir las
      páginas de precios: confirmarlos). Excel con fórmulas y supuestos editables: se le entregó al usuario, no está en
      el repositorio.
    - **Con Google Maps (25 nov 2026, «agrega 80 mil consultas de google maps»):** 80.000 consultas en la campaña, la
      mitad para ubicar direcciones y la mitad para medir caminos a pie, de julio a octubre (15 %, 25 %, 35 %, 25 %).
      Cada mes trae 10.000 gratis de cada una y después US$5 por cada 1.000 (lo mismo que lleva EVE en
      `google-maps.rules.ts`). Solo septiembre pasa de lo gratis (~US$40, ~$175.000 con impuestos): total ~$2,39 millones
      en los 10 meses (~$3,64 millones si el uso se duplica). Repartidas en más meses, cabrían todas en lo gratis.
    - **Presupuesto de $500.000 a $600.000 al mes (30 nov 2026)** (pedido del usuario sobre el Excel del 25 nov: «este me
      gustó, necesito que lo ajustes los precios como a 500k a 600k»). Mismo Excel y mismas fórmulas; los precios de
      Railway, Vercel, Amazon y Google no se tocaron (son los publicados). Cambios: (1) las 80.000 consultas de Google
      repartidas por igual de julio a octubre (20.000 al mes: todas caben en lo gratis, y EVE con «solo lo gratis» no pasa
      de ahí); (2) una **reserva fija de $320.000 al mes** (colchón, celda azul nueva en «Supuestos»: más gente o fotos de
      lo previsto, agrandar el servidor, un ambiente de pruebas o el dólar más caro); (3) columna nueva «Presupuesto al
      mes» en «Resumen» y sección «Presupuesto» en «Cálculo», con la fila «Lo que sobra aunque el uso se duplique»; la
      gráfica muestra el costo esperado y el presupuesto. **Resultado:** costo esperado ~$177.000 a ~$278.000 al mes
      (~$2,21 millones en 10 meses); **presupuesto ~$497.000 a ~$598.000 al mes** (enero ~$561.000 por el dominio;
      ~$5,41 millones en 10 meses, ~$541.000 de promedio), y alcanza cada mes aunque el uso se duplique (sobran de
      ~$104.000 en octubre a ~$291.000 en enero). Se le entregó al usuario («EVE-costos-2027-ajustado.xlsx»), no está en
      el repositorio.

36. **«Mi libreta» del Visor: notas, reuniones y contactos** — **Notas y Reuniones: hechas, en main** (8 nov 2026; en main el 9 nov; ADR 0006). **Contactos y «Del Visor»: hechos, en main** (10 nov 2026; con envío en bloque; ADR 0009; ver «Contactos» más abajo). **Lo que ve el Admin: hecho, en main** (9 nov 2026; ADR 0007; ajustes del 10 nov, en main). Feedback del jefe
    después de la presentación; primero los diseños, después el código con «dale»). Solo para el
    **Visor** (lo usa el jefe o su asistente con el mismo usuario); el Visor sigue sin cambiar los datos
    de la campaña. Una sección nueva con tres pestañas:
    - **Notas**: «📝 Anotar» en la ficha de un líder, coordinador o afiliado (lo que le dijeron), con
      «Recordármelo el…» opcional («Para hoy»); en la ficha, «Mis notas». **Privadas** de quien las escribe.
    - **Reuniones**: nombre, lugar, fecha; pasar lista (buscar y marcar presentes, o «Traer a los líderes
      de…» un coordinador); quien no está en EVE se anota ahí y queda en Contactos; fotos de la reunión;
      registro con Excel o PDF; en la ficha de cada persona, a cuáles reuniones asistió. Que sirva sin señal.
    - **Contactos**: foto con la persona, nombre, celular, cédula si la tiene, dónde la conoció y una nota;
      avisa si ya está en la base. «Pasar a afiliado» (con cédula y líder) **lo aprueba el admin** (se
      aplican las reglas de siempre: repetidos, cruces, censo). Sin la casilla de autorización de datos
      (decisión del usuario: la campaña ya tiene los permisos).
    Orden: primero Notas y Reuniones; después Contactos con «Pasar a afiliado».
    **Diseños** (8 nov 2026, esperando el visto bueno del usuario): lienzo «Mi libreta del Visor»,
    https://claude.ai/artifact/3TGD93Vp7kieaJsDaro8hV — 9 pantallas: Mi libreta en el celular («Para hoy»,
    pestañas y notas), ficha con «Anotar», «Mis notas» y reuniones a las que asistió, ventana para anotar con
    «¿Te lo recuerdo?», nueva reunión («Traer a los líderes de un coordinador» o empezar vacía), pasar lista
    (se puede tocar: marcar, Faltan/Llegaron, buscar, sin señal, fotos), reuniones en el computador (tabla,
    detalle, Excel y PDF), nuevo contacto (aviso si la cédula ya está en EVE), contactos con «Pasar a
    afiliado» y, para el Admin, una opción nueva **«Del Visor»** en Personas (con el número pendiente) para
    agregar o no agregar con motivo. Los nombres de los diseños son de ejemplo.
    **Ajustes** (8 nov 2026, el usuario dijo «dale, cambia los diseños así»; ya están en el lienzo, con
    una pantalla más: el Inicio del Admin con el aviso en Pendientes. Falta el visto bueno para programar):
    - Reuniones de **varios coordinadores y líderes**: la lista se arma juntando grupos (coordinadores,
      uno, varios o todos; los líderes de uno o varios coordinadores; personas sueltas de EVE; copiar la
      lista de otra reunión) y dice cuántos de cada uno. Al pasar lista, cada fila dice si es coordinador
      o líder y de quién; filtro por coordinador con su propio conteo. El Excel lleva rol y coordinador.
    - Admin: **sin opción fija en el menú**. «Del Visor» sale en Validación solo mientras hay algo por
      revisar, con el número (como «Verificación»), más un aviso en su Inicio; al terminar desaparece.
      Lo agregado queda como cualquier afiliado (en su ficha: «Lo mandó el Visor»).
    **Cómo quedó (Notas y Reuniones, en main):**
    - Servidor: módulo `backend-eve/src/notebook/` (tablas de la campaña `notebook_notes`, `meetings`,
      `meeting_attendees`, `meeting_guests`, `meeting_photos`, sin llaves foráneas: si se borra una persona
      la libreta queda con el nombre de ese día). Todo va por `ownerUserId`: cada usuario ve solo lo suyo.
      Las 21 rutas `/notebook/...` llevan `@Roles('viewer')` una por una (el RolesGuard no lee el de la
      clase); el Admin y el Supervisor reciben «no permitido». La lista de una reunión se arma por grupos y
      se guarda con lo que decía ese día (nombre, celular, rol, «48 afiliados», su coordinador); hasta 5.000
      personas por reunión. Las marcas llegan en lote y gana la más nueva (`markedAt`), así lo guardado sin
      señal no pisa algo más reciente. Los de fuera de EVE entran una sola vez (`clientId`). Fotos en
      `c<campaña>/libreta/reunion-<id>/`, hasta 30 por reunión. Borrar una nota o reunión no hace respaldo
      completo antes (es del usuario; las copias de cada noche las incluyen).
    - Pantallas: «Mi libreta» (`#/libreta`) debajo de Inicio, solo Visor: «Para hoy» (recordatorios de hoy o
      atrasados con «✓ Listo» y las reuniones de hoy con «Pasar lista»), pestañas Notas y Reuniones
      (`?ver=`), ventana «Anotar» (también desde la ficha, con «Mis notas» y a cuáles reuniones fue o no
      llegó), Nueva reunión por grupos (`?reunion=nueva`, con el conteo del servidor antes de crear) y Pasar
      lista (`?reunion=<id>`): por coordinador, Faltan/Llegaron, buscar, «+ De EVE», los de fuera, fotos,
      Excel y PDF (se arman en el equipo). En el computador, Reuniones es una tabla con el detalle al lado.
    - Sin señal: la lista de las 3 últimas reuniones abiertas queda en el equipo; lo marcado y los de fuera
      quedan en `eve:libreta:porSubir:<campaña>:<usuario>` y se suben solos al volver la señal o al abrir EVE
      (`utils/notebookSync.js`). El aviso de arriba dice que lo marcado queda en el equipo.
    - Contactos y «Pasar a afiliado» (con «Del Visor» del Admin): hechos el 10 nov (ver «Contactos» abajo).
    **Mejoras (9 nov 2026): hechas, en main** (aprobadas con «dale, hazlo así»; ver «Cómo quedaron las
    mejoras» más abajo).
    El usuario pidió revisar la libreta a gran escala y como experto en UX/UI. Maqueta (lienzo, 9
    pantallas): https://claude.ai/artifact/4dLVLkRJGgkckUSeF1UuMz (privada).
    - Revisado:
      - Bien: Notas y Reuniones van de a 30 desde el servidor; una reunión aguanta 5.000 y se pasa
        lista sin señal.
      - Fotos: sí se optimizan (en el celular: foto de 1280 px ~400 KB y miniatura de 320 px ~40 KB;
        listas y ficha usan la miniatura).
      - Débil: la ficha trae todo de una vez (hasta 200 notas y 100 reuniones); no hay filtros; las
        fotos de reunión solo se suben con señal.
    - **Agregar a la lista** de una reunión ya creada: «+ Agregar a la lista», con las mismas opciones
      de Nueva reunión (líderes de…, coordinadores, una persona, copiar otra reunión, alguien de
      fuera). Dice antes cuántos entran y cuántos ya estaban, no toca lo marcado y suma los grupos. Más
      «Quitar este grupo» (solo los que no han llegado). Necesita señal.
      Ajuste del usuario (9 nov):
      - Pasar lista se queda con el chulito de hoy: se toca la fila y el círculo se pone verde.
      - Lo que se busca es agregar gente estando dentro de la reunión marcando, igual que al crearla.
        Por eso «+ Agregar» va donde hoy está «+ De EVE», con estas opciones:
        - Una persona de EVE (puede entrar ya con chulito);
        - Líderes de uno o varios coordinadores (con sus coordinadores, si se quiere);
        - Coordinadores: «Todos los coordinadores» o escogerlos con casillas; los que ya están salen
          «Ya está»;
        - Copiar otra reunión;
        - Alguien que no está en EVE.
    - **Filtros** con su número en cada botón, en el servidor:
      - Notas: Por recordar, Atrasadas, Hechas, Sin recordatorio; sobre quién (rol); la gente de un
        coordinador; cuándo se anotó; orden; «Ver por persona».
      - Reuniones: Próximas, Hoy, Pasadas, Sin terminar; con un coordinador; asistencia baja; con o
        sin fotos; lugar; desde–hasta; resumen («12 reuniones · 68 % llegó»).
    - **La ficha** (solo el Visor dueño):
      - «Fue a 14 de 20 · 70 %»;
      - una tira con las últimas 12 reuniones (fue, no llegó, próxima);
      - última y próxima, y las 3 más recientes;
      - «Ver las 20 reuniones» con filtros;
      - «Fotos de sus reuniones», plegado, de a 30 y agrupado por reunión, con el visor de fotos;
      - en el coordinador, «Sus líderes en tus reuniones»: cuántos nunca han ido, faltan mucho o son
        los más cumplidos;
      - Mis notas: primero lo pendiente, las 3 últimas y «Ver las N».
      - En el servidor, en partes: resumen, reuniones paginadas, fotos firmadas solo de la página que
        se ve, y asistencia de los líderes en una sola consulta.
    - **Fotos de reunión sin señal**: quedan comprimidas en el celular y suben solas («Por subir · 3»);
      las miniaturas cargan al verse.
    - Orden propuesto: 1) agregar a la lista y la ficha (~3–4 días); 2) filtros (~2–3); 3) fotos sin
      señal (~1–2). Contactos sigue pendiente como estaba.
    - Pedido del usuario mientras se hacía (9 nov): **la cara de cada persona al pasar lista**, pequeña,
      para no tener que preguntar el nombre.
    **Cómo quedaron las mejoras (9 nov 2026, en main):**
    - **Pasar lista**: el chulito de siempre; en cada fila, la cara pequeña de la persona (sin foto, sus
      iniciales; los coordinadores con borde azul). El servidor da las caras de las filas que se ven, de
      a 100 (`POST /notebook/faces`); sin señal salen las iniciales (`hooks/useNotebookFaces.js`,
      `pages/NotebookFace.jsx`).
    - **«+ Agregar»** (donde estaba «+ De EVE»; `pages/MeetingAddSheet.jsx`):
      - una persona de EVE (entra con chulito) o alguien que no está en EVE (sirve sin señal);
      - o grupos, con el mismo armado de Nueva reunión (`pages/MeetingGroupsPicker.jsx`, que ahora usan
        las dos): líderes de uno o varios coordinadores, coordinadores (todos o algunos; los que ya
        están salen «Ya está»), copiar otra reunión;
      - antes de agregar dice cuántos entran y cuántos ya estaban
        (`POST /notebook/meetings/:id/add-groups/preview`); al agregar no toca los chulitos, los nuevos
        salen en su grupo (un coordinador o líder cuyo grupo ya está en la reunión entra en ese grupo),
        con «N nuevos» y «Quitar este grupo», que quita solo a los que no han llegado
        (`DELETE /notebook/meetings/:id/groups/:cedula`). La reunión guarda lo agregado en
        `groups.added`. En el computador, el detalle tiene «+ Agregar a la lista» (`?agregar=1`).
    - **La ficha** (`PersonNotebookSection.jsx` y sus partes, en `GET /notebook/person/:cedula/...`):
      `summary` (notas: pendientes y 3 últimas; reuniones: fue a X de Y, la tira de las últimas 12, la
      última, la próxima y las 3 recientes; cuántas fotos; si es coordinador, sus líderes), `meetings`
      (Todas · Fue · No llegó · Próximas, de a 20, con las fotos de cada una), `photos` (de las reuniones
      a las que fue, de a 30, firmadas solo las de la página, con el visor de fotos), `leaders` («Sus
      líderes en tus reuniones»: Todos · Nunca han ido · Faltan mucho · Más cumplidos, de a 30, con la
      cara; cuenta las reuniones que ya pasaron donde el líder estaba en la lista) y `notes` («Ver las N
      notas», con buscador). Una reunión de hoy en la que no ha llegado cuenta como próxima, no como
      «no llegó».
    - **Filtros** (`pages/NotebookFilters.jsx`, `hooks/useQueryFilters.js`): quedan en la dirección
      (?estado=, ?sobre=, ?de=, ?anotada=, ?cuando=, ?con=, ?asistencia=, ?fotos=, ?lugar=…); en el
      celular en la ventana «Filtros» y en el computador a la vista. Notas: Todas · Por recordar ·
      Atrasadas · Hechas · Sin recordatorio, sobre quién, la gente de un coordinador, cuándo se anotó,
      orden y «Por persona» (`GET /notebook/notes/by-person`). Reuniones: Todas · Próximas · Hoy ·
      Pasadas · Sin terminar, con un coordinador, asistencia baja, fotos, lugar (los 12 más usados),
      fechas, y el resumen de lo filtrado; cada reunión con su marca (Próxima, Hoy, Sin terminar).
    - **Fotos de reunión sin señal** (`utils/meetingPhotoQueue.js`, IndexedDB): la foto ya achicada
      queda en el equipo con borde naranja y «Por subir · N», y se sube sola al volver la señal, cada 20
      s o al abrir EVE (`flushMeetingPhotos` en `utils/notebookSync.js`). Las miniaturas cargan al verse.
    **Arreglo hecho** (9 nov 2026, «dale, hazlo así»; en main): en la app instalada, en Notas, pasar de «Lista»
    a «Por persona» (o al revés) sacaba «No se pudo abrir esta pantalla» aunque hubiera internet; con
    «Volver a intentar» sí abría. Causa: mientras llegan las filas de la vista nueva, la pantalla dibuja las
    de la vista anterior con el dibujo de la nueva y una fecha vacía rompe `shortDate`. Arreglo: las filas
    recuerdan de qué ruta son y no se dibujan hasta que lleguen las de la vista escogida
    (`hooks/usePagedList.js`, ahora común a la libreta del Visor y a la del Admin), y una fecha mala sale
    vacía en vez de romper la pantalla (`shortDate`, `dayLabel`, `timeLabel`, `meetingWhen`,
    `meetingBadge`). Prueba `[lib-vista]` (red lenta, cambiar de vista varias veces).
    **Lo que ve el Admin: hecho, en main** (9 nov 2026, «dale, hazlo así»; ADR 0007; diseño en la
    sección 4 del lienzo https://claude.ai/artifact/3TGD93Vp7kieaJsDaro8hV). El usuario pidió que el Admin
    vea las reuniones y que las notas sean privadas: solo «Notas N» y, para leerlas, el código de seguridad.
    - «Libreta del Visor» en Campo del menú del Admin, con «De: <Visor>» si hay varios. Pestañas
      «Reuniones · N» y «🔒 Notas · N».
    - Reuniones: tabla con fecha, reunión, lugar, cuántos llegaron y fotos; al lado el detalle (llegaron, no
      llegaron, no están en EVE, por coordinador), Excel, PDF y «Ver la lista». **Solo para mirar**: marcar,
      agregar y borrar sigue siendo del Visor.
    - Notas: solo cuántas hay («14 notas · 3 por recordar · la última, hoy») y «Quién las ha abierto». «Ver
      las notas» pide el **código de seguridad de la campaña** (el mismo de los borrados, lo revisa el
      servidor). Quedan abiertas **15 minutos**, solo para leer (sin anotar, editar ni borrar), con «Cerrar
      ahora». 5 códigos malos: espera de 15 minutos, como al entrar.
    - Ficha de una persona (Admin): «Reuniones del Visor» (a cuántas fue, la tira, la última y la próxima) y
      «El Visor tiene 2 notas de esta persona · Ver con el código».
    - El Visor se entera: en Mi libreta, «El Admin abrió tus notas · hoy 3:10 p. m.» con «Entendido», y
      «Quién vio mis notas» con todas las veces. El texto de arriba cambia a «El Admin ve tus reuniones. De
      tus notas solo ve cuántas: para leerlas necesita el código de seguridad, y tú te enteras». En la
      ficha, «🔒 Solo las ves tú» pasa a «🔒 Privadas».
    **Ajustes del 10 nov (en main; el usuario: «eso que le avise al visor no es necesario», «eso de 15
    minutos creo que es mejor quitarlo», filtros en las dos pestañas y las fotos de reuniones en la ficha):**
    - El Visor **no ve nada** de quién abrió sus notas: sin aviso, sin «Quién vio mis notas» y sin texto
      del Admin (arriba de Mi libreta: «Tus notas, reuniones y recordatorios.»; en la ficha «🔒 Privadas»).
    - Sin los 15 minutos: con el código quedan abiertas **en esa sesión** (ese equipo) hasta «Cerrar las
      notas» o cerrar sesión (a más tardar las 8 horas del pase); al volver a entrar se pide otra vez.
    - **Filtros** de «Mi libreta» también en el Admin, en Reuniones y en Notas abiertas.
    - **Fotos**: en la ficha, «📷 Fotos» trae el grupo «Reuniones a las que fue» (Admin y Visor).
    **Cómo quedó (lo del Admin):**
    - Servidor: `backend-eve/src/notebook/notebook-admin.{service,controller}.ts`, rutas `/notebook-admin/*`
      solo Admin (`@Roles('admin')` en cada una) y solo leer: `visors`, `pick` (buscar coordinador para
      los filtros), `person/:cedula/photos` (fotos de reuniones de cualquier Visor, de a 24),
      `:visor/meetings`, `:visor/meetings/:id`, `:visor/notes/status`, `:visor/notes/open` (con
      `specialCode`), `:visor/notes/close`, `:visor/notes`, `:visor/notes/by-person`,
      `person/:cedula/summary`, `:visor/person/:cedula/meetings` y `:visor/person/:cedula/notes`. Las
      consultas son las de «Mi libreta» con el usuario del Visor (los mismos filtros). Sin abrirlas, las de
      notas responden 403 sin texto. Código malo: 400 con cuántos intentos quedan; al 5.º, 429 con los
      segundos de espera (regla de `LoginAttempts`, llave `libreta-notas:<campaña>:<admin>`). Tabla
      `notebook_note_access` (quién, cuándo, `sessionId` del pase, hasta cuándo); abiertas = fila de este
      Admin y Visor con la misma sesión y `until` sin pasar. El Visor no tiene rutas de esto.
    - Pantallas: `pages/AdminNotebookPanel.jsx` (`#/libreta-visor`, en Campo, solo donde hay
      Credenciales): pestañas «Reuniones · N» y «🔒 Notas · N» (`?ver=`), «De: …» si hay varios Visores
      (`?visor=`), tabla de reuniones con el detalle al lado, Excel y PDF, y «Ver la lista (solo mirar)»
      (`?reunion=`, también en el celular). Filtros comunes con «Mi libreta»: campos en
      `pages/NotebookListFilters.jsx`, llaves y parámetros en `utils/notebookFilters.js`;
      `CoordinatorField` y `NotebookPersonSearch` reciben `pickPath`. Notas: el número, «Quién las ha
      abierto» y «Ver las notas» (ventana de la app con el código, `utils/visorNotes.js`); abiertas:
      «Abiertas en este equipo hasta que cierres sesión», «Cerrar las notas» y los filtros. Ficha (Admin):
      `pages/AdminPersonNotebook.jsx`. Fotos de reuniones en la ficha: `pages/PersonPhotos.jsx`
      (`meetingPhotosPath`, de a 24 con «Ver más»; tipo `meeting` en `utils/personPhotos.js`); se quitó
      `PersonMeetingPhotos.jsx` y `NoteAccessNotice.jsx`.
    - QA: `[lib-admin-reuniones]`, `[lib-admin-filtros]`, `[lib-admin-notas]`, `[lib-admin-ficha]` y
      `[lib-fotos-reunion]` en `qa/escribe/e2e/45-libreta-admin.spec.mjs` (campaña nueva, sin capturas ni
      trazas porque escribe el código).

    **Contactos (10 nov 2026): hechos, en main** (el usuario: «ok, pero me gustaría que también pueda
    mandar de forma masiva esos contactos, para no tener que hacer 1 × 1, hazlo»; decidió: un líder para
    todos los marcados, y el Admin también agrega en bloque; ADR 0009):
    - Visor, «Mi libreta» › Contactos (`?ver=contactos`, «+ Contacto»):
      - nombres, apellidos, celular, cédula (si ya está en EVE lo dice), dónde lo conoció, nota y foto;
      - sin señal queda en el equipo y se sube solo;
      - los de fuera de sus reuniones pasan solos;
      - botones por estado (Sin mandar, Esperando, Ya son afiliados, No se agregaron, Ya están en EVE) y
        «De la reunión…».
    - **Envío en bloque:** «Marcar varios» › «Marcar los que se pueden mandar» › «Mandar al admin» con un
      líder para todos. El resultado dice cuáles no y por qué (sin cédula, sin apellidos, ya está en EVE,
      cédula repetida). Mientras espera se puede «Retirar».
    - Admin, Validación › «Del Visor» (`#/del-visor`), solo mientras haya algo y no en una Edil:
      - cada persona con foto, nota del Visor, el líder (se puede cambiar) y la revisión (ya está en EVE,
        censo con la mesa, eliminado antes, cédula repetida);
      - **«Agregar (N)» y «No agregar…» en bloque**, con motivo;
      - entra con `AffiliatesService.create` («Digitado por <Visor> (Visor)»); un cruce queda como «No se
        agregó».
    - El Visor ve «Esperando al admin», «Ya es afiliado de X» o «No se agregó: motivo».
    - Servidor:
      - tabla `notebook_contacts`;
      - `notebook/contacts.service.ts` y `contacts.rules.ts`;
      - rutas `/notebook/contacts…` (`@Roles('viewer')`) y `/visor-contacts…` (`@Roles('admin')`);
      - `pick?kind=leader` para buscar líderes.
    - Pantallas:
      - `ContactsTab.jsx`, `ContactSheet.jsx`, `ContactSendSheet.jsx` y `ContactBits.jsx`;
      - `VisorContactsPanel.jsx`;
      - `utils/contacts.js`.
    - QA: `[lib-contactos]`, `[lib-contactos-bloque]` y `[lib-del-visor]` en
      `qa/escribe/e2e/47-contactos.spec.mjs` (campaña nueva).

37. **Afiliados eliminados que vuelven a entrar** — **Hecho, en main** (10 nov 2026; ADR 0008).
    El usuario (10 nov): «Si un afiliado fue eliminado y intentan ingresar de nuevo, dar una alerta para
    saber que se eliminó y por qué». Caso: en una pedagogía se elimina a alguien y otro coordinador con
    Digitar lo vuelve a digitar «como si no hubiera pasado nada». Decisiones del usuario:
    - Quien digita (coordinador o digitador) no ve nada; sale en la verificación de los digitadores y del
      Admin («este registro ya se eliminó en la pedagogía X», con la información necesaria).
    - Si el Admin borra y vuelve a subir por Excel, es «volvieron a entrar», no una alerta.
    - Cuentan las eliminaciones de un afiliado puntual (Pedagogía, ficha, lista); no las de borrar un líder
      o coordinador. «Borrar TODO» borra el rastro.
    - Motivo al eliminar: que se pueda poner, pero no obligatorio.
    **Cómo quedó:**
    - Servidor: tabla de la campaña `affiliate_removals` y `AffiliateRemovalsService`
      (`backend-eve/src/affiliates/affiliate-removals.service.ts`): `record` antes de borrar (en
      `AffiliatesService.remove`, `AffiliatePedagogyService.confirmDeletions` y
      `SystemService.wipeAffiliatesByCedulas`), `openFor` (la última sin volver, por partes),
      `markReturned` (en `create` y `bulkCreate`: lo del Admin y lo que el Admin integra de una planilla
      queda revisado; lo de otro, pendiente) y `clearAll` (en `wipeAll`). `DELETE /affiliates/:cedula`
      acepta `{ reason, note }`; la lista de cédulas también. Alerta `removed_before` en
      `coordinator-digit.service.ts` (`alertsOf`, solo para el verificador y el Admin) y motivo de rechazo
      `removed_before`. Planillas: `removedBefore` en `listSheets` y `rows()` solo para el Admin (las del
      digitador, `mySheets` y `mySheetRows`, van sin eso). Rutas `/affiliate-removals/*` (count, returns,
      keep, remove, person/:cedula).
    - Pantallas: motivo opcional en la ventana de eliminar un afiliado (`EntityDetailModal`, con
      `RemovalReasonPicker.jsx`) y en «Borrar Afiliados por lista de cédulas» (Configuración); la alerta y el
      motivo «Ya se había eliminado como afiliado» al verificar (en «Tabla», la etiqueta con el detalle al
      pasar el mouse); en las planillas del Admin, «⚠ N ya se habían eliminado», el detalle en «Ver» y el
      aviso antes de integrar; Validación › «Volvieron a entrar» (`AffiliateReturnsPanel.jsx`,
      `#/volvieron-a-entrar`, solo mientras haya alguno; una vez sale, se queda hasta salir de EVE); el
      resultado del Excel («N volvieron a entrar») y la línea de la ficha (`PersonRemovalHistory.jsx`, Admin y
      Supervisor). «Borrar TODO» dice que también borra este registro.
    - QA: `[eli-motivo]`, `[eli-verificar]`, `[eli-volvieron]`, `[eli-planillas]`, `[eli-ficha]`, `[eli-excel]`
      y `[eli-borrar-todo]` en `qa/escribe/e2e/46-eliminados.spec.mjs` (campaña nueva, sin capturas ni trazas
      porque usa el código de seguridad).

38. **Movimientos de cada campaña (historial en calendario)** — **Hecho, en main** (10 nov 2026; en main el 11 nov; ADR
    0010). El usuario: «necesito como un historial de digitación, o más bien de ingreso de información en las
    campañas, como un calendario: se ha ingresado tanta info, subió el Excel con tantos registros, después borró
    y subió tal… un historial de cómo movió la información esa campaña». Decisiones del usuario (10 nov): «solo
    yo como super admin» y reconstruir lo de antes con la fecha de registro, marcado «reconstruido».
    **Cómo quedó:**
    - Servidor (`backend-eve/src/movements/`):
      - cuatro tablas en `public` con `campaignId` (sobreviven a «Borrar TODO» y a restaurar):
        `campaign_movements` (lo que se hace de una vez), `campaign_day_activity` (lo uno por uno, sumado por
        día, qué, cómo y quién), `campaign_day_totals` (cuántos había al cierre de cada día) y
        `campaign_movement_starts` (desde cuándo se registra y si ya se reconstruyó);
      - borrados: el `BackupBeforeInterceptor` lo anota cuando la ruta termina bien (`DELETION_COUNTS` en
        `movement-rules.ts`; una prueba revisa que ninguna ruta con `@BackupBefore` se quede sin su línea);
      - cargas de Excel: `@RecordUpload(...)` en las tres rutas `bulk-upload`; el líder nuevo cuenta también su
        propio afiliado (`selfAffiliate` en la respuesta);
      - uno por uno: `create` de afiliados, líderes y coordinadores, y `remove` desde la ficha
        (`entryHow` en `shared/entry-options.ts`: a mano, digitado o el Excel sin internet del digitador);
      - integrar una planilla, agregar contactos del Visor, integrar una campaña en otra, restaurar un respaldo
        (con cuántos había antes y cuántos quedaron) y restaurar personas, cada uno en un movimiento;
      - quién: el de la petición (también el Super Admin dando soporte, «superadmin (como …)»);
      - la vuelta de cada hora mide los totales y reconstruye lo de antes; rutas del Super Admin
        `platform/campaigns/:id/movements/month|day|totals|export.xlsx`.
    - Pantallas: Super Admin › «Movimientos» y «Movimientos ›» en la tarjeta de cada campaña
      (`PlatformMovements.jsx`, `utils/movements.js`): la curva de afiliados, el calendario con «+N / −N» y
      puntos por tipo, los botones Todo · Cargas de Excel · Borrados · Uno por uno · Integraciones y
      restauraciones, el detalle del día (al lado en el computador; ventana en el celular) y «⬇ Excel» (el mes,
      todo o entre dos fechas).
    - Sin cédulas ni direcciones; del motivo de un borrado por lista se guarda solo el de la lista.
    - QA: `[sup-mov-registro]`, `[sup-mov-calendario]`, `[sup-mov-dia]` y `[sup-mov-excel]` en
      `qa/escribe/e2e/51-movimientos.spec.mjs` (campaña nueva, sin capturas automáticas ni trazas).

39. **El coordinador ve y maneja lo de sus ayudantes** — **Hecho y en main (11 nov 2026)**, aprobado con
    «Dale hazlo» (con las dos propuestas de «Para decidir»). Pedido
    del usuario: «el coordinador es el que maneja todo y tiene que tener claridad de toda su lista».
    - Maqueta: https://claude.ai/artifact/X2PwtFajcJvxhujA4sCZAA (privada, resumen y 9 pantallas del celular).
    - Hoy: todo el panel del coordinador es «lo que digitó él» (`enteredBy`): la lista de líderes (enviados,
      por verificar, devueltos, no entraron), lo enviado de cada líder, «Corregir ahora», «Lo que no entró»
      y «Buscar en todo lo que enviaste». De sus ayudantes solo ve el usuario y la contraseña, si están en
      línea, cuánto digitaron hoy y en total, y cuántos afiliados de cada uno entraron a la base. Lo
      devuelto de un ayudante solo lo corrige ese ayudante; si lo quitan, queda sin quien lo corrija.
    - Propuesta: el coordinador ve **toda su lista**: lo suyo y lo de sus ayudantes (también de los que ya
      no están). El ayudante sigue viendo solo lo suyo.
      - Tus líderes: los números suman a todos; arriba, «Quién digitó: Todos · Tú · María · Pedro».
      - Dentro de un líder: cada registro dice quién lo digitó; las mismas acciones de hoy sobre todos
        (corregir lo devuelto, quitar lo que aún no se verifica, la foto).
      - «Corregir ahora»: «↩ 5 para corregir: 2 tuyos, 3 de María». Corrige cualquiera; lo que corrige uno ya
        no le sale al otro. Al verificador le sale quién lo corrigió: «Lo corrigió Carlos Ruiz (coordinador)» o
        «Lo corrigió María Pérez (ayudante)» (hoy dice siempre «Corregido por el coordinador»). Al ayudante, en lo
        que envió: «Lo corrigió Carlos Ruiz, tu coordinador».
      - «Lo que no entró» y el buscador: con lo de todos y quién lo digitó (lo que no entró, solo si el admin
        se lo deja ver, como hoy).
      - «Tus ayudantes»: por cada uno, hoy, total, por verificar, devueltos sin corregir y no entraron;
        tocarlo filtra la lista por ese ayudante. Aviso si uno tiene devueltos hace más de un día. Cada uno
        con dos botones: «Ver lo de María» y «Usuario y contraseña» (lo de hoy). Los que el admin quitó salen
        aparte, en «Ya no están»: lo que dejaron sigue a su nombre y lo maneja el coordinador.
      - Igual que hoy: solo con su plazo abierto; sin señal queda en fila; lo que digitó cada uno sigue a su
        nombre (planillas, verificador, calendario del admin). Listas por partes, para coordinadores con
        miles de registros.
    - Decidido con el «dale»: el coordinador **sí puede borrar** lo de un ayudante que todavía no se verificó
      (con una ventana que dice quién lo digitó). El ayudante **ve solo lo suyo**, no lo de los otros ayudantes.
    - Cómo quedó programado:
      - Servidor (`coordinator-team.rules.ts`): lo que ve el coordinador son las planillas con su cédula
        (`fromCoordinator`), así entra lo de sus ayudantes, también de los que ya se quitaron; el ayudante,
        lo suyo (`enteredBy`). Cada registro trae quién lo digitó (`typedBy`) y cada líder lo de cada uno
        (`typists`). «Tus ayudantes» (`/coordinator-digit/helpers`) trae por verificar, por corregir y desde
        cuándo, lo que no entró (si el admin se lo deja ver), lo que entró y, aparte, los que ya no están.
      - Corregir, borrar y la foto: el coordinador también sobre lo de sus ayudantes; sigue a nombre de quien
        lo digitó. Quién corrigió queda en tres columnas nuevas de `digitizer_drafts` (`correctedBy`,
        `correctedByName`, `correctedByRole`); si se devuelve otra vez, se borran. Lo corregido antes de esto
        dice solo «Corregido».
      - Pantallas (`utils/coordinatorTeam.js`): «Quién digitó» en Tus líderes, el aviso «↩ N para corregir: 2
        tuyos, 3 de María», «Quién» dentro del líder, en «Corregir ahora» («Tuyos · De María») y en «Lo que no
        entró», el buscador de toda la lista, «Tus ayudantes» con sus cifras, «Ver lo de María», «Usuario y
        contraseña» y «Ya no están», y quién corrigió en el verificador y en el ayudante.
      - Distinto de la maqueta: el botón sigue diciendo «Borrar» (la palabra de hoy), no «Quitar».
      - De paso: el total de cada líder no decía nunca «6 María Pérez» (la consulta buscaba mal la palabra
        AYUDANTE) y lo de los ayudantes salía como «lo agregó el admin». Ya sale bien.

40. **Historial de visitas de los Pedagogos: prenderlo o apagarlo** — **Hecho, en main** (11 nov 2026). El
    usuario: «no me interesa que los pedagogos vean el historial de visitas, mejor quítaselo, o hazme un botón para
    que yo se los pueda quitar o habilitar cuando quiera, pero en general; puede estar en Configuración». Maqueta:
    https://claude.ai/artifact/P7ZpGPb3dnp1Xy1RNvnbv1 (privada); aprobada con «dale, hazlo así como recomiendas»
    (el pedagogo sigue viendo el estado de cada líder y cuántas veces lo visitó él).
    **Cómo quedó:**
    - Configuración: «Los Pedagogos ven el historial de visitas» (`pedagogosSeeHistory` en `system_settings`, una
      por campaña), debajo de «Exigir ubicación a los Pedagogos». Arranca **apagado**.
    - Servidor: con el interruptor apagado, `GET /pedagogy/leaders/:cedula/notes` le responde 403 al pedagogo; la
      ruta nueva `GET /pedagogy/leaders/:cedula/my-visits` le da solo cuántas veces lo visitó él y la última fecha
      (sin lo anotado). Las fotos de visitas ajenas ya estaban cerradas para el pedagogo. El Admin, el Supervisor y
      el Visor siguen viendo todo.
    - Pantallas (`PedagogyFieldPanel.jsx`): con el interruptor apagado, en vez de «Historial de visitas» sale «Tú lo
      visitaste N veces» con la última fecha y «Lo que se anotó en las visitas anteriores lo ve el admin»; al
      guardar, «✓ Listo: la nota quedó guardada.». En el mapa, «Agregar nota». La lista sigue con el estado.
    - QA: `[con-ped-historial]` y `[pdg-sin-historial]` en `qa/escribe/e2e/52-historial-pedagogos.spec.mjs`;
      `[pdg-nota]` ya no espera ver la nota en el historial del pedagogo.

41. **Modo discreto: que la gente de fuera no vea el nombre EVE** — **Hecho, en main (11 nov 2026; ADR 0011)**;
    desde el 20 nov es uno solo para toda la app, también para el Admin (punto 61, ADR 0015),
    aprobado con «dale, hazlo así como recomiendas». El usuario: «como el modo incógnito, básicamente no saldrá nada con el nombre de
    EVE, ni en mensajes, ni en nada de eso, a los roles que usa la gente externa, ni siquiera el título de la
    página; que uno lo active para toda la campaña […] la idea es que la gente no sepa qué página es».
    **Dónde sale hoy «EVE»** (revisado en el código):
    - el título de la pestaña, el nombre y el ícono de la app instalada (`index.html`,
      `manifest.webmanifest`, `favicon.svg` con las letras), el encabezado de la entrada y del panel;
    - mensajes: «Instala EVE», «EVE se actualizó», «Hay una versión nueva de EVE», los avisos al celular, «Entró a
      EVE», «No está en EVE» (reuniones y contactos), las sesiones abiertas («app de EVE»);
    - archivos: la plantilla de Excel del digitador (autor «EVE» y «entra a EVE › Sin internet»);
    - unos pocos mensajes del servidor (reuniones, contactos, planillas de coordinadores).
    **Propuesta:**
    - Interruptor por campaña, «Modo discreto». El usuario preguntó «¿pero admin o mejor super admin?».
      Recomendado: **el Super Admin**, en Campañas (al crearla y en cada campaña), con el nombre neutro. El Admin
      solo ve en Configuración que la campaña está en modo discreto. Razones:
      - es la marca de la plataforma y va con el dominio neutro, que maneja el Super Admin;
      - se deja puesto al crear la campaña, antes de repartir usuarios e instalar la app;
      - un Admin no puede apagarlo por error y mostrarle el nombre a miles de personas.
      Se guarda en la campaña (`public`), no en `system_settings`.
    - Con el interruptor prendido, en vez de «EVE» sale un nombre neutro que escribe el Super Admin («Registro» si
      no escribe nada) y un ícono sin letras, también en la app instalada.
    - Quitar «EVE» de los mensajes para todos («Instala la app», «No está en la campaña»). Así el interruptor
      solo cambia el nombre y el ícono, y lo nuevo no se escapa.
    - Una QA que recorra las pantallas de cada rol de fuera y falle si aparece «EVE».
    **Lo que el interruptor solo no tapa:**
    - la dirección de la página: hace falta un dominio propio neutro (lo compra el usuario). Abierta desde ese
      dominio, la app es neutra desde la entrada;
    - la pantalla de entrada: sale antes de saber de qué campaña es quien entra. Por eso va el dominio, y el
      equipo recuerda quedarse neutro;
    - la app ya instalada con el nombre EVE: hay que instalarla de nuevo;
    - los rastros en el código, que solo ve quien sabe de programación.
    **Decidido** («dale, hazme la maqueta así como recomiendas», 11 nov):
    - lo maneja el Super Admin;
    - aplica a todos menos el Admin (también al Supervisor y al Visor);
    - el nombre neutro lo escribe el Super Admin («Registro» si va vacío);
    - va un dominio neutro, uno para toda la plataforma, que se guarda en Campañas.

    Maqueta (privada): https://claude.ai/artifact/2PecMDmPJ3BAG1enkQQ9it. Tiene:
    - Super Admin › Campañas: la casilla al crear, «Modo discreto» en cada campaña, la etiqueta «Discreta» y la
      dirección neutra;
    - el aviso en Configuración del Admin;
    - la entrada desde la dirección neutra;
    - el digitador «Sin internet» sin EVE;
    - el cuadro de lo que ve la gente hoy y con el modo discreto.

    **Cómo quedó:**
    - Datos: `discreet` y `discreetName` en `public.campaigns`; la dirección neutra en `public.platform_settings`
      (una fila). Las reglas, en `backend-eve/src/tenancy/look.ts`: el nombre no puede decir EVE.
    - Super Admin › Campañas:
      - «Modo discreto» al crear la campaña, con la vista de cómo se ve;
      - «Modo discreto ▾» en cada tarjeta (prender, apagar, nombre) y la etiqueta «Discreta»;
      - el cuadro «Dirección neutra». Con ella, el servidor deja llamar a esa dirección sin tocar `CORS_ORIGIN`.
    - La app (`frontend-eve/src/utils/look.js`):
      - nombre, ícono sin letras (`public/neutral/`) y manifiesto neutros para todos menos el Admin y el Super
        Admin;
      - `index.html` arranca neutro y pone lo de la última vez antes de cargar;
      - la entrada sale neutra si se abre desde la dirección neutra o si en el equipo ya entró alguien de una
        campaña discreta;
      - el «sigo aquí» trae los cambios: en menos de un minuto, sin volver a entrar.
    - Para todas las campañas, los mensajes dicen «la app» o «la campaña» en vez de «EVE».
    - En una campaña discreta, el mensaje del ayudante y las credenciales del digitador van sin EVE y con la
      dirección neutra; el aviso al celular del encargado de transporte, con el ícono sin letras.
    - El Admin: aviso arriba de Configuración (`DiscreetNotice.jsx`).
    - QA: `qa/escribe/e2e/53-modo-discreto.spec.mjs`, checklist `sup-discreto*`.
    - Al montar: comprar y conectar el dominio, y probar la app instalada en Android con un nombre propio (ver
      `docs/por-checar-al-montar.md`).

42. **Los líderes solo ven nombre y cédula (botón del Admin)** — **Hecho, en main (11 nov 2026)**, con
    «dale, hazlo así». El usuario pidió primero ocultar el puesto y la mesa. Después precisó: «es solo para
    líderes cuando suben los volantes y ya, no te metas con lo otro, solo me interesa un botón para que solo
    salga nombre y cédula».
    - Interruptor en Configuración del Admin, junto a «Ocultar a los Líderes los afiliados sin censo»: «Los
      líderes solo ven nombre y cédula». Se prende y se apaga a mano. Sale apagado si nunca se tocó.
    - Prendido, en la lista donde el líder sube los volantes, cada afiliado sale solo con nombre y cédula: sin
      teléfono, dirección, barrio, ciudad, puesto ni mesa. Subir el volante sigue igual. La pantalla del líder
      se pone al día sola cada 15 s.
    - El coordinador que también es líder: cuando entra como líder («Ver como: Líder») ve solo nombre y
      cédula, como cualquier líder. Lo pidió el usuario: «ten en cuenta si hay un coordinador que también es
      líder». Su panel de coordinador («Mis Líderes») no cambia.
    - Lo demás no cambia: el Admin, el Supervisor, el Visor, los coordinadores y los informes, como siempre.
    - Lo quita el servidor en lo que le manda al líder (`GET /affiliates/by-leader` con rol líder; ver
      `nameAndCedulaOnly` en `affiliates.service.ts`), no solo la pantalla. Con «Ocultar a los Líderes…»
      prendido, primero se ocultan los sin censo y después se recortan los datos.
    - **Tampoco por otro lado (11 nov, «sí hazlo», como tema de seguridad; en main):** con el botón prendido, el
      servidor no le responde al líder las rutas del mapa (`/map/…`, también el Excel), que traen el puesto
      y la mesa. Ninguna pantalla del líder las usa. Y al subir el volante, la respuesta le llega recortada
      igual que su lista. Se revisaron todas las rutas que el servidor le deja pedir al líder: ver o quitar
      la foto y su lista de cruces no traen teléfono, dirección, puesto ni mesa.
    Maqueta (privada): https://claude.ai/artifact/UiLuyuyCgkoATwnU5vsh62 (el botón y el líder en el celular).

43. **Comparar base externa: buscar a la gente y abrir su ficha** — **Hecho, en main (12 nov 2026)**, con
    «dale, hazlo así como recomiendas». El usuario: «esos datos que me salen como vista previa, que también me deje buscarlos,
    la ficha, que me salga ahí todo». Hoy la pantalla muestra solo los tres números y la tabla por líder; la
    lista de personas solo sale en la vista previa del Excel o el PDF, donde no se busca ni se abre la ficha.
    - Debajo de los números, tres pestañas: «Coinciden», «Por líder» y «No coinciden».
    - «Coinciden»: buscador por nombre o cédula, filtros por coordinador y líder; cada fila con nombre,
      cédula, líder y coordinador. Tocar un nombre (o el líder, o el coordinador) abre la ficha de siempre,
      encima, y al cerrarla se sigue en la comparación con la búsqueda y los filtros.
    - «Por líder»: la tabla de hoy, con «Ver su gente ›», que lleva a «Coinciden» filtrada por ese líder.
    - «No coinciden»: buscador; si la cédula está en la campaña con otro rol (coordinador, persona sin rol),
      se marca y abre su ficha; las demás dicen «No está en tu campaña». Es lo único que pide cambio en el
      servidor.
    - «Ver Excel» y «Ver PDF» siguen igual. A gran escala: la lista va por páginas de 50 y el buscador busca
      en todo el resultado.
    - Se eligió lo recomendado: en la fila solo nombre, cédula, líder y coordinador (lo demás en la ficha), y
      marcar en «No coinciden» a los que están en la campaña con otro rol.
    - Cómo quedó: `ExternalCrossPanel.jsx` con las pestañas de siempre (`SubTabs`); la búsqueda, los filtros y
      las páginas en `utils/externalCross.js` (sin tildes ni mayúsculas; buscar en 300 mil tarda milésimas).
      El servidor (`ExternalCrossService.inCampaign`) devuelve `enCampana`: de las que no coinciden, las que
      están como coordinador, líder o persona que no es afiliado (alguien del equipo, por ejemplo), por partes.
      Eso último dice «Está en tu campaña, pero no es afiliado». El Excel de «No encontrados» trae esa columna.
    Maqueta (privada): https://claude.ai/artifact/1H6RcVts1tErpfgL4HyC55 (el resultado, la ficha encima y el
    celular).

44. **Qué tan precisa es «Transporte › Distancia al puesto»** — **Hecho y en main (12 nov 2026)**, con
    «dale hazlo» y «súbelo a main». Pregunta del usuario: «¿cómo está la precisión de lo que calcula la
    distancia?».
    - Maqueta (para todos los afiliados): https://claude.ai/artifact/RE86DCb4fnuY6GnL6si3Hy (privada, resumen
      y 7 pantallas: Distancia a pie de toda la campaña, antes de calcular con el costo, calculando, Super Admin ›
      gasto y tope, Revisa la dirección, poner la casa en el mapa y Puestos de votación). Para decidir: el tope
      del mes, si lo nuevo se mide solo cada noche y a pie o en carro.
    - El usuario (11 nov): primero quiere probarlo sin pagar, con algunos coordinadores, dentro de lo gratis de
      Google (10.000 al mes de cada servicio: ubicar casas y medir caminos). Para eso: escoger coordinadores (no
      solo toda la campaña), un modo «solo lo gratis» (tope US$0: EVE cuenta y se detiene en 10.000 de cada uno
      al mes) y, en Google Cloud, un límite de uso diario para que Google no pueda cobrar aunque algo falle.
      Maqueta ajustada (12 nov): «¿De quién?» (toda la campaña o unos coordinadores) en la pantalla principal,
      «Antes de calcular» con lo gratis que queda (US$0), «Calculando» con lo gratis y el Super Admin con «Solo lo
      gratis» o «Con un tope en dólares» y lo usado del mes (ubicar casas y puestos cuentan juntos).
    - Hoy: la casa del afiliado la ubica Google Maps (dirección, barrio, ciudad). Si no la encuentra
      exacta, Google devuelve el centro de la calle, del barrio o de la ciudad, y EVE lo toma igual (no
      guarda qué tan exacto quedó). El puesto lo ubicó una vez OpenStreetMap con un script a mano, un
      municipio a la vez (hoy, Barranquilla): «exacto» (el colegio), «calle» (la mitad de la calle) o «no
      encontrado»; los de otros municipios quedan «Puesto sin ubicar». La pantalla no muestra la
      precisión de ninguno de los dos. La distancia es en línea recta (el camino real suele ser 20–50 %
      más largo) y la pantalla no lo dice.
    - Propuesta:
      1. Guardar qué tan exacta quedó cada casa (Google lo dice en cada respuesta). Las aproximadas salen
         aparte («Ubicación aproximada: revisa la dirección») y no deciden «necesita / no necesita».
      2. Mostrar la precisión de cada puesto y dejar que el admin lo corrija moviendo el punto en el mapa.
      3. Ubicar los puestos de todos los municipios de la campaña, no solo Barranquilla.
      4. Decir «en línea recta» y, al lado, «≈ X km caminando».
    - Ejemplo del usuario (11 nov): «Calle 68 #62‑26 · Santa Ana» al «Colegio del Sagrado Corazón»: EVE dice
      646 m; Google Maps, 800 m caminando (12 min). Medido sobre el mapa, la línea recta entre los dos puntos
      es de unos 600 m: los dos puntos están bien ubicados (unos 50 m de diferencia) y lo que falta es la
      vuelta por las calles (800 / 646 = 1,24).
    - Para que sea como Google Maps hace falta la distancia por las calles, a pie:
      - Google (Routes API, «Compute Route Matrix», nivel Essentials): 10.000 gratis al mes y después unos
        US$5 por cada 1.000 (precio de lista; revisar la página de Google antes). Propuesta: pedirla solo para
        los que quedan cerca del límite (los muy cerca y los muy lejos no cambian) y guardarla.
      - O con OpenStreetMap en un servidor propio (OSRM): sin costo por consulta, pero hay que montar y
        mantener ese servicio.
    - El usuario (11 nov): «el jefe está dispuesto a pagar, pero necesita precisión caminando, como en la vida
      real». Propuesta ajustada (falta el «dale»):
      1. Distancia y tiempo a pie por las calles con Google (Routes API, a pie) para cada afiliado con casa y
         puesto ubicados; la que decide «necesita / no necesita». Se guarda y solo se repite si cambia la
         dirección o el puesto.
      2. Casas: guardar qué tan exacta quedó cada una; las aproximadas salen «Revisa la dirección» y no se
         miden hasta que se corrijan (o el admin pone el punto en el mapa).
      3. Puestos: ubicarlos todos con Google (no solo Barranquilla), mostrar su precisión y dejar moverlos en
         el mapa.
      4. Antes de calcular, la pantalla dice cuántos y cuánto cuesta más o menos; tope de gasto al mes.
      - Costo aproximado de lista: unos US$1.000 por cada 250 mil afiliados para la distancia a pie, una sola
        vez (más la ubicación de las casas que falten, que ya se paga hoy). Confirmar en la página de Google.
    - **Cómo quedó programado (12 nov):**
      - Transporte › «Distancia al puesto» (nueva): «¿De quién?» toda la campaña o unos coordinadores (se
        recuerda en ese equipo). Arriba, lo gratis que queda del mes o el tope. «Calcular» abre «Antes de
        calcular»: cuántas casas faltan por ubicar, cuántos caminos por medir, lo gratis que queda y lo que
        cuesta (US$0 si entra en lo gratis); si no alcanza, mide hasta donde alcance y se detiene sola.
        Mientras calcula: «Ubicando las casas» y «Midiendo el camino a pie», con «Pausar»; sigue solo aunque
        se salga de la pantalla.
      - Estados: Necesita, No necesita, Revisa la dirección, Puesto sin ubicar, Falta medir, Sin dirección,
        Sin puesto (no se ha cruzado con el censo) y Sin camino. El límite (500 m a 2 km) cambia sin gastar.
        La lista va de a 100 (en el celular, tarjetas), con «A pie» (metros y minutos), «En línea recta» (no
        se muestra si la casa o el puesto son aproximados) y «Ver la ruta», que abre Google Maps a pie (gratis).
      - «Revisa la dirección»: las casas que Google dejó en la calle, el barrio o la ciudad, o que no
        encontró; dice cuál. «Corregir la dirección» abre la ficha; «Poner en el mapa» deja el punto a mano
        (queda «manual»; si cambian la dirección, vuelve a salir para revisar).
      - Transporte › «Puestos de votación» (nueva): exactos, solo la calle, sin ubicar; «Buscar con Google…»
        (de a 500; uno que no salió no se vuelve a buscar en 30 días) y «Mover / Poner en el mapa» (queda
        «a mano» con quién lo puso, y sus afiliados se vuelven a medir).
      - Super Admin › «Google Maps» (nueva): «Solo lo gratis» o «Con un tope en dólares» (pregunta antes);
        lo usado del mes (casas y caminos, con barras); cada campaña con «Google Maps» (apagada no deja
        calcular) y «Cada noche» (a las 2 a. m. mide solo lo nuevo y lo que cambió); y lo que se calculó.
      - Servidor: la cuenta del mes es una sola para toda la plataforma y se aparta antes de cada consulta
        (con candado en la base, sirve con dos servidores); se agrupan los afiliados por puesto y las casas
        repetidas se miden una vez. Lo medido se guarda con una llave (casa + puesto): solo se mide otra vez
        si cambia alguno. Pedagogía también cuenta en lo gratis y guarda la precisión.
      - Ojo: las casas que ya estaban ubicadas no tienen guardada su precisión, así que el primer «Calcular»
        las vuelve a ubicar (cuenta en lo gratis o en el tope).
      - Se quitó la «Distancia al puesto» de antes (línea recta) y sus rutas.
      - Probado en local con un Google de mentira (no gasta): ubicó, midió, dejó aparte las aproximadas,
        recalcular no gastó nada, y poner la casa o el puesto en el mapa los pasó a «Falta medir».
    - **Primera prueba real (12 nov):** Google ubicó 95 casas y no dejó medir los caminos: salió «Google
      rechazó la consulta: revisa la clave…». La clave estaba restringida solo a «Geocoding API».
      **Pendiente del usuario (en la casa):** en Google Cloud, habilitar «Routes API» (Biblioteca) y marcarla
      en «Restricciones de API» de la clave junto a Geocoding API (deben quedar «2 APIs»), guardar, esperar
      5–10 min y volver a «Calcular». No hay que tocar Railway: la clave es la misma. Si sigue igual, mandar
      capturas de la clave («API seleccionadas») y de Super Admin › Google Maps.
    - **Resuelto (13 nov):** el usuario habilitó «Routes API» y la agregó a la clave (quedó «Geocoding API,
      Routes API»). Con un coordinador de 176 afiliados: 61 medidos a pie (75 caminos de lo gratis), 7 «Revisa
      la dirección», 13 sin puesto (sin cruzar con el censo) y 95 con el puesto sin ubicar (puestos que el
      script de OpenStreetMap no ubicó o dejó «a media calle»; se arreglan con Puestos de votación › «Buscar
      con Google…» y, los que no salgan, «Poner en el mapa»).
    - **Propuesta (13 nov; hecha el 14 nov, ver punto 46):** al poner un puesto en el mapa, mostrar su dirección (los del
      Excel de la Registraduría la tienen; los creados al cruzar con el censo solo tienen nombre y municipio) y
      un enlace «Buscarlo en Google Maps ↗» (gratis); lo mismo para la casa, y la dirección del puesto debajo
      del nombre en la lista.
    - **Pregunta (13 nov): ¿cuánto vale el mapa de Google?** Respuesta: 10.000 aperturas gratis al mes y después
      unos US$7 por cada 1.000 (precio de lista). Las condiciones de Google piden mostrar lo que ubica y mide
      Google sobre un mapa de Google (hoy EVE usa el de OpenStreetMap). Si el usuario quiere, se propone.

45. **Comparar Google con OpenStreetMap en la distancia a pie** — **Quitado (13 nov 2026)**: el borrador estuvo
    en main, se probó con 61 afiliados y el usuario decidió «quitemos ya el borrador, quedémonos con Google». Pregunta del usuario: «¿podemos hacer una comparativa entre Google Maps y OpenStreetMap con los que
    ya tenemos, para ver qué tan diferente es?».
    - Hoy OpenStreetMap solo dibuja los mapas de EVE y ubicó una vez los puestos de Barranquilla; la casa y el
      camino a pie los hace Google (punto 44).
    - Propuesta: en Transporte › Distancia al puesto, «Comparar con OpenStreetMap…», solo para los afiliados
      ya medidos de los coordinadores escogidos (hasta 300). Para cada uno:
      1. El camino a pie con los mismos dos puntos (la casa y el puesto que ya tiene EVE): Google vs
         OpenStreetMap. Muestra solo la diferencia en cómo calculan el camino.
      2. La casa: la misma dirección buscada en OpenStreetMap, a cuántos metros queda de donde la puso Google
         (o si no la encuentra).
      3. Todo con OpenStreetMap (su casa y su camino): lo que daría EVE sin Google.
      - Resultado: un resumen (diferencia promedio y la mayor, en metros y %; cuántas casas no encontró
        OpenStreetMap; cuántos cambian de «necesita / no necesita» con el límite escogido), la tabla por
        afiliado y el Excel. No cambia la distancia guardada ni gasta Google (US$0).
      - OpenStreetMap gratis pide máximo una consulta por segundo y no usarlo en masa: 61 afiliados ≈ 2–3 min,
        176 ≈ 6 min. Es para una muestra, no para toda la campaña. Las direcciones salen a OpenStreetMap
        (como hoy salen a Google).
      - Sin programar: comparar a mano 5–10 casos con «Ver la ruta» (Google) y openstreetmap.org ›
        Indicaciones › A pie.
    - **Cómo quedó el borrador (13 nov):** corre en el navegador de quien lo usa (no toca la base ni el
      servidor): `OsmCompareSheet.jsx` y `utils/osmCompare.js`. Usa Nominatim (la casa) y OSRM a pie de
      routing.openstreetmap.de (el camino), con una consulta cada 1,1 s; hasta 200 afiliados ya medidos
      (Necesita y No necesita). Si OpenStreetMap falla 3 veces seguidas, se detiene y deja lo comparado.
      - Cómo se usa: Transporte › Distancia al puesto, escoger los coordinadores, en la tarjeta del límite tocar
        «Comparar con OpenStreetMap (borrador) ›», «Empezar», esperar sin cerrar, leer el resumen y «Descargar
        Excel». El límite escogido es el que decide «cambia de decisión».
      - Probado en local con OpenStreetMap simulado (desde aquí no se llega a OpenStreetMap): computador y
        celular sin errores, Excel descargado. La QA que mira abre la ventana sin empezar.
    - **Resultado real (13 nov), 61 afiliados de un coordinador, límite 1 km:**
      - El camino con los mismos puntos: 41 difieren menos de 5 % y 49 menos de 20 %; la mitad, OpenStreetMap
        da unos 100 m menos (−3 %). Pero 12 difieren más de 20 % y 2 más de 50 % (OpenStreetMap da vueltas de
        hasta 7 km de más). Con 1 km cambian de decisión 2 de 61 (los dos cerca del límite: 797 → 1.006 m y
        992 → 1.203 m); con 500 m, 1,5 km y 2 km, ninguno.
      - La casa: OpenStreetMap no encontró ninguna exacta (51 solo la calle, 10 nada) y la dejó en promedio a
        2,6 km de donde la puso Google (34 de 51 a más de 1 km).
      - Todo con OpenStreetMap: en promedio 2,1 km de diferencia y cambian de decisión 18 de 51 (35 %).
      - Conclusión: lo débil de OpenStreetMap es ubicar las casas colombianas, no tanto el camino. Recomendación:
        seguir con Google para todo; mezclar (Google la casa, OpenStreetMap el camino) ahorraría el costo de los
        caminos pero exige un servidor propio de rutas, tiene diferencias grandes en algunos casos y choca con las
        condiciones de Google. **Decisión (13 nov): se queda Google y se quitó el borrador** (la pantalla, sus
        archivos y su revisión en la QA).
      - De paso: la mediana de la distancia a pie de esos 61 es 3,8 km (58 necesitan transporte con 500 m).
        Conviene revisar dos o tres con «Ver la ruta» para confirmar que las casas quedaron bien ubicadas.

46. **Transporte: la dirección del punto y todos los puntos en el mapa** — **Hecho y en main (13 nov 2026)**,
    con «listo hazlo y lo subes para probar». Pedido del usuario: un botón para ver todos los puntos en el mapa,
    y que se vea la dirección del punto (no se veía).
    - Transporte › Puntos: debajo del nombre, la dirección y la localidad, con «Cómo llegar ↗» (abre Google Maps
      con el punto; gratis) y la hora límite aparte. En la ficha del punto, la dirección arriba con «Cómo llegar».
    - «Ver en el mapa» (también el Visor): todos los puntos de la campaña; azul con encargado, rojo sin
      encargado, gris desactivado. Tocar uno muestra su tarjeta (dirección, hora límite, encargado, carros,
      coordinadores, «Abrir el punto», «Cómo llegar»). Los que no tienen ubicación salen aparte para que el
      Super Admin los ubique. Casilla «Ver también los puntos de la ciudad que no uso» (solo el Admin): salen en
      blanco y se puede «Usar este punto» desde el mapa.
    - El día: la dirección debajo del nombre de cada punto (el servidor ya la manda).
    - El encabezado de las tarjetas de Transporte pasa los botones a otra línea cuando no caben (el celular).
    - Mapa de OpenStreetMap, como los demás; estos puntos los ubica el Super Admin a mano (sin Google).
    - QA nueva que escribe `[trp-mapa]` (56-transporte-mapa).
    - **Ofrecido (13 nov):** «Ver en el mapa» también en Super Admin › Puntos de transporte. **Hecho y en main
      (14 nov)**: ver abajo, punto 3.
    - **Pendientes al cerrar el 13 nov: hechos y en main (14 nov 2026)**, con «dale, haz las tres propuestas de
      transporte» y «cuando termine lo subes a main»:
      1. Al poner un puesto o una casa en el mapa: su dirección y «Buscarlo en Google Maps ↗» (abre la búsqueda de
         Google Maps, gratis). El puesto sin dirección (los creados al cruzar con el censo) lo dice y se busca por el
         nombre. En la lista de distancia a pie, la dirección del puesto sale debajo de su nombre.
      2. El aviso dice qué paso de Google falló y qué hacer: ubicar las casas («Geocoding API»), medir el camino
         («Routes API») o buscar los puestos. «Las casas ya ubicadas quedaron guardadas» cuando falla el camino. El motivo
         que da Google (p. ej. «PERMISSION_DENIED (API_KEY_SERVICE_BLOCKED)») queda en el registro de Railway también
         al medir caminos, sin la clave. Super Admin › Google Maps › «Probar Google»: una consulta de cada servicio, dice
         cuál funciona y qué hacer; cuenta en lo usado del mes (2 de lo gratis) y queda en «Lo que se calculó».
      3. Super Admin › Puntos de transporte › «Ver en el mapa»: los de la búsqueda de la lista, de una vez (azul activos,
         gris desactivados); tocar uno muestra su dirección con «Editar» y «Cómo llegar»; los sin ubicación salen aparte
         con «Ubicar».
    - **Propuesta (12 nov; hecha el 14 nov, ver punto 46):** el aviso de hoy es el mismo para los dos pasos y dice
      «direcciones» aunque falle medir el camino. Proponer:
      1. Un aviso que diga qué paso falló y qué hacer (p. ej. «Google no dejó medir el camino a pie: prende
         "Routes API" en Google Cloud o permítela en la clave. Las casas ya ubicadas quedaron guardadas»).
      2. El motivo que da Google en el registro de Railway también al medir caminos (al ubicar ya se anota),
         sin la clave.
      3. Un botón «Probar Google» en Super Admin › Google Maps: una consulta de cada servicio (2 de las
         gratis) y dice cuál funciona y cuál no.


47. **Pendientes del 14 nov 2026** — **Pendiente, sin empezar.** El usuario: «no hagamos eso por ahora, déjalo en
    pendiente». Se retoma cuando lo pida:
    - Transporte › «Distancia a pie al puesto»: mostrar por qué se detuvo el cálculo (p. ej. «Google no dejó medir el
      camino a pie…») apenas se abre la pantalla. Hoy solo sale después de escoger «¿De quién?».
    - Limpiar dos notas: cerrar el punto 30 (la presentación del 7 nov ya pasó) y marcar como hecho «Prender Routes
      API» en `docs/por-checar-al-montar.md` (lo hizo el usuario el 13 nov).
    - Ofrecida: una guía paso a paso para cambiar las claves de Railway (por el incidente de Railway del 21 oct) y,
      opcional, el límite diario de Google Cloud (ver `docs/por-checar-al-montar.md`). La verificación en dos pasos
      del Super Admin ya está activa (lo confirmó el usuario el 14 nov).

48. **Verificación en dos pasos para el Admin de campaña** — **Hecho, en main** (programado el 17 nov 2026), con «dale hazlo así como
    recomiendas» (las tres propuestas de abajo, tal cual); subido a main con «cuando pase la QA lo subes a main». Pedido
    del usuario: «hagamos la doble verificación de los admin de campaña, pero que el Super Admin pueda quitarla cuando
    quiera». (El 1 nov se había dejado para después: ver §8.)
    - Maqueta (8 pantallas): https://claude.ai/artifact/QHRpKxr4fga2W7ppn8rBuh (privada).
    - La misma que ya usa el Super Admin: app de autenticación (Google o Microsoft Authenticator), 6 números que
      cambian cada 30 s, 10 códigos de respaldo, 5 códigos malos seguidos pausan 15 minutos. Se reusan sus pantallas.
    - El Super Admin, en Campañas, en cada campaña: interruptor «Verificación en dos pasos del Admin» y el estado de
      cada Admin («Activa desde…» o «Pendiente: la activa al entrar»). Apagarla y «Quitársela (perdió el celular)» le
      piden su propio código y quedan en Movimientos. Apagarla guarda lo que el Admin activó (al prenderla otra vez no
      tiene que activarla de nuevo). Quitársela: su celular de antes deja de servir, se le cierran las sesiones y la
      activa otra vez al entrar; opcional, darle también una contraseña nueva. «Entrar como soporte» no cambia.
    - El Admin: la activa una sola vez al entrar (sin activarla no entra), guarda sus códigos de respaldo y después
      escribe el código cada vez que entra. En «Seguridad de tu cuenta»: cambiar de celular y generar códigos nuevos.
      No la puede apagar.
    - Decidido: (1) prendida en las campañas nuevas y apagada en las de hoy hasta que el Super Admin la prenda;
      (2) «No pedirlo en este equipo por 30 días»: sí, pero se quitó el mismo 17 nov (ver abajo); (3) solo el Admin
      por ahora (Supervisor y Visor después).
    - **Cómo quedó programado:**
      - Servidor: `backend-eve/src/auth/admin-two-factor.service.ts` (tabla `admin_two_factor` en cada campaña,
        columna `adminTwoFactor` en `campaigns`). La clave de la app va cifrada con `SUPERADMIN_2FA_KEY`, como la del
        Super Admin. El Admin escribe el código cada vez que entra.
      - Pantallas: la entrada (`TwoFactorScreens.jsx`, con `who: 'admin'`), «Seguridad de tu cuenta» en el menú del
        Admin (`AdminSecurity.jsx`), cerrar sesiones con el código (`OpenSessions.jsx`) y Super Admin › Campañas
        (`PlatformAdminTwoFactor.jsx`): interruptor, cómo va cada Admin, «Apagar», «Quitársela» y prendida al crear.
      - Distinto de la maqueta: (a) apagarla, prenderla y quitársela quedan en el **Historial de lo delicado** (punto
        11), no en Movimientos, que es de cargas, borrados, integraciones y restauraciones; (b) «Darle también una
        contraseña nueva» sale solo para el responsable de la campaña (el primer Admin), que es a quien le sirve
        «Nueva contraseña»; (c) «Quitársela» sale solo en los Admins que ya la activaron; (d) sin «No pedirlo en este
        equipo por 30 días» (abajo).
      - **Quitado (17 nov 2026), con «dale quítala y la subes a main»: «No pedirlo en este equipo por 30 días».** Al
        probarlo en Railway, el usuario dijo que estaba de más, porque él controla la verificación (la prende y la
        apaga cuando quiere). Ahora el Admin escribe el código cada vez que entra, como el Super Admin. Se quitaron la
        casilla, la lista «Equipos donde no te pide el código» con «Olvidar» y la tabla `trusted_devices` (la que ya
        creó Railway queda vacía, ver `docs/por-checar-al-montar.md`). Si a un Admin se le complica el código, el
        Super Admin le apaga la verificación a esa campaña.
      - Lo que encontró la QA y se arregló: el estado se lee con GET, porque la QA que solo mira no deja que una
        pantalla haga POST al mirarla; y las rutas de
        «Seguridad de tu cuenta» se agregaron a las permitidas de una campaña Edil (`campaign-features.ts`), que
        también tiene Admin.
      - Visto en la QA, aparte de este punto (pendiente, sin programar): recién abierta la pantalla del
        coordinador, se vuelve a armar y un toque en «Salir» en el primer par de segundos se pierde (no sale «¿Cerrar
        sesión?»). La prueba `[sup-discreto-gente]` ahora toca hasta que sale la ventana; falta ver por qué se
        vuelve a armar la pantalla.
      - QA: `qa/escribe/e2e/59-dos-pasos-admin.spec.mjs` (`[adm2-flujo]` por la API con un Super Admin que existe
        solo en la copia, `[adm2-pantallas]` en pantalla). Las campañas que crea la QA nacen apagadas
        (`makeCampaign`), y `[sup-crear]` revisa que el interruptor salga prendido y lo apaga.
      - **Agregado (17 nov 2026), con «dale, hazlo así»; en main con «cuando pase súbelo a main»:** al revisar
        los cambios de la otra sesión se vio que lo que hace el propio Admin con su verificación no quedaba en el
        Historial de lo delicado. Ahora quedan
        «Activó la verificación en dos pasos» (al entrar), «Cambió el celular de su verificación en dos pasos» y
        «Sacó códigos de respaldo nuevos», con su equipo. Los ven él y el Super Admin; nunca se guardan los
        códigos. Lo del Super Admin sigue sin verse para el Admin. Servidor: `ADMIN_PHONE_CHANGED` y
        `ADMIN_NEW_CODES` en `sensitive-specs.ts` (rutas de `auth.controller.ts`) y la activación en
        `AuthService.setupConfirm`. `[adm2-flujo]` ahora también saca códigos nuevos, cambia de celular y revisa
        el Historial del Admin.

49. **Recuperar una cuenta eliminada (mismo usuario, mismo historial)** — **Hecho, en main (18 nov 2026; ADR 0013)**,
    con «dale» sobre la maqueta y lo recomendado; subido con «súbelo a main». Pedido del usuario: si quita a 3
    pedagogos y vuelven, que tengan el mismo usuario y no uno nuevo, sin tener que asignarles todo otra vez ni
    quedar con otro historial.
    - Maqueta (6 pantallas, con «dale, haz la maqueta»): https://claude.ai/artifact/AuX58XrAM8ReAioxAFvUA1
      (privada). Usa las palabras de la app: «Eliminar acceso» y un botón **«Eliminados»** junto a «Suspendidos»
      en «Usuarios con acceso» (en vez de «Cuentas quitadas»). La ventana de eliminar ya ofrecía «Mejor
      suspender»: solo cambia su texto («Queda en Eliminados: si vuelve, la recuperas…»), y a un líder o
      coordinador le dice que vuelve con «Generar credenciales». Digitadores y ayudantes: lo mismo en Cargas ›
      Digitadores. En la carga masiva por Excel no pregunta fila por fila: avisa al final qué nombres ya
      existieron.
    - Hoy: «Quitar la cuenta» borra solo la cuenta. Lo que hizo (visitas, fotos, llamadas, lo digitado) se queda,
      pero amarrado a su identificación interna (PED-…, LLA-…). Si se crea otra vez, nace otra persona con otro
      usuario (ej. «maria.pedagogo2»): el historial queda partido y hay que asignarle todo de nuevo. Al digitador,
      además, se le borran sus asignaciones. «Suspender» y «Reactivar» ya conservan todo, pero hay que elegirlo
      antes.
    - Propuesta:
      1. «Quitar la cuenta» la guarda en **«Cuentas quitadas»** (en Credenciales, con buscador y por partes), sin
         poder entrar. **«Recuperar»** le devuelve el mismo usuario, su historial, lo que tenía asignado (si alguien
         más ya lo tiene, se lo dice) y una contraseña nueva, que se muestra una vez, como «Nueva contraseña».
      2. Al crear una cuenta con el mismo nombre y rol de una quitada, EVE pregunta: «Ya existió MARÍA GÓMEZ como
         Pedagoga (quitada el 3 de octubre). ¿La recuperas con su mismo usuario e historial, o creas una nueva?».
      3. En la ventana de quitar: «¿Puede volver? Mejor suspéndela: no entra, pero conserva todo».
      4. Solo para los roles que no tienen cédula real (EVE les pone una identificación interna): Pedagogo,
         Pedagogo de afiliados, Llamador, Supervisor, Visor, Revisor, Digitador y Ayudante de coordinador. Líderes
         y coordinadores no (el usuario lo hizo ver el 17 nov): su cuenta va con su cédula y, al darle
         credenciales otra vez, sigue siendo la misma persona, con su historial y su gente. Tampoco el Admin ni el
         encargado de punto (esa cuenta es del punto de transporte, no de una persona). El digitador vuelve a
         ocupar cupo; si no hay, lo dice. Queda en el Historial de lo delicado («Recuperó la cuenta de…»).
      5. El usuario de una cuenta quitada queda reservado: nadie más lo recibe.
    - Por dentro: las quitadas van a una tabla aparte (con lo que tenían asignado), así las listas y conteos de
      hoy no cambian.
    - Decidido con «dale» (lo recomendado): (a) contraseña nueva al recuperar; (b) «Borrar TODAS las
      credenciales» también deja las de staff en «Eliminados»; (c) sin «Borrar para siempre».
    - **Cómo quedó programado:**
      - Servidor: tabla `removed_users` en cada campaña (`backend-eve/src/users/removed-account.entity.ts`) y
        `RemovedAccountsService`. Eliminar una cuenta de staff la pasa ahí en una transacción (no puede entrar);
        «Recuperar» la vuelve a crear con su mismo id, usuario e identificación y una contraseña nueva. Rutas solo
        del Admin: `/users/removed…` (Credenciales) y `/digitizers/removed…` (Digitadores, también en una Edil).
      - Distinto de la propuesta, al revisar el código: las asignaciones de pedagogos y llamadores **no se tocan**
        al eliminar (ya se quedaban donde estaban), así que vuelven solas y no hay «ya lo tiene otro». Al
        digitador sí se le quitan (como siempre), pero se guardan y vuelven, menos las de coordinadores o
        líderes que ya no existen (lo dice).
      - No se recupera si su usuario lo tiene otra cuenta, si es un digitador y el cupo está lleno, o si es un
        ayudante y su coordinador ya no está.
      - El usuario queda reservado en todas las campañas (`TenancyService.isUsernameTakenElsewhere`); también al
        restaurar un respaldo. «Borrar TODO» ya no borra la persona de una cuenta eliminada.
      - Pantallas: botón «Eliminados N» en Credenciales › Usuarios con acceso (con el mismo buscador y filtro de
        rol), sección «Eliminados» en Cargas › Digitadores › Equipo, `RemovedAccounts.jsx` (lista, «Recuperar»,
        resultado con «Copiar») y la pregunta «Ya existió» al crear un staff, un digitador o un ayudante con
        nombre. En la carga masiva por Excel avisa al final.
      - QA: `qa/escribe/e2e/60-eliminados.spec.mjs` (`[rec-…]`: pedagogo, usuario reservado, «Ya existió»,
        llamador, digitador y cupo, ayudante, pantalla y «Borrar TODAS») y la sección `rec` del checklist.

50. **«En línea» en Credenciales no cuadra** — **Hecho, en main (18 nov 2026)**, con «dale hazlo y lo subes a main». El usuario: «me salen 8
    [en línea] si no tengo a nadie» (Credenciales › Usuarios con acceso: el botón dice «En línea 1» y debajo «8 en
    línea ahora»).
    - Causa del 8: un error de programación en `CredentialsPanel.jsx` (`filteredUsers.filter(isOnline)`): la regla
      recibe la posición de la fila en vez de la hora, y cuenta a todos los que alguna vez entraron. El botón «En
      línea» sí está bien. Solo pasa ahí (revisadas las demás pantallas).
    - El 1 del botón: la cuenta del Admin. Si es él, está bien. Pero «Entrar como soporte» también lo marca en
      línea (el «sigo aquí» de la sesión de soporte pone la hora en la cuenta del Admin), aunque quien está es el
      Super Admin.
    - Propuesta: (1) «N en línea ahora» cuenta igual que el botón; (2) la sesión de soporte no marca al Admin en
      línea (ni le suma actividad); (3) en la lista, la fila de quien está mirando dice «Tú».
    - **Cómo quedó programado:** `CredentialsPanel.jsx` toma el número del mismo conteo del botón
      (`accountStatusCounts`) y pone «Tú» junto al nombre propio (`isMe` en `utils/accountStatus.js`, nunca dando
      soporte); `users.controller.ts` no llama `touchLastSeen` si la sesión es de soporte (`impersonatedBy`).
      Pruebas: `accountStatus.test.js`, `users.controller.spec.ts` y en la QA que mira `[cre-enlinea]`
      (`qa/e2e/credenciales-enlinea.spec.mjs`).

51. **Mapa de planeación: que se ponga al día solo** — **Hecho, en main (18 nov 2026)**, con «dale hazlo y lo subes a main». El usuario: «la
    actividad reciente siento que no se actualiza, toca darle refresh» y «revisa todas esas opciones del mapa al
    momento de actualizar».
    - Hoy: solo el panel «Actividad en vivo» (las últimas fotos) se pone al día solo, cada 8 s. Todo lo demás se
      carga una vez, al abrir el mapa o al cambiar el filtro de coordinador o líder: los puestos, sus colores en los
      4 modos («Prioridad», «Fotos aprobadas», «Subidas» y «Actividad reciente», que mira los últimos 30 minutos),
      los números del resumen, la lista de puestos y los «Cubierto» que marcan otros. La lista de un puesto y los
      «sin ubicar» se cargan al abrirlos.
    - Ojo al arreglarlo: el mapa se vuelve a encuadrar cuando cambia la lista de puestos (`FitAll`); al ponerse al
      día solo no debe mover el mapa ni cerrar lo abierto.
    - Propuesta: los puestos se ponen al día solos mientras la pantalla está a la vista (cada 30 s con «Actividad
      reciente», cada 60 s con los otros modos), sin parpadear, sin mover el mapa ni cerrar el puesto abierto; se
      pausa con la pestaña oculta o el celular bloqueado y se pone al día al volver. Arriba: «Actualizado hace 20 s
      · Actualizar». Antes de entregar, medir cuánto le cuesta al servidor con una base grande.
    - **Cómo quedó programado:** `MapPlanner.jsx` pide los puestos con `loadMap` y se pone al día solo con
      `useVisibleInterval` (`utils/mapRefresh.js`: 30 s con «Actividad reciente», 60 s con lo demás y siempre 60 s
      para los líderes, que son muchos). No se piden dos a la vez; si falla al ponerse al día, se queda lo de antes.
      `FitAll` encuadra solo al llegar los datos de un filtro nuevo, no al ponerse al día. «Actualizado hace… ·
      Actualizar» arriba de la lista.
    - Medido en la base de carga (287 769 afiliados, coordenadas puestas dentro de una transacción que se
      deshizo): el mapa completo de un Admin ~85 ms en el servidor (los puestos ~47 ms y los conteos ~35 ms); el de
      un coordinador o un líder, 20 a 40 ms.
    - Pruebas: `mapRefresh.test.js` y en la QA que mira `[map-actualizar]` (`qa/e2e/mapa-actualizar.spec.mjs`).

52. **Quitar los textos que explican la app de más** — **Cerrado (25 nov 2026): primera ronda en main (18 nov 2026)**, y lo demás se deja como está, con «dale hazlo así y lo subes a main» y «solo los muy obvios». El usuario,
    con una captura del aviso azul de Super Admin › Campañas: «dime los mensajes innecesarios, como si me estuvieras
    explicando la app, ejemplo «(perdió el celular)»… siento que es innecesario de más».
    - Hay unos 670 textos largos en las pantallas. Criterio propuesto: se quita lo que explica cómo funciona algo
      que la pantalla ya muestra, lo que repite el botón o el título, las aclaraciones entre paréntesis en botones
      y los detalles técnicos; se deja (corto) lo que avisa antes de borrar o de algo que no se deshace, lo que se
      muestra una sola vez (contraseñas), los errores y lo que dice qué hacer cuando algo falla.
    - Primera ronda propuesta: Super Admin (todas sus pestañas) y la verificación en dos pasos del Admin (lista
      en el chat del 18 nov). Después, las pantallas del Admin y luego las de campo, pantalla por pantalla.
    - **Primera ronda, hecha (solo los muy obvios):** al ver la lista, el usuario pidió quitar «solo los muy obvios».
      Se quitaron: el subtítulo «cada campaña es un universo aparte», el aviso azul de la verificación, «(perdió el
      celular)» del botón, «Se crea vacía…» y el texto bajo el interruptor al crear, los dos textos de Puntos de
      transporte, «Lo usan las campañas…» de Google Maps, «Una campaña revisa a otra…» y «Con «+ Nueva
      verificación»…» de Verificación, «Para entrar, EVE te pide…» de Seguridad, «Se arma en este computador…» de
      Respaldos, y en «Seguridad de tu cuenta» «La pidió el Super Admin…», «Dónde tienes tu sesión abierta…» y
      «Generar nuevos borra los de antes». Lo demás se dejó como estaba (las reglas de Integrar, lo de quitarle la
      verificación a un Admin, apagarla, eliminar una campaña, el modo discreto y los textos acortados).
    - **Cerrado (25 nov 2026):** se le pasó la lista de las pantallas del Admin (33 textos muy obvios) y el usuario
      decidió dejarlos: «olvida eso de los textos por ahora, ya está bien, si hay algo que cambiar yo te digo». No se
      vuelve a proponer; si quiere cambiar un texto, lo dice.

53. **Skill de seguridad** — **Fase 0 hecha y en main (18 nov 2026)**, por la sesión de seguridad
    (`claude/dreamy-mendel-nnvhaw`), con «dale, hazlo así» y «súbelo a main». **Fase 1, área 1 (aislamiento entre
    campañas) hecha (18–19 nov 2026), en la rama:** 8 confirmados, 1 por validar y 1 descartado (n.º 3 a 12 de
    `docs/seguridad/hallazgos.md`). **Áreas 4 y 2 hechas (23 nov 2026)** y **3, 6, 5 y 7 (24 nov 2026)** por la
    sesión de la rama `claude/ecstatic-maxwell-ky0tyy`. **Área 8 (costos y abuso) hecha (24 nov 2026)** por la sesión
    de `claude/dreamy-mendel-nnvhaw`: n.º 22 a 25. Falta el área 9.
    - **Fase 4 (a fondo, antes de montar): en curso desde el 25 nov 2026 en la sesión de `claude/dreamy-mendel-nnvhaw`**
      (el usuario: «le voy a decir la otra sección que lo haga»; a esa sesión: «haz la fase 4», con agentes: «Con agentes
      (Recomendado)»). Dos pasadas `deep` (corridas 3 y 4, la segunda con agentes nuevos que no ven la primera); los
      informes completos, fuera del repositorio. Mientras corre, esa sesión no cambia código de la app. Nota para quien
      la haga:
      - **Dónde va (27 nov 2026).** Pasada 1 (corrida 3) cerrada como parcial: 27 buscadores en tres vueltas, dos críticos
        de cobertura y pruebas acotadas en una copia local. El último crítico propuso 3 temas que **pasan obligatorios a la
        pasada 2** (lo que el servidor hace antes de pedir la sesión, lo que se acumula para todas las campañas con el uso
        diario, el doble clic engañoso desde otra ventana); la lista de lo que quedó por validar está en la fila de la
        corrida en `docs/seguridad/hallazgos.md`. **20 confirmados en la copia, n.º 28 a 47** de `docs/seguridad/hallazgos.md`
        (gravedad provisional: 1 alta, 9 medias y 10 bajas; dos saltan arreglos anteriores: el n.º 45 el del 25 y el 47
        el del 20), 12 más por validar sin probar todavía y una observación para el montaje (las campañas sin código de
        seguridad propio usan uno escrito en el programa). **Decisión del usuario (26–27 nov 2026):** no hacer la
        verificación independiente uno por uno de la pasada 1 (los verificadores se agrupan de a 3 si se hacen; «Agrupar
        (Recomendado)») y, con «Dale haz como tú me recomiendas»: terminar los buscadores que faltan y el crítico de
        cobertura, **corregir ya en tandas por área** (cuentas y entrada primero: n.º 28 a 33; datos de más: 34 a 39;
        código y respaldos: 40, 41 y 44; fotos: 42 y 43; avisos: 45 a 47), cada tanda explicada y con su «dale», y
        **dejar la pasada 2 (corrida 4) para cuando la app esté casi terminada**, antes de montar con datos reales. Al
        corregir, esta sesión sí cambia código de la app: antes de cada tanda junta main, vuelve a correr en la copia
        la prueba de cada hallazgo de esa tanda y no toca archivos que la otra sesión esté cambiando (el n.º 36, el
        rastro de eliminados, espera a que el punto 77 llegue a main). Los guiones de prueba y los informes completos
        quedan fuera del repositorio, en la carpeta temporal de la sesión.
      - **Ofrecido (28 nov 2026), sin respuesta todavía:** volver a correr, contra el código ya arreglado, las pruebas en la
        copia con que se confirmaron los n.º 28 a 47 (guiones en la carpeta temporal de la sesión de
        `claude/dreamy-mendel-nnvhaw`): ahora deberían fallar todas; si alguna sigue funcionando, un arreglo se puede
        saltar (como pasó con los n.º 20 y 25). Pendientes del usuario en la misma sesión: los puntos 81 y 82.
      - **Las tandas pasan a la sesión de `claude/ecstatic-maxwell-ky0tyy` (27 nov 2026).** El usuario a esa sesión: «mira
        lo que subió la otra rama, me haces una lista de los hallazgos que encontró y vamos solucionando por partes». Se le
        dio la lista de los 20 y se propuso la **tanda 1 (n.º 28 a 33, cuentas y entrada)**, todo en el servidor: (28) las
        cuentas de Admin no se eliminan desde la campaña, como ya pasa en la pantalla; (29) «Generar cuentas en bloque» solo
        crea Coordinador y Líder, y solo para quien lo es en la campaña; (30) el pase se reconoce por la cuenta, no solo por
        el usuario; (31) los intentos del código de seguridad se cuentan aparte de los de entrar; (32) la sesión del Super
        Admin y la de soporte se revisan también por su vencimiento; (33) la sesión del pase tiene que ser de esa misma
        cuenta y campaña. Cada uno con su prueba en la copia antes y después del arreglo.
      - **Tanda 1 hecha, en la rama (27 nov 2026)**, con «dale, hazlo así con la tanda 1». Los 6, solo en el servidor
        (`users.service.ts`, `jwt.strategy.ts`, `login-sessions.service.ts`, `login-attempts.service.ts` y quienes cuentan
        códigos: `security-code.service.ts`, `two-factor.service.ts`, `admin-two-factor.service.ts`,
        `notebook-admin.service.ts`). Al arreglar el n.º 31 salió que el mismo cruce también dejaba sin su código de dos
        pasos al Super Admin o a un Admin (escribiendo «2fa:usuario» en la entrada): ahora lo que se escribe al entrar se
        cuenta con «u:» adelante y cada código con su propia llave (`guardCode`). QA nueva
        `qa/escribe/e2e/73-cuentas-entrada.spec.mjs` (`[ent-generar-campo]`, `[ent-admin-cuentas]`, `[ent-pase-cuenta]`,
        `[ent-codigo-aparte]`, `[ent-sesion-vence]`): las 5 fallaban antes del arreglo, cada una justo en el hallazgo, y
        pasan después; el n.º 33 (necesita la llave de los pases) y lo demás, en las pruebas del servidor
        (`jwt.strategy.spec.ts`, `login-sessions.service.spec.ts`, `login-attempts.service.spec.ts`,
        `users.service.spec.ts`). Servidor 1.288 pruebas, compila, lint sin avisos nuevos. QA completa: la que mira 5.613
        bien y la que escribe 172 bien, 0 fallaron (18 saltadas, las de siempre). Al subir nadie tiene que volver
        a entrar; las pausas por intentos que estén corriendo se reinician.
      - **Tanda 2 hecha, en la rama (27 nov 2026)**, con «dale, sigue con la tanda 2» (n.º 34 a 39, datos de más): el mapa
        de los pedagogos (de líderes y de afiliados) trae solo el nombre, la cédula, dónde está y cuándo
        (`pedagogy/pedagogo-location.ts`); «Ver los N» de verificar otra campaña solo responde y cuenta a la gente que se
        verifica (`universeSql`); lo que hace el Super Admin como soporte o al restaurar personas sale como «Soporte de
        EVE» en el rastro de eliminados y en la ficha (`shared/support-name.ts`); al líder, de un afiliado ajeno siempre
        «no pertenece a tu lista», tenga o no foto; el archivo para instalar la app discreta solo sale para una dirección
        de la app (lo dice el navegador o la app con `from=` en la dirección del archivo), sin la dirección neutra de
        respaldo. QA nueva `qa/escribe/e2e/74-datos-de-mas.spec.mjs` (`[dat-mapa-pedagogos]`, `[dat-ver-los-n]`,
        `[dat-soporte-eliminado]`, `[dat-soporte-restaurado]`, `[dat-foto-ajena]`, `[dat-manifiesto]`): las 6 fallaban
        antes, cada una en su hallazgo, y pasan después. Servidor 1.290 y pantallas 875 pruebas; compilan; lint sin
        avisos nuevos. QA completa: la que mira 5.615 bien y la que escribe 178 bien, 0 fallaron.
      - **Tanda 3 hecha, en la rama (27 nov 2026)**, con «dale, sigue con la tanda 3» (n.º 40, 41 y 44, código y
        respaldos): el respaldo de antes de borrar ya no se salta si el código viene escrito distinto (con espacios);
        los borrados de Configuración (Borrar TODO, un coordinador, un líder, por lista de cédulas) y de Llamadas en
        bloque revisan el código con el guardia antes del respaldo, así sin el código no se guarda un respaldo para nada;
        el tope de 60 respaldos «antes de…» es por campaña (`capOwner`); las fotos de una campaña eliminada se van solo
        cuando ya no queda ningún respaldo guardado con ella (`photosGoneWith`; una copia subida no cuenta). QA nueva
        `qa/escribe/e2e/75-respaldos.spec.mjs` (`[res-codigo-espacios]`, `[res-sin-codigo]`, `[res-copia-subida]`): las
        3 fallaban antes, cada una en su hallazgo, y pasan después, con los borrados de Configuración y Llamadas de
        siempre. Servidor 1.290 pruebas (más las del tope por campaña y las fotos), compila.
      - **Tanda 4 hecha, en la rama (27 nov 2026)**, con «dale, sigue con la tanda 4» (n.º 42 y 43, fotos): al aprobar
        la foto del volante, pasa a su propio camino (`c<campaña>/afiliados/aprobadas/<cédula>.jpg`, `approvedKeyFor`),
        al que no apunta ningún permiso de subida, y se borra la del camino del líder; reconectar al volver a subir el
        afiliado trae la copia aprobada si su decisión guardada es «aprobada» (las aprobadas antes de este cambio, del
        camino de siempre). Al coordinador (y a la carga sin «Reemplazar»), con «Ya tiene foto» se le borra solo lo que
        acaba de subir, nunca la foto que la persona ya tiene. QA nueva `qa/escribe/e2e/76-fotos.spec.mjs`
        (`[fot-aprobada]`, `[fot-coordinador]`): las 2 fallaban antes y pasan después, con las de fotos de siempre
        (aprobar, revisor, «Borrar TODO» y volver a subir, el líder en el celular). Servidor 1.295 pruebas, compila.
        La QA completa cubre las tandas 3 y 4 juntas: la que mira 5.620 bien (0 fallaron, 18 saltadas) y la que escribe
        182 bien y 1 que falló por tiempo (`[act-crear] [act-admin] [act-borrar]`, Actividades en el computador: «0 de
        2» tardó más de 20 s con todo corriendo; no toca nada de estas tandas, y sola pasa en 4,9 s, con las 13 de
        Actividades bien).
      - **Tanda 5 hecha, en la rama (27 nov 2026)**, con «dale, sigue con la tanda 5» (n.º 45, 46 y 47, avisos al
        celular): el filtro de destinos de los avisos solo acepta la dirección escrita tal cual la deja el navegador (con
        «\» la librería que manda el aviso la leía distinto y el servidor llamaba a otra dirección); al activar los
        avisos, ese navegador deja de recibir los de las otras campañas (en un navegador compartido son de quien los
        activó último); «Cerrar las otras» también cierra las sesiones que ya se habían vencido; un equipo solo recibe si
        la sesión con que los activó sigue ahí sin cerrar (antes, cerrado con «Cerrar», volvía a recibir cuando se
        limpiaba su sesión a los 30 días). QA nueva `qa/escribe/e2e/77-avisos.spec.mjs` (`[avi-destino]`,
        `[avi-navegador-compartido]`, `[avi-cerrar-vencida]`, `[avi-cerrada-30-dias]`, esta última con la consulta de
        verdad del servidor en la copia): las 4 fallaban antes y pasan después, con las de Transporte, sesiones y dos
        pasos. Servidor 1.297 pruebas, compila. QA completa: la que mira 5.622 bien y la que escribe 187 bien, 0 fallaron
        (esta vez también la de Actividades). **Con esta tanda quedan arreglados los 20 de la pasada 1 (n.º 28 a 47).**
        Siguen pendientes los 12 «por validar» de la pasada 1 y la pasada 2 (para cuando la app esté casi terminada).
      - **Por validar 1 a 3 (cuentas y permisos) hechos, en la rama (27 nov 2026)**, con «dale, empieza por cuentas y
        permisos». Primero se probaron en la copia (`qa/escribe/e2e/78-cuentas-permisos.spec.mjs`), con el código de
        antes: **los tres eran reales**, y quedan como hallazgos n.º 48, 49 y 50 (`docs/seguridad/hallazgos.md`).
        - n.º 48: el Admin, sin el código de seguridad, le daba contraseña nueva a un Visor (una por una, en bloque o al
          recuperar su cuenta de «Eliminados»), entraba como él y leía sus notas privadas (desde el Admin, abrirlas sí
          pide el código). Ahora `CODE_TO_RESET` / `resetNeedsCode` en `users/users.service.ts`: el Visor, como el
          Admin, se restablece solo de a uno y con el código; en bloque sale «Es Visor: se restablece sola, con el código
          de seguridad»; recuperarlo pide el código (`removed-accounts.service.ts`, la vista previa dice `needsCode`).
          En las pantallas, la ventana de «Restablecer» del Visor y la de recuperar piden el código y explican por qué
          (Credenciales y Eliminados). El auxiliar del Visor no lo pide: el Admin ya ve su contraseña y el auxiliar solo
          ve sus propias notas.
        - n.º 49: el auxiliar del Visor, al «quitar» de una reunión suya una invitada de una reunión del Visor, no
          quitaba nada de la reunión pero sí le borraba el contacto al Visor; y con el Visor suspendido o eliminado
          seguía usando «buscar a quién traer», las caras y «ya está en EVE». Ahora el contacto se va solo si la invitada
          de verdad estaba en esa reunión (`removeGuest` devuelve `gone`) y las tres rutas revisan primero a su Visor
          (`actors.of`); una prueba del servidor revisa que **todas** las rutas de la libreta lo hagan.
        - n.º 50: el cupo de digitadores se pasaba con pedidos a la vez (cupo 2, ocho pedidos juntos: 8 digitadores).
          Ahora contar y crear, y contar y recuperar de «Eliminados», van de a uno por campaña con un candado de Postgres
          (`digitizers/digitizer-quota-lock.ts`, llave 724 394 con el número de campaña; sirve con varios servidores).
        - Las 5 pruebas en la copia fallaban antes y pasan después, también la de pantalla (`[val-visor-pantalla]`).
          Servidor 1.306 pruebas y pantallas 875, lint y compilación bien. Revisado en el navegador en computador y
          celular (solo mirando, con «Eliminados» de mentira en el navegador): las dos ventanas piden el código, el botón
          de recuperar está apagado sin el código y un código malo da el aviso sin cerrar la ventana. QA completa:
          la que mira 5.631 bien (0 fallaron, 18 saltadas) y la que escribe 192 bien, 0 fallaron. Al capturar en el computador, el primer «Restablecer» fue el del Revisor de la base de prueba
          local (a los demás roles se les da la contraseña sin preguntar): se le devolvió la de la QA; la línea del
          Historial de ese cambio se quedó, porque es lo que pasó. Quedan 9 «por validar»; los siguientes, los de
          respaldos (4 y 5).
      - **Por validar 4 y 5 (respaldos) hechos, en la rama (27 nov 2026)**, con «dale, sigue con los de respaldos».
        Probados primero en la copia con el código de antes (`qa/escribe/e2e/79-respaldos-restaurar.spec.mjs`): **los dos
        eran reales**; quedan como hallazgos n.º 51 y 52.
        - n.º 51: restaurar un respaldo de una campaña devolvía lo de entrar de ese momento. Una contraseña que se cambió
          después volvía a servir (y la de hoy no), la cuenta suspendida quedaba activa, la que se quitó volvía a entrar, y
          volvían los dos pasos del Admin y el código de seguridad de antes. Ahora (`backups/restore-access.ts`), en la
          misma transacción de restaurar: las cuentas que hoy existen (por su usuario) se quedan con su contraseña, su
          suspensión, su plazo y sus dos pasos de hoy (la versión de sesión nunca baja); las que hoy no están vuelven
          **suspendidas** y con sus sesiones cerradas (el Admin las reactiva en Credenciales si deben seguir; el Admin de
          la campaña no se suspende); el código de seguridad es el de hoy. Una campaña eliminada que vuelve, vuelve como
          estaba (no hay un «hoy»). Lo dice la ventana de restaurar. «Restaurar personas» con su cuenta: la cuenta vuelve
          suspendida, aunque hoy casi nunca vuelve una, porque su usuario sigue apartado para la campaña (n.º 8) y se
          salta con «ya lo tiene otra cuenta»; por ese camino no se pudo confirmar, la regla se dejó igual por si acaso.
        - n.º 52: un archivo alterado con la campaña n.º 0, un negativo o un número enorme se subía; al restaurarlo
          quedaba una campaña a medias en la lista y desde ahí el Super Admin no veía sus campañas (error) y el Admin de una
          campaña nueva no entraba. Ahora, al leer el archivo (`inspectBackup` en `backup-format.ts`), cada campaña debe
          tener un número entero de 1 a 1.000.000 sin repetirse y un tipo que exista, y cada tabla debe ser de lo
          compartido o de una de sus campañas: si no, «El respaldo trae un número de campaña que no es válido». Y si algo
          falla al volver a crear una campaña, se quita lo que alcanzó a crear (`recreateMissing` y `dropHalfCreated` en
          `backups.service.ts`).
        - Las pruebas en la copia: `[val-restaurar-acceso]` y `[val-restaurar-numero]` fallaban antes y pasan después;
          `[val-restaurar-eliminada]` (una campaña eliminada vuelve bien) y `[val-restaurar-persona-cuenta]` cuidan que no
          se dañe lo de siempre. Servidor 1.311 pruebas y pantallas 875, lint y compilación bien. Revisada en el navegador
          (computador y celular, solo mirando) la ventana de restaurar con su texto nuevo. QA completa: la que mira 5.636 bien (0 fallaron, 18 saltadas) y la que escribe 191 bien y 2 que fallaron por tiempo, sin tocar nada de esta tanda: `[act-crear]` («0 de 2» tardó más de 20 s con todo corriendo, como ya había pasado; con todas las de Actividades juntas, las 13 bien) y `[sup-2fa-activar]` (el código de la app cambió en medio; solas, las 4 de los dos pasos del Super Admin bien). Chequeo de escala con la base grande: 90 revisadas, 0 fallas y los 7 avisos de siempre.
          Quedan 7 «por validar»; los siguientes, verificar otra campaña e integrar (6 y 7).
      - **Por validar 6 y 7 (verificar otra campaña e integrar) hechos, en la rama (28 nov 2026)**, con «dale, sigue con
        verificar otra campaña e integrar». Probados primero en la copia con el código de antes
        (`qa/escribe/e2e/80-verificar-integrar.spec.mjs`): **los cuatro casos eran reales**; quedan como n.º 53, 54 y 55.
        - n.º 53: al pasar la verificación a otro destino, lo aprobado para el de antes entraba al nuevo sin que nadie de
          ahí lo revisara. Ahora el estado de cada persona (`effectiveStatusSql`/`statusesSql` en `verify-rules.ts`) mira
          para qué destino se decidió: lo de otro destino vuelve a «por verificar» (la destino de hoy sale de la
          verificación, `currentDestinationSql`). El aviso de «Nueva verificación» lo dice: «Lo ya decidido se guarda, pero
          no cuenta para «X»: allá se verifica otra vez».
        - n.º 54: con la campaña de origen suspendida, su verificador (y el admin de la destino) la seguían viendo y
          cambiando; eliminada y restaurada, su verificación volvía a quedar abierta sola. Ahora `verifierAccess` y la
          entrada del admin destino piden que la de origen esté activa (vuelve sola al reactivarla), y la lista del
          verificador no la muestra; al eliminar una campaña se quita su verificación, como origen y como destino, con su
          equipo, paquetes y coordinadores fijos (`forgetCampaign`); al arrancar se quitan las de campañas que ya no
          están. Restaurada, el Super Admin la vuelve a prender.
        - n.º 55: integrar pasaba nacimiento, sexo y foto de registro como estaban al integrar, aunque hubieran cambiado
          después de aprobar (la huella solo cubría nombres, teléfonos, correo y dirección). Ahora la huella cubre todo
          lo que pasa al integrar. Para no devolver a «por verificar» lo ya decidido, al arrancar se pasa a la huella
          nueva lo que conserva la de antes (`fingerprintUpgradeSql`); lo que ya había cambiado sigue por verificar. Lo
          devuelto («Devolver para corregir») no mira la huella: sigue devuelto mientras la campaña de origen pone la
          foto nueva o corrige, y vuelve con «Ya lo corregí» como siempre.
        - Queda un riesgo pequeño, anotado: si la campaña de origen cambia a alguien justo en los segundos en que se está
          integrando, entra el cambio (integrar lee lo aprobado y después copia). No se cerró con un candado sobre toda la
          campaña porque frenaría a la de origen mientras se integra.
        - Medido con la base grande (291 mil personas en la campaña de origen; solo leyendo): contar el estado de todas
          tarda lo mismo que antes (0,6–0,7 s); en el peor caso, todas ya decididas (en una transacción que se deshizo),
          1,2–1,5 s antes y 1,6 s ahora.
        - Pruebas en la copia: `[val-verif-destino]`, `[val-verif-suspendida]`, `[val-verif-restaurada]` y
          `[val-verif-huella]` fallaban antes y pasan después; `[val-verif-huella-vieja]` cuida el paso a la huella nueva
          (con la misma consulta del arranque). Las de verificar que ya había (también devolver por la foto) pasan.
          Servidor 1.315 pruebas y pantallas 875, lint y compilación bien. Revisado en el navegador (computador y
          celular) el aviso nuevo. QA completa: la que mira 5.640 bien (0 fallaron, 18 saltadas) y la que escribe 200 bien y 1 que falló por tiempo, sin relación con estos cambios: `[act-crear]` (Actividades: «0 de 2» tardó más de 20 s con todo corriendo; con todas las de Actividades juntas, las 13 bien). Ya falló así en 3 de las últimas 4 QA completas: conviene arreglar esa prueba aparte. Quedan 5 «por validar» (fotos, puestos y censo: 8 a 10;
          pantallas: 11 y 12).
      - **Por validar 8 a 10 (fotos, puestos y censo) hechos, en la rama (28 nov 2026)**, con «dale, sigue con fotos,
        puestos y censo». Dos se confirmaron (n.º 56 y 57) y uno se descartó:
        - n.º 56 (tema 8): al quitarle el censo a una campaña, sus afiliados quedaban sin puesto ni mesa, pero la
          distancia a pie seguía guardada, y su llave (`walkKey`) lleva las coordenadas del puesto. No salía en ninguna
          pantalla (el servidor solo da los metros si hay puesto), pero seguía en la base y en los respaldos. Ahora
          `CLEAR_CROSS`/`STILL_CROSSED` (`census/census-switch.ts`, lo que usan quitar el censo, integrar y restaurar)
          también borran `walkMeters`, `walkSeconds`, `walkKey` y `walkAt`; al devolverle el censo y cruzar, se vuelve a
          medir. Prueba en la copia `[val-censo-distancia]` (`qa/escribe/e2e/81-censo-distancia.spec.mjs`): fallaba antes
          y pasa después, con las de censo y distancia a pie. Medido con la base grande: contar lo que recorre «Quitarle el
          censo» (287 mil afiliados) tarda lo mismo, unos 25 ms.
        - n.º 57 (tema 9): si fallaba copiar una foto al integrar, el registro del servidor anotaba la cédula y el error
          crudo (con el camino de la foto, que también la lleva). Ahora dice a qué campaña y por qué, con
          `safeErrorText` (tapa los números) y sin la cédula (`platform/integration-photos.ts`). Prueba del servidor: con
          una copia que falla, el registro no lleva la cédula ni números largos (fallaba antes, pasa después).
        - Tema 10, descartado: los puestos que se arman solos (`source = 'derived'`) salen del cruce con el censo oficial
          o de los registros a mano del censo, que solo sube el Super Admin; no llevan nada de ninguna campaña. Lo que una
          campaña cambia de un puesto ya es solo suyo (n.º 9). Lo más que otra campaña puede notar es que existe un puesto
          fuera del catálogo en su ciudad, que es información del censo.
        - Servidor 1.316 pruebas, lint y compilación bien. QA completa: la que mira 5.641 bien (0 fallaron, 18 saltadas) y la que escribe 201 bien y 1 que falló por tiempo, sin relación con estos cambios: `[lib-agregar]` (Mi libreta: el botón de la reunión no salió a tiempo con todo corriendo; con todas las de la libreta juntas, las 9 bien). Quedan 2 «por validar»: las
          pantallas (11: protección contra marcos de otro sitio; 12: lo que queda guardado en el celular).
      - **Por validar 11 y 12 (pantallas) hechos, en la rama (28 nov 2026)**, con «dale, sigue con las pantallas». Los
        dos se confirmaron (n.º 58, 59 y 60):
        - n.º 58 (tema 12, la cola sin señal): si mientras subía lo guardado sin señal la persona salía y otra entraba en
          la misma pestaña (con la señal floja, una subida tarda), lo que faltaba seguía subiendo con la cuenta de la que
          entró. En la copia, un afiliado digitado por el digitador de una campaña entró a otra campaña (el mismo líder
          estaba en las dos). Pasaba en las cinco colas: digitar (`useOfflineQueue`), actividades (`activityQueue`),
          fotos de personas (`usePersonPhotoQueue`), la libreta y sus fotos (`notebookSync`) y el punto de transporte
          (`transportQueue`). Ahora `signedInAs` y `mustBeSignedIn` (`utils/offlineQueue.js`) revisan antes de cada envío
          (también entre los pasos de una foto: `before` en `utils/photoUpload.js`) que siga adentro quien lo guardó; si
          no, lo que falta queda guardado como cuando no hay señal y sube cuando esa persona vuelve a entrar, a su
          campaña.
        - n.º 59 (tema 12, lo guardado en el equipo): a quién se escogió en Distancia (`eve.walk`, con cédulas de
          coordinadores) quedaba sin dueño y no se borraba al salir: al Admin de otra campaña que entraba después le
          salían esas cédulas. Lo del punto de transporte (`eve-punto:…`: líderes, placas y celulares de conductores) solo
          se borraba con su botón de salir: quedaba si la sesión se cerraba sola o se salía desde «¿Quién usa este
          celular?». Ahora los dos van en las llaves con dueño de lo que se guarda en el equipo (`keptKey`,
          `utils/offlineData.js`), que se borran al salir y cuando entra otra persona (`forgetKept`), y las llaves viejas
          se borran donde hayan quedado. Cambia, a propósito: lo escogido en Distancia ya no se recuerda después de salir,
          y el encargado del punto vuelve a decir quién usa el celular la primera vez con esta versión.
        - n.º 60 (tema 11): las pantallas no tenían protección contra marcos de otro sitio (otra página podía meter EVE
          en un marco invisible para engañar a alguien con clics encima) ni los otros encabezados de seguridad. Nuevo
          `frontend-eve/vercel.json`, solo con encabezados para todas las rutas: `X-Frame-Options: SAMEORIGIN`,
          `Content-Security-Policy: frame-ancestors 'self'` (nada más de CSP, para no romper Google Maps ni las fotos),
          `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (lo que ya hace el
          navegador; no rompe claves de Google limitadas por sitio) y `Permissions-Policy` (cámara y ubicación solo para
          EVE, sin micrófono). `vite.config.js` lee el mismo archivo y manda los mismos en local, para probar lo que queda
          montado. El marco propio para imprimir un PDF (`ExportPreview.jsx`) es del mismo sitio y sigue andando. Falta ver
          en Vercel que salgan (anotado en `docs/por-checar-al-montar.md`).
        - Pruebas en la copia, en el navegador (`qa/escribe/e2e/82-pantallas.spec.mjs`): `[val-cola-otra-persona]` (sale
          y entra otra persona mientras sube: lo que falta no sale con su cuenta ni entra a su campaña, y sube a la suya
          cuando vuelve quien lo digitó), `[val-distancia-salir]` y `[val-marcos]` (otro sitio mete EVE en un marco y el
          navegador no la muestra). Las tres fallaban antes y pasan después. Y pruebas de las pantallas para
          `signedInAs`, `mustBeSignedIn` y `forgetKept` con las llaves nuevas y las viejas.
        - Sin medir con la base grande: no cambia nada que muestre, cuente o baje «de todos» (la revisión antes de cada
          envío lee la cuenta guardada en el equipo, sin ir al servidor).
        - Pantallas 879 pruebas, lint (solo los 2 avisos de siempre) y compilación bien; el servidor no cambió. QA
          completa: la que mira 5.645 bien (0 fallaron, 18 saltadas) y la que escribe 205 bien (0 fallaron). Las tres
          pruebas nuevas, en `qa/checklist.json`.
        - Con esto no queda ningún «por validar» de la pasada 1 de seguridad; quedan los grupos de costos y de que el
          servidor aguante, y la pasada 2. Observación para la pasada 2: una respuesta vieja de la cuenta anterior que
          llega tarde con «sesión terminada» puede sacar a quien entró después en la misma pestaña (solo vuelve a entrar;
          no ve ni sube nada de la otra).
      - **Qué es:** auditoría `deep` de toda la app, dos veces (la segunda desde cero, sin mirar la primera), sobre el
        código ya arreglado. Sale el visto bueno de seguridad para montar con datos reales (`docs/plan-seguridad.md`,
        fase 4). Busca sobre todo lo que no se ve área por área: caminos que juntan dos partes (soporte + descargas,
        restaurar + integrar, verificar otra campaña + cambiar de destino, varias pestañas + sin señal…) y que los 26
        arreglos no se puedan saltar por otro lado.
      - **Cómo:** con los skills `eve-seguridad` (manda) y `security-audit`, y sus reglas: solo en local, lo que
        escribe sobre una copia que se borra (patrón `copia-y-sondeo.sh`: copia de `evesim`, servidor en el puerto
        3200, el sondeo con la QA), nada contra Railway ni datos reales, nunca claves ni cédulas a la vista, informes
        completos fuera del repositorio y solo el resumen en `docs/seguridad/hallazgos.md`. La auditoría no arregla:
        cada hallazgo se le explica al usuario con su propuesta y se arregla con su «dale».
      - **Estado al empezar:** 27 hallazgos; los 26 que se podían arreglar en código, arreglados y en main (o
        descartados: 12 y 18; el 11 era el mismo del 20); el n.º 5 se cierra al montar (`CENSO_FULL=true` antes de
        cargar el censo real, ver `docs/por-checar-al-montar.md`). Los números nuevos siguen desde el n.º 28.
      - **Piezas nuevas que hay que conocer** (de los arreglos de esta tanda): `tenancy/campaign-numbers.ts` (el número
        de campaña no se repite), `backups/foreign-photos.ts` (restaurar sin fotos de otra campaña),
        `tenancy/username-owners.ts` (usuario único: tabla `public.username_owners` y su trigger; candado 724.393),
        `voting-places/campaign-places.ts` (los puestos como los ve cada campaña), `campaign_verify_records."destinationId"`
        (cada decisión con su destino). Ojo con los candados de la base: un número que no use nadie.
      - **Cuidado con la QA:** la que escribe compila el servidor desde lo que haya en el disco al arrancar; no cambiar
        código mientras corre.
    - **Dónde quedamos (para la otra sesión; al día el 24 nov 2026).** Todo lo de la rama
      `claude/ecstatic-maxwell-ky0tyy` está en main.
      - **Auditoría:** área 1 (la otra sesión), área 4 (datos sensibles: n.º 13 alto y n.º 14 medio), área 2 (permisos
        por rol: sin hallazgos, 3.718 intentos de escribir con un rol sin permiso sobre una copia, todos 403), área 3
        (entrada y sesiones: n.º 15 medio, n.º 16 y 17 bajos), área 6 (descargas e informes: sin hallazgos, n.º 18
        descartado), área 5 (archivos: n.º 19 medio), área 7 (pantallas: n.º 20 y 21, bajos) y área 9 (servidor y
        montaje: n.º 26 alto); del área 1, varias pestañas (n.º 27, bajo). **La fase 1 queda completa.** **El área 8 (costos y abuso) la hizo la otra sesión**
        (la de `claude/dreamy-mendel-nnvhaw`; el usuario, 24 nov: «el área 8 se lo voy a dejar al otro»), con el skill
        de seguridad y sus reglas, sin agentes y todo sobre la copia local de la base grande con un Google de mentira:
        **n.º 22 (medio)** Pedagogía › ubicar líderes gasta Google aunque el Super Admin lo apagó para la campaña;
        **n.º 23 (bajo)** reintentar las direcciones que fallan las vuelve a pagar y una campaña puede usar todo el cupo
        del mes; **n.º 24 (medio)** los informes por coordinadores del punto 68 se arman cada vez y sin turno (8 a la vez:
        16 s, los demás esperan 5,6 s, el servidor llega a 2 GB); **n.º 25 (bajo)** los avisos al celular se mandan a
        cualquier dirección https que diga el equipo. Bien: el Excel del mapa (sale por partes), el tope de lo que llega,
        los intentos de entrar, las páginas de las listas, los avisos en vivo, los trabajos largos, lo que piden las
        pantallas solas y el límite del digitador. Para el área 9: con varios servidores, el límite del digitador y la
        memoria de los informes cuentan en cada uno aparte.
      - **Arreglados y en main:** n.º 1 y 2 (18 nov), n.º 13 y 14 (23 nov), el guardia de roles y los n.º 15, 16 y 17
        (24 nov), el n.º 19, los n.º 20 y 21 (24 nov) y los n.º 22 a 25 (24 nov, punto 72, por la sesión de
        `claude/dreamy-mendel-nnvhaw`, con «dale, arregla los 4» y «súbelo a main»). **Pendientes de arreglar (fase 2):**
        ninguno: el n.º 5 se cierra al montar (el 3, el 4, el 6, el 7, el 8, el 9, el 10, el 26 y el 27, en main; el 11,
        resuelto con el 20).
      - **n.º 5, decisión del usuario (25 nov 2026):** `CENSO_FULL` no estaba en Railway (el censo está recortado). Se
        le recomendó ponerla (cierra el n.º 5 sin código y además el que se digita después de cargar el censo ya no sale
        «No encontrado», y el % de cobertura del mapa sale de verdad; 2 millones de registros ≈ 200 MB, medido con datos
        de mentira). La creó y después prefirió esperar: «no quiero que la base guarde toda esa info todavía porque me va
        a cobrar… probarlo ya en el railway oficial, déjalo apuntado». Mientras no haya datos reales no expone a nadie.
        Queda en `docs/por-checar-al-montar.md`: al montar, `CENSO_FULL=true` antes de cargar el censo real (y si el
        disco no alcanza, el arreglo en el código). La variable se queda puesta en Railway y el censo no se vuelve a
        cargar hasta el montaje («lo voy a dejar ahí, no voy a cargar censo, yo ya sé»). Ninguno se arregla sin el «dale» del usuario. Los n.º 22 a 25 tocan
        Pedagogía, `google-maps/`, `affiliates/`, `people/` y los avisos de transporte (`transport-push.service.ts` y la
        prueba `[trp-avisos]`, que ahora usa una dirección de un servicio de avisos).
      - **Piezas nuevas que hay que respetar al programar** (punto 72): los armados pesados que no se comparten van por
        un turno (`shared/turns.ts`, como `SCOPED_REPORT_TURNS`); lo que gaste Google revisa el interruptor de la
        campaña (`GoogleUsageService.campaign()`, aviso `GOOGLE_OFF_MESSAGE`); los avisos al celular solo van a
        `isPushEndpoint()`.
      - **Pieza nueva que hay que respetar al programar** (n.º 15): todo lo que pida el código de seguridad de la
        campaña lo revisa con `SecurityCodeService.assert()` (`tenancy/security-code.service.ts`), nunca comparándolo
        a mano: así cuenta los intentos (5 malos, 15 minutos) y anota el 5.º en el Historial. Las rutas con el guardia
        `RequireSecurityCode` ya lo usan.
      - **Esperaban respuesta del usuario (respondidas el 23 nov 2026, punto 69):** (1) «dale» al arreglo de una línea
        del guardia de roles para que lea también un `@Roles` puesto sobre el controlador (observación del área 2; hoy no
        hay hueco) — **«sí»**: lo hace la sesión de seguridad (toca `auth/`, junto al área 3 que sigue); (2) si el
        Supervisor sigue editando y borrando en Organización o solo consulta — **«edita y borra, déjalo como está, para
        eso fue creado»**: no se cambia nada y la tabla de roles (§3) ya lo dice.
      - **Piezas nuevas que hay que respetar al programar** (desde los arreglos n.º 13 y 14):
        - El servidor ya **no publica `uploads/`** (`main.ts`): nada se sirve desde el disco sin pasar por una ruta con
          sesión; las fotos van por Amazon con permisos firmados. La QA lo cuida (`qa/api/01-auth.test.mjs`).
        - Los errores que nadie atrapa pasan por `shared/safe-exceptions.filter.ts`: la respuesta es la de siempre y el
          registro lleva solo ruta, tipo de error, código de Postgres y dónde pasó. **Para registrar un error a mano,
          `safeError(err)` de `shared/safe-error.ts`**, nunca `console.warn('…', err)` con el error entero (imprime la
          consulta y sus valores: cédulas, celulares, direcciones).
        - `Person.checkBirthDate()` (antes de guardar a una persona con `save`): la fecha vacía queda vacía y una que no
          es año-mes-día responde «La fecha de nacimiento no es válida…» (400). Lo que guarda con `update` o SQL a mano
          no pasa por ahí.
      - Los informes completos de las corridas 2 y 4 quedaron fuera del repositorio (en la carpeta temporal de esta
        sesión, como pide la regla); lo que hace falta para seguir está aquí y en `docs/seguridad/hallazgos.md`.
    El usuario preguntó si hacerlo ya o al terminar la app. Recomendación: hacerlo ya, pequeño, y que crezca con la app; la revisión a fondo, al final,
    antes de montar con los datos reales.
    - Un skill (`.claude/skills/seguridad/`) que se corre en cada entrega: revisa lo que cambió contra una lista
      fija de EVE (quién puede usar cada ruta, que una campaña no vea otra, que no se filtren cédulas, claves ni
      códigos, límites de intentos, archivos que se suben, lo que se guarda en el navegador) y prueba en local los
      ataques de siempre (como la revisión de octubre, 38 ataques). Dice lo que encontró en palabras simples.
    - Ya existen piezas que reusa: el retrato de permisos por ruta (`route-security.spec.ts`) y la QA.
    - **Plan de trabajo: `docs/plan-seguridad.md`** (18 nov). Con el skill de Cloudflare
      (https://github.com/cloudflare/security-audit-skill, MIT) más uno de EVE encima; en fases (preparar, primera
      auditoría por áreas, arreglos, revisión rápida en cada entrega, a fondo antes de montar). Con «súbelo a main y
      al otro Claude le digo que empiece la primera fase»: la auditoría la hace la otra sesión (dueña de
      `.claude/skills/`, `docs/seguridad/` y el plan); la de la rama `claude/ecstatic-maxwell-ky0tyy` sigue con lo
      demás y, cuando el skill exista, corre la revisión rápida sobre lo suyo antes de subir a main.
    - **Fase 0 (18 nov):** el skill de Cloudflare va sin cambios en `.claude/skills/security-audit/` (versión fija, commit
      `c1c8a8c`; `ORIGEN.md` dice qué se revisó antes de agregarlo: `SKILL.md` completo, los dos validadores solo
      leen archivos, las guías sin comandos ni enlaces raros). Encima, `.claude/skills/eve-seguridad/SKILL.md`: las
      reglas de EVE (solo en local, nada a la vista, informes fuera del repositorio, la auditoría no arregla, código de
      afuera no se corre), qué es lo delicado en cada una de las 9 áreas y dónde está en el código, lo que ya existe y la
      lista corta de cada entrega. Además `docs/seguridad/modelo-de-amenazas.md` y `docs/seguridad/hallazgos.md`
      (vacío). Las pruebas propias del skill de Cloudflare no se corrieron (el permiso de ejecutar código bajado de
      internet quedó negado).
    - **Fase 1, área 1 (18–19 nov):** con «dale» (área 1 primero, agentes en paralelo y permiso para los dos
      validadores de Cloudflare). Perfil `standard`, 32 agentes: 8 buscadores leyeron el código, cada posible hueco
      se probó en una copia local (`evesim_audit`, servidor en otro puerto, baldes propios del simulador, campañas
      de prueba, sin Google) y cada hallazgo pasó por un verificador y una revisión final independientes. Los
      informes completos quedaron fuera del repositorio, en la carpeta temporal de la sesión. Lo que salió, en
      palabras simples (gravedad media salvo el último):
      - n.º 3: al restaurar una campaña borrada, la numeración vuelve atrás y una campaña nueva puede quedarse con
        el número de otra borrada y con lo que dejó (Historial, solicitud de digitadores, fotos y su enlace de
        verificar). Propuesta: que la numeración nunca vuelva atrás y limpiar los enlaces y sesiones al borrar.
      - n.º 4: restaurar un respaldo subido confía en el archivo («Lo compartido» acepta cualquier tabla; las fotos
        pueden apuntar a otra campaña). Propuesta: solo las tres tablas que trae un respaldo y quitar las fotos que
        no sean de esa campaña.
      - **Arreglo de los n.º 3 y 4, en la rama (24 nov 2026)** con «Dale continúa con los arreglos» (la primera de
        las 4 entregas que quedaban: 3 y 4; 8; 9 y 10; 5):
        - n.º 3 (`tenancy/campaign-numbers.ts`, `keepCampaignNumbersAhead`): el contador de campañas solo sube. Antes
          de crear una campaña y al restaurar queda en el mayor número usado: las campañas, sus carpetas `campaign_N`
          y toda columna `campaignId`, `sourceId` o `destinationId` de lo compartido (Historial, Movimientos,
          sesiones, solicitudes de digitadores, lo de Google, verificar otra campaña…). Antes, restaurar ponía el
          contador en la mayor campaña que existía. Lo que dejó una campaña borrada se queda con su número (si se
          restaura, es ella misma); nadie más lo vuelve a recibir.
        - n.º 4 (`backups/foreign-photos.ts`, `dropForeignPhotos`, y `backups.service.ts`): de lo compartido solo se
          cargan las tablas de `GLOBAL_BACKUP_TABLES` (puestos, registros a mano del censo, barrios); otra tabla que
          traiga el archivo se salta y queda en «tablas saltadas». Al restaurar una campaña se quitan los caminos de
          fotos que son de otra campaña (`c<otra>/…`) en todas sus columnas de fotos (las que terminan en
          `photoPath`, hoy 10): la persona o el afiliado queda sin esa foto (el afiliado vuelve a «pendiente»); las
          filas que son solo una foto (de una reunión, una ronda de Pedagogía de Afiliados, una entrega de actividad)
          se borran. «Restaurar personas» tampoco trae una foto de otra campaña (aunque exista en Amazon). La
          ventana de Restaurar dice «N fotos eran de otra campaña y no se restauraron». Al usar EVE nunca se guarda
          una foto de otra campaña (cada pantalla revisa la suya e integrar las copia), así que un respaldo de
          verdad no pierde nada.
        - Probado en una copia de la base (se borró): crear dos campañas, darle a la más nueva un enlace de verificar,
          borrar las dos, restaurar la vieja y crear otra: la nueva recibe un número nuevo (antes, el de la borrada);
          con un rastro en el Historial de un número más alto, la nueva sale después. Un respaldo alterado (una tabla
          de enlace de verificar entre dos campañas y una persona con la foto de otra campaña que sí está en Amazon)
          se sube y se restaura: el enlace no aparece y la foto se quita (19 de 19 bien). El limpiador, contra
          Postgres en una transacción que se deshace: columnas que aceptan vacío y que no, `c999910/` no pasa por
          `c99991/`, los caminos viejos no se tocan. Pruebas: `campaign-numbers.spec.ts` (4) y `foreign-photos.spec.ts`
          (3); servidor 1.251, pantallas 856. En el navegador (computador y celular, la restauración interceptada para
          no escribir): el resumen con singular y plural, sin nada cortado.
        - Medido con la base grande (287.769 afiliados, 291.167 personas): quitar fotos de otra campaña tarda 272 ms
          en esa campaña (todo dentro de la restauración) y el contador 17 ms antes de crear una.
        - QA completa: la que mira 5.540 bien, 0 fallaron (18 saltadas, las de siempre); la que escribe 165 bien, 0
          fallaron (incluye `[sup-restaurar]`). **En main (24 nov 2026)** con «subelo a main y continua».
      - n.º 5: con el censo recortado (`CENSO_FULL` sin poner), una campaña sabe si una cédula es de otra.
        Propuesta: `CENSO_FULL=true` si alcanza el disco; si no, que el cruce cuente solo lo que aportó esa campaña
        y no mostrar «votantes registrados». **Falta un dato del usuario: cómo está `CENSO_FULL` en Railway.**
      - n.º 6: en un navegador compartido, quien entra después en la misma pestaña recibe datos de la sesión
        anterior. Propuesta: vaciar lo guardado y recargar al salir y al entrar; colas y llaves con campaña y usuario.
      - n.º 7: los pases de «Entrar como soporte» sobreviven a cerrar la sesión del Super Admin. Propuesta: atarlos
        a la sesión que los sacó.
      - n.º 8: usuarios repetidos entre campañas (una ruta vieja y dos campañas creando a la vez). Propuesta: quitar
        `POST /users` y una lista única de usuarios para toda la plataforma.
      - **Arreglo del n.º 8, en la rama (24 nov 2026)** con «subelo a main y continua» (la segunda de las 4 entregas):
        - `tenancy/username-owners.ts`: `public.username_owners` dice de qué campaña es cada usuario (0 = el Super
          Admin). Un trigger en `users` y `removed_users` de cada campaña (`eve_claim_username`) aparta el usuario en la
          misma transacción en que se guarda la cuenta; si ya es de otra campaña, la base no deja guardar
          (`unique_violation`, restricción `eve_username_taken`). Con dos campañas a la vez, la segunda espera a la
          primera y ahí ve que ya no está libre. Al abrir cada campaña (al arrancar o al crearla) se apartan los que ya
          tiene y se ponen los triggers que falten, con un candado para dos servidores; el Super Admin aparta el suyo.
        - Un usuario apartado no se suelta: ni al eliminar la cuenta (punto 49) ni al borrar la campaña (decisión del
          usuario: así, si se restaura, sus cuentas vuelven sin chocar). A otra persona igual se le pone un número.
        - Los que generan usuarios (`takenElsewhereSql`) leen de esa lista: lo de otras campañas y lo eliminado de esta.
          Si otra campaña lo tomó en el mismo instante, el filtro de errores responde 409 «Otra campaña acaba de tomar
          ese usuario. Vuelve a intentarlo: EVE le pone otro.» (sin el usuario en el registro).
        - Se quitó `POST /users` (y lo suyo del Historial y del retrato de permisos). Restaurar también mira los
          usuarios apartados («ya está en una campaña eliminada (n.º N)»).
        - **De paso (lo encontró el sondeo, ya pasaba antes):** al restaurar una campaña borrada, el índice de búsqueda
          que se arma al volver a crearla y el vaciado de sus tablas se bloqueaban entre sí, y Postgres cancelaba uno: o
          fallaba la restauración, o la campaña quedaba sin índice hasta el reintento. Ahora restaurar espera ese índice
          (`TenancyService.searchIndexSettled`) antes de vaciar.
        - Probado en una copia (se borró): `POST /users` da 404; 20 veces dos campañas creando a la vez la misma cuenta:
          0 repetidos (en cada vuelta una se creó y la otra recibió «vuelve a intentarlo»); la base no deja poner a la
          fuerza en una campaña el usuario de otra; al borrar una campaña su Admin sigue apartado, otra campaña no lo
          recibe y al restaurarla vuelve (10 de 10 bien, sin bloqueos). Pruebas: `username-owners.spec.ts` (5) y el
          409 en `safe-exceptions.filter.spec.ts`; servidor 1.257.
        - **Encontrado al arrancar con la base grande (25 nov) y arreglado:** el candado de la lista de usuarios usaba el
          mismo número que el índice de búsqueda (724.362), que arma sus índices CONCURRENTLY con el candado tomado: se
          esperaban el uno al otro y el servidor no subía. Ahora tiene su propio número (724.393). Ojo al poner un
          candado nuevo: un número que no use nadie (el respaldo de cada noche y el índice de búsqueda comparten el
          724.362 desde antes; los dos solo lo intentan y no esperan, así que no se bloquean).
        - Medido con la base grande (en una transacción que se deshizo): al arrancar, apartar las 898 cuentas de la
          campaña grande y poner sus triggers, 20 ms; ver si un usuario está tomado, menos de 1 ms; el trigger le suma
          24 ms a guardar 2.500 cuentas de una vez.
      - n.º 9: una campaña mueve un puesto para todas y las demás ven el nombre de su Admin. Propuesta: la ubicación
        corregida por campaña (como «Cubierto», n.º 1) y nunca el nombre de otra campaña.
      - n.º 10 (baja): al pasar una verificación a otro destino quedan lecturas cruzadas. Propuesta: que el
        historial revise el enlace actual y que cada decisión guarde su destino.
      - **Arreglo de los n.º 9 y 10, en la rama (25 nov 2026)** con «dale continua con los arreglos» (la tercera de
        las 4 entregas):
        - n.º 9 (`voting-places/campaign-places.ts`, `CAMPAIGN_PLACES_SQL`): el punto que el Admin pone a mano en
          Transporte › Puestos queda en la tabla de su campaña (`voting_place_marks`: `lat`, `lng`, `placedBy`,
          `placedAt`, columnas nuevas que la base agrega sola) y vale solo para ella; el mapa y Transporte leen los
          puestos como los ve la campaña (ese punto encima del de la tabla de puestos). Lo que ubica Google sigue en la
          tabla de todas (es un dato del puesto). Lo movido a mano antes para todas queda como punto de todas pero sin el
          nombre de nadie («Puesto a mano por…» solo sale si lo puso la misma campaña). La pantalla al mover: «Solo
          cambia para tu campaña». Las columnas son `real`, como en la tabla de puestos: así el punto sale igual y la
          huella de la distancia a pie (`WALK_KEY_SQL`) no cambia para los puestos que nadie movió (si cambiara, se
          volverían a pagar todas a Google; comprobado: 12 de 12 puestos y la huella de 60 afiliados, iguales).
        - n.º 10: `campaign_verify_records."destinationId"` (columna nueva): para qué destino se decidió cada persona (y
          a cuál entró, `markIntegrated`). Lo de antes se llena al arrancar con el destino que tiene hoy esa verificación
          (`CampaignVerifyService.onApplicationBootstrap`). El historial del digitador («Lo que verificó» y «Ver los
          N») solo lee las campañas que HOY se verifican para entrar a la suya, y de ellas solo lo decidido para ella; el
          origen solo ve dónde quedó una persona en el destino si entró a ese mismo destino; el verificador nuevo no ve el
          nombre de quien decidió o devolvió para el destino anterior.
        - Probado en una copia (se borró), 14 de 14 bien: el Admin de una campaña mueve un puesto y la tabla de puestos
          no cambia, el punto queda en su campaña y la otra campaña lo sigue viendo donde estaba; lo movido antes se ve
          sin nombre; lo decidido de antes quedó con su destino al arrancar; con la verificación pasada a otro destino,
          el digitador del viejo ya no ve a la gente del origen (ni en «Ver los N»), y al volver ve solo lo decidido
          para él. Pruebas: `campaign-places.spec.ts` (3) y `activity-history.spec.ts` al día; servidor 1.261. QA
          `[tra-puesto]` al día (el punto queda en la campaña y la tabla de todas no cambia).
        - Chequeo de escala con la base grande (con los n.º 8, 9 y 10): 87 revisadas, 0 fallas y los mismos 7 avisos de
          la entrega anterior (los 5 de siempre, «Consolidado» en el computador y «No encontrados» en el celular, por el
          cruce con el censo). Mapa 1,1 s (celular 1,8 s), Transporte › Puestos 1,5 s, Distancia 1,4 s, verificador 1,6
          s, Historial 0,8 s, Excel de afiliados del Mapa 7,8 s (antes 6,7 s; los demás esperaron 32 ms). En la base
          grande ningún puesto tiene punto, así que la huella de la distancia a pie se comprobó en la base de prueba.
      - n.º 11, por validar: los avisos de transporte siguen llegando al equipo después de cerrar sesión.
        Propuesta: borrar la suscripción al salir.
      - n.º 12, descartado: el contador de Google de toda la plataforma (es la decisión del punto 44).
    - **Decisión del usuario (19 nov 2026):** terminar primero toda la app y después hacer los arreglos y las otras
      áreas («creo que es mejor que yo termine toda la app primero y después sí hagamos esto»), y subir esto a main
      («dale súbelo a main»). Vale mientras EVE no tenga campañas ni gente reales; si eso cambia antes, arreglar
      primero el 7, el 3 y el 8 (son cortos). Antes de montar con datos reales, todo arreglado y las áreas 2 a 9
      auditadas (fase 4 del plan). **Propuesta, sin aprobar todavía:** sumar a la lista corta de cada entrega
      (`.claude/skills/eve-seguridad/SKILL.md`) lo aprendido aquí, para que lo nuevo no repita lo mismo: nada de
      una campaña en filas o tablas compartidas de `public`, nada en el navegador sin campaña y usuario, limpiar lo
      de una campaña al borrarla y que la numeración nunca vuelva atrás.
    - **Área 4, datos sensibles (23 nov 2026, terminada)**: la hace la sesión de la rama
      `claude/ecstatic-maxwell-ky0tyy` mientras la otra sesión aligera los informes («vamos avanzando en la auditoría…
      se van reportando»); sin agentes, y lo confirmado se prueba en local. Lo que va saliendo queda en
      `docs/seguridad/hallazgos.md`:
      - **n.º 13, alto, confirmado:** el servidor publica la carpeta `uploads/` sin pedir sesión, y ahí queda el censo
        que sube el Super Admin (`uploads/census/censo.dbf`, nombre fijo): cualquiera se lleva el archivo completo
        (cédula y dónde vota de todo el censo subido). Ninguna pantalla usa `/uploads/`. **Arreglado en la rama**
        (con «dale», 23 nov 2026; **en main** el mismo día): `main.ts` ya no publica `uploads/`; la QA lo cuida en `qa/api/01-auth.test.mjs`
        ([ent-salir]: el censo y la carpeta dan 404 con y sin sesión). Probado en local: 404.
      - **n.º 14, medio, confirmado:** cuando una consulta a la base falla sin que nadie la atrape, Nest escribe en el
        registro el error entero de TypeORM, con los valores que se iban a guardar (cédula, nombre, celular, dirección;
        hasta 100 por error). Probado en local con un coordinador inventado y una fecha de nacimiento mala (`POST
        /coordinators` la pasa tal cual): la respuesta salió limpia (500) y los cuatro datos de prueba, en el
        registro; la base quedó igual. También cuatro `console.warn('…', err)` (cargas masivas y reconectar fotos).
        **Arreglado** (con «dale», 23 nov 2026; **en main** el mismo día):
        - `shared/safe-exceptions.filter.ts` (`SafeExceptionsFilter`, puesto en `main.ts`): responde igual que Nest
          (500 «Internal server error»; los avisos de siempre no cambian) y registra una sola línea: la ruta sin lo
          que va después de «?» y con los números largos tapados, el tipo de error, el mensaje con los valores
          tapados y el código de Postgres con la tabla; debajo, solo las líneas de dónde pasó. Nunca `query`,
          `parameters`, `detail` ni `where`.
        - `shared/safe-error.ts` (`safeError`): lo mismo para los siete `console.warn('…', err)` (cargas masivas,
          reconectar fotos, borrar la foto en Amazon, el censo en Amazon).
        - `people/birth-date.ts` + `Person.checkBirthDate()` (antes de guardar a una persona): la fecha vacía queda
          vacía y una que no es fecha responde «La fecha de nacimiento no es válida: escríbela como año-mes-día…»
          (400) en vez del 500. Las pantallas y el Excel ya mandan año-mes-día.
        - Pruebas: `safe-error.spec.ts`, `safe-exceptions.filter.spec.ts` y `birth-date.spec.ts` (14). Probado en
          local: el mismo coordinador inventado ahora da el aviso (400) y el registro no trae ninguno de los datos;
          un error interno de verdad (un carácter nulo en una búsqueda) quedó en una línea, sin valores.
        - De paso se vio que un carácter nulo (`%00`) en una búsqueda o en una cédula de la dirección da 500 (la
          base no lo acepta). No es un hueco (no sale nada); queda anotado por si se quiere un aviso claro.
        - QA completa con los dos arreglos: la que mira 5.433 bien (0 fallaron; servidor 1.185, pantallas 823); la
          que escribe 156 bien y 1 falla en `[sup-2fa-activar]` («El código no es correcto»: el código de 6 cifras
          cambió en el medio minuto); repetidas solas las de los dos pasos, 6 bien.
      - Lo demás del área, limpio: 759 llamadas a todas las rutas GET con cada rol (con y sin cédula o número) sin
        claves ni secretos; celulares y direcciones solo en las rutas de trabajo de cada rol, y 403 al pedir gente
        ajena; los mensajes de error repiten lo que escribió quien llama (el dueño de una cédula cruzada lo ve el
        digitador, por diseño, y no el coordinador); el Historial sin cédulas (observación: no tapa números con
        puntos o espacios, hoy no entra texto escrito a mano); el código de seguridad solo al Super Admin; los
        enlaces de fotos vencen a las 2 horas. Los detalles, fuera del repositorio.
    - **Área 3, entrada y sesiones (24 nov 2026, terminada)**: la misma sesión, con «dale, sigue con el área 3»; sin
      agentes y todo en local (lo que escribe, sobre una copia que se borró). 3 confirmados en
      `docs/seguridad/hallazgos.md`, cada uno con su propuesta (falta el «dale»):
      - **n.º 15, medio:** el código de seguridad de la campaña solo tiene límite de intentos al abrir las notas del
        Visor (5 malos, 15 minutos). En el guardia de los borrados (`SecurityCodeGuard`), Borrar TODO y restablecer a
        otro Admin se puede probar sin parar: en la copia, 60 códigos malos seguidos sin espera y después el bueno
        pasó; con él, las notas privadas del Visor se abren a los 15 minutos. **Arreglado en la rama** (24 nov 2026, con
        «dale… arregla el 15»):
        - `tenancy/security-code.service.ts` (`SecurityCodeService`, módulo global `security-code.module.ts`): un solo
          contador por campaña y por cuenta (`codigo-seguridad:<campaña>:<usuario>` en la misma tabla de intentos de la
          entrada). Lo usan los 11 lugares que piden el código: el guardia de los borrados (`SecurityCodeGuard`, ahora
          espera la respuesta), Borrar TODO y los demás borrados de Configuración, los dos de Llamadas, restablecer la
          contraseña de otro Admin y abrir las notas del Visor.
        - Malo: 400 «Código de seguridad incorrecto» (con 2 o 1 intentos: «… Te quedan 2 intentos; después hay que
          esperar 15 minutos»); nunca 401, que sacaría a la persona. Al 5.º: 429 «Pusiste mal el código de seguridad 5
          veces. Espera 15 minutos y vuelve a intentarlo», en todos, también con el código bueno; y una entrada en el
          Historial («Puso mal el código de seguridad 5 veces seguidas», sin el código) y en los registros. Las
          pantallas muestran el texto del servidor: no se tocaron.
        - Pruebas: `security-code.service.spec.ts` y `security-code.guard.spec.ts` (11); servidor 1.202. QA
          `[con-codigo]` revisa la espera en todos los borrados y la quita en la copia. Probado en el navegador, en una
          copia con su servidor y sus pantallas (computador y celular): los avisos de cada intento y la espera al 5.º.
        - QA completa (con main traído, ya con el guardia): la que mira 5.464 bien, la que escribe 160 bien (también
          `[con-codigo]` con la espera), 0 fallaron. **En main (24 nov 2026)**, junto con los n.º 16 y 17, con «Dale
          hazlo sube a main y los arreglos».
      - **n.º 16, bajo:** `generateRandomPassword` (Credenciales: generar y restablecer) usa `Math.random()`; las del
        ayudante, el auxiliar y el encargado ya usan `randomInt` de `node:crypto`. **Arreglado (24 nov 2026, en
        main):** `generatePassword()` en `users/users.service.ts` con `randomInt` (las mismas 8 letras y números sin
        los que se confunden); prueba `users/generate-password.spec.ts`.
      - **n.º 17, bajo:** la entrada deja saber si un usuario existe: «Esta campaña está suspendida» sale antes de
        revisar la clave, y con un usuario que existe tarda ~72 ms contra ~6 ms (la clave solo se compara si existe).
        **Arreglado (24 nov 2026, en main)** en `auth/auth.service.ts`: «campaña suspendida» solo después de la clave
        buena (403, que la pantalla de entrada muestra tal cual; antes de los dos pasos y de abrir la sesión); con
        un usuario que no existe se compara contra una clave cifrada de mentira del mismo costo, así tarda lo mismo
        (en la copia: 70 ms contra 70 ms). Las claves malas en una campaña suspendida ahora también cuentan para el
        límite de 5. Pruebas nuevas en `auth.service.spec.ts`.
      - **Entrega de los tres:** servidor 1.211 pruebas; QA completa: la que mira 5.479 bien, la que escribe 161 bien,
        0 fallaron; escala con la base grande (abajo, en el historial); revisión rápida (fase 3) sin hallazgos.
      - Bien: el límite de 5 por usuario (no se salta con mayúsculas), los dos pasos (no se repite un código, intentos
        por cuenta aparte de la clave, el pase corto no sirve de sesión), cortar sesiones, el pase solo en el
        encabezado. Las variables de Railway (`JWT_SECRET`, la llave de los dos pasos), para el área 9.
    - **Área 1, lo que había quedado: varias pestañas (24 nov 2026)**, con «ok, podemos seguir avanzando?», solo
      leyendo código mientras corría la QA del n.º 26:
      - **n.º 27, bajo:** con varias pestañas del mismo navegador, si en una se entra con otra cuenta, las demás siguen
        mostrando lo de antes pero piden y guardan con el pase de la nueva (su campaña y su rol): el pase se lee del
        navegador en cada petición (`api/axios.js`) y ninguna pestaña escucha que otra cambió de cuenta. **Propuesta:**
        que cada pestaña se entere (el aviso `storage` del navegador) y, si cambió la cuenta, vuelva a cargar con «Entraste
        con otra cuenta en otra pestaña».
      - Estado de los pendientes del área 1 después de los arreglos de hoy: el **n.º 7** (soporte que seguía sirviendo
        tras cerrar la sesión del Super Admin) queda arreglado con el n.º 26; el **n.º 11** (avisos después de salir) era
        el mismo caso del n.º 20, ya en main; del **n.º 6** queda solo la memoria de 30 s de las listas
        (`api/axios.js`), que no se borra al salir ni al entrar (la cola sin señal ya es de cada cuenta y campaña, y lo
        guardado en el equipo se borra al salir). **Propuesta:** borrarla al salir y al entrar (una línea en cada uno),
        junto con el n.º 27.
      - **Arreglo de los n.º 6 y 27, en la rama (24 nov 2026)** con «dale»:
        - n.º 6: `App.jsx` borra la memoria de 30 s de las listas (`invalidateApiCache`) al entrar, al salir y al cambiar
          de rol («Ver como»).
        - n.º 27: `utils/accountWatch.js` (`watchAccount`): cada pestaña escucha cuando otra cambia la cuenta (el aviso
          `storage` del navegador) y, si es otra cuenta (otro usuario, otra campaña u otro rol), se vuelve a cargar con
          esa y muestra «Entraste con otra cuenta en otra pestaña» (con «Entendido»); si en la otra se salió, va a la
          entrada con «Saliste de EVE en otra pestaña.». La misma cuenta que vuelve a entrar no recarga nada.
        - Probado en el navegador con dos pestañas, en computador y celular (capturas fuera del repositorio). Pruebas:
          `utils/accountWatch.test.js` (6); QA `[ent-pestanas]`. Pantallas 856 pruebas. Dos pruebas de la QA abren otra
          pestaña en el mismo navegador: una con la misma cuenta (no cambia) y otra que después solo usa la nueva.
        - QA completa (con el n.º 26 ya en la rama): la que mira 5.533 bien y la que escribe 165 bien, 0 fallaron.
          **En main (24 nov 2026)**, junto con el n.º 26.
    - **Área 9, servidor y montaje (24 nov 2026, terminada)**: la misma sesión, con «mira los cambios y continua con
      la 9»; sin agentes, leyendo código y con un sondeo en una copia cuyo servidor arrancó sin `JWT_SECRET` (se
      borró); nada contra Railway ni Vercel. 1 confirmado, con su propuesta (falta el «dale»):
      - **n.º 26, alto:** sin `JWT_SECRET`, el servidor arranca **sin avisar** con una llave que está en el código
        (`auth/jwt-secret.ts`). En la copia, un pase hecho con esa llave entró como **Super Admin** sin su clave ni su
        código de dos pasos (los pases de Super Admin sin «sid», de antes de las sesiones, no se revisan contra las
        sesiones abiertas); con otra llave, 401. En Railway la variable está (por validar que sea larga y al azar): el
        riesgo queda para un montaje nuevo (otro cliente, `CLIENT_MODE`) o un error al pegarla. **Al desplegar el arreglo (24 nov 2026) se
        vio que en Railway la variable estaba escrita `JWT_SECRE` (sin la T): el servidor nunca la leía y firmaba con la de
        desarrollo. El usuario la renombró a `JWT_SECRET` y el servidor arrancó (todos volvieron a entrar una vez).** **Propuesta:** (1) en
        producción no arrancar sin `JWT_SECRET` de 32 o más caracteres ni sin `SUPERADMIN_2FA_KEY`, con un mensaje claro;
        (2) que los pases de Super Admin, Admin, Supervisor y Visor exijan su sesión abierta («sid»): los de antes ya
        vencieron, y así ni con la llave se puede fabricar uno.
        **Arreglado en la rama (24 nov 2026)** con «si dale»:
        - `auth/jwt-secret.ts` (`productionKeyProblems`) y `main.ts`: en producción (Railway: `RAILWAY_ENVIRONMENT_NAME`,
          `RAILWAY_ENVIRONMENT` o `RAILWAY_PROJECT_ID`; fuera de Railway, `NODE_ENV=production`) el servidor **no arranca**
          sin `JWT_SECRET` (o con la de desarrollo) ni sin `SUPERADMIN_2FA_KEY`, y lo dice en Deploy Logs («Falta
          JWT_SECRET…», «El servidor no arranca hasta que estén»); si alguna tiene menos de 32 caracteres, solo avisa
          (para no tumbar un montaje que ya funciona). En el computador sigue con la de desarrollo y lo avisa. Nunca
          escribe los valores. Además, el servidor ya no dice con qué está hecho (`X-Powered-By`).
        - `auth/jwt.strategy.ts`: los pases de Super Admin, Admin, Supervisor y Visor sin su sesión (`sid`) ya no sirven
          («Tu sesión terminó…»), y el de soporte del Super Admin lleva y exige la sesión del Super Admin que entró
          (`isid`): si él la cierra, el soporte también. Los roles de campo siguen igual (no tienen sesión en la lista).
          Al subir esto, un soporte que esté abierto en ese momento pide entrar otra vez.
        - Probado: arrancando «como en Railway» sin las llaves, sale con los mensajes y no se conecta a la base; en una
          copia con el servidor sin la llave, los pases fabricados con la llave del código ya no entran (Super Admin
          sin sesión, con una sesión inventada y soporte sin la sesión del Super Admin: 401). Pruebas:
          `auth/jwt-secret.spec.ts` (6), `jwt.strategy.spec.ts` y `login-sessions.service.spec.ts` al día; servidor 1.244.
        - QA completa: la que mira 5.525 bien, 0 fallaron; la que escribe 164 bien y 1 falla de reloj en
          `[adm2-pantallas]` (activar los dos pasos del Admin), repetida: 3 bien.
      - Bien: CORS con lista cerrada (otro sitio no entra, comprobado), cuerpo hasta 5 MB y cargas con tope, la
        dirección de quien entra sacada con cuidado detrás de Railway (sin guardar la IP), `ACCOUNT_ACTIVE`, los errores
        sin datos, nada publicado de `uploads/`; dependencias recientes (la de Excel, con fallas conocidas, encerrada).
      - Observaciones de montaje (van a `docs/por-checar-al-montar.md`): encabezados de las pantallas en Vercel (que otro
        sitio no meta EVE en un marco, `nosniff`, `Referrer-Policy`, `Permissions-Policy`), quitar `X-Powered-By` del
        servidor, la base por la dirección privada de Railway (con la pública el certificado no se revisa),
        `synchronize: true` puede borrar una columna con sus datos si se quita o renombra en el código, y 14 variables
        que lee el servidor y no están en §5 (entre ellas `SUPERADMIN_2FA_KEY`, las `VAPID_*` y `GOOGLE_GEOCODING_URL` /
        `GOOGLE_ROUTES_URL`, que solo son para el Google de mentira y en Railway no deben existir).
    - **Área 7, pantallas (24 nov 2026, terminada)**: la misma sesión, con «dale, después sigue con el área 7»; sin
      agentes, leyendo código y con un sondeo en una copia que se borró. 2 confirmados, bajos, cada uno con su propuesta
      (falta el «dale»):
      - **n.º 20, bajo:** al salir no se quitan los avisos de transporte (Web Push) de ese equipo. En la copia: el Admin
        los activa, sale y la suscripción sigue guardada y entra en «avisar a los Admin». En un equipo compartido, quien
        lo use después ve en la pantalla bloqueada «<punto> pide N carros · Lo pidió <nombre>» (al encargado: «El admin
        respondió…»). Tampoco se quitan al cambiar la clave ni al cerrar sesiones, y el encargado de punto no tiene cómo
        apagarlos. **Propuesta:** al salir, la app quita la suscripción de ese equipo (en el navegador y en el servidor,
        con el pase de antes, como ya hace con la sesión); y el servidor borra las de una cuenta al cambiarle la clave,
        suspenderla o eliminarla, y al «Cerrar» todas sus sesiones.
      - **n.º 21, bajo:** con el modo discreto prendido, el aviso al Admin sale con el ícono de EVE (el servidor no le
        pone ícono y el service worker usa `/icon-192.png`, que dice EVE); el del encargado sí va sin EVE.
        **Propuesta:** el mismo ícono que el del encargado (el que escogió el Super Admin o el neutro).
      - **Arreglo de los n.º 20 y 21, en la rama (24 nov 2026)** con «dale, arregla el 20 y el 21»:
        - Servidor (`transport/transport-push.service.ts`): cada aviso guarda con qué sesión y con qué versión de la
          cuenta se activó (`push_subscriptions.sessionId` y `sessionVersion`, columnas nuevas que la base agrega sola).
          Solo se le manda a un equipo si esa sesión no se cerró (al «Salir» o con «Cerrar» desde otro equipo) y la
          cuenta sigue en la misma versión (si le cambian la clave, la suspenden o la eliminan, ya no), y nunca a una
          cuenta suspendida (antes el del punto no lo miraba). Antes de mandar se borran los que ya no deben recibir.
          Una sesión que solo se venció (8 horas) sigue recibiendo: es la misma persona en su equipo. Dando soporte
          (Super Admin como un Admin) no se activan. Las consultas: `LIVE_SUBSCRIPTIONS` y `STALE_SUBSCRIPTIONS`.
        - Pantallas: al salir, primero se quitan los avisos de ese equipo (al servidor, con el pase de antes, y en el
          navegador; `forgetPushOnLogout` en `utils/webPush.js`) y después se cierra la sesión. Al abrir la pantalla
          de avisos (Transporte › En vivo del Admin, el inicio del punto) quedan atados a la sesión de quien está
          adentro: si la sesión se venció y la persona volvió a entrar, siguen llegando sin tocar nada.
        - n.º 21: el aviso al Admin lleva el mismo ícono que el del punto con el modo discreto prendido (el que escogió
          el Super Admin o el neutro, `withLook`).
        - Probado en una copia: activar → le llegan; salir → no, y en el siguiente envío se borra; volver a entrar →
          le llegan; cambiarle la clave → no. Pruebas: `transport-push.service.spec.ts` (4), `utils/webPush.test.js`
          (3); QA `[trp-avisos]`: al punto le dejan de llegar con «Contraseña nueva» y al Admin al salir. Servidor
          1.223 y pantallas 846 pruebas.
        - El usuario del punto no queda en «Dónde tienes tu sesión abierta» (solo las cuentas que ven todo), así que
          su pase no lleva sesión: a él lo cuidan que la app quite el aviso al salir y la versión de la cuenta
          («Contraseña nueva» del punto cierra todos sus celulares y ahora también sus avisos).
        - QA completa: la que mira 5.499 bien, 0 fallaron; la que escribe 160 bien y 1 falla en el chequeo nuevo, que
          esperaba sesión también para el usuario del punto (la prueba, no la app); se rehízo con los dos casos y las
          11 de transporte pasaron. **En main (24 nov 2026)** con «súbelo a main».
      - Bien: no hay por dónde meter código en la página (ni `innerHTML` ni parecidos; los mapas con los componentes de
        React; los enlaces con prefijo fijo `tel:`/`https://`; ningún script de otro sitio). Al salir se borran el
        pase, el usuario, las listas guardadas para sin señal y los borradores; lo pendiente sin señal queda a nombre de
        su dueño (campaña y usuario) y nunca sale con el pase de otra persona. El service worker solo guarda la app.
      - Observaciones: el pase en el navegador es lo de siempre en una app así y no hay cómo robarlo sin meter código;
        lo pendiente sin señal (con cédulas y fotos) queda en el equipo a propósito hasta que su dueño vuelva; en el
        celular del punto, salir desde «¿Quién eres?» no borra la lista de líderes y placas del punto (sí desde la
        pantalla normal).
    - **Área 5, archivos (24 nov 2026, terminada)**: la misma sesión, con «dale, sigue con el área 5»; sin agentes,
      leyendo código y con un sondeo en una copia que se borró. 1 confirmado, con su propuesta (falta el «dale»):
      - **n.º 19, medio:** 7 cargas reciben el archivo entero en la memoria del servidor **sin tope de tamaño**: el
        cruce externo (Admin y Supervisor), las cargas masivas de afiliados, líderes, coordinadores y llamadas,
        «Eliminar afiliados marcados» (Admin) y los registros extra del censo (Super Admin); la del censo lo guarda en
        disco, también sin tope. En la copia: el Supervisor subió 1 GB y el servidor lo recibió entero (+1.231 MB, 2,2
        GB en total); 3 de 512 MB a la vez lo llevaron a 3,25 GB, que no bajó enseguida; con 256 MB, las demás
        peticiones tardaron hasta 8,1 s. El servidor es uno para todas las campañas: unas pocas subidas así lo pueden
        tumbar para todos (cuánta memoria da Railway, por validar). El Excel del digitador sí tiene tope (10 MB): 413 en
        187 ms. **Propuesta:** un tope en cada ruta según lo que de verdad se sube (lista de cédulas ~50 MB; cargas
        masivas ~300 MB, lo medido para 300 mil filas); para las grandes, recibir el archivo en un temporal en disco y
        pasarlo de ahí al proceso que lo lee, así la memoria del servidor no sube; y en la pantalla, antes de subir, el
        aviso «Ese archivo pesa más de N MB…».
        **Arreglado en la rama (24 nov 2026)** con «dale, hazlo así», después de que el usuario pidió más tope («eso
        puede ser tedioso poner ese límite tan bajo»): **500 MB para todas** (más de lo que el lector alcanza a leer,
        así que no frena nada que hoy funcione).
        - `shared/upload-file.ts` (`UploadFile(campo, MB)`, en vez de `FileInterceptor` con `memoryStorage`): el archivo
          va a un temporal en disco (`/tmp/eve-cargas`, nombre al azar), con tope; más del tope, 413 «El archivo pesa
          más de N MB. Pártelo en varios y súbelos por separado.» (antes el de 10 MB decía «File too large»); el
          temporal se borra al terminar, salga bien o mal, y los que queden de un reinicio (de más de 1 hora), en la
          primera carga después.
          Lo usan las 7 cargas (500 MB) y el Excel de «Digitar sin internet» (10 MB). El censo DBF del Super Admin
          sigue sin tope (el de verdad pesa varios GB) y ya iba directo al disco.
        - `readSheet` lee desde ese temporal: se lo pasa al lector por partes, sin cargarlo entero en el servidor.
        - El lector (`spreadsheet.worker.ts`) tiene topes en lo que devuelve, contado en letras: una fila hasta 100
          mil (una de afiliado tiene ~500), todo el archivo hasta 300 millones (300 mil afiliados de 20 columnas, ~145
          millones), y las filas vuelven en partes de hasta ~4 millones de letras. Si se pasa: «demasiado pesado»,
          sin mandar nada. Sin esto, un archivo con una celda gigante igual llenaba la memoria al volver.
        - El lector ya no recibe las variables del servidor (observación 1): solo `PATH`, `TZ`, `LANG`, `LC_ALL` y
          `NODE_ENV` (`workerEnv`).
        - Pantallas (`utils/uploadLimit.js`): el aviso antes de subir en la tarjeta de cargas de Excel (afiliados,
          líderes, coordinadores, llamadas), el cruce externo, los registros del censo, «Eliminar afiliados
          marcados» y «Digitar sin internet» (10 MB); el 413 del servidor también se muestra tal cual.
        - Medido en una copia, con lo mismo que antes: 1 GB y 600 MB → 413 en ~1 s y la memoria +0; 64 y 256 MB y 3 de
          400 MB a la vez → la memoria del servidor +37 MB lo más (antes +1.231 MB y 3,25 GB) y las demás peticiones,
          141 ms lo más lento (antes 8,1 s); no quedan temporales. Un Excel realista de 300 mil filas y 20 columnas
          (296 MB) se lee igual que antes (48 s), con la mitad del tope de letras.
        - Pruebas: `shared/upload-file.spec.ts` (8: disco, nombre al azar, se borra, 413, celda gigante, desde disco,
          variables), `utils/uploadLimit.test.js`; QA `[car-pesado]` (servidor: 413 con el aviso; pantalla: «Digitar
          sin internet» avisa y no manda nada, en computador y celular). Servidor 1.219 y pantallas 843 pruebas.
        - Entrega: QA completa, la que mira 5.492 bien y la que escribe 161 bien, 0 fallaron; escala con la base grande
          (87 revisadas) igual que en la entrega anterior: 1 falla que ya está en main («No encontrados» en el celular,
          de la otra sesión) y avisos conocidos; revisión rápida, sin hallazgos. **En main (24 nov 2026)** con
          «súbelo a main cuando pase la QA».
      - Bien: los guardias (sesión, rol, código de seguridad) corren antes de recibir el archivo; los Excel y CSV se
        leen en un proceso aparte con tope de memoria y de tiempo (la librería, SheetJS 0.18.5, tiene fallas conocidas
        y quedan encerradas ahí); las fotos van por permiso firmado de 10 minutos, solo esa llave, solo JPEG y con
        tamaño máximo, y cada ruta revisa la llave antes de guardarla; el ícono del modo discreto solo PNG; los
        respaldos con tope de 500 MB, revisados enteros, y al restaurar solo tablas y columnas que existen, con
        parámetros y en una transacción.
      - **Observaciones** (sin hueco demostrado): (1) el proceso que lee los Excel hereda todas las variables del
        servidor (las llaves de la base, de Amazon y del pase); propuesta de una línea: pasarle solo las que necesita
        (**hecho junto con el n.º 19**).
        (2) Los respaldos subidos no llevan firma (un .gz editado fuera de EVE se acepta si tiene la forma; solo el
        Super Admin sube y restaura) y una línea sin fin dentro del .gz se acumula en memoria; para la fase 4: firmarlos
        con una llave del servidor y un tope por línea.
    - **Área 6, descargas e informes (24 nov 2026, terminada)**: la misma sesión, mientras corría la QA de los arreglos
      15 a 17 (el usuario: «sube a main y los arreglos»; la 6 ya se podía porque el punto 68 está en main). Sin agentes y
      solo leyendo código: las rutas GET con cada rol ya se habían llamado en el área 4 (759 llamadas). **Sin
      hallazgos.** Revisado:
      - Las 22 rutas de descargas e informes del retrato de permisos: cada una con los roles de siempre. Solo el mapa
        (`/map/*`) es para coordinador y líder, y sus 7 consultas pasan por `scopeFor` (`resolveMapScope` y
        `scopeFilter`, con parámetros): el líder, lo suyo; el coordinador, su equipo (un líder ajeno, 403); con «Los
        líderes solo ven nombre y cédula», el líder no pide ninguna ruta del mapa. «Actividad en vivo» del coordinador
        trae solo las fotos de su equipo.
      - Los Excel: los del servidor con texto («inlineStr»), nunca fórmulas; los de las pantallas con SheetJS (texto
        como texto) y exceljs solo para la plantilla sin señal. No hay CSV. Los nombres de archivo son fijos o con el
        nombre pasado a letras, números y guiones y fechas año-mes-día revisadas.
      - `report-data`: parámetros revisados, SQL con parámetros y su memoria por campaña; los formatos guardados
        (`report_formats`) son de cada campaña.
      - **n.º 18, descartado:** el mapa (la lista «sin censo» y su Excel) no le aplica a un líder «Ocultar a los
        Líderes los afiliados sin censo» ni «solo los de un municipio». No es un hueco: esas opciones son de trabajo
        (no movilizar a quien no vota ahí; la entidad dice que Organización, Informes y Exportar muestran a todos) y
        son afiliados del mismo líder; ninguna pantalla del líder abre el mapa. Si el usuario quiere que el mapa
        coincida con «Mis afiliados», es un ajuste de la app (otra sesión).
      - **Observación:** lo que se descarga desde una pantalla lo anota la pantalla misma en el Historial
        (`POST /history/exports`, cualquier rol, solo a su nombre y de tipo «descarga»). Una persona podría no anotarlo
        o anotar una descarga que no hizo. Es lo esperado con archivos que arma el navegador; no se propone cambio.
      - PDF e Imprimir se arman en el navegador con lo que la persona ya recibió: el límite es el servidor (áreas 2 y 4).
    - **Arreglo del guardia de roles (observación del área 2), hecho en la rama (24 nov 2026)** con el «sí» del usuario
      (punto 69): `RolesGuard` lee el `@Roles` de la ruta y, si no hay, el del controlador
      (`reflector.getAllAndOverride`); prueba nueva en `roles.guard.spec.ts`. Hoy ningún controlador lo pone arriba:
      nada cambia para nadie. Servidor 1.195 pruebas; QA completa: la que mira 5.457 bien (0 fallaron), la que escribe
      159 bien y 1 falla de reloj en `[adm2-pantallas]` (activar los dos pasos del Admin), repetida 3 bien. **En main
      (24 nov 2026)** con «súbelo a main».
    - **Área 2, permisos por rol (23 nov 2026, terminada)**: la misma sesión, con «sigue con el área 2»; sin agentes y
      todo en local (lo que escribe, sobre una copia que se borró). **Sin hallazgos.** Revisado: el guardia de roles
      (Super Admin solo en lo suyo; ayudante, auxiliar del Visor y encargado encerrados; coordinador sin «Mis Líderes»
      solo digita), el retrato de rutas, el Visor sin escribir fuera de su libreta, el Supervisor sin Cargas, Revisión
      de fotos, Censo, Transporte, Credenciales ni Configuración, que cada rol de campo toque solo lo suyo (líder,
      coordinador, ayudante, digitador también en el Excel, verificador, llamador, pedagogos, encargado de punto),
      cambiar de rol (solo coordinador ↔ líder de la misma cédula; las cuentas de equipo no pueden) y la lista de la
      Edil. En la copia: 3.718 intentos de escribir con un rol sin permiso (11 roles, también el ayudante y el auxiliar
      del Visor, que la QA no tiene), todos 403. Dos observaciones:
      - El guardia solo lee el `@Roles` de cada ruta y la prueba de rutas también acepta uno sobre el controlador: hoy
        nadie lo usa, pero si alguien lo hiciera la prueba pasaría y la ruta quedaría abierta. Propuesta: que el guardia
        lea los dos (`getAllAndOverride`) o que la prueba falle con uno arriba (falta el «dale»).
      - El Supervisor edita y borra afiliados, líderes, coordinadores y grupos, asigna pedagogos y ubica líderes con
        Google (pantallas y servidor coinciden), aunque la tabla de roles (§3) dice «casi todo para consultar».
        Pregunta al usuario: ¿así se quiere?
    - **Pendiente de la fase 1:** nada se arregló (la auditoría no arregla). Cada arreglo, con su propuesta, «dale»,
      prueba con dos campañas y QA completa (fase 2). Quedó para la próxima corrida del área 1 el tema «varias
      pestañas del mismo navegador» (lo propuso el crítico final; no alcanzó el presupuesto). Lo que salió de paso
      para otras áreas, sin probar: los archivos del censo en `/uploads` se descargan sin entrar (área 4,
      **propuesto revisarlo primero**), `JWT_SECRET` con una clave fija si falta (ya en
      `por-checar-al-montar.md`), «cambiar de rol» desde cuentas que no son coordinador ni líder (área 2), la lista
      blanca de la Edil distingue mayúsculas (área 2), una foto sin señal que se borra si la sesión venció y los
      avisos a cuentas de punto vencidas.

54. **«Salir» se perdía recién abierta la pantalla** — **Hecho, en main (18 nov 2026)**, con «haz la 2» (lo que se vio en
    la QA del 17 nov, punto 48). Causa: mientras carga, la pantalla del coordinador muestra un encabezado provisional
    con su propio «Salir»; al llegar sus datos cambia al encabezado de verdad y el botón se vuelve a crear, y la
    ventana «¿Cerrar sesión?» que estaba abierta se cerraba sola (lo mismo podía pasar en otras pantallas que
    cambian de encabezado al cargar). Arreglo: la ventana es una sola para toda la app (`LogoutConfirmHost` en
    `AccountControls.jsx`, puesta en `App.jsx`); el botón solo la abre. Probado en el navegador como coordinador,
    líder y Admin tocando «Salir» apenas aparece. `[sup-discreto-gente]` vuelve a un solo toque.

55. **Mapa de planeación más completo** — **Hecho, en main (18 nov 2026)**, con «DALE HAZLO» sobre la maqueta.
    Lo por decidir quedó como se recomendó: lo ya marcado se copia a cada campaña con afiliados en ese puesto;
    «Cubierto» lo marcan Admin, supervisor y coordinador; la nota la escriben ellos y la ven todos los que ven el
    mapa. **Cómo quedó:**
    - Servidor: `voting_place_marks` (de cada campaña: cubierto, quién y cuándo, nota); la copia de una sola vez
      al arrancar (`moveCoveredToCampaigns` en `tenancy.bootstrap.ts`), que apaga lo de la tabla de puestos;
      `POST /map/voting-places/covered` (varios, por partes), `PUT …/:key/note` (hasta 500 letras),
      `GET /map/voting-places/empty` (los colegios del catálogo, con coordenadas, en los mismos municipios y sin
      afiliados en el alcance de quien mira; 14–26 ms con 287 mil afiliados) y el Excel del puesto
      (`export.xlsx?placeKey=`). Las rutas nuevas también en una Edil. Hallazgo n.º 1 arreglado (en la rama).
    - Pantallas: buscador sin tildes con la lista mientras se escribe (`MapPlaceSearch.jsx`), la ficha del puesto
      (`MapPlaceSheet.jsx`; en el celular, a pantalla completa), el resumen que filtra, filtros de localidad y
      cubierto, orden, «Ver los colegios sin afiliados», «Seleccionar» con confirmación, «Exportar» con el Excel
      de puestos (se arma en el equipo, `utils/mapPlaces.js`) y el de afiliados, y en el celular «Mapa / Lista»
      con la tarjeta del puesto tocado. «Actualizado hace… · Actualizar» pasó junto al título.
    - Maqueta (con «dale, hazme la maqueta»): https://claude.ai/artifact/DBeWP2JRSfaGjvJhAkhA7U (privada, 10
      pantallas).
    - El pedido: «en el mapa no puedo consultar un colegio, ni quitar un cubierto de manera masiva… podríamos
      mejorarlo, hazme una propuesta».
    - Antes: el buscador filtra la lista por nombre, dirección o municipio, pero distingue tildes («jose» no encuentra
      «JOSÉ») y no lleva al puesto; solo salen los puestos donde la campaña ya tiene afiliados. «Cubierto» es una
      casilla por puesto, sin poder marcar o quitar varios, sin filtro y sin decir quién lo marcó.
    - **Hallazgo:** «Cubierto» está en la tabla de puestos, que es de toda la plataforma: lo que marca una campaña lo
      ven y lo pueden quitar las demás. Anotado en `docs/seguridad/hallazgos.md` (n.º 1); se propone arreglarlo aquí.
    - Propuesta: (1) buscar un colegio sin importar tildes, con lista mientras se escribe, que lleve al puesto y abra
      su ficha, incluidos los colegios de la ciudad donde todavía no hay afiliados (en gris, para planear); (2)
      «Cubierto» en masa (casillas, «Seleccionar los N que se ven», marcar o quitar con confirmación), filtro
      Cubiertos / Sin cubrir, quién y cuándo, y propio de cada campaña; (3) ficha del puesto en vez del globo
      (cómo llegar, votantes y cobertura, fotos, afiliados por coordinador y líder con buscador, Excel del puesto y
      una nota del puesto); (4) filtros y orden de la lista (localidad, prioridad, cubierto; por afiliados, por
      cobertura más baja o por nombre); (5) resumen arriba que filtra al tocarlo; (6) Excel de puestos, una fila por
      puesto; (7) en el celular, «Mapa / Lista». Primero la maqueta.
56. **«Actividad en vivo» y el mapa, livianos a gran escala** — **Hecho, en main (18 nov 2026)**, con «bueno
    dale». El usuario: «ese tema de actividad en vivo, ¿está pesando para gran escala?». Medido en la base grande
    (287 mil afiliados), con todo deshecho al final:
    - **Actividad en vivo** (cada 8 s, por cada persona con el mapa abierto): para Admin, supervisor y visor recorre
      a todos los afiliados para sacar las 8 últimas fotos, porque la hora de subida no tiene índice: 34 ms con la
      base en memoria, 0,4–1,1 s sin ella. Coordinador y líder, ~1 ms. Con un índice de la hora de subida (solo de
      los que tienen foto) y buscando primero las 8 últimas y después los nombres: **0,1 ms**. Se queda en 8 s.
    - **El mapa** (desde el punto 51 se pone al día cada 30–60 s por persona): para todo el mapa, ~0,3 s cada vez.
      Los ~85 ms del punto 51 se midieron con puestos sin coordenadas en la base de prueba; con coordenadas sale
      ~0,3 s. Contando primero por puesto y en una sola pasada (hoy son dos): **~40 ms**, lo mismo en pantalla.
    - Se pausan como hoy cuando la pestaña no está a la vista. Pruebas del servidor para que lo de cada rol siga
      igual, y la QA. El índice se arma solo al arrancar (unos segundos con 300 mil afiliados): anotarlo en
      `docs/por-checar-al-montar.md`.
    - **Cómo quedó:** el índice `affiliates_uploaded_at` se arma al arrancar con los demás (`person-search.ts`,
      sin frenar a nadie). «Actividad en vivo» sin filtro va por el índice; con filtro (un coordinador o un
      líder) toma primero las fotos de ese equipo: por el índice, un coordinador cuyo equipo todavía no tiene
      fotos hacía recorrer las 100 mil de la campaña (0,09 s; hoy ~1 ms). El mapa cuenta por puesto en una
      sola pasada y de ahí salen los totales (`toMapResponse` en `map-rows.ts`). Con el código nuevo, 100 mil
      fotos y coordenadas en los puestos: Admin, actividad 2 ms y mapa 47 ms (antes ~0,45 s); coordinador y
      líder, 1–3 ms. Las respuestas de Admin, supervisor, visor, coordinador y líder, con y sin filtros,
      salen iguales que antes (comparadas en la base local y, en la grande, consulta vieja contra nueva).

57. **El Mapa de planeación con una ciudad grande** — **Hecho, en main, dentro del punto 58** (su parte 6: la lista de puestos de a 100 con «Ver más»). Propuesto el 19 nov 2026. El usuario:
    «analiza cada sección si está diseñado a gran escala… también cómo se ve en la página». Medido con el código de
    hoy: en la base grande (287 mil afiliados; todo deshecho al final) y en el navegador con una ciudad inventada
    de 1.200 puestos con afiliados y 1.000 sin (sin tocar la base).
    - Bien a gran escala: el mapa (44 ms para el Admin, 1–3 ms coordinador y líder, 4 KB comprimido), «Actividad en
      vivo» (2 ms), los colegios sin afiliados (13 ms, solo al abrir o cambiar de filtro), la ficha del puesto más
      grande (1.300 afiliados: 21 ms, 24 KB comprimido, por grupos plegados), el Excel del puesto (22 ms), el de
      puestos (en el equipo), buscar (0,2–0,5 s), marcar varios (una consulta) y la nota. Solo Admin, supervisor y
      visor tienen el mapa en el menú: con 20 abiertos, el servidor trabaja ~30 ms por segundo.
    - **Problema serio (de antes, no de este cambio): «Excel de afiliados» del mapa con todos.** 287 mil filas: 1,8 s
      la consulta y **15 s armando el archivo, con el servidor detenido para todos**, 148 MB (sin comprimir) y +1,5 GB
      de memoria: en Railway puede tumbar el servidor. Propuesta: armarlo como el de Organización (con la tabla
      compacta de Informes, ~7 s y +160 MB) o en el navegador, y comprimido.
    - **En pantalla, con 1.200 puestos:** abrir tarda 3,5 s en computador y **10 s en un celular** (4× más lento);
      cada filtro 0,5–0,8 s en computador y **2–5 s en el celular**, porque la lista pinta todos los puestos de una.
      El resumen no cabe («300/1200» se corta en el celular) y faltan los puntos de miles («1.200»). Propuesta: la
      lista muestra los primeros 100 y «Ver 100 más» (buscar y filtrar siguen sobre todos); el mapa pinta los
      círculos en «canvas» (más liviano con miles); el resumen en dos filas en el celular y con puntos de miles.

58. **Toda la app a gran escala (servidor y cómo se ve)** — **Análisis (19 nov 2026)**. El usuario: «dale, empieza
    por el 1, 2 y 3»; después «dale, sigue con el 4 y el 5» y «dale, sigue con el 6 y el 7»: **los 7 hechos, en
    main** (ver abajo). El usuario: «me refiero a toda la app… también cómo se ve en la página». Medido en local con la base de
    carga (287.769 afiliados, 3.000 líderes, 300 coordinadores, 71 mil llamadas), cada pantalla de cada rol en el
    navegador hasta que deja de pedir datos; los roles de campo y las pantallas pesadas del Admin en un celular con el
    procesador 4× más lento; un coordinador armado con 110 líderes y 13 mil afiliados y un líder con 716 (devueltos
    después). Antes, octubre: jornada «fuerte» (~750 personas) con lo del día a día por debajo de 0,3 s (§7).
    - Bien (abren en 0,7–2,5 s, también en el celular lento): Inicio, Organización (por páginas), Buscar, Cargas,
      Digitadores, Revisión de fotos, Censo, Comparar, Gráficas, Pedagogía, Mapa, Transporte, Libreta, Configuración,
      Historial; coordinador (Digitar 1,2 s; Mis Líderes con 110 líderes 1,3 s y 4 KB cada 15 s), líder (716
      afiliados: 1,4 s), digitador, verificador, llamador y pedagogo. PDF de informes aparte y comprimido; Excel del
      Historial con tope (100 mil); tareas pesadas de octubre bien.
    - **Problemas, en orden:**
      1. **Excel de afiliados del Mapa (todos):** 15 s con el servidor detenido para todos, 148 MB, +1,5 GB (punto 57).
         El Excel de la Verificación (lo integrado de una campaña grande) se arma igual: mismo riesgo.
      2. **Llamadas del Admin:** 13 s al abrir; trae las 71 mil llamadas con su afiliado, líder y coordinador (2 MB
         comprimido, 28 MB al abrirse) y filtra en el equipo. Crece con los meses (30 llamadores × 8 meses).
      3. **Generar credenciales en bloque:** todas de una; 3.000 líderes ≈ 1 minuto armando claves, y mientras tanto
         las entradas de todos esperan (con 200: 4 s cada una).
      4. **Informes:** 6,4 MB comprimido (42 MB al abrirse) en cada apertura: en el celular con datos, pesado.
      5. **Credenciales:** pinta los 2.500 líderes sin cuenta de una (28 mil elementos en la página).
      6. **El Mapa con una ciudad grande** (lista de 1.200 puestos de una; punto 57).
      7. Menores: Revisión de fotos pide un resumen de ~1 s cada 15 s; el líder baja su lista completa cada 15 s
         (34 KB con 716: ~8 MB por hora con la pantalla prendida); números sin punto de miles («71396 llamada(s)»).
    - **Hecho (19 nov 2026, en la rama):**
      1. **Excel grandes de a partes** (`shared/xlsx-stream.ts`): el archivo sale mientras se lee la base (un cursor,
         `readInParts` en `shared/in-parts.ts`), de a 1.000 filas y comprimido; hasta 3 a la vez, las demás esperan
         turno; si quien descarga se va, se deja de leer. Excel de afiliados del Mapa (287 mil): 6 s, 14 MB (antes
         148 MB), +160 MB de memoria (antes +1,5 GB), y los demás esperaron como mucho 37 ms (antes 15 s); 4 a la vez:
         3 en 14 s y la cuarta en 20 s. Lo usan también el Excel de la Verificación y el nuevo de Llamadas. Abre en
         Excel, LibreOffice y Google Sheets; la fila de títulos queda fija; pasado el tope de Excel (1.048.576 filas)
         sigue en «Hoja (2)». La pantalla del Mapa dice «Preparando el Excel de afiliados…» (antes no decía nada).
      2. **Llamadas por páginas** (`calls/calls-history.ts`): `GET /calls` devuelve `{ rows, total }` filtrado y
         contado por la base (buscar, resultado, quién llamó, coordinador, líder, desde/hasta en días de Colombia;
         antes se cortaba el día en hora de Londres); índice `call_logs_called_at`. Con un millón de llamadas: la
         primera página en 37 ms, cualquier filtro por debajo de 0,3 s; la pantalla abre en 1,7 s en computador y
         2,3 s en el celular lento (antes 12,9 s con 71 mil). «Cargar más» pide la siguiente; borrar una o las
         marcadas las quita sin volver a cargar. «Borrar todas las filtradas» lo hace el servidor con los mismos
         filtros, solo si siguen siendo las que se veían (si no, no borra nada y pide revisar) y sin tocar las que
         lleguen mientras tanto. «Descargar Excel» sale del servidor con los filtros (1 millón: 32 s, 51 MB; antes
         lo armaba el navegador con lo que tenía). Los coordinadores del filtro son todos los de la campaña; los
         llamadores, los que han llamado. Total con punto de miles («1.000.000 llamadas»).
      3. **Credenciales de a partes** (`auth/password-hash.ts`, `utils/inParts.js`): generar, «Contraseña nueva» de
         los marcados y la carga de staff van de a 100 por pedido, con el avance abajo («Van 500 de 2.500 · No
         cierres esta pantalla»); el servidor cifra 2 claves a la vez para todo el servidor. 300 líderes en 10,6 s y
         las entradas esperaron como mucho 0,1 s (antes, con 200, 4 s cada una); 2.500 en 1 min 30 s–1 min 40 s.
         Si una parte falla, lo que salió se muestra igual para descargarlo y se dice qué hacer. Cada parte queda en
         el Historial con «· parte 3 de 25». Más de 500 por pedido: «Recarga la página».
      - De paso: el turno de las descargas y el de las claves se pasa directo al que espera (con dos a la vez, una
        tercera se colaba); las fechas del Excel de la Verificación y de Llamadas, con un solo formateador (crearlo
        en cada fila hacía que un millón de llamadas tardara 91 s en vez de 32 s).
      4. **Informes y Gráficas con solo lo que cuentan** (`?set=resumen`, ver `REPORT_SETS` en el servidor):
         «Totales de la Campaña» (el que abre primero) y Gráficas piden 7 columnas (líder, censo, foto,
         departamento, municipio, localidad y fecha de ingreso), sin nombres, celulares ni direcciones. Informes abre
         en 1,5 s en computador y 2,9 s en el celular lento (antes 4,6 y 4,2 s), con 1,1 MB toda la pantalla (antes
         6,4 MB). Los listados con personas siguen con la tabla completa. Si un informe lee algo que no vino, en
         desarrollo y en la QA es un error enseguida (no un vacío callado); una prueba compara los totales con las 7
         columnas y con todas.
      5. **Credenciales de a pocos:** los candidatos de a 50 y la tabla de usuarios de a 100 con «Ver más»
         («Seleccionar todos» sigue con todos). Con 2.500 líderes sin cuenta: 2.676 elementos en la página (antes
         28.099) y 1.254 en el celular (antes 11.051).
      6. **El Mapa con una ciudad grande** (punto 57): la lista de puestos de a 100 con «Ver más» (buscar, filtrar,
         ordenar y «Seleccionar» siguen con todos); con más de 400 círculos se pintan en un lienzo (canvas) y tocarlos
         abre el puesto igual; el resumen en dos filas y con punto de miles («300/1.200»). Con la ciudad inventada de
         1.200 puestos: abre en 1,4 s en computador y 2,8 s en el celular lento (antes 3,5 y 10 s); cada filtro
         0,1 s y 0,4–0,5 s (antes 0,5–0,8 y 2–5 s).
      7. **Menores:** el resumen de Revisión de fotos cuenta primero y pone los nombres después: 0,05 s en vez de
         0,5–0,9 s (cada 15 s por cada persona con la pantalla abierta). Punto de miles en los conteos grandes
         (Organización, Credenciales, Gráficas, Totales por Coordinador, el Mapa, «Ver más»). **El líder no
         necesitaba arreglo:** el navegador pregunta cada 15 s si su lista cambió y, si no, baja 0 bytes (la
         etiqueta que ya pone el servidor); el análisis de antes lo había contado mal (34 KB cada vez).
      - **Encontrado al medir: Gráficas no abría con la campaña grande** («No se pudo abrir esta pantalla»): sacaba
        la fecha más vieja y la más nueva pasándole las 287 mil fechas de una a `Math.min(...)`, y se quedaba sin
        pila. En el análisis de antes salió como «bien» por error (la pantalla en blanco también «carga rápido»).
        Arreglado con un ciclo; lo mismo en «Cruzar listas» con un archivo de cientos de miles de filas.

59. **Medir con la base grande antes de entregar y chequeo de escala antes de main** — **Hecho, en main (19 nov
    2026)**. El usuario: «¿por qué cuando se crearon no se hizo de una vez?» (lo del punto 58). Respuesta: cada
    pantalla se probaba con la campaña de prueba (cientos de afiliados) y la QA miraba que funcionara, no cuánto
    tardaba con 287 mil; los problemas solo salen con la base grande. El usuario: «dale, anótalo y arma el chequeo de
    escala».
    - **La regla** (CLAUDE.md y §2): lo nuevo o cambiado que muestre, cuente o baje «de todos» se mide con la base
      grande en computador y en el celular lento, y los números van con la entrega. Antes de main, el chequeo sin
      «falla».
    - **El chequeo** (`qa/escala/pantallas.mjs`, `npm run escala:pantallas`; solo mira, solo local, ver
      `qa/README.md`): todas las pantallas del Admin con sus pestañas, los 18 informes, Gráficas, Transporte, Mapa,
      Credenciales…; las más pesadas también en el celular 4× más lento; la gente de campo en el celular. De cada una:
      cuánto tarda hasta dejar de pedir datos y de decir «Cargando…», cuánto baja, cuántos elementos pinta, **cuánto se
      queda pegada** (sin responder a toques), si queda en blanco y si hay errores. Después baja el Excel de todos los
      afiliados del Mapa y el de todas las Llamadas mientras otro usa EVE. Límites (aviso / falla): computador 3 / 6 s,
      celular 5 / 10 s, peso 2 / 5 MB, elementos 6.000 / 10.000, pegada 1 / 3 s (celular 2 / 6 s), Excel 30 / 120 s,
      lo que esperan los demás 0,3 / 2 s. Reporte en `qa/report/escala.md`.
    - Al armarlo: los canales en vivo (Transporte › El día) no se esperan; el coordinador de la base grande no tiene
      foto, así que solo se miden «Mis líderes» y «Digitar» (las otras pestañas llevan a la foto).
    - **Primera corrida completa (287.769 afiliados): 64 revisadas, 47 bien, 2 avisos, 15 en falla.**
      - Bien: Inicio, Organización, Buscar, Cargas, Digitadores, Fotos, Censo, Comparar, Totales de la Campaña,
        Fichas, Directorio, Credenciales del informe, Cruces, Pedagogía, Llamadas, Transporte (todas las pestañas),
        Mapa, Libreta del Visor, Credenciales, Historial y toda la gente de campo (0,8–2,6 s). Excel del Mapa con
        todos: 7,1 s y 14,4 MB; Excel de Llamadas: 2,6 s; los demás esperaron menos de 0,1 s.
      - **Falla, 13 informes que bajan la tabla completa de afiliados (6,3 MB) al abrirse**: Consolidado, Resumen
        general, Totales por coordinador, Por coordinador, General por coordinador, Distribución por puesto,
        Coordinador por localidad, Dónde vota, General de afiliados, Por líder, Planillas, Cumpleaños y edades y No
        encontrados. Consolidado en el celular: 7,2 s. Además Resumen general pinta 23 mil elementos, Planillas 17 mil
        y Por líder 16 mil.
      - **Falla nueva, encontrada con la medida de «pegada»: General de afiliados deja la pantalla sin responder
        12 s en el computador y 51 s en el celular lento** (ordena las 287 mil filas calculando el orden en cada
        comparación). No encontrados: 2,7 s pegada.
      - Avisos: Gráficas en el celular, 3,9 s pegada; Configuración pinta 6.530 elementos (las listas de los 300
        coordinadores y los 500 líderes para escoger).
      - **Pendiente, propuesta (sin aprobar):** los informes que solo cuentan, con solo las columnas que usan (como
        Totales de la Campaña); los listados con personas, por páginas o por coordinador; ordenar calculando la llave
        una vez por fila. Hasta que se arregle, el chequeo no pasa: el usuario decide si sube a main el chequeo antes.

60. **Auxiliar del Visor (rol nuevo)** — **Hecho, en main (19 nov 2026; ADR 0014)**, con «si que el visor pueda borrar
    todo, dale hazlo así». El usuario: «hazme una propuesta de
    un rol aux que usará el Visor, solo es para darle credenciales a alguien para que ayude a poner las notas, crear las
    reuniones, agregar algún contacto». Hoy el jefe y su asistente usan el mismo usuario del Visor (punto 36).
    - Una cuenta propia por persona, del mismo tipo que los ayudantes del coordinador (punto 1): la crea el Admin en
      Credenciales, ligada a un Visor; nombre opcional; usuario tipo `<visor>.aux1`; sin tope; la contraseña cifrada,
      la ven el Admin y el Visor («Copiar», «Mandar por WhatsApp»); el Admin suspende, cambia la contraseña o quita (se
      le cierra la sesión y lo hecho se queda). Queda en el Historial.
    - Trabaja **en la libreta de su Visor** (no en una propia): crea reuniones, pasa lista (también sin señal), sube
      fotos, agrega contactos y los manda a «Pasar a afiliado» (el Admin lo ve como «Lo mandó Ana, auxiliar del
      Visor»), y anota notas y recordatorios. Cada cosa dice quién la hizo («por Ana»).
    - Solo ve «Mi libreta» y un buscador de personas con una ficha corta (nombre, rol, de quién es, celular) para
      anotar o agregar a una reunión. No ve Organización completa, Informes, Gráficas, Mapa ni Transporte, y no
      descarga Excel ni PDF.
    - Preguntas al usuario: ¿el auxiliar ve todas las notas del Visor o solo las que escribe él (recomendado: solo las
      suyas; el Visor las ve todas)? ¿La cuenta la crea el Admin (recomendado) o el Visor desde su libreta? ¿Puede
      borrar reuniones y contactos, o solo el Visor?
    - Con las respuestas: maqueta, después el «dale» para programar, y un ADR (rol nuevo).
    - **Respuestas del usuario (19 nov 2026):** ve **solo sus notas**; la cuenta la crea **el Admin**; borra **solo lo
      suyo**. Maqueta con 9 pantallas: https://claude.ai/artifact/U3o9zb7Ts8ojmpRoDycvbj (privada): Admin ›
      Credenciales con los auxiliares de cada Visor (crear, contraseña con «Copiar» y «WhatsApp», suspender, cambiar
      contraseña, quitar) y la ventana «Nuevo auxiliar» (qué podrá y qué no); el auxiliar en el celular (Libreta de
      Carlos con «Para hoy», Mis notas, Reuniones con «Creada por ti / por Carlos», Contactos, Buscar persona con
      ficha corta); el Visor con «Tus auxiliares» y sus notas con «por Ana»; el Admin con «La creó» en las reuniones y
      «La mandó Ana Rojas, auxiliar de Carlos Pérez» en Del Visor.
    - Supuestos de la maqueta para confirmar: ve todos los contactos de la libreta (corrige y borra solo los suyos);
      pasa lista y sube fotos en cualquier reunión de la libreta; sus recordatorios le salen a él; sin Excel ni PDF.
    - El usuario, al ver la maqueta: «todo eso lo ve el visor verdad?» (sí: lo del auxiliar queda en la libreta del Visor,
      con su nombre) y «si que el visor pueda borrar todo, dale hazlo así»: el Visor corrige y borra todo, también lo del
      auxiliar. Los supuestos de la maqueta quedaron así.
    - **Cómo quedó:**
      - Servidor: rol `visor_aux`; `helperOf` = la cédula de la persona del Visor; contraseña también cifrada
        (`helperSecret`). `notebook/notebook-actor.ts` (reglas: de quién es la libreta, quién ve qué notas, quién cambia
        qué) y `notebook-actors.service.ts` (en cada pedido; si el Visor ya no está o está suspendido, el auxiliar no
        trabaja). Notas, reuniones, fotos de reunión y contactos con `authorUserId` y `authorName`; contactos con
        `sentByUserId` y `sentByName`. El auxiliar ve solo sus notas y cambia o borra solo lo suyo (`canChange` y `by`
        en cada reunión y contacto); termina y pasa lista en cualquier reunión. `/visor-aux` (solo Admin, con
        Historial) para crear, cambiar contraseña, suspender, reactivar y quitar (queda en «Eliminados» y se recupera
        con su mismo Visor). `/notebook/team` (solo el Visor) y `/notebook/person/:cedula/card` (ficha corta). El
        `RolesGuard` le deja solo `/notebook`, su latido y entrar o salir (`auxRouteAllowed`), ni las rutas sin
        `@Roles`. Al agregarlo como afiliado: «Digitado por Ana Rojas (auxiliar de Carlos Pérez)».
      - Pantallas: `VisorAuxHome` (buscador arriba que abre la ficha corta `AuxPersonCard` con «Anotar», «A una
        reunión» y «Llamar»; «Libreta de <Visor>», «Mis notas», «‹ Libreta», sin Excel ni PDF ni borrar lo ajeno);
        `VisorTeamCard` («Tus auxiliares» del Visor) y «Todas · Mías · De Ana» en sus notas; `VisorAuxCard` en
        Credenciales; «Creada por …» en reuniones y «Lo agregó …» en contactos; el Admin ve «Creada por … (auxiliar)»,
        «N de sus auxiliares» en las notas y «lo mandó Ana, auxiliar de …» en «Del Visor».
      - Pruebas: servidor 1.115 (nuevas: reglas del auxiliar, rutas cerradas, notas solo suyas, y que cada consulta de
        contactos lleve justo sus parámetros), pantallas 800; QA que escribe nueva
        `qa/escribe/e2e/63-auxiliar-visor.spec.mjs` ([aux-crear] [aux-libreta] [aux-limites] [aux-visor], también
        abre sus contactos); la matriz de permisos con `visor_aux`. Probado a mano contra el servidor: no abre
        coordinadores, líderes, informes, usuarios ni nada fuera de la libreta (403); todo limpio después. QA completa:
        la que mira 5.138 bien (0 fallaron) y la que escribe 141 bien (0 fallaron).
      - **Medido con la base grande** (287 mil afiliados; un Visor y un auxiliar de medición, borrados después):
        buscar en toda la campaña 15–55 ms (25 resultados, ~3 KB); la ficha corta 8–9 ms; la libreta, las notas, las
        reuniones y los contactos del auxiliar 6–15 ms; en el celular 4× más lento la libreta abre en 1,7 s, los
        resultados de «maria gomez» en 0,4 s y la ficha corta en 0,2 s, 130 elementos.
      - **Encontrado al medir y arreglado:** los contactos del auxiliar daban error (la lista llevaba un parámetro de
        más que la base rechazaba); la QA no lo vio porque la prueba no abría sus contactos. Ahora la prueba los abre y
        una prueba del servidor revisa los parámetros de cada consulta de contactos.

61. **Modo discreto para toda la app** — **Hecho, en main (20 nov 2026; ADR 0015)**, con «ok, solo cuidado pones ese
    mensaje permanente, hazlo» (el aviso de «prendido» del Super Admin no se queda fijo). El usuario: «¿cómo está hecho el
    modo restringido? siento que se pensó mal, es para aplicar a toda la app: apenas lo habilite y alguien busque la app
    con el link, enseguida le cambia para toda la app, o sea también campañas, todas en general».
    - **Cómo está hoy** (punto 41, ADR 0011): un interruptor **por campaña**. La campaña que no se prende sigue con EVE;
      el Admin siempre ve EVE. La entrada, que sale antes de saber quién entra, solo es neutra si se abrió desde la
      dirección neutra (el dominio que falta comprar) o si en ese equipo ya entró alguien de una campaña discreta. Desde
      el link de siempre en un celular nuevo, la entrada dice EVE.
    - **Propuesta:**
      - Un solo interruptor del Super Admin, «Modo discreto en toda la app», con un solo nombre neutro («Registro» si
        va vacío). Reemplaza al de cada campaña.
      - Prendido, cualquiera que abra el link, desde cualquier dirección y en cualquier equipo, ve la app neutra desde
        el primer instante: la página arranca neutra y solo pasa a EVE si el servidor dice que está apagado. Vale para
        todas las campañas, también las nuevas, y para todos los roles.
      - Quien ya está adentro ve el cambio en menos de un minuto, sin volver a entrar.
      - Lo que se reparte (mensajes del ayudante y del auxiliar, credenciales del digitador) sale sin EVE y con la
        dirección neutra si ya hay una.
      - Sigue sin taparse solo con el interruptor: la dirección de la página (hace falta el dominio neutro), la app ya
        instalada con el nombre EVE (hay que instalarla de nuevo) y los rastros en el código.
    - **Decidido** («dale, hazme la maqueta así como recomiendas», 20 nov):
      - el Admin también lo ve neutro;
      - el Super Admin sigue viendo EVE dentro de su panel; su entrada sale neutra como la de todos;
      - se quita el interruptor de cada campaña: queda uno solo, con un solo nombre.

    Maqueta (privada): https://claude.ai/artifact/CmEpeCwJULPaLbG8Pk2gSq. Tiene:
    - Super Admin › Campañas: el interruptor único, el nombre, la dirección neutra, cómo se ve y las campañas sin
      interruptor propio; la ventana para confirmar antes de prenderlo;
    - la entrada desde el link de siempre en un celular nuevo, hoy (dice EVE) y con el cambio (neutra);
    - un líder ya adentro;
    - Configuración del Admin con el aviso;
    - los mensajes y credenciales que se reparten.

    **Cómo quedó:**
    - Servidor: `discreet` y `discreetName` en `public.platform_settings`, en memoria en cada servidor
      (`TenancyService.look()`, se repasa cada 10 s). La primera vez, si alguna campaña tenía el modo de antes, queda
      prendido para toda la app (`lookFromCampaigns`). Rutas `GET`/`PATCH /platform/discreet-mode` (solo el Super
      Admin); crear o cambiar una campaña ya no lo toca. `GET /look` responde `{ neutral, discreet, name }`. La entrada,
      el cambio de vista, «Entrar como soporte» y el «sigo aquí» traen el modo de toda la app (`userLook`). El aviso al
      celular del encargado de punto y la app de autenticación del Admin (al activar o cambiar de celular) van con el
      nombre neutro.
    - Pantallas (`utils/look.js`): EVE solo para el Super Admin. La app pregunta `/look` cada vez que abre y, hasta
      saberlo, sale neutra; `index.html` ya no repone un EVE guardado. Super Admin › Campañas: la tarjeta «Modo
      discreto en toda la app» (interruptor con confirmación, nombre, cómo se ve) y la dirección neutra, arriba de la
      lista; las campañas ya no tienen el suyo. El «Listo» de prender o apagar se va solo a los 6 s. El Admin: su menú
      y su pestaña con el nombre neutro, y en Configuración «Toda la app está en modo discreto» (sin decir EVE).
    - Textos sin EVE también para el Admin: las pantallas de dos pasos («Entrar», el código de la app), «quedó tu
      celular nuevo», Distancia a pie («la app mide…»).
    - Pruebas: servidor 1.120 (nuevas: el modo de toda la app, el paso de las campañas, `/look`, la ruta del Super
      Admin, la app de autenticación con nombre neutro), pantallas 803 (`look.test.js` rehecho); la matriz de permisos
      con las dos rutas nuevas. QA que escribe `53-modo-discreto` rehecha: [sup-discreto] [sup-discreto-gente]
      [sup-discreto-admin] [sup-discreto-link] (un celular nuevo y uno que ya había visto EVE: la pestaña nunca dice
      EVE) [sup-discreto-apagar]. Al correrla apareció que el aviso del Admin decía «EVE»: se cambió.
    - **Encontrado en la QA completa y arreglado:** en una campaña Edil la app no podía preguntar `/look` con la
      sesión abierta (la lista blanca de la Edil la rechazaba con 403; antes solo se preguntaba sin sesión). Se agregó
      `GET /look` a la lista de la Edil (solo lee, sin nada de la campaña), con su prueba. QA completa después:
      la que mira 5.165 bien y la que escribe 142 bien (0 fallaron).
    - Visto en el navegador (computador y celular): en un celular nuevo 4× más lento la entrada sale «Ingresar» y a
      los 0,9 s el nombre neutro, sin pasar por EVE; el líder y el Admin, con el nombre neutro desde que abren. La base
      de prueba quedó como estaba.
    - Base grande: no cambia ninguna lista ni descarga «de todos»; lo nuevo es una pregunta (`/look`) al abrir, que el
      servidor responde de memoria.

62. **Modo discreto: que la tarjeta del Super Admin no estorbe** — **Hecho, en main (20 nov 2026; ADR 0015)**, con «dale
    también de dejarlo sin nada […] hazlo» (ver el punto 63). El
    usuario: «quedó bien, pero no es necesario que lo tenga de manera permanente esa pestaña, hazle algo que pueda
    ocultar o algo así para que no estorbe».
    - Hoy, arriba de Super Admin › Campañas van dos tarjetas grandes («Modo discreto en toda la app» y «Dirección
      neutra») que empujan la lista de campañas hacia abajo, aunque se tocan muy pocas veces.
    - **Recomendado: plegarlas en una sola línea.**
      - Cerrada, como sale siempre al entrar: una franja delgada arriba de la lista, «Modo discreto: prendido · la
        gente ve «Agenda Sur»» y el botón «Cambiar ▾». Apagado: «Modo discreto: apagado», en gris. Sin dirección
        neutra, al final «· sin dirección neutra».
      - «Cambiar ▾» abre todo lo de hoy en una sola tarjeta: el interruptor, el nombre, la vista previa y la dirección
        neutra. «Cerrar ▴» la pliega. No recuerda que quedó abierta: siempre arranca cerrada.
      - Pasa de unos 600 px a una línea; la lista de campañas queda arriba.
    - Otra opción: llevarlo a su propia pestaña del menú del Super Admin y no dejar nada en Campañas. Contra: no se
      ve de un vistazo si está prendido.
    - El aviso del Admin en Configuración, igual: una línea («Toda la app está en modo discreto: «Agenda Sur»») con
      «Ver más ▾».

63. **Modo discreto: cambiar el ícono cuando quiera** — **Hecho, en main (20 nov 2026; ADR 0015)**, con «dale también de
    dejarlo sin nada, o sea sin que salga ni título ni ícono, solo el login, déjale la opción, hazlo». El usuario: «¿será
    que algo para que pueda cambiar el ícono cuando quiera? Me gustaría, eso puede confundir a la gente y eso me gusta,
    cuando yo quiera».
    - Hoy el ícono neutro es uno fijo (`frontend-eve/public/neutral/`: las tres rayas sobre gris azulado).
    - **Recomendado:** en la misma tarjeta del modo discreto (punto 62), junto al nombre, «Ícono que ve la gente»:
      - una galería de unos 12 íconos neutros (calendario, nota, carpeta, chulito, estrella, hoja, mapa…) y el color
        de fondo;
      - «Subir el tuyo»: una imagen PNG o JPG; la app la recorta en cuadrado y arma los tamaños (pestaña, iPhone,
        Android). Se guarda en el servidor ya convertida a PNG, así no entra nada raro con la imagen;
      - la vista previa (pestaña, app instalada y entrada) cambia al escoger, y se guarda con «Guardar».
    - Dónde cambia: la pestaña, la entrada, el menú, el aviso del Admin, el aviso al celular del encargado de punto y la
      app instalada. Quien está adentro lo ve en menos de un minuto, como el nombre.
    - Lo que no depende de la app: en Android, el ícono de la app ya instalada cambia cuando el celular revisa (puede
      tardar hasta un día y a veces le pregunta a la persona si acepta el ícono nuevo); en iPhone se queda el de antes
      hasta que la instalen de nuevo.

    **Cómo quedó (puntos 62 y 63):**
    - Super Admin › Campañas: la línea «Modo discreto: … · la gente ve «…»» (apagado, «sin dirección neutra» o «la
      entrada sin nombre ni ícono») con «Cambiar ▾», que abre en una sola tarjeta el interruptor (con confirmación),
      «Qué ve la gente en la entrada» (el nombre y el ícono, o «Nada: solo el formulario para entrar»), el nombre, la
      galería (12 dibujos, 8 colores), «Subir el tuyo» (ventana para mover y acercar la imagen), «Volver al ícono de
      siempre», la vista previa, «Guardar los cambios» y la dirección neutra. El «Listo» se va a los 6 s.
    - El ícono: el navegador arma los PNG de cada tamaño (`frontend-eve/src/utils/neutralIcons.js`) y el servidor
      solo revisa que sean PNG del tamaño justo y no muy pesados (`cleanIconUpload` en `tenancy/look.ts`). Se guardan
      en `public.platform_icons`; `GET /look/icon/<tamaño>.png?v=` los sirve sin sesión (también en la Edil), de
      memoria y con la versión en la dirección. Rutas del Super Admin: `PUT`/`DELETE /platform/discreet-mode/icon`.
      Lo llevan la pestaña, la entrada, el menú, el aviso del Admin, la app instalada (manifiesto del servidor) y el
      aviso al celular del encargado de punto.
    - «Sin nada»: la entrada solo con el formulario, la pestaña sin título y con un ícono en blanco
      (`public/neutral/blank.png`), el menú sin nombre; la app instalada usa el nombre y el ícono escogidos.
    - El aviso del Admin en Configuración: una línea con «Ver más ▾».
    - Pruebas: servidor 1.127 (nuevas: revisión de las imágenes, la ruta pública con su caché, el manifiesto con el
      ícono, guardar, servir y quitar el ícono), pantallas 811 (`neutralIcons.test.js` nuevo, `look.test.js`); la
      matriz de permisos con las tres rutas nuevas. QA que escribe `53-modo-discreto`: 7 pruebas, con
      [sup-discreto-icono] (galería, imagen propia recortada y volver al de siempre) y [sup-discreto-sinnada].
    - Visto en el navegador (computador y celular): la línea plegada, la tarjeta abierta, la ventana de subir, la
      entrada con el ícono nuevo (celular 4× más lento) y la entrada «sin nada» (solo el formulario, pestaña sin
      título). La base de prueba quedó como estaba.
    - Base grande: no cambia ninguna lista ni descarga «de todos»; las imágenes del ícono se sirven de memoria y el
      navegador las guarda mientras no cambie la versión.
    - QA completa: la que mira 5.190 bien y la que escribe 144 bien (0 fallaron).

    Maqueta de los puntos 62 y 63 (privada): https://claude.ai/artifact/1UALuiodLWkShYNhkJGjg2, con «hazme las
    maquetas» (20 nov). Tiene: Campañas con la línea plegada y la línea en cada caso (prendido, apagado, sin dirección
    neutra, recién guardado); la tarjeta abierta con el nombre, la galería de íconos y colores (se puede tocar) y la
    dirección neutra; «Subir el tuyo» (recortar y usar); la entrada y la app instalada con el ícono nuevo; el aviso del
    Admin en una línea. Se dibujó con la galería y además subir (lo recomendado), y así se hizo.

64. **Actividades con los líderes (entregas con foto)** — **Hecho, en main (21 nov 2026)**, con «hazlo con las reglas
    actuales» sobre la maqueta y «súbelo a main». ADR 0016. El usuario:
    «a veces hacemos actividades a los líderes, ejemplo entregamos anchetas u otras actividades, entonces asignamos a
    una persona que haga entrega de eso, sería bueno que esa pudiera tomar una foto, sería lo mismo que pedagogía de
    líderes, no sé si cambiarle el modo o algo así». Propuesta (sesión `claude/dreamy-mendel-nnvhaw`):
    - **No cambiarle el modo a Pedagogía de Líderes**: allá hay notas, correcciones de dirección y celular, estados
      revisados e historial de visitas; mezclar entregas ahí ensucia ese historial y sus informes, y el que entrega no
      siempre es el pedagogo. Mejor algo aparte, **«Entregas»** (Campo), armado como las rondas de Pedagogía de
      Afiliados: cada entrega es una «ronda» con su nombre.
    - El Admin crea la entrega: nombre («Anchetas diciembre»), qué se entrega, fecha límite si quiere, a quiénes
      (todos los líderes, los de unos coordinadores o elegidos uno a uno), si la foto es obligatoria y si pide la
      ubicación. Reparte los líderes entre los encargados (por coordinador o uno a uno).
    - Quién entrega: **un rol nuevo, «Encargado de entregas»** (recomendado; se crea en Credenciales como los
      pedagogos, solo ve las entregas que le asignan) o, si se prefiere, que también se le puedan asignar a los
      pedagogos de líderes.
    - En el celular del encargado: su lista de líderes de esa entrega con dirección, celular y cómo llegar;
      «Entregado» con foto (cámara), quién lo recibió (el líder u otra persona) y nota; o «No se pudo» con el motivo.
      Funciona sin señal, como lo de los pedagogos.
    - El Admin (y Supervisor y Visor para consultar): cómo va cada entrega (entregados de cuántos, por encargado y por
      coordinador), las fotos y el Excel. En la ficha del líder, «Recibió Anchetas diciembre» con su foto.
    - Escala: hoy es para líderes (cientos); se deja pensado para que más adelante sirva a coordinadores o afiliados
      (cientos de miles), con las listas por partes. Rol y módulo nuevos: ADR, tablas de cada campaña, fotos con la
      llave de la campaña y la revisión rápida de seguridad antes de main.
    - Preguntas al usuario: quién entrega (rol nuevo o pedagogos); solo líderes o también coordinadores y afiliados;
      foto y ubicación obligatorias; si el coordinador ve qué líderes suyos ya recibieron; si se cuenta la cantidad
      (por ejemplo 2 anchetas). Con las respuestas, la maqueta.
    - **Ajuste (20 nov), lo que aclaró el usuario:** «no es un rol como tal, podría ser perfectamente en pedagogía de
      líderes, es tener la posibilidad de que puedan tomarle foto al líder pero sin que le pida ese poco de opciones de
      dirección, celular». Hoy la nota de visita pide estado, «¿Tenía publicidad?», «¿La dirección es correcta?»,
      «¿El número es correcto?» (con correcciones), observación y las fotos opcionales. Propuesta ajustada, dentro de
      Pedagogía de Líderes y con las mismas asignaciones (sin rol nuevo):
      - En la ficha del líder, dos botones: **«Nota de visita»** (lo de siempre) y **«Entrega»** (nuevo, corto):
        elegir la actividad, la foto del líder (obligatoria) y una nota si quiere. Nada de dirección, celular ni
        publicidad.
      - Las actividades las crea el Admin en Pedagogía (por ejemplo «Anchetas diciembre»), para que después se puedan
        contar; si no hay ninguna abierta, el botón «Entrega» no sale.
      - Una entrega no cambia el estado de pedagogía del líder ni cuenta como visita; en el historial sale aparte
        («Entrega: Anchetas diciembre», con la foto).
      - El Admin ve, por actividad, a cuántos líderes ya se les entregó (por pedagogo y por coordinador), las fotos y
        el Excel.
      - Preguntas: actividades creadas por el Admin o escritas por el pedagogo; foto obligatoria; si el Admin elige a
        qué líderes va cada actividad o vale para todos los que tiene asignados el pedagogo.
    - **Segundo ajuste (20 nov):** el usuario respondió «sí» y pidió poder ocultarlo: «es el mismo rol con otra pestaña
      habilitada o algo así». Propuesta: el pedagogo de líderes tiene dos pestañas, **«Visitas»** (lo de hoy) y
      **«Entregas»**. El Admin decide, por cada pedagogo, qué pestañas ve (Visitas, Entregas o las dos; por defecto solo
      Visitas, como hoy), así una persona que solo reparte ve solo Entregas. Cada actividad se abre y se cierra: al
      cerrarla desaparece de los celulares, pero quedan el conteo, las fotos y el Excel. Sin actividades abiertas, la
      pestaña «Entregas» no sale. Se toman las tres recomendaciones (actividades del Admin, foto obligatoria, para todos
      los líderes asignados al pedagogo) salvo que el usuario diga otra cosa. Siguiente paso: la maqueta.
    - **Tercer ajuste (20 nov), la idea aclarada:** el usuario: «a veces son hasta los mismos coordinadores con sus
      líderes que hacen eso … habilito actividad, y que en cada rol de coordinador les salga la pestaña y puedan subir
      eso, pero también tenerlo en pedagogo de líderes si en caso dado se asigna otra persona». Propuesta:
      - Ya no es solo de Pedagogía: una sección **«Actividades»** en Campo (junto a Pedagogía, Llamadas y Transporte).
        El Admin crea la actividad (nombre, qué se entrega, fecha límite si quiere) y elige **quién la hace**: los
        coordinadores (cada uno con sus líderes), los pedagogos de líderes (cada uno con los líderes que tiene
        asignados) o los dos. La abre y la cierra cuando quiera.
      - Al coordinador le sale la pestaña **«Actividades»** en su celular solo mientras haya una abierta para
        coordinadores; al pedagogo, igual. Por cada pedagogo, el Admin puede dejarle «solo Actividades» (alguien que
        solo reparte).
      - Por cada líder: «Entregar» con la foto (obligatoria) y una nota si quiere, también sin señal. Un líder se
        entrega una sola vez por actividad: si el coordinador y un pedagogo lo tienen, cuenta el primero y al otro le
        sale «Ya la entregó …».
      - El Admin (y Supervisor y Visor, solo para mirar) ve cada actividad: entregadas de cuántas, por coordinador y
        por quién entregó, las fotos y el Excel; en la ficha del líder, la actividad con su foto. Al cerrarla
        desaparece de los celulares y queda todo lo hecho.
      - Tablas de cada campaña (actividad y entregas), fotos con la llave de la campaña, ADR y la revisión rápida de
        seguridad antes de main.
      - Por definir con el usuario: si quien entregó puede corregir (cambiar la foto) mientras esté abierta y si el
        Admin puede borrar una entrega equivocada; si también aplica a las campañas Edil.
    - **Decidido (20 nov)**, el usuario: «1. sí, 2. sí, 3. no, regálame las maquetas»:
      - quien entregó puede corregir su entrega (cambiar la foto o la nota) mientras la actividad esté abierta; al
        cerrarla ya no;
      - el Admin puede borrar una entrega equivocada, con el motivo, y queda en el Historial;
      - no va para las campañas Edil (sus rutas no entran en la lista blanca).
      - Siguiente paso: la maqueta (Admin, pestaña del coordinador y del pedagogo); se programa solo con su «dale».

    Maqueta (privada, 13 pantallas): https://claude.ai/artifact/P4M1Ys8XUVbnQ5iwegCAkG. Tiene:
    - Admin › Campo › **Actividades** (nueva en el menú): las abiertas con su avance y las cerradas; la ventana
      «Nueva actividad»; cómo va una (por coordinador, por quién entregó y las entregas con foto); la ventana para
      borrar una entrega con el motivo; Pedagogía › Asignaciones con «Ve en el celular» por pedagogo; la ficha del
      líder con sus actividades.
    - Celular del coordinador: «Qué ver: Digitar · Mis Líderes · Actividades», la lista con «Faltan» y «Entregadas»,
      entregar con foto, una ya entregada con «Cambiar la foto o la nota» y una que entregó otra persona.
    - Celular del pedagogo: «Visitas · Actividades» y el de «solo Actividades» sin ninguna abierta.
    - Supuestos de la maqueta, para confirmar: el Admin elige si es para todos los líderes o solo los de unos
      coordinadores; una cerrada se puede volver a abrir; si hay varias abiertas, se elige cuál en el celular; el
      avance del coordinador cuenta también lo que entregaron los pedagogos a sus líderes; por pedagogo, «Visitas y
      Actividades» (como viene), «Solo Visitas» o «Solo Actividades»; en el celular del pedagogo las dos opciones
      van arriba, como las del coordinador; al borrar una entrega, el líder vuelve a «Faltan» y la foto se borra.
    - **El «dale» (21 nov)**, el usuario: «ok, tomar foto y de galería, todo eso tiene que aparecer en la ficha oíste, lo
      relacionas, lo mismo también si eliminamos un líder que le relacione las fotos … hazlo con las reglas actuales,
      no quiero errores, ten mucho cuidado, también piensa en un sistema de filtro, gran escala todo eso». Se toman los
      supuestos de la maqueta.

    **Cómo quedó:**
    - **Servidor** (`backend-eve/src/activities/`, ADR 0016): tablas de cada campaña `activities` y
      `activity_deliveries` (una por líder y actividad; el id del celular, único; la foto; la nota; quién, como texto).
      El líder va suelto, con su nombre y su coordinador de ese día: si se elimina, la entrega y la foto quedan («Ya
      no es líder») y vuelven solas si se sube otra vez con la misma cédula. `users.fieldTabs`: qué ve cada pedagogo.
      - Admin (`/activities`): crear (se crea abierta), editar, cerrar, volver a abrir, borrar solo si no tiene
        entregas; cómo va (`summary`), por coordinador, por quién entregó y los líderes por estado (Entregadas, Faltan,
        «Ya no es líder»), todo por páginas con filtros (coordinador, rol o persona que entregó, desde/hasta en días de
        Colombia, nombre o cédula); el Excel por partes (Admin y Supervisor, al Historial); borrar una entrega con el
        motivo (al Historial); la ficha (`/activities/leader/:cedula`); qué ve cada pedagogo (al Historial). El
        Supervisor y el Visor miran.
      - Celular (`/activities/mine`, coordinador y pedagogo de líderes): las abiertas que le tocan con su avance; sus
        líderes (todos de una vez, hasta 2.000, sin fotos); uno con su foto; el permiso para subir la foto; entregar;
        corregir. Solo sus líderes (el pedagogo: los de sus coordinadores y los sueltos); el ayudante no; el coordinador
        con «Mis Líderes» apagado sí (`coordinator-digit.rules.ts`). «Ya la entregó …» solo si el líder es suyo.
      - La foto va directo a Amazon (`c<campaña>/actividades/act-<id>/<líder>/<id del celular>.jpg`); el servidor
        revisa el camino y que ya esté subida; una rechazada se borra solo si ninguna entrega la usa.
      - Un pedagogo en «Solo Actividades» no usa las visitas (`PedagogyService.assertVisitsTab`).
      - No va en las Edil (no está en su lista blanca).
      - La ficha: las fotos de las entregas en «Actividades (entregas)» (`lookup/person-photos`).
    - **Pantallas**: Campo › **Actividades** (`ActivitiesPanel.jsx`; la actividad y la pestaña van en la dirección:
      `?actividad=1&vista=lideres`); en el celular del Admin, los coordinadores en tarjetas. La pestaña «Actividades»
      del coordinador (`CoordinatorHome`) y del pedagogo («Visitas · Actividades», o solo Actividades con el aviso si
      no hay ninguna abierta), las dos con `FieldActivities.jsx`: Faltan / Entregadas / Todos, buscador por nombre,
      barrio o cédula, el pedagogo por coordinador, «Entregar» con **Cámara o Galería** y nota, «Cambiar la foto o la
      nota», «Ya la entregó …». Sin señal: la entrega con la foto ya achicada queda en el celular (IndexedDB,
      `utils/activityQueue.js`), sale «Por subir» y se sube sola al abrir, al volver la señal y cada 30 s; la lista se
      guarda para abrirla sin señal. Pedagogía › Asignaciones: «Qué ve cada pedagogo en su celular». La ficha:
      «Actividades» del líder (también si ya no es líder).
    - **Al revisarlo se cerraron, antes de subir**: (1) el mensaje «Ya la entregó…» dejaba saber quién entregó a un
      líder ajeno; (2) mandar a propósito el camino de la foto de otra persona hacía que el servidor la borrara;
      (3) si el Admin cerraba la actividad mientras una entrega esperaba sin señal, la pestaña desaparecía y la
      entrega quedaba en el celular sin subir ni avisar: ahora la pestaña sigue mientras algo espere o no haya
      entrado, intenta subirla y dice «No entró la entrega de …: Esta actividad ya se cerró» hasta que tocan
      «Entendido» (la rechazada queda en el celular marcada con el porqué, sin la foto, así el aviso no se pierde
      aunque se cierre la app; lo encontró la QA, igual que un aviso repetido con dos subidas a la vez).
    - **Verificado**: pruebas del servidor (1.148, 20 nuevas de Actividades) y de pantallas (820), lint (sin errores;
      2 avisos de antes) y compilación. **QA completa**: la de solo lectura 5.358 pasaron, 0 fallaron (20 saltadas;
      el recorrido del navegador se repitió con el código final: 0 fallaron); la que escribe, 154 pasaron y la de
      Actividades falló por lo de la actividad cerrada (abajo, el n.º 3), arreglado: las 13 de Actividades pasan. QA nueva que escribe (`escribe/e2e/64-actividades` y
      `65-actividades.celular`: 13 pruebas, 11 puntos nuevos del checklist «act-»), una de solo lectura
      (`e2e/actividades.spec.mjs`) y la matriz de permisos de la API, que toma sola las 21 rutas nuevas. En el
      navegador, en computador y en celular (iPhone 13 y Pixel 7): entregar con foto de la galería, «Ya la entregó…»,
      cambiar la foto, sin señal (se cierra la app y al abrir sube; vuelve la señal con la app abierta y sube), la
      ficha, borrar con motivo, nada se sale de la pantalla y sin errores.
    - **Medido con la base grande** (266.500 afiliados, 3.000 líderes, 300 coordinadores; `qa/escala/actividades-base.sql`
      le agrega 2 actividades con 4.800 entregas y 20 coordinadores al pedagogo de carga), con `npm run escala:pantallas`:
      | Pantalla | Computador | Celular 4× más lento |
      |---|---|---|
      | Actividades (la lista) | 1,0 s · 2 KB · 177 elementos | — |
      | Cómo va: por coordinador (300) | 1,0 s · 2 KB · 607 | 1,5 s · 2 KB · 478 |
      | Por quién entregó | 0,8 s · 2 KB · 351 | — |
      | Líderes y fotos (24 por página) | 1,1 s · 3 KB · 425 | 1,7 s · 3 KB · 425 |
      | Ficha de un líder (con sus actividades) | 1,1 s · 4 KB · 627 | 2,0 s · 4 KB · 627 |
      | Coordinador › Actividades (10 líderes) | — | 1,2 s · 2 KB · 72 |
      | Pedagogo › Actividades (200 líderes) | — | 1,4 s · 5 KB · 205 |
      Todas «bien», ninguna se quedó pegada. El chequeo ahora le permite la ubicación al navegador: antes el pedagogo
      se medía en el aviso de la ubicación (1 KB); ahora su panel de visitas: 1,5 s · 8 KB · 215.
      En el servidor: el Excel de la actividad con sus 3.000 líderes sale en 0,27 s (95 KB) y mientras tanto los demás
      esperaron como máximo 0,14 s (antes 0,03 s); las listas del Admin con filtros, 10–80 ms (la de las fotos, 30 por
      página con sus direcciones firmadas: 35 KB); la lista del pedagogo con sus 200 líderes, 17 ms y 48 KB.
    - **Antes de subir a main** (con el código final): QA completa 5.358 pasaron, 0 fallaron (20 saltadas). Chequeo de
      escala completo (266.500 afiliados): 74 revisadas, 57 bien, 2 avisos y 15 en falla. Las 15 son las de siempre
      (punto 59): los 13 informes que bajan la tabla completa de afiliados (5,2 MB) y en el celular Consolidado (7,5 s)
      y General de afiliados (pegada 52 s). Los 2 avisos también son los de antes: Gráficas en el celular (pegada 2,7 s)
      y Configuración (6.532 elementos). Esta entrega no toca los informes. Se subió así con «súbelo a main»: el usuario
      sabía que el chequeo no pasa limpio por esos informes (la misma excepción del punto 60). Lo de Actividades, todo
      «bien». Los Excel grandes: el Mapa con todos, 5,5 s (11,5 MB); Llamadas, 2,3 s; los demás esperaron menos de 0,1 s.
    - **Queda**: la cola sin señal (IndexedDB) queda en el equipo hasta que suba, del dueño, como la de Transporte (ver
      hallazgo n.º 6, navegador compartido). Aligerar los informes (propuesta del punto 59, sin aprobar) sigue
      pendiente: hasta entonces ninguna subida pasa el chequeo «sin falla».

65. **Transporte: carros recomendados en vez de carros de confianza** — **Hecho, en main (23 nov 2026; ADR 0017)**,
    con «dale» a la maqueta (https://claude.ai/artifact/4MrcAaY8G2Dge1FNeJ9rTZ, privada). Viene del punto 34 (las
    aclaraciones del 19 y el 22 nov): «nosotros solo recomendamos gente para que pueda trabajar con la empresa», «el
    coordinador, si le habilitamos la opción», y «sí, la cédula también».
    - **Quién recomienda:** Admin › Transporte › «Carros recomendados» › «¿Quién puede recomendar carros?»: «Todos los
      coordinadores» o «Solo los que escojas» con «Escoger…» (ventana con buscador, filtros Todos / Escogidos / Con carros
      asignados, «Escoger los N» / «Quitar los N», y lo que cambió se guarda con «Guardar»). No importa si tiene carros.
      Si se le quita a uno, lo que recomendó se queda. Una campaña de antes pasa una vez a «Solo los que escojas» con
      los que ya podían anotar; una nueva arranca sin nadie.
    - **El coordinador:** le sale Transporte si tiene carros, si está habilitado o si ya recomendó. «Puedes recomendar
      hasta el …», «Tus carros recomendados · N» (con la cédula y el celular, o «Falta la cédula del conductor») y
      «+ Recomendar un carro»: placa, conductor, cédula del conductor y celular. Sin tope y sin restarse de su número.
    - **La placa una sola vez:** «Esa placa ya la recomendó …», «Ya recomendaste esa placa» o «Esa placa ya está en la
      lista de la campaña».
    - **El Admin:** la tabla con Placa, Conductor, Cédula («Falta»), Celular, Recomendado por («La campaña» para los
      suyos) y Anotado; avisos «A N carros les falta la cédula» y «N placas están dos veces» con «Ver cuáles»; buscar por
      placa, conductor, cédula o coordinador; «+ Agregar carro». Se quitan «De confianza» y «La empresa pone» de Puntos
      y de Carros por coordinador, y la pregunta al bajarle el número a un coordinador. En Puntos, «carros recomendados
      a la empresa».
    - **El Excel** (comprimido): la hoja «Carros recomendados» con la cédula del conductor y quién lo recomendó.
    - **El día:** el punto reconoce la placa con «Recomendado por …» y el conductor; la cédula del conductor no va a
      los celulares de los puntos (para entregar no hace falta). En «El día», la entrega dice «recomendado».
    - El enlace viejo `#/transporte/confianza` lleva a la pestaña nueva (`#/transporte/recomendados`).
    - **Medido con la base grande** (300 coordinadores; 3.000 carros recomendados de prueba, 200 sin cédula, borrados
      después): la pestaña abre en 0,9 s en computador y 1,5 s en el celular 4× más lento (2 KB, 746 elementos);
      Puntos 1,9 s y Carros por coordinador 0,9 s. La ventana de escoger: 0,03 s la primera página (6 KB), 0,01 s las
      300 cédulas, 0,02 s guardar los 300 y 0,07 s quitarlos. La lista: 0,01–0,02 s por página, búsqueda o filtro (13
      KB). El Excel con 3.000 carros: 0,18 s, y otra petición mientras tanto, 0,02 s; comprimido pasa de ~450 KB a ~150
      KB.

66. **«Borrar TODO» y volver a subir: que vuelvan todas las fotos** — **Hecho, en main (23 nov 2026)**, con «dale,
    hazlo así». El usuario: «si yo borro todo y vuelvo a subir todo, ¿las fotos todas se relacionan?».
    - **Lo que ya volvía** (revisado en el código), con la misma cédula y en la misma campaña: la foto del volante de
      cada afiliado (el archivo se queda en Amazon con el mismo camino y al volver a crearlo se reconecta solo, en
      segundo plano, con su decisión de Revisión de Fotos; sin decisión, «pendiente de revisar»), la foto de la persona
      (esa persona no se borra), las de pedagogía, reuniones, Actividades y Transporte (no se borran y van por cédula).
    - **Lo que no volvía:** la foto del volante del líder como su propio afiliado (ese afiliado lo crea la carga de
      líderes, que no la buscaba; después, la carga de afiliados lo ve como ya existente).
    - **Arreglo:** la reconexión pasa a `backend-eve/src/affiliates/affiliate-photo-reconnect.ts`, que usan los
      afiliados y ahora también el líder (uno por uno y por Excel, en segundo plano).
    - **QA nueva** `[con-fotos-vuelven]` (`qa/escribe/e2e/67-borrar-todo-fotos.spec.mjs`): en una campaña de prueba, el
      líder sube su volante y el de tres afiliados, el Admin aprueba dos y rechaza uno, foto de la persona; «Borrar
      TODO»; se vuelve a subir por Excel y todo queda igual. Sin el arreglo, la del líder volvía «pendiente» y sin foto.
    - Siguen sin volver, a propósito: las fotos que el líder quitó (se borran de Amazon), y las decisiones si antes se
      usó «Borrar historial guardado» › decisiones de Revisión de Fotos (vuelven como «pendiente de revisar»). Borrar la
      campaña desde el Super Admin y crear otra no sirve: la nueva tiene otro número y sus fotos no son las de antes.

67. **Quitarle el cruce con el censo a una campaña (Super Admin)** — **Hecho, en main (23 nov 2026; ADR 0018)**, con
    «dale, hazlo así» sobre la maqueta y «súbelo a main». (Se anotó como 66 en la rama; mientras tanto la otra sesión
    subió a main su punto 66, el de las fotos después de «Borrar TODO», y este pasó a ser el 67.) El usuario: «si yo
    cruzo una campaña, y por alguna razón le quiero quitar
    el cruce el censo, no lo puedo hacer, quisiera como un botón desde el super admin para quitar el cruce que no lo vea
    esa campaña».
    - **Hoy**: el cruce llena en cada afiliado departamento, municipio, zona, localidad, puesto, dirección, mesa y «en
      censo» / «no encontrado» (`CensusService.crossAffiliates`). Lo hace el Super Admin (Censo › «Cruzar solo esta» o
      todas) y también el Admin desde su «Censo electoral» (`POST /census/cross`); la Edil se cruza sola tras cada carga
      (`auto-cross.service.ts`). No hay cómo deshacerlo, y si se borrara, el Admin volvería a cruzar en un clic.
    - **Propuesta**: en Super Admin › Censo, en la fila de cada campaña, «Quitarle el censo» (ventana de la app con
      cuántos afiliados quedan sin puesto). Al confirmar:
      - se borra lo que trajo el cruce en todos sus afiliados (quedan «Sin cruzar»); nada más se toca;
      - la campaña queda **sin censo** (columna nueva en `campaigns`) hasta «Devolverle el censo»: el Admin no ve
        «Censo electoral» ni puede cruzar (también el servidor), «Cruzar todas» la salta y lo dice, la Edil no se
        cruza sola, lo que se le integre o se restaure llega sin puesto ni mesa, y la Libreta del Visor no dice si un
        contacto está en el censo;
      - donde hace falta el puesto (Mapa, Transporte › Distancia al puesto, informes por puesto) sale «Esta campaña no
        tiene el cruce con el censo» en vez de una pantalla vacía.
    - «Devolverle el censo» la habilita y la cruza de una vez (con el censo y los registros a mano de ese día, que no se
      tocan): por eso no hace falta respaldo antes.
    - A gran escala: con 287 mil afiliados se borra por partes, para que todos sigan trabajando; se mide con la base
      grande. Lo que ya descargaron (Excel, PDF) no se puede recoger; los celulares se actualizan al abrir con señal.
    - **Decidido por el usuario** («1. sí, 2. sí, 3. sí», 23 nov 2026; las tres recomendadas): (1) queda solo en el
      Historial del Super Admin, «Solo lo ves tú», como «Entrar como soporte»; (2) se confirma con la ventana y el
      número de afiliados, sin el código de seguridad, porque se deshace; (3) «Devolverle el censo» cruza de una vez.
    - **Maqueta** (privada): https://claude.ai/artifact/SQWYS3L19y1BMCzW5DKiuH. La fila de cada campaña con «Quitarle
      el censo» y la de «Sin censo» con «Devolverle el censo» (computador y celular); la ventana para quitarlo, el
      avance por partes («van 120.000 de 246.514») y el «Listo»; la de devolverlo con lo que cruzó; lo que ve el Admin
      (sin «Censo electoral» en el menú y el aviso en el Mapa, la Distancia al puesto, Dónde vota y la ficha); el
      Historial y «Cruzar todas» diciendo cuál se saltó. Aprobada con «dale, hazlo así».
    - **Cómo quedó** (ADR 0018):
      - `campaigns."censusEnabled"` y `censusOffAt`. Rutas del Super Admin: `POST /platform/census/campaigns/:id/off`
        (arranca y sigue sola, por partes de 5.000, con el avance en `platform_jobs`), `GET …/off` (cómo va) y
        `POST …/on` (la habilita y la cruza). Quitar y devolver la misma campaña no se pisan. Si se corta a mitad, la
        fila dice «Faltan N por quitar» con «Terminar de quitar».
      - Sin censo no se cruza por ningún camino: `CensusService.assertCensusOn` lo lee de la base (no de la lista en
        memoria) y cada lote que guarda un cruce lo vuelve a revisar, así uno que ya iba deja de guardar; las rutas del
        Admin en `/census` responden 403 con «Esta campaña no tiene el cruce con el censo. Si lo necesitas, pídelo a
        soporte.»; «Cruzar todas» la salta y lo dice; la Edil no se cruza sola. Lo que entra integrado o restaurado
        llega sin puesto en la misma transacción (`clearCrossIfCensusOff`). La Libreta del Visor deja de decir si un
        contacto está en el censo. Un respaldo guarda si la campaña tenía el censo.
      - Pantallas: Super Admin › Censo nacional con «Quitarle el censo» / «Devolverle el censo» y sus ventanas
        (`CensusSwitchDialog.jsx`); el Admin pierde «Censo electoral» con el próximo «sigo aquí» (sale al abrir y cada
        30 s, sin volver a entrar), y el aviso (`NoCensusNotice.jsx`) sale en Inicio, Mapa, Transporte › Distancia al
        puesto y Puestos de votación, Informes (arriba) y en vez de los 4 informes que solo son del cruce.
      - La distancia a pie ya medida se queda (no dice el puesto; al devolverlo no se vuelve a pagar a Google). El mapa
        por la API sigue dando los puestos con cuántos votantes tiene cada uno (del censo, sin personas).
    - **Medido con la base grande** (copia de evecarga con sus 266.500 afiliados puestos con puesto y mesa, para el
      peor caso; servidor y pantallas aparte):
      - Quitarle el censo: responde en 0,07 s y termina en 9,1 s (los 266.500, contando los 3 s que espera el último
        lote de un cruce que ya iba). Mientras tanto, el coordinador abriendo su celular: promedio 7 ms, máximo 11 ms
        (antes 9 / 25 ms); el Inicio del Admin: promedio 48 ms, máximo 71 ms (antes 50 / 80 ms).
      - Devolverle el censo (el cruce de siempre): 11,1 s con 266.500; los demás, máximo 0,19 s.
      - La lista de Super Admin › Censo: 0,12 s y 0,3 KB; la pantalla, 0,6 s en computador y 0,7 s en el celular 4×
        (1 KB, ~100 elementos, pegada 0,2 s), con y sin censo.
      - Chequeo de escala de lo que cambió, con censo: Inicio 1,1 s (celular 1,6 s), Censo 1,0 s, Informes 1,2 s,
        Distancia 1,4 s, Puestos 1,9 s, Mapa 1,2 s (celular 1,6 s), todo «bien». Sin censo: Inicio 1,1 s (celular
        1,7 s), Informes 1,4 s, los 4 informes del cruce 0,9–1,0 s y 1–2 KB (con censo son de los que bajan 5 MB),
        Distancia y Puestos 0,9 s, Mapa 0,7 s (celular 1,1 s), todo «bien».
    - **Verificado**: pruebas del servidor (1.165, 17 nuevas) y de pantallas (821), lint (sin errores; los 2 avisos de
      antes) y compilación; revisado en el navegador en computador y celular contra una copia (quitar, el Admin sin
      censo, devolver, y el Admin con la pantalla abierta que lo ve solo); prueba de punta a punta de la API en una
      copia (bloqueos del Admin, «Cruzar todas», integrar y restaurar en una sin censo, el Historial). QA completa:
      5.388 pasaron, 0 fallaron (20 saltadas). QA nueva que escribe: [cen-quitar], [cen-sin], [cen-devolver]; y
      [cen-subir] cuenta el número exacto (antes también le servía el texto del avance, «0 de 20 registros», y fallaba
      según cuánto tardara la importación). Revisión rápida de seguridad sin hallazgos. QA que escribe completa: 159
      pasaron, 0 fallaron.
    - **Antes de subir a main** (con main traído dos veces: el punto 65 y el 66 de la otra sesión): servidor 1.171
      pruebas y pantallas 823, lint y compilación bien; QA completa 5.416 pasaron, 0 fallaron (20 saltadas). Chequeo
      de escala completo (266.500 afiliados): 76 revisadas, 59 bien, 2 avisos y 15 en falla, los mismos informes de
      antes (punto 59) y los mismos avisos (Gráficas en el celular, Configuración); lo de esta entrega, todo «bien»
      (Inicio 1,1 s, Censo 0,9 s, Informes 1,2 s, Distancia 1,3 s, Puestos 2,1 s, Mapa 1,6 s y 1,7 s en el celular).
      Se subió con la misma excepción ya conocida por el usuario.

68. **Aligerar los informes pesados** — **Hecho, en main (23 nov 2026)**, las 3 partes, con «cuando pase súbelo a
    main». El usuario: «ok, ahora aligeremos los
    informes pesados» (las 15 fallas del chequeo de escala desde el punto 59).
    - **Hoy**: cada informe baja la tabla completa de los afiliados con nombres, celulares y direcciones (con 266.500:
      6,1 MB comprimido, 37 MB al abrirse), aunque solo cuente. Además se quedan pegados: General de afiliados ordena
      volviendo a calcular el nombre de cada persona en cada comparación (`sortRows` en `utils/reportSort.js`: 7–15 s
      en computador, 38–52 s en el celular lento), y Resumen general, Planillas y Por líder pintan 16–23 mil
      elementos de una (Resumen general, 14–19 s pegada).
    - **Qué usa cada uno** (revisado en el código; se confirma con el guardia de columnas del punto 58):
      - solo cuentan, con el grupo «resumen» que ya existe (0,9 MB): Resumen general, Totales por coordinador, Por
        coordinador y Coordinador por localidad;
      - solo cuentan, con zona, puesto y mesa (grupo nuevo «conteos», sin personas: 1,6 MB, medido con puestos
        inventados): Consolidado, Distribución por puesto y Puestos de votación por coordinador;
      - listados de personas: General de afiliados (sus columnas siguen pesando 5,3 MB), Planillas, General por
        coordinador, Por líder, No encontrados y Cumpleaños y edades (nombre, celular y fecha: 2,9 MB).
    - **Propuesta, en 3 partes**:
      1. Los que cuentan, con solo lo que usan (como Totales de la Campaña en el punto 58): mismas pantallas y mismos
         números; una prueba compara cada uno con todos los datos y con su grupo.
      2. Que no se pegue: ordenar calculando la llave una vez por persona (el mismo orden), y en pantalla de a pocos
         lo muy largo (Resumen general, Por líder, Planillas: 50 y «Ver más»); el PDF y el Excel siguen con todo.
      3. Los listados, solo lo que se va a ver: No encontrados recibe solo los no encontrados; General de afiliados,
         Planillas, General por coordinador y Por líder, primero el coordinador (y llega solo su gente); Cumpleaños,
         sin direcciones. «Toda la campaña» sigue, avisando que baja todo.
    - **Preguntas al usuario**: (1) los listados, primero el coordinador (recomendado) o como hoy pero más livianos;
      (2) «Toda la campaña» en los listados, con aviso (recomendado) o solo con el Excel de Cargas y exportes; (3)
      hacer primero 1 y 2 (no cambian cómo se ven) y después la 3 con maqueta (recomendado).
    - **Decidido por el usuario** («Dale», 23 nov 2026; las tres recomendadas): los listados, primero el coordinador;
      «Toda la campaña» se deja, con aviso; primero las partes 1 y 2, después la 3 con maqueta.
    - **Partes 1 y 2, hechas** (23 nov 2026, en la rama; no cambian cómo se ven):
      - Servidor: grupo nuevo «conteos» en `REPORT_SETS` (`affiliates/affiliate-report-data.ts`): líder, estados, lugar
        de votación completo (zona, puesto, dirección del puesto, mesa) y fecha, nada de la persona. Pantallas:
        `set: 'resumen'` en Resumen general, Totales por coordinador, Por coordinador y Coordinador por localidad;
        `set: 'conteos'` en Consolidado, Distribución por puesto y Puestos de votación por coordinador. Una prueba
        (`utils/reportData.test.js`) arma Consolidado (todos los niveles y filtros) y Distribución (los 4 grupos) con
        todos los datos y con «conteos», y salen iguales; en desarrollo, leer una columna que no vino es error.
      - Que no se peguen: `sortRows` calcula la llave de cada fila una vez (mismo orden; con 266.500 filas: por nombre
        5,0 → 1,9 s, líder y nombre 8,6 → 2,6 s); los afiliados de cada líder se agrupan una vez (`utils/byLeader.js`:
        Resumen general, Por coordinador, Por líder); Totales por coordinador cuenta por líder en una pasada (recorría a
        todos los afiliados por cada coordinador: 80 millones de vueltas; se comparó con la cuenta de antes en la base
        grande y en la de prueba: iguales); de a 50 con «Ver más» en Resumen general, Planillas y las listas para elegir
        (`PersonPicker`); «Seleccionar todos» dice cuántos son cuando no se ven todos, y el Excel y el PDF siguen con todo.
      - **Medido con la base grande** (266.500 afiliados, 300 coordinadores; computador y celular 4× más lento; los
        de celular de estos informes se agregaron a `qa/escala/pantallas.mjs`):
        - los 7 que cuentan bajan 0,9 MB (resumen) o 1,7 MB (conteos) en vez de 5,2 MB;
        - Resumen general: 23.456 → 6.957 elementos; pegada 15,3 s → nada en computador y 1,4 s en celular. Queda en
          aviso por los elementos: casi la mitad es la lista para elegir líder (los 3.000 sin elegir coordinador); va
          en la parte 3;
        - Totales por coordinador: pegada 1,8 s → nada en computador; en celular 17,2 s → 0,7 s;
        - Consolidado: celular 7,9 s y pegada 2,1 s (aviso): es una pasada por los 266.500 para agrupar por zona,
          puesto y mesa; se deja así;
        - Por coordinador, Coordinador por localidad y Puestos de votación por coordinador: ~1.830 → ~580 elementos;
        - General de afiliados: computador 8,7 → 4,2 s (pegada 7,2 → 2,7 s); celular 47,1 → 16,7 s (pegada 43,5 →
          12,9 s). Por líder 15.609 → 860 elementos y Planillas 16.837 → 839;
        - el servidor arma «conteos» desde cero en 1,3 s (después sale de la memoria en 0,1 s) y los demás esperan
          como mucho 245 ms; «resumen», 1,0 s y 161 ms;
        - de las 15 fallas de antes quedan 7, todas de los listados que siguen bajando todo (5,2 MB): General de
          afiliados (computador y celular), Planillas, General por coordinador, Por líder, No encontrados y Cumpleaños;
          más 2 nuevas por medir ahora en celular Por líder y Planillas (el mismo peso). Son las de la parte 3.
      - Verificado: servidor 1.172 y pantallas 828 pruebas, lint y compilación bien; los 10 informes abren sin errores y
        arman su Excel; QA completa (solo mira) 5.422 bien, 0 fallaron, antes y después del arreglo de Totales.
    - **Parte 3, maqueta** (aprobada: «Dale», 23 nov 2026, con las cuatro preguntas en sí; https://claude.ai/artifact/Se6DwYau7jUo6rhNhSEBWX, privada): «Listados: primero el coordinador». General de afiliados empieza con «¿De
      qué coordinadores?» (con grupo, buscador, de a 50 y cuántos afiliados tiene cada uno, de
      `/affiliates/counts-by-leader`); al marcar trae solo su gente y la franja dice «2.870 afiliados de 3
      coordinadores, listos». Planillas, General por coordinador y Por líder se ven igual pero traen solo lo marcado.
      No encontrados recibe solo los no encontrados y Cumpleaños, sin direcciones. Si lo marcado es toda la campaña o
      pasa de 50 mil afiliados, una ventana avisa («¿Traer toda la campaña?», con «Ir a Cargas y exportes»). (Los
      Informes son del Admin, el Supervisor y el Visor: el coordinador no los usa.)
      - Decidido por el usuario: la maqueta así; la ventana desde 50 mil afiliados; Planillas sin nadie marcado pide
        «Marca al menos un coordinador» (antes traía a todos); en Resumen general, la lista de líderes aparece después
        de elegir coordinador (quita el aviso de los 3.000 líderes).
      - Corrección al hacerlo: «Cargas y exportes» no arma el Excel en el servidor (también baja a todos al
        navegador), así que la ventana no lo ofrece: dice cuántos son, cuánto pesa y que es más liviano por coordinador
        o por grupo. La maqueta se corrigió igual.
    - **Parte 3, hecha** (23 nov 2026, en la rama):
      - Servidor (`affiliates/affiliate-report-data.ts`): `GET /affiliates/report-data?v=2` acepta `coordinators=`
        (los afiliados de los líderes de esos coordinadores; hasta 500 por pedido, las pantallas piden de a 100) y
        `status=not_found`, como parámetros de la consulta (`reportSql`), siempre al día; y el grupo «cumpleanos»
        (cédula, líder, nombre, celular, barrio, sexo y fecha de nacimiento). Misma ruta y mismos roles (Admin,
        Supervisor, Visor); lo mal pedido responde 400 con el mensaje («Elige al menos un coordinador.», «Hay una
        cédula de coordinador que no es válida.», «Ese estado del censo no se puede pedir aquí.»).
      - Pantallas: `hooks/useCoordinatorAffiliates.js` trae solo los coordinadores que faltan y los guarda por
        coordinador (marcar y desmarcar no vuelve a pedir; con todos marcados usa los datos de siempre, armados una
        vez para todos); `utils/coordinatorScope.js` cuenta lo marcado con `/affiliates/counts-by-leader` y arma la
        pregunta de la ventana (`useConfirm`) al pasar de 50 mil; `ScopeStatus.jsx` es la franja («Marca al menos un
        coordinador…», «Trayendo los afiliados de 3 coordinadores…», «2.220 afiliados de 2 coordinadores, listos.»).
        General de afiliados (pasos 1 y 2; ordena solo al armar el Excel o el PDF), Planillas, General por
        coordinador y Por líder (al pedir el archivo), No encontrados (`status=not_found`; los que faltan por cruzar,
        del conteo por líder), Cumpleaños (`set=cumpleanos`) y Resumen general (líder después del coordinador).
        `api/axios.js` guarda 30 s también «conteos» y «cumpleanos» (en desarrollo se pedían dos veces).
      - **Medido con la base grande** (266.500 afiliados, 300 coordinadores; computador / celular 4× más lento):
        - al abrir: General de afiliados 5.175 KB → 160 KB (1,1 s / 1,8 s; antes 8,7 s / 47 s); Por líder y
          Planillas → 159 KB; General por coordinador → 141 KB; No encontrados → 153 KB; Cumpleaños → 3,2 MB
          (antes 5,2 MB); Resumen general 6.957 → 3.957 elementos; Consolidado y los de «conteos» → 0,9 MB;
        - al elegir, en General de afiliados: un coordinador 1,9 s / 2,1 s y 21 KB; cinco, 84 KB; toda la campaña
          (después de la ventana) 1,9 s / 2,9 s y 5 MB, con la pantalla quieta 0,5 s / 1,5 s (ordenando todo con
          cada cambio eran 6,5 s / 17 s); la vista previa del Excel de toda la campaña, 6,5 s / 28 s (es lo que
          avisa la ventana). Planillas: un coordinador 1,9 s / 2,1 s; toda la campaña 1,9 s / 3,5 s; su Excel 2,7 s /
          9,7 s. Por líder y General por coordinador, con 3 marcados: la vista previa en 0,3 s, pidiendo solo a su
          coordinador;
        - el servidor: un coordinador en 0,15 s, cien en 1,0 s;
        - chequeo de escala de Informes (31 revisadas): 0 fallas (eran 15 antes del punto) y 3 avisos: Consolidado
          en celular (5,1 s, quieta 2,0 s: agrupa a los 266.500 por zona, puesto y mesa) y Cumpleaños (3,2 MB; en
          celular quieta 3,3 s: arma a todos para contar edades y cumpleaños). Se dejan así.
      - Seguridad (revisión rápida, sin hallazgos): misma ruta y roles; los coordinadores y el estado van como
        parámetros y las columnas salen de una lista fija; tope de 500; los mensajes no repiten lo que llegó; lo
        traído queda solo en la memoria de la pantalla.
      - Verificado: servidor 1.180 y pantallas 835 pruebas, lint y compilación bien; QA nueva `[inf-de-quien]` (en
        las pantallas y en el servidor) y las de Informes actualizadas (General de afiliados, Planillas y Resumen
        general piden primero el coordinador); navegador en computador y celular con las dos bases. QA completa
        (solo mira) 5.439 bien, 0 fallaron. En la primera vuelta fallaron 2 que se ajustaron: «Planilla Día D»
        (el formato abre Planillas, que ahora pide marcar un coordinador) y `[cel-lento]` (pasó de 30 s porque en
        desarrollo el código de Informes va sin comprimir, más de 1 MB; armado son 47 KB: ahora abre Informes antes
        de poner los datos lentos, como ya hacía con Inicio, y mide solo lo que trae del servidor).

69. **Cómo trabajan las dos sesiones (plan al día)** — **Aprobado (23 nov 2026)**. El usuario: «mira los cambios de
    la otra sección y cómo trabajan juntos? haga un plan de trabajo o si ya lo tienen muéstrame»; con «1 sí, 2 edita y
    borra déjalo como está, para eso fue creado se supone, 3 sí, anótalo».
    - **Lo que ya había:** la regla del §2 (antes de empezar algo y antes de subir a main, cada una trae main y mira lo
      de la otra) y `docs/plan-seguridad.md` §4 (números de punto, arreglos que tocan lo de la otra, revisión rápida
      antes de subir). Lo que estaba viejo: decía que la auditoría la hacía la sesión de `claude/dreamy-mendel-nnvhaw`,
      y desde el 23 nov la hace la de `claude/ecstatic-maxwell-ky0tyy` (áreas 4 y 2, y sigue con la 3).
    - **Quién hace qué (desde el 23 nov 2026):**
      - `claude/ecstatic-maxwell-ky0tyy`: la seguridad. La auditoría por áreas, los arreglos de los hallazgos (cada uno
        con su «dale»), `.claude/skills/`, `docs/seguridad/` y `docs/plan-seguridad.md`.
      - `claude/dreamy-mendel-nnvhaw`: lo demás de la app (funciones, rendimiento, informes); antes de subir lo suyo,
        la revisión rápida de seguridad (fase 3) y su fila en `docs/seguridad/hallazgos.md`.
    - **Los pasos que siguen:**
      1. `claude/dreamy-mendel-nnvhaw`: traer main a la rama (hecho el 23 nov: solo chocó el historial de este
         archivo, se dejó lo de las dos; el código se juntó solo), QA completa, chequeo de escala completo y la
         revisión rápida del punto 68 en `hallazgos.md`; después, esperar «súbelo a main». **Hecho (23 nov 2026): el
         punto 68 está en main** (con «cuando pase súbelo a main»); desde ahí pueden seguir los pasos 3 y 4.
      2. `claude/ecstatic-maxwell-ky0tyy`: el arreglo del guardia de roles (respuesta 1, «sí») y la auditoría del
         **área 3, entrada y sesiones** (no toca lo del punto 68).
      3. `claude/ecstatic-maxwell-ky0tyy`, **después de que el punto 68 esté en main**: el **área 6, descargas e
         informes**, que debe revisar los pedidos nuevos de `GET /affiliates/report-data` (`coordinators=`,
         `status=not_found`, `set=cumpleanos`).
      4. Los hallazgos n.º 3 a 10, cada uno con su «dale», por la sesión que diga el usuario. El **n.º 6** (navegador
         compartido) toca la memoria de 30 s de las listas (`frontend-eve/src/api/axios.js`), donde el punto 68 sumó
         «conteos» y «cumpleanos»: después de que el 68 esté en main (el arreglo que limpia esa memoria las cubre).
      5. Las dos: antes de empezar algo y antes de subir, traer main y mirar la rama de la otra; los números de punto,
         el siguiente libre después de traer main; un cambio que toque un archivo que la otra está cambiando se anota
         antes aquí y espera a que esa lo suba.
    - **Respuestas del usuario:** (1) el guardia de roles lee también un `@Roles` puesto sobre el controlador: «sí»
      (paso 2); (2) el Supervisor edita y borra en Organización: se queda así, «para eso fue creado» (la tabla de roles,
      §3, se puso al día).
    - Se puso al día `docs/plan-seguridad.md` (§4 y §5).

70. **Dirección sin placa (una esquina: «Calle 68 # 72»)** — **Hecho, en main (24 nov 2026)**, con «dale, solo la
    placa opcional» y «súbelo a main». El usuario:
    «cuando estoy digitando, no me deja poner una dirección con dos partes… ejemplo Calle 68 #72… me dice que tengo que
    llenar el otro campo, verifícalo y confírmame».
    - **Confirmado:** la regla del campo de dirección por partes (`frontend-eve/src/utils/addressFormat.js`,
      `addressProblem`) pide siempre las tres partes; sin la placa dice «Falta el número después del -» y no deja
      guardar. Lo usan digitar (digitador y coordinador), Cargas › Manual, editar desde la ficha y la corrección del
      pedagogo. Visto en la pantalla (Cargas › Manual, sin guardar). Además: el servidor
      (`backend-eve/src/shared/address-format.ts`) guarda «CL 68 # 72» tal como llega, sin el formato de siempre, y
      una «CALLE 68 #72» ya guardada se abre para editar como «Otra (manzana, vereda…)».
    - **Propuesta:** la placa opcional («CALLE 68 #72», con complemento «CALLE 68 #72, APTO 3»); el N° de la vía y el
      número después del # siguen obligatorios; la tercera casilla dice «10 (si hay)»; la misma regla en el servidor
      (Excel y lo que llega se pone en el formato) y al abrir una ya guardada; lo guardado no se toca; pruebas en las
      dos reglas y en la QA que guarda.
    - **Pregunta:** solo la placa opcional (recomendado) o también el número después del #. **Respuesta:** solo la
      placa.
    - **Hecho:** en las dos reglas (`addressFormat.js` y `address-format.ts`) primero se prueba la de siempre, con placa,
      sin cambios; solo si no encaja, la de esquina (`CORNER`, `NAMED_CORNER`), que no parte un número en dos («CALLE 68»
      sigue sin reconocerse y pide el número después del #). `formatAddress` deja el guion solo si hay placa;
      `addressProblem` ya no pide la placa (si la escriben, la revisa igual). La tercera casilla dice «Si hay» («10 (si
      hay)» se cortaba en el celular). Revisado: 689.920 direcciones inventadas con placa, escritas de muchas formas —
      las 568.064 que la regla vieja reconocía salen idénticas con la nueva, en pantallas y servidor—; 63.952 esquinas
      que antes no se reconocían ahora sí, igual en las dos; y ninguna de las guardadas en las bases de prueba (630 y
      253.300) cambia. Pruebas de las dos reglas (esquinas, «CRA 21B No 39 ESQUINA» → «CARRERA 21B #39, ESQUINA»,
      «Calle 68» sigue igual) y QA que escribe `[car-esquina]` (en Cargas › Manual guarda «CALLE 68 #72»; pasa, con las
      demás de cargas: 32). Servidor 1.199 y pantallas 841 pruebas, lint y compilación bien; QA completa (solo mira)
      5.465 bien, 0 fallaron.

71. **«No encontrados» con muchos no encontrados** — **Hecho, en main (24 nov 2026)**, con «sube el 71 a main». Lo
    pidió la otra sesión (su chequeo de escala: «No encontrados» en el celular 10–12 s, la única falla, también con el
    código de main sin sus cambios) y el usuario: «mira los cambios de la otra sesión y haz lo que te pide».
    - **Por qué:** en la base grande de esta sesión nadie está cruzado (0 no encontrados) y no se veía. En una copia
      (`evecarga_censo`) con 58.880 no encontrados (el 22 %): 1,33 MB, computador 3,3 s, celular 4× 9,0 s con 3,3 s
      quieta. Bajaba todas las columnas de cada uno y volvía a ordenar a todos cada vez que la pantalla se pintaba.
    - **Hecho (no cambia cómo se ve):** grupo de columnas «noencontrados» (`REPORT_SETS`: cédula, líder, estado, lo del
      puesto —vacío— y el registro, y de la persona nombre, celular y barrio; sin dirección, correo, otro celular, sexo
      ni fecha de nacimiento), pedido con `?status=not_found&set=noencontrados`; la lista se ordena y se cuenta solo
      cuando cambia un filtro, la búsqueda o el orden (`useMemo`).
    - **Medido en la copia:** 1,33 MB → 0,97 MB; computador 3,3 → 2,5 s; celular 9,0 → 6,4 s (aviso, ya no falla), con
      3,1 s quieta al armar a los 58 mil la primera vez. Revisado que ordenar por las 8 opciones, los filtros y el
      Excel no leen nada que no llegue (en desarrollo eso es un error enseguida). Servidor 1.225 y pantallas 846 pruebas,
      lint y compilación bien; `[rep-noenc]` y `[inf-liviano]` bien.

72. **Arreglos del área 8 (costos y abuso): n.º 22 a 25** — **Hecho, en main (24 nov 2026)**, con «dale, arregla los
    4». Propuestos al terminar el área 8 (punto 53). Tocan Pedagogía, `google-maps/`, `affiliates/`, `people/` y los
    avisos de transporte (`transport-push.service.ts`, de la otra sesión; su rama estaba igual a main, sin cambios
    ahí); la QA de avisos de la otra sesión (`[trp-avisos]`) ahora usa una dirección de un servicio de avisos.
    - **n.º 22 · Pedagogía respeta el Google apagado.** «Ubicar líderes» revisa el interruptor de la campaña antes de
      arrancar y otra vez al empezar la corrida: apagado, responde 403 con el mismo aviso de Transporte
      (`GOOGLE_OFF_MESSAGE`) y no toma cupo. La pantalla (Pedagogía › Mapa) lo dice y deja quieto el botón.
    - **n.º 23 · Reintentar con tope.** La persona guarda cuántas veces seguidas Google no encontró la misma dirección
      (`persons.geocodeMisses`, 0 al ubicarla, 1 si la dirección cambió). «Reintentar» solo vuelve a pedir las que se
      intentaron hace más de un día y menos de 3 veces; la pantalla dice cuántas hay que corregir y cuántas se pueden
      reintentar mañana. Los errores de Google (clave, cupo) siguen quedando pendientes, sin contar como intento. La
      parte del cupo por campaña no se hizo (era opcional y no se escogió).
    - **n.º 24 · Informes por coordinadores con turno.** Se arman de a 2 a la vez por servidor (`shared/turns.ts`); los
      demás esperan su turno en orden. Si se piden todos los coordinadores de la campaña, sale lo de toda la campaña
      (compartido). Máximo 100 coordinadores por pedido (lo que piden las pantallas).
    - **n.º 25 · Avisos solo a los servicios de avisos.** Se aceptan solo direcciones de Google (Chrome y los que lo
      usan), Mozilla (Firefox), Apple (Safari) y Microsoft (Edge); otra da «Este navegador no puede recibir los avisos
      de EVE. Usa Chrome, Edge, Firefox o Safari.». Las guardadas antes con otra dirección se borran sin mandarles nada.
    - **Medido en la copia de la base grande** (287 mil afiliados, 300 coordinadores; otro usuario pidiendo cada 50 ms):
      antes, 8 pedidos de 300 coordinadores a la vez tardaban 16 s, los demás esperaban hasta 5,6 s y el servidor
      llegaba a 2.056 MB. Ahora un pedido de 300 se rechaza; el mismo trabajo (24 pedidos de 100 a la vez) tarda 15,3 s,
      los demás esperan como mucho 0,7 s y el servidor llega a 894 MB. Toda la campaña como la pide la pantalla (3 de
      100): 2,4 s; 8 de 100 a la vez: 6,3 s. Lo compartido de toda la campaña, 8 a la vez: 4,2 s.
    - **Pantalla de Pedagogía › Mapa** revisada en computador y celular (Pixel 7) en la copia, con 3.000 líderes: abre
      en 1,7–2,3 s, sin errores; con Google apagado sale el aviso y el botón queda quieto; con 10 que Google no encontró
      dice cuántas hay que corregir y cuántas mañana, y «Reintentar las otras 5». De paso: «direcciónes» → «direcciones»
      y el plural de «Si las corriges…».
    - **Al montar:** la columna nueva `persons."geocodeMisses"` la agrega el servidor solo al arrancar, en cada
      campaña (con la base grande, el servidor arrancó en 6 s, como siempre). Ver `docs/por-checar-al-montar.md`.
    - **Pruebas:** unitarias nuevas (`turns.spec.ts`, `geocode-retry.spec.ts`, avisos, report-data, `geocodeRetry.test.js`);
      QA `[inf-turnos]` (y el máximo de 100 en `[inf-de-quien]`), `[ped-google-apagado]`, `[ped-reintentar]` y
      `[trp-avisos-destino]` (`qa/escribe/e2e/72-costos.spec.mjs`).

73. **Que en el Historial salga lo que hace el Super Admin** — **Se deja como está (25 nov 2026).** El usuario, probando
    lo nuevo: «creo que sí es importante que en el historial salga lo que haga el super admin». Al explicarle que lo
    suyo ya queda en Super Admin › Seguridad › «Historial de las campañas»: «está bien déjalo así, no sabía que tenía
    esa opción». Sigue la decisión del 14 nov (ADR 0012: al Admin no le sale nada del Super Admin). La propuesta queda
    abajo por si se retoma (sobre todo anotar lo que hoy no queda en ninguna parte, como borrar un respaldo).
    - **Cómo está hoy:** lo que el Super Admin hace entrando como soporte queda como suyo (`bySuperAdmin`), pero solo
      lo ve él (Super Admin › Seguridad › «Historial de las campañas»); el Historial del Admin lo filtra, también
      cuando el Super Admin lo abre dando soporte. Desde su panel solo se anotan: eliminar una campaña, los dos pasos
      del Admin (prender, apagar, quitar), entrar como soporte y el censo por campaña. Restaurar, restaurar personas e
      integrar van a Movimientos. **No quedan en ninguna parte:** crear una campaña; cambiarle el nombre o el tipo;
      suspenderla o reactivarla; cambiar su código de seguridad; la contraseña nueva del responsable; Google por
      campaña y el general; digitadores (aprobar o rechazar solicitudes, cupo, planillas, suspender, reactivar,
      quitar); verificar otra campaña (prender, apagar, equipo, asignaciones, soltar); hacer, subir y borrar
      respaldos; puntos de transporte, ciudades, barrios y modo discreto; cerrar sesiones.
    - **Propuesta:**
      1. Anotar todo eso, con lo de antes y lo de después donde aplique (sin el código de seguridad ni contraseñas).
         Lo de una campaña, con su campaña; lo de toda la plataforma, como «Plataforma» (solo lo ve el Super Admin).
      2. El Admin ve en su Historial lo que el Super Admin hizo en su campaña (también «Entró a la campaña como
         soporte»), como **«Soporte de EVE»**, sin el usuario del Super Admin (es la mitad de lo que se necesita para
         entrar como Super Admin). El Super Admin lo sigue viendo todo con su usuario.
      3. En el filtro «Quién» del Admin, «Soporte de EVE». Las descargas del soporte también cuentan para el aviso de
         descargas grandes del Inicio.
    - Escala: unas pocas filas por semana; no cambia el peso del Historial. Al hacerlo: ADR 0012 al día, pruebas y QA.

74. **Al abrir el enlace, sale el modo discreto un instante y luego se quita** — **Se deja como está (26 nov 2026).**
    Al explicarle por qué pasa, el usuario: «déjalo así, no pasa nada». La propuesta queda abajo por si se retoma. El usuario, probando en Railway: «cada vez que busco la página o sea pongo el link en el
    navegador, sale por un momento el modo discreto y después se quita enseguida, para verificar ese tema porque pasa».
    - **Por qué pasa (es a propósito, ADR 0015, «Consecuencias»):** la app no muestra EVE hasta que el servidor dice que
      el modo discreto está apagado (`GET /look`, cada vez que abre), para que con el modo prendido nunca se asome EVE.
      Mientras pregunta, la entrada sale neutra (el ícono sin letras y «Ingresa», `Login.jsx` con `UNNAMED_LOOK` de
      `utils/look.js`) y la pestaña con «Ingresar» y el ícono neutro (`index.html`); al llegar la respuesta cambia a
      «EVE». Lo mismo en el menú de quien ya está adentro (menos el Super Admin, que ve EVE desde el principio dentro de
      la app, pero la pestaña arranca neutra mientras carga).
    - **Propuesta:** mientras se pregunta, no mostrar ni lo neutro ni EVE: en la entrada y en el menú, el espacio del
      nombre y el logo vacío (del mismo alto, para que nada salte), y la pestaña con un ícono en blanco; cuando el
      servidor responde, sale EVE o el nombre neutro, sin cambiar de uno a otro. Si el servidor no responde (sin
      internet), lo último que supo, como hoy. Con el modo prendido no cambia nada. Para el Super Admin con la sesión
      abierta, `index.html` puede poner EVE desde el principio (él siempre lo ve). Sin cambios en el servidor.

75. **Buscadores que encuentren como busca la gente («ana robles») y buscador en «Coordinadores sin credenciales»** —
    **Hecho, en main (26 nov 2026)**, con «dale hazlo» y «apenas termine lo subes a main» (antes: «pero si es mejor así verdad, o que sugieres?» y que
    se podía hacer aunque la otra sesión hiciera la fase 4, sin que nadie perdiera trabajo). El usuario: «tengo una persona que se llama ana patricia
    robles, si pongo ana robles no la ubica, eso puede ser tedioso, también necesito un buscador en coordinadores, así
    como está en líderes sin credenciales, con la misma facilidad para buscar, verifica esos buscadores, creo que también
    aplica para el buscador general, verifícalos y me confirmas primero».
    - **Lo revisado (unos 90 cuadros de búsqueda en las pantallas y unas 16 búsquedas en el servidor):**
      - Casi todos buscan lo escrito como una sola frase: «ana robles» no encuentra a «Ana Patricia Robles» ni «robles
        ana» a «Ana Robles». Solo 3 buscan palabra por palabra: los afiliados del Pedagogo de Afiliados
        (`matchesAffiliate`), la tabla de trabajo de verificar otra campaña (`filterCampaignRows`) y el cruce externo.
      - Con las tildes, mitad y mitad: unos usan `foldText`/`fold`/`normalize` y otros solo `toLowerCase()` («gomez» no
        encuentra «Gómez»). Credenciales (usuarios con acceso y líderes sin credenciales), Organización › Líderes, el
        panel del coordinador y del líder, Pedagogía y varios informes, sin quitar tildes.
      - El buscador general (Buscar), Organización › Afiliados, Llamadas, Actividades y la Libreta buscan en el servidor
        (`personSearchCondition`, `people/person-search.ts`): sin tildes, pero la frase completa («%ana robles%»).
      - Credenciales › «Coordinadores sin credenciales» no tiene buscador (`CandidateSection` sin `search`).
    - **Propuesta:**
      1. Una sola regla para todos los buscadores: cada palabra por separado y en cualquier orden («ana robles», «robles
         ana», «patri rob»), sin tildes ni mayúsculas en los dos sentidos, la cédula con o sin puntos y un pedazo, y cada
         palabra en cualquiera de los datos que dice el cuadro (nombre, cédula, usuario, celular, barrio…). Una función
         común en las pantallas y todos los cuadros con ella.
      2. En el servidor, `personSearchCondition` palabra por palabra (cada una con el índice de trigramas, juntas con
         AND), y lo mismo en las otras búsquedas del servidor. Medir con la base grande (287 mil): Buscar, Afiliados y
         Llamadas, con «ana robles» y con palabras muy comunes.
      3. Credenciales › «Coordinadores sin credenciales» con su buscador, igual al de líderes.
    - **Lo hecho:**
      - **La regla, una sola:** `frontend-eve/src/utils/search.js` (`searchWords`, `matchesWords`, `searchMatcher`,
        `filterBySearch`) y `backend-eve/src/people/person-search.ts` (`searchWords`, `personSearchCondition`,
        `wordsCondition`, `personFieldCondition`, `wordPatterns`/`allWords`). Palabra por palabra en cualquier orden y en
        cualquiera de los datos del cuadro, sin tildes en los dos sentidos, la cédula o el celular con o sin puntos y un
        pedazo, «de», «la», «del», «las», «los», «y» no cuentan si hay otras palabras, y como mucho 8 palabras (un texto
        pegado no se vuelve cientos de condiciones; salió de la revisión rápida de seguridad). Solo número (una cédula
        o un celular, con puntos, guiones o espacios) se junta entero; con letras al lado, solo se juntan los números
        con puntos («ana 1.045»): «calle 72-15» o «Punto QA 49-1» se buscan con su guion (lo encontró la QA que escribe,
        `[trp-dia]`, en la segunda vuelta).
      - **Pantallas:** los cerca de 90 cuadros con la regla (Credenciales, Organización, el panel del coordinador y del
        líder, Pedagogía, informes, asignaciones, verificar otra campaña, transporte, barrios del Super Admin, la libreta,
        el mapa…). Donde un cuadro busca en dos personas a la vez (el líder o su coordinador, un pedagogo o sus
        asignados) cada una por aparte. El encargado de punto (sin señal): solo números desde 3 cifras y primero las
        cédulas que empiezan así.
      - **Servidor:** Buscar, Organización › Afiliados, Llamadas (llamador, admin e historial), Actividades, la Libreta
        (notas, reuniones, contactos, sus líderes), devueltos sin corregir, el historial del digitador, buscar en lo
        enviado (coordinador), planillas, verificar otra campaña, el Historial, cuentas eliminadas, Integrar (Super Admin),
        pedagogía por barrio, Distancia a pie, puntos, coordinadores y carros de transporte, y el encargado de punto.
        Lo buscado siempre como parámetro. Con el índice, cada palabra de 3 letras o más lo usa y las cortas solo se
        revisan en lo que trae; sin el índice (recién arrancado, o solo palabras de 1 o 2 letras), como siempre en las
        columnas. **Con dos palabras o más, primero la lista de personas que las tienen todas** (`= ANY(ARRAY(…))`): sin
        eso la base calculaba ~1.250 para «carlos perez» (eran 26) y recorría a todos en orden de nombre.
      - **Credenciales:** «Coordinadores sin credenciales» con buscador; vacía dice «Nadie con «…»» (y «Todos ya tienen
        credenciales ✓» solo sin búsqueda ni filtro). «Generar credenciales» genera a todos los marcados aunque la
        búsqueda o el filtro de coordinador ya no los muestren (el botón ya los contaba a todos; antes se quedaban afuera).
    - **Medido con la base grande** (evecarga, 291 mil personas, servidor local; `$S/medir-busqueda.mjs`):
      - Buscar: «carlos perez», «perez carlos», «car per» 22–41 ms; «jo», «ma ro», «de la» 17–25 ms.
      - Organización › Afiliados: «carlos perez» y «perez carlos» 22–29 ms (con la primera versión, sin la lista de
        personas primero: 1.437–1.848 ms; en la base, 1.508 ms → 8 ms). Una sola palabra muy común, como antes: «carlos»
        (10.154) 539–702 ms, «afiliado» (16.500) 116–138 ms.
      - Llamadas: llamador 11–14 ms; admin 14–16 ms (antes del arreglo 1,4 s); historial de llamadas 19–89 ms.
      - 20 búsquedas de dos palabras a la vez en Afiliados: todas en 0,4 s (antes del arreglo, 16,6 s); otra petición
        mientras tanto 20–125 ms (sola, 2–3 ms).
      - Pantallas (escribir la búsqueda con la base grande; igual que main en las mismas pantallas, medido con main en
        otro puerto): computador, Credenciales 0,7 s (main 0,6), lo más pegada 0,15 s; Organización › Líderes 0,6 s,
        Coordinadores 0,2 s, Afiliados 1,0 s (main 0,7 sin resultados, porque «perez carlos» no encontraba a nadie);
        celular con el procesador 4 veces más lento: Credenciales 4,2 s (main 4,0), lo más pegada 0,58 s (main 0,49);
        coordinadores sin credenciales 4,7 s; Líderes 2,1 s (main 1,8); Coordinadores 0,9 s (main 0,8); Afiliados 7,2 s
        (main 7,0), lo más pegada 0,91 s (main 0,96); Buscar 0,2 s. Lo lento en el celular ya estaba así.
    - **Pruebas:** `utils/search.test.js` (15), `transport.test.js` al día; servidor: `person-search.spec.ts`,
      `calling-page.spec.ts`, `calls-history.spec.ts`, `activity-history.spec.ts` al día (1.266). QA `[ent-palabras]`
      (`qa/api/08-buscar-palabras.test.mjs`: Buscar, Afiliados y Llamadas con el apellido y el nombre al revés, la cédula
      con puntos) y `[cre-buscar-coord]` (`qa/escribe/e2e/04-credenciales.spec.mjs`: un coordinador «ÁNGELA PATRICIA
      RÓBLES» se encuentra con «robles … angela» y se genera aunque la búsqueda lo esconda); `[cre-generar]` busca en la
      tarjeta de líderes (ahora hay dos cuadros iguales).
    - **QA completa** (tercera vuelta, con el arreglo de los guiones): la que mira 5.573 bien, la que escribe 166 bien,
      0 fallaron (unitarias: pantallas 872, servidor 1.265). La primera vuelta falló por el ambiente: el caché de Vite
      quedó con dos React al levantar main en otro puerto con la misma carpeta de módulos (12 fallas, todas de pantallas
      con mapa; se arregla con `vite --force`), y al reiniciarse el contenedor no se habían creado los lugares de fotos
      del simulador (`moto-buckets.cjs`). Chequeo de escala con la base grande: 87 revisadas, 0 fallas y los mismos 7
      avisos de siempre (Consolidado, Cumpleaños, No encontrados y Gráficas en el celular, Configuración con 6.533
      elementos). Main no había cambiado. **Subido a main** con «apenas termine lo subes a main».

76. **El vigía: avisos al celular antes de que algo falle (monitoreo de los servidores)** — **Hecho, en la rama (26 nov
    2026)**, con el plan aprobado en modo plan. El usuario: «un agente de monitoreo para tener los datos de los
    servidores de todos los que tenemos; el objetivo es identificar si hay cuello de botella, posible saturación o
    alerta por llegar a los límites de uso, por lo cual pueda generar un comportamiento no esperado por parte de los
    usuarios o alguna falla». Escogió: solo los servicios de afuera, avisos al celular, «un servicio aparte de EVE para
    no tener dependencia» y sin vigía de afuera de Railway «por ahora». Salió de la caída del disco de la base de prueba
    ese mismo día (lo llenó el diario de cambios de Postgres; ver `por-checar-al-montar.md`, «El disco de la base»).
    - **Dos partes** (ADR 0019):
      1. Los avisos de gasto que ya traen Railway, Amazon, Google Cloud y Vercel: una lista para configurarlos una vez
         (`por-checar-al-montar.md`, «Avisos de los servicios y el vigía»).
      2. **El vigía** (`vigia/`): un programa de Node aparte, con su `package.json`, que no importa nada de EVE. Va como
         otro servicio del mismo proyecto de Railway (Root Directory `vigia`). Cada minuto mira:
         - Railway (API con un token del proyecto): si un servicio se cayó, CPU y memoria frente a su límite, el disco
           de cada volumen y en cuántos días se llena;
         - Postgres (usuario `vigia` con `pg_monitor`, que no puede leer las tablas): conexiones frente al máximo,
           consultas esperando un bloqueo, la consulta más larga, el diario de cambios frente al espacio libre y los
           bloqueos mutuos;
         - EVE desde afuera: que el servidor y las pantallas respondan y cuánto tardan.
    - **Los avisos**: a la app ntfy (gratis), en un tema privado. ⚠ Aviso o 🚨 Crítico al pasar un límite, recuerda cada
      2 horas si sigue igual, ✅ «Normal otra vez», un resumen cada día a las 7 a. m. y «👀 Vigía encendido» al
      arrancar. Solo el servicio, el dato y el número; nunca datos de personas, claves ni direcciones internas. Los
      límites de partida (disco 70/85 %, conexiones 70/85 %, memoria 75/90 %, CPU 80/95 % sostenido 5 minutos,
      bloqueo 30/120 s, consulta 60/300 s, respuesta 2/5 s sostenido 3 minutos, caído 3 veces) se cambian con
      variables (`vigia/README.md`).
    - **Pruebas:** 27 con `node --test` (reglas, avisos, cada fuente con datos de mentira, que un motivo de falla no
      lleve direcciones). En local, contra el Postgres local con el usuario `vigia` y un ntfy de mentira: el usuario no
      pudo leer `campaign_1.persons` ni `public.campaigns` («permission denied»); con límites bajos a propósito, 20
      conexiones y un bloqueo de 25 s dieron aviso de conexiones, de la consulta larga y del bloqueo (aviso y después
      crítico), y «Normal otra vez» al soltarse; ningún aviso ni línea del registro llevaba la clave ni la dirección de
      la base; con la clave mala, «🚨 Crítico: Postgres — no responde en las últimas 3 revisiones (la clave del usuario
      del vigía no sirve)». Se encontró y arregló que no se apagaba al pedírselo (Railway lo pide al desplegar). La
      base local quedó como estaba (el usuario y la base de prueba se borraron). Memoria del proceso: unos 67 MB.
    - **Por validar al montar:** los nombres de la API de Railway (no se pudo llegar a su documentación ni a la API desde
      aquí). La primera revisión queda en Deploy Logs, una línea por cosa, para compararla con Railway › Metrics.
    - **EVE no cambió**: la QA completa y el chequeo de escala no aplican a esta entrega (se corren cuando suba a main
      junto con otra). Revisión rápida de seguridad: sin hallazgos (`docs/seguridad/hallazgos.md`).
    - **Lo que no entra ahora:** un agente de IA que lea los datos y escriba informes, una página del vigía con gráficas,
      S3 por CloudWatch y un vigía de afuera de Railway.

77. **Ver de una vez a los eliminados que volvieron, y dejarlos por fuera al integrar; modo planilla por defecto** —
    **Hecho, en la rama (27 nov 2026)**, con «dale, hazlo así» sobre la maqueta
    https://claude.ai/artifact/4hQLad8fyXkQjc6u61gEe7 (privada; 10 pantallas). ADR 0020. El usuario: «hazlo, por favor de una vez con las reglas de seguridad, a gran escala, las reglas que ya
    plasmamos… cuando yo desde el super admin habilito el modo planilla a esa campaña, quisiera que por defecto se ponga
    EN planilla y que para cambiar al otro modo, pida la clave de seguridad, realízame primero las maquetas».
    El usuario: «¿tengo la posibilidad de ver quién se eliminó y otra vez lo tengo en la base de datos de manera masiva?
    … cuando yo integro, si tengo una persona que ya fue eliminada, lógicamente no la quiero volver a ingresar… digamos
    que tengo 20 para integrar, pero hay 1 que me sale que ya se había eliminado, ¿puedo integrar los 19 y dejar ese
    por fuera? Aunque se supone que ese filtro lo hace el digitador, pero igual, ¿qué sugieres?».
    - **Cómo está hoy** (punto 37, ADR 0008):
      - Validación › «Volvieron a entrar» solo muestra los que entraron **sin que nadie los revisara** (digitador en
        modo directo), pendientes, con «Dejarlo» o «Eliminar otra vez» de a uno; la opción sale solo mientras haya
        alguno. Los que volvieron por una planilla integrada, por lo que aprobó el verificador o por el Excel o a mano
        del Admin quedan «revisados» y no salen en ninguna lista: solo en la ficha de cada persona («⚠ Se eliminó antes
        como afiliado») y en el resultado del Excel en ese momento («N volvieron a entrar»). Tampoco hay lista de los
        que **siguen** eliminados.
      - Planilla de un coordinador: el verificador ve en rojo «Ya se eliminó como afiliado el … · motivo · lo marcó …»
        y la rechaza con «Ya se había eliminado como afiliado»: esa no entra y las demás sí. Si ya la aprobó, solo él
        puede «Deshacer» mientras no se integre (el Admin no).
      - Planilla de un digitador (sin verificación): al integrar sale «⚠ N ya se habían eliminado… Si integras,
        vuelven a entrar», pero es todo o nada (integrar, descartar o «Ya la subí por Excel»).
      - Quien digita (coordinador o digitador) no ve la marca: así lo decidió el usuario el 10 nov. El filtro lo hacen
        el verificador y el Admin.
      - Solo hay rastro de las eliminaciones puntuales (Pedagogía, ficha, lista) desde el 10 nov; «Borrar TODO» lo borra.
    - **Propuesta:**
      1. **Una pantalla para verlos a todos** (Validación › «Eliminados», siempre a la vista, con el número de los
         pendientes): «Por revisar» (lo de hoy), «Volvieron a entrar» (todos, por cualquier camino: sin verificar,
         planilla, verificado, Excel o a mano del Admin) y «Siguen eliminados». Buscador palabra por palabra, filtros
         por motivo, de dónde se eliminó, cómo volvió, coordinador y fechas; de a 30 desde el servidor. Marcar varios ›
         «Eliminar otra vez» (con su motivo; con el código de seguridad y respaldo antes, como «Borrar por lista de
         cédulas») y «⬇ Excel» (queda en el Historial de descargas).
      2. **Al integrar, los que ya se habían eliminado no entran, salvo que el Admin los marque**: en la ventana
         «Integrar», la lista de esos con cuándo, dónde y por qué se eliminaron y quién los digitó, cada uno con
         «Que entre igual»; el botón dice «Integrar 19». Los que se quedan afuera: «No entró» en la planilla (quien
         digitó no ve el porqué), salen en «⬇ No entraron», el rastro sigue abierto (si lo vuelven a digitar, vuelve el
         aviso) y Movimientos los cuenta. Igual en las planillas de digitadores y de coordinadores (para el Admin la
         última palabra, aunque el verificador lo haya aprobado). **No es una lista que espera**: se decide ahí mismo,
         en la ventana de integrar, y el que queda afuera se cierra como «No entró». Si el que lo aprobó al verificar
         fue el mismo Admin, ya lo decidió: entra sin volver a preguntar (aclarado con el usuario el 27 nov: «digamos
         que yo la acepto… ¿queda en otra lista y espera que yo la acepte otra vez?»).
      3. **Modo planilla por defecto** (pedido el 27 nov): cuando el Super Admin prende el modo planilla de una campaña,
         la campaña queda «En planilla» de una (también si lo apaga y lo vuelve a prender). En Admin › Digitadores ›
         Planillas, pasar a «Directo a la base» pide el **código de seguridad** de la campaña (los mismos 5 intentos y 15
         minutos de siempre) y queda en el Historial; volver a «En planilla» no lo pide. El Super Admin ve en qué modo está.
    - Escala: la tabla del rastro puede tener decenas de miles de filas en 8 meses; la lista va por páginas con sus
      índices y el Excel por partes. Medir con la base grande (sembrando eliminados en una copia).
    - **Lo hecho:**
      - **Integrar** (`DigitizerSheetsService.integrate`, `removedToIntegrate`; ruta `POST /digitizers/sheets/removed`):
        la ventana pide los que ya se habían eliminado de las planillas marcadas (hasta 500 a la vista) y manda los
        marcados «Que entre igual» (`letIn`, por el id de la fila). Lo decide el servidor en el momento de integrar: el
        que tiene el rastro abierto y no está marcado queda con `result = 'left-out'` («Lo dejó por fuera el Admin»);
        en la de un coordinador, lo que aprobó el mismo Admin entra. El Admin ve el porqué en «Ver» y en «⬇ No
        entraron»; el digitador, el coordinador y el verificador ven solo «Lo dejó por fuera el Admin». El verificador
        ya no puede «Deshacer» uno que el Admin dejó por fuera. Movimientos cuenta «dejados por fuera».
      - **Validación › Afiliados eliminados** (`RemovedAffiliatesPanel.jsx`, `utils/removedAffiliates.js`; rutas
        `GET /affiliate-removals/list` y `export.xlsx`, `POST /affiliate-removals/remove-again`; reglas en
        `affiliate-removals.rules.ts`): siempre en el menú del Admin (también en la Edil), con el número de «Por
        revisar»; «Volvieron a entrar» (`#/volvieron-a-entrar`) lleva aquí. Pestañas con cuántos hay; una persona sale una
        vez, con su última eliminación. Buscador palabra por palabra; filtros por motivo (y «Sin motivo»), dónde se
        eliminó, cómo volvió, coordinador y fechas. «⬇ Excel de esta vista» (al Historial de descargas). «Eliminar otra
        vez» a varios: el motivo de la vez pasada o uno para todos, con el código de seguridad y un respaldo antes
        (Historial y Movimientos: «Eliminar otra vez a afiliados que habían vuelto»); máximo 5.000 de una vez; los que
        ya no son afiliados se saltan. Lo que se elimina otra vez queda con el origen nuevo `otra_vez`. Cómo volvió cada
        uno queda en `affiliate_removals."returnedHow"` (columna nueva; los de antes se leen como «Digitado directo» o
        «A mano por el Admin»).
      - **Modo planilla**: `setEnabled` deja `digitizerMode = 'sheets'` al prender; `PATCH /digitizers/mode` pide el
        código (con `SecurityCodeService`, el mismo contador de intentos) solo al pasar de planilla a directo, y queda
        en el Historial («Cambió cómo entra lo que digitan: …»). El Super Admin ve «Ahora la campaña está En planilla /
        Directo a la base». Las campañas que ya tenían el modo planilla prendido siguen en el modo que tenían.
    - **Medido con la base grande** (evecarga, 287.769 afiliados; 40.000 eliminados sembrados en la campaña 1: 20 mil
      que volvieron y 20 mil que siguen afuera; se borraron al terminar):
      - Lista, primera página con los conteos: «Volvieron» 144–161 ms, «Siguen» 136 ms (la primera versión, 2,8 s:
        cruzaba los líderes de las 20 mil sin su índice; ahora primero la página y después sus líderes), «Por revisar» 60
        ms, página 600 151 ms; buscar una palabra 147 ms, dos palabras 160 ms, una cédula 121 ms; filtros 52–55 ms; el
        número del menú 7 ms. 20 listas a la vez: 1,7–1,9 s (antes 9,1 s), otra petición mientras tanto 112–143 ms.
      - Excel: «Siguen» (20 mil) 0,5–0,6 s · 0,7 MB (antes 3,2 s: el cursor planeaba para dar rápido las primeras filas;
        ahora `readInParts(…, { whole: true })` planea para leerlo todo); «Volvieron» (20 mil) 0,7 s · 1,1 MB; los demás
        esperaron 6–24 ms.
      - Pantalla (chequeo de escala, ahora con `eliminados` en computador y en celular y su Excel en las descargas):
        computador 0,9 s · 10 KB; celular con el procesador 4 veces más lento 1,5 s · 3 KB; sin avisos.
    - **Pruebas:** servidor `affiliate-removals.rules.spec.ts` (filtros, SQL con parámetros, filas, Excel, eliminar otra
      vez a varios), `digitizer-sheets.left-out.spec.ts` (dejar por fuera, «Que entre igual», lo del mismo Admin, el
      modo y el código), lista blanca de la Edil, retrato de permisos y `readInParts` al día (1.281); pantallas
      `removedAffiliates.test.js`, `digitizerSheets.test.js`, `campaignVerify.test.js`, `navigation.test.js` (875). QA
      `[eli-por-fuera]`, `[eli-eliminados]`, `[eli-modo]` nuevas y `[eli-verificar]`, `[eli-volvieron]`,
      `[eli-planillas]`, `[car-digitadorfoto]` al día (pasar a directo ahora pide el código: la prueba de fotos apaga
      el modo planilla con el Super Admin). `[rec-pantalla]` al día: el menú ahora también tiene «Eliminados», y la
      prueba busca el botón de Credenciales › Eliminados dentro de la pantalla. QA completa: la que mira 5.606 bien
      (0 fallaron, 18 saltadas) y la que escribe 165 bien y 1 falla, la de `[rec-pantalla]` (arreglada; las 7 de
      cuentas eliminadas otra vez, bien).
    - **Ajustes del 27 nov 2026** (el usuario: «dale, cámbialo a «Afiliados eliminados»» y, de la dirección, «pusiste SI
      hay, eso puede confundir, deja el número y ya, lo importante es la regla»): la opción del menú, su título, el
      buscador, la dirección (`#/afiliados-eliminados`) y el nombre del Excel dicen «Afiliados eliminados», para no
      confundirla con el «Eliminados» de las cuentas en Credenciales y Digitadores. En la dirección por partes, la placa
      muestra el ejemplo «10» como los demás números (antes decía «Si hay»); la regla no cambia: se puede dejar vacía
      (una esquina, punto 70).

78. **Casos de prueba manuales de toda la app, por módulo y por línea de tiempo de 8 meses** — **Hecho (28 nov 2026)**,
    con «se necesita probar el flujo manual de toda la app de una campaña… dos separaciones, una por módulo y otra por
    línea de tiempo simulando los 8 meses» y, sobre el formato, «frases fáciles de entender con el actor, la
    funcionalidad, la acción y el resultado esperado».
    - **Dónde está:** una hoja compartida de claude.ai (tipo Sheets, se baja como Excel),
      https://claude.ai/artifact/NAsBKD6mTC3mEft4Ho474h. Es privada hasta que se comparta desde su menú «Compartir».
      No va en el repositorio: es donde quien prueba marca el resultado.
    - **Cada fila:** Actor · Funcionalidad · Acción · Resultado esperado, con frases cortas, más Equipo (Computador,
      Celular o Los dos) y lo que se marca: Resultado (Sin probar, Pasó, Falló o Bloqueado), Observaciones, Probó y
      Fecha.
    - **Pestañas:**
      - «Cómo usar»: cómo se lee, cómo se marca, las reglas (solo una campaña de prueba; nada de contraseñas, código de
        seguridad ni datos de personas reales en la hoja) y «Quién es quién» (los 14 roles y quién les crea la cuenta).
      - «Resumen»: cuántos pasaron, fallaron, quedaron bloqueados o faltan, por módulo y por mes (se cuenta solo).
      - «Por módulo»: 270 casos en 29 módulos, de la entrada y el Super Admin al día de elecciones, la Edil, el modo
        discreto y el repaso en el celular.
      - «Línea de tiempo»: 105 pasos de una campaña Concejal de prueba, en orden y por semana: arranque, digitación,
        validación en campo, control y cambios del equipo, depuración, alianza con otra campaña y censo nuevo,
        preparación y día de elecciones, y cierre.
    - **De dónde salen:** del checklist de la QA (`qa/checklist.json`, 390 puntos), de los roles del §3 y de lo que se
      confirmó en el código (el censo lo sube el Super Admin y lo cruza el Admin; los puntos de transporte los crea el
      Super Admin). Al cambiar una pantalla, se ajustan sus casos en la hoja.

79. **El coordinador en el celular: la misma forma en todas las pestañas (propuesta con maqueta)** — **Aprobado (28 nov
    2026) con «dale»** sobre el plan entre las dos sesiones (A1, de la sesión de `claude/dreamy-mendel-nnvhaw`; pestañas
    abajo y el ayudante igual al coordinador; antes decía «Propuesto, espera dale»). Lo pidió el usuario con «hay diferencias de diseño como usuario coordinador… el módulo de transporte y mis líderes
    cambia completamente el diseño… unificar esto y que se vea uniforme entre pestañas, créame una maqueta de cómo
    quedaría en la versión mobile».
    - **Maqueta:** https://claude.ai/artifact/VSStXKZEBYzdhNKk8KQMHB (lienzo de diseño, privado hasta compartirlo). 6
      pantallas del celular que se recorren tocando las pestañas (Digitar, Lo que no entró, Mis líderes y un líder,
      Transporte, Actividades) y la hoja «Piezas comunes».
    - **Lo que se encontró** (dos agentes revisaron el código de cada pestaña; capturas en el celular con la cuenta de la
      QA):
      - «Mis líderes» (`CoordinatorDashboard.jsx` + `Header.jsx`) no usa la barra de `Page`, sino otro encabezado que se
        va al bajar: iniciales, el nombre como está en la base (en mayúsculas), un título de 28 px y «Qué ver» más abajo.
        Usa colores de Tailwind de antes del rediseño (`gray-50`, `bg-white rounded-lg shadow`, semáforo
        `green/yellow/red-500`), buscador sin lupa, cédula y celular en la lista, cifras sin punto de miles. Mientras
        carga, la pantalla queda en blanco, sin encabezado ni Salir.
      - Transporte y Actividades usan `Page` pero con el título «Coordinador» (no el de la pestaña) y sin «Ver como».
        Actividades tiene botones cuadrados (`rounded-card-sm`) y avisos con colores sueltos (`amber`, `red`, `blue-50`).
      - Con 5 pestañas, el selector «Qué ver» se sale de la pantalla («Trans…»).
      - Dentro de Digitar también hay piezas viejas: los campos del formulario (`PersonFormFields`, `AddressInput`…),
        `ConfirmDialog` (botones `rounded-lg`, rojo `red-600`), dos estilos de «Ver más», de chips y de avatar.
    - **La propuesta:**
      1. Un solo encabezado fijo en todas (el de `Page`): foto, nombre de la pestaña, nombre de la persona y Salir.
      2. Las pestañas abajo, con ícono y número (como las apps del celular), en vez de «Qué ver»; salen solo las
         habilitadas y con una sola no hay barra.
      3. Las mismas piezas en todas: tarjeta (18 px, sombra suave) con rótulo en mayúsculas, fila con foto o iniciales,
         buscador con lupa y luego filtros, botones en píldora, cuatro tonos de etiqueta (gris, naranja, verde, rojo),
         una sola caja de aviso (también «Sin señal»), barra de avance siempre azul y «Ver como» en todas.
      4. Nombres con mayúscula inicial y cifras con punto de miles en todas.
      5. En «Mis líderes», la lista deja de mostrar la cédula y el celular completos: se ven al abrir al líder, con
         «Llamar».
    - Todo con los colores, bordes y letras que EVE ya tiene (`index.css`); no hay piezas nuevas para la app. Solo pantallas
      (sin cambios en el servidor). Al programarlo: pruebas, QA (las de «Mis líderes», Transporte y Actividades del
      coordinador cambian de pantalla) y revisión en el celular.
    - Para decidir: las pestañas abajo (recomendado) o arriba deslizables; y si el ayudante (que usa la misma pantalla)
      queda igual.
    - **Partes 1 y 2 hechas (28 nov 2026), en la rama `claude/dreamy-mendel-nnvhaw`** (pestañas abajo y el ayudante
      igual, como dice el plan del punto 84):
      - Las piezas comunes, en `FieldUi.jsx` (el aviso aparte, en `NoticeBox.jsx`, porque también lo usa el de «Sin
        conexión», que está en todas las pantallas): la página con el encabezado fijo (foto o iniciales, el nombre de la
        pestaña, el de la persona y Salir), las pestañas, la tarjeta con rótulo en mayúsculas, la fila de persona, la
        etiqueta en cuatro tonos (gris, naranja, verde, rojo), el aviso y la barra de avance azul.
      - Las pestañas: en el celular, abajo, con ícono, nombre y número; en computador, debajo del encabezado. Salen solo
        las habilitadas y con una sola no hay barra. En el celular «Lo que no entró» dice «No entró» para que quepan las
        cinco. Los números: lo que tiene por corregir en «Digitar» (en rojo), lo que no entró y las actividades
        abiertas; las otras van sin número. Salen de lo que ya se pedía (`/coordinator-digit/leaders`, que ahora pide la
        pantalla del coordinador y no solo «Digitar»: al entrar y al pasar a «Digitar» o «Lo que no entró» o salir de
        ahí), sin cambios en el servidor.
      - El título es el de la pestaña (antes «Coordinador» en Transporte y Actividades) y «Ver como» sale en todas
        (antes no en Transporte ni Actividades). En la planilla de un líder no salen las pestañas ni «Ver como», como antes
        no salía «Qué ver»: se vuelve con «Volver».
      - «Mis líderes» sobre esas piezas: «Tu equipo» (líderes, afiliados y el avance de todos) y «Tus líderes» con el
        buscador con lupa, los filtros y la lista: iniciales, el nombre con mayúscula inicial, «6 de 19 subidos», la
        etiqueta de la revisión (Por revisar, Aprobado, Rechazado), «Necesita atención» al que va peor y su barra. La
        cédula, el celular con «Llamar» y sus afiliados salen al abrir el líder; los afiliados de a 20 con «Ver más»
        (antes todos de una vez). Cifras con punto de miles. Mientras carga, el encabezado y las pestañas quedan a la
        vista con «Cargando tus líderes…», y si no se puede traer lo dice (antes la pantalla quedaba en blanco).
      - En «Digitar», los avisos de arriba (el plazo, el plazo cerrado, la foto sin señal, «Escoge un líder…») y el de
        las fotos que faltan van en la misma caja, y «Falta la foto» con la etiqueta naranja.
      - Medido con la base grande (266.500 afiliados; el coordinador de prueba con 10 líderes y 1.317 afiliados), en el
        celular con el procesador 4 veces más lento: «Mis líderes» 1,4 s, 3 KB y 230 elementos; «Digitar» 1,2 s, 2 KB y
        80 elementos (sin fallas ni avisos); abrir un líder de 111 afiliados, 240 ms y 127 KB, con 20 filas a la vista
        y «Ver más (faltan 91)».
      - Queda para la tanda 2: Transporte y Actividades por dentro (parte 3), el formulario de digitar y
        `ConfirmDialog` (parte 4) y la QA y la revisión final (parte 5).
    - **Partes 3 a 5 hechas (28 nov 2026), en la rama `claude/dreamy-mendel-nnvhaw`**, con «continúa con lo que te
      falta, los 5 puntos termínalos»:
      - **Transporte** (`CoordinatorTransport.jsx`): «Tus carros» y «Tus carros recomendados» en la tarjeta, el aviso de
        la lista (abierta o cerrada) y los de «Falta la cédula del conductor» o la placa repetida en la caja de aviso
        (antes un café suelto), «Editar» y «Quitar» en píldora.
      - **Actividades** (`FieldActivities.jsx`, también la del pedagogo de líderes): la actividad en la tarjeta con la
        barra azul, el buscador con lupa antes de los filtros, «Entregar» en píldora, «Por subir» y «✓ Entregada» con la
        etiqueta naranja y verde, y los avisos (en el celular, no entró, ya la entregó otro, entregada por ti) en la caja
        de aviso (antes ámbar, rojo, azul y verde sueltos); los botones de las ventanas, en píldora.
      - **El formulario de digitar** (`PersonFormFields.jsx`, `AddressInput.jsx` con `roomy`, `NeighborhoodField.jsx`,
        `CityField.jsx`): los campos con el alto, el borde, el fondo y la letra de EVE (antes el gris de Tailwind), el
        sexo en píldora y los avisos en naranja. Es el mismo formulario de Cargas › Manual, el digitador y el verificador:
        allí también se ve así. Las listas de barrio y ciudad, con los colores de EVE en toda la app. Los botones
        «Cámara» y «Galería» (`PersonPhotoPicker.jsx`, `OptionalPhotoField.jsx`), en píldora.
      - **La ventana de confirmar** (`ConfirmDialog.jsx`, en toda la app): botones en píldora, el rojo de EVE para
        borrar o quitar (antes `red-600`) y el campo del código con el borde de EVE.
      - **Revisado en el celular** con las capturas de la QA (`coordinador-transporte`, `coordinador-actividades`) y el
        formulario de digitar: en Transporte, con los botones en píldora el nombre del conductor se cortaba; ahora
        «Editar» y «Quitar» bajan a su línea cuando no caben.
      - **Medido con la base grande** (chequeo de escala completo, celular 4 veces más lento): «Mis líderes» 1,2 s,
        «Digitar» 1,2 s y «Actividades» del coordinador 1,3 s, sin avisos.

80. **Un puesto que sale lejos de donde queda («Poner el puesto en el mapa»)** — **Hecho (29 nov 2026, B3 del punto
    84, en main)**, con «ayúdame a revisar cómo se saca el punto en el mapa, la diferencia es muy grande entre lo que
    muestra el mapa y el real que sale en Google Maps» (Col. Miguel Ángel Builes Blq 1, KR 2F #50D-27 Carrizal,
    Barranquilla, en el Railway de prueba).
    - **De dónde sale el punto naranja:** la ventana dice «Poner» (no «Mover»), así que el puesto está en «Solo la
      calle». Esa precisión solo la deja la carga inicial de puestos con OpenStreetMap (`scripts/geocode-puestos.ts`
      → Excel → `import:puestos`); «Ubicar con Google» solo guarda puestos exactos. La carga busca la dirección
      normalizada («Carrera 2F 50D-27, Barranquilla»); OpenStreetMap casi no tiene números de casa en Barranquilla, y
      si no encuentra el punto prueba por el nombre del puesto y al final «solo la vía» («Carrera 2F, Barranquilla»):
      se queda con el primer resultado dentro del recuadro (rectángulo) del municipio. Ese punto es el centro de una
      vía, o de otra vía con un nombre parecido, y puede quedar a kilómetros. La normalización quita el barrio
      («Carrizal»), que ayudaría a no confundirla. No se pudo repetir la consulta a OpenStreetMap desde la sesión (la
      red no lo deja); lo de «otra vía» es lo más probable, no comprobado.
    - **Dónde se nota:** Distancia a pie no lo usa (solo mide con puestos exactos o puestos a mano), pero el Mapa de
      planeación sí lo dibuja en ese punto, con el borde punteado y «Ubicación aproximada».
    - **Texto equivocado:** la ventana dice «En naranja, donde lo había puesto Google», pero para un puesto ese punto
      lo puso OpenStreetMap, no Google (el texto es el de las casas de los afiliados).
    - **Para arreglarlo ya, sin programar:** en Transporte › Puestos de votación, «Poner en el mapa», tocar la entrada
      (con «Buscarlo en Google Maps ↗» se ve dónde queda) y guardar: queda «A mano», solo para esa campaña. O
      «Ubicar con Google»: le pregunta a Google con nombre, dirección, municipio y «Colombia», como el enlace de Google
      Maps que sí lo encontró; solo lo guarda si Google dice que es exacto, y no repite un puesto que intentó en los
      últimos 30 días.
    - **Propuesta (espera «dale»):**
      1. Cambiar el texto: para puestos, «En naranja, donde lo dejó la carga inicial: solo por la calle».
      2. «Ubicar con Google» para puestos: preguntar primero por la dirección con el barrio y el municipio (sin el
         nombre del puesto, que puede llevar a otra sede o a otro colegio), y después por el nombre; limitar la
         búsqueda al municipio; y que el botón deje volver a intentar ya los que el admin pide, sin esperar 30 días.
      3. En el Mapa de planeación, no dibujar en el mapa los puestos de «Solo la calle»: dejarlos en la lista «Sin
         ubicar» hasta que alguien los ponga, para que no se vean en un barrio que no es.
      4. En la carga inicial (`geocode-puestos.ts`), no aceptar «solo la vía» si cae lejos del barrio de la dirección.

81. **Ubicar direcciones con Google: un caso que sale como una zona y no como un punto** — **Propuesta (28 nov 2026)**,
    sin aprobar. El usuario: «Quisiera validar cómo se saca la lat y long de una dirección actualmente en EVE porque
    tengo un caso que no se pudo sacar exactamente y me da una circunferencia muy grande y no un punto fijo en google
    map» (una dirección de carrera con letra, placa con letra, barrio y «BLOQUE 1», en Barranquilla).
    - **Cómo funciona hoy:** solo con el botón del Admin en Transporte › Distancia al puesto (afiliados; también cada
      noche) y en Pedagogía › ubicar líderes, con Google prendido para la campaña (cada dirección cuenta en el cupo del
      mes). EVE no manda la dirección tal cual: `normalizeAddress` (`backend-eve/src/scripts/normalize-address.ts`)
      pone el tipo de vía en palabras, deja la vía y la placa y **borra todo lo que viene después de la placa** (barrio,
      bloque, apartamento, «ESQ»), y **quita el «#»** (por ejemplo «KR 31 #64-55 BLOQUE 2» → «Carrera 31 64-55»). Después le suma el
      barrio de la persona (solo Transporte), el municipio y «Colombia», y le pide a Google solo resultados de
      Colombia (`shared/google-geocoding.util.ts`). Guarda el primer resultado y qué tan exacto es según lo que Google
      dice que encontró (`precisionOf`: «La casa», «Solo la calle», «Solo el barrio», «Solo la ciudad»).
    - **Por qué sale una zona:** lo más probable es que Google no tenga esa placa (urbanización con bloques) y devuelva
      la calle o el barrio. Puede empeorarlo que EVE le quite el «#»: esa limpieza se hizo para OpenStreetMap y se
      reusó igual con Google. No se pudo probar con Google desde la sesión (sin servicios de afuera).
    - **Lo que falta en Pedagogía:** guarda qué tan exacta quedó, pero no lo muestra; el mapa de líderes pone igual a
      los de «Solo la calle» o «Solo el barrio» como si fueran la casa, y no hay «Poner en el mapa» (Transporte sí lo
      tiene: «Revisar» › «Poner en el mapa», con «Buscarlo en Google Maps ↗»).
    - **Propuesta:** (1) mandarle a Google la dirección con el «#» y, en Pedagogía, también el barrio; probarlo antes
      con unas pocas direcciones reales que hoy salen como zona (cada consulta cuesta) y comparar; (2) en Pedagogía,
      mostrar qué tan exacta quedó cada ubicación y permitir «Poner en el mapa», como en Transporte. Antes, el usuario
      prueba en Google Maps tres formas de escribir su caso (la que manda EVE, con «#» y la completa).
    - **Prueba del usuario (28 nov 2026):** «probé la dirección que tú me diste mapeada … y me da un punto exacto en
      google maps, ese es un colegio lugar de votación». O sea: la forma limpia de EVE sí la encuentra Google Maps (el
      «#» no es el problema en este caso). Lo vio en Transporte › Distancia al puesto › «Poner la casa en el mapa», cuyo
      «Buscarlo en Google Maps ↗» busca la dirección **tal como está escrita** (con barrio y bloque): por eso Google Maps
      mostraba una zona. Y la ubicación automática no dio el punto porque EVE usa el servicio de direcciones de Google
      (Geocoding), que no busca lugares como colegios; la app de Google Maps sí. Ojo: el punto que da Google es el
      colegio; si se toma como la casa y es su puesto, la distancia sale casi en cero.
    - **Propuesta ajustada:** (1) «Buscarlo en Google Maps ↗» busca la dirección limpia (la que se le manda a Google), y
      si no la hay, la completa; el «#» se deja como está; (2) Pedagogía: mostrar qué tan exacta quedó y «Poner en el
      mapa»; (3) por decidir: para las que salen como calle o barrio, preguntarle también al buscador de lugares de
      Google (cuesta varias veces más por consulta), o seguir poniéndolas a mano.
    - **Reparto (28 nov 2026, «dale»):** la hace la sesión de `claude/dreamy-mendel-nnvhaw`.
    - **(3) decidido (30 nov 2026), con «punto 81 como me recomiendes, como sea mejor»: no se usa el buscador de
      lugares de Google; las que salen como calle o barrio se siguen poniendo a mano.** Por qué: ese buscador devuelve
      el lugar (un colegio, una iglesia, un conjunto), no la casa, y si el lugar es el puesto la distancia sale casi en
      cero (alguien que necesita transporte quedaría como que no); cuesta varias veces más por consulta, del cupo de
      todas las campañas; y con (1) y (2) ya es rápido a mano. No hay nada que programar.
    - **(1) y (2) hechos (28 nov 2026), en la rama `claude/dreamy-mendel-nnvhaw`**, con «continúa con lo que te falta,
      los 5 puntos termínalos»; (3) decidido arriba:
      - **(1)** «Buscarlo en Google Maps ↗» de «Poner la casa en el mapa» (Transporte › Distancia al puesto) busca la
        dirección limpia (la que se le manda a Google) con el municipio, sin el barrio ni el bloque: así le dio el
        punto exacto al usuario. El servidor manda esa dirección con cada fila (`searchAddress`, de `normalizeAddress`).
        Toca `TransportWalkPanel.jsx` y `transport-walk.service.ts` (de la zona de la otra sesión: solo ese campo y ese
        enlace).
      - **(2) Pedagogía › Líderes › Mapa › Ver Líderes:** cada líder dice en su globito qué tan exacta quedó su ubicación
        («Ubicación: Solo la calle · puede estar lejos de la casa»); los aproximados (calle, barrio o ciudad) salen con
        borde naranja punteado y arriba se cuentan. El Admin tiene «Poner en el mapa» (o «Mover en el mapa») con la misma
        ventana de Transporte y su «Buscarlo en Google Maps ↗»; queda «Puesta en el mapa» y no se le vuelve a pedir a
        Google hasta que le cambien la dirección. Ruta nueva `PATCH /pedagogy/leaders/:cedula/home`, solo el Admin (en
        una Edil no hay Pedagogía), con pruebas; el mapa del pedagogo también muestra los aproximados.
      - **Medido con la base grande** (3.000 líderes): el mapa de líderes traía la ficha completa de cada líder y de su
        coordinador, 4,2 MB; ahora solo lo que usa el mapa (`getLeadersLocations` con una consulta propia), 1,2 MB, y abre
        en 0,4 s en el celular 4 veces más lento (0,14 s en computador); el servidor atendió a otro en 6 ms mientras
        tanto. En esa base ningún líder está ubicado (sin Google), así que no se midió pintar 3.000 puntos.
      - **(3)** Sigue por decidir: preguntarle también al buscador de lugares de Google (cuesta más) o seguir
        poniéndolas a mano. **29 nov 2026:** el usuario dice «ya transporte funciona bien»; por ahora no se usa el
        buscador de lugares, se siguen poniendo a mano (con la dirección limpia en Google Maps). Se vuelve a mirar
        con los datos reales si quedan muchas como zona.

82. **Transporte en el punto: conductor obligatorio, una placa un solo líder y el encargado antes del usuario** —
    **Hecho (29 nov 2026), en la rama**, con «sí, dale con tus recomendaciones, una placa un líder» (ver abajo
    «Decidido y hecho»). El usuario, probando con el usuario del punto: «el conductor y celular es
    obligatorio al momento de vincular el carro, siempre se debe tener estos datos guardados, sin embargo se puede ir
    adelantando poniendo la placa de cada carro; un bug que vi: pude asignar la misma placa a diferentes líderes, esto no
    tiene sentido que se pueda; también que si creo un carro y luego voy a asignarlo no me precarga la información del
    conductor»; «el registro de carro se puede repetir porque puede llegar un carro y se puede ir a otro punto»; y en el
    Admin: «que no se pueda recrear el usuario si no tiene un nombre de encargado antes, ya que en la tabla dice sin
    asignar pero igual con las credenciales pueden ir agregando carros».
    - **Cómo está hoy (revisado en el código):** al entregar, conductor y celular son opcionales y van escondidos en «+
      Conductor y celular (opcional)» (`TransportPointHome.jsx`, `DeliverSheet`); al tocar un carro de «Esperando líder»
      la pantalla no muestra el conductor que se anotó al llegar (el servidor sí lo conserva si se deja vacío). Una placa
      ya entregada hoy solo da el aviso «Esta placa ya se entregó hoy a …» y deja entregar otra vez
      (`transport-day.service.ts`, `record`). Crear el usuario del punto solo pide el día de elecciones, no el encargado
      (`transport-plan.service.ts`, `createPointUser`), y el nombre del encargado se puede borrar con el usuario creado.
    - **Propuesta:** (1) entregar pide siempre conductor y celular, a la vista; se llenan solos con lo anotado al llegar
      o con lo de la lista de recomendados, y se pueden corregir; «Llegó un carro, todavía sin líder» sigue pidiendo solo
      la placa. El servidor también lo exige. (2) Una placa se entrega a un solo líder en el día, en todos los puntos: si
      ya salió, no deja entregar y dice a quién, a qué hora y en qué punto (el servidor también lo revisa; sin señal, al
      subir queda en «Algo no se guardó» con ese motivo). Registrar la llegada sí se repite: el mismo carro puede llegar
      a un punto e irse a otro; cuando se entrega en uno, sale solo de «Esperando líder» de los demás. (3) Al tocar un
      carro de «Esperando líder», salen el conductor y el celular que se anotaron. (4) En Admin › Transporte › Puntos,
      crear el usuario del punto o ponerle contraseña nueva pide primero el nombre del encargado (también el servidor), y
      el nombre no se puede dejar vacío mientras el punto tenga usuario.
    - **Preguntas al usuario:** ¿una placa, un solo líder en todo el día sin excepción (no hay segundo viaje)? Pasados
      los 30 minutos de «Corregir», ¿el Admin puede deshacer una entrega desde «El día» (hoy nadie puede)? Los puntos que
      ya tienen usuario y no tienen encargado, ¿dejan de poder anotar hasta que el Admin lo ponga?
    - **Reparto (28 nov 2026, «dale»):** la hace la sesión de `claude/ecstatic-maxwell-ky0tyy` (toca `TransportPointsTab.jsx` y Transporte, que son de su zona en el plan entre las dos sesiones).
    - **Decidido (29 nov 2026):** una placa, un solo líder en todo el día, sin excepción; pasados los 30 minutos de
      «Corregir», el Admin puede deshacer una entrega desde «El día», con motivo y en el Historial; los puntos que ya
      tienen usuario y no tienen encargado **no** se bloquean (bloquear en pleno día dejaría un punto sin poder
      anotar): salen en rojo para el Admin.
    - **Hecho (29 nov 2026):**
      - (1) Entregar pide siempre el conductor y su celular, en «4 · Conductor», a la vista: salen llenos con lo
        anotado al llegar o con la lista de recomendados («Lo que se anotó al llegar.» / «De la lista de
        recomendados. Si cambió, corrígelo.») y se pueden corregir; sin ellos no deja entregar. El servidor también lo
        exige («Escribe el nombre del conductor para entregar el carro» / «… el celular …»), así que lo guardado sin
        señal con una versión vieja queda en «Algo no se guardó» con ese motivo. «Llegó un carro, todavía sin líder»
        sigue pidiendo solo la placa.
      - (2) Una placa se entrega a un solo líder en el día (desde la medianoche de Colombia), en todos los puntos: con
        señal, la ventana lo dice en rojo antes de entregar y no deja; el servidor lo revisa siempre («La placa KFM 482
        ya se entregó hoy a … a las 7:05 a. m. en … Una placa es para un solo líder en el día; si fue un error, pídele
        al admin que la deshaga.»). Llegar sí se repite: cuando se entrega en un punto, el carro sale solo de
        «Esperando líder» de los demás (en el celular del punto, en «El día» y en las cuentas del Admin); si el Admin
        deshace esa entrega, vuelve a salir. `transport-day.service.ts` (`plateTaken`, `waitingAt`) y
        `transport.rules.ts` (`colombiaDayStart`, `colombiaClock`, `plateTakenText`, con sus pruebas).
      - (3) En «Esperando líder» sale el conductor y su celular de cada carro, y al entregarlo, ya llenos.
      - (4) En Admin › Transporte › Puntos, «Crear usuario del punto» y «Poner contraseña nueva» piden primero el
        nombre del encargado guardado (también el servidor: «Escribe primero el nombre del encargado del punto: el
        usuario es para él.»), y con usuario el encargado no puede quedar vacío. Los que ya tenían usuario sin
        encargado siguen anotando y salen en rojo: «Sin encargado: ponlo (ya tiene usuario)».
      - (5) En Admin › Transporte › El día, cada entrega tiene «Deshacer» (solo el Admin; el Visor no): pide el motivo
        (con «Se entregó al líder equivocado», «Se anotó la placa equivocada», «El carro no se fue con ese líder») y el
        carro vuelve a «Esperando líder» en su punto con su placa, su conductor y su foto; queda en el Historial
        («Deshizo la entrega de la placa … a …», con el punto y el motivo). Ruta nueva `POST
        /transport/plan/live/deliveries/:id/undo` (solo admin).
      - Medido: con 5 mil entregas en un día (simuladas en la base de prueba dentro de una transacción que se deshizo),
        las cuentas de «El día» tardan 7 ms y «Esperando líder» 1 ms en la base.
    - **Que lo pendiente suba apenas vuelve la señal — Hecho (29 nov 2026, con «Dale»), en la rama.** Al volver la
      señal, el celular del punto corta la subida que quedó colgada y empieza otra enseguida; si piden subir mientras
      otra va, queda en fila y corre apenas termina; y cada pedido tiene su tiempo máximo (30 s al servidor, 2 min la
      foto a Amazon), para que una conexión muerta sin aviso no la deje colgada para siempre. Todo se puede mandar
      otra vez sin duplicarse (cada cosa lleva su id). Pieza nueva `utils/oneAtATime.js` (una a la vez, con fila y con
      cortar; con sus pruebas), y `transportQueue.js`, `photoUpload.js` (`sendPrepared` con `signal`) y
      `TransportPointHome.jsx` (al volver la señal, `restart`). QA nueva `[trp-sinsenal-foto]`: la subida de la foto
      queda sin respuesta y al avisar que volvió la señal dice «Todo guardado» enseguida; con la fila de antes falla.
      Las Actividades del coordinador (`activityQueue.js`) tenían el mismo patrón: **arreglado igual (29 nov 2026,
      con «Dale, aplícalo a Actividades y súbelo a main»)**: `flushActivityOps` va con `oneAtATime`, cada pedido con
      su tiempo máximo y `FieldActivities.jsx` corta la colgada al volver la señal. QA nueva `[act-sinsenal-foto]`
      (la foto de una entrega queda sin respuesta; al volver la señal, la entrega llega al servidor en menos de
      15 s); con la fila de antes falla.
      Lo que se había visto: Visto en la QA completa
      (la prueba del celular del punto falló una vez): si la señal se va justo mientras sube una foto, esa subida queda
      colgada; al volver la señal, el celular ve que «ya hay una subida en curso» y no hace nada hasta su reintento de
      cada 30 s (o hasta que la colgada se rinda). En el punto, son hasta 30 s (o más) con «Sin señal: N por subir»
      aunque ya haya señal. Propuesta: al volver la señal, cortar la subida colgada y empezar otra (o, como mínimo,
      que la que llega mientras hay otra en curso quede en fila para correr apenas termine), con su prueba sin señal
      en medio de una foto. Viene de antes del punto 82 (`frontend-eve/src/utils/transportQueue.js`, `flushOps`); la
      prueba se ajustó para esperar «Todo guardado» antes de cortar la señal, que es lo que mide.

83. **Observaciones de la prueba manual (línea de tiempo, meses 1 a 8)** — **Hecho (29 nov 2026): los seis, en main
    (1 y 4 por la otra sesión, A2 y A3; 2, 3, 5 y 6 por esta, B1, B2, B4 y B5 del punto 84)** (en la rama de esta sesión se llamó punto 81; pasó a 83 al unir main, donde la otra sesión ya usaba
    el 81 y el 82). El usuario corrió los pasos M1-18 a M8-10 de la hoja de casos de prueba (punto 78): todos
    «Pasó», con estas observaciones. Revisado en el código:
    1. **Contacto nuevo del Visor (M3-09/M3-10):** después de «Guardar contacto» la ventana queda abierta con los datos
       («Guardado. Si quieres, ponle una foto.»; `ContactSheet.jsx`, a propósito para la foto). Propuesta: la foto
       opcional dentro del mismo formulario; al guardar, se cierra y sale «Contacto guardado». **Hecho (28 nov 2026, A2
       del punto 84), en la rama `claude/dreamy-mendel-nnvhaw`.**
    2. **Crear un punto de transporte (M7-03):** el mapa arranca en Bogotá (`PlatformTransportPoints.jsx`,
       `DEFAULT_CENTER`; los mapas de puntos también parten de `BOGOTA`). Propuesta: arrancar en la ciudad escogida en
       el formulario (o la última usada), Barranquilla si no hay. **Hecho (28 nov 2026, B1 del punto 84).**
    3. **«Hora límite» del punto (M7-06):** hoy es solo informativa: la ven los coordinadores en su pantalla de
       Transporte («antes de las 6:30»), sale en la lista y el mapa de puntos del Admin y en el Excel para la empresa;
       no cierra ni avisa nada. El servidor también se la mandaba al encargado del punto, pero su pantalla no la
       mostraba (corregido: antes decía que salía en su celular; desde el 28 nov la ve, ver B2 del punto 84).
       Propuesta: un texto de ayuda en el formulario que lo diga; si se quiere, que a esa hora el Admin vea qué puntos
       siguen esperando carros. **El texto, hecho (28 nov 2026, B2 del punto 84).**
    4. **Recordatorio de notas del Visor (M1-19):** la nota con «¿Te lo recuerdo?» solo sale en «Para hoy» al abrir
       Mi libreta (solo con día, sin hora); no hay número en el menú ni aviso al celular. Propuesta: el número de lo de
       hoy y lo atrasado en «Mi libreta» del menú y, si se quiere, un aviso al celular en la mañana (como los de
       transporte). **El número, hecho (28 nov 2026, A3 del punto 84), en la rama `claude/dreamy-mendel-nnvhaw`;** el
       aviso al celular, **no** (29 nov 2026, el usuario: «no hagas eso del visor»): basta con el número en el menú.
    5. **Movimientos del Super Admin (M5-04):** el detalle de un día es una lista larga; los filtros (Todo, Cargas,
       Borrados, Digitación, Integraciones) están arriba del calendario. Propuesta: los filtros por tipo, con cuántos
       hay, dentro del detalle del día, y la lista con su propio desplazamiento (alto fijo en el computador). **Hecho (29 nov 2026, B4 del
       punto 84).**
    6. **Localidades por municipio (M7-07, por confirmar dónde):** el Mapa de planeación agrupa al alejar por
       localidad («Norte-Centro Histórico») y el filtro de localidad es una lista plana. Propuesta: un nivel más,
       municipio → localidades: al alejar, una burbuja por municipio; el filtro agrupado, con «Todo Barranquilla».
       **Hecho (29 nov 2026, B5 del punto 84; el usuario confirmó que era el Mapa de planeación).**
    Según el reparto del 23 nov (punto 69), son de la otra sesión (lo que no es seguridad); cualquiera de las dos puede
    tomarlas con «dale».

84. **Plan de trabajo entre las dos sesiones (28 nov 2026)** — (en la rama de esta sesión se llamó punto 82; la otra
    sesión lo nombra «el plan del punto 82 de la otra sesión») con «haz un plan de trabajo para que se repartan el
    trabajo y empiecen a trabajar, divídanse el trabajo». Lo pendiente son los puntos 79, 80 y 83, más lo que queda de
    seguridad. Se reparte por **zonas del código**, para que ninguna sesión toque los archivos de la otra.
    - **Sesión A, la de la rama `claude/dreamy-mendel-nnvhaw`** (pantallas de campo: coordinador y Visor):
      - **A1. El coordinador unificado en el celular (punto 79, maqueta https://claude.ai/artifact/VSStXKZEBYzdhNKk8KQMHB).**
        Mientras el usuario no diga otra cosa: pestañas abajo y el ayudante igual al coordinador. Por partes:
        1. Las piezas comunes: `Page` con las pestañas abajo, la tarjeta, la fila, la etiqueta de estado y el aviso.
        2. «Mis líderes» (`CoordinatorDashboard.jsx` y `Header.jsx`) sobre `Page` y esas piezas.
        3. Transporte (`CoordinatorTransport.jsx`) y Actividades (`FieldActivities.jsx`).
        4. El formulario de digitar (`PersonFormFields`, `AddressInput`, `NeighborhoodField`, `CityField`) y
           `ConfirmDialog` (botones en píldora y el rojo de EVE).
        5. QA (las pruebas del coordinador cambian de pantalla), revisión en el celular y entrega.
        **Hechas las cinco partes (28 nov 2026), en la rama `claude/dreamy-mendel-nnvhaw`** (lo hecho y lo medido, en
        el punto 79).
      - **A2. El contacto nuevo del Visor se cierra al guardar (punto 83, n.º 1; `ContactSheet.jsx`).** **Hecho (28 nov
        2026), en la rama `claude/dreamy-mendel-nnvhaw`:** la foto opcional en el mismo formulario; al guardar se cierra
        y la libreta dice «Contacto guardado, con su foto.» o «Contacto guardado.».
      - **A3. El recordatorio de notas del Visor (punto 83, n.º 4):** el número de lo de hoy en «Mi libreta» del menú.
        El aviso al celular, solo si el usuario lo pide. **Hecho (28 nov 2026), en la rama
        `claude/dreamy-mendel-nnvhaw`:** junto a «Mi libreta» sale cuántos recordatorios hay de hoy o atrasados (todos,
        no solo los 50 de «Para hoy»: `remindersDue` de `GET /notebook/today`); se pone al día al entrar, al cambiar una
        nota y cada 5 minutos. En el celular, el botón del menú lleva un punto rojo cuando hay algo pendiente (también
        para el Admin, con sus números de siempre).
      - **A es dueña de las piezas comunes** (`Page`, `Sheet`, `ConfirmDialog`, `ListControls`, `assignmentsUi`): si B
        necesita cambiar alguna, se lo deja anotado aquí.
    - **Sesión B, esta, la de la rama `claude/ecstatic-maxwell-ky0tyy`** (seguridad, transporte del Admin y del Super
      Admin, mapas y Movimientos):
      - **B1. El mapa de «Nuevo punto» arranca en la ciudad del punto, no en Bogotá** (punto 83, n.º 2;
        `PlatformTransportPoints.jsx`, `PlatformPointsMap.jsx`, `TransportPointsMap.jsx`). **Hecho (28 nov 2026):**
        - Un punto nuevo arranca con la ciudad que se está mirando en la lista; si no, la que más puntos tiene; si no
          hay ninguno, Barranquilla.
        - El mapa arranca en el centro de los puntos ya ubicados de esa ciudad (la mediana, la manda el servidor con
          la lista de ciudades: uno mal puesto no lo corre). Si no hay, en el centro conocido de la ciudad
          (Barranquilla, Soledad, Malambo, Puerto Colombia, Galapa y las capitales grandes); si la ciudad no se conoce,
          en Barranquilla. Nunca en Bogotá, salvo que el punto sea de Bogotá.
        - Mientras no se haya tocado el mapa, sigue a la ciudad que se escribe («Soledad», «Bogota D.C.», «B/QUILLA»:
          se reconoce como en el campo Ciudad). Con el punto puesto, ya no se mueve. Al editar uno ubicado, arranca en
          el punto.
        - «Ver en el mapa» del Super Admin y del Admin, cuando no hay puntos ubicados, arrancan en la ciudad del filtro
          o de la campaña, no en Bogotá.
        - En `utils/cityCenter.js` (con su prueba) y la consulta de ciudades de `transport-points.service.ts`.
          Medido: con 20 mil puntos de mentira la lista de ciudades tarda 12,8 ms en vez de 3,8 ms (la plataforma
          tendrá cientos).
      - **B2. Texto de ayuda para la «Hora límite» del punto** (punto 83, n.º 3; `TransportPointsTab.jsx`). **Hecho
        (28 nov 2026):** debajo del campo, «Hasta qué hora pueden llegar los líderes a buscar carro. La ven los
        coordinadores y sale en el Excel. Solo informa: no cierra nada.», enlazado al campo para los lectores de
        pantalla. **También en el celular del encargado** (con «sí, que el encargado también vea la hora límite»): en
        «Cómo va el punto», «Los líderes pueden llegar hasta las 6:30 a. m.» (`clockLabel` en `utils/transport.js`);
        el texto del Admin dice que la ve el encargado.
      - **B3. Los puestos que salen lejos (punto 80):** primero el texto de la ventana y «Ubicar con Google» con dos
        intentos, revisión antes de guardar y «Intentar otra vez ahora»; después el Mapa de planeación sin los de «Solo
        la calle» y la carga inicial. **La primera parte, hecha (28 nov 2026, con «dale, sigue con B3»):**
        - «Poner el puesto en el mapa»: lo naranja dice «donde lo dejó la carga inicial: solo por la calle, puede
          estar lejos» (antes decía que lo había puesto Google).
        - «Buscar con Google» (todos los puestos): pregunta primero por la dirección (con el barrio) y el municipio,
          sin el nombre; si no sale exacto, por el nombre. Como mucho 2 búsquedas por puesto. Solo guarda el que sale
          exacto **y en el municipio del puesto**: Google dice la ciudad y el municipio de lo que encontró y se
          compara con el del puesto («Cartagena» = «CARTAGENA DE INDIAS»; `transport/place-search.ts`, con su
          prueba). Sigue sin repetir en 30 días los que ya buscó.
        - «Preguntarle a Google» dentro de «Poner el puesto en el mapa»: ya, sin esperar los 30 días, y sin guardar
          nada solo. Si lo encuentra (exacto y en su municipio), el mapa va allá y lo marca en azul con «Revisa en el
          mapa que sea la entrada y toca Guardar el puesto»; al guardar queda a mano, solo para la campaña. Si no,
          dice en ámbar que no lo encontró exacto en ese municipio. Ruta nueva `POST
          /transport/walk/places/:key/locate`, solo el Admin y solo puestos de afiliados de su campaña; cuenta en lo
          gastado de Google del mes («Un puesto: …»). La ventana avisa que usa 1 o 2 búsquedas.
        - De paso: «1 puesto sin ubicar exacto» (decía «1 puestos»).
        - **Segunda parte, hecha (29 nov 2026, con «haz lo que sigue, sigue avanzando»):**
          - Mapa de planeación: los puestos que la carga inicial dejó «Solo la calle» ya no se pintan (podían salir
            a kilómetros, en un barrio que no es). Sus afiliados cuentan en «Puesto sin ubicar» (antes «Sin coords») y
            salen en «Sin ubicar › Su puesto no está en el mapa» con «· solo la calle» y «Se ponen en Transporte ›
            Puestos de votación». Tampoco salen entre los colegios sin afiliados. Puesto a mano o por Google, se
            pinta otra vez. Se quitaron el borde punteado y «aprox.» (ya no hay puestos aproximados en el mapa).
            En `map/map-rows.ts` (`placeDrawable`) y `map/map.service.ts`, con sus pruebas.
          - Carga inicial (`scripts/geocode-puestos.ts`): cuando OpenStreetMap solo encuentra la vía, se busca
            también el barrio que trae la dirección después del número («KR 2F #50D-27 CARRIZAL BLOQUE 1» →
            «CARRIZAL», `barrioHint` en `normalize-address.ts`) y la vía solo se acepta a 1,5 km o menos del barrio
            (`puesto-street.ts`); si queda más lejos, el puesto queda «no encontrado» y lo dice al correr. Sin barrio
            o si OpenStreetMap no lo encuentra, como antes. No se pudo correr aquí contra OpenStreetMap (la red no lo
            deja): queda probado con las funciones y pendiente de la próxima carga.
      - **B4. Movimientos del Super Admin:** filtros por tipo dentro del día y lista con su propio desplazamiento (punto
        83, n.º 5; `PlatformMovements.jsx`). **Hecho (29 nov 2026):** en el detalle del día, los botones de qué ver con
        cuántos hay de cada cosa («Todo · 6», «Cargas de Excel · 2», «Borrados · 2», «Uno por uno · 2»; solo los que
        tienen algo, más «Todo» y el escogido), que van igual que los de arriba del calendario (`dayCounts` en
        `utils/movements.js`, con su prueba). En el computador la lista del día baja sola dentro de su recuadro (alto
        de 60 % de la pantalla) sin mover la página; en el celular ya iba en su ventana.
      - **B5. Localidades agrupadas por municipio en el Mapa de planeación** (punto 83, n.º 6; el usuario confirmó
        que lo vio ahí, «2 si ahi»). **Hecho (29 nov 2026):**
        - Con puestos en más de un municipio, el filtro «Localidad» va agrupado por municipio: cada grupo empieza con
          «Todo Barranquilla», «Todo Soledad»… y sigue con sus localidades (`localityGroups` e `inLocality` en
          `utils/mapPlaces.js`; el valor `municipio:<nombre>` filtra todo el municipio). Con uno solo, la lista de
          siempre.
        - Al alejar el mapa por debajo del zoom 11, una burbuja por municipio con cuántos afiliados tiene
          (`groupByMunicipality` en `utils/mapEncoding.js`, la misma cuenta que las localidades); entre 11 y 13, por
          localidad, como antes. La leyenda dice «Vista por municipio. Acerca el mapa (o toca un municipio) para ver
          sus localidades.»
        - Al tocar la burbuja, el círculo o su nombre (antes el nombre no hacía nada, tampoco en las localidades), el
          mapa se acerca: el municipio a sus localidades y la localidad a sus puestos.
        - De paso: el nombre «LOCALIDAD NORTE…» salía «Rte…» (la limpieza se comía el «NO» de «NORTE» como si fuera
          «NO.»); con su prueba.
        - Medido con una copia de la base grande (287 mil afiliados) con sus 180 puestos ubicados en Barranquilla (5
          localidades), Soledad y Malambo (la base grande no tiene puestos ubicados, así que su mapa no dibuja nada):
          chequeo de escala del mapa igual que antes (computador 1,7 s, 11 KB, 1.397 elementos; celular 4× 2,6 s;
          sin el cambio 1,7 s y 2,8 s); en el celular 4×, «Todo Soledad» filtra en 0,4 s y tocar Barranquilla lleva a
          sus localidades en 2 s con la animación. El mapa no pide nada nuevo al servidor.
      - **B6. Seguridad:** los grupos que quedan de la pasada 1 (costos y que el servidor aguante) y la revisión rápida
        de lo que suba cualquiera de las dos antes de ir a main. **Primera vuelta hecha (29 nov 2026, con «Si dale»),
        en una copia local de la base grande; los tres arreglados en la rama con «continúa» (29 nov 2026), ver abajo**
        (`docs/seguridad/hallazgos.md`, n.º 61 a 63):
        - n.º 61: «Cruzar» con 287 mil afiliados deja el servidor sin atender a nadie unos 43 s (a los demás se les
          corta la conexión); tres a la vez, 2 min 27 s y 930 MB. La causa: el puesto de cada afiliado se busca
          armando otra vez el índice de todos los puestos (61 s con 180 puestos; armándolo una vez, 0,4 s). También
          pasa al prender el censo, al integrar y solo en la Edil después de cada carga. Propuesta: el índice una vez
          y un cruce a la vez por campaña.
        - n.º 62: «Comparar base externa» con un archivo de toda la campaña: la memoria del servidor de 181 MB a 1,4
          GB (dos a la vez, 2,3 GB). Propuesta: SQL directo con solo lo que se muestra, por partes, y una a la vez.
        - n.º 63: la nota de «Marcar para eliminar» sin tope: con 150 notas de 4 MB el servidor tarda 12 s en
          arrancar y llega a 3 GB. Propuesta: tope de 500 letras y copiar al espejo solo lo que falta, por partes.
        - Descartado: la búsqueda con palabras cortas (0,3 s; los demás esperan como mucho 31 ms).
        - **Segunda vuelta (29 nov 2026, con «sube a main y continúa»)**, en la misma copia:
          - n.º 64, por validar: un Excel de 300 mil filas y 20 columnas en Cargas › Afiliados (64 MB) tarda 43 s y usa
            unos 2,8 GB entre el servidor y el proceso que lee el Excel; no se cae y los demás esperan como mucho 2,2 s
            (casi siempre menos de 0,02 s). Depende de la memoria del servidor en Railway: con 4 GB o más aguanta. Anotado
            en `por-checar-al-montar.md`; si es menos, propuesta: tope de 150 mil filas por archivo.
          - Descartado: el respaldo de la noche (la campaña grande y dos chicas) sale en unos 10 s, 20,6 MB comprimido, y
            la memoria sube de 187 a 472 MB; los demás esperan como mucho 0,06 s.
          - Con esto queda terminada la pasada 1 de costos y aguante (área 8). **Corrección (29 nov 2026):** quedaban
            tres temas sin probar de esa lista (generar cuentas en bloque, los turnos de informes y descargas cuando la
            persona se va, y muchos intentos de entrar desde afuera).
        - **Tercera vuelta (29 nov 2026, con «sigue con el tema de seguridad»)**, en una copia de la base grande
          (borrada al final); lo que esperan los demás, medido desde otro proceso. Informe completo fuera del repositorio.
          **Esperan «dale» para arreglarse:**
          - n.º 65 (media, provisional): los informes con una parte de los coordinadores (hasta 100) se siguen armando
            aunque la persona se haya ido, y los turnos (2 para todo el servidor) no tienen tope de espera. Con 30
            abandonados, un informe chico de otra persona, de cualquier campaña, de 0,02 s a 17 s; la memoria de 150 a
            820 MB. Propuesta: no armar el de quien ya se fue (se revisa al llegarle el turno y entre partes), uno
            esperando por persona (el nuevo reemplaza al viejo) y un tope de cuántos esperan en total (con más, «Hay
            muchos informes armándose. Intenta en unos segundos.»).
          - n.º 66 (media, provisional): cualquiera en internet, sin cuenta, con muchos intentos de entrar a la vez con
            usuarios inventados, hace fila para revisar claves (unos 57 por segundo): con 150 a la vez, entrar tarda 3 s;
            con 600, 11 s. Los que ya están adentro no lo notan. El límite por conexión frena a una sola máquina, pero
            viene en «solo mirando» y no frena a muchas. Propuesta: con un usuario que no existe, esperar lo mismo que
            tarda revisar una clave sin hacer el cálculo (sigue sin delatar qué usuarios existen, n.º 17); prender
            `LOGIN_IP_LIMIT=on` al validar la dirección en Railway; y revisar al montar si se puede limitar delante de
            Railway (anotado en `por-checar-al-montar.md`).
          - Descartados: generar cuentas en bloque (dos Admin con 500 cada uno a la vez: 35 s cada uno y los demás
            esperan como mucho 0,2 s) y las descargas de Excel abandonadas (se cortan solas; la de otra persona, 2,3 s
            contra 2,0 s).
          - Observación (no de seguridad): si dos generan cuentas a la vez en la misma campaña, el segundo puede fallar
            con un error (eligieron el mismo usuario para dos personas). No deja nada a medias; hay que repetirlo.
            Propuesta: que, si choca, vuelva a elegir el usuario y lo intente otra vez.
        - **Arreglos de la tercera vuelta (29 nov 2026, con «dale, arregla los tres y súbelo a main»):**
          - n.º 65: `shared/turns.ts` reparte los turnos entre dueños (la campaña): el siguiente turno va a la siguiente
            campaña que espera, no al siguiente pedido; no arma el trabajo de quien ya se fue (`signal`, también si se fue
            antes de llegar al informe: con muchos a la vez, revisar la sesión toma su rato); y tiene tope de espera. Los
            informes acotados esperan como mucho 40 (10 por campaña, que alcanza para una pantalla que pide de a 100
            coordinadores en una campaña de 1.000); con más, 409 «Hay muchos informes armándose en este momento.
            Intenta de nuevo en unos segundos.», que la pantalla muestra tal cual. La pantalla cancela lo que pidió al
            salir (`useCoordinatorAffiliates`, No encontrados). Cambio sobre la propuesta: no «uno esperando por
            persona», porque la pantalla pide por partes a la vez y guarda lo de antes (cancelar el viejo rompería el
            informe). Medido en una copia de la base grande: después de 30 abandonados, el informe chico de otra
            persona de 17,2 s a 0,04 s y la memoria de 824 a ~330 MB; 30 que sí esperan: se arman 12 (el último a los
            10 s) y 18 reciben el aviso en menos de 1 s.
          - n.º 66: `auth/login-pace.ts`. Con un usuario que no existe se espera lo que suele tardar revisar una clave (la
            mediana de las últimas 50, con su fila), sin hacer el cálculo; y como así cada intento falso sale barato, se
            revisan como mucho 32 entradas a la vez (`LOGIN_AT_ONCE`) y las demás esperan en fila. Medido: entrar con la
            clave buena con 150 intentos falsos a la vez, de 2,9 s a 0,47 s; con 600, de 11 s a 1,4 s; los que ya están
            adentro, 19–34 ms (p95). Que no se note qué usuarios existen (n.º 17): 76 ms el que existe con la clave mala
            y 74 ms el que no.
          - Dos generando cuentas a la vez (de campo y de equipo, en bloque o sueltas): primero las claves (lo que
            tarda) y el usuario justo antes de guardar; si otro lo tomó en ese instante (aquí o en otra campaña) o le
            hizo cuenta a la misma persona, se vuelve a mirar y a elegir, hasta 3 veces; después, 409 «Otra persona
            estaba creando cuentas al mismo tiempo… Vuelve a intentarlo.». Medido: dos Admin con 500 cada uno a la vez,
            los dos guardan (antes, el segundo, error 500). QA nueva `[cre-a-la-vez]` (sin el arreglo, 500).
        - **Arreglos (29 nov 2026):**
          - n.º 61: el índice de los puestos se arma una sola vez por catálogo (`voting-places/place-match.ts`,
            guardado por catálogo y rehecho si crece) y hay un cruce a la vez por campaña (`CensusService`: el segundo
            recibe 409 «Ya se está cruzando el censo de esta campaña. Espera a que termine y vuelve a mirar el
            resultado.»; vale para el Admin, el Super Admin y la Edil). El cruce solo de la Edil, si encuentra otro,
            espera a que termine y vuelve a cruzar (`auto-cross.service.ts`). En la copia grande: un «Cruzar» de 57 s
            a 14 s, y los demás esperan como mucho 0,7 s (antes 43 s, con la conexión cortada); tres a la vez, uno
            cruza (12 s) y los otros dos reciben el aviso enseguida.
          - n.º 62: «Comparar base externa» trae solo lo que muestra la pantalla, con SQL directo y por partes, y hace
            una comparación a la vez (`Turns`, el mismo turno de los informes; con tres esperando, la siguiente recibe
            409 «Hay otras comparaciones esperando su turno. Intenta de nuevo en unos minutos.»). En la copia grande
            (287 mil cédulas de la campaña más 100 mil de afuera): de 22,8 s y 1,4 GB a 6,3 s y 441 MB; dos a la vez,
            de 39 s y 2,3 GB a 9,4 s y 680 MB; los demás esperan como mucho 0,2 s.
          - n.º 63: la explicación de «Marcar para eliminar» con tope de 500 letras en la pantalla (el campo no deja
            escribir más y desde las 400 muestra «N de 500 letras») y en el servidor («La explicación puede tener hasta
            500 letras (tiene N).»). Al arrancar, el espejo de las marcas se arma con una sola consulta dentro de la
            base y solo escribe lo que falta o cambió. En la copia grande con 150 notas de 4 MB: el arranque de 12 s y
            3 GB a 2 s y 182 MB. Las notas largas que ya existieran no se recortan (no debería haber ninguna).
    - **Orden:**
      - Tanda 1: A1 (partes 1 y 2) y A2 en paralelo con B1, B2 y B3 (texto y «Ubicar con Google»).
      - Tanda 2: A1 (partes 3 a 5) y A3 en paralelo con B4, B3 (mapa y carga inicial) y B5.
      - Después, B6.
    - **Reglas para no pisarse:**
      - Cada una en su rama.
      - Al empezar cada tarea y antes de subir a main: `git fetch origin main` y unir main.
      - En este archivo, cada una agrega sus puntos al final sin reescribir los de la otra. Si al unir main el número
        ya está usado, renumera el suyo.
      - A main solo con «súbelo a main», con la QA completa y el chequeo de escala. La que sube de segunda trae main y
        corre la QA otra vez.
      - Al terminar cada tarea, marcar sus casos en la hoja de casos de prueba (punto 78).
    - **Seguridad, pasada 2 (29 nov 2026):** con «avanza en la seguridad mejor» y «sí, dale» (unos 60 revisores), la
      sesión de `claude/dreamy-mendel-nnvhaw` hace la pasada 2 de la fase 4 (la `run-4`, desde cero). Paso 0 hecho: las
      pruebas locales de la pasada 1 contra el código de hoy (los arreglos n.º 28 a 52 se sostienen; ver
      `docs/seguridad/hallazgos.md`). La auditoría no arregla: lo que encuentre se explica con su propuesta. Lo que
      quede de la pasada 1 en B6 (costos y que el servidor aguante) lo revisa también esta pasada; B6 sigue con sus
      arreglos, si los tiene en curso, y la revisión rápida de lo que suba.
    - **Nota para la otra sesión (29 nov 2026):** dos pruebas de la libreta (`qa/escribe/e2e/44-libreta-visor.spec.mjs`)
      fallan según la hora: `[lib-anotar]` entre las 11 p. m. y la medianoche de Colombia (la reunión nueva arranca
      «en una hora» y cae mañana, y la prueba la espera de hoy) y `[lib-agregar]` entre la medianoche y la 1 a. m. (la
      crea «hace una hora» y la busca en «Hoy»). Propuesta: crearlas a una hora fija de hoy (el mediodía, o la hora
      de ahora si ya pasó). De paso, un detalle real pero raro: si se pasa lista en una reunión que es de mañana, la
      ficha dice «1 de 1, fue 100 %» y la tira de reuniones sale vacía («Las últimas 0»): la tira solo trae las de
      hasta hoy y la próxima solo si nadie ha llegado (`notebook.service.ts`, `personSummary`). No se tocó: es su zona.
    - **Lo que le toca al usuario:**
      - Confirmar dónde vio lo de las localidades (B5). **Confirmado (29 nov 2026):** en el Mapa de planeación, el
        filtro «Localidad» (ver punto 83, n.º 6).
      - Decir si quiere el aviso al celular para las notas (A3). **Dijo que no (29 nov 2026).**
      - Compartir las maquetas y la hoja con la otra sesión, si usa otra cuenta.
      - Ver en Vercel los encabezados después de desplegar.

85. **Presupuesto de la oficina de sistemas (campaña 2027)** — **En armado (30 nov 2026)**, con el usuario; no toca la app.
    El usuario mandó tres Excel (no están en el repositorio): el inventario de la oficina (corte 20 nov 2026), la caja menor
    de la campaña pasada y la lista de necesidades de la campaña pasada. Pidió analizarlos, decir cuánto se gastó en
    digitación en promedio y armar juntos el Excel final «Presupuesto oficina de sistemas» para presentar.
    - **Digitación en la campaña pasada** (solo lo que pasó por la caja menor, del 23 sep 2025 al 23 feb 2026):
      $13,0 millones en 176 pagos, 15 personas (5 hicieron el 86 %). Por mes: octubre $1,59 M, noviembre $2,79 M,
      diciembre $2,01 M, enero $5,66 M (turnos de día y noche antes de las elecciones). **Promedio: ~$2,6 M al mes** en los
      5 meses, ~$3,0 M en los 4 meses completos. El día se pagaba a $55.000 (a veces $50–60 mil) y el día y noche a
      $100–110 mil. Aparte, la comida del equipo: $3,41 M, casi toda en enero y febrero.
    - **El resto de la caja menor:** $43,2 M de salidas de $43,75 M de fondos. De eso, $11,25 M fueron préstamos y pagos a
      personas que no son gastos de la oficina; lo de la oficina fue ~$31,9 M (~$6,4 M al mes con la digitación). Equipos
      $3,85 M (un portátil de $1.999.030), papelería y cafetería $3,65 M, el software de la campaña $600 mil al mes,
      apoyo de oficina por días $2,29 M, impresoras $1,01 M ($150 mil por impresora y 13.080 páginas a $20), aseo $50 mil
      el día ($1,0 M) y el botellón de agua a $18 mil.
    - **Inventario de hoy:** 18 cosas (1 monitor, 2 UPS, 5 teclados y papelería); la columna «Necesitamos» está vacía.
      No hay computadores, mouse, impresoras, USB ni disco.
    - **Lo que pidió el usuario para esta campaña** (10 meses): 3 portátiles de ~$2 M; 6 USB; alquiler de impresora a
      $150 mil y páginas a $25; una persona de tiempo completo los 10 meses (un mínimo o un OPS de $2,8 M); EVE a $4 M
      ($1 M para los servidores y $3 M para el soporte de EVE, entre el usuario y su socio, que garantiza que funcione los 10
      meses); 6 puestos de trabajo (los resuelve el socio); una estantería; un disco duro de 1 TB si el socio no lo tiene.
    - **Preguntas abiertas** (30 nov 2026): si los $4 M son al mes; si se incluye la digitación y con cuántas personas;
      cuántas impresoras y páginas; OPS o nómina; si los puestos y la estantería llevan precio; si se incluye lo mensual de
      la oficina (agua, aseo, cafetería, papelería, comida, internet) e imprevistos; si los 10 meses son enero a octubre de
      2027.
    - **Respuestas del usuario (30 nov 2026):** EVE $4 M al mes; en los $1 M de servidores dejar claro que es un caso
      extremo, que se piensa gastar ~$600 mil al mes en promedio y que lo que sobre se devuelve al final; dos impresoras,
      ~$300 mil al mes de alquiler; la persona por OPS ($2,8 M); los puestos de trabajo «por definir», los pone la campaña,
      sin nombres; estantería ~$400 mil; digitación = pagos + comida de los digitadores (promedio); 6 mouse a $27 mil; sin
      aseo, tinto ni internet (la oficina ya tiene); 10 % de imprevistos; enero a octubre de 2027.
    - **Páginas y resmas de la campaña pasada:** un solo pago de páginas en la caja menor (13.080 a $20, 12 nov 2025):
      ~2.616 al mes en 5 meses. Resmas: lo seguro ~$182 mil (5 oficio por $151.469 y 1 carta por $30.400) y una compra de
      $285.900 en enero que mezcla una caja de resmas con café.
    - **Borrador 1 del Excel (30 nov 2026, «Presupuesto-oficina-sistemas-2027.xlsx», entregado, no está en el
      repositorio):** hojas «Presupuesto», «Mes a mes» y «Campaña pasada», con fórmulas. Compras $7,01 M (3 portátiles,
      6 mouse, 6 USB a ~$25 mil, disco de 1 TB $300 mil pendiente, estantería $400 mil, puestos por definir); cada mes
      $10,63 M (EVE $4 M, OPS $2,8 M, impresoras $300 mil, páginas ~$65 mil, 6 resmas ~$182 mil, digitación $3,28 M);
      $113,3 M en los 10 meses con las compras; imprevistos 10 % $11,33 M; **total $124,6 M** (~$12,5 M al mes; enero
      ~$19,4 M por las compras). Las resmas las agregó Claude a partir de las páginas: el usuario decide si se quedan.
    - **Comparación con la campaña pasada — Propuesta (1 dic 2026)**, para la reunión con el jefe (idea del papá del
      usuario: «este año debería salir más barato»). El usuario calcula que en digitadores se ahorra por lo menos un 50 %
      con EVE y que la digitación no va todos los meses. El año pasado hubo además una persona a $2 M y otra por OPS,
      pagadas por fuera de la caja menor. Propuesta de Claude:
      - Comparar por mes y por afiliado, no el total (aquella duró ~5 meses y esta 10). Solo lo de sistemas en los dos
        lados (sin aseo, tinto, eventos ni préstamos). Las compras van aparte, como inversión que queda.
      - Tres columnas: campaña pasada (lo real), esta campaña sin EVE (hecha como el año pasado) y esta con EVE; lo que
        ahorra EVE es la diferencia entre las dos últimas.
      - Lo que baja con EVE: digitación (registran los líderes y coordinadores desde el celular; cruce con el censo y
        repetidos), la comida de las noches de digitación, el software de la campaña ($600 mil al mes), la impresión y
        el papel, el envío de planillas por domicilio. Lo que no es plata va en notas (el jefe ve todo al día, transporte
        del día D, llamadas de verificación, respaldos).
      - Digitación por meses: casi nada de enero a mayo y, de junio a octubre, la curva del año pasado a la mitad.
      - Preguntas: sueldo y meses del OPS y de la persona de $2 M y qué hacían; afiliados registrados el año pasado; en qué
        meses habrá digitación; si se bajan las páginas; si sirven las tres columnas.
    - **Respuestas y borrador 2 (1 dic 2026).** El usuario prefirió mostrar solo lo que ahorra EVE («pon lo que creo que se
      puede ahorrar con EVE… 50 % de digitación»), no las tres columnas. Datos: las dos personas del año pasado se pagaban
      aparte (el valor del OPS no se sabe); ~100.000 afiliados el año pasado y ~80.000 esperados en esta (EVE hecho para
      300.000 para no fallar); no se sabe en qué meses habrá digitación; «siempre se imprime bastante» (la impresión no
      baja); pedagogía y transporte también ahorran, pero son de otras áreas. Cambios en el Excel
      («Presupuesto-oficina-sistemas-2027-v2.xlsx», entregado, no está en el repositorio):
      - La digitación deja de ser un gasto de cada mes: es una **bolsa para toda la campaña** = afiliados esperados ×
        costo por afiliado de la campaña pasada ($164: $13,0 M de pagos + $3,41 M de comida ÷ 100.000) × 50 % por EVE =
        **$6,56 M** (antes $32,8 M: aquel promedio al mes por 10 meses equivalía a digitar ~200.000).
      - Hoja nueva «Ahorro con EVE»: sin EVE $13,13 M, con EVE $6,56 M, **ahorro $6,56 M** ($164 → $82 por afiliado), con
        las otras ventajas en notas (pedagogía y transporte, de otras áreas; información al día; repetidos y censo; respaldos).
      - **Total nuevo: $95,76 M** con 10 % de imprevistos (antes $124,6 M); cada mes $7,35 M más imprevistos; enero
        ~$15,8 M por las compras.
      - Ojo que se le dijo al usuario: comparado con la campaña pasada en total o por mes, esta no sale más barata (10
        meses contra 5, EVE a $4 M contra el software de $600 mil, y el OPS); el ahorro que se puede mostrar es el de la
        digitación.
    - **Borrador 3 (1 dic 2026, «me gustó más este Excel, súbele un poquito… en promedio al mes ~9,8»):** se presupuestan
      100.000 afiliados, los mismos de la campaña pasada (se esperan ~80.000; EVE aguanta 300.000). Bolsa de digitación
      $8,21 M; ahorro con EVE $8,21 M; imprevistos $8,87 M; **total $97,56 M, promedio $9,76 M al mes**
      («Presupuesto-oficina-sistemas-2027-v3.xlsx», entregado, no está en el repositorio). Antes se le explicó que los
      imprevistos (10 % sobre todo) son ~$735 mil al mes y casi todo sale del 10 % sobre EVE y el OPS.

86. **Campos obligatorios al digitar (coordinador y digitador)** — **Hecho, en main (1 dic 2026)**, con «dale hazlo» sobre la
    maqueta y dos ajustes (ver abajo). Propuesta (1 dic 2026), por una pregunta del usuario («¿tengo la
    opción de poner campos obligatorios en la digitación del coordinador?»). Hoy no existe: lo único que se prende o se apaga
    es «Foto obligatoria para digitar» (Cargas › Digitadores › Coordinadores), que pide la foto del coordinador y la de cada
    líder, no la del afiliado. Para guardar a un afiliado solo se exigen cédula, nombres y apellidos; lo demás (dirección,
    barrio, ciudad, celular, teléfono fijo, email, sexo, fecha de nacimiento y la foto del afiliado) es opcional, y si se
    escribe se revisa (dirección completa, celular bien escrito, ciudad de la lista; `personProblem` en
    `frontend-eve/src/utils/personForm.js`). Propuesta: en el mismo lugar, «Campos obligatorios al digitar», un interruptor
    por campo; la pantalla no deja guardar sin ellos (también sin señal) y lo guardado antes no se toca. Preguntas: qué
    campos; si aplica solo al coordinador y su ayudante o también a digitadores y líderes; si el servidor también rechaza o
    solo la pantalla (como la foto, para no perder lo digitado sin señal). Pendiente del «dale».
    - **Ajuste (1 dic 2026, usuario):** sin aviso al coordinador cuando cambia la regla («es innecesario»); también para
      los digitadores de la oficina, «en caso dado». Propuesta ajustada: una tarjeta «Campos obligatorios al digitar
      afiliados» en Cargas › Digitadores › Equipo con dos columnas, Coordinadores (incluye a su ayudante) y Digitadores, cada
      una con sus interruptores. Los campos que tienen hoy los dos formularios de afiliados: dirección, barrio, ciudad,
      celular y foto del afiliado (teléfono fijo, email, sexo y fecha de nacimiento no salen ahí). Solo afiliados; las cargas
      por Excel no cambian. Pendiente: qué campos y el «dale».
    - **Maqueta (1 dic 2026, «muéstrame las maquetas»):** https://claude.ai/artifact/HiNdYVnnXGT86ANQg72CES (privada).
      Cuatro pantallas: el Admin con la tarjeta y sus interruptores (se pueden tocar; al cambiar uno sale el aviso verde
      «Listo: desde ahora…», como hoy con la foto obligatoria, sin ventana de confirmar); el coordinador en el celular con
      «Barrio *» y «Celular *»; lo que ve al tocar «Guardar» sin ellos («Falta el barrio», «Falta el celular» y «Para guardar
      falta: barrio y celular.»); y el digitador en el computador, al que solo se le pide el celular.
    - **Aprobado (1 dic 2026):** «ok, me gusta, pero le pones ahí que se pueda cerrar eso como que no estorbe, así como el modo
      discreto que se desliza, como esto es delicado, para poder entrar que pida el código de seguridad, dale hazlo».
    - **Hecho (1 dic 2026):**
      - **Admin** (Cargas › Digitadores › Equipo, `RequiredFieldsCard.jsx`): plegada en una línea como el modo discreto
        («Campos obligatorios al digitar afiliados · Coordinadores: barrio · Digitadores: celular», con «Cambiar ▾»). «Cambiar»
        pide el código de seguridad en la ventana de la app («Es delicado…»); con el código malo dice por qué y no abre. Abierta:
        la tabla con un interruptor por campo y por grupo (la columna de coordinadores solo si la campaña los tiene); cada
        cambio se guarda solo, con el mismo código, y sale el aviso verde («Listo: desde ahora, los digitadores no pueden
        guardar un afiliado sin celular.»). «Cerrar ▴» la pliega y olvida el código. Sin aviso al coordinador.
      - **Servidor:** columna `requiredAffiliateFields` (jsonb) en la configuración de cada campaña; rutas solo del Admin:
        `GET /digitizers/required-fields`, `POST /digitizers/required-fields/open` (solo revisa el código, con su contador de
        intentos) y `PATCH /digitizers/required-fields` (con el código y en el Historial: «Cambió los campos obligatorios al
        digitar afiliados», antes y ahora). Reglas en `backend-eve/src/digitizers/required-fields.rules.ts`. La lista llega en
        lo que lee el coordinador (también su ayudante) y el digitador (`requiredFields`), que ya se guardaba para trabajar sin
        señal. El servidor no rechaza afiliados por esto, a propósito (como la foto obligatoria).
      - **Formularios** (coordinador y planilla de afiliados del digitador, `utils/requiredFields.js`): el campo pedido lleva
        «*»; al tocar «Guardar y seguir» sin él no se guarda: borde rojo y «Falta el barrio» debajo, «Para guardar falta:
        barrio.» encima del botón y el cursor en el primero que falta; al llenarlo se quita. Igual sin señal. La foto pedida
        dice «Foto *» y «Falta la foto» (sin señal la foto sigue sin poder guardarse, como siempre). Solo afiliados: las
        correcciones, los líderes y coordinadores que digita la oficina y las cargas por Excel siguen como antes.
      - **De paso (lo encontró la QA nueva):** la lista de sugerencias del barrio y de la ciudad empujaba hacia abajo lo que
        sigue; al tocar «Guardar» se cerraba, todo subía y el clic caía en otro lado (había que tocar dos veces, sobre todo en
        computador). Ahora la lista flota encima (`NeighborhoodField.jsx`, `CityField.jsx`) y el primer clic guarda.
      - **Pruebas:** servidor 9 nuevas (reglas, guardar y leer, Historial) y el retrato de permisos con las 3 rutas; pantallas
        7 nuevas (`utils/requiredFields.test.jsx`); QA que escribe `[dig-obligatorios]` (`qa/escribe/e2e/84-campos-obligatorios.spec.mjs`,
        en una campaña nueva de la copia, sin capturas por el código). Revisado en el navegador en computador y celular (copia
        aparte, borrada). No hay pantalla ni lista «de todos» nueva: no aplica medir con la base grande.
      - **Subido a main (1 dic 2026, «súbelo a main»)**, main no había avanzado (`b818f86`). QA que mira: 5.759 bien, 0
        fallaron, 22 saltadas. QA que escribe: la primera vuelta, 211 bien y 1 falló (`[act-una]`: la prueba cerraba la
        actividad apenas se veía «3 de 3» y a veces el cierre le ganaba a la entrega que todavía subía con su foto; arreglada:
        ahora espera a que la entrega llegue al servidor, 3 vueltas bien); la segunda, 213 bien y 1 falló una sola vez
        (`[adm2-pantallas]`, activar la verificación en dos pasos del Admin: no se pudo repetir, sola pasó 2 de 2 y no toca nada
        de este cambio); la tercera, completa, **214 bien, 0 fallaron**. Chequeo de escala con la base grande: 90 revisadas,
        0 en falla, 6 con aviso (los de siempre). Revisión rápida de seguridad: sin hallazgos (`docs/seguridad/hallazgos.md`).

87. **Actividad para coordinadores y «Qué ve cada pedagogo» más fácil** — **Hecho y en main (3 dic 2026)**, con «dale
    hazlo así» y «súbelo a main». Propuesta del 3 dic 2026, con el usuario. Pidió:
    una actividad para coordinadores (no una reunión: «la B no es tan necesaria y ya llena mucho la app»), que la pueda
    hacer un pedagogo de líderes si el Admin quiere, sin roles nuevos («ya son muchos»), y que el coordinador, desde su
    usuario, pueda subir su foto si el Admin lo habilita; además, en Pedagogía › Asignaciones › «Qué ve cada pedagogo en
    su celular», que por defecto sea «Solo Visitas» (hoy, sin tocar, queda «Visitas y Actividades») y que sea más fácil
    cambiar a muchos a la vez. Propuesta de Claude:
    - **Dentro de Actividades**, al crear una: «¿A quién va?» Líderes (como hoy) o **Coordinadores** (todos o unos).
      Para coordinadores, «¿Quién la registra?» (una o varias): el pedagogo de líderes que tenga asignado a ese
      coordinador (en su pestaña «Actividades», con sus coordinadores); el mismo coordinador desde su usuario («Para ti:
      … · Subir mi foto», arriba en su pestaña); y el Admin siempre, desde la pantalla de la actividad («Registrar» junto
      a cada coordinador, por ejemplo si lo recogen en la oficina). Mismas reglas de hoy: foto obligatoria, una vez por
      coordinador (el primero cuenta; a los demás «Ya la registró …»), corregir mientras esté abierta, el Admin borra con
      motivo (Historial), al cerrarla sale de los celulares, Excel, en la ficha del coordinador «Recibió …» con su foto, y
      sin señal.
    - **«Qué ve cada pedagogo»:** «Solo Visitas» por defecto; casillas para escoger varios (o todos) y cambiarlos de una
      vez; el conteo arriba; y al crear una actividad que hacen los pedagogos, si ninguno ve Actividades, el aviso con
      «Prendérselas a todos» ahí mismo.
    - Preguntas: si «su foto» es la de la entrega (él con lo que recibió) y no la de su perfil; si los pedagogos de hoy
      que nunca se tocaron pasan también a «Solo Visitas»; y la maqueta antes de programar.
    - **Respuestas (3 dic 2026):** «1. correcto» (la foto de la entrega), «2. sí» (los de hoy sin tocar también a «Solo
      Visitas»), «3. sí» (maqueta), con un ajuste importante: quién registra la actividad de coordinadores **no depende de
      Pedagogía › Asignaciones** («esto es totalmente independiente»). Ejemplo del usuario: una pedagoga tiene asignado un
      coordinador para revisar sus líderes, pero otro coordinador vive cerca de ella: el Admin quiere que ella registre la
      actividad de ese otro, solo esa. Propuesta ajustada: en cada actividad para coordinadores, **«Repartir»**: el Admin
      escoge, coordinador por coordinador o varios a la vez, quién se la registra (el mismo coordinador o una pedagoga
      cualquiera), sin tocar las asignaciones de Pedagogía; opcional, «Traer lo de Pedagogía › Asignaciones» para llenar
      de una vez y ajustar. A la pedagoga a la que se le reparte, la actividad le sale aunque tenga «Solo Visitas» (se la
      dio el Admin a ella). Las actividades para líderes siguen como hoy. Siguiente paso: la maqueta.
    - **Sin rol nuevo (3 dic 2026):** el usuario preguntó si convenía un rol para esto; Claude recomendó que no (un
      pedagogo de líderes con «Solo Actividades» ya hace de «encargado de actividades»: no ve las visitas, solo lo que se
      le reparta; un rol nuevo suma permisos, Credenciales, informes, pruebas y seguridad). Respuesta: «si dale, sin rol
      nuevo, hazme la maqueta».
    - **Maqueta (3 dic 2026):** https://claude.ai/artifact/QwcMmQdxMurp9PDgCChPhh (nombres inventados). Siete pantallas:
      (1) Admin «Nueva actividad» con «¿A quién va? A los líderes | A los coordinadores»; para coordinadores, «¿A qué
      coordinadores?» (todos o unos, por grupo o uno por uno) y «¿Quién la registra?» con la casilla «Cada coordinador,
      desde su usuario» y el aviso de que al crearla se reparte; para líderes, el aviso «Ningún pedagogo ve "Actividades"…»
      con «Prendérselas a los N»; botón «Crear y repartir». (2) La actividad: tarjetas Registradas / Faltan / Ellos mismos
      / Pedagogas / En la oficina, y «Repartir: quién se la registra a cada coordinador»: buscador, grupo, filtros (Todos,
      Sin pedagoga, Faltan, Registradas), casillas con la barra «N escogidos · Que se la registre: [pedagoga] · Aplicar»,
      una lista de pedagogas por fila (o «Ninguna»), «Registrar» y «Ver foto», «Traer lo de Pedagogía › Asignaciones», de
      50 en 50. (3) Pedagogía › Asignaciones › «Qué ve cada pedagogo»: el conteo por vista como filtros, casillas y la
      barra «Que vean: [vista] · Cambiar», la columna «Le repartiste» y la nota de «Solo Actividades» para quien solo
      registra. (4) Coordinador, pestaña Actividades: «Para ti» arriba con «Subir mi foto» y, debajo, «Para tus líderes»
      como hoy. (5) «Subir mi foto»: foto obligatoria (tomar o de la galería), nota opcional, se puede cambiar mientras esté
      abierta, sin señal se sube sola. (6) Coordinador cuando ya la registró otro: «Ya la registró Sandra Molina
      (pedagoga) el 2 dic…» con la foto y «Si algo no está bien, avísale a la oficina». (7) Pedagoga con «Solo Visitas»:
      le sale «Actividades» con «Coordinadores que te tocan» (Registrar, «La registraste tú · Cambiar foto», «La registró
      ella misma»). Siguiente paso: que el usuario la revise; se programa con su «dale».
    - **Hecho (3 dic 2026, en la rama)**, con «dale hazlo así», como la maqueta. Servidor: `activities.target`
      ('leaders' | 'coordinators', no cambia después de creada); las de coordinadores usan las mismas entregas
      (`activity_deliveries`, con el coordinador en el lugar del líder; una por coordinador, la misma foto, corregir,
      borrar con motivo, ficha y Excel) y una tabla nueva de cada campaña, `activity_handouts` (actividad, coordinador,
      pedagoga), que no toca Pedagogía › Asignaciones. Quien registra: el coordinador mismo (si «Cada coordinador,
      desde su usuario»), la pedagoga repartida (aunque tenga «Solo Visitas»; el servidor revisa el reparto en cada
      paso) o el Admin desde la oficina (`deliveredByRole 'admin'`; entrando como soporte dice «Soporte de EVE»).
      Rutas nuevas, solo el Admin escribe: `GET|PATCH /activities/:id/handout` (la lista la ven también el Supervisor
      y el Visor), `POST …/handout/from-pedagogy` (solo a los que no tienen pedagoga; si en Pedagogía tiene varias, la
      primera que se le asignó), `GET …/office-ticket` y `POST …/office-deliveries`, y `PATCH /activities/pedagogos/views`
      (varios a la vez, en el Historial). «Solo Visitas» por defecto: `users.fieldTabs` vacío ahora es «Solo Visitas» y
      «Visitas y Actividades» se guarda como `'both'` (los que alguien había puesto en «Visitas y Actividades» antes de
      esto también quedan en «Solo Visitas»: aún no hay datos reales). Pantallas: «¿A quién va?» al crear; para líderes
      que entregan los pedagogos, el aviso «Ningún pedagogo ve "Actividades"…» con «Prendérselas a los N»; la actividad
      para coordinadores con las tarjetas (Registradas, Faltan, Ellos mismos, Pedagogos, En la oficina) y «Repartir»
      (en columnas en el computador; «Que se la registre:» empieza sin escoger para que un clic sin mirar no le quite
      la pedagoga a nadie); en el celular «Para ti · Subir mi foto» y «Ya la registró …», y a la pedagoga sus
      coordinadores con «Registrar»; la ficha del coordinador con «Registrada»; «Qué ve cada pedagogo» con el conteo
      como filtro, casillas, «Que vean: … · Cambiar» y la columna «Le repartiste». ADR 0016 con la sección del punto 87.
      - Pruebas: servidor 1.389 (nuevas de reglas y del registro de coordinadores, pedagoga y oficina), pantallas 922;
        lint y compilación bien. QA nueva `[act-coordinadores]`, `[act-repartir]` y `[act-vistas]`
        (`qa/escribe/e2e/87-actividad-coordinadores.spec.mjs`: API, computador y celular) y las 64 y 65 con la vista
        nueva. QA completa: la que mira 5.793 bien (0 fallaron, 22 saltadas); la que escribe 217 bien, 0 fallaron.
        Revisión rápida de seguridad: sin hallazgos (`docs/seguridad/hallazgos.md`). Revisado en el navegador en
        computador y celular (Admin, coordinador, pedagoga).
      - Medido con la base grande (266.500 afiliados, 300 coordinadores; `qa/escala/actividades-base.sql` trae ahora
        el «KIT DE CAMPAÑA» para los 300, 180 registrados y 150 repartidos): «Repartir» abre en 1,0 s en computador y
        2,1 s en el celular 4× (1.453 elementos), la primera página 56 ms y 42 KB con las fotos; la actividad 1,1 s / 1,7 s;
        Pedagogía de Líderes 1,9 s / 2,6 s; la ficha del coordinador 1,3 s; el coordinador con «Para ti» 1,8 s y la
        pedagoga con «Solo Visitas» 1,5 s en el celular 4×. Repartir a los 300 de una vez 21 ms, quitarles la pedagoga
        10 ms, «Traer lo de Pedagogía» 12 ms, el Excel del kit 65 ms y 12 KB; mientras tanto otro usuario no esperó más
        de 32 ms. Chequeo de escala de esas 13 pantallas: 0 en falla, 0 con aviso (las tres nuevas entran a
        `qa/escala/pantallas.mjs`).
      - **Subido a main (3 dic 2026)** con «súbelo a main» (main no había avanzado). Chequeo de escala completo con la
        base grande: 95 revisadas, 0 en falla, 7 con aviso: los de siempre (Consolidado y Cumpleaños y edades en
        computador y celular, Gráficas en el celular y Configuración por sus elementos) y Gráficas en el computador, que
        quedó justo en el límite de «pegada» (1,0 s); nada de esta entrega toca esas pantallas.

88. **Cuentas nuevas, el vigía en producción y las pruebas de carga** — **Pruebas terminadas el 7 dic 2026** (empezó el
    5 dic); falta quitar «carga», que el usuario borre el token de Railway y decidir las recomendaciones. Con el usuario y el
    Claude de Chrome (él configura Railway, Amazon y Vercel; los valores de las claves los pone el usuario a mano).
    - **Dónde quedó todo** (sin claves): el código en el repositorio nuevo `especialproyecto0-cmyk/proyecto-especial`
      (main en `9affb9f`, el mismo del punto 87); Railway Pro, proyecto `fabulous-renewal`, ambiente production, con
      `Postgres`, el servidor `proyecto-especial` y `vigia`; las pantallas en la cuenta nueva de Vercel; fotos y
      respaldos en la cuenta nueva de Amazon (us-east-2). El servidor viejo sigue andando sobre la misma base hasta el
      cambio de dirección; después se detiene (sin borrarlo) y se guarda una semana.
    - **El vigía en producción (5 dic 2026):** servicio `vigia` (carpeta `vigia`, Watch Paths `/vigia/**`, sin
      dominio), rol `vigia` con `pg_monitor` y avisos al tema de ntfy de producción. Primera revisión toda bien: los
      campos de la API de Railway, que nunca se habían probado (ADR 0019), sirven; CPU y memoria iguales a Railway ›
      Metrics; servidor 140 ms y pantallas 51 ms; 5 de 497 conexiones. Llegó «👀 Vigía encendido» al celular
      (confirmado por el usuario).
    - **El disco se quedaba corto:** el vigía decía 363 MB y Railway › Metrics 891,62 MB (de 10 GB): habría avisado
      tarde. Usaba el tamaño del volumen (`currentSizeMB`); ahora pide también el de la gráfica (`DISK_USAGE_GB`, por
      servicio, como lo hace el CLI de Railway, que también lo prefiere) y usa el mayor. Si esa consulta falla, sigue
      con el del volumen y avisa a las 30 revisiones. El registro dice los dos números («Disco de la base: lo dice
      Railway (gráfica … ; volumen … ; se usa el mayor)»). Con «hagámoslo» (5 dic 2026), en la rama: pruebas del
      vigía 31 bien. Falta verlo en Railway (el servicio `vigia` desplegando la rama) y subirlo a main.
    - **Prueba de aviso** con `DISCO_AVISO=1`: llega «⚠ Aviso … Disco de Postgres». Al quitarla no llega «Normal otra
      vez» (cambiar una variable reinicia el vigía y olvida lo avisado); eso se prueba con la carga y el simulacro.
    - **Límites de Railway:** el servidor tenía 40 vCPU / 9 GB de límite y la base 24 vCPU / 24 GB; así la alarma de
      CPU (80 % del límite) nunca llega. El usuario: «usemos solo 2vCPU y 2GB de ram». Recomendación de Claude: 2 vCPU
      en los dos, sí; memoria 4 GB en los dos, no 2: un Excel de 300 mil filas en Cargas usa ~2,8 GB (hallazgo
      n.º 64), y la base atiende a los dos servidores durante las pruebas (si se queda sin memoria se reinicia con la
      gente conectada). Railway cobra lo que se usa, no el límite: 4 GB cuesta lo mismo mientras no se usen. Después
      de las pruebas se baja con los números medidos. Esperando la decisión del usuario.
    - **Pruebas de carga con k6 y simulacro de alarmas:** plan SDD aprobado (5 dic 2026): en producción, con una
      campaña aparte inventada («CARGA PRUEBA», la semilla de `qa/escala/jornada-base.sql`) y las cuentas `carga.*`;
      k6 como servicio temporal en Railway; de noche; humo, jornada (300), pico (1.000 entrando en 5 min), quiebre
      controlado (se frena solo con p95 > 2 s o errores > 1 %) y aguante de 8 h; las alarmas al mismo tema de ntfy.
      Especificación y tareas: `docs/superpowers/specs/2026-12-05-pruebas-de-carga-y-alarmas-design.md` y
      `docs/superpowers/plans/2026-12-05-pruebas-de-carga-y-alarmas.md`.
    - **Programado y probado en local (5 dic 2026, desde las 2 a. m., con «prográmalo para las 2 am»):** `qa/carga/`
      (ver su README): un solo servicio temporal «carga» en Railway con k6 1.8.3 y Node 22, y la variable `TAREA`
      (`sembrar`, `humo`, `jornada`, `pico`, `quiebre`, `aguante`, `simulacro`). Las guardas (`lib/guardas.js`) piden
      `CARGA_CONFIRMO=SOLO-CAMPANA-DE-CARGA`; la semilla solo entra en una campaña «CARGA…» vacía; k6 entra primero con
      `carga.admin1` y se detiene si la campaña no es la de carga; el simulacro solo en la de carga ya sembrada.
      `qa/escala/jornada-base.sql` acepta `-v campana` y `-v cuentas_lider` (en local sigue igual). 26 pruebas de Node
      bien. En una copia local con «CARGA PRUEBA» creada por el Super Admin: sembró en 27 s (266.500 afiliados, 3.000
      líderes, 300 coordinadores, 1.398 cuentas; toda la base 252 MB); se negó con la campaña real, sin confirmar y una
      segunda vez; humo de 9 personas (uno de cada rol y los tres Admin): 616 pedidos, cero fallas; jornada corta de 60
      personas: pasó, lo diario p95 47 ms; el simulacro provocó el bloqueo, la consulta larga y el deadlock y borró su
      tabla; y k6 se detuvo (código 108) con una campaña que no es la de sus cuentas.
    - **El usuario (5 dic 2026):** que la campaña de carga y todo lo sembrado **se quede** cuando termine k6, y generar
      **hasta 500 mil fotos**. Propuesta de Claude, esperando respuesta: fotos como las de la app (~165 GB en Amazon,
      ~US$3,80 al mes y ~US$13 una vez) o livianas (~35 GB, ~US$0,80 al mes y ~US$7 una vez), subidas como lo hace la
      app (EVE da el permiso, la foto y su miniatura van directo a Amazon); a qué registros van, se confirma en el código
      antes de subirlas. Y cerrar las cuentas `carga.*` al terminar (una clave que nadie conozca) dejando los datos,
      porque ~1.400 cuentas con la misma clave en producción son una puerta abierta.
    - **Dónde quedan los datos (5 dic 2026, decisión del usuario):** en la **campaña aparte «CARGA PRUEBA»**, en
      producción (mismo servidor y misma base: mide lo mismo), y se quedan; su campaña real queda limpia. No en la
      campaña real porque: las 266.500 personas inventadas saldrían en sus informes, mapa, Excel y llamadas; los
      celulares inventados pueden ser de gente real (un llamador los podría llamar); ~1.400 cuentas con una sola clave
      quedarían dentro; y sacarlos después, mezclados con los datos reales, sería difícil.
    - **Cómo ve los datos el usuario:** se siembra con el servicio «carga» (`TAREA=sembrar`, ~1 min, se puede de día:
      todavía no hay datos reales). El usuario inventa la clave de las cuentas de prueba y la pone a mano en Railway
      (`QA_CARGA_CLAVE`); después entra a las pantallas nuevas con `carga.admin1` y esa clave (y `carga.coord.001`,
      `carga.lider.0001`, `carga.dig.01`, `carga.ver.01`, `carga.llam.01`, `carga.ped.01` para ver cada rol), o como
      Super Admin con «Entrar como soporte». Al cerrar las cuentas `carga.*` al final, `carga.admin1` queda abierta
      para que él siga entrando.
    - **Decisiones del usuario (6 dic 2026, «sí sigue tú, 2 vCPU y 4 GB, fotos livianas, cerrar cuentas»):** sigue
      esta sesión; límites de Railway 2 vCPU y 4 GB en el servidor y en la base; fotos **livianas** (~35 GB, ~US$0,80
      al mes y ~US$7 una vez, de los créditos de Amazon mientras duren); las cuentas `carga.*` se cierran al terminar
      (menos `carga.admin1`). Costo estimado de toda la prueba: Railway ~US$3–5 por uso (unas 10 h de pruebas), más
      las fotos. Cuidado: el servicio «carga» se despliega solo con cada subida a la rama y correría la `TAREA` que
      tenga; después de cada prueba se deja `TAREA=ninguna` (no corre nada).
    - **Informe del Claude de Chrome (6 dic 2026):** límites cambiados a 2 vCPU y 4 GB en `proyecto-especial` (tenía
      4 vCPU / 9 GB) y en `Postgres` (tenía 24 / 24), **sin aplicar** (falta «Deploy», que reinicia los dos). El vigía
      despliega la rama y dice «Disco de la base: lo dice Railway (gráfica 913 MB; volumen 363 MB; se usa el mayor)»:
      el arreglo funciona; `DISCO_AVISO` ya no está. `CENSO_FULL` existe en el servidor. El servidor activo corre
      `9affb9f` (main). El proyecto del servidor viejo (`distinguished-gentleness`) ya está **eliminado** (Railway lo
      borra del todo el 7 dic 2026, 13:56): queda un solo servidor sobre la base. No pudo abrir AWS (permiso del
      navegador), así que falta revisar las reglas de ciclo de vida de los baldes.
    - **Límites aplicados (6 dic 2026):** el usuario pulsó «Deploy». Railway avisó que Postgres **pierde el soporte de
      Railway** por cambiarle a mano la configuración («Railway support will not troubleshoot, configure or recover
      this database») y el usuario aceptó. No se pudo leer la documentación de Railway desde aquí (la red de la sesión
      no deja), así que no está confirmado si es reversible ni si afecta los respaldos de Railway. Anotado en
      `docs/por-checar-al-montar.md` (preguntar al soporte, revisar los respaldos propios y un simulacro de restaurar).
    - **`ninguna` y `buscar` (6 dic 2026, con «si ya quedó creada continuemos»):** el usuario creó «CARGA PRUEBA» en
      Super Admin › Campañas. Como la pantalla no muestra el número de la campaña, `TAREA=buscar` lo dice (solo lee,
      en una transacción de solo lectura: número, nombre, tipo, si está activa y cuántos; nunca el código de
      seguridad) y si está vacía o ya sembrada; `TAREA=ninguna` deja el servicio «carga» en pausa entre pruebas.
      33 pruebas de Node bien; probado contra un Postgres local de prueba con una campaña real inventada, una
      «Cargamento» (no la toma) y la de carga, vacía y sembrada.
    - **Primer `buscar` en Railway (6 dic 2026):** campaña **22** «CARGA PRUEBA». Límites aplicados (2 vCPU / 4 GB en
      el servidor y la base, los dos andando); el servicio «carga» en US West, rama de las pruebas, Root `qa`, reinicio
      Never, sin dominio. Dijo «ya sembrada» con 0 afiliados: el responsable se llamó «Carga Prueba» (lo sugirió
      Claude) y su usuario quedó `carga.prueba`, y las pruebas contaban como suyas todas las `carga.*`. Arreglado: ahora
      cuentan solo las que crea la semilla (`carga.admin1…3`, `carga.dig.NN`, `carga.ver.NN`, `carga.llam.NN`,
      `carga.ped.NN`, `carga.coord.NNN`, `carga.lider.NNNN`), en la siembra, `buscar` y el simulacro. 35 pruebas de
      Node bien y probado contra un Postgres local de prueba. No se escribió nada en la base (`buscar` solo lee).
    - **Siembra y humo en producción (6 dic 2026, 3:47–3:51 p. m.):** Claude maneja el servicio «carga» con un token del
      proyecto (secreto de red del ambiente de la nube, solo `backboard.railway.com/graphql/v2`; se borra al terminar);
      el usuario puso `QA_CARGA_CLAVE` a mano. `sembrar` en **60 s**: 266.500 afiliados, 3.000 líderes, 300
      coordinadores y 1.398 cuentas `carga.*` en la campaña 22. `humo` **pasó**: 9 personas, 2 min 26 s, 590 pedidos,
      0 fallas, 0 5xx (18 «ya existe», esperados). Lo diario p50 48 ms y p95 211 ms; entrar p95 2,3 s (bcrypt y el
      primer pedido); lo pesado p95 1,3 s. Para mirar con más gente: «Admin: informes (tabla de todos)» p50 1,3 s,
      p95 5,4 s y máximo 6,4 s con 266.500 afiliados, y «Admin: lista de coordinadores» p95 1,2 s. Quedó
      `TAREA=ninguna`.
    - **El usuario (6 dic 2026):** «nadie va a usar EVE este mes», las pruebas seguidas hasta el final sin esperarlo
      (y programar la continuación si a Claude se le acaba el espacio); permiso para cambiar un rato las variables del
      vigía, con el detalle. Claude dejó tres revisiones programadas (7:30 p. m., 3:15 a. m. y 7:20 a. m.).
    - **Jornada (6 dic 2026, 3:56–4:27 p. m.) — pasó:** 300 personas, 30 min, 25.696 pedidos (14 por segundo), 0
      fallas, 0 5xx, 0 frenados. Lo diario p50 46 ms, p95 138 ms; entrar p95 225 ms; lo pesado p95 2,6 s. Lo más lento:
      «informes (tabla de todos)» p50 2,4 s / p95 3,5 s y «organización (cuántos por líder)» p50 1,2 s / p95 2,6 s.
    - **Pico (4:32–4:58 p. m.) — pasó:** 1.000 personas (entrando en 5 min), 25 min, 70.515 pedidos (46 por segundo),
      0 fallas, 0 5xx, 0 frenados. Lo diario p50 44 ms, p95 199 ms, p99 979 ms; entrar p95 215 ms; lo pesado p95 2,9 s
      («informes (tabla de todos)» p50 3,2 s, p95 5,6 s, máximo 6,2 s). Railway, por minuto: el servidor máximo 0,49
      vCPU y 0,6 GB; la base máximo 0,63 vCPU y 1,7 GB. El vigía no avisó nada (nada pasó de sus límites).
    - **Quiebre (5:00–5:26 p. m.) — aguantó bien hasta 2.400 personas; se frenó con 2.600:** de 200 en 200 (2 min por
      nivel), 102.376 pedidos, **0 fallas y 0 5xx** en todos los niveles: con más gente se pone lento, no se cae. Lo
      diario p95: 123 ms con 200, 160 con 1.000, 239 con 2.000, 208 con 2.400 y **3.032 ms con 2.600** (pasa de 2 s:
      k6 para solo). Ni el servidor (máximo 0,59 vCPU por minuto) ni la base (1,33 de 2 vCPU) llegaron a su tope
      por minuto: el freno parece de ráfagas (200 personas entrando a la vez: entrar p99 3,2 s; Node usa un solo hilo;
      el servidor tiene 60 conexiones a la base). El vigía mandó «🚨 Servicio carga se cayó»: es k6, que sale con
      código 99 al frenar (falsa alarma de la herramienta; se va al quitar «carga»).
    - **Simulacro (5:31–5:42 p. m.) — todo avisó y volvió:** bloqueo de 100 s → «⚠ Consultas esperando un bloqueo» al
      minuto y «✅ Normal otra vez» al terminar; consulta de 150 s → «⚠ La consulta más larga: lleva 69 s» y su
      «Normal»; deadlock (Postgres cortó una) → «⚠ Bloqueos mutuos» y su «Normal».
    - **Alarmas del vigía por variable (5:42–6:00 p. m., con permiso del usuario):** `MEMORIA_AVISO=1`,
      `CONEXIONES_AVISO=1` y `DIARIO_AVISO=1` en un despliegue → avisaron memoria del servidor y de la base y el diario
      de cambios (768 MB); conexiones no (4 de 497 = 0,8 % < 1) y se repitió con `0.5` → avisó. `EVE_API_URL` a una
      dirección que no existe → «🚨 Servidor de EVE no responde en las últimas 3 revisiones» a los 2 min. Todo de
      vuelta: el vigía quedó con sus 5 variables y `EVE_API_URL` igual a la de antes (comprobado). Cada cambio lo
      reinicia: llegaron 5 «👀 Vigía encendido».
    - **Visto de paso:** Railway da como límite de CPU del servidor **20 vCPU** (no 2) y del servicio «carga» 240; el de
      la base sí 2. Con 20 (y Node en un solo hilo, ~1 vCPU), la alarma de CPU del servidor (80 % del límite) no puede
      sonar. Por revisar en Railway › proyecto-especial › Settings si el límite quedó en 2 o si la métrica de Railway
      lo da distinto; y medir lo del servidor de otra forma (propuesta en el informe final). Disco de la base 2.068 MB
      de 10 GB (21 %).
    - **Aguante (6 dic, 6:00 p. m. – 2:06 a. m.) — pasó:** 300 personas 8 h, 435.236 pedidos (15 por segundo), fallas
      0,01 % (33 sin respuesta o 5xx de 435 mil; ninguna hora pasó de 0,02 %), 0 frenados. Lo diario p95 por hora: 163,
      253, 162, 163, 166, 190, 176 y 176 ms; p50 45–48 ms todas las horas: **no se pone lento con las horas**. Servidor
      0,13–0,15 vCPU y memoria de 0,35 a 0,42 GB, que al terminar bajó a 0,23 GB (**no hay fuga**); la base 0,14–0,17
      vCPU y 0,38–0,52 GB. El vigía no avisó nada en toda la noche. Lo más lento, con 8 h de datos nuevos encima:
      «informes (tabla de todos)» p50 4,1 s, p95 7,4 s, máximo 10,4 s; «organización (cuántos por líder)» p95 3,9 s;
      «organización (afiliados)» p95 3,4 s; «integrar planilla» p95 2,4 s; «lista de coordinadores» p95 2,0 s.
    - **Respaldo automático:** el primero del servidor nuevo salió a las 9:12 p. m., en medio del aguante (sin uno
      anterior sale a cualquier hora): 17 s, 18,8 MB, 3 campañas, con la de carga (271 mil afiliados). Los siguientes
      se corren solos hacia las 2–5 a. m.
    - **`fotos` y `cerrar` (programadas y probadas en local el 6 dic; subidas el 7 dic a las 3:16 a. m.):** `fotos`
      entra con `carga.admin1` y sube como la app (permiso de EVE, foto y miniatura directo a Amazon, avisar a EVE):
      afiliados uno por uno («por revisar»), líderes y coordinadores de a 50; la base solo se lee; retoma donde quedó.
      `cerrar` deja las cuentas de la semilla, menos `carga.admin1`, con una clave al azar que nadie conoce y fuera de
      su sesión. 47 pruebas de Node; en local, sobre una copia: 440 fotos (~130 KB por persona), retoma, la foto se ve
      en la app; 1.397 cuentas cerradas, `carga.admin1` sigue entrando y la cuenta del responsable no se tocó. Una
      copia quedó en la rama `claude/dreamy-mendel-nnvhaw-fotos` (con permiso del usuario, para no perderla de noche);
      no se pudo borrar desde aquí (GitHub no deja): se puede borrar a mano.
    - **Fotos en producción (7 dic):** la corrida corta de 50 corrió dos veces a la vez (la subida a la rama hizo que
      Railway desplegara «carga» solo, y ese despliegue alcanzó a tomar `TAREA=fotos`): la primera guardó 50 personas y
      50 afiliados sin fallas; la segunda encontró a las personas ya con foto y EVE borró sus fotos repetidas sin pisar
      las buenas. Sin daño; el lanzador ahora espera a que no haya un despliegue en camino. La completa arrancó a las
      3:19 a. m. con 32 a la vez: 3.250 líderes y coordinadores y 271.468 afiliados (~34 GB).
    - **Fotos completa (7 dic, 3:19–4:02 a. m.) — lista, 0 fallas:** 274.718 fotos en 42 min (109 por segundo), ~34 GB a
      Amazon (~130 KB por persona). Por paso, p95: permiso 73 ms, foto a Amazon 180 ms, miniatura 128 ms, avisar a EVE
      179 ms; líderes y coordinadores, guardar 50 p95 973 ms. **EVE atendió ~217 pedidos por segundo 40 min (3 veces lo
      del quiebre) con p95 ≤ 180 ms**: servidor 0,64–0,74 vCPU, 0,31 GB; base 0,30–0,39 vCPU, 0,53–0,68 GB. El vigía no
      avisó nada. Las 271.468 fotos de afiliados quedaron «por revisar» en la campaña de carga. El resumen de la corrida
      dijo «1,46 GB»: el contador de bytes se pisaba entre hilos (arreglado en `589325e`; las fotos sí subieron todas).
    - **Cerrar (7 dic, 4:02 a. m.):** 1.397 cuentas `carga.*` con una clave al azar que nadie conoce y fuera de su sesión;
      `carga.admin1` sigue abierta. También corrió dos veces (el despliegue de la subida del arreglo llegó 10 s después
      y tomó `TAREA=cerrar`); cerrar dos veces da lo mismo. **Lección:** una subida que toca `qa/carga/` despliega
      «carga» sola y toma la `TAREA` que esté puesta: el lanzador ahora espera ese despliegue antes de poner otra.
    - **Resumen del vigía de las 7 a. m. (7 dic):** «✅ Resumen del día: todo bien» (ningún aviso desde las 5:58 p. m.
      del 6 dic, con el aguante y las fotos encima; ntfy no dio error).
    - **Lo que dejan las pruebas:** con 2 vCPU y 4 GB EVE aguanta **2.400 personas a la vez** sin fallas (lo diario p95
      ≈ 0,2 s), 8 h seguidas sin ponerse lento ni perder memoria, y ~217 pedidos por segundo sostenidos. Con 2.600 se
      pone lento (p95 3 s) pero no falla. Ni el servidor ni la base llegaron a su tope de CPU. **Por qué se frenó
      (corregido el 7 dic, mirando el detalle):** lo más probable es «Informes», no los hilos de ayuda. Las entradas
      del quiebre (200 cada 2 min, ~7 por segundo) usaron ~15 % de los 4 hilos; los picos de lentitud salen cada 2 o 3
      niveles (800, 1.400, 1.800, 2.200, 2.600), al ritmo del Admin de informes (cada 3–5 min), que arma la tabla de
      los 271 mil afiliados en el hilo principal y mientras tanto nadie más es atendido; y el nivel de 2.600 se juzgó
      con sus primeros ~30 s (k6 lo evalúa en cuanto tiene datos), justo cuando entraban las 200 nuevas. Ninguna de
      las dos cosas está comprobada: se separan repitiendo el quiebre con cada nivel medido sus 2 minutos y una corrida
      sin el Admin de informes (cambio en `qa/carga`, con su «dale»).
    - **Cuántos aguantaría, en cuentas (7 dic):** cada persona manda un pedido cada ~22 s (dos de cada tres, el «sigo
      aquí»). Con 2.400, en el minuto más cargado, el servidor usó 0,59 vCPU (su hilo principal no pasa de 1) y la
      base 1,33 de 2. Alargando en línea recta: la base llega al 100 % con ~3.600 personas y el hilo principal con
      ~4.000; con holgura (75–80 %), ~2.800–3.000. Lo que más subiría el techo, en orden: que «Informes» no trabe el
      hilo principal; la base con 4 vCPU; dos copias del servidor (pasa de ~4.000); más hilos de ayuda solo con 4 vCPU
      o más en el servidor.
    - **Lo que se habló el 7 dic, después del informe:** los hilos de ayuda **se quedan en 4** (lo que trae Node, sin
      poner `UV_THREADPOOL_SIZE`): con 2 vCPU, 8 no rinden, y con 2 las entradas se trabarían mientras se generan
      cuentas de staff (que cifra 2 claves a la vez a propósito). **Copias del servidor (réplicas): para después**
      (decisión del usuario); en Railway el número de copias se pone a mano, hasta donde se sabe, y antes hay que
      revisar lo que cada copia guarda en memoria (unos 70 archivos con datos en memoria) y las conexiones a la base
      (~180 por copia con las campañas de hoy; Postgres acepta 497). El respaldo de la noche y el restaurar ya usan un
      candado en la base (no se duplicarían). Railway cobra lo usado, no el límite: ninguna de las recomendaciones sube
      la cuenta salvo una copia más del servidor (~US$2,5–4 al mes, su memoria). Lo gastado en diciembre hasta el 7, por
      Railway: ~US$3 (la mayor parte, la salida de las fotos de «carga» hacia Amazon). CloudFront: punto 89.
    - **Recomendaciones (ninguna aplicada; cada una con su «dale»):**
      1. ~~**`UV_THREADPOOL_SIZE=8`**~~ **Quedó en 4 (7 dic):** con el servidor en 2 vCPU, 8 hilos no rinden, y el
         freno probablemente fue «Informes» (arriba). Si algún día el servidor pasa a 4 vCPU o más, probar 8 (y
         `LOGIN_AT_ONCE`) repitiendo el quiebre; para repetirlo hay que reabrir las cuentas `carga.*` un rato (una
         `TAREA=abrir` nueva en `qa/carga`, que vuelve a poner `QA_CARGA_CLAVE`, y `cerrar` al terminar).
      2. **El límite de CPU del servidor:** Railway lo da en 20 vCPU (no 2). No cuesta más (se cobra lo usado), pero la
         alarma de CPU del vigía (80 % del límite) nunca sonaría. Ponerlo en 2–4 vCPU en Railway › proyecto-especial ›
         Settings. **Decidido (7 dic 2026):** el servidor con **2 vCPU y 4 GB** (el usuario pidió 2 GB; quedó en 4
         porque un Excel de 300 mil filas en Cargas usa ~2,9 GB y Railway cobra lo usado, no el límite); la base sigue
         con 2 vCPU y 4 GB (en el pico llegó a 1,73 GB). Lo aplica el Claude de Chrome (todavía no está; el mensaje
         para él quedó listo en el chat: los límites del servidor y mirar si hay una distribución de CloudFront).
      3. **Una alarma que vea al servidor saturado:** Node trabaja en un solo hilo; aunque esté al tope, la CPU se ve
         baja (~1 de 2 vCPU). Propuesta: que EVE diga en su revisión de salud cuánto se está atrasando su hilo
         (`perf_hooks.monitorEventLoopDelay`) y el vigía avise si pasa de ~200 ms varias veces seguidas. Es código
         (servidor y vigía).
      4. **Lo lento del Admin** (no falla, pero tarda; medido con 271 mil afiliados): «Informes (tabla de todos)» p50
         4,1 s, p95 7,4 s, hasta 10,4 s; «Organización (cuántos por líder)» p95 3,9 s; «Organización (afiliados)» p95
         3,4 s; «Integrar planilla» p95 2,4 s; «Lista de coordinadores» p95 2,0 s. Revisarlas con la base grande
         (`EXPLAIN` y `escala:pantallas`).
      5. **Revisión de fotos con 271 mil por revisar:** medir esa pantalla en computador y celular sobre la campaña de
         carga (nunca se había probado con tantas).
      6. **Día de elecciones:** lo medido no pide réplicas del servidor. Si algún día se quieren, antes hay que revisar
         lo que el servidor guarda en memoria (la fila de entradas, los intentos de entrar, trabajos en curso, cachés).
         **Para después (decisión del usuario, 7 dic).**
      7. **16 fotos en el repositorio** (`backend-eve/uploads/photos`, 11 MB, del primer commit del repositorio nuevo)
         con cédulas en el nombre: revisar si son de personas reales y, si lo son, sacarlas (no se abrieron).
      8. **Quitar «carga»:** se va la falsa alarma «Servicio carga se cayó» y deja de haber algo con permiso de
         escribir en la base de producción desde las pruebas.
    - **Lo que costó (aproximado):** Amazon, ~34 GB de fotos ≈ US$0,80 al mes mientras sigan (la campaña de carga se
      queda) y ~550 mil subidas ≈ US$3 una vez; Railway, el corredor «carga» (sobre todo el aguante de 8 h) y la salida
      de ~34 GB hacia Amazon: verlo en Railway › Usage. Si se quiere, las fotos de la campaña de carga se borran después
      de medir Revisión de fotos.
    - **Sigue:** que el usuario diga si se quita «carga» y borre el token de Railway del proyecto, el secreto de red del
      ambiente de la nube y la rama `claude/dreamy-mendel-nnvhaw-fotos`; las recomendaciones de arriba; la revisión del
      ciclo de vida de los baldes. El código (arreglo del disco del vigía y `qa/carga`) sigue en la rama
      `claude/dreamy-mendel-nnvhaw`.

89. **CloudFront para las fotos** — **Subido a main el 7 dic 2026** (con el punto 90) y **prendido en producción el
    14 dic 2026** (lo configuró el Claude de Chrome; la llave privada la puso el usuario a mano). Se hizo en la rama `claude/cloudfront-fotos` (sale de la del punto 88). El usuario: «puedes ir trabajando en la implementación en una rama» (todavía sin el Claude de Chrome para
    Amazon). Viene de la propuesta del punto 35 (CloudFront por uso, no el plan fijo).
    - **Para qué:** las fotos se ven por CloudFront en vez de directo desde el bucket (us-east-2): más cerca de
      Colombia; con HTTP/2 y HTTP/3 (desde S3 el navegador baja de a 6 fotos a la vez, y una lista con muchas
      miniaturas llega por tandas); la salida de datos dentro de lo gratis de CloudFront (1 TB y 10 millones de
      peticiones al mes), y el bucket sigue cerrado al público.
    - **Cómo quedó (servidor):** `backend-eve/src/storage/photo-cdn.ts`. Con las tres variables `CLOUDFRONT_DOMAIN`,
      `CLOUDFRONT_KEY_PAIR_ID` y `CLOUDFRONT_PRIVATE_KEY`, `photoViewUrl` firma enlaces de CloudFront (política fija,
      RSA-SHA1, como la documentación de Amazon; uno por foto, igual que hoy con S3: ninguno sirve para ver otra
      foto). Mismas reglas de hoy: se firma a la hora en punto (o al subirse, si fue después) y vence a las 2 horas;
      si la foto se reemplaza, el enlace cambia. **Sin las variables, o si alguna está mal, todo sigue por S3** (y el
      registro del servidor dice por qué, sin mostrar la llave). Subir fotos sigue directo a S3, e «Imprimir ficha» y
      las hojas de fotos en PDF siguen leyendo del bucket desde el servidor: no cambian. Las pantallas no cambian
      (solo muestran las fotos con `<img>`; no hay que tocar CORS).
    - **Firmar sin trabar al servidor:** firmar con RSA cuesta ~0,4 ms por foto. Se firma en los hilos de ayuda de
      Node y cada enlace se guarda durante su hora (hasta 10 mil). Medido con el código de la rama (llave de mentira):
      200 enlaces (100 fotos con su miniatura), **S3 hoy 195 ms con el hilo principal ocupado 187 ms**; CloudFront la
      primera vez 69 ms con el hilo principal ocupado 8 ms, y otra vez en la misma hora 1 ms. 1.000 enlaces: S3 414 ms
      (414 ocupados); CloudFront 313 ms (93 ocupados). **Hallazgo de paso:** la firma de S3 de hoy ocupa el hilo
      principal ~0,4 ms por foto (una lista de 500 fotos, ~0,4 s en que el servidor no atiende a nadie más).
      Propuesta aparte, sin hacer: guardar también los enlaces de S3 durante su hora, igual que los de CloudFront.
    - **Sin caché en CloudFront** (política «CachingDisabled»): las fotos se subieron con `private, max-age=3600` (el
      navegador las guarda una hora, como hoy) y la misma llave se reusa al reemplazar algunas fotos (la del volante,
      las de pedagogía, las de planillas): con caché en CloudFront podría salir la vieja. Lo que se gana igual: la
      cercanía, HTTP/2 y la salida gratis.
    - **Revisión en Super Admin › Respaldos › «Revisar conexión»:** si hay alguna de las tres variables, un paso más,
      «CloudFront (para ver las fotos)»: sube un archivito a `pruebas/` del bucket de fotos, lo pide por CloudFront con
      firma (debe entregarlo) y sin firma (debe negarlo), y lo borra; si falla, dice qué revisar en Amazon (la firma y
      el grupo de llaves, el «Origin access control» y la política del bucket, el «Origin», o que entregue sin firma).
      Sin las variables, la revisión queda igual que hoy.
    - **Pruebas:** 13 nuevas (las variables, la firma comprobada con la llave pública sobre la política exacta de
      Amazon, la hora, los caminos raros, que con una variable mal sigue S3, y la revisión con un CloudFront de
      mentira); el servidor completo 1.405 bien, lint y compilación bien. QA completa (`cd qa && npm run qa`): 5.813
      pasaron, 0 fallaron, 18 saltadas (las de siempre). No se pudo comparar con la librería oficial
      de Amazon (correr código de afuera no está permitido aquí): la prueba de verdad es la revisión de arriba, ya con
      CloudFront creado. Sin medición nueva con la base grande: ninguna pantalla, lista ni descarga cambió, y sin las
      variables el servidor hace lo mismo que hoy; la medición que cuenta es la de Revisión de fotos ya con CloudFront
      (abajo).
    - **Falta (con el Claude de Chrome y el usuario):** crear en Amazon las llaves, el grupo de llaves y la
      distribución, y poner las variables en Railway (paso a paso en `docs/por-checar-al-montar.md`, «CloudFront para
      las fotos»); subir la rama a main (con la QA completa y el chequeo de escala) y después, con la revisión en ✅,
      medir Revisión de fotos con las 271 mil fotos de la campaña de carga, en computador y en celular, antes y después.
      Para volver atrás: quitar las tres variables y desplegar (las fotos no se mueven: siguen en el mismo bucket).
    - **Cómo quedó en Amazon (14 dic 2026):** llave pública `eve-fotos` (ID `K3JY8KWRMB61U1`, va en
      `CLOUDFRONT_KEY_PAIR_ID`) y grupo de llaves `eve-fotos`; distribución `E3I8MEVS8SIK8L`
      (`d3ubh081nflsc1.cloudfront.net`, nombre `eve-fotos`), pago por uso, delante del bucket de fotos (origen REST, no
      «website»), con un «Origin access control» nuevo que firma siempre; HTTPS obligatorio, solo GET y HEAD; «Restrict
      viewer access» con el grupo `eve-fotos` (el asistente nuevo de Amazon no lo muestra: se puso en Behaviors › Default
      apenas se creó); CachingDisabled; sin WAF ni registros; todas las ubicaciones; HTTP/2 y HTTP/3. El bucket: cifrado
      SSE-S3, «Block all public access» prendido; su política estaba vacía y quedó con un solo bloque (CloudFront puede
      leer, `s3:GetObject`, solo desde esta distribución). En Railway, las tres variables y un despliegue (el servidor
      igual al del punto 92; el del 93 no lo cambió).
      - **Revisar conexión:** las 6 revisiones en ✅; la de CloudFront: «con firma entregó el archivo de prueba y sin
        firma no».
      - **Medido** (Revisión de fotos de CARGA PRUEBA, 111 fotos, recargando sin caché, desde el computador del
        usuario): la mitad de las fotos en 2,3 s → 1,9 s y la más lenta en 3,8 s → 1,9 s (antes llegaban por tandas;
        ahora todas juntas). El protocolo no se ve desde la página (el navegador lo esconde para fotos de otro dominio).
      - **La línea «Las fotos se ven por CloudFront» no salió en Deploy Logs:** el servidor la escribe la primera vez
        que usa las fotos después de arrancar, no al arrancar, y se buscó antes de eso. La revisión en ✅ es la prueba.
      - **De paso (sin tocar):** en CloudFront, la columna «Billing / Pricing plan» dice «Missing permissions» (es de
        los planes fijos, que no se usan; «Fix this» cambiaría permisos: no hace falta). El bucket de fotos tiene una
        etiqueta `BucketName` con otro nombre (solo un rótulo; no cambia nada).
    - **La llave privada** es una clave nueva del servidor: la pone el usuario a mano en Railway, nunca en el chat ni en
      el repositorio, y entra en la lista de cambio de claves. Cambiarla sin cortar: crear otra llave, agregar su parte
      pública al mismo grupo de llaves (caben 5), cambiar las dos variables, desplegar y después quitar la vieja del
      grupo.

90. **Seguridad: terminar la fase 4 entre dos sesiones** — **Retomada el 7 dic 2026.** El compañero del usuario: «podemos
    avanzar con el tema de seguridad?, quiero que te hagas un plan de trabajo […] para que ambos trabajen y no se pisen,
    para terminar esa fase de seguridad». Plan aprobado. Antes de arrancar, con «Sí, súbelas a main», se suben las
    ramas de las pruebas de carga (punto 88) y de CloudFront (punto 89), para que las dos sesiones revisen el mismo
    código.
    - **El reparto** (detalle en `docs/seguridad/pasada-2.md`):
      - la sesión A (rama `claude/ecstatic-maxwell-ky0tyy`) sigue la pasada 2 que empezó el 30 nov: 33 de los 52
        temas y, al final, el crítico de cobertura, el informe y marcar la fase 4;
      - la sesión B, en otra cuenta (Claude Pro, con un límite de uso más chico), hace 19 temas: los permisos de cada
        rol, lo que sale (registros, Historial, exportes) y lo que las pantallas guardan o reenvían.
    - **Para no pisarse:**
      - cada una escribe solo su tabla, su sección de `docs/seguridad/hallazgos.md` (A, n.º 69 a 99; B, n.º 100 a 149)
        y su parte de este punto;
      - arreglos solo de sus temas, con el «dale» del usuario, anotando antes el archivo en «Archivos tomados».
    - **Cómo arrancar B:** abrir una sesión con acceso al repositorio y pegarle el texto de «Para arrancar la sesión B»
      en `docs/seguridad/pasada-2.md`.
    - **Tanda 1 arreglada y en main (15 dic 2026, con «Empezar tanda 1»):** n.º 100 (el informe de cruces queda solo
      para Admin, Supervisor y Visor), n.º 102 (guardar una cédula de otro líder entra en el freno de «anotar cruce»; el
      Excel del digitador sube el cruce sin el nombre del dueño; crear un líder ajeno entra en el freno de «revisar
      cédula»), n.º 105 (el plazo vencido del Visor deja sin libreta a su auxiliar, y su pantalla le dice por qué —también
      con el Visor suspendido o sin Visor, que antes decía «Intenta de nuevo»—; la ventana «Plazo» lo avisa; ADR 0014) y
      n.º 106 (decidir una foto devuelve solo estado, cuándo y quién, no la ficha). Cada arreglo con su prueba,
      que falla sin él. Verificación: ver el historial del 15 dic.
    - **Tanda 2 arreglada y en main (15 dic 2026, con «Empezar tanda 2»):** fotos. n.º 104 (el líder sube la foto del
      afiliado a un camino nuevo por permiso y el servidor la pasa a la foto del afiliado solo al registrarla, con el
      dueño revisado), n.º 103 (lo mismo con la foto de un registro del coordinador, su ayudante o el digitador en modo
      planilla: se guarda una copia propia del registro) y n.º 112 (una foto de reunión no se guarda dos veces y su
      archivo se borra solo si nadie más lo usa). Sigue abierto del n.º 104: con una dirección para ver firmada antes
      del traspaso (vale hasta 2 horas), el líder anterior podría ver en ese rato la foto que suba el nuevo; cerrarlo
      pide guardar cada foto con su propia marca y cambiar la reconexión por cédula (propuesta aparte, si se quiere).
    - **Tanda 3 arreglada y en main (15 dic 2026, con «Empezar tanda 3»):** navegador. n.º 110 («Pasar lista» del Visor
      ya no sube los invitados guardados con la cuenta que entró después: esperan a quien los guardó), n.º 111 (lo que se
      escribe sin guardar lleva su dueño: otra cuenta en la pestaña no lo ve; la misma persona sí lo recupera), n.º 116
      (el navegador suelta los avisos de Transporte de otra cuenta al entrar una distinta; decisión del 14 dic) y n.º 117
      (la ficha de un enlace tiene que ser una sola cédula). Una vez después de este cambio, quien tenía los avisos de
      Transporte prendidos los vuelve a prender (no se sabía de quién eran).
    - **Tanda 4 arreglada y en main (15 dic 2026, con «Empezar tanda 4»):** Historial y servidor. n.º 107 (tope de
      campos de texto en las cargas), n.º 108 (el Historial ya no pierde una fila por un emoji partido), n.º 109 (la suma
      del resumen en bigint), n.º 113 («Soporte de EVE» en «Quién las ha abierto»), n.º 114 (el aviso de descargas grandes
      muestra primero las más viejas sin ver), n.º 115 (tope de avisos de descarga por minuto y Excel del Historial por
      partes), n.º 118 (la lista blanca de la Edil sin importar las mayúsculas), n.º 120 (el .xlsx se revisa antes de
      abrirlo: entradas, repetidas y lo que pesa descomprimido) y n.º 121 (sin filas vacías en el cruce externo y tope
      de 2 millones de filas). Los n.º 120 y 121 venían «por validar» por lo de Railway: se arreglaron en el código sin
      esperar esa respuesta.
    - **Pruebas del censo que dependen del disco (visto el 15 dic 2026):** 4 pruebas de `census.service.spec.ts` fallan
      si en `backend-eve/uploads/census/` hay un `censo.dbf` o un `divipol.dbf` (el servidor local los baja ahí del
      simulador de Amazon; los baja la QA que escribe, en sus pruebas del censo, porque su servidor usa la misma carpeta).
      No es de ningún arreglo: pasan sin esos archivos. Mientras tanto, la QA que mira se corre antes que la que escribe,
      o con esa carpeta vacía. Propuesta: que esas pruebas usen una carpeta propia y no la del servidor.
    - **Pruebas de la libreta que fallan entre las 12 y la 1 a. m. (visto el 15 dic 2026):** `[lib-agregar]`
      (`qa/escribe/e2e/44-libreta-visor.spec.mjs`) crea una reunión «hace una hora» y espera verla en «Hoy»; corrida
      entre las 12 y la 1 a. m. de Colombia, la reunión queda de ayer y sale en «Pasadas». No es de ningún arreglo:
      pasa a cualquier otra hora. Lo mismo puede pasar con `47-contactos` y `45-libreta-admin`, que crean la reunión
      igual. Propuesta: que esas pruebas pongan la reunión hace una hora, pero nunca antes de las 12:00 a. m. de hoy
      en Colombia.
    - **Sesión A (su estado, 14 dic 2026; pausada el 13 dic):** 47 de 51 temas terminados (sus 33 revisados y 14 de
      los 18 que agregó su crítico de cobertura; c6, pruebas de carga y vigía, queda para aparte). **47 hallazgos
      confirmados (2 altos, 15 medios, 27 bajos, 3 informativos) y 3 por validar**, n.º 69 a 99 y 150 a 166 en
      `docs/seguridad/hallazgos.md` de su rama, ninguno arreglado. A medias: c15, c16 y c18 (6 candidatos sin validar
      o sin juntar) y c17 (el revisor se cortó sin escribir). Falta: validar esos 6, sus verificadores, otro crítico,
      el crítico de los 52 temas con la tabla B, el informe y explicarle al usuario.
    - **Decisión del usuario (15 dic 2026): se corrige todo, para estar seguros.** También los bajos y los
      informativos; nada queda como «riesgo aceptado» sin que él lo diga. Entra: todos los de la sesión A (en su
      rama, el 15 dic a las 13:08: 63, del n.º 69 al 181; 4 altos, 21 medios, 32 bajos, 2 informativos y 4 por
      validar, ninguno arreglado; sigue trabajando), lo que sigue abierto del n.º 104 (ver la foto con una dirección
      firmada antes del traspaso), los por validar en cuanto haya el dato (n.º 64 y 119, y los 3 de la sesión A) y lo
      que encuentre la revisión final a fondo. Cada arreglo, como las tandas de la sesión B: con su prueba, la QA
      completa y, para main, «súbelo a main». La regla del reparto (`docs/seguridad/pasada-2.md`) decía que cada
      sesión arregla lo suyo; el usuario decidió (15 dic) que los de la sesión A los arregla la sesión B, porque a la
      sesión A se le está acabando el plan de la semana. Plan propuesto, con la lista de los 64 y en 11 tandas:
      `docs/seguridad/plan-arreglos-sesion-a.md`. El usuario dio el «dale» el mismo día: «sigue con la tanda A2 hazlo
      en automático hasta que termines todos». Cada tanda se sube a la rama; nada a main sin «súbelo a main».
    - **Tanda A1 arreglada en la rama (15 dic 2026), en modo automático:** lo grave. n.º 150 (crear, ver o borrar una
      persona con la foto de otra campaña: ahora solo sirven las fotos de la propia campaña), n.º 151 (las rutas
      `/people`, que ninguna pantalla usaba y listaban a todas las personas de una vez, se quitaron), n.º 161 y 167 (una
      dirección enorme o rara frenaba el servidor para todas las campañas: tope de 200 letras antes de leerla, en el
      servidor y en las pantallas), n.º 168 (lo mismo con la ciudad: tope de 100) y n.º 174 (las rutas de la Edil, del
      encargado de punto y del coordinador que digita con muchas «/» al final: se quitan sin repetir la búsqueda).
      Medido en una copia local, antes y después: foto de otra campaña al crear una persona, 201 → 404; listar
      personas, 200 → 404; una dirección enorme, 11,9 s (y otra campaña esperó 11,6 s) → 35 ms; una ciudad enorme,
      8,7 s (la otra esperó 8,5 s) → 32 ms; 20 pedidos de la Edil llenos de «/», 3,7 s (los demás esperaron ~0,5 s cada
      uno) → 43 ms. Pruebas del servidor 1.492 y de las pantallas 983, lint sin errores y compilan. QA completa: la que
      mira 5.993 bien y 4 fallaron (las del censo que dependen del disco, punto de arriba: con la carpeta vacía pasan
      las 27), la que escribe 238 bien y 0 fallaron. Al montar: revisar que ninguna persona tenga una foto de otra
      campaña (`docs/por-checar-al-montar.md`).
    - **Tandas A2 a A11 arregladas en la rama (15 y 16 dic 2026), en modo automático:** los 58 que quedaban de la
      sesión A (el n.º 98, listo para activar). Cada arreglo con su prueba, que falla sin él. En palabras simples:
      - **A2, textos con tope de largo:** notas de visitas (2.000 letras) y de llamadas (500; el historial trae las 100
        más nuevas), nombres, correo, dirección, celular y ciudad de las personas, grupos; ningún texto de más de
        20.000 letras llega al servidor, y los respaldos ya no se caen por una nota gigante (n.º 163, 164, 165, 169, 175).
      - **A3:** se quitan las rutas que mandaban todos los afiliados de una vez y ninguna pantalla usaba (n.º 156, 162).
      - **A4, esperas con tiempo máximo:** el índice de búsqueda, las descargas que nadie lee (2 min), restaurar o borrar
        una campaña (60 s), «Pedir paquete» (5 s); los turnos de las descargas se reparten entre campañas (n.º 88, 170,
        173, 176, 177, 178).
      - **A5, entrar:** la fila para entrar tiene tope y suelta a quien se fue; el tope por conexión no se puede apagar
        con el dato de red; los intentos viejos se borran a los 20 minutos; un Super Admin cambiado en Railway ya no
        entra; una campaña a medio crear ya no deja a todas sin entrar; el soporte que se corta cierra la sesión del
        Super Admin (n.º 69, 70, 73, 77, 79, 91, 95, 96, 99).
      - **A6, respaldos, restaurar e integrar:** un solo respaldo «antes de…» para varios borrados a la vez; al
        restaurar, el rol y los accesos de hoy, y las cuentas de otra persona o nuevas vuelven suspendidas; lo de un
        respaldo viejo vuelve a verificarse; al integrar, lo aprobado se traba mientras se copia (n.º 71, 72, 80, 81, 86,
        97, 160, 166, 179).
      - **A7:** el código de seguridad de antes, escrito en el programa, ya no vale (la campaña sin código propio recibe
        uno al azar al arrancar); el modo cliente lo cierra también el servidor; dos guardados a la vez ya no se pisan
        (n.º 74, 90, 94, 157, 158).
      - **A8, Transporte:** la placa y la hora de una entrega bien revisadas; topes a fotos (30 por minuto), pedidos de
        carros (5 cada 10 minutos), avisos (uno cada 2 s) y al sonido urgente del celular de los Admin (uno cada 2 min
        por punto); las conexiones en vivo se cierran solas (n.º 92, 93, 152, 153, 159).
      - **A9:** cada campaña con su parte del cupo de Google y sin Google en campañas suspendidas; los barrios nuevos de
        una campaña solo los ve ella hasta que el Super Admin los revise (tope de 3.000 por revisar); Ciudades y «Cargar
        la lista» de barrios ya no frenan el servidor (n.º 82, 85, 154, 171, 172, 181).
      - **A10:** la marca «para eliminar» solo la cambia quien la puso; el panel de líder del coordinador, solo con «Mis
        Líderes»; un afiliado eliminado que vuelve como líder le sale al Admin en «Por revisar»; «restaurado por» ya no
        sale; los pedagogos reciben de sus líderes solo lo que usan (n.º 75, 78, 83, 84 y el 119 de la sesión B, 180,
        182).
      - **A11:** un censo dañado no traba el servidor ni reemplaza al que estaba; la QA devuelve el censo que había; la
        conexión a la base revisa el certificado cuando el usuario ponga `DATABASE_CA_CERT` en Railway (n.º 87, 155, 98).
      - Los n.º 76 y 89 eran los mismos 106 y 103, ya arreglados por la sesión B.
      Medido con la base grande (266.500 afiliados, con 40 mil ciudades inventadas y 40 mil barrios por revisar):
      Super Admin › Ciudades, de 19,5 s a 276 ms (68 KB; muestra las 500 con más personas y cuenta las 40.000), y la
      pantalla sale en 0,9 s en el computador y 1,0 s en el celular con el procesador 4 veces más lento (137 KB, 517
      elementos, sin errores); la vista previa de «Cargar la lista» de barrios, de 18 s a 468 ms; mientras tanto, lo
      liviano esperó como mucho 108 ms. Pruebas del servidor 1.593 y de las pantallas 985; lint sin errores y compilan.
      QA completa con todo junto: la que mira 6.072 bien y 0 fallaron (también las del censo), la que escribe 238 bien y 0
      fallaron, y dejó el censo de esta máquina como estaba. El SQL de restaurar con los accesos de hoy, probado en
      Postgres de verdad (con ROLLBACK). Revisión rápida de seguridad sin hallazgos nuevos. Lo de montar (un solo Super
      Admin, el código de las campañas que no tengan, el certificado de la base…) en `docs/por-checar-al-montar.md`.
      Falta: juntar la sección de la sesión A en `docs/seguridad/hallazgos.md` cuando ella pare, la revisión final a
      fondo y, para main, «súbelo a main» con la QA completa y el chequeo de escala.
    - **Sesión B: terminada (14 dic 2026), en modo automático desde ese día.** Sus 19 temas revisados sobre el código
      del 7 dic, con 24 candidatos probados en una copia local, un verificador independiente para cada uno y la revisión
      final de cada registro. **19 confirmados (12 medios, 6 bajos, 1 informativo; n.º 100 a 118), 3 por validar
      (n.º 119 a 121, dependen de Railway) y 2 descartados.** Vueltos a probar contra main del 14 dic los que tocan
      archivos que cambiaron: siguen vivos todos menos el n.º 101 (el ayudante con su coordinador suspendido), que ya
      cortó el punto 92. Tabla B en `docs/seguridad/pasada-2.md` y sección B en `docs/seguridad/hallazgos.md` (en la
      rama, para que la sesión A los lea en su crítico de los 52 temas). Ninguno arreglado: cada arreglo espera el «dale».
      Aparte, no de seguridad: el «Modo práctica» de Transporte, al volver la señal, sube como reales los pedidos y
      carros de práctica (se le cuenta al usuario).
    - **Decisiones del usuario (14 dic 2026):** el plazo vencido del Visor corta también a su auxiliar (sí), y los
      avisos de Transporte de una sesión vencida dejan de llegar cuando entra otra cuenta en ese navegador (sí): esos dos
      «por validar» de B pasan a confirmados. La otra sesión termina primero el punto 94; después las dos siguen con
      seguridad y se arma el plan con el estado que cuente la sesión A.
    - **Plan para terminar (14 dic 2026, con el estado de las dos; esperando el «dale»):**
      - B: lunes en la tarde, la revisión final de sus 14 que faltan, de a 3 por revisor; martes en la mañana, ver
        cuáles siguen vivos en main de hoy (solo se vuelven a probar los que tocan archivos que cambiaron desde el 7
        dic) y subir a su rama la tabla B y su sección de hallazgos (n.º 100 a 149), para que A la lea; martes en la
        tarde, explicarle al usuario sus hallazgos.
      - A: cuando termine el punto 94, martes: juntar c15 y c18, retomar c17 y validar sus candidatos con un solo
        verificador cada uno; miércoles: otro crítico de cobertura y el de los 52 temas con la tabla B de B; el
        informe y ver cuáles siguen vivos en main de hoy (igual que B); jueves: explicarle al usuario.
      - Viernes 18: subir a main los documentos de las dos (con «súbelo a main»), borrar las tareas de cada hora y
        las copias de trabajo. Los arreglos, después, empezando por los 2 altos, con el «dale» del usuario.

91. **El líder digita su propia gente (si el Admin se lo prende)** — **Hecho, en main (13 dic 2026; ADR 0021)**, con
    «dale programa» a la maqueta. El usuario: «si mis jefes están en las calles conociendo amigos, y hay uno que dice
    "yo tengo 10 amigos"… lo mejor sería que yo creara un coordinador, pusiera esa gente como líderes y ya les paso el
    link… también para coordinadores de confianza… que le salga avisado "este líder tiene permiso para digitar", y que
    el coordinador pueda digitar también». Decisiones: «1. solo el admin, 2. sí dale, 3. sí, hazme una maqueta, ten en
    cuenta el masivo, asignar y quitar masivamente». Maqueta (9 pantallas, privada):
    https://claude.ai/artifact/4nAtWuyauFLHH87LKCyQjS
    - **Cómo:** sobre lo de digitar del coordinador (`digitizers/coordinator-digit.*`, el mismo camino del ayudante): el
      líder es un tercer «quién digita» y digita solo para sí mismo (lo obliga el servidor: solo su cédula y solo lo que
      él digitó). Lo suyo va a las planillas de su coordinador como «NOMBRE, LÍDER» y lo revisa el verificador de su
      coordinador (si no tiene, el Admin). Las mismas reglas: plazo, su foto si «Foto obligatoria» está prendida («Antes
      de digitar, pon tu foto»), campos obligatorios, avisos de datos raros, tope por minuto, sin señal, «Ya está con
      otro líder» sin decir con quién.
    - **Admin › Digitadores › «Líderes que digitan»** (también `#/digitadores?pestana=lideres`): buscar por nombre,
      cédula o usuario; por coordinador; filtros con sus números (Pueden digitar · Se cerró el plazo · No pueden · Les
      falta la cuenta); marcar los 50 que se ven, «Marcar los N de este filtro» o «Pegar cédulas o subir Excel»; la barra
      «Prender digitar · Cambiar plazo · Apagar», de a 1.000 y con avance. Al prender: el plazo de su coordinador (o los
      atajos de Credenciales, una fecha o sin fecha límite), alargar la cuenta hasta esa fecha y generar las cuentas que
      falten; al final la ventana con usuario, contraseña (solo esa vez) y el mensaje para cada uno: WhatsApp, «Copiar
      mensaje» o «Descargar en Excel». Queda en el Historial (con nombres, sin cédulas).
    - **Coordinadores de confianza** (viene apagado): todos sus líderes pueden, también los que se le agreguen después.
      A uno se le puede apagar solo («Apagado a mano»: no se le vuelve a prender por su coordinador). Al quitar la
      confianza (pregunta antes) sus líderes dejan de poder, menos los prendidos uno por uno. Con muchos, se ven 6 y
      «Ver los N», con buscador.
    - **El líder:** con permiso, entra a la pantalla con pestañas del coordinador: «Mis afiliados» (su panel de siempre,
      con «Ya puedes digitar tu gente · Ir a Digitar»), «Digitar» («Tu gente», «Poner mi foto», lo que envió) y, si
      aplica, «Lo que no entró». Sin permiso, su panel de siempre. Se revisa al entrar y cada 5 minutos; si se lo
      apagan con algo guardado sin señal, ve qué pasó con eso.
    - **El coordinador:** «Puede digitar · hasta el …» en sus líderes, el aviso «N de tus líderes pueden digitar su
      propia gente. Tú también puedes seguir digitando para ellos» y el filtro «Digitan ellos». Calendario, «Quién
      digitó» y el Historial de digitación cuentan lo de cada líder («X (líder)»). El verificador lo ve como del
      coordinador. No aplica en las campañas Edil.
    - **El permiso se calcula, no se copia:** columnas nuevas `leaders."digitSetting"`, `"digitUntil"`, `"digitFor"`
      (lo propio vale solo mientras siga con el mismo coordinador) y `coordinators."leadersDigit"`,
      `"leadersDigitUntil"`. Rutas nuevas `/leader-digit` (solo Admin); el líder entra a 13 rutas de
      `coordinator-digit`, a su propia foto y a las listas de ciudades y barrios.
    - **Pruebas:** servidor 1.420 y pantallas 934 bien, lint y compilación bien. QA nueva que escribe
      (`escribe/e2e/91-lider-digita`, 5 pruebas): el Admin prende con el plazo del coordinador y genera la cuenta con su
      mensaje; «Marcar los N» con cada filtro; el líder digita desde el celular, le llega al verificador como «NOMBRE,
      LÍDER», no digita ni ve lo de otro líder; el que no tiene permiso no guarda; el coordinador ve la etiqueta; el
      Admin apaga y el líder vuelve a su panel; confianza, «Apagado a mano», el líder nuevo que nace con permiso y
      quitar la confianza. La matriz de permisos de la API toma sola las rutas nuevas.
    - **Lo que encontraron la QA y la medición (arreglado):** (1) el formulario del líder no podía pedir ciudades ni
      barrios (salían errores al abrir «Digitar»); (2) «Apagado a mano (su coordinador es de confianza)» seguía
      diciéndose cuando ya no era de confianza; (3) «Marcar los N de este filtro» con «Les falta la cuenta» daba error
      (justo el que sirve para generar cuentas en bloque; la prueba nueva falla sin el arreglo); (4) con 300
      coordinadores de confianza, la tarjeta los mostraba todos y la lista quedaba muy abajo; (5) la pestaña «Mis
      afiliados» salía sin ícono. En la QA, la matriz de permisos ahora cuenta al líder sin permiso como «no habilitado»
      (igual que al coordinador).
    - **Medido con la base grande** (266.500 afiliados, 3.000 líderes, 300 coordinadores; en una copia, borrada
      después), con `npm run escala:pantallas` (ahora también mide estas pantallas):
      | Pantalla | Computador | Celular 4× más lento |
      |---|---|---|
      | Admin › Líderes que digitan (nadie prendido) | 1,5 s · 6 KB · 1.048 elementos | 2,4 s · 7 KB · 1.048 |
      | Admin › Líderes que digitan (300 de confianza, antes de mostrar solo 6) | 1,5 s · 7 KB · 2.299 | 2,6 s · 8 KB · 2.299 |
      | Líder › Mis afiliados (111 afiliados) | — | 1,7 s · 5 KB · 531 |
      | Líder › Digitar | — | 1,7 s · 2 KB · 338 |
      | Coordinador › Mis líderes / Digitar | — | 1,3 s · 3 KB · 246 / 1,4 s · 2 KB · 203 |
      | Verificador | — | 1,9 s · 7 KB · 267 |
      Todas «bien». En el servidor, mientras otro usaba EVE (cada 50 ms): la lista del Admin 22–33 ms por página (11 KB,
      con los números); todas las cédulas de un filtro 23 ms (3.000 cédulas, 38 KB); prender a los 3.000 en 3 partes
      34–64 ms cada una (~100 KB con los mensajes); apagarlos 19–30 ms; hacer de confianza a los 300: 38 ms (304 KB con
      los 3.000 mensajes); el líder guarda en 18 ms (el más lento 42 ms); generar cuentas, 2,8 s cada parte de 100 (las
      2.500 que faltan: ~25 partes, poco más de un minuto con el avance). Los demás esperaron como máximo 17 ms. Aparte,
      «Verificar» del Admin (el resumen de todos) tarda 0,35–0,38 s y los demás esperan hasta 0,28 s: es de antes, no
      cambia con esto.
    - En el navegador (computador, iPhone 13 y Pixel 7, sobre la copia grande): la pestaña del Admin, la barra de
      marcados, la ventana de prender, pegar cédulas, el líder en «Mis afiliados» y «Digitar», y el coordinador; nada se
      sale de la pantalla y sin errores.
    - **Revisión rápida de seguridad:** sin hallazgos. Las rutas del Admin son solo del Admin (retrato de permisos al
      día); el líder solo usa su cédula y solo ve y cambia lo que digitó; el SQL nuevo va con parámetros (el filtro, de
      una lista fija); el Historial sin cédulas; las campañas Edil no tienen estas rutas; nada nuevo guardado en el
      navegador.
    - **Antes de subir a main** (con «súbelo a main cuando termines», sobre el código final): QA completa, la que mira
      5.876 bien y la que escribe 222 bien, 0 fallaron (22 saltadas). Chequeo de escala completo (266.500 afiliados): 97
      revisadas, 0 en falla y 5 avisos, los de siempre (Consolidado en el celular, Cumpleaños y edades en los dos,
      Gráficas en el celular y Configuración por sus elementos; nada de esta entrega los toca). «Líderes que digitan»:
      1,4 s en computador y 2,9 s en el celular. Las del líder que digita se saltan en esa base (nadie tiene el
      permiso): se midieron en la copia (arriba). Los Excel grandes: el del Mapa 3,7 s (11,5 MB) y Llamadas 1,7 s; los
      demás esperaron como máximo 31 ms.
    - **Queda:** al montar, nadie queda con permiso hasta que el Admin lo prenda (ver `docs/por-checar-al-montar.md`).
      La auditoría de la sesión B sigue en pausa («No continúes hasta que yo te diga»).

92. **Campos obligatorios a la medida de cada persona, la ficha en «Líderes que digitan» y una sola forma de escribir
    los nombres** — **Hecho y subido a main (13 dic 2026)**. El usuario: «esos campos podemos
    habilitárselos en específico… si a un líder le hago la excepción en algún campo, o x persona… lo tenemos de manera
    masiva, pero también quisiera ponerlo en específico, ya sea masivo o algo así»; «en esos líderes que digitan,
    también pon el link para la ficha, ahí en el nombre»; «veo que está en minúsculas, es mejor manejar un solo tamaño
    de letra, o mayúsculas o minúsculas».
    - **Hoy:** una regla por campaña (punto 86) con dos columnas, Coordinadores (con su ayudante, y desde el punto 91
      también los líderes que digitan) y Digitadores; los campos son dirección, barrio, ciudad, celular y foto del
      afiliado. Los nombres salen mezclados: unas pantallas con mayúscula inicial («Ana Gómez», la regla del punto 84 para
      las del coordinador) y otras en mayúsculas («ANA GÓMEZ», como se guardan), a veces en la misma pantalla.
    - **Propuesta 1, campos a la medida:** (a) una tercera columna «Líderes que digitan» en la tarjeta; (b) por persona
      (coordinador, líder que digita o digitador), cada campo con «Como todos» (lo de siempre), «Pedirlo» o «No pedirlo»;
      (c) uno por uno con «Campos» en su fila, o a muchos con la misma selección del punto 91 (marcar los que se ven,
      todos los del filtro, pegar cédulas o Excel) y «Volver a lo de todos»; (d) la etiqueta «Campos a su medida» en su
      fila y en la tarjeta «N personas con campos a su medida · Ver»; (e) el ayudante sigue lo de su coordinador; (f) con
      el código de seguridad, como la tarjeta, y en el Historial; (g) sin señal funciona igual (la lista ya viaja con lo
      que se guarda en el celular). Una tabla por campaña, por partes de 1.000.
    - **Propuesta 2:** en «Líderes que digitan», el nombre del líder y el del coordinador abren su ficha (y los de la
      tarjeta de confianza).
    - **Propuesta 3:** en pantalla, siempre con mayúscula inicial («Ana Gómez Gómez»: se lee mejor en listas largas y es
      la regla que ya tienen las pantallas del coordinador); en mayúsculas solo lo que es documento (Excel, PDF,
      planillas e informes impresos) y lo que se escribe. Se arreglan las pantallas que hoy salen en mayúsculas.
    - Preguntas: ¿la tercera columna para líderes?; ¿las tres opciones por campo o solo «No pedirlo»?; ¿con el mismo
      código de seguridad?; ¿la regla de los nombres como en la propuesta 3? **Respuesta (13 dic 2026): «sí a todo,
      hazme la maqueta».** La columna nueva arranca igual a la de los coordinadores, para que nada cambie solo.
    - **Maqueta** (5 pantallas, privada): https://claude.ai/artifact/QLfmbdkje8UHypsp1andLN — la tarjeta con la columna
      «Líderes que digitan» y «A la medida de cada persona · 12»; «Líderes que digitan» con la ficha en el nombre, la
      columna «Campos obligatorios» («A su medida» / «Como todos»), el filtro «Campos a su medida» y «Campos
      obligatorios…» en la barra; la ventana para los marcados (cada campo: Como todos (sí/no) · Pedirlo · No pedirlo,
      el resumen, el código de seguridad y «Volver a lo de todos»); el celular del líder (solo cambian los *); y la
      tabla de cómo quedan los nombres. Los nombres: «mayúscula primero» en todas las pantallas (confirmado).
    - **Pregunta del usuario antes de empezar** («si yo suspendo a un coordinador que está para digitar, ¿esos líderes
      pueden seguir digitando?… se me puede olvidar… también tiene sentido que si le quito digitar a un coordinador, el
      líder pueda seguir»). Hoy sí siguen (el permiso del líder es suyo) y nada lo avisa. **Se suma al punto 92:** (1) al
      quitarle digitar al coordinador, sus líderes siguen, con un aviso en esa ventana; (2) al suspender o eliminar la
      cuenta de un coordinador (uno o varios), la app pregunta «¿Qué hacemos con ellos?»: «Que sigan digitando» o
      «Apagarles digitar también»; (3) en «Líderes que digitan», la etiqueta «Su coordinador está suspendido» y el
      aviso «N líderes siguen digitando aunque su coordinador está suspendido · Ver»; (4) el ayudante sí se corta solo
      con su coordinador suspendido y vuelve al reactivarlo (era el hallazgo de la auditoría B sobre el ayudante).
    - **Aprobado (13 dic 2026): «dale, haz todo como me recomiendas».**
    - **Entregado (13 dic 2026), en la rama `claude/dreamy-mendel-nnvhaw`** (ADR 0022):
      - La tarjeta de Equipo con tres columnas: Coordinadores (y su ayudante), **Líderes que digitan** (nace igual a la
        de coordinadores) y Digitadores; plegada dice «A la medida de cada persona · N · Ver».
      - **A la medida de cada persona:** en Coordinadores, Líderes que digitan y Equipo se marcan (uno o muchos) y
        «Campos obligatorios…»: cada campo «Como todos (sí/no)», «Pedirlo» o «No pedirlo», con el resumen de lo que va
        a quedar, el código de seguridad y «Volver a lo de todos». De a 1.000 con avance; queda en el Historial con
        nombres. La fila dice «A su medida · sin barrio · con foto» o «Como todos». El ayudante sigue lo de su
        coordinador. Funciona sin señal (viaja con lo que ya se guarda en el celular). Tabla nueva por campaña:
        `required_field_overrides`.
      - **Líderes que digitan:** el nombre del líder, el de su coordinador y los de la tarjeta de confianza abren la
        ficha; la columna «Campos obligatorios» y el filtro «Campos a su medida».
      - **Suspender coordinadores:** al suspender o eliminar en Credenciales a coordinadores con líderes que digitan,
        pregunta «¿Qué hacemos con ellos?» («Que sigan digitando» / «Apagarles digitar también») y no deja seguir sin
        escoger. En «Líderes que digitan», la etiqueta «Su coordinador está suspendido» (o «se le venció la cuenta») y
        el aviso «N líderes siguen digitando aunque su coordinador está suspendido… · Ver». Al quitarle digitar a un
        coordinador, la ventana y el aviso dicen que sus líderes siguen. **El ayudante se corta** con su coordinador
        suspendido («Tu coordinador está suspendido: no puedes digitar hasta que el admin lo reactive.», aunque tuviera
        la pantalla abierta) y vuelve solo al reactivarlo.
      - **Nombres con mayúscula inicial** en las pantallas (unos 400 lugares en unos 100 archivos: listas, fichas,
        ventanas, avisos, Super Admin). En mayúsculas quedan los informes, Excel, PDF y planillas, y lo que se escribe
        en los formularios. Las etiquetas para lectores de pantalla no cambiaron.
      - **Medido con la base grande** (copia de `jornada-base.sql`: 287 mil afiliados, 3.000 líderes y 300
        coordinadores; mientras otro usa EVE, pidiendo cada 50 ms):
        - Poner a su medida a los 3.000 líderes (3 partes de 1.000): 31–33 ms cada parte; a los 300 coordinadores,
          24 ms. Lo que esperó el otro: como máximo 13 ms.
        - Con 3.300 a su medida: «Líderes que digitan» 33 ms (17 KB); el filtro «Campos a su medida» 41 ms; «Marcar
          los N» 38 ms (38 KB); Coordinadores (los 300, con sus líderes que digitan y lo suyo) 54 ms (175 KB; la
          primera vez después de prender el servidor, 491 ms); la lista «A la medida de cada persona» 13–20 ms (8 KB,
          de a 50); Equipo 217 ms (58 KB).
        - Suspender a los 300 coordinadores: contar sus líderes que digitan 17 ms; suspender 159 ms; «Líderes que
          digitan» con el aviso 27 ms (3.000 siguen); «Apagarles digitar también» a los 300, 40 ms; reactivar 103 ms.
        - Lo que se le pide a cada uno (`me` del coordinador y del líder): 22–25 ms.
        - Chequeo de escala de las pantallas (`escala:pantallas`, computador y celular con el procesador 4 veces más
          lento): 99 revisadas, 0 en falla y 4 avisos, los de siempre (Cumpleaños y edades en los dos, Gráficas en el
          celular y Configuración). Digitadores › Líderes que digitan: 1,3 s en computador y 2,2 s en el celular;
          Credenciales: 1,4 s y 2,4 s.
      - **Lo que encontraron las pruebas, arreglado:** prender a un líder fallaba (la consulta de la lista se usaba
        también para armar los mensajes; ahora va aparte, con una prueba que revisa los parámetros de cada consulta);
        a los digitadores no se les podían poner campos a su medida (su id interno «DIG-…» no pasaba la revisión);
        el título de la ficha y el nombre de quien está adentro seguían en mayúsculas; el desglose de «Totales de la
        Campaña» había quedado con mayúscula inicial y es un informe (vuelve a mayúsculas); la ventana para varios con
        los mismos campos abre con eso y avisa que quedan con lo que se escoja.
      - **Verificación:** servidor 1.428 pruebas, pantallas 940, lint (servidor 35 avisos, los de antes; pantallas 2,
        los de antes) y compilación bien. QA nueva `92-campos-a-la-medida` (2 pruebas) y la 84 al día. QA completa:
        la que mira 320 bien, 0 fallaron (22 saltadas); la que escribe 222 bien y 1 falló (otra prueba que buscaba un
        nombre en mayúsculas, «Corregir a FOTO MALA»): ajustada, su archivo completo otra vez, 4 de 4 bien. Las
        pruebas de la QA que buscaban nombres en mayúsculas ahora usan la misma función de la app o no distinguen
        mayúsculas. Revisión rápida de seguridad: sin hallazgos (rutas nuevas solo del Admin y en el retrato de
        permisos; la tabla nueva dentro de cada campaña; SQL con parámetros; el Historial con nombres y sin cédulas).
        Observación: en una Edil, `POST /digitizers/required-fields/people` también deja guardar los grupos de
        coordinadores y líderes (está en la lista blanca con todo `/digitizers*`); no hace daño, porque allí no
        digitan.

93. **Nombres en el mapa de los pedagogos** (Pedagogía de Líderes y de Afiliados › Mapa; también el Visor) — **Hecho y
    subido a main (14 dic 2026)**, con «dale, prográmalo así» y «dale, cuando pase la QA súbelo a main». El usuario: «en el tema de mapa, de líderes y afiliados, que salga
    el nombre si uno quiere en la bolita, porque si son muchos no se logra identificar quién es». Hoy cada bolita (verde
    en línea, gris desconectado) dice quién es solo al tocarla, y la lista de la derecha sale solo al buscar.
    - **Propuesta:** (1) las iniciales dentro de la bolita, siempre; (2) un botón «Ver nombres» que pone al lado de cada
      bolita su nombre corto (nombre y primer apellido, con mayúscula inicial, en un recuadro blanco), prendido de
      entrada y recordado en cada equipo; (3) en el computador, al pasar el mouse sale el nombre aunque esté apagado;
      tocar sigue abriendo la ventanita de hoy; (4) la lista de la derecha con todos, primero los que están en línea; al
      tocar uno, el mapa va a él y lo resalta. Si dos están en la misma cuadra los nombres pueden montarse: al acercar se
      separan. Es un solo componente (`PedagogoLocationsMap.jsx`); el servidor no cambia.
    - **Maqueta** (3 pantallas, privada): https://claude.ai/artifact/FwtRjLtJeTYHAeGDxhQq1D — computador con «Ver nombres»
      prendido, computador apagado (iniciales, el nombre al pasar el mouse y la ventanita al tocar) y el celular.
    - **Lo hecho** (solo pantallas: `PedagogoLocationsMap.jsx`, `utils/pedagogoMap.js` con sus pruebas e `index.css`):
      - Cada bolita lleva las iniciales (nombre y primer apellido, sin «de», «la»…), verde en línea y gris desconectado;
        la escogida, más grande y con borde azul.
      - «Ver nombres» (prendido de entrada; cada equipo recuerda si lo apagaron) pone al lado el nombre y el primer
        apellido con mayúscula inicial («Luz de la Hoz»). Si dos quedarían iguales, sale el nombre completo de esos dos.
        En la mitad derecha del mapa el nombre va a la izquierda de la bolita, para que no se corte contra el borde.
      - Apagado, el nombre sale al pasar el mouse o al llegar con el teclado. Tocar la bolita abre la ventanita de
        siempre; el lector de pantalla lee el nombre completo y si está en línea.
      - La lista de al lado trae a todos, primero los que están en línea, con el buscador encima y la cuenta
        («8 pedagogos · 5 en línea»). Muestra el nombre completo (más que la maqueta, para distinguir). Al tocar uno el
        mapa va hasta él, lo resalta y abre su ventanita; en el celular la pantalla sube sola hasta el mapa.
      - El nombre va dentro del mismo ícono de la bolita, no como letrero aparte de Leaflet: con letreros aparte, 300
        pedagogos tardaban 6,9 s en pintarse en un celular lento y 4,5 s en prender los nombres (Leaflet mide cada
        letrero uno por uno); así, 0,1–0,3 s y ~1 s.
    - **Medido** (la base grande no tiene pedagogos con ubicación; el endpoint no cambió): con pedagogos inventados
      respondidos desde la prueba, procesador 4 veces más lento. Con 300: las bolitas con nombre a los 0,1–0,3 s de abrir
      el Mapa en computador y celular; la tarea más larga al abrir, 1,1–1,5 s (el mapa de antes, 0,7–0,9 s, sin nombres
      ni lista); prender o apagar los nombres ~0,6–1,3 s. Con 60: la tarea más larga 0,3–0,5 s. Con 300 juntos los
      nombres se tapan: para eso está «Ver nombres» y el acercar.
    - **Pruebas:** pantallas 958 (18 nuevas: iniciales, nombre corto, nombres repetidos, orden, el HTML escapado y lo
      que se recuerda), lint con los 2 avisos de antes y compilación bien; el servidor no cambió. QA nueva que escribe
      `93-mapa-pedagogos` (3 de 3: los pedagogos de líderes y de afiliados comparten su ubicación con el latido en la
      copia; iniciales, nombre, apagar, el mouse, la lista, la ventanita y que el equipo lo recuerde). QA completa: la que
      mira 320 bien, 0 fallaron (22 saltadas); la que escribe 226 bien, 0 fallaron. Mirado en el navegador en
      computador y celular. Revisión rápida de seguridad: sin hallazgos (`docs/seguridad/hallazgos.md`).

94. **Modo discreto con palabras neutras para la gente de calle** — **Fase 1 en main (14 dic 2026)**,
    con «dale, hazlo así» a la propuesta técnica (abajo, «Fase 1: cómo se programa» y «Fase 1: entregado»). ADR 0023.
    Falta la fase 2.
    El usuario: que a coordinadores y líderes («gente que tenga la app afuera», no Admin, Super Admin, Supervisor ni
    Visor), con el modo discreto prendido, se les tapen o reemplacen las frases que digan líder, coordinador,
    campaña…, y cambiar más la entrada: «la idea es que confunda realmente». Hoy el modo discreto (ADR 0011 y 0015)
    cambia el nombre, el ícono y quita EVE, pero las pantallas siguen diciendo líder, afiliado, puesto de votación…:
    en las de los roles de calle hay ~330 textos así en ~50 archivos, más los mensajes del servidor, las descargas y
    lo que se comparte por WhatsApp. La entrada ya no dice nada delicado; el nombre de la campaña no lo ven esos roles.
    - **Propuesta:** con el modo discreto prendido, los roles de calle (por defecto coordinador, ayudante, líder,
      digitador, llamador, los dos pedagogos y el encargado de punto) ven las palabras de un «programa» cualquiera,
      escogidas por el Super Admin de una lista para que las frases sigan bien escritas: campaña → programa,
      coordinador → gestor (el usuario cambió «jefe de zona» por «gestor», 14 dic 2026; «gestor» sale de las opciones
      del líder para que dos roles nunca queden con la misma palabra), líder → promotor, afiliado → contacto, pedagogo → visitador, puesto de votación →
      sede, mesa → grupo, votos → contactos, día de elecciones → día de la jornada. Admin, Supervisor, Visor y Super
      Admin siguen viendo las de siempre. En la entrada: un color propio del modo discreto (el azul de EVE se
      reconoce) y una frase opcional debajo del nombre.
    - **La fachada** (una calculadora con un código que abre la entrada): se propuso cuando el usuario la pidió y
      después la **descartó** («mejor olvida eso de fachada, mejor no», 14 dic 2026).
    - **Dónde se cambian las palabras** (pregunta del usuario: «¿sería con un botón o algo así?»): en Super Admin ›
      Campañas, dentro de «Modo discreto ▾ Cambiar», una parte nueva «Palabras que ve la gente de calle»: un
      interruptor (prendido o apagado, aparte del nombre y el ícono), una lista para escoger cada palabra, a qué roles
      les aplica y una vista de cómo lo ve un líder. La gente de calle no toca nada: le cambia sola en menos de un
      minuto, como hoy el nombre. El Admin solo ve una línea en Configuración.
    - **Decidido con el usuario (14 dic 2026):** las palabras neutras van con **su propio interruptor**, aparte del
      modo discreto (se puede prender uno, el otro o los dos); en Super Admin › Campañas, dos líneas: «Modo discreto»
      y «Palabras neutras», cada una con «Cambiar ▾». **Color y frase en la entrada: sí** («dale, con color y frase»),
      con el modo discreto (todos menos el Super Admin ven el color escogido en vez del azul de EVE). **Y el fondo**
      («el fondo podemos hacerlo también, con unos colores predeterminados»): 6 tonos claros (gris de siempre, crema,
      verde claro, azul claro, lila, durazno), para que todo se siga leyendo; las tarjetas siguen blancas. Falta que
      confirme las palabras recomendadas y si el Revisor va (se propuso que no).
    - **Maqueta** (8 pantallas, privada): https://claude.ai/artifact/EMUFBriNvkv88AwZ1xWWfT — Super Admin con las
      palabras (palabras, a quiénes, cómo lo ve un promotor), el modo discreto con la frase, el color y el fondo, y en el celular la
      entrada, el inicio del líder y el del coordinador, hoy y después.
    - **Cómo se garantiza:** un diccionario único del que toman sus palabras las pantallas de esos roles, y una prueba
      de la QA que entra como cada uno con el modo prendido, abre sus pantallas y descargas, y falla si aparece una
      palabra prohibida. Con el modo apagado, todo igual que hoy.
    - **Lo que no tapa:** lo que escribe la campaña (actividades, guiones, notas, mensajes) y lo que sale en fotos de
      papeles; que los datos (cédula, sede, grupo) hagan sospechar a quien sepa; el código por dentro; la dirección
      web sin dominio neutro; la app ya instalada (hay que instalarla de nuevo).
    - **Por fases:** (1) diccionario, palabras y roles en la tarjeta del modo discreto, color y frase de la entrada,
      y las pantallas de coordinador, ayudante y líder con su prueba; (2) digitador, llamador, pedagogos y encargado
      de punto, sus descargas, los mensajes del servidor y avisos al celular, y lo que se comparte por WhatsApp.
    - **Fase 1: cómo se programa** (propuesta del 14 dic 2026, con su «dale»):
      - **Servidor:** en `public.platform_settings`, junto al modo discreto (ADR 0015): `neutralWords` (el
        interruptor), `neutralWordsChoice` y `neutralWordsRoles`; `discreetPhrase`, `discreetColor` y
        `discreetBackground`. Rutas solo del Super Admin: `GET`/`PATCH /platform/neutral-words` y la de modo discreto
        con frase, color y fondo. El servidor manda las palabras solo a los roles marcados (nunca al Admin, al
        Supervisor ni al Visor), con la entrada, el cambio de vista y el «sigo aquí»; `GET /look` trae color, fondo y
        frase solo con el modo discreto prendido.
      - **Listas cerradas** (la primera, la recomendada): campaña → programa; coordinador → gestor, jefe de zona o
        supervisor de zona; líder → promotor, enlace o referente (nunca «gestor»); afiliado → contacto; pedagogo →
        visitador (pedagogía → visitas); puesto de votación → sede; mesa → grupo; votos → contactos; día de
        elecciones → día de la jornada. No se deja guardar la misma palabra para dos roles. Las formas femeninas
        («coordinadora», «afiliada») quedan con la palabra general.
      - **Roles de entrada:** coordinador, ayudante, líder, digitador, llamador, los dos pedagogos y el encargado de
        punto; el Revisor sin marcar.
      - **Color** (6: azul de siempre, verde, morado, naranja, vino, gris; cambia `--brand-*`) y **fondo** (6: gris de
        siempre, crema, verde claro, azul claro, lila, durazno; cambia `--apple-canvas`), para todos menos el Super
        Admin, con el modo discreto prendido; el equipo los recuerda para pintarlos antes de que cargue la app.
        **Frase** debajo del nombre en la entrada: hasta 40 letras, sin EVE ni nada de la campaña.
      - **Pantallas:** un diccionario único (`frontend-eve/src/utils/words.js`) con singular, plural y género de cada
        palabra («la campaña» → «el programa», «tu puesto» → «tu sede»); quien no las tiene recibe las de siempre.
        Unos 165 textos en 22 archivos de coordinador, ayudante y líder (también el líder que digita, Transporte,
        Actividades, alertas, la barra sin señal y el encabezado), y la dirección `#/mis-lideres` → `#/mis-promotores`
        (las viejas siguen sirviendo). El Admin ve una línea en Configuración.
      - **QA nueva** `94-palabras-neutras`: con los dos interruptores prendidos entra como coordinador, ayudante, líder
        y líder que digita, abre cada pestaña y falla si aparece «líder», «coordinador», «campaña», «afiliado»,
        «voto», «elecciones», «puesto de votación», «mesa» o «EVE»; revisa color, fondo y frase en la entrada y que el
        Admin siga viendo las de siempre.
      - **Queda para la fase 2:** los demás roles, descargas, mensajes que arma el servidor (por ejemplo, un error
        puede decir «líder»), avisos al celular y WhatsApp.
    - **Fase 1: entregado** (14 dic 2026, en la rama; ADR 0023):
      - **Super Admin › Campañas:** la línea «Modo discreto» con la frase (hasta 40 letras, sin EVE ni palabras de la
        campaña), 6 colores y 6 fondos, con su vista previa; y la línea «Palabras neutras» con su interruptor (pide
        confirmar), las 9 palabras (una lista donde hay opciones; fijas las demás), «¿A quiénes?» con los 9 roles (el
        Revisor sin marcar; sin ninguno no deja guardar), «Así lo ve un promotor» y «Guardar los cambios», que solo se
        prende si cambió algo. Un aviso dice que por ahora cambian solo coordinador, ayudante y líder.
      - **La entrada** dice la frase debajo del nombre, con el color y el fondo; el equipo los recuerda y los pinta
        antes de que cargue la app. El Super Admin sigue con el azul y el gris de siempre.
      - **Coordinador, ayudante y líder** (también el que digita): ~165 textos de 22 archivos toman sus palabras de
        `frontend-eve/src/utils/words.js`, también el encabezado («Gestor», «Promotor»), las alertas, la barra sin
        señal, Transporte y Actividades. `#/mis-promotores` y `#/mis-contactos`; `#/mis-lideres` y `#/mis-afiliados`
        siguen sirviendo.
      - **El Admin** ve en Configuración «Palabras neutras prendidas · la gente de calle ve «promotores» y
        «contactos»», y en «Ver más» a quiénes y cada palabra (también pedagogo → visitador y votos → contactos).
      - **QA** `94-palabras-neutras` (7 pruebas, 7 puntos nuevos de la lista de chequeo): el Super Admin, la entrada
        con frase, color y fondo, el gestor (Digitar, la planilla de un promotor, Lo que no entró, Mis promotores con
        uno abierto, la dirección vieja y Actividades), el ayudante, el promotor y el promotor que digita en el
        celular, y el Admin. Busca las palabras en el texto, las ayudas de los campos, los nombres para el lector de
        pantalla, las opciones de las listas y el título de la pestaña. Comprobado que falla si a un rol no le llegan
        las palabras.
      - **Visto para la fase 2:** los motivos que arma el servidor en «Lo que no entró» (por ejemplo «Cédula
        cancelada o suspendida: no puede votar» o «ya se había eliminado como afiliado») salen tal cual.

## 10. Historial de entregas

- **16 dic 2026** — Seguridad, tandas A2 a A11 de los arreglos de la sesión A, en la rama, en modo automático (punto
  90): los 58 hallazgos que quedaban (topes de largo, rutas que mandaban todo, esperas con tiempo máximo, entrar y
  sesiones, respaldos y restaurar, código de seguridad y modo cliente, Transporte, Google, barrios y ciudades, permisos
  finos y lo que se ve de más, el censo y la QA). El n.º 98 queda listo para activar con el certificado de Railway; los
  n.º 76 y 89 ya estaban (son el 106 y el 103). Super Admin › Ciudades con 40 mil inventadas, de 19,5 s a 276 ms, y la
  vista previa de barrios, de 18 s a 468 ms (base grande). Pruebas del servidor 1.593 y de las pantallas 985; QA
  completa: la que mira 6.072 bien y 0 fallaron, la que escribe 238 bien y 0 fallaron. Revisión rápida de seguridad sin
  hallazgos nuevos.
- **15 dic 2026** — Seguridad, tanda A1 de los arreglos de la sesión A (los hace la sesión B), en la rama, en modo
  automático («sigue con la tanda A2 hazlo en automático hasta que termines todos»): n.º 150, 151, 161, 167, 168 y
  174 (punto 90). Fotos de personas solo de la propia campaña; se quitan las rutas `/people`; tope de largo antes de
  leer una dirección (200) o una ciudad (100); las «/» del final de una ruta se quitan sin repetir la búsqueda.
  Medido en una copia local: lo que tardaba de 3,7 a 11,9 s (y dejaba esperando a otras campañas) queda entre 32 y
  43 ms. Pruebas del servidor 1.492 y de las pantallas 983; QA completa: la que mira 5.993 bien y 4 fallaron (las
  del censo que dependen del disco; con la carpeta vacía pasan), la que escribe 238 bien y 0 fallaron. Revisión
  rápida de seguridad sin hallazgos nuevos.
- **15 dic 2026** — Seguridad: las tandas 1 a 4 de arreglos de la sesión B, subidas a main (con «súbelo a main»):
  n.º 100, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 120 y 121. La rama ya
  tenía main: no hubo nada que juntar, y el código que sube es el mismo de la QA. QA completa: la que mira 6.008 bien y 0
  fallaron; la que escribe, otra vez entera antes de subir, 238 bien y 0 fallaron. Chequeo de escala con la base grande
  (287 mil afiliados): 0 en falla, 6 con aviso, 97 revisadas. Cinco avisos son los de siempre (informe consolidado y de
  cumpleaños y edades en el celular, cumpleaños y edades en el computador, gráficas en el celular y Configuración con
  6.536 elementos). El sexto es el informe consolidado en el computador: 3,1 s, con el mismo peso y los mismos elementos
  (en las subidas anteriores, de 2,6 a 3,4 s, y con aviso también en la del punto 92); está en el borde del límite y
  estas tandas no tocan los informes. Revisión rápida de seguridad: una por tanda, sin hallazgos nuevos. Siguen
  abiertos el n.º 119 (por validar) y, del n.º 104, ver la foto con una dirección firmada antes del traspaso (hasta 2
  horas).
- **15 dic 2026** — Seguridad, tanda 4 de arreglos de la sesión B (Historial y servidor), en la rama (con «Empezar
  tanda 4»): n.º 107 (tope de campos de texto en las cargas), n.º 108 (el Historial ya no pierde una fila por un emoji
  partido), n.º 109 (la suma del resumen del Historial en bigint), n.º 113 («Soporte de EVE» en «Quién las ha
  abierto»), n.º 114 (el aviso de descargas grandes muestra primero las más viejas sin ver y cuántas quedan), n.º 115
  (hasta 30 avisos de descarga por minuto por cuenta y 600 por campaña; el Excel del Historial sale por partes), n.º 118
  (la lista blanca de la Edil sin importar las mayúsculas), n.º 120 (el .xlsx se revisa antes de abrirlo) y n.º 121
  (sin filas vacías en el cruce externo; tope de 2 millones de filas). Cada arreglo con su prueba, que falla sin él (16
  pruebas nuevas). Servidor 1.484 pruebas, lint (0 errores, los avisos de siempre) y compilación bien; pantallas 982
  pruebas, lint (0 errores) y compilación bien. QA completa: la que mira 6.008 bien y 0 fallaron; la que escribe 236
  bien y 2 fallaron, ninguna de la tanda: `[adm2-pantallas]` (la falla de reloj conocida; sola, bien) y `[lib-agregar]`
  (corrió entre las 12 y la 1 a. m.; ver punto 90; repetida después de la 1, bien). Sondeos contra el arreglo (copia
  `evesim_audit`): la Edil frena la ruta escrita con cualquier mayúscula (403); el aviso con medio emoji y el traspaso
  al líder de nombre largo quedan en el Historial; el aviso del Supervisor sale aunque lleguen 5 inventados; el Admin ve
  «Soporte de EVE»; con 22 avisos de 100 millones de filas el Historial abre (200); de 300 avisos seguidos de un líder
  quedan 30 y la fila del freno; 200 campos de 1 MB: 400 en 0,9 s y el servidor de 195 a 249 MB (antes de 214 a 416
  MB); 10 MB de líneas vacías: 6,6 s, el servidor de 218 a 221 MB y el proceso lector 395 MB (antes 17,6 s, de 463 a
  874 MB y 1.210 MB); el .xlsx de 75 KB con 1.500 entradas: «demasiado pesado» en 0,2 s y el lector 84 MB (antes 1.535
  a 1.620 MB). Medido con el Historial lleno (100.000 avisos de un líder, en la copia): el Excel del Historial en 3,3 s
  y 3,3 MB (antes 14,5 s y 51 MB), el servidor de 211 a 342 MB (antes de 200 a 823 MB) y un pedido de otra campaña
  mientras tanto con mediana de 15 ms y máximo de 52 ms (antes hasta 5,1 s); con 120.002 filas el Excel abre y trae justo
  100.000, todas distintas, de la más nueva a la más vieja. En el navegador (computador y celular): con 8 descargas
  grandes sin ver, el aviso dice «Y 7 descargas grandes más»; «Entendido» trae las 3 que faltaban y el segundo lo
  quita. No hay pantalla nueva que muestre «de todos» (el aviso trae como mucho 5). Revisión rápida de seguridad: sin
  hallazgos nuevos. Falta subir a main (con «súbelo a main»).
- **15 dic 2026** — Seguridad, tanda 3 de arreglos de la sesión B (navegador), en la rama (con «Empezar tanda 3»):
  n.º 110 («Pasar lista» del Visor no sube los invitados guardados con la cuenta que entra después), n.º 111 (lo que se
  escribe sin guardar lleva su dueño), n.º 116 (el navegador suelta los avisos de Transporte de otra cuenta al entrar
  una distinta) y n.º 117 (la ficha de un enlace tiene que ser una sola cédula). Cada arreglo con su prueba, que falla
  sin él (8 unitarias y 2 de la QA que escribe). Pantallas 982 pruebas, lint (0 errores) y compilación bien; servidor
  sin cambios. QA completa: la que mira 5.991 bien y 0 fallaron; la que escribe 238 bien y 0 fallaron. Sondeos contra
  el arreglo: p20 (la otra cuenta ve el formulario vacío), p22 (ningún invitado en la otra campaña) y p24 (el enlace mal
  formado no pide nada ni deja descargas); p21 mira solo el servidor, que a propósito no cambia. Sin medición con la
  base grande: nada nuevo muestra, cuenta ni baja «de todos». Revisión rápida de seguridad: sin hallazgos nuevos. Falta
  subir a main (con «súbelo a main»).
- **15 dic 2026** — Seguridad, tanda 2 de arreglos de la sesión B (fotos), en la rama (con «Empezar tanda 2»): n.º 104
  (la foto del afiliado se sube a un camino nuevo por permiso y el servidor la pasa a la del afiliado solo al
  registrarla, con el dueño revisado), n.º 103 (la foto de un registro se sube aparte y se guarda una copia propia del
  registro) y n.º 112 (una foto de reunión no se guarda dos veces y su archivo se borra solo si nadie más lo usa). Cada
  arreglo con su prueba, que falla sin él (17 pruebas nuevas). Servidor 1.467 pruebas, lint (0 errores, los avisos de
  siempre) y compilación bien; pantallas sin cambios. QA completa: la que mira 5.978 bien y 4 fallaron, todas del censo
  y por dos archivos de prueba que el servidor local bajó a `backend-eve/uploads/census/` (apartados, las 27 del censo
  pasan; ver punto 90); la que escribe 236 bien y 0 fallaron, con el traspaso del afiliado y el registro verificado.
  Los sondeos de la auditoría contra el arreglo: el líder nuevo sigue viendo la foto de antes del traspaso; el registro
  aprobado conserva su foto; el auxiliar ya no puede volver a guardar la foto del Visor (400) y el archivo sigue. Sigue
  abierto del n.º 104 ver la foto con una dirección firmada antes del traspaso (hasta 2 horas). Sin medición con la base
  grande: nada nuevo muestra, cuenta ni baja «de todos». Revisión rápida de seguridad: sin hallazgos nuevos. Falta
  subir a main (con «súbelo a main»).
- **15 dic 2026** — Seguridad, tanda 1 de arreglos de la sesión B, en la rama (con «Empezar tanda 1»): n.º 100
  (cruces solo para Admin, Supervisor y Visor), n.º 102 (guardar una cédula de otro líder dentro del freno de «anotar
  cruce», el Excel del digitador sin el nombre del dueño, crear un líder ajeno dentro del freno de «revisar cédula»),
  n.º 105 (el plazo vencido del Visor deja sin libreta a su auxiliar, que ve el motivo en su pantalla; aviso en la
  ventana «Plazo»; ADR 0014) y n.º 106 (decidir una foto devuelve solo estado, cuándo y quién). Cada arreglo con su
  prueba, que falla sin él. Servidor 1.450 pruebas, lint (0 errores, los avisos de siempre) y compilación bien;
  pantallas 973 pruebas, lint (0 errores) y compilación bien. QA completa: la que mira 5.963 bien y 0 fallaron; la que
  escribe 234 bien y 0 fallaron. Los sondeos de la auditoría vueltos a correr contra el arreglo (copia local): cruces
  403 para el coordinador; guardar la cédula ajena 409×60 y después 429; el auxiliar 403 en toda la libreta con el
  plazo del Visor vencido; aprobar una foto ya no trae la ficha. Revisado en el navegador en computador y celular (la
  ventana «Plazo» de un Visor y el auxiliar bloqueado). Sin medición con la base grande: nada nuevo muestra, cuenta ni
  baja «de todos». Revisión rápida de seguridad: sin hallazgos nuevos. Falta subir a main (con «súbelo a main»).
- **14 dic 2026** — Seguridad, sesión B terminada (en la rama): 19 hallazgos confirmados (n.º 100 a 118), 3 por
  validar y 2 descartados, con la tabla B y la sección B de hallazgos; vueltos a probar contra main de hoy (el n.º 101
  ya lo arregló el punto 92). Ningún arreglo todavía.
- **14 dic 2026** — **Subido a main** con «cuando pase todo súbelo a main» (main no había avanzado; solo el punto 94,
  lo de seguridad sigue en la rama): el punto 94, fase 1, las palabras neutras para la gente de calle y la frase, el
  color y el fondo del modo discreto (ADR 0023). Pantallas 971 pruebas, lint (0 errores) y compilación bien; servidor
  lint (0 errores, los avisos de siempre) y compilación bien. QA completa: la que mira 5.957 bien y 0 fallaron; la que
  escribe 232 bien y 1 ajustada (el modo discreto esperaba `/look` sin la frase, el color y el fondo; su archivo otra
  vez, 8 de 8 bien). Chequeo de escala con la base grande, con el modo discreto y las palabras prendidos: la primera
  vuelta dio 97 revisadas, 1 en falla (Cumpleaños y edades en el celular, 11,9 s) y 7 avisos; esa pantalla sola dio lo
  mismo con el 94 apagado (13,3 s) y con main sin el 94 (10,6, 12,3 y 9,7 s; con el 94, 9,9, 10,3 y 9,4 s): no la
  causa el 94, está al borde de los 10 s en esta máquina. La vuelta completa repetida: 97 revisadas, 0 en falla y 6
  avisos, los de siempre (Consolidado y Cumpleaños y edades en los dos, Gráficas en el celular y Configuración). Las
  pantallas del gestor, el promotor y los demás de calle abren en 1 a 2 s en el celular lento, y mientras bajan las
  descargas grandes los demás esperan como mucho 48 ms. Revisado en el navegador en computador y celular (entrada,
  Super Admin, gestor, promotor y la línea del Admin). Revisión rápida de seguridad sin hallazgos.
- **14 dic 2026** — Punto 94 **subido a main** (solo documentos, con «dale, sube los documentos a main»): la
  propuesta de las palabras neutras para la gente de calle, con su maqueta y lo decidido (gestor, color, fondo y frase;
  la fachada descartada). Falta el «dale» para programar la fase 1; la puede hacer otra sesión.
- **14 dic 2026** — **Subido a main** con «dale, súbelo a main» (solo documentos; la QA no se repite). Punto 89
  prendido en producción: CloudFront delante de las fotos (llaves y distribución en Amazon
  por el Claude de Chrome; la llave privada, el usuario a mano en Railway). «Revisar conexión» con las 6 en ✅; las
  fotos de Revisión de fotos llegan todas juntas (la más lenta 3,8 s → 1,9 s).

- **14 dic 2026** — **Subido a main** con «dale, cuando pase la QA súbelo a main» (main no había avanzado): el punto
  93, los nombres en el mapa de los pedagogos (iniciales en cada bolita, «Ver nombres», el nombre al pasar el mouse y
  la lista con todos). Pantallas 958 pruebas, lint y compilación bien; QA completa: la que mira 320 bien y la que
  escribe 226 bien, 0 fallaron. Chequeo de escala con la base grande: 97 revisadas, 0 en falla y 5 avisos, los de
  siempre (Consolidado en el celular, Cumpleaños y edades en los dos, Gráficas en el celular y Configuración).
  Revisión rápida de seguridad sin hallazgos.
- **14 dic 2026** — Punto 93, en la rama (solo documentos): propuesta y maqueta de los nombres en el mapa de los
  pedagogos.
- **13 dic 2026** — **Subido a main** con «dale, súbelo a main» (main no había avanzado): el punto 92, campos
  obligatorios a la medida de cada persona, suspender coordinadores con sus líderes que digitan y los nombres con
  mayúscula inicial. QA completa sobre este código: la que mira 320 bien y 0 fallaron; la que escribe 222 bien y 1
  ajustada (su archivo otra vez, 4 de 4 bien). Chequeo de escala con la base grande, otra vez con los últimos cambios:
  97 revisadas, 0 en falla y 6 avisos: los de siempre (Consolidado y Cumpleaños y edades en los dos, Gráficas en el
  celular y Configuración); Consolidado en el computador dio 3,4 s y repetido 2,4 s (ese informe no cambió). Revisión
  rápida de seguridad sin hallazgos (anotada en `docs/seguridad/hallazgos.md`).
- **13 dic 2026** — Punto 92 (con «dale haz todo como me recomiendas»), en la rama: campos obligatorios a la medida de
  cada persona (coordinador con su ayudante, líder que digita y digitador; uno o muchos, con el código de seguridad) y
  la columna «Líderes que digitan»; el nombre abre la ficha en «Líderes que digitan»; al suspender o eliminar a un
  coordinador, la pregunta de qué hacer con sus líderes que digitan, el aviso en su pestaña y el ayudante cortado;
  los nombres con mayúscula inicial en todas las pantallas (en mayúsculas los informes, Excel, PDF y planillas).
  ADR 0022. Pruebas servidor 1.428 y pantallas 940; QA completa: la que mira 320 bien y 0 fallaron, la que escribe
  222 bien y 1 ajustada (su archivo otra vez 4 de 4 bien). Medido con la base grande: todo bien, y el chequeo de
  escala 0 en falla. Las pruebas encontraron 2 errores del servidor, arreglados con su prueba. Revisión rápida de
  seguridad sin hallazgos.
- **13 dic 2026** — **Subido a main** con «súbelo a main cuando termines» (main no había avanzado): el punto 91, el
  líder digita su propia gente si el Admin se lo prende. QA completa sobre este mismo código: la que mira 5.876 bien y
  la que escribe 222 bien, 0 fallaron. Chequeo de escala con la base grande: 97 revisadas, 0 en falla y 5 avisos, los
  de siempre. Revisión rápida de seguridad: sin hallazgos.
- **13 dic 2026** — Punto 91 (con «dale programa»), en la rama: el líder digita su propia gente si el Admin se lo
  prende (Digitadores › «Líderes que digitan», uno o muchos, con su plazo, sus cuentas y el mensaje de WhatsApp;
  coordinadores de confianza), con la pantalla del coordinador para el líder y la etiqueta «Puede digitar» para el
  coordinador. ADR 0021. Pruebas servidor 1.420 y pantallas 934, lint y compilación bien; QA nueva (5 pruebas) y QA
  completa: la que mira 5.876 bien y la que escribe 222 bien, 0 fallaron. La QA y la medición encontraron 5 cosas,
  arregladas. Medido con la base grande (3.000 líderes): todo «bien». Revisión rápida de seguridad sin hallazgos.
  Falta subirlo a main.
- **12 dic 2026** — Punto 91, en la rama `claude/dreamy-mendel-nnvhaw` (solo documentos): propuesta y maqueta de «el
  líder digita su propia gente», con las decisiones del usuario. Antes se unió main en la rama (puntos 89 y 90).

- **8 dic 2026** — **Subido a main** (con «Sí, súbelas a main», punto 90): las pruebas de carga y el disco del vigía
  (punto 88), CloudFront para las fotos (punto 89; apagado hasta poner sus variables) y el plan para terminar la fase 4
  de seguridad entre dos sesiones (`docs/seguridad/pasada-2.md`). Revisión rápida de seguridad de lo que sube: sin
  hallazgos, con tres observaciones (quitar «carga», cerrar `carga.admin1` cuando ya no se use y sumar la llave de
  CloudFront a la lista de cambio de claves). Pruebas:
  - QA que mira: 5.813 bien, 0 fallas (18 saltadas), sobre el mismo código;
  - QA que escribe: 217 bien, 0 fallas;
  - `qa/carga`: 47 bien; vigía: 31 bien;
  - chequeo de escala con la base grande: 95 revisadas, 0 fallas y 5 avisos, los de siempre (Consolidado en el
    celular, Cumpleaños y edades en los dos, Gráficas en el celular y Configuración).

  La primera vuelta del chequeo dio 2 fallas en «Repartir» de las actividades: a la base grande local le faltaba la
  actividad de coordinadores del punto 87. Se puso al día con `qa/escala/actividades-base.sql`, que se puede correr
  otra vez, y quedó bien.
- **7 dic 2026** — Punto 89, en la rama `claude/cloudfront-fotos`: las fotos se pueden ver por CloudFront con enlaces
  firmados (con las tres variables; sin ellas, S3 como siempre) y la revisión «CloudFront» en Super Admin › Respaldos ›
  «Revisar conexión». 13 pruebas nuevas; el servidor 1.405 bien, lint y compilación bien; QA completa 5.813 pasaron,
  0 fallaron, 18 saltadas. Falta crear CloudFront en Amazon (Claude de Chrome) y subirlo a main.
- **7 dic 2026** — Punto 88, en la rama `claude/dreamy-mendel-nnvhaw` (solo documentos): terminaron las pruebas de carga
  en producción. Pasaron jornada (300), pico (1.000) y aguante (8 h); el quiebre aguantó bien hasta 2.400 personas, sin
  fallas; el simulacro y las alarmas del vigía avisaron todas; 274.718 fotos subidas sin fallas; 1.397 cuentas de carga
  cerradas. Ocho recomendaciones esperando al usuario. Antes, en la misma rama: `fotos` y `cerrar` (`9ec4594`, 47
  pruebas de Node bien, probado en una copia local) y el arreglo del contador de bytes (`589325e`).
- **5 dic 2026** — **Subido a main** con «porfa sube el contexto a main»: solo documentos (este punto 88 y la
  especificación y tareas de las pruebas de carga en `docs/superpowers/`). El código de main no cambia (el del punto
  87, con la QA completa y el chequeo de escala del 3 dic); el arreglo del vigía y `qa/carga` siguen en la rama.
  Decisión del día: los datos de carga en la campaña aparte «CARGA PRUEBA», que se queda.

- **5 dic 2026** — Punto 88, en la rama del repositorio nuevo (corrió solo a las 2 a. m., como pidió el usuario): las
  pruebas de carga en `qa/carga/` (k6, la semilla de la campaña de carga, el simulacro de alarmas, las guardas, el
  Dockerfile para Railway y la especificación y tareas en `docs/superpowers/`). 26 pruebas de Node bien; probado en una
  copia local: siembra, humo, jornada corta, quiebre chico, simulacro y las guardas. Nada en producción todavía: falta
  que el Claude de Chrome cree la campaña y el servicio «carga». Fotos (hasta 500 mil) esperando la decisión del usuario.
- **5 dic 2026** — Punto 88 (nuevo), en la rama del repositorio nuevo: el vigía ya corre en producción (llegó «👀 Vigía
  encendido» al celular) y el arreglo del disco que se quedaba corto (363 MB contra 891,62 MB de la gráfica: ahora usa el
  mayor de los dos números de Railway; pruebas del vigía 31 bien). Recomendación sobre los límites de Railway (2 vCPU y
  4 GB), esperando al usuario. Falta verlo en Railway y subirlo a main.
- **3 dic 2026** — **Subido a main** con «súbelo a main» (main no había avanzado): punto 87, actividades para los
  coordinadores (él mismo, la pedagoga repartida en esa actividad o la oficina), «Repartir», «Para ti · Subir mi foto» y
  «Qué ve cada pedagogo» con «Solo Visitas» por defecto y cambiar a varios. QA completa sobre este mismo código: la que
  mira 5.793 bien, la que escribe 217 bien, 0 fallaron. Escala con la base grande: 95 revisadas, 0 en falla, 7 con aviso
  (los de siempre y Gráficas en el computador justo en el límite; ninguna de esta entrega). Revisión rápida de seguridad:
  sin hallazgos.
- **3 dic 2026** — Punto 87 (con «dale hazlo así»), en la rama: actividades para los coordinadores mismos (él mismo
  desde su usuario, la pedagoga que se le reparte en esa actividad sin tocar Pedagogía › Asignaciones, o la oficina),
  «Repartir» con cambiar a varios y «Traer lo de Pedagogía», «Para ti · Subir mi foto» en el celular del coordinador,
  y «Qué ve cada pedagogo» con «Solo Visitas» por defecto y cambiar a varios. Pruebas servidor 1.389 y pantallas 922,
  lint y compilación bien. QA completa: la que mira 5.793 bien, la que escribe 217 bien, 0 fallaron. Medido con la
  base grande: 13 pantallas sin aviso ni falla. Revisión rápida de seguridad sin hallazgos. Falta subirlo a main.
- **3 dic 2026** — Punto 87: sin rol nuevo (confirmado por el usuario) y la maqueta de la actividad para coordinadores
  y de «Qué ve cada pedagogo» (siete pantallas, en el lienzo). Solo este documento; no toca la app.
- **1 dic 2026** — **Subido a main** con «súbelo a main»: punto 86, campos obligatorios al digitar afiliados (tarjeta
  plegada en Cargas › Digitadores › Equipo que pide el código de seguridad, interruptores aparte para coordinadores y
  digitadores, en el Historial; los formularios no guardan sin lo pedido, también sin señal), la lista de barrios y ciudades
  que flota para que el primer clic en «Guardar» no se pierda, y la prueba `[act-una]` que esperaba poco. QA que mira 5.759
  bien, QA que escribe 214 bien, 0 fallaron; escala 0 en falla, 6 con aviso.
- **1 dic 2026** — Punto 85: borrador 3 del presupuesto, para 100.000 afiliados (total $97,56 M, ~$9,76 M al mes).
  Entregado al usuario; no toca la app.
- **1 dic 2026** — Punto 85: borrador 2 del presupuesto de la oficina de sistemas, con la digitación como bolsa por
  afiliados y la hoja «Ahorro con EVE» (ahorro $6,56 M; total $95,76 M). Entregado al usuario; no toca la app.
- **30 nov 2026** — Punto 85: borrador 1 del Excel «Presupuesto oficina de sistemas 2027» con las respuestas del
  usuario (total $124,6 M con 10 % de imprevistos). Entregado al usuario; no toca la app.
- **30 nov 2026** — Punto 85 (nuevo): análisis de la caja menor y de las necesidades de la campaña pasada y del
  inventario de la oficina, para el presupuesto de la oficina de sistemas; digitación ~$2,6 M al mes en promedio. Quedan
  preguntas para el usuario antes de armar el Excel. No toca la app.
- **30 nov 2026** — Excel de costos ajustado a un presupuesto de ~$500.000 a ~$600.000 al mes (punto 35): Google
  repartido en lo gratis, reserva fija de $320.000 y columna «Presupuesto al mes»; los precios de los servicios quedan
  como estaban. Solo el Excel (entregado al usuario) y este documento; no toca la app.
- **30 nov 2026** — **Subido a main** con «sube a main» (main no había avanzado desde el `de49284`, que ya estaba unido
  a esta rama). Sube: quitar el acceso o restablecer la clave de alguien sin cuenta responde «no tiene credenciales»
  (404) en vez de un error del servidor (con su prueba); el paso 0 de la pasada 2 de seguridad (los arreglos n.º 28 a 52
  se sostienen; fila en `docs/seguridad/hallazgos.md`); y las notas de las decisiones del usuario (sin aviso al celular
  para la libreta, las direcciones aproximadas a mano, el municipio en el Mapa de planeación). Pruebas: servidor 1.372
  y pantallas 912 bien, lint y compilación bien. QA completa sobre este mismo código: la que mira 5.733 bien y la que
  escribe 213 bien, 0 fallaron. Chequeo de escala con la base grande: 90 revisadas, 0 fallas y 6 avisos de los de
  siempre (Consolidado en computador y celular, Cumpleaños y edades en los dos, Gráficas en el celular y Configuración
  por sus elementos; nada de esta subida los toca).
- **30 nov 2026** — Seguridad n.º 68 (con «si dale»), subido a main (main no había avanzado): las reuniones que la
  libreta guarda para abrirlas sin señal (con cédulas y celulares de los asistentes) se guardan ahora con lo demás de
  cada persona, que se borra al salir y cuando entra otra; las copias guardadas como antes se borran donde hayan
  quedado; lo que falta subir sigue guardado hasta que vuelva su dueño. Prueba nueva (sin el arreglo, la reunión seguía
  ahí). Pantallas 912 pruebas, lint y compilación bien; el servidor no cambió. QA completa: la que mira 5.736 bien (0
  fallaron, 18 saltadas); la que escribe 213 bien, 0 fallaron. Chequeo de escala con la base grande: 90 revisadas, 0
  fallas y 5 avisos, los de siempre. Revisión rápida de seguridad: sin hallazgos. Ese mismo día arrancó la pasada 2
  completa (deep, con agentes), aprobada por el usuario; su estado y sus informes van fuera del repositorio.
- **29 nov 2026** — Seguridad: adelanto de la pasada 2 y hallazgo n.º 67 (con «continua con el tema de seguridad» y
  «arreglar el n.º 67»), subido a main (main no había avanzado). Mirados uno por uno los tres temas que el crítico de
  cobertura dejó obligatorios para la pasada 2: lo que el servidor hace antes de pedir la sesión y lo que se acumula en
  `public` son acotados; el doble clic de otra ventana ya está tapado (n.º 60). Confirmado y arreglado el n.º 67 (bajo):
  un 401 de un pedido en camino de la cuenta anterior ya no saca a quien entró después en la misma pestaña (`axios.js`,
  `endsCurrentSession`, con su prueba; sin el arreglo la lógica de antes sacaba a la nueva). Pantallas 911 pruebas
  (5 nuevas), lint y compilación bien; el servidor no cambió. QA completa: la que mira 5.735 bien (0 fallaron, 18
  saltadas); la que escribe 212 bien y la falla de reloj conocida en `[adm2-pantallas]`, sola bien. Chequeo de escala
  con la base grande: 90 revisadas, 0 fallas y 5 avisos, los de siempre. Falta la pasada 2 completa (deep), que es mucho
  más ancha que estos tres temas.
- **29 nov 2026** — Seguridad n.º 65 y 66, y dos generando cuentas a la vez (con «dale, arregla los tres y súbelo a
  main»), subido a main (main no había avanzado). Los informes de unos coordinadores: los turnos se reparten entre
  campañas, lo de quien ya se fue no se arma y hay tope de espera (la pantalla cancela al salir y muestra el aviso). La
  entrada: con un usuario que no existe se espera sin hacer el cálculo de la clave, y se revisan como mucho 32 a la vez.
  Generar cuentas: el usuario se elige justo antes de guardar y, si choca, otra vez. Medidas en la copia de la base
  grande en el punto 84 (B6, tercera vuelta). Pruebas: servidor 1.370 y pantallas 906 bien, lint y compilación bien;
  QA nueva `[cre-a-la-vez]` (sin el arreglo, 500). QA completa: la que mira 5.730 bien (0 fallaron, 18 saltadas); la
  que escribe 212 bien y 1 falla de reloj conocida en `[adm2-pantallas]` (activar los dos pasos del Admin justo cuando
  cambia el código de 30 s; no toca nada de esto), sola dos veces: bien. Chequeo de escala con la base grande: 90
  revisadas, 0 fallas y 6 avisos, los de siempre (Consolidado en computador 3,3 s y en el celular 4×, Cumpleaños y
  edades en los dos, Gráficas en el celular 4× y Configuración por elementos); las descargas grandes, los demás
  esperaron como mucho 44 ms. Revisión rápida de seguridad: sin hallazgos.
- **29 nov 2026** — Subido a main (con «Dale, aplícalo a Actividades y súbelo a main»; main no había avanzado): el
  punto 82 (transporte en el punto), lo pendiente que sube apenas vuelve la señal en Transporte y en Actividades del
  coordinador, los arreglos de las pruebas de la QA y los documentos desde la subida anterior. QA completa: la que mira
  5.713 bien (0 fallaron, 18 saltadas) y la que escribe 212 bien, 0 fallaron. Chequeo de escala con la base grande
  (`evecarga` rearmada: 266.500 afiliados en la tabla, 3.000 líderes, 300 coordinadores): 90 revisadas, 0 fallas y 5
  avisos, todos en pantallas que esta entrega no toca (Consolidado y Cumpleaños y edades en el celular 4×, Cumpleaños
  y edades en el computador por peso, Gráficas en el celular 4× y Configuración por elementos); las descargas
  grandes, los demás esperaron como mucho 51 ms. Revisión rápida de seguridad: sin hallazgos. `[act-crear]`, que
  aquí figuraba como «falla por tiempo («0 de 2»)», era la cédula de prueba del otro coordinador (ver arriba): queda
  arreglada.
- **29 nov 2026** — Actividades del coordinador (con «Dale, aplícalo a Actividades y súbelo a main»), en la rama: lo
  mismo que en Transporte; al volver la señal, la entrega pendiente sube enseguida aunque su foto haya quedado
  subiendo colgada, y cada pedido tiene su tiempo máximo. Pantallas 904 pruebas, lint y compilación bien; servidor
  1.356 bien; QA de Actividades 5 bien con la nueva `[act-sinsenal-foto]` (sin el arreglo falla: la entrega no llega
  en 15 s).
  - Máquina nueva otra vez (el contenedor se renovó): se rearmó el ambiente local (`evesim` con la campaña de prueba y
    la Edil, `campana-prueba.mjs`, el simulador de Amazon). La primera QA completa falló en cosas del ambiente y de
    las pruebas, no del cambio; se arreglaron las pruebas para que no dependan de la base de cada quien:
    - `[map-sin]` buscaba la campaña de prueba por un nombre fijo («QA Concejal»); ahora toma la del Admin de prueba.
    - `[act-crear]` buscaba «coord 642» y marcaba la primera casilla; el buscador también mira la cédula, y con algunos
      números de corrida la cédula de prueba del otro coordinador tenía esos números (fallaba 1 de cada 10). Ahora la
      elige por su nombre.
    - `[coo-lideres]` no aceptaba el panel del coordinador abierto en «Lo que no entró» sin nada rechazado («Todo lo
      que has enviado ha entrado…»).
    - `qa/datos/campana-prueba.mjs`: un llamador solo ve lo que le asignan; si no tiene nada, se le asigna un
      coordinador antes de registrar las llamadas (sin eso, la QA de Llamadas no tenía llamadas y una ruta daba 403).
    - Del ambiente: al coordinador de prueba se le prendieron «Mis líderes» y «Lo que no entró», y hay un digitador
      de afiliados (como en la base de antes); las saltadas volvieron a 18.
  - QA completa: la que mira 5.713 bien (0 fallaron, 18 saltadas); la que escribe 212 bien, 0 fallaron.
- **29 nov 2026** — Transporte, celular del punto (con «Dale»), en la rama: al volver la señal, lo pendiente sube
  enseguida aunque una subida haya quedado colgada (se corta y empieza otra), lo que se pide mientras otra va queda en
  fila, y cada pedido tiene su tiempo máximo. Pantallas 904 pruebas (5 nuevas de `oneAtATime`), lint y compilación
  bien; QA de transporte 13 bien con la nueva `[trp-sinsenal-foto]` (con la fila de antes falla). QA completa: la que
  mira 5.713 bien (0 fallaron, 18 saltadas) y la que escribe 211 bien, 0 fallaron.
- **29 nov 2026** — Punto 82 (transporte en el punto), en la rama, con «sí, dale con tus recomendaciones, una placa un
  líder»: entregar pide siempre el conductor y su celular (llenos con lo de la llegada o los recomendados); una placa
  es para un solo líder en el día en todos los puntos, y el carro sale solo de «Esperando líder» de los demás; el
  usuario del punto se crea solo con encargado; y el Admin deshace una entrega desde «El día», con motivo y en el
  Historial. Pruebas: servidor 1.356 y pantallas 899 bien, lint y compilación bien; QA de transporte 12 bien (con
  `[trp-conductor]`, `[trp-placa-dia]`, `[trp-encargado]` y `[trp-deshacer]`; con el código de antes falla); revisado
  en celular y computador con capturas. QA completa: la que mira 5.708 bien (0 fallaron, 18 saltadas) y la que escribe
  210 bien, 0 fallaron (en una corrida anterior falló una vez la prueba del celular del punto sin señal, por una foto
  que quedó subiendo al cortar la señal; se ajustó la prueba y quedó la propuesta anotada en el punto 82).
- **29 nov 2026** — B6, segunda vuelta de seguridad (con «sube a main y continúa»), medida en una copia de la base
  grande: el Excel enorme en Cargas queda «por validar» (n.º 64: usa unos 2,8 GB; depende de la memoria del servidor en
  Railway, anotado en `por-checar-al-montar.md`) y el respaldo de la noche, descartado (20,6 MB y 472 MB de memoria).
  Solo documentos; no cambia el código.
- **29 nov 2026** — **Subido a main** con «sube a main y continúa» (main no había avanzado desde la subida de A1, A2,
  A3 y el punto 81 de la otra sesión, que ya estaba unida a esta rama). Sube, del plan entre las dos sesiones (punto
  84): B3 segunda parte (el Mapa de planeación sin los puestos «solo la calle» y la carga inicial con el barrio), B4
  (Movimientos con qué ver y cuántos hay dentro del día), B5 (localidades agrupadas por municipio) y los arreglos de
  seguridad n.º 61, 62 y 63 (B6). QA completa sobre este mismo código (después solo cambiaron documentos): la que mira
  5.704 bien y la que escribe 209 bien, 0 fallaron. Chequeo de escala con la base grande: 90 revisadas, 0 fallas y 9
  avisos de los de siempre (Consolidado, Cumpleaños y «No encontrados» en computador y celular, Gráficas en el
  celular, Configuración por sus elementos y Afiliados en computador con 3,1 s, apenas sobre los 3 s; nada de esta
  subida los toca). Revisión rápida de seguridad sin hallazgos (sin rutas nuevas ni cambios de permisos; el SQL nuevo
  del mapa solo usa un valor fijo del código).
- **29 nov 2026** — Arreglos de seguridad n.º 61, 62 y 63 (B6 del punto 84, con «continúa»), en la rama: «Cruzar» ya
  no congela el servidor (el índice de los puestos se arma una vez y hay un cruce a la vez por campaña), «Comparar base
  externa» trae solo lo que se muestra y va de a una, y la explicación de «Marcar para eliminar» tiene tope de 500
  letras con un arranque que ya no trae las marcas a la memoria. Medido en una copia de la base grande (ver B6 en el
  punto 84). Pruebas: servidor 1.353 y pantallas 899 bien (las nuevas fallan sin el arreglo), lint y compilación bien;
  QA que escribe nueva `[cen-uno]` y el tope en `[pda-marcar]` (con captura en el celular). Revisión rápida de
  seguridad sin hallazgos. QA completa sobre este mismo código: la que mira 5.704 bien (0 fallaron, 18 saltadas) y la
  que escribe 209 bien, 0 fallaron.
- **29 nov 2026** — B5 (punto 84, con «2 si ahi»), en la rama: en el Mapa de planeación, con puestos en varios
  municipios, el filtro «Localidad» va agrupado por municipio con «Todo Barranquilla», «Todo Soledad»…, y al alejar el
  mapa sale una burbuja por municipio; al tocarla (el círculo o su nombre) se acerca a sus localidades. Arreglado de
  paso «Rte…» en lugar de «Norte…». Pantallas 893 pruebas bien; QA del mapa que escribe 6 bien (la nueva falla con la
  pantalla de antes); revisado en computador y celular; medido con la copia de la base grande (ver B5 en el punto 84).
  Después se unió main (A1, A2, A3 y el punto 81 de la otra sesión): pantallas 899 y servidor 1.341 bien, lint y
  compilación bien. QA completa: la que mira 5.692 bien (0 fallaron, 18 saltadas); la que escribe 207 bien y 1 falló
  (`[lib-anotar]`), que dependía de la hora: corrida a las 11:32 p. m. de Colombia, la reunión nueva («en una hora»)
  cayó mañana. Sola a las 12:02 a. m. pasó esa y falló `[lib-agregar]` (su reunión es de «hace una hora» y la busca en
  «Hoy»); a la 1:05 a. m. las 5 de la libreta pasaron. Ver la nota para la otra sesión en el punto 84.
- **29 nov 2026** — B4 (punto 84), en la rama: en Movimientos del Super Admin, el detalle del día trae los botones de
  qué ver con cuántos hay de cada cosa, y en el computador la lista del día baja sola dentro de su recuadro. Pantallas
  890 pruebas bien; QA de Movimientos 3 bien (la nueva falla con la pantalla de antes); revisado en computador y celular
  (capturas de la QA en la copia). QA completa: la que mira 5.679 bien (0 fallaron, 18 saltadas) y la que escribe 206
  bien, 0 fallaron.
- **29 nov 2026** — B3, segunda parte (punto 84, con «haz lo que sigue, sigue avanzando»), en la rama: el Mapa de
  planeación ya no pinta los puestos «solo la calle» (van a «Sin ubicar» con su motivo y dónde se ponen), y la carga
  inicial de puestos solo acepta la vía si queda cerca del barrio de la dirección. Pruebas: servidor 1.338 bien (las
  nuevas fallan sin el cambio), pantallas 889 bien; QA del mapa y de Distancia 8 bien; revisado en el navegador en
  computador y celular (el puesto de prueba quedó como estaba). QA completa: la que mira 5.678 bien (0 fallaron, 18
  saltadas) y la que escribe 206 bien, 0 fallaron. La carga inicial no se pudo correr contra OpenStreetMap (la red no
  lo deja): probada con sus funciones.
- **29 nov 2026** — **Subido a main** con «súbelo a main» (main no había avanzado desde el `c659fc9`, la subida de B1,
  B2 y la primera parte de B3 de la otra sesión, que ya estaba unida a esta rama). Sube, del plan entre las dos
  sesiones (punto 84): A1 (el coordinador con la misma página en todas las pestañas, las pestañas abajo, «Mis
  líderes», Transporte, Actividades, el formulario de digitar y la ventana de confirmar), A2 (el contacto nuevo del
  Visor con la foto en el formulario) y A3 (el número de «Mi libreta»), y el punto 81 (1) y (2) (Google Maps con la
  dirección limpia; en Pedagogía, qué tan exacta quedó cada líder y «Poner en el mapa»). QA completa sobre este mismo
  código (después solo cambiaron documentos): la que mira 5.677 bien y la que escribe 206 bien, 0 fallaron. Chequeo de
  escala con la base grande: 90 revisadas, 0 fallas y 5 avisos de los de siempre (Consolidado en el celular,
  Cumpleaños en computador y celular, Gráficas en el celular y Configuración por sus elementos; nada de esta subida
  los toca). Revisión rápida de seguridad sin hallazgos.
- **29 nov 2026** — Con «continúa con lo que te falta, los 5 puntos termínalos», en la rama (después de unir main con
  B1, B2 y la primera parte de B3 de la otra sesión):
  - **A1 partes 3 a 5** (punto 79): Transporte y Actividades del coordinador con las piezas comunes; el formulario de
    digitar (también en Cargas › Manual, el digitador y el verificador), las listas de barrio y ciudad, los botones de
    foto y la ventana de confirmar de toda la app, con los colores, bordes y botones en píldora de EVE.
  - **A3** (punto 83, n.º 4): el número de recordatorios de hoy o atrasados junto a «Mi libreta» y, en el celular, un
    punto rojo en el botón del menú (sin aviso al celular, que no se pidió).
  - **Punto 81, (1) y (2):** «Buscarlo en Google Maps ↗» con la dirección limpia; en el mapa de líderes de Pedagogía,
    qué tan exacta quedó cada ubicación, los aproximados con borde naranja punteado y «Poner en el mapa» para el Admin
    (ruta nueva, solo el Admin). De paso, el mapa de líderes manda solo lo que usa: de 4,2 MB a 1,2 MB con 3.000
    líderes. (3) decidido el 30 nov: se siguen poniendo a mano (ver el punto 81).
  - Pruebas: pantallas 895 y servidor 1.334 bien, lint y compilación bien; QA nueva `[lib-numero]` y `[ped-ubicar]`, y
    capturas del coordinador en Transporte y Actividades. QA completa sobre este mismo código: la que mira 5.677 bien y
    la que escribe 206 bien, 0 fallaron (en una corrida anterior falló una vez `[act-crear]` esperando «0 de 2», la que
    ya estaba anotada por tiempo; las 13 de Actividades solas pasaron). Chequeo de escala con la base grande: 90
    revisadas, 0 fallas y 5 avisos de los de siempre (Consolidado en el celular, Cumpleaños en computador y celular,
    Gráficas en el celular y Configuración por sus elementos); lo medido de cada cosa, en los puntos 79 y 81. Revisión
    rápida de seguridad sin hallazgos (`docs/seguridad/hallazgos.md`).
- **28 nov 2026** — A1 partes 1 y 2 del plan entre las dos sesiones (punto 79), en la rama, con «dale»: el coordinador
  (y su ayudante) con la misma página en todas las pestañas: el encabezado fijo con su foto, el nombre de la pestaña, el
  suyo y Salir; las pestañas abajo en el celular (en computador, debajo del encabezado) con ícono y número, en vez de
  «Qué ver»; «Ver como» en todas, y «Mis líderes» con la tarjeta, la fila, la etiqueta de estado, el aviso y la barra
  azul comunes (la cédula y el celular con «Llamar» al abrir el líder; sus afiliados de a 20). Piezas nuevas en
  `FieldUi.jsx` y `NoticeBox.jsx`; cambian `CoordinatorHome.jsx`, `CoordinatorDashboard.jsx` y `NoSignalBanner.jsx`;
  el servidor no cambia. La QA `[coo-filtros]` cambió a la lista nueva y abre un líder. Pantallas 883 pruebas (4
  nuevas de las piezas), lint y compilación bien; revisado en el navegador en celular y computador. QA completa: la
  que mira 5.645 bien y la que escribe 205 bien, 0 fallaron. Medido con la base grande (ver punto 79): «Mis líderes»
  1,4 s y «Digitar» 1,2 s en el celular lento, sin fallas ni avisos. Revisión rápida de seguridad: sin rutas ni nada
  nuevo guardado en el navegador; sin hallazgos.
- **28 nov 2026** — A2 del plan entre las dos sesiones (la observación n.º 1 de la prueba manual, punto 83),
  en la rama, con «dale»: el contacto nuevo del Visor lleva la foto (opcional) en el mismo formulario; al guardar, la
  ventana se cierra y la libreta dice «Contacto guardado, con su foto.» o «Contacto guardado.»; si la foto no sube, el
  contacto queda guardado y la ventana sigue abierta para volver a ponerla; sin señal, el contacto queda en el equipo y
  se avisa que la foto se pone cuando vuelva la señal (`ContactSheet.jsx`, `NotebookPanel.jsx`). La QA
  `[lib-contactos]` cambió a lo nuevo (foto en el formulario, la ventana se cierra, la foto queda con el contacto) y
  pasa con las otras de contactos; pantallas 879 pruebas, lint y compilación bien; revisado en el celular.
- **28 nov 2026** — **Subido a main** con «súbelo a main» (main traía solo el contexto de la otra sesión, con sus
  puntos 81 y 82; los de esta rama pasaron a 83, las observaciones de la prueba manual, y 84, el plan entre las dos
  sesiones). Sube, del plan: B1 (el mapa de «Nuevo punto» arranca en la ciudad del punto, no en Bogotá), B2 (la ayuda
  de la hora límite y el encargado del punto la ve en su celular) y la primera parte de B3 (los puestos con Google en
  dos intentos, solo en su municipio, y «Preguntarle a Google» para revisar antes de guardar). QA completa sobre este
  mismo código: la que mira 5.671 bien y la que escribe 205 bien, 0 fallaron. Chequeo de escala con la base grande: 90
  revisadas, 0 fallas y 8 avisos: los 7 de siempre (Consolidado y Cumpleaños en computador y celular, «No
  encontrados» y Gráficas en el celular, y Configuración por sus elementos) y Gráficas en el computador (pegada 1,0 s,
  en el límite; nada de esta subida toca informes ni gráficas). Lo de Transporte que cambió, sin avisos: «Puestos de
  votación» 1,7 s y 3 KB, «Puntos» 1,1 s.
- **28 nov 2026** — B3, primera parte (punto 84, con «dale, sigue con B3»): los puestos que salían lejos (punto 80).
  En «Poner el puesto en el mapa», lo naranja dice que lo dejó la carga inicial (solo por la calle), no Google, y
  «Preguntarle a Google» busca ese puesto ya y lo muestra en azul para revisarlo antes de guardar. «Buscar con
  Google» pregunta primero por la dirección y el municipio y después por el nombre, y solo guarda lo exacto en el
  municipio del puesto. Pruebas: servidor 1.331 bien (las nuevas de la búsqueda: 6 fallan con el código de antes), pantallas
  889 bien; QA de puestos, Google y costos 11 bien; revisado en el navegador en computador y celular con el Google de
  mentira (lo encontró, lo dejó para revisar sin guardar, y en otro municipio dijo que no lo encontró); el puesto de
  prueba y lo gastado de Google quedaron como estaban. Revisión rápida de seguridad sin hallazgos. QA completa: la que
  mira 5.671 bien (0 fallaron, 18 saltadas) y la que escribe 205 bien, 0 fallaron.
- **28 nov 2026** — Con «sí, que el encargado también vea la hora límite»: en el celular del encargado del punto,
  «Cómo va el punto» dice «Los líderes pueden llegar hasta las 6:30 a. m.» cuando el admin puso hora límite (el
  servidor ya se la mandaba). El texto de ayuda del Admin lo dice. Prueba en la QA del encargado (falla sin el cambio).
  Pantallas: 889 pruebas bien. La QA que mira, sobre el commit anterior (B1 y B2): 5.654 bien, 0 fallas.
  QA completa sobre este cambio: la que mira 5.655 bien (0 fallaron, 18 saltadas); la que escribe 199 bien y 2 que
  fallaron:
  - `[trp-dia]`: el texto de ayuda nuevo («…y el encargado del punto…») estaba dentro de la etiqueta del campo de la
    hora, así que «Encargado del punto» encontraba dos campos (y el nombre del campo de la hora quedaba larguísimo
    para los lectores de pantalla). Arreglado: la ayuda va fuera de la etiqueta, y la prueba revisa que el campo se
    llame solo «Hora límite de llegada».
  - `[act-crear]`: la de Actividades que falla por tiempo con todo corriendo («0 de 2», ya anotada; sin relación).
  Solas otra vez, las de transporte y actividades: 16 bien. Revisado en el celular del encargado (captura en la copia
  de la QA).
- **28 nov 2026** — B1 y B2 del plan (punto 84), en la rama: el mapa de «Nuevo punto» del Super Admin arranca en
  la ciudad del punto y la sigue mientras no se haya tocado el mapa (antes siempre en Bogotá); «Ver en el mapa», sin
  puntos ubicados, arranca en la ciudad. Debajo de la «Hora límite de llegada» del punto, el texto que dice qué es y que
  no cierra nada. Prueba nueva en la QA de transporte (falla con el código de antes: el mapa no se iba a Soledad).
  Pruebas: pantallas 888 y servidor 1.316 bien; QA de transporte 10 bien; revisado en el navegador en computador y
  celular. QA completa: corriendo al subir este cambio (los números van en la siguiente entrada).
- **28 nov 2026** — **Subido a main** con «sube a main lo que hemos hablado para que la otra sesión tenga contexto»
  (main no había avanzado desde el `d9cd3c6`). Solo `docs/contexto.md`: la página del flujo de Transporte (punto 34),
  las propuestas de los puntos 81 (ubicar direcciones con Google) y 82 (Transporte en el punto: conductor obligatorio,
  una placa un solo líder y el encargado antes del usuario), con sus preguntas al usuario, y lo ofrecido en la fase 4
  (punto 53). QA completa sobre este mismo código: la que mira 5.641 bien y la que escribe 205 bien, 0 fallaron (su
  copia se borró y `evesim` quedó como estaba). Chequeo de escala con la base grande: 90 revisadas, 0 fallas y 5
  avisos de los de siempre (Consolidado en el celular, Cumpleaños en computador y celular, Gráficas en el celular y
  Configuración por sus elementos).
- **28 nov 2026** — **Subido a main** con «sube a main los cambios de las maquetas, para que el otro Claude tenga
  contexto» (main no había avanzado desde el 30d399f). Sube los «por validar» 6 a 12 de la fase 4 de seguridad
  (n.º 53 a 60: verificar otra campaña e integrar; quitar el censo y el registro de fotos al integrar; la cola sin
  señal con otra persona, lo guardado en el equipo y los encabezados de las pantallas en `frontend-eve/vercel.json`)
  y los puntos 78 a 80 para la otra sesión: la hoja de casos de prueba manuales (78), la maqueta del coordinador
  unificado en el celular, que espera «dale» (79), y por qué un puesto sale lejos en «Poner el puesto en el mapa», con
  su propuesta (80). QA completa sobre este mismo código: la que mira 5.645 bien y la que escribe 205 bien, sin fallas.
  Chequeo de escala con la base grande: 90 revisadas, 0 fallas y 8 avisos: los 7 de siempre (Consolidado y Cumpleaños
  en computador y celular, «No encontrados» y Gráficas en el celular, y Configuración por sus elementos) y Distribución
  por Puesto en el celular lento (5,2 s contra el aviso de 5 s; carga lo mismo que el Consolidado y nada de esta subida
  toca los informes). Falta, al montar: ver en Vercel que salgan los encabezados (`docs/por-checar-al-montar.md`).
- **28 nov 2026** — Revisado por qué un puesto sale lejos en «Poner el puesto en el mapa» (punto 80): el punto es
  de la carga inicial con OpenStreetMap (solo la calle), no de Google, y el texto de la ventana lo atribuye mal.
  Propuesta de 4 cambios; sin cambios de código.
- **28 nov 2026** — Propuesta con maqueta (punto 79): el coordinador en el celular con la misma forma en todas las
  pestañas (un encabezado, pestañas abajo, las mismas tarjetas, filas, botones, etiquetas y avisos). Sin cambios de
  código; espera «dale».
- **28 nov 2026** — Casos de prueba manuales de toda la app (punto 78): una hoja compartida con 270 casos por
  módulo y 105 pasos de una campaña de 8 meses, cada uno con actor, funcionalidad, acción y resultado esperado, y
  dónde marcar si pasó. Sin cambios de código.
- **28 nov 2026** — Por validar 11 y 12 de la fase 4 (punto 53; pantallas), en la rama, con «dale, sigue con las
  pantallas»: los dos eran reales y quedan arreglados. Lo guardado sin señal ya no sigue subiendo con la cuenta de
  otra persona que entra en el mismo equipo mientras sube (n.º 58); lo escogido en Distancia y lo del punto de
  transporte se borran al salir y al entrar otra persona (n.º 59), y las pantallas ya no se dejan meter en un marco de
  otro sitio (`frontend-eve/vercel.json`, n.º 60; falta verlo en Vercel). QA completa: 5.645 + 205 bien, sin fallas.
- **28 nov 2026** — Por validar 8 a 10 de la fase 4 (punto 53; fotos, puestos y censo), en la rama, con «dale, sigue
  con fotos, puestos y censo»: quitarle el censo ya también borra la distancia a pie (que guardaba dónde queda el
  puesto; n.º 56), y el registro del servidor al integrar fotos ya no lleva la cédula (n.º 57). Los puestos que se arman
  solos se descartaron: no llevan nada de ninguna campaña. QA completa: 5.641 + 201 bien; 1 falló por tiempo (la libreta) y repetida pasa.
- **28 nov 2026** — Por validar 6 y 7 de la fase 4 (punto 53; verificar otra campaña e integrar), en la rama, con
  «dale, sigue con verificar otra campaña e integrar»: los cuatro casos eran reales (n.º 53, 54 y 55) y quedan
  arreglados. Lo aprobado para otro destino ya no entra al nuevo; una campaña de origen suspendida no la ve quien la
  verifica, y eliminada se le quita la verificación (restaurada, se vuelve a prender); lo que cambia después de verificar
  (también nacimiento, sexo y foto) vuelve a «por verificar». Medido con la base grande. QA completa: 5.640 + 200 bien; 1 falló por tiempo (Actividades) y repetida pasa.
- **28 nov 2026** — Página con el flujo de Transporte de hoy para probarlo (actores, día por día, una mañana de
  ejemplo y 24 pasos con lo esperado), sacada del código de main (punto 34). Solo documentos; el código no cambió.
- **28 nov 2026** — **Subido a main** con «sube a main para que la otra sesión pueda continuar» (main no había
  avanzado): los «por validar» 1 a 5 de la fase 4 (n.º 48 a 52: el Visor con el código, el auxiliar del Visor, el cupo de
  digitadores y los dos de respaldos). QA completa sobre este mismo código: la que mira 5.636 bien y la que escribe 191
  bien; 2 fallaron por tiempo (Actividades y los dos pasos del Super Admin), sin relación con estos cambios, y repetidas
  pasan. Chequeo de escala con la base grande: 90 revisadas, 0 fallas y los 7 avisos de siempre (Consolidado y
  Cumpleaños en computador y celular, «No encontrados» y Gráficas en el celular, y Configuración por sus elementos).
- **27 nov 2026** — Por validar 4 y 5 de la fase 4 (punto 53; respaldos), en la rama, con «dale, sigue con los de
  respaldos»: probados en la copia, los dos eran reales (n.º 51 y 52) y quedan arreglados. Restaurar un respaldo deja los
  datos como estaban pero lo de entrar como hoy (contraseñas, suspensiones, dos pasos y código de seguridad; las cuentas
  que hoy no están vuelven suspendidas), y un archivo con un número de campaña raro ya no se sube ni deja una campaña a
  medias. Cada arreglo con su prueba en la copia (fallaba antes, pasa después). QA completa: 5.636 + 191 bien; 2 fallaron por tiempo y solas pasan. Chequeo de escala: 0 fallas, los 7 avisos de siempre.
- **27 nov 2026** — Por validar 1 a 3 de la fase 4 (punto 53; cuentas y permisos), en la rama, con «dale, empieza por
  cuentas y permisos»: probados en la copia, los tres eran reales (n.º 48, 49 y 50) y quedan arreglados. Al Visor se le
  da contraseña nueva o se le recupera la cuenta solo con el código de seguridad (sus notas son privadas); el auxiliar
  del Visor ya no le borra contactos al Visor y con el Visor suspendido no usa nada de la libreta; el cupo de
  digitadores ya no se pasa con pedidos a la vez. Cada arreglo con su prueba en la copia (fallaba antes, pasa después).
  QA completa: 5.631 + 192 bien, 0 fallaron.
- **27 nov 2026** — Punto 77 en la rama, con «dale, hazlo así» sobre la maqueta: al integrar, los que ya se habían
  eliminado no entran salvo que el Admin marque «Que entre igual» (lo que él mismo aprobó al verificar entra);
  Validación › Afiliados eliminados siempre a la vista, con «Por revisar», «Volvieron a entrar» y «Siguen eliminados», filtros,
  Excel y «Eliminar otra vez» a varios con el código de seguridad; el modo planilla queda al prenderlo el Super Admin y
  pasar a directo pide el código. Medido con la base grande (40 mil eliminados sembrados y borrados): listas 60–200 ms,
  Excel 0,6 s, pantalla 0,9 s en computador y 1,5 s en celular 4×. QA completa: 5.606 + 165 bien
  (la única falla era de la prueba, arreglada). ADR 0020.
- **27 nov 2026** — **Subido a main** con «Sube a main» (main no había avanzado): el punto 76 (el vigía), el punto 77
  (los eliminados al integrar, Validación › Afiliados eliminados y el modo planilla por defecto), «Afiliados
  eliminados» en el menú, la placa de la dirección con el ejemplo «10» y las cinco tandas de arreglos de la fase 4 de
  seguridad (los 20 hallazgos de la pasada 1, n.º 28 a 47). QA completa sobre este mismo código: la que mira 5.622 bien
  y la que escribe 187 bien, 0 fallaron. Chequeo de escala con la base grande: 90 revisadas, 0 fallas y 7 avisos, los
  de siempre (Consolidado y Cumpleaños en computador y celular, «No encontrados» y Gráficas en el celular, y
  Configuración por sus elementos); la pantalla nueva, Afiliados eliminados, 1,0 s en computador y 1,5 s en celular.
- **27 nov 2026** — Tanda 5 de los arreglos de la fase 4 (punto 53; hallazgos n.º 45, 46 y 47, avisos al celular), en
  la rama, con «dale, sigue con la tanda 5»: el filtro de destinos de los avisos ya no se salta; en un navegador
  compartido los avisos son de quien los activó último; «Cerrar las otras» corta también los equipos con la sesión
  vencida; un equipo cerrado no vuelve a recibir a los 30 días. Con esto quedan arreglados los 20 hallazgos de la
  pasada 1 (n.º 28 a 47). Cada arreglo con su prueba en la copia (fallaba antes, pasa después). QA completa con las
  cinco tandas: 5.622 + 187 bien, 0 fallaron.
- **27 nov 2026** — Tanda 4 de los arreglos de la fase 4 (punto 53; hallazgos n.º 42 y 43, fotos), en la rama, con
  «dale, sigue con la tanda 4»: la foto del volante aprobada ya no la puede cambiar el líder con un permiso que pidió
  antes, y el coordinador ya no puede borrar la foto de su líder. Cada arreglo con su prueba en la copia (fallaba
  antes, pasa después).
- **27 nov 2026** — Tanda 3 de los arreglos de la fase 4 (punto 53; hallazgos n.º 40, 41 y 44, código y respaldos), en
  la rama, con «dale, sigue con la tanda 3»: el respaldo de antes de borrar va siempre, sin el código no se guarda
  ninguno, el tope de respaldos es por campaña y borrar una copia subida no se lleva las fotos de una campaña
  eliminada. Cada arreglo con su prueba en la copia (fallaba antes, pasa después).
- **27 nov 2026** — Tanda 2 de los arreglos de la fase 4 (punto 53; hallazgos n.º 34 a 39, datos de más), en la rama,
  con «dale, sigue con la tanda 2»: el mapa de los pedagogos ya no trae la cuenta; «Ver los N» solo de la gente que se
  verifica; «Soporte de EVE» en el rastro de eliminados y en «Restaurado por»; el líder no puede saber si un afiliado
  ajeno tiene foto; el archivo para instalar la app ya no cuenta la dirección neutra. Cada arreglo con su prueba en la
  copia (fallaba antes, pasa después). QA completa: 5.615 + 178 bien, 0 fallaron.
- **27 nov 2026** — Tanda 1 de los arreglos de la fase 4 (punto 53; hallazgos n.º 28 a 33, cuentas y entrada), en la
  rama, con «dale, hazlo así con la tanda 1»: las cuentas de Admin no se eliminan desde la campaña; «Generar
  credenciales» solo crea Coordinador y Líder, y solo para quien lo es; el pase se reconoce por el número de la cuenta;
  lo que se escribe al entrar ya no puede dejar sin su código (de seguridad o de dos pasos) a nadie; la sesión vencida o
  de otra cuenta no sirve, tampoco para el soporte. Cada arreglo con su prueba en la copia (fallaba antes, pasa
  después). QA completa: 5.613 + 172 bien, 0 fallaron. Antes, en la misma rama: «Afiliados eliminados» en el menú y la placa de la dirección con el ejemplo «10».
- **27 nov 2026** — Fase 4 de seguridad, pasada 1 (punto 53), por la sesión de `claude/dreamy-mendel-nnvhaw`: 20
  hallazgos confirmados en una copia local, anotados en `docs/seguridad/hallazgos.md` (n.º 28 a 47, sin datos ni pasos;
  gravedad provisional) con la corrida y lo que queda por validar. Sin cambios de código. El usuario decidió corregir
  ya, en tandas con su «dale», y dejar la pasada 2 para cuando la app esté casi terminada. Subido a main con «subelo a
  main», después de la QA completa sobre main `d92a373` más estos documentos: la que mira, 5.569 bien y 0 fallas (22
  saltadas); la que escribe, 166 bien y 0 fallas (su copia se borró y `evesim` quedó como estaba); escala con la base
  grande, 87 revisadas, 0 fallas y 6 avisos, los de siempre (Consolidado y Cumpleaños en computador y celular,
  Gráficas en el celular y Configuración por sus elementos).
- **26 nov 2026** — Punto 76 en la rama, con el plan aprobado: **el vigía** (`vigia/`), un servicio aparte de EVE que
  cada minuto mira Railway, Postgres y que EVE responda, y avisa al celular por ntfy (aviso, crítico, normal otra vez,
  resumen diario). Usuario de Postgres solo de monitoreo (`pg_monitor`). 27 pruebas; probado en local con el Postgres
  local y un ntfy de mentira (conexiones, bloqueo, consulta larga, clave mala). La lista de avisos de cada consola
  (Railway, Amazon, Google, Vercel) y cómo montarlo, en `por-checar-al-montar.md`; ADR 0019. EVE no cambió. Por
  validar al montar: los nombres de la API de Railway.
- **26 nov 2026** — Punto 75 en la rama, con «dale hazlo»: todos los buscadores palabra por palabra, en cualquier orden y
  sin tildes («ana robles» encuentra a Ana Patricia Robles), con la misma regla en las pantallas y en el servidor, y
  buscador en Credenciales › «Coordinadores sin credenciales». Medido con la base grande (dos palabras en Afiliados
  25 ms; 20 a la vez 0,4 s). Revisión rápida de seguridad: el tope de 8 palabras. QA completa 5.573 + 166 bien (la
  que escribe encontró que «49-1» se juntaba como cédula: arreglado), escala 0 fallas y los 7 avisos de siempre.
  **Subido a main**, con las notas de los puntos 48 y 52 que esperaban en la rama.

- **25 nov 2026** — Arreglos de los hallazgos n.º 8, 9 y 10 en la rama, con «subelo a main y continua» y «dale continua
  con los arreglos» (la segunda y la tercera de las 4 entregas, juntas en una QA): el usuario único de verdad entre
  campañas (la base aparta cada usuario; sin `POST /users`), el puesto movido solo para la campaña que lo movió y la
  verificación de otra campaña con su destino. Sondeos en copias: 10 de 10 (n.º 8) y 14 de 14 (n.º 9 y 10); servidor
  1.261 y pantallas 856 pruebas; QA completa: la que mira 5.550 bien y la que escribe 165 bien, 0 fallaron (con
  `[tra-puesto]` al día). Chequeo de escala con la base grande: 87 revisadas, 0 fallas y los mismos 7 avisos. Al
  medir se encontró y arregló que el servidor no arrancaba con la base grande (el candado de la lista de usuarios
  chocaba con el del índice de búsqueda); de paso, restaurar una campaña borrada ya no choca con su índice de búsqueda.
  Revisión rápida de seguridad: sin hallazgos. Punto 53. **Subido a main** con «súbelo a main y continúa» (main no
  había cambiado; la QA y el chequeo de escala son de este mismo código).
- **24 nov 2026** — Arreglo de los hallazgos n.º 3 y 4 en la rama, con «Dale continúa con los arreglos» (la primera de
  4 entregas: 3 y 4; 8; 9 y 10; 5): el número de una campaña borrada no se vuelve a usar (el contador solo sube) y
  restaurar no confía en el archivo (de lo compartido solo puestos, censo a mano y barrios; sin fotos de otra
  campaña, y la ventana dice cuántas se quitaron). Sondeo en una copia 19 de 19 bien; servidor 1.251 y pantallas 856
  pruebas; QA completa: la que mira 5.540 bien y la que escribe 165 bien, 0 fallaron. Medido con la base grande: 272 ms
  dentro de la restauración. Punto 53. **Subido a main** con «subelo a main y continua» (main no había cambiado; la
  QA es de este mismo código). Chequeo de escala con la base grande: 87 revisadas, 0 fallas y 7 avisos: los 5 de
  siempre más «Consolidado» en el computador (3,1 s; el aviso es desde 3 s) y «No encontrados» en el celular (7,9 s,
  974 KB), repetidos solos con el mismo resultado. No es por este cambio (no toca los informes): la base grande ya
  está cruzada con el censo (73.581 no encontrados, el 26 %; el 24 nov tenía 0). Con 58.880 el punto 71 midió 6,4 s
  en el celular: es el mismo caso, con más datos. Revisión rápida de seguridad: sin hallazgos.
- **24 nov 2026** — Punto 72 (arreglos de los hallazgos n.º 22 a 25), en la rama, con «dale, arregla los 4». QA
  completa: la que mira, servidor 1.238 y pantallas 850 pruebas, la API y 314 recorridos en el navegador bien (22
  saltadas, las de siempre); la que escribe 165 bien, 0 fallaron (con las 3 nuevas de `72-costos.spec.mjs`). Chequeo de
  escala con la base grande: 87 revisadas, 0 fallas y los 5 avisos de siempre. Medido en la copia de la base grande
  (punto 72): 8 informes grandes a la vez ya no hacen esperar a los demás más de 0,7 s (antes 5,6 s) ni pasan de 900
  MB (antes 2 GB). Pedagogía › Mapa revisada en computador y celular. Revisión rápida de seguridad: sin hallazgos.
  Subido a main con «súbelo a main» (main no había cambiado; la QA y el chequeo de escala son de este mismo código).
- **24 nov 2026** — Punto 71 («No encontrados» con muchos no encontrados) y el resumen del área 8 subidos a main, con
  «sube el 71 a main». QA completa: la que mira, servidor 1.225 y pantallas 846 pruebas, la API y 314 recorridos en el
  navegador bien (22 saltadas, las de siempre); la que escribe 162 bien, 0 fallaron. Chequeo de escala con la base
  grande: 87 revisadas, 0 fallas y los 5 avisos de siempre (Consolidado y Gráficas en el celular, Cumpleaños ×2,
  Configuración); «No encontrados» 1,1 s en computador y 2,0 s en celular, 153 KB. Revisión rápida de seguridad: sin
  hallazgos. Los arreglos de los n.º 22 a 25 (punto 72) siguen en la rama.
- **24 nov 2026** — Lo que pidió la otra sesión (su nota del 24 nov), en la rama `claude/dreamy-mendel-nnvhaw`:
  (1) punto 71, «No encontrados» con muchos no encontrados: en la copia con 58.880, 1,33 → 0,97 MB y en el celular
  9,0 → 6,4 s (ya no falla). (2) Área 8 de la auditoría (costos y abuso), con el skill de seguridad, sin agentes y
  sobre la copia local de la base grande con un Google de mentira: 4 confirmados, n.º 22 y 24 medios, n.º 23 y 25
  bajos (`docs/seguridad/hallazgos.md`, punto 53). Los informes completos quedaron fuera del repositorio. Ninguno se
  arregla sin el «dale» del usuario.
- **24 nov 2026** — Arreglos de los hallazgos n.º 26, 7, 6 y 27 subidos a main, con «Si» (a «¿Subo a main, sigo con el
  n.º 3, o las dos cosas?»). QA completa: la que mira 5.533 bien y la que escribe 165 bien, 0 fallaron. Chequeo de escala
  con la base grande: 87 revisadas, la falla que ya está en main («No encontrados» en el celular, 11,3 s y ahora 842 KB;
  de la otra sesión) y avisos: los de siempre y tres de las primeras pantallas medidas con el servidor recién arrancado
  (Inicio, Organización › Afiliados y Digitadores en el computador), que repetidas dieron bien (1,1 s, 1,3 s y 1,6 s).
  Revisión rápida de seguridad: sin hallazgos. Main no había cambiado.
- **24 nov 2026** — Arreglo de los hallazgos n.º 6 y 27 en la rama, con «dale»: la memoria de 30 s de las listas se
  borra al entrar, al salir y al cambiar de rol; cada pestaña se actualiza si en otra se entra con otra cuenta, y va a la
  entrada si en otra se sale. Punto 53.
- **24 nov 2026** — Lo que había quedado del área 1 (varias pestañas): 1 confirmado bajo (n.º 27); el n.º 7 queda
  arreglado con el 26, el n.º 11 era el mismo caso del 20, y del n.º 6 queda la memoria de 30 s de las listas. Punto 53.
- **24 nov 2026** — Arreglo del hallazgo n.º 26 en la rama, con «si dale»: en producción el servidor no arranca sin
  `JWT_SECRET` ni `SUPERADMIN_2FA_KEY`, y los pases de las cuentas que ven todo (y el de soporte) exigen su sesión
  abierta: ni con la llave se puede fabricar uno. Punto 53.
- **24 nov 2026** — Auditoría de seguridad, área 9 (servidor y montaje), con «mira los cambios y continua con la 9»
  (antes se trajo main: el punto 71 y el área 8 de la otra sesión, con sus arreglos n.º 22 a 25): 1 confirmado alto
  (n.º 26: sin `JWT_SECRET` el servidor usa una llave del código y se puede fabricar un pase de Super Admin) y
  observaciones de montaje. Punto 53. Solo documentos; el arreglo espera el «dale».
- **24 nov 2026** — Arreglo de los hallazgos n.º 20 y 21 subido a main, con «súbelo a main». QA completa: la que mira
  5.499 bien, 0 fallaron; la que escribe 160 bien y 1 falla del chequeo nuevo (la prueba, no la app), rehecho y las 11
  de transporte bien. Servidor 1.223 y pantallas 846 pruebas, lint y compilación bien. Chequeo de escala con la base
  grande: 87 revisadas, la falla que ya está en main («No encontrados» en el celular, de la otra sesión) y los avisos
  de siempre (este cambio no toca esas pantallas). Revisión rápida de seguridad: sin hallazgos. El área 8 de la
  auditoría queda para la otra sesión (el usuario: «el área 8 se lo voy a dejar al otro»; §4 del plan).
- **24 nov 2026** — Arreglo de los hallazgos n.º 20 y 21 en la rama, con «dale, arregla el 20 y el 21»: los avisos al
  celular quedan atados a la sesión y a la versión de la cuenta con que se activaron (al salir, cerrar la sesión o
  cambiar la clave, ese equipo ya no los recibe); al salir, la app los quita; el aviso al Admin, sin EVE en modo
  discreto. Punto 53.
- **24 nov 2026** — Auditoría de seguridad, área 7 (pantallas), con «dale, después sigue con el área 7»: 2
  confirmados bajos (n.º 20: los avisos de transporte siguen llegando al equipo después de salir; n.º 21: en modo
  discreto, el aviso al Admin sale con el ícono de EVE); lo demás, bien. Punto 53. Solo documentos; los arreglos esperan
  el «dale».
- **24 nov 2026** — Arreglo del hallazgo n.º 19 subido a main, con «súbelo a main cuando pase la QA». QA completa: la
  que mira 5.492 bien y la que escribe 161 bien, 0 fallaron (la primera vez la que escribe no arrancó: al reiniciarse el
  contenedor, el simulador de Amazon no creó el lugar de las fotos; se creó y se repitió todo). Servidor 1.219 y
  pantallas 843 pruebas, lint y compilación bien. Chequeo de escala con la base grande: 87 revisadas, 1 falla que ya
  está en main («No encontrados» en el celular, 12,1 s; la tiene la otra sesión) y 8 avisos: los de siempre
  (Consolidado, Cumpleaños, No encontrados en el computador, Gráficas en el celular, Configuración) y «Distribución por
  puesto» en el celular (5,1 s, al borde; este cambio no toca los informes y pesa lo mismo). Revisión rápida de
  seguridad: sin hallazgos. Main no había cambiado.
- **24 nov 2026** — Arreglo del hallazgo n.º 19 en la rama, con «dale, hazlo así» (tope de 500 MB a pedido del
  usuario): las cargas de archivos a un temporal en disco con tope y aviso, topes a lo que devuelve el lector de Excel y
  el lector sin las llaves del servidor. En una copia, la memoria del servidor ya no sube. Punto 53.
- **24 nov 2026** — Auditoría de seguridad, área 5 (archivos), con «dale, sigue con el área 5»: 1 confirmado (n.º 19,
  medio: 7 cargas reciben el archivo en la memoria del servidor sin tope de tamaño) y 2 observaciones; lo demás, bien.
  Punto 53. Solo documentos; el arreglo espera el «dale».
- **24 nov 2026** — Arreglos de seguridad n.º 15, 16 y 17 subidos a main, con «Dale hazlo sube a main y los
  arreglos» (punto 53): el código de seguridad con un solo contador de intentos; todas las contraseñas que genera EVE
  con el generador seguro; la entrada ya no deja saber si un usuario existe («campaña suspendida» solo con la clave
  buena y el mismo tiempo con un usuario que no existe). Servidor 1.211 pruebas, compila; QA completa: la que mira
  5.479 bien, la que escribe 161 bien, 0 fallaron. Chequeo de escala con la base grande: 87 revisadas, 7 avisos ya
  conocidos (Consolidado, Cumpleaños, No encontrados en el computador, Gráficas en el celular y Configuración) y 1 falla
  que no viene de estos arreglos: «No encontrados» en el celular (11,3 s, 1,4 MB), la misma que da main en esta base;
  la tiene la otra sesión. Revisión rápida de seguridad: sin hallazgos. En la misma tanda, el **área 6 de la
  auditoría (descargas e informes)**: sin hallazgos (n.º 18 descartado).
- **24 nov 2026** — Arreglo del hallazgo n.º 15 en la rama: el código de seguridad con un solo contador de intentos
  para todo lo que lo pide (5 malos, 15 minutos de espera en todos, y el 5.º al Historial). Punto 53.
- **24 nov 2026** — Punto 70 (dirección sin placa) subido a main, con «súbelo a main». Antes se trajo main (el arreglo
  del guardia de roles y la auditoría del área 3 de la otra sesión; solo chocó el historial de este archivo) y se volvió
  a mirar justo antes de subir: sin nada nuevo. Con todo junto: servidor 1.200 y pantallas 841 pruebas, lint y
  compilación bien; QA completa 5.466 bien, 0 fallaron (la que escribe de cargas, 32 bien, con `[car-esquina]`).
  Chequeo de escala con la base grande de esta sesión: 87 revisadas, 0 fallas y los 5 avisos conocidos (Consolidado y
  Cumpleaños, punto 68; Gráficas en el celular y Configuración). Revisión rápida de seguridad: sin hallazgos. Queda para
  esta sesión, como pidió la otra: «No encontrados» con muchos no encontrados (en su base grande, 1,4 MB y 10–11 s en
  el celular; en la de esta sesión nadie está cruzado y no se ve).
- **24 nov 2026** — Punto 70 (dirección sin placa, una esquina), en la rama: al digitar ya se puede guardar «Calle 68
  # 72» («CALLE 68 #72»); la placa es opcional en las pantallas y en el servidor, y lo que ya se reconocía sale igual
  (568.064 direcciones revisadas). QA que escribe `[car-esquina]`.
- **24 nov 2026** — Arreglo del guardia de roles (lee también el `@Roles` del controlador) y la auditoría del área 3
  subidos a main, con «súbelo a main». Main no había cambiado. QA completa: la que mira 5.457 bien (0 fallaron), la
  que escribe 159 bien y 1 de reloj repetida bien. Revisión rápida de seguridad: sin hallazgos. Chequeo de escala con
  la base grande: 1 falla, «No encontrados» en el celular (10–11 s), **igual con el código de main sin el cambio** en
  la base grande de esta sesión (ahí ese informe baja 1,4 MB; en la medición del punto 68, 140–160 KB): no viene del
  guardia; queda para la sesión de los informes revisar por qué en esta base trae tanto. Los 7 avisos: Consolidado,
  Cumpleaños y No encontrados en computador y celular, Gráficas en el celular y Configuración.
- **24 nov 2026** — Auditoría de seguridad, área 3 (entrada y sesiones) terminada en la rama: 3 confirmados (n.º 15,
  medio, el código de seguridad se puede adivinar probando en las rutas de borrar; n.º 16 y 17, bajos), cada uno con
  su propuesta. Arreglo del guardia de roles en la rama, con la QA completa (punto 53).
- **23 nov 2026** — Punto 68 (aligerar los informes, las 3 partes) y punto 69 (cómo trabajan las dos sesiones) subidos
  a main, con «cuando pase súbelo a main». Antes se trajo main (los arreglos n.º 13 y 14 y las áreas 2 y 4 de la otra
  sesión; solo chocó el historial de este archivo) y se volvió a mirar justo antes de subir: sin nada nuevo. Con todo
  junto: servidor 1.194 y pantallas 835 pruebas, lint y compilación bien; QA completa 5.454 bien, 0 fallaron. Chequeo de
  escala completo con la base grande: 87 revisadas, **0 fallas** (eran 15 desde el punto 59) y 5 avisos: Consolidado en
  el celular (quieta 2,1 s) y Cumpleaños (3,2 MB; quieta 3,3 s en el celular), explicados en el punto 68, y Gráficas en
  el celular y Configuración, que venían de antes; los Excel grandes, sin que los demás esperen (47 ms lo máximo).
  Revisión rápida de seguridad: sin hallazgos (fila en `docs/seguridad/hallazgos.md`). Desde aquí la sesión de
  seguridad puede seguir con el área 6 y el arreglo del n.º 6 (punto 69).
- **23 nov 2026** — Punto 69 (cómo trabajan las dos sesiones), aprobado: la de `claude/ecstatic-maxwell-ky0tyy` queda
  con la seguridad y la de `claude/dreamy-mendel-nnvhaw` con lo demás de la app; el área 6 y el arreglo del n.º 6,
  después de que el punto 68 esté en main. Respuestas: «sí» al arreglo del guardia de roles (lo hace la sesión de
  seguridad) y el Supervisor sigue editando y borrando en Organización. Main traído a la rama (solo chocó el historial
  de este archivo). Se pusieron al día el §2, la tabla de roles (§3), el punto 53 y `docs/plan-seguridad.md`.
- **23 nov 2026** — Punto 68, parte 3 (los listados, primero el coordinador), en la rama: General de afiliados,
  Planillas, General por coordinador, Por líder y No encontrados abren con 140–160 KB en vez de 5,2 MB y traen solo
  la gente de lo marcado; Cumpleaños, 3,2 MB sin direcciones; pasando de 50 mil afiliados, una ventana avisa. Chequeo
  de escala de Informes: 0 fallas (eran 15) y 3 avisos explicados. Servidor 1.180 y pantallas 835 pruebas; QA nueva
  `[inf-de-quien]`; QA completa 5.439, 0 fallaron.
- **23 nov 2026** — Punto 68, partes 1 y 2 (aligerar los informes), en la rama: los 7 informes que cuentan bajan solo
  sus columnas (0,9 o 1,7 MB en vez de 5,2 MB) y ya no se pegan Resumen general (15 s) ni Totales por coordinador (17 s
  en celular); General de afiliados, de 47 a 17 s en celular. Del chequeo de escala quedan 7 de las 15 fallas, las de
  los listados (parte 3, con maqueta por aprobar). Servidor 1.172 y pantallas 828 pruebas; QA completa 5.422, 0
  fallaron.
- **23 nov 2026** — Auditoría de seguridad, área 2 (permisos por rol) terminada en la rama: sin hallazgos (3.718
  intentos de escribir con un rol sin permiso, todos 403) y dos observaciones (punto 53).
- **23 nov 2026** — Arreglos de los hallazgos n.º 13 (el servidor ya no publica `uploads/`) y n.º 14 (filtro de
  errores sin datos de personas, `safeError` y la fecha de nacimiento mala con aviso claro) subidos a main, con
  «súbelo a main» (punto 53). Main no había cambiado. QA completa: la que mira 5.433 bien (0 fallaron); la que
  escribe 156 bien y la de activar los dos pasos, repetida, 6 bien. Chequeo de escala con la base grande: 14 fallas,
  todas de los informes que está aligerando la otra sesión (antes eran 15), y 3 avisos (Gráficas en el celular,
  Configuración y Totales por coordinador), la excepción ya conocida. Revisión rápida de seguridad: sin hallazgos.
- **23 nov 2026** — Auditoría de seguridad, área 4 (datos sensibles) terminada en la rama, sin arreglar nada (la
  auditoría no arregla): 2 confirmados, n.º 13 (alto, el censo en `/uploads` sin sesión) y n.º 14 (medio, un error
  de la base deja cédula, nombre, celular y dirección en el registro del servidor); lo demás, limpio (punto 53).
  Cada arreglo espera su «dale».
- **23 nov 2026** — Punto 67 (quitarle el cruce con el censo a una campaña, ADR 0018) subido a main, con «súbelo a
  main». Main avanzó dos veces mientras tanto (puntos 65 y 66 de la otra sesión): se trajo cada vez a la rama (solo
  chocaron el contexto y el índice de ADR) y este pasó de 66 a 67. Con todo junto: servidor 1.171 y pantallas 823
  pruebas, lint y compilación bien; QA completa 5.410 y luego 5.416, 0 fallaron; la que escribe 159 (antes de traer
  main). Medido con la base grande: quitarle el censo a 266.500 tarda 9,1 s sin que los demás lo noten; devolverlo (el
  cruce) 11,1 s. Chequeo de escala: las mismas 15 fallas de los informes de antes (punto 59), nada nuevo. Revisión
  rápida de seguridad sin hallazgos.

- **23 nov 2026** — Punto 66 (la foto del volante del líder vuelve después de «Borrar TODO») subido a main, con
  «súbelo a main» (main no había avanzado). Revisión rápida de seguridad (fase 3): sin hallazgos nuevos (toca el caso
  del n.º 3, que sigue abierto). Servidor 1.154 pruebas, lint y compilación bien; la QA nueva `[con-fotos-vuelven]`
  falla sin el arreglo y pasa con él. QA completa: la que escribe 157 bien; la que mira 5.387 bien y 1 que falló sin
  relación con el cambio (la QA tomaba como «guardar» `POST /notebook/faces`, que solo lee las caras de la libreta del
  Visor; se agregó a las que leen y esa prueba pasó en computador y celular). Chequeo de escala con la base grande: 76
  revisadas, 15 en falla (los informes de antes, punto 59) y 3 avisos (Gráficas y Configuración); se subió con esa
  excepción ya conocida.
- **23 nov 2026** — Punto 65 (carros recomendados) subido a main, con «súbelo a main». Main había avanzado con
  Actividades (punto 64, ADR 0016): se trajo a la rama y lo de los carros recomendados pasó a punto 65 y ADR 0017.
  Revisión rápida de seguridad (fase 3) sobre la rama contra main: sin hallazgos. Con todo junto: servidor 1.148 pruebas
  y pantallas 822, lint y compilación bien; QA completa: la que mira 5.382 bien y la que escribe 156 bien (0 fallaron).
  Chequeo de escala con la base grande: 76 revisadas; Transporte (también «Carros recomendados» en el celular, 2,0 s)
  bien; 15 en falla, los mismos informes de antes (punto 59), y 3 avisos (Gráficas y Configuración). Las 5 pantallas de
  Actividades fallaban porque a la base grande local le faltaba `qa/escala/actividades-base.sql`: con ella, las 6
  pasaron (1,0–2,0 s). Se subió con la misma excepción ya conocida por el usuario (informes pendientes de aligerar).
- **22 nov 2026** — Punto 65 (en la rama; ADR 0017): «Carros recomendados» en vez de «carros de confianza»: el Admin
  escoge quién recomienda (todos o los que escoja), sin tope y sin restarse del número, con la cédula del conductor,
  la placa una sola vez en la campaña, el Admin también agrega («La campaña»), el Excel nuevo y el punto con «Recomendado
  por …». Medido con la base grande (300 coordinadores y 3.000 carros de prueba, borrados después): todo bajo 2 s en el
  celular lento. Servidor 1.127 pruebas y pantallas 813, lint y compilación bien; visto en computador y celular. QA
  completa: la que mira 5.212 bien y la que escribe 144 bien (0 fallaron).
- **21 nov 2026** — Punto 64 (Actividades con los líderes) hecho en la rama `claude/dreamy-mendel-nnvhaw`, con «hazlo
  con las reglas actuales» sobre la maqueta; ADR 0016. Revisión rápida de seguridad sin hallazgos (se cerraron dos
  casos antes de subir). QA completa: solo lectura 5.358 pasaron y 0 fallaron; la que escribe, todo bien con lo de
  Actividades arreglado (13 de 13). Medido con la base grande (266.500 afiliados, 3.000 líderes, 4.800 entregas):
  todo «bien», 0,8–2,0 s. **Subido a main** con «súbelo a main», después de repetir la QA completa con el código
  final (5.358 pasaron, 0 fallaron) y el chequeo de escala completo: 15 fallas, todas de los informes de antes (punto
  59), ninguna de esta entrega.
- **20 nov 2026** — Presupuesto mensual de la app a máxima capacidad (punto 35, actualizado): Excel con fórmulas para
  enero a octubre de 2027 (supuestos editables, mes a mes, resumen y techo), entregado al usuario fuera del
  repositorio. Esperado ~$436.000 al mes y techo ~$932.000. No incluye el personal.

- **20 nov 2026** — Puntos 62 y 63 subidos a main, con «súbelo a main» (main no había avanzado). Antes, la revisión
  rápida de seguridad (fase 3): las rutas del ícono solo del Super Admin, la de las imágenes sin sesión sirve solo
  los cinco tamaños como PNG con `nosniff` y de memoria, el servidor revisa que sean PNG del tamaño justo y no muy
  pesados; sin hallazgos. QA completa con todo (5.190 + 144, 0 fallaron). Chequeo de escala con la base grande: 64
  revisadas, 14 en falla y 4 avisos, los mismos informes pesados de antes (Totales por coordinador pasó de falla a
  aviso) y Gráficas y Configuración con aviso; este cambio no toca esas pantallas. Se subió con la misma excepción ya
  conocida por el usuario.
- **20 nov 2026** — Puntos 62 y 63 (en la rama; ADR 0015): el modo discreto plegado en una línea arriba de las
  campañas (y el aviso del Admin, con «Ver más»), el ícono que se puede cambiar (galería de 12 dibujos y 8 colores, o
  una imagen propia recortada) y «Nada: solo el formulario para entrar». Servidor 1.127 pruebas, pantallas 811, lint
  y compilación bien; visto en computador y celular. QA completa: la que mira 5.190 bien y la que escribe 144 bien
  (0 fallaron).
- **20 nov 2026** — Punto 61 subido a main, con «SUBELO A MAIN» (main no había avanzado). Antes, la revisión rápida de
  seguridad (fase 3) sobre la rama contra main: rutas nuevas solo del Super Admin, `/look` sin sesión dice lo mismo que
  la entrada y no cuenta la dirección neutra, el nombre neutro validado y escapado, la ruta nueva de la Edil solo lee;
  sin hallazgos. QA completa con todo (5.165 + 142, 0 fallaron). Chequeo de escala con la base grande: 64 revisadas,
  15 en falla y 3 avisos, los mismos informes de antes (la tabla completa de 6,3 MB; General de afiliados pegada 12 s
  en computador y 57 s en el celular) y Gráficas y Configuración con aviso; este punto no cambia ninguna de esas
  pantallas. Se subió con la misma excepción ya conocida por el usuario: informes de antes, pendientes de aligerar.
- **20 nov 2026** — Punto 61, modo discreto en toda la app (en la rama; ADR 0015): un solo interruptor del Super
  Admin para todas las campañas y todos los roles, también el Admin; la app pregunta al abrir y no muestra EVE hasta
  saber que está apagado; el «Listo» de prenderlo se va solo; las campañas ya no tienen interruptor propio. Servidor
  1.120 pruebas, pantallas 803, lint y compilación bien; visto en computador y celular (4× más lento: neutra en 0,9 s,
  sin pasar por EVE). La QA encontró dos cosas, ya arregladas: el aviso del Admin decía «EVE», y en una Edil la app no
  podía preguntar `/look` con sesión. QA completa: la que mira 5.165 bien y la que escribe 142 bien (0 fallaron).
- **19 nov 2026** — Puntos 59 y 60 subidos a main, con «súbelo a main». Antes se trajo main (la otra sesión había
  subido solo documentos de seguridad; el choque en este historial se resolvió dejando las dos entradas). Revisión
  rápida de seguridad (fase 3) sobre la rama contra main: rutas nuevas solo del Admin, la lista cerrada del auxiliar en
  todas las rutas, corregir y borrar revisado en el servidor, SQL con parámetros, contraseña cifrada y tapada, sin
  cédulas en el Historial, nada en la Edil; sin hallazgos. QA completa con todo (5.138 + 141, 0 fallaron). Chequeo de
  escala con la base grande: 64 revisadas, 15 en falla y 2 avisos, los mismos de la primera corrida (los informes con
  la tabla completa de 6,3 MB, General de afiliados pegada 10 s en computador y 53 s en el celular; Gráficas en el
  celular y Configuración con 6.530 elementos). Se subió con esa excepción, que el usuario conocía: son informes de
  antes, pendientes de aligerar, y lo nuevo no suma fallas.
- **19 nov 2026** — Punto 60, el Auxiliar del Visor (en la rama; ADR 0014): rol nuevo que trabaja en la libreta de su
  Visor (ve solo sus notas, borra solo lo suyo, nada más de la campaña); el Admin lo crea en Credenciales y el Visor lo ve
  en su libreta. Servidor 1.115 pruebas, pantallas 800, lint y compilación bien; QA que mira 5.138 bien y QA que escribe
  141 bien (0 fallaron), con la prueba nueva del auxiliar. Medido con la base grande; al medir apareció un error en los
  contactos del auxiliar, ya arreglado y cubierto por pruebas.
- **19 nov 2026** — Punto 59, en la rama: la regla de medir con la base grande (CLAUDE.md) y el chequeo de escala
  de las pantallas (`qa/escala/pantallas.mjs`). Primera corrida: 64 revisadas, 47 bien, 2 avisos, 15 en falla (13
  informes con la tabla completa de 6,3 MB y General de afiliados pegada 12 s en computador y 51 s en el celular).
  No cambia la app.
- **19 nov 2026** — Seguridad, fase 1, área 1 (aislamiento entre campañas), en la rama `claude/dreamy-mendel-nnvhaw`
  (punto 53). Solo documentos: `docs/seguridad/hallazgos.md` (corrida y n.º 3 a 12), `docs/plan-seguridad.md` y
  este contexto; el código no cambió. Los dos validadores de Cloudflare pasaron (`findings.json`: 10 registros;
  registro de cobertura: 24 temas). Las pruebas se hicieron en la copia `evesim_audit`, que se borró al terminar;
  `evesim` quedó como estaba. Los informes completos quedaron en la carpeta temporal de la sesión. Subido a main con
  «dale súbelo a main», después de la QA completa sobre main `b10d67f`: la que mira, 5095 bien y 0 fallas
  (20 saltadas); la que escribe, 140 bien y 0 fallas (su copia se borró y `evesim` quedó como estaba). Decisión
  del usuario: terminar la app primero y después los arreglos (ver el punto 53).

- **19 nov 2026** — Punto 58 (los 7 arreglos de gran escala) y la propuesta 57 subidos a main, con «sube a main»
  (main no había avanzado). Antes, la revisión rápida de seguridad (fase 3) sobre la rama contra main: rutas nuevas de
  Llamadas solo Admin y Supervisor, SQL con parámetros, descargas con el alcance de cada rol, sin datos de personas en
  mensajes; sin hallazgos. QA completa pasada con todo (5.097 + 140, 0 fallaron).
- **19 nov 2026** — Punto 58, arreglos 4 a 7 (en la rama): Informes y Gráficas con solo las 7 columnas que
  cuentan; Credenciales de a pocos; el Mapa con una ciudad grande (lista de a 100, círculos en lienzo, resumen en dos
  filas); Revisión de fotos 10 veces más rápido; punto de miles. Encontrado al medir y arreglado: Gráficas no abría
  con 287 mil afiliados (y «Cruzar listas» con archivos enormes). QA: [inf-liviano] y el nombre del Excel de Llamadas.
  Con los 7 arreglos: servidor 1.099 pruebas y pantallas 800, lint y compilación bien; QA que solo mira 5.097 bien (0
  fallaron) y QA que escribe 140 bien (0 fallaron). En una vuelta anterior falló una vez «Seguridad» del Super Admin
  (dos pasos, sin relación con esto) y pasó al repetirla.
- **19 nov 2026** — Punto 58, arreglos 1, 2 y 3 (en la rama): Excel grandes de a partes y comprimidos (Mapa,
  Verificación y Llamadas), Llamadas del Admin por páginas con los filtros en el servidor, y credenciales de a
  partes con avance sin trabar las entradas. Medido con la base de carga (287 mil afiliados, un millón de
  llamadas de prueba y 2.500 líderes sin cuenta; todo devuelto como estaba). Pruebas: servidor 1.096, pantallas
  796, lint y compilación bien; QA nueva: `qa/escribe/e2e/62-llamadas.spec.mjs` (páginas, filtros, Excel y borrar
  las filtradas) y el Excel de la Verificación abierto en `38-verificar-equipo`.
- **18 nov 2026** — Puntos 55 y 56 subidos a main, con «súbelo a main» (main no había avanzado). Antes, la revisión
  rápida de seguridad (fase 3 del plan, `docs/plan-seguridad.md`) sobre la rama contra main: rutas, tabla nueva,
  SQL, descargas, navegador y la Edil, bien; un hallazgo bajo (n.º 2 en `docs/seguridad/hallazgos.md`): con el
  Super Admin dando soporte, la ficha del puesto mostraba su usuario («Soporte de EVE (usuario)») a todos los que
  ven el mapa; arreglado antes de subir (queda «Soporte de EVE»). Después del arreglo: servidor 1069 bien, lint
  sin errores nuevos, y las pruebas del mapa de la QA, las que miran (10) y las que escriben (4), bien. El hallazgo
  n.º 1 quedó arreglado en main.

- **18 nov 2026** — Punto 55, en la rama (con «DALE HAZLO» sobre la maqueta): Mapa de planeación más completo.
  Buscar un colegio sin tildes (también los de la ciudad sin afiliados, en gris), la ficha del puesto en vez del
  globo (cómo llegar, Excel del puesto, «Cubierto» con quién y cuándo, cobertura, fotos, nota y afiliados por
  coordinador y líder), el resumen que filtra, filtros y orden, «Cubierto» de a varios con confirmación, Excel de
  puestos y, en el celular, «Mapa / Lista». «Cubierto» y la nota quedan de cada campaña (hallazgo n.º 1): lo
  marcado antes se copió una vez a las campañas con afiliados en ese puesto (probado en la base local: 2 de 2, y
  la tabla de puestos quedó sin marcas).
  - Pruebas: servidor 1069 (8 nuevas, y la matriz de permisos con las 3 rutas nuevas), pantallas 792 (15 nuevas);
    lint y compilación sin errores nuevos. Navegador: Admin en computador y celular (buscar «jose», ficha de un
    colegio sin afiliados y de uno con afiliados, cubierto, nota, «Sin cubrir», de a varios con confirmación,
    Excel de puestos, «Mapa / Lista» y la tarjeta del puesto), sin errores. Por API: permisos por rol y que lo que
    hace la Edil no toca a la Concejal.
  - QA completa que mira: 5037 bien, 0 fallas (18 saltadas), con las nuevas `[map-buscar]`, `[map-filtros]` y
    `[map-cel-lista]`. QA completa que escribe: 137 bien, 0 fallas, con `[map-cubierto]` (ahora en la ficha),
    `[map-varios]`, `[map-nota]` y `[map-aislado]` (la primera vuelta las saltó: corrían después de que otras
    pruebas borraran los datos; ahora van junto a la otra del mapa). La base local quedó como estaba.

- **18 nov 2026** — Punto 56, en la rama (con «bueno dale»): «Actividad en vivo» y el mapa, livianos a gran escala.
  Índice de la hora de subida (se arma solo al arrancar); «Actividad en vivo» sin filtro va por el índice y, con
  filtro, toma primero las fotos del equipo; el mapa cuenta por puesto en una sola pasada. Medido con el código
  nuevo en la base grande (287 mil afiliados, 100 mil fotos): Admin, actividad 2 ms y mapa 47 ms (antes ~0,45 s);
  coordinador y líder, 1–3 ms, también con un equipo sin fotos. Las respuestas de los cinco roles, con y sin
  filtros, iguales que antes.
  - Pruebas: servidor 1061 (7 nuevas), pantallas 777; lint y compilación sin errores nuevos. Se arregló una prueba
    de la verificación del Admin (punto 48) que fallaba de vez en cuando según la ventana de 30 s del código.
    Navegador: el mapa como Admin, supervisor y visor, en computador y celular, sin errores.
  - QA completa que mira: 4998 bien, 0 fallas (17 saltadas). QA completa que escribe: 133 bien y 1 falla en
    `[adm2-pantallas]` (dos pasos del Admin, punto 48; no toca el mapa); sola, otra vez, pasó. La base local quedó
    como estaba.

- **18 nov 2026** — Punto 54: «Salir» ya no se pierde si se toca mientras la pantalla carga (la ventana «¿Cerrar
  sesión?» es una sola para toda la app). Con «haz la 2» y «súbelo a main cuando pase» (se trajo main antes: la otra sesión había subido la fase 0 de seguridad, sin código de la app). Se
  revisó que lo de la dirección del puesto y el aviso de Google (las propuestas viejas) ya estaba en main desde el 14
  nov.
  - Pruebas: servidor 1054, pantallas 777; lint y compilación sin errores nuevos. Navegador: coordinador, líder y
    Admin tocando «Salir» apenas aparece; la base local quedó como estaba.
  - QA completa que mira: 4991 bien, 0 fallas (17 saltadas). La primera vuelta falló en la prueba del caché de
    Informes (esperaba 10 ms fijos y con la máquina cargada no alcanzaba); ahora espera a que termine de armar.
  - QA completa que escribe: 134 bien, 0 fallas; `[sup-discreto-gente]` con un solo toque. La base quedó como estaba.
- **18 nov 2026** — Seguridad, fase 0 (punto 53), con «dale, hazlo así»: el skill de Cloudflare
  (`.claude/skills/security-audit/`, sin cambios y revisado), el de EVE (`.claude/skills/eve-seguridad/`), el modelo de
  amenazas y el resumen de hallazgos (vacío). No toca la app. Subido a main con «súbelo a main» (main no había
  avanzado y la otra sesión no tenía nada nuevo); sin código de la app, la QA de main sigue igual.

- **18 nov 2026** — Tres arreglos juntos, subidos a main (main no había avanzado):
  - Punto 50: «N en línea ahora» de Credenciales cuenta lo mismo que el botón «En línea» (contaba a todos los que
    alguna vez entraron), la fila propia dice «Tú» y dar soporte ya no marca al Admin en línea.
  - Punto 51: el Mapa de planeación se pone al día solo (30 s con «Actividad reciente», 60 s lo demás y los
    líderes), sin moverse ni cerrar el puesto abierto, con «Actualizado hace… · Actualizar». Medido con 287 mil
    afiliados: ~85 ms el mapa completo.
  - Punto 52, primera ronda: fuera los textos muy obvios del Super Admin y de la verificación del Admin.
  - Pruebas: servidor 1054, pantallas 777; lint y compilación sin errores nuevos. Navegador en computador y
    celular, sin errores; la base local quedó como estaba.
  - QA completa que mira: 4991 bien, 0 fallas (17 saltadas), con las nuevas `[cre-enlinea]` y `[map-actualizar]`.
    QA completa que escribe: 134 bien, 0 fallas, y la base quedó como estaba.

- **17 nov 2026** — Recuperar una cuenta eliminada (punto 49, ADR 0013), con «dale» sobre la maqueta y lo
  recomendado (contraseña nueva, «Borrar TODAS» también las guarda, sin «Borrar para siempre»). Subido a main el
  18 nov con «súbelo a main» (main no había avanzado y la otra sesión no tenía nada nuevo).
  - Credenciales › Usuarios con acceso › «Eliminados» y Cargas › Digitadores › «Eliminados»: «Recuperar» devuelve
    su mismo usuario, su historial y lo que tenía asignado, con una contraseña nueva; «Ya existió» al crear una
    cuenta con el mismo nombre y rol; el usuario queda reservado.
  - Pruebas: servidor 1053, pantallas 773; lint y compilación sin errores nuevos.
  - Navegador, sobre una copia de la base (borrada al final), en computador y celular: la lista, «Recuperar» y su
    resultado, «Ya existió», la ventana de eliminar y Digitadores, sin errores. Se arregló en el celular el botón
    largo de la ventana (ahora a todo el ancho).
  - QA completa que mira: 4980 bien, 0 fallas (19 saltadas). QA completa que escribe: 134 bien, 0 fallas, con la
    nueva `60-eliminados` (7 pruebas); `[cre-borrar]` se puso al día con el texto nuevo de «Borrar TODAS». La base
    quedó como estaba.
  - Ambiente local: la máquina se reinició dos veces; se agregó al arranque prender la base y volver a poner las
    fotos de prueba en el simulador de Amazon (guarda en memoria).

- **17 nov 2026** — Historial: lo que hace el Admin con su verificación en dos pasos (puntos 11 y 48), con «dale,
  hazlo así» al revisar los cambios de la otra sesión. Subido a main con «cuando pase súbelo a main» (main no había
  avanzado y la otra sesión no tenía nada nuevo).
  - Quedan «Activó la verificación en dos pasos», «Cambió el celular de su verificación en dos pasos» y «Sacó
    códigos de respaldo nuevos», con su equipo; los ven él y el Super Admin, nunca los códigos.
  - Pruebas: servidor 1040; lint y compilación sin errores nuevos (las pantallas no cambiaron).
  - Navegador, sobre una copia de la base (borrada al final), en computador y celular: el Admin activa, saca
    códigos nuevos y cambia de celular; las tres salen en su Historial como «Cuenta o permiso», sin errores.
  - Máquina nueva: se volvió a armar el ambiente local (Postgres en el 5433, simulador de Amazon, la base
    `evesim` con 6 coordinadores, 24 líderes y 600 afiliados, una cuenta por rol y la Edil de prueba con la
    verificación apagada, como las de antes del punto 48). Por eso los números cambian un poco.
  - QA completa que mira: 4901 bien, 0 fallas (19 saltadas). La primera vuelta falló en lo del ambiente (la Edil
    nueva nació con la verificación prendida; el líder de prueba con más de 20 afiliados), no en el cambio.
  - QA completa que escribe: 128 bien, 0 fallas; `[adm2-flujo]` revisa las tres en el Historial del Admin, y la
    base quedó como estaba.

- **17 nov 2026** — Punto 48: se quitó «No pedirlo en este equipo por 30 días», con «dale quítala y la subes a main»
  (el usuario la vio de más al probar en Railway: él ya prende y apaga la verificación). El Admin escribe el código
  cada vez que entra; «Seguridad de tu cuenta» queda sin la lista de equipos. Subido a main (main no había avanzado).
  - Pruebas: servidor 1039, pantallas 769; lint y compilación sin errores nuevos.
  - Navegador, en la base local (restaurada al final), en computador y celular: el recorrido completo, sin errores.
  - QA completa que mira: 4902 bien, 0 fallas (17 saltadas). QA completa que escribe: 128 bien, 0 fallas, y la base
    quedó como estaba. `[sup-discreto-gente]` fallaba porque el primer toque en «Salir» del coordinador se perdía
    (anotado en el punto 48 como pendiente); la prueba ahora toca hasta que sale la ventana.

- **17 nov 2026** — Verificación en dos pasos del Admin de campaña (punto 48), con «dale hazlo así como
  recomiendas» sobre la maqueta. Subido a main con «cuando pase la QA lo subes a main» (main no había avanzado).
  - Super Admin › Campañas: interruptor por campaña (prendido en las nuevas, apagado en las de hoy), cómo va cada
    Admin, «Apagar» y «Quitársela (perdió el celular)» con su código; queda en el Historial de lo delicado.
  - El Admin: la activa al entrar, entra con el código, «No pedirlo en este equipo por 30 días» (quitado el mismo día,
    ver la entrada de arriba), «Seguridad de tu cuenta» en el menú (cambiar de celular, códigos nuevos, olvidar
    equipos) y cerrar sesiones pide el código.
    También en las campañas de Edil.
  - Pruebas: servidor 1040, pantallas 772; lint y compilación sin errores nuevos.
  - Navegador, en la base local (restaurada al final), en computador y celular: el recorrido completo, sin errores.
  - QA completa que mira: 4907 bien, 0 fallas (17 saltadas). Encontró dos cosas, ya arregladas: el estado se
    pedía con POST al mirar el menú (ahora GET) y la Edil no dejaba pasar las rutas nuevas.
  - QA completa que escribe: 128 bien, 0 fallas; nueva `59-dos-pasos-admin` con `[adm2-flujo]` y
    `[adm2-pantallas]`, y la base quedó como estaba.

- **15 nov 2026** — Historial de lo delicado (punto 11, ADR 0012), con «Dale hazlo» sobre la maqueta y lo decidido
  el 14 nov (nada del Super Admin para el Admin; un año más después de borrada la campaña; aviso desde 1.000
  personas). Subido a main con «subelo» (main no había avanzado y la otra sesión no tenía nada nuevo).
  - Admin › Administración › «Historial», el aviso de descargas grandes en el Inicio, «Avisarme de descargas
    grandes» en Configuración y Super Admin › Seguridad › «Historial de las campañas».
  - Pruebas: servidor 1034, pantallas 769; lint y compilación sin errores nuevos.
  - Navegador, sobre una copia de la base (borrada al final), en computador y celular: una descarga real desde
    Informes, el aviso y «Entendido», el filtro, el detalle en ventana en el celular, Configuración y el
    Super Admin.
  - QA completa que mira: 4733 bien, 0 fallas (22 saltadas). En esa QA el aviso de la vista previa se bloquea en
    silencio (no anota nada); los Excel que arma el servidor sí quedan anotados (son descargas reales), así que
    al terminar se vacía la tabla del historial para dejar la base como estaba.
  - QA completa que escribe: 126 bien, 0 fallas; nueva `58-historial` con `[his-ver]`, `[his-descarga]`,
    `[his-excel]`, `[his-aviso]`, `[his-config]`, `[his-cuentas]`, `[his-borrar]`, `[his-sin-super]` y
    `[his-super]`, y su sección en el checklist.
- **14 nov 2026** — Maqueta del historial de lo delicado (punto 11), con «Dale con el historial delicado una
  maqueta»: https://claude.ai/artifact/Q5KV9SX1e7dH6Cizvq7wBk (privada). Tiene la pantalla del Admin (se puede
  tocar), la del Super Admin, el celular (lista y detalle) y el aviso opcional, más las decisiones que faltan. No
  se ha programado nada: falta el «dale».
- **14 nov 2026** — Transporte y Google: las tres propuestas que dejó la otra sesión el 13 nov (puntos 44 y 46),
  con «dale, haz las tres propuestas de transporte». Subido a main («cuando termine lo subes a main»; main no había
  avanzado y la otra sesión no tenía nada nuevo). QA completa que mira: 4637 bien, 0 fallas (22 saltadas). QA
  completa que escribe: 122 bien, 0 fallas, y la base quedó como estaba.
  - Dirección y «Buscarlo en Google Maps ↗» al poner un puesto o una casa en el mapa, y la dirección del puesto en la
    lista de distancia a pie.
  - El aviso dice qué paso de Google falló (ubicar, medir el camino o buscar los puestos) y qué hacer; el motivo de
    Google en el registro de Railway, sin la clave; «Probar Google» en Super Admin › Google Maps.
  - «Ver en el mapa» en Super Admin › Puntos de transporte.
  - Pruebas: servidor 1004, pantallas 757; lint y compilación sin errores.
  - Navegador, con un Google de mentira y sobre una copia de la base (borrada al final): «Probar Google» con ubicar
    funcionando y el camino no; el aviso del Admin al detenerse por «Routes API»; el registro con el motivo y sin la
    clave; la ventana del puesto y el mapa de puntos en computador y celular.
  - QA que escribe: `[tra-casa]` y `[tra-puesto]` revisan la dirección y el enlace; nueva `57-google-y-puntos` con
    `[tra-probar]` y `[trp-super-mapa]`. Las 4 bien.
  - Ojo: «Distancia a pie al puesto» no muestra por qué se detuvo hasta que se escoge «¿De quién?» (así quedó el 12
    nov); no se cambió.
- **13 nov 2026** — Se quitó el borrador «Comparar con OpenStreetMap» (punto 45): se queda Google. Subido a main
  («dale», con el contexto). QA completa que mira: 4770 bien, 0 fallas (17 saltadas). QA completa que escribe: 120
  bien, 0 fallas, y la base quedó como estaba.
- **13 nov 2026** — Transporte: la dirección del punto con «Cómo llegar» y «Ver en el mapa» con todos los puntos
  (punto 46), y el borrador «Comparar con OpenStreetMap» (punto 45). Subidos a main («lo subes para probar»;
  main no había avanzado). QA completa que mira: 4778 bien, 0 fallas (17 saltadas). QA completa que escribe:
  120 bien, 0 fallas, y la base quedó como estaba.
- **12 nov 2026** — Distancia a pie al puesto, como en Google Maps (punto 44), con «dale hazlo». Subido a
  main («súbelo a main»; main no había avanzado). QA completa que mira: 4767 bien, 0 fallas (17 saltadas).
  QA completa que escribe: 118 bien, 0 fallas, y la base quedó como estaba.
  - Transporte › Distancia al puesto: toda la campaña o unos coordinadores, antes de calcular con lo gratis
    y el costo, calculando con «Pausar», «Revisa la dirección» con «Poner en el mapa», y la pestaña nueva
    «Puestos de votación». Super Admin › Google Maps: solo lo gratis o con tope, lo usado del mes, cada
    campaña (prendida y cada noche) y lo que se calculó.
  - Pruebas, lint y compilación de servidor y pantallas sin errores.
  - Navegador en computador y celular (con un Google de mentira): todo el recorrido sin errores y sin que
    nada se salga de lo ancho; la base local quedó como estaba.
  - QA: la prueba de la distancia de antes se cambió por `[tra-coord] [tra-lider] [tra-sin]` (solo mira,
    nunca calcula); nuevas que escriben `[tra-casa] [tra-puesto] [tra-google]`; la de escala ahora pide el
    resumen y la última página de 70.000.
- **12 nov 2026** — Comparar base externa: buscar a la gente y abrir su ficha (punto 43), con «dale, hazlo así
  como recomiendas». Subido a main («súbelo a main»; main no había avanzado). QA completa que mira: 4551
  bien, 0 fallas (22 saltadas). QA completa que escribe: 115 bien, 0 fallas, y la base quedó como estaba.
  La otra sesión tenía 5 notas sin subir en este archivo, solo de propuesta: su «punto 40» (distancia a pie)
  choca con el 40 de aquí; al subirlo hay que darle el número que siga libre.
  - El resultado sale en tres pestañas: «Coinciden» (buscador, filtros, de a 50, cada nombre abre la ficha),
    «Por líder» (con «Ver su gente ›») y «No coinciden» (marca a los que están en la campaña con otro rol).
  - Pruebas: servidor 988, pantallas 747; lint y compilación sin errores.
  - Navegador en computador y celular: buscar por cédula y por apellido sin tildes, abrir la ficha y volver
    con la búsqueda, «Ver su gente», el coordinador marcado en «No coinciden» con su ficha; sin errores.
  - QA que mira: la prueba que ya había (`[ext-detalle]`) buscaba la tabla por líder con un título que ya no
    está; se ajustó. Nueva `[ext-buscar] [ext-ficha] [ext-otro-rol]`. Las 4 bien, en computador y celular.
- **11 nov 2026** — Los líderes solo ven nombre y cédula, también por el servidor (punto 42), con «sí hazlo».
  Subido a main («súbelo a main»; main no había avanzado y la otra sesión no tenía nada nuevo). QA completa
  que mira: 4538 bien, 0 fallas (22 saltadas). QA completa que escribe: 115 bien, 0 fallas, y la base quedó
  como estaba.
  - Con el botón prendido, el servidor no le responde al líder ninguna ruta del mapa (traen el puesto y la
    mesa), ni al coordinador que entra como líder.
  - La respuesta de subir el volante también le llega recortada.
  - Se revisaron todas las rutas que el líder puede pedir: las demás no traen esos datos.
  - Pruebas del servidor: 985; lint y compilación sin errores. QA `54-solo-nombre-cedula` con los casos
    nuevos: 3 bien.
- **11 nov 2026** — Los líderes solo ven nombre y cédula (punto 42), con «dale, hazlo así». Subido a main
  («súbelo a main»; main no había avanzado y la otra sesión no tenía nada nuevo).
  - En Configuración, el Admin prende o apaga «Los líderes solo ven nombre y cédula». Sale apagado.
  - Prendido, al líder le llega cada afiliado solo con nombre, cédula y el estado de la foto. Lo quita el
    servidor. También al coordinador que es líder, cuando entra como líder. El Coordinador en su panel, el
    Admin, el Supervisor, el Visor y los informes siguen viendo todo.
  - Pruebas: servidor 980, pantallas 739; lint y compilación sin errores.
  - Navegador: el líder en el celular (sin teléfono, dirección ni puesto, con Cámara y Galería) y la tarjeta
    de Configuración en el computador.
  - QA nueva, `54-solo-nombre-cedula`, en una campaña nueva de la copia: 3 bien. La primera vuelta falló un
    paso de la prueba misma: el coordinador necesita «Mis Líderes» prendido para ver a sus líderes.
  - QA completa que mira: 4533 bien, 0 fallas (22 saltadas). QA completa que escribe: 115 bien, 0 fallas, y
    la base quedó como estaba.
- **11 nov 2026** — Modo discreto (punto 41, ADR 0011), con «dale, hazlo así como recomiendas». Subido a main
  («súbelo a main»; main no había avanzado y la otra sesión no tenía nada nuevo). Antes de subir se corrieron
  otra vez las dos QA completas: la que mira, 4527 bien, 0 fallas (22 saltadas); la que escribe, 112 bien,
  0 fallas, y la base quedó como estaba.
  - El Super Admin lo prende al crear la campaña o en cada una, con el nombre neutro, y pone la dirección
    neutra de toda la plataforma.
  - Todos menos el Admin ven el nombre neutro con un ícono sin letras. El Admin ve el aviso en Configuración.
  - Para todas las campañas, los mensajes dicen «la app» o «la campaña» en vez de «EVE».
  - En el navegador salió y se arregló: al salir, la entrada decía EVE si la sesión venía de antes. Ahora el
    equipo recuerda la campaña discreta también al abrir la app con alguien adentro.
  - Pruebas: servidor 974, pantallas 739; lint y compilación sin errores. Navegador en computador y celular:
    coordinador, líder, revisor, pedagogos, llamador, Supervisor y Visor sin «EVE»; el Admin con el aviso; la
    entrada desde una dirección neutra de prueba.
  - QA que mira: 4527 bien, 0 fallas (22 saltadas). La primera vuelta falló la matriz de permisos: las dos
    rutas nuevas sin sesión son públicas a propósito y la QA ya las cuenta así.
  - QA que escribe: 109 bien y 1 falla (`[sup-editar]`), porque el botón «Guardar» de la dirección neutra
    chocaba con el de editar la campaña. Ahora dice «Guardar la dirección». Vuelta de `31-superadmin` y
    `53-modo-discreto`: 9 bien, 0 fallas. La base quedó como estaba.

- **11 nov 2026** — Guía de pruebas: corregidos los pasos 4.21 y 4.22. El 4.21 mezclaba dos pantallas.
  - 4.21 (portátil 3, Digitador 2): ahora pide «⬇ Descargar Excel de esta planilla» en el líder donde
    digitó. «Excel de todo lo pendiente» solo sale con más de 3 días sin revisar.
  - 4.22 (portátil 1, Admin): después de integrar, abrir la pestaña «Revisadas». Ahí queda la planilla, con
    lo de los últimos 30 días.
  - Los dos estaban marcados «Bien»; quedan como «Volver a probar» con la nota del cambio. Solo cambió la
    guía, no el código.

- **11 nov 2026** — Historial de visitas de los Pedagogos, con interruptor en Configuración (punto 40). Subido a
  main («súbelo a main»; main no había avanzado desde los ayudantes del coordinador, 43cb569, que ya estaba en la
  rama).
  - Apagado de entrada: el Pedagogo de Líderes no ve las visitas anteriores (tampoco por el servidor); ve el estado
    de cada líder y cuántas veces lo visitó él. El Admin lo prende o apaga cuando quiera.
  - Pruebas: servidor 960, pantallas 729; lint y compilación sin errores; navegador en celular (pedagogo) y
    computador (Configuración).
  - QA que mira: 4473 bien, 0 fallas (22 saltadas). La primera vuelta falló la matriz de permisos: esperaba que el
    pedagogo entrara a las notas y ahora recibe 403 a propósito; la QA ya lo cuenta como «lo apagó el admin». QA que
    escribe: 108 bien, 0 fallas (incluida `52-historial-pedagogos`); la base quedó como estaba.

- **11 nov 2026** — El coordinador ve y maneja lo de sus ayudantes (punto 39), con «Dale hazlo». Subido a main
  («súbelo a main»; main no había avanzado desde Movimientos, bde600b). Ve toda su lista (también lo de los ayudantes que ya
  no están), quién digitó cada cosa, corrige y borra lo de ellos; el verificador ve quién corrigió y el
  ayudante sigue viendo solo lo suyo. En el navegador salió y se arregló: la pantalla de un líder quedaba más
  ancha que el celular (la fila de «Quién» la estiraba) y el buscador cortaba su texto. De paso: el lint del
  aviso de Transporte en `sw/sw.js` (un valor que no se usaba).
  - Pruebas del servidor 958 y de pantallas 727; lint y compilación sin errores; navegador en computador y
    celular (coordinador, ayudante y verificador).
  - QA que mira: 4608 bien, 0 fallas (17 saltadas). QA que escribe: 107 bien, 0 fallas, incluida la nueva
    `[coo-equipo]`; la base local quedó como estaba.

- **11 nov 2026** — Movimientos de cada campaña (punto 38, ADR 0010). Subido a main («súbelo a main»; main no
  había avanzado desde Transporte, b4d99ee, que ya estaba en la rama).
  - El Super Admin ve, por campaña, un calendario con lo que entró y salió cada día; al tocar un día, cada carga
    de Excel (archivo, quién, nuevos, ya estaban, cruces, errores), cada borrado (cuál, cuántos, motivo), las
    integraciones y restauraciones, y lo uno por uno de cada persona; arriba, la curva de afiliados. Lo de
    antes se reconstruyó con la fecha de registro y así se dice.
  - Una campaña nueva empieza sin historia, aunque su número se haya usado antes (una eliminada y la secuencia
    que volvió atrás al restaurar).
  - Con Transporte ya junto (main traído a la rama): pruebas de pantallas 713 y del servidor 950; lint y
    compilación sin errores; navegador en computador y celular.
  - QA que mira: 4436 bien, 0 fallas (22 saltadas). QA que escribe: 106 bien, 0 fallas (incluidas las 2 nuevas
    de `51-movimientos`); la base quedó como estaba.

- **10 nov 2026** — Transporte: el cierre y el cobro con la empresa no van, por decisión del usuario («ese
  tema ya es de la empresa externa»). Solo se anotó en el punto 34; no cambia código.

- **10 nov 2026** — Transporte del día de elecciones (punto 34, ADR 0002 a 0005 aceptados). Subido a main
  («me avisas cuando termines y subes a main»; main había avanzado con Contactos del Visor, 5af72c0, que se trajo
  a la rama). Super Admin › Puntos de
  transporte; Admin › Transporte (día de elecciones, Puntos, Carros por coordinador, Carros de confianza con
  cierre y Excel para la empresa, El día en vivo, Distancia al puesto); Coordinador › Transporte (sus carros y
  su inventario de confianza); rol Encargado de punto (un usuario en varios celulares, entregar con líder,
  placa y foto, carro sin líder, «de más», sin señal, «Necesito más carros» y «Ya se solucionó»); avisos al
  instante (eventos del servidor + LISTEN/NOTIFY, probado entre dos servidores) y Web Push (claves VAPID por
  poner en Railway). En el navegador salió y se arregló: la ventana de «Listo» después de cada entrega (ahora
  un aviso que se va solo), un carro que se contaba dos veces mientras subía la foto, el «en línea» del punto
  rechazado, tablas cortadas en el celular (ahora tarjetas). La QA de permisos se quedaba esperando las
  rutas de avisos (se abren a propósito): ahora solo mira si deja entrar. Con Contactos ya junto: pruebas del servidor 930,
  pantallas 704; lint y compilación sin errores; navegador en computador y celular. QA que mira: 4517 bien, 0
  fallas (17 saltadas), 151/263 puntos; QA que escribe: 104 bien, 0 fallas (incluidas las 7 nuevas de
  `49-transporte` y `50-transporte-punto`), la base quedó como estaba.

- **10 nov 2026** — Contactos de «Mi libreta» y «Del Visor» del Admin, con envío en bloque (punto 36, ADR
  0009). Subido a main («súbelo a main»; main no había avanzado, ff7f812).
  - El Visor guarda contactos con foto; los de fuera de sus reuniones pasan solos.
  - Marca varios y los manda al Admin con un líder para todos.
  - El Admin los revisa (EVE, censo, eliminados, repetidos) y los agrega o no, en bloque; el Visor ve cómo
    quedó cada uno.
  - Pruebas: pantallas 686; servidor 909; lint y compilación sin errores; navegador en computador y celular.
  - QA que mira: 4129 bien, 0 fallas (22 saltadas). QA que escribe: 98 bien, 0 fallas (incluidas las 4 de
    `47-contactos`); la base quedó como estaba.

- **10 nov 2026** — Maqueta de Transporte rehecha con la aclaración del usuario (punto 34, ADR 0002 a 0005
  al día). Número fijo de carros por coordinador que pone el admin (los de confianza cuentan adentro),
  inventario de confianza con fecha de cierre y Excel para la empresa, el encargado con un usuario por
  punto en varios celulares, entregar con líder, placa y una foto, «Necesito más carros» y «Ya se
  solucionó», y el panel del admin en vivo. 13 pantallas; no se tocó código. Espera el visto bueno.

- **10 nov 2026** — Maqueta de Transporte, parte 1: la planeación antes del día de elecciones (punto 34).
  Solo el lienzo de diseño, 11 pantallas (Super Admin, Admin, coordinador en el celular, planilla del punto
  y el líder); no se tocó código. Quedó reemplazada el mismo día por la de arriba.

- **10 nov 2026** — Afiliados eliminados que vuelven a entrar (punto 37, ADR 0008). Subido a main («sube a
  main»; main no había avanzado, 37327f8). EVE guarda quién se eliminó (Pedagogía,
  ficha o lista de cédulas), cuándo y por qué (motivo opcional); quien digita no ve nada; el verificador
  ve «Ya se eliminó como afiliado…» y puede rechazarlo con «Ya se había eliminado»; el Admin lo ve en las
  planillas, en Validación › «Volvieron a entrar» (lo que entró sin verificación) y en la ficha; lo que sube
  el Admin por Excel sale como «volvieron a entrar», sin alerta; «Borrar TODO» lo vacía. La QA encontró que
  en una campaña Edil el servidor cerraba las rutas nuevas (la lista blanca de la Edil): quedaron abiertas,
  porque una Edil también elimina afiliados y tiene digitadores. Pruebas: pantallas 680; servidor 898; lint y
  compilación sin errores; navegador en computador y celular. QA que mira: 4062 bien, 0 fallas (22
  saltadas); QA que escribe: 95 bien, 0 fallas (incluidas las 4 nuevas de `46-eliminados`), la base quedó
  como estaba. En una vuelta anterior falló una vez activar la verificación en dos pasos del Super Admin (el
  primer código no entró; no tiene que ver con este cambio): pasó sola y en la vuelta completa siguiente.

- **10 nov 2026** — «Libreta del Visor» del Admin, ajustes (punto 36, ADR 0007). Subido a main («dale,
  súbelo a main cuando pase la QA»; main no había avanzado, 4a74d13):
  el Visor ya no ve nada de quién abrió sus notas; con el código quedan abiertas en esa sesión (no 15
  minutos) hasta «Cerrar las notas» o cerrar sesión; los filtros de «Mi libreta» también en el Admin
  (Reuniones y Notas); en la ficha, «📷 Fotos» trae «Reuniones a las que fue» (Admin y Visor). Pruebas:
  pantallas 674; servidor 887; lint y compilación sin errores; navegador en computador y celular. QA que
  mira: 4015 bien, 0 fallas (22 saltadas); QA que escribe: 91 bien, 0 fallas, la base quedó como estaba.
- **9 nov 2026** — «Libreta del Visor» para el Admin y arreglo de Notas (punto 36, ADR 0007). Subido a
  main («súbelo a main cuando pase la QA»; main no había avanzado, 61487c6). El Admin ve en Campo las reuniones del Visor (solo mirar, con Excel y PDF) y de sus
  notas solo cuántas; para leerlas pone el código de seguridad: 15 minutos, solo leer, 5 malos y espera
  de 15 minutos, y el Visor ve «El Admin abrió tus notas». En la ficha del Admin, las reuniones del Visor
  con esa persona y cuántas notas tiene. Arreglado: en la app instalada, pasar de «Lista» a «Por persona»
  sacaba «No se pudo abrir esta pantalla». Pruebas: pantallas 672; servidor 883; lint y compilación sin
  errores; navegador en computador y celular (sin salirse del ancho). QA que mira: 3999 bien, 0 fallas (22
  saltadas); QA que escribe: 91 bien, 0 fallas, la base quedó como estaba.
- **9 nov 2026** — Digitar: mientras dice «Guardando…» los campos quedan quietos y, al terminar, el
  cursor vuelve a la cédula. Antes, con señal débil (hasta 15 s guardando), lo que se escribía de la
  siguiente persona se borraba al limpiarse el formulario. En Digitar del coordinador (y su ayudante) y
  en la planilla del digitador. Lo encontró la QA que escribe (`[coo-digitar]` falló una vez). Subido a
  main («súbelo a main cuando pase la QA»; main no había avanzado, 6da1ac9). Pruebas: pantallas 671;
  lint sin errores nuevos; compilación bien. QA que mira: 3885 pasaron, 0 fallaron. QA que escribe: 89
  pasaron, 0 fallaron (con la prueba nueva del guardado demorado).
- **9 nov 2026** — Mi libreta en el celular (punto 36): una nota con un enlace o una palabra larga
  ensanchaba la lista y toda la página (franja gris a la derecha; medido: 682 px en una pantalla de 390):
  las listas van en una columna que se ajusta y el texto se parte. «Borrar esta reunión» también en el
  celular, dentro de la reunión (antes solo en el computador). Subido a main («súbelo a main cuando
  pase la QA»; main en 371164a, con las mejoras de la otra sesión). Pruebas: servidor 872, pantallas
  671; lint sin errores nuevos; compilación bien; medido en el navegador a 375, 390 y 430 px. QA que
  mira: 3885 pasaron, 0 fallaron. QA que escribe: 88 pasaron, 0 fallaron (con `[lib-borrar]` nueva). En
  la primera corrida falló una vez `[coo-digitar]`: si el coordinador escribe la siguiente persona
  mientras dice «Guardando…», al terminar el guardado se borra lo escrito (ya estaba antes; se arregla
  aparte, el usuario dijo «dale»).
- **9 nov 2026** — «Mi libreta»: «+ Agregar» dentro de la reunión, las caras al pasar lista, la ficha con
  reuniones, fotos y sus líderes, filtros en Notas y Reuniones, y fotos de reunión sin señal (punto 36,
  «Cómo quedaron las mejoras»). En la rama. Pruebas: servidor 872 (11 nuevas), pantallas 671 (8
  nuevas); lint sin errores nuevos; compilación bien; rutas nuevas solo del Visor (foto de permisos al
  día). Revisado en el navegador (celular y computador) con datos de prueba: pasar lista con caras,
  «+ Agregar» con líderes de otro coordinador y todos los coordinadores, quitar grupo, foto sin señal
  que sube al volver la señal, ficha del líder y del coordinador, fotos de sus reuniones en grande y los
  filtros; nada se sale de la pantalla y sin errores. QA que mira: 4010 pasaron, 0 fallaron, 17
  saltadas. QA que escribe: 87 pasaron, 0 fallaron (con `[lib-agregar]`, `[lib-todos-coord]`,
  `[lib-caras]`, `[lib-sus-lideres]`, `[lib-filtros]` nuevas; checklist de 231 puntos). Subido a main
  («súbelo a main»; main no había avanzado, da8325f).

- **9 nov 2026** — Se usa también la sesión de la rama `claude/ecstatic-maxwell-ky0tyy`; las dos
  sesiones pueden mover el código (ver §2). Se trajo main (444bb82, con «Mi libreta»); pruebas en esta
  rama: servidor 861 y pantallas 663, todas pasaron. Solo cambia este contexto. Subido a main
  («súbelo a main»; main no había avanzado, 444bb82).

- **9 nov 2026** — «Mi libreta» del Visor: Notas y Reuniones (punto 36). Subido a main («sube eso a main»;
  main había avanzado solo con documentos de Transporte, 775ea26, que se trajeron a la rama: el código es
  el mismo con que se corrieron las dos QA). Hecho el 8 nov.
  Pruebas: servidor 861 (31 nuevas), pantallas 664 (16 nuevas); lint sin errores nuevos; compilación
  bien. Revisado en el navegador como Visor en computador y celular: «Para hoy», Anotar, la ficha,
  Nueva reunión por grupos, Pasar lista y la tabla de reuniones; sin señal, lo marcado y los de fuera de
  EVE quedaron en el equipo y se subieron solos al volver la señal (y al abrir EVE otra vez). Medido: con
  5.000 en la lista, agrupar y filtrar tarda ~3 ms por toque. La QA que escribe encontró que la lista de
  Mi libreta no se actualizaba al anotar desde una ficha abierta encima: arreglado. QA que mira: 3806
  pasaron, 0 fallaron, 22 saltadas (con `[lib-abre]`). QA que escribe: 86 pasaron, 0 fallaron (con
  `[lib-anotar]`…`[lib-ficha]` nueva). Antes de correrlas, la base local de prueba estaba sin censo ni
  fotos (se recargó con `qa/datos/campana-prueba.mjs`, como siempre); la copia de como estaba quedó
  aparte. Falta: Contactos y «Pasar a afiliado», y revisar en el celular la app instalada abriendo sin
  señal (en el servidor de pruebas no se puede).
- **9 nov 2026** — ADR y propuesta de Transporte del día de elecciones (punto 34). Solo documentos:
  `docs/adr/` nuevo (README y ADR 0001 a 0005) y este contexto (§2, §8 y §9). Esta vez lo subió la
  rama `claude/ecstatic-maxwell-ky0tyy`, porque el usuario lo pidió («dale, sube los ADR y el
  contexto»), y después a main («súbelo»; main no había avanzado, 409df53). Sin código: no aplican
  pruebas ni QA.

- **6 nov 2026** — Verificar lo de los coordinadores igual que verificar otra campaña (punto 33).
  Subido a main («súbelo a main»; main no había avanzado, be07cfc, y las dos QA se corrieron con este
  mismo código). Después de que Railway lo publique, revisarlo ahí antes de la presentación. Pruebas: servidor 830 (12 nuevas), pantallas 647 (3 nuevas); lint sin errores nuevos;
  compilación bien; revisado en el navegador (computador y celular, como verificador y como Admin con
  su menú lateral, a 1280 y 1440 px: la tabla no se sale ni hay que correrla). Medido: firmar las fotos
  de 5.000 filas tardaba 3,3 s, por eso la tabla pide solo las de las filas que se ven. QA que mira:
  3687 pasaron, 0 fallaron, 22 saltadas. QA que escribe: 85 pasaron, 0 fallaron (con
  `[car-verificar-tabla]` nueva; las búsquedas de la tabla en la QA van por cédula). Guía de pruebas en
  la versión 9: paso nuevo `car-verificar-tabla` y al día `car-verificar`, `coo-corregir` y
  `car-admin-verifica`. La base local quedó como estaba.

- **6 nov 2026** — Fotos en el celular con «Cámara» y «Galería» también en Digitar del coordinador
  (punto 32). Subido a main («súbelo a main»; main no había avanzado). Pruebas: pantallas 644 (1 nueva); lint sin errores; compilación bien;
  revisado en el navegador (Android, iPhone y computador: el formulario de Digitar, «Cambiar» y la
  ventana «Agregar una foto»). QA que mira: 3652 pasaron, 0 fallaron, 22 saltadas. QA que escribe: 84
  pasaron, 0 fallaron (`[coo-digitar]` ahora revisa que «Cámara» abra la cámara). La base local quedó
  como estaba.

- **6 nov 2026** — Coordinador que también es líder: «Ver como» solo con «Mis Líderes» (punto 31). Subido
  a main («súbelo a main»; main no había avanzado). Pruebas: pantallas 643 (3 nuevas); lint sin errores; compilación bien; revisado en el navegador
  (celular y computador: con solo «Digitar» no sale «Ver como»; con «Mis Líderes» sale y pasa al panel de
  líder). QA que mira: 3651 pasaron, 0 fallaron, 22 saltadas. QA que escribe: 84 pasaron, 0 fallaron
  (con `[coo-rol]` ajustada a la regla nueva). La base local quedó como estaba.

- **5 nov 2026 (noche)** — Revisión de lo que subió la otra sesión (puntos 26 a 29, main 370cbd8),
  antes de quedar solo esta sesión: pruebas del servidor 818 y de pantallas 640; lint sin errores;
  compilación bien. En el código nuevo, nada riesgoso: las rutas nuevas (historial y su Excel) son solo
  del Admin, el nombre del archivo se limpia y las búsquedas van con parámetros, de un solo coordinador
  o digitador. QA que mira: 3648 pasaron, 0 fallaron, 22 saltadas (147 de 215 puntos). QA que escribe:
  84 pasaron, 0 fallaron (75 de 215 puntos). La base local quedó como estaba.

- **5 nov 2026** — Subido a main («perfecto hazlo, y subes a main»; main no había avanzado, f392d5c,
  y las dos QA de abajo se corrieron con este mismo código): (1) verificar otra campaña: ↩ «La foto»
  en Devolver (en «Por corregir» se pone una nueva con «Cambiar la foto»; sin ella no se manda) y ✗
  «La foto es falsa o repetida» en «No entra» (se puede pedir revisar); (2) el menú: Super Admin ›
  Verificación con todas las que van, «+ Nueva verificación», «Ver cómo va», «Integrar lo
  verificado» y una sola línea en Integrar; Digitadores como opción propia del menú y «Verificar
  «X»» en Validación; las pestañas que no caben en el computador pasan al siguiente renglón; (3) la
  actividad del coordinador y del digitador con «Historial» (todo lo que digitó y verificó, con
  buscar y filtros; tarjetas en el celular) y «⬇ Descargar» (Excel por partes en el servidor y PDF de
  resumen); Escape en una ventana encima de otra cierra solo la de arriba; el texto de la cédula de
  un líder o coordinador devuelto dice la verdad. Pruebas: servidor 818, pantallas 640; lint sin
  errores; compilación bien; revisado en el navegador (computador y celular, con la QA que escribe y
  capturas). QA que mira: 3757 pasaron, 0 fallaron, 17 saltadas (149 de 215 puntos). QA que escribe:
  84 pasaron, 0 fallaron (75 de 215 puntos).

- **5 nov 2026** — Ajustes de verificar otra campaña en equipo, subidos a main («dale sube a
  main»; main no había avanzado, beca4e4, y las dos QA de abajo se corrieron con este mismo
  código): «Ver los N» con el celular y la dirección cada uno en su columna; los avisos de
  repetidos con los números de la campaña destino y sin «No está en el censo»; ⚠ «No aparece» en
  cada fila de la tabla; la tabla usa el ancho de la pantalla; la miniatura de la foto de registro
  de cada persona (tabla, celular y «Ver los N»; se toca y se ve grande); y lo nuevo de un líder se
  suma al paquete abierto de quien lo tiene (al final, en unos 30 s, sin pasar de 200, con aviso;
  no se le reparte a otro mientras tanto). Pruebas: servidor 811, pantallas 631; lint sin errores;
  compilación bien; revisado en el navegador (computador y celular, con la QA que escribe y
  capturas). QA que mira: 3687 pasaron, 0 fallaron, 17 saltadas. QA que escribe: 81 pasaron, 0
  fallaron. Juntas: 214 de 214 puntos.

- **5 nov 2026** — Guía de pruebas al día con lo que hay en main (272 pasos), en dos tandas:
  (1) «No encontrados en censo» (`rep-noenc`) dice qué revisar de los filtros por coordinador y líder y
  de la hoja por coordinador (marcado «Volver a probar»); la sesión 7 trae la verificación en equipo del
  punto 25, con 4 pasos nuevos de `qa/checklist.json` (`sup-verificar-equipo`, `car-verificar-paquete`,
  `car-verificar-ver-los-n`, `ver-origen-verificacion`), el Digitador 2 en el iPhone y 2–2,5 h.
  (2) Con lo de los puntos 26 a 28: Super Admin › Verificación («+ Nueva verificación», «Integrar lo
  verificado»), «Digitadores» y «Verificar «X»» en el menú, devolver por «La foto» y «La foto es falsa o
  repetida», «Cambiar la foto» en «Por corregir», y el paso nuevo `car-historial` (Historial y Descargar
  del coordinador y del digitador) en la sesión 5. Ninguno de los pasos que cambiaron estaba marcado,
  así que solo `rep-noenc` quedó por volver a probar.

- **5 nov 2026** — Verificar otra campaña en equipo (punto 25), subido a main («súbelo a main»;
  main no había avanzado, f4b126e, y las dos QA de abajo se corrieron con este mismo código):
  el admin de la campaña destino escoge su equipo y a cada verificador le llega su paquete solo (hasta
  200, sin repetir; quieto, vuelve a la bolsa; «Liberar»; coordinadores fijos; «A mano»); el
  verificador tiene «Tu paquete», atajos, «Ver los N» y una tabla de trabajo (corregir en la celda,
  decidir varios, aprobar de a varios solo sin aviso; tarjetas en el celular); integrar toda la
  campaña corre en el servidor con pantalla de progreso; la campaña de origen tiene «Verificación»
  (resumen, por corregir, no entraron con pedir revisión, entraron, Excel), sin el nombre del
  verificador. Medido con 288 mil: apartar un paquete ~1 s, el paquete o una ficha milisegundos, el
  resumen ~1 s. Pruebas: servidor 811, pantallas 631; lint sin errores; compilación bien; revisado en
  el navegador (computador y celular, con la QA que escribe y capturas). QA que mira: 3687 pasaron,
  0 fallaron, 17 saltadas (la primera corrida encontró un 403 en Digitadores de una Edil: arreglado).
  QA que escribe: 80 pasaron, 0 fallaron. Juntas: 214 de 214 puntos. Main no había avanzado (f4b126e).

- **5 nov 2026** — «No encontrados en censo» por coordinador (punto 23, la versión sencilla) y entrar
  con el usuario vacío sin poner en pausa al «usuario vacío» (punto 24). Pruebas: servidor
  807, pantallas 626; lint sin errores; compilación bien; revisado en el navegador (computador y celular:
  filtros Coordinador y Líder; computador: Excel todo junto y una hoja por coordinador, sin subtotales,
  y el PDF con una página por coordinador). QA que mira: 3489 pasaron, 0 fallaron (con `[rep-noenc]`
  nueva). QA que escribe: 70 pasaron, 0 fallaron. En la QA se ajustó `[ext-detalle]`: cuenta los
  afiliados al día antes y después de comparar (antes leía «antes» de lo armado para Informes, que puede
  tener hasta 15 minutos, y no cuadraba si en ese rato se agregaban afiliados). La base local quedó como
  estaba. Subido a main («súbelo a main»); main no había avanzado.

- **5 nov 2026** — Orden por cédula como número (punto 22) en Coordinadores, Líderes y Afiliados, con
  un índice nuevo para Afiliados (medido con 300 mil). Pruebas: servidor 805, pantallas 618; lint sin
  errores; compilación bien; revisado en el navegador (computador: las tres listas ▲ y ▼; celular:
  Coordinadores). QA que mira: 3477 pasaron, 0 fallaron; QA que escribe: 70 pasaron, 0 fallaron.
  Subido a main con los arreglos de los puntos 19 a 21 («dale, arregla el orden por cédula y luego súbelo
  a main»); main no había avanzado.

- **5 nov 2026** — Arreglos de lo que encontró la QA que escribe (puntos 19, 20 y 21), en la rama:
  «Ver como» en «Digitar»; «Fichas para imprimir» con todos los afiliados aunque «Ocultar a los
  Líderes…» esté prendido; «BORRAR CREDENCIALES» con código, respaldo y de una vez en el servidor;
  plurales y «(contando al líder)». Pruebas: servidor 805, pantallas 616; lint sin errores;
  compilación bien; revisado en el navegador (celular: coordinador con dos roles en «Digitar»;
  computador: Credenciales y Configuración). QA que mira: 3475 pasaron, 0 fallaron. QA que escribe:
  69 pasaron, 1 falló (el orden por cédula, punto 22, que no es de estos arreglos), 0 saltadas (las dos
  que estaban apartadas ya pasan). En la QA que escribe se ajustó: el cupo de digitadores de la
  campaña de prueba lo pone la prueba en su copia (`ensureDigitizerQuota`; antes dependía de la base
  copiada) y el 400 del código mal escrito en «BORRAR CREDENCIALES» es a propósito.
  - Para correr la QA que escribe en esta máquina hay que pasarle las variables del servidor local
    (simulador de fotos y demás): sin ellas, 14 pruebas fallan por «faltan variables… S3_BUCKET».

- **4 nov 2026** — QA fases 2 y 3 subidas a main (con «súbelo a main»). Solo cambian `qa/` y
  `docs/`; la app no cambia. Antes de subir: main no había avanzado (aa72c83); lint y compilación del
  servidor y las pantallas sin errores; QA que solo mira, 3569 pasaron, 0 fallaron, 17 saltadas (las
  de siempre); QA que escribe, 68 pasaron, 0 fallaron, 2 saltadas (los errores de los puntos 19 y 20,
  que siguen por arreglar en la otra sesión). Juntas: 210 de 210 puntos.
- **4 nov 2026** — QA fase 3, en la rama (falta subir a main): 23 pruebas nuevas en `qa/escribe/e2e/30`
  a `37` (Configuración, credenciales, sesiones, Super Admin, integrar, verificar campaña, respaldos,
  Edil y verificación en dos pasos), cada una en campañas que crea en la copia. Main no había avanzado
  (aa72c83). QA que escribe completa (fases 2 y 3): 68 pasaron, 0 fallaron, 2 saltadas (las dos con
  error de la app, puntos 19 y 20); 70 puntos. QA que solo mira: 3569 pasaron, 0 fallaron, 17 saltadas
  (las de siempre); 149 puntos. Juntas: 210 de 210. Error encontrado (lo arregla la otra sesión):
  punto 20. Observaciones por decidir: punto 21.
- **4 nov 2026** — QA fase 2, en la rama (falta subir a main): `npm run qa -- escribe`, la QA que sí
  escribe, sobre una copia local que se borra al final (43 pruebas, 47 puntos; con la QA que mira,
  184 de 210). Encontró un error para la otra sesión (punto 19: «Ver como» en «Digitar»). Corridas:
  la que escribe, 43 pasaron, 0 fallaron, 1 pendiente (ese error); la QA completa que mira, 3569
  pasaron, 0 fallaron.

- **2 nov 2026** — Guía de pruebas a mano (9 sesiones, 266 pasos) para que el usuario pruebe en
  Railway con 5 equipos, con marcas, notas y capturas que Claude lee para los arreglos. Antes, QA
  completa sobre main con los cambios de la otra sesión (cd4b029): 3468 pasaron, 0 fallaron.

- **2 nov 2026** — Fichas para imprimir: sale solo lo marcado, aunque alguien tenga dos roles (una
  coordinadora que también es líder ya no trae «Como líder» ni «Sus afiliados» si no se marcaron); si
  alguno de la lista tiene otro rol, sus casillas salen aparte con cuántos son. QA completa: 3569
  pasaron, 0 fallaron.

- **2 nov 2026** — Revisión de lo nuevo de la otra sesión: sin huecos de seguridad. Arreglos: la
  prueba de barrios «Cargar una lista» ya no falla a veces, y el aviso al arrancar sin
  `SUPERADMIN_2FA_KEY` menciona las contraseñas de los ayudantes. QA completa: 3462 pasaron, 0 fallaron (con los datos de prueba de `qa/datos/campana-prueba.mjs` cargados; sin ellos fallan 9 del navegador que necesitan fotos, censo y cumpleaños).

- **2 nov 2026** — Fichas: «Imprimir ficha» deja escoger qué sale («Qué sale ▾» en la vista
  previa: foto, datos personales, dónde vota, como coordinador o líder y sus listas, con «Todo» y
  «Solo los datos»); Informes › «Fichas para imprimir»: las de los coordinadores, los líderes de un
  coordinador o los afiliados de un líder, una por hoja, hasta 100 por archivo, escogiendo qué sale.
- **2 nov 2026** — Ayudantes: con la foto obligatoria, el ayudante no digita a líderes sin foto ni
  si al coordinador le falta la suya (la toma el coordinador; también lo revisa el servidor); «Tus
  ayudantes para digitar» del coordinador queda plegable (una línea cerrada, uno a la vez abierto);
  Credenciales filtra «Ayudante de coordinador» y «Digitador» y dice de qué coordinador es cada
  ayudante.
- **2 nov 2026** — «Cuándo fue» legible en el mapa de los pedagogos, Credenciales («Última
  conexión») y el Mapa de planeación: minutos, hoy, ayer, el día de la semana o la fecha.
- **2 nov 2026** — Dónde tienes tu sesión abierta: el admin, el supervisor y el visor (abajo en el
  menú, computador y celular) y el Super Admin (Seguridad) ven en qué equipos entraron y cierran uno
  o «las otras»; el equipo cerrado sale con el aviso en la entrada; «Cerrar sesión» lo saca de la
  lista; el admin que se da contraseña nueva a sí mismo sigue adentro. Arreglo de paso: los Excel y PDF
  que se descargan llevaban en el nombre la fecha de mañana después de las 7 p. m. (hora
  universal); ahora llevan la de Colombia.
- **1 nov 2026** — Calendarios de actividad: el año en la tira de meses cuando la campaña
  pasa de un año a otro.
- **1 nov 2026** — El admin verifica desde su panel: pestaña «Verificar» en Cargas ›
  Digitadores (computador y celular), «Solo tú» y «Puedes ayudar», el número rojo del menú, «Este
  ya lo verificó …» cuando otro llega primero, y «EL ADMIN» como quien verificó.
- **1 nov 2026** — Ayudantes del coordinador: el admin los crea, les cambia la
  contraseña, los suspende y los quita; digitan como el coordinador; el coordinador ve sus usuarios
  y contraseñas; el verificador y el calendario dicen quién digitó.
- **1 nov 2026** — Dos errores: un Excel de afiliados con una cédula de otro líder ya no le cambia
  los datos a esa persona; el censo con una cédula repetida ya no se cae (se toma la última y se avisa
  cuántas venían repetidas). Tres pruebas de la QA que suponían ver toda la lista de una vez (los
  líderes de Organización en el celular y los cumpleaños de la semana) ahora buscan y usan «Ver más».
- **1 nov 2026** — QA fase 1: la QA usa las pantallas como cada rol (145 de 202 puntos solos);
  datos de la campaña de prueba; el reporte no cuenta lo saltado. Informes livianos y sin esperas;
  ronda de carga con tareas pesadas; fotos de los líderes en la ficha del coordinador (con PDF);
  calendario del digitador con lo verificado de otra campaña; verificar una campaña antes de
  integrarla; fotos opcionales (Manual, digitador, edil) que pasan al integrar; arreglos de
  rendimiento en plena jornada.
- **31 oct 2026** — Calendarios de coordinadores y digitadores; verificador con dos vistas y
  «Devolver para corregir»; alertas de datos raros; coordinador con totales, buscador y filtros;
  verificación en dos pasos del Super Admin; tarjetas del pedagogo de afiliados con dirección y
  celular.
- **30 oct 2026** — Coordinadores que digitan con verificador; en línea y plazos; foto de la
  persona y de registro; restaurar personas desde un respaldo.
- **19–29 oct 2026** — Barrios y ciudades; listas largas por partes; lector de Excel a gran escala;
  digitadores (asignar, sin señal, plantilla Excel); EVE sin internet; límites de intentos al
  entrar; búsqueda rápida; Informes armados una vez para todos; listo para 2 servidores; respaldos;
  cruzar listas; exportar.
