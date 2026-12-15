# Pasada 2 de la fase 4: el reparto entre dos sesiones

La fase 4 del plan de seguridad (`docs/plan-seguridad.md`) pide dos revisiones a fondo (perfil `deep`) antes de montar
con datos reales. La pasada 1 está hecha (26–29 nov 2026) y sus hallazgos, arreglados. La pasada 2 arrancó el 30 nov
en la sesión A y quedó en pausa el 3 dic por pedido del usuario. El 7 dic el usuario pidió retomarla entre dos
sesiones: «quiero que te hagas un plan de trabajo […] para que ambos trabajen y no se pisen, para terminar esa fase de
seguridad». Este archivo es el reparto. El método es el de siempre: `.claude/skills/security-audit` (Cloudflare) y
`.claude/skills/eve-seguridad`, que manda.

## Dónde estamos (7 dic 2026)

- **Pasada 1:** 68 hallazgos en `docs/seguridad/hallazgos.md`, todos arreglados o resueltos, menos dos que se cierran al
  montar: el n.º 5 (`CENSO_FULL`) y el n.º 64 (la memoria del servidor; se cierra cuando Railway quede con 4 GB).
- **Pasada 2:** 52 temas, que salieron del reconocimiento de la sesión A sobre el código `d002290`.
  - En la oleada 1 terminaron 8 de sus 37 revisores, que cubren 11 temas: lo que dejaron falta verificarlo.
  - Los demás temas están pendientes.
  - Desde `d002290` cambió el código: los puntos 86 y 87 (campos obligatorios al digitar; actividades para
    coordinadores y «Qué ve cada pedagogo»), las pruebas de carga (`qa/carga`), el vigía y CloudFront para las fotos
    (punto 89). Todo eso está en main desde la subida del 7 dic.
- **Lo que se revisa:** main desde esa subida. Cada sesión trae main antes de empezar y revisa el código de hoy, no
  el de `d002290`.

## Quién hace qué

| | Sesión A | Sesión B |
|---|---|---|
| Quién | La sesión que empezó la pasada 2: tiene su carpeta temporal con el reconocimiento, los 52 temas y lo de la oleada 1 | La otra sesión, en una cuenta Claude Pro (límite de uso más chico) |
| Rama | `claude/ecstatic-maxwell-ky0tyy` | La de su sesión |
| Temas | 33: los 11 de la oleada 1 y 22 pendientes (tabla A) | 19, todos pendientes (tabla B) |
| Hallazgos nuevos | n.º 69 a 99; llenos esos, desde el 150 (9 dic) | n.º 100 a 149 |
| Revisores a la vez | Hasta 8 | Hasta 3. Si el límite corta seguido, sin revisores, tema por tema |
| Al final | El crítico de cobertura de los 52 temas, el informe y marcar la fase 4 | Su tabla al día y sus hallazgos verificados |

**A, en palabras:** entrar y sesiones, la campaña de cada pedido y lo que se comparte en `public`, lo del Super Admin
(soporte, censo, verificar e integrar campañas, respaldos, código de seguridad, cuentas), llaves y configuración, fotos
con CloudFront, Google y las filas de espera, borrar y buscar personas. También verifica lo que dejó la oleada 1.

**B, en palabras:** cada rol con solo su gente (coordinador, ayudante, líder, digitador, verificador, Visor, auxiliar,
Supervisor, la Edil), las actividades con los líderes, lo que sale (registros, Historial, respuestas, exportes e
informes), las cargas de Excel y lo que las pantallas guardan, pintan o reenvían.

Los revisores de B, de a uno o dos temas, como los agrupó el reconocimiento. Son 13:

- 17
- 4 y 22
- 18
- 24
- 28 y 37
- 2
- 31
- 45
- 33 y 50
- 29 y 34
- 47 y 51
- 48
- 49 y 52

## Reglas para no pisarse

- **Documentos:**
  - Cada sesión edita solo su parte: su tabla aquí abajo, su sección al final de `docs/seguridad/hallazgos.md`
    (corridas y hallazgos) y su parte del punto 90 de `docs/contexto.md`.
  - El historial (§10) lo escribe cada una, y la que sube a main de segunda junta las dos entradas.
- **Arreglos:**
  - La auditoría no arregla. Cada hallazgo confirmado se le explica al usuario en palabras simples, con una
    propuesta, y se arregla con su «dale», con pruebas, la QA completa y el chequeo de escala si toca pantallas o
    listas.
  - Cada sesión arregla solo los hallazgos de sus temas.
  - Antes de tocar un archivo, se anota en «Archivos tomados» del punto 90 y se sube a la rama. Si la otra sesión ya lo
    tiene, se espera o se coordina por el usuario.
- **main:** solo con «súbelo a main», con la QA completa (la que mira y la que escribe) y el chequeo de escala. Las dos
  traen main antes de empezar, antes de arreglar y antes de subir. La que sube de segunda trae main y corre la QA otra
  vez.
- **Lo que puede perderse:** cada sesión lleva un `ESTADO.md` en su carpeta temporal para retomar si el límite de uso
  la corta, y sube su tabla de estado a su rama cada vez que cierra un tema. Si la carpeta temporal se pierde (el
  contenedor se cierra), solo se rehacen los temas que estaban en curso.
- **Las de siempre** (`.claude/skills/eve-seguridad`):
  - solo en local; lo que escribe, sobre una copia;
  - nada contra Railway, Vercel, Amazon ni datos reales, y nada de código de afuera;
  - los informes completos van fuera del repositorio; aquí y en `hallazgos.md`, solo el estado y el resumen, sin
    datos de personas, claves, códigos de campaña ni pasos para aprovechar un hueco.
- **Si las dos encuentran lo mismo** (un tema roza el de la otra), lo anota la primera que lo confirma. La segunda
  pone «igual al n.º N» en su tabla y no lo repite.

## Cuándo se termina la fase 4

1. Las dos tablas, con todos sus temas «cubierto», «cubierto: n.º …» o «por validar: falta …» (el dato exacto).
2. La sesión A corre el crítico de cobertura sobre los 52 temas, leyendo las dos tablas y lo nuevo desde `d002290`, y
   escribe su informe fuera del repositorio.
3. Los hallazgos confirmados, arreglados en main o aceptados por el usuario.
4. La fase 4 se marca en `docs/plan-seguridad.md` con el resultado. Lo que dependa de montar queda en
   `docs/por-checar-al-montar.md`.

## Para arrancar la sesión B

Abrir una sesión de Claude Code con acceso al repositorio `especialproyecto0-cmyk/proyecto-especial` y pegarle esto:

```text
Eres la sesión B de la pasada 2 de la fase 4 de seguridad de EVE (repositorio especialproyecto0-cmyk/proyecto-especial).
Responde siempre en español. Trabaja en la rama de tu sesión; a main solo cuando el usuario diga «súbelo a main».

1. Trae main y lee, en este orden: CLAUDE.md, docs/seguridad/pasada-2.md (el reparto: tú eres B), docs/plan-seguridad.md,
   docs/seguridad/modelo-de-amenazas.md, docs/seguridad/hallazgos.md, el punto 90 de docs/contexto.md,
   .claude/skills/eve-seguridad/SKILL.md y .claude/skills/security-audit/SKILL.md (con los archivos que este pida).
2. Tu parte: los 19 temas de la tabla B de docs/seguridad/pasada-2.md, nada más. Los de la tabla A los hace la sesión A:
   en tu corrida van como out_of_scope («los hace la sesión A»).
3. Corrida deep acotada a tus temas, con la carpeta fuera del repositorio (<tu carpeta temporal>/security-audit/eve/run-b1).
   Haz un reconocimiento corto de tu parte y después un revisor por grupo (los 13 grupos de pasada-2.md). Valida y
   verifica cada posible hallazgo antes de darlo por confirmado. Lo ya arreglado en hallazgos.md no es nuevo: revisa
   que siga en pie.
4. Tu cuenta es Claude Pro: como máximo 3 revisores a la vez. Si el límite de uso corta seguido, sigue sin revisores,
   tema por tema. Lleva un ESTADO.md en tu carpeta temporal para retomar.
5. Solo en local: levanta la base de prueba, el simulador de Amazon, el servidor y las pantallas como dice qa/README.md.
   Lo que escribe, sobre una copia (como qa/escribe/run.mjs). Nada contra Railway, Vercel, Amazon ni datos reales.
   Nada de código de afuera.
6. Lo que sube a tu rama: tu tabla B en pasada-2.md (estado de cada tema), tu sección «Pasada 2 — sesión B» al final
   de docs/seguridad/hallazgos.md (corridas y hallazgos n.º 100 a 149, sin datos de personas, claves ni pasos para
   aprovecharlos) y tu parte del punto 90 de docs/contexto.md. No toques lo de la sesión A.
7. La auditoría no arregla. Cada hallazgo confirmado se le explica al usuario en palabras simples (qué pasa, quién
   podría hacerlo, qué tan grave) con una propuesta, y se arregla con su «dale». Antes de tocar un archivo, anótalo en
   «Archivos tomados» del punto 90 y súbelo a tu rama; si la sesión A ya lo tiene, espera o pregúntale al usuario.
8. Nunca muestres valores de claves, contraseñas, el código de seguridad de una campaña ni cédulas, celulares o
   direcciones de personas: ni en el chat, ni en los documentos, ni en capturas.

Empieza por el paso 1 y cuéntame en pocas líneas qué entendiste y cómo vas a arrancar.
```

## Tabla A (la edita solo la sesión A)

Caminos de partida: `b/` es `backend-eve/src/` y `f/` es `frontend-eve/src/`. Son por dónde empezar, no el límite.

| # | Tema | Clase | Dónde empezar | Estado |
|---|---|---|---|---|
| 6 | Verificación en dos pasos (Super Admin y Admin) | Permisos | `b/auth/two-factor.service.ts`, `b/auth/admin-two-factor.service.ts`, `b/auth/totp.ts` | cubierto (9 dic): sin hallazgos |
| 9 | Dirección de quien pide (X-Forwarded-For, X-Real-IP) e iconBase | Cadena de confianza | `b/auth/client-connection.ts`, `b/platform/platform.controller.ts`, `b/tenancy/look.ts` | por validar: n.º 99 (9 dic) |
| 10 | Cada pedido con pase (JWT) | Permisos | `b/auth/jwt.strategy.ts`, `b/auth/login-sessions.service.ts`, `b/auth/jwt-secret.ts` | cubierto (9 dic): sin hallazgos |
| 13 | Llamador, pedagogos y revisor | Permisos | `b/calls`, `b/pedagogy`, `b/affiliate-pedagogy` | cubierto: n.º 75, 76 (9 dic) |
| 25 | Lecturas del Super Admin sobre cualquier campaña | Permisos | `b/platform/campaign-ops.service.ts`, `b/platform/platform.controller.ts`, `b/platform/census-switch.service.ts` | cubierto (9 dic): sin hallazgos |
| 26 | Integrar una campaña en otra | Cadena de confianza | `b/platform/campaign-ops.service.ts`, `b/platform/integration-photos.ts`, `b/backups/backup-before.interceptor.ts` | cubierto: n.º 86 (9 dic) |
| 32 | Memorias compartidas (report-data, líderes, versiones de datos) y la de 30 s de las pantallas | Permisos | `b/shared/shared-json-cache.ts`, `b/tenancy/data-versions.ts`, `b/affiliates/affiliates.controller.ts` | cubierto (9 dic): sin hallazgos |
| 38 | Modo discreto, dirección neutra y CORS | Inyección | `b/tenancy/look.controller.ts`, `b/tenancy/look.ts`, `b/shared/cors-origins.ts` | cubierto (9 dic): sin hallazgos |
| 40 | Arranque del Super Admin desde variables (usuario, clave, reinicio de 2 pasos) | Lógica | `b/tenancy/tenancy.bootstrap.ts`, `b/tenancy/platform-admin.entity.ts`, `b/auth/two-factor.service.ts` | cubierto: n.º 73 (9 dic) |
| 43 | Encargado de punto y el día de transporte | Permisos | `b/transport/transport-day.service.ts`, `b/transport/transport-day.controller.ts`, `b/transport/transport-events.service.ts` | cubierto (9 dic): sin hallazgos |
| 44 | Plan de transporte del Admin | Lógica | `b/transport/transport-plan.service.ts`, `b/transport/transport-day.service.ts`, `b/transport/transport.rules.ts` | cubierto: n.º 92, 93 (9 dic) |
| 7 | Entrar con usuario y clave (sin sesión) | Abuso y fugas | `b/auth/auth.service.ts`, `b/auth/login-attempts.service.ts`, `b/auth/login-pace.ts` | cubierto: n.º 69, 70, 77, 79 (9 dic) |
| 41 | Buscar la campaña de un usuario al entrar (UNION sobre todas) | Lógica | `b/tenancy/tenancy.service.ts`, `b/auth/login-attempts.service.ts`, `b/app.module.ts` | cubierto: n.º 91 (9 dic) |
| 8 | Cambiar de rol (coordinador y líder) | Cadena de confianza | `b/auth/auth.service.ts`, `b/auth/auth.controller.ts`, `b/auth/jwt.strategy.ts` | cubierto: n.º 78 (9 dic) |
| 27 | Entrar como soporte y volver | Cadena de confianza | `b/platform/platform.service.ts`, `b/auth/jwt.strategy.ts`, `f/utils/platformSession.js` | cubierto: n.º 96 (9 dic) |
| 46 | Restablecer claves, suspender, vencer y quitar cuentas | Lógica | `b/users/users.service.ts`, `b/users/users.controller.ts`, `b/users/removed-accounts.service.ts` | cubierto: n.º 94, 95 (9 dic) |
| 39 | Código de seguridad de la campaña (25 usos) | Permisos | `b/tenancy/security-code.guard.ts`, `b/tenancy/security-code.service.ts`, `b/tenancy/campaign.entity.ts` | cubierto: n.º 74, 94 (9 dic) |
| 42 | La campaña de cada pedido y el SQL a mano | Permisos | `b/tenancy/tenant.middleware.ts`, `b/tenancy/tenancy.service.ts`, `b/tenancy/entities.ts` | cubierto (9 dic): sin hallazgos |
| 30 | Tablas de public con datos de varias campañas | Permisos | `b/sensitive-log`, `b/movements`, `b/auth/login-sessions.service.ts` | cubierto: n.º 81 (9 dic) |
| 15 | Subir el censo (DBF) | Archivos y recursos | `b/census`, `b/scripts/dbf.ts` | cubierto: n.º 87 (9 dic) |
| 16 | Cruce con el censo y CENSO_FULL | Abuso y fugas | `b/census`, `b/map`, `b/lookup` | cubierto: igual al n.º 5 (ya conocido; se cierra al montar con `CENSO_FULL`) (9 dic) |
| 23 | Escrituras de una campaña en catálogos de public (barrios, puestos, ciudades) | Lógica | `b/neighborhoods`, `b/transport/transport-walk.service.ts`, `b/cities` | cubierto: n.º 85 (9 dic) |
| 14 | Verificar otra campaña (escribe en el origen) | Permisos | `b/campaign-verify`, `b/platform/platform.controller.ts` | cubierto: n.º 97 (9 dic) |
| 11 | Llaves, cifrado y números al azar | Llaves | `b/auth/secret-box.ts`, `b/auth/jwt-secret.ts`, `b/auth/totp.ts` | cubierto: n.º 74 (9 dic) |
| 12 | Respaldos: crear, bajar, subir y restaurar | Abuso y fugas | `b/backups` | cubierto: n.º 72 (9 dic) |
| 36 | Fotos en S3 (permisos firmados) | Archivos y recursos | `b/storage`, `b/people/person-photo.service.ts`, `b/backups/foreign-photos.ts` | cubierto: n.º 89 (9 dic) |
| 1 | Dependencias y lo que está en el repositorio | Lo obvio | `backend-eve/package.json`, `backend-eve/package-lock.json`, `frontend-eve/package.json` | por validar: falta que el dueño confirme un dato (el detalle queda fuera del repositorio) (9 dic) |
| 21 | Configuración y modos (producción, sincronizar la base, TLS, ACCOUNT_ACTIVE, CLIENT_MODE) | Lógica | `b/main.ts`, `b/app.module.ts`, `b/auth/jwt-secret.ts` | cubierto: n.º 90; por validar: n.º 98 (9 dic) |
| 5 | Comodín: lo que mezcla partes que no se pensaron juntas | Comodín | `b/platform`, `b/backups`, `b/campaign-verify` | cubierto: n.º 80 (9 dic) |
| 19 | Gasto de Google | Lógica | `b/google-maps`, `b/shared/geocode-batch.ts`, `b/shared/google-geocoding.util.ts` | cubierto: n.º 82 (9 dic) |
| 35 | Filas de espera y trabajos que comparten todas las campañas | Lógica | `b/shared/xlsx-stream.ts`, `b/shared/spreadsheet-reader.ts`, `b/jobs` | cubierto: n.º 71, 88 (9 dic) |
| 3 | Borrar, eliminados y volver a entrar | Cadena de confianza | `b/affiliates/affiliate-removals.service.ts`, `b/campaign-verify`, `b/affiliate-pedagogy` | cubierto: n.º 83 (9 dic) |
| 20 | Búsqueda y ficha de una persona | Abuso y fugas | `b/lookup`, `b/people` | cubierto: n.º 84 (9 dic) |

### Temas que agregó el crítico de cobertura de A (9 al 15 dic)

Lo que ningún tema de arriba miraba. Los numera la sesión A con «c»; no son de B. c23 y c24 los encontró el crítico de
los 52 temas (15 dic), que leyó las dos tablas; también vio que tres hallazgos de A tienen la misma causa que el
n.º 103, el 106 y el 119 de B, y en el informe se cuentan una vez.

| # | Tema | Clase | Dónde empezar | Estado |
|---|---|---|---|---|
| c1 | Personas por ruta directa (ver, buscar y crear) y la foto que se guarda con la persona | Cadena de confianza | `b/people/people.controller.ts`, `b/people/people.service.ts`, `b/people/person.entity.ts` | cubierto: n.º 150, 151 (9 dic) |
| c2 | Cuentas de ayudante, auxiliar del Visor y usuario del punto: cambios que guardan la cuenta entera | Lógica | `b/digitizers/coordinator-helpers.service.ts`, `b/notebook/visor-aux.service.ts`, `b/transport/transport-plan.service.ts` | cubierto: misma causa que el n.º 95 (9 dic) |
| c3 | Avisos en vivo de Transporte | Archivos y recursos | `b/transport/transport-day.controller.ts`, `b/transport/transport-events.service.ts`, `b/main.ts` | cubierto: n.º 152, 153 (9 dic) |
| c4 | Campaña suspendida: trabajos de fondo que siguen corriendo | Lógica | `b/transport/transport-walk.service.ts`, `b/jobs/platform-jobs.service.ts`, `b/platform/platform.service.ts` | cubierto: n.º 154 (9 dic) |
| c5 | QA que escribe (su copia de la base, su servidor y sus pantallas) | Cadena de confianza | `qa/escribe/run.mjs` | cubierto: n.º 155 (9 dic) |
| c6 | Pruebas de carga contra la base de producción (`qa/carga`) y el vigía (`vigia`) | Cadena de confianza | `qa/carga/lib/guardas.js`, `qa/carga/sembrar.mjs`, `vigia` | fuera de esta pasada (no estaba en lo que se revisa): se le propone al dueño revisarlo aparte |
| c7 | Listas de afiliados de toda la campaña (todos, por revisar, pendientes, reclamos) | Abuso y fugas | `b/affiliates/affiliates.controller.ts`, `b/affiliates/affiliates.service.ts`, `b/people/person.entity.ts` | cubierto: n.º 156 (13 dic) |
| c8 | La fila de la campaña cambiada a la vez por el Admin y el Super Admin | Lógica | `b/tenancy/tenancy.service.ts`, `b/tenancy/campaign.entity.ts`, `b/digitizers/digitizers.controller.ts` | cubierto: n.º 157 (13 dic) |
| c9 | Editar y borrar a la vez en Organización (afiliados, líderes, coordinadores) | Lógica | `b/affiliates/affiliates.controller.ts`, `b/affiliates/affiliates.service.ts`, `b/affiliates/affiliate-removals.service.ts` | cubierto: n.º 158 (13 dic) |
| c10 | Avisos al celular que manda el Encargado de punto | Archivos y recursos | `b/transport/transport-day.controller.ts`, `b/transport/transport-day.service.ts`, `b/transport/transport-push.service.ts` | cubierto: n.º 159 (13 dic) |
| c11 | Lo que el arranque del servidor reescribe en cada campaña, frente a restaurar un respaldo viejo | Cadena de confianza | `b/campaign-verify/campaign-verify.service.ts`, `b/campaign-verify/verify-rules.ts`, `b/backups/backups.service.ts` | cubierto: n.º 160 (13 dic) |
| c12 | Otros guardados de una fila leída antes: entregas y pedidos de carros, carros de confianza, «Corregir» del digitador, los 2 pasos del Super Admin, los interruptores de la campaña y Grupos | Lógica | `b/transport/transport-day.service.ts`, `b/transport/transport-plan.service.ts`, `b/digitizers/digitizers.service.ts`, `b/auth/two-factor.service.ts`, `b/system/system.service.ts`, `b/groups/groups.service.ts` | cubierto (13 dic): sin hallazgos |
| c13 | Otras listas de toda la campaña sin tope: afiliados para llamar y el historial de visitas de Pedagogía (con notas sin tope de largo) | Archivos y recursos | `b/calls/calls.service.ts`, `b/pedagogy/pedagogy.controller.ts`, `b/pedagogy/pedagogy.service.ts`, `b/main.ts` | cubierto: n.º 161 a 164 (13 dic) |
| c14 | Lo que vuelve a correr solo después de una caída o en cada arranque (respaldo de la noche, arranque de todas las campañas, tareas «una sola vez», totales de Movimientos, reintento de los avisos en vivo) | Archivos y recursos | `b/backups/backups.service.ts`, `b/tenancy/tenancy.module.ts`, `b/tenancy/tenancy.bootstrap.ts`, `b/affiliate-pedagogy/affiliate-pedagogy.service.ts`, `b/movements/movements.service.ts` | cubierto: n.º 165 y 166 (13 dic) |
| c15 | Datos de la persona sin tope de largo fuera de las notas (nombres, correo, celular, sexo, dirección) y el nombre de Grupos | Archivos y recursos | `b/people/person.entity.ts`, `b/digitizers/digitizers.service.ts`, `b/digitizers/coordinator-digit.service.ts`, `b/campaign-verify/campaign-verify.service.ts`, `b/affiliates/affiliates.service.ts`, `b/groups/groups.service.ts` | cubierto: n.º 169 y 175 (15 dic) |
| c16 | Otras expresiones que tardan con el cuadrado del largo: la celda LÍDER del Excel y la dirección en las alertas del coordinador (servidor y pantallas) | Archivos y recursos | `b/digitizers/digitizer-excel.rules.ts`, `b/digitizers/coordinator-alerts.ts`, `f/utils/coordinatorAlerts.js` | 1 confirmado: n.º 167; 1 sin veredicto (el sistema cortó la prueba; decide el usuario) (15 dic) |
| c17 | Recorridos de todas las campañas que se cortan si una falla (censo recortado, chequeo de Amazon, ciudades y barrios del Super Admin) y consultas de todas las campañas juntas | Archivos y recursos | `b/tenancy/tenancy.service.ts`, `b/census/census.service.ts`, `b/cities/cities.service.ts`, `b/neighborhoods/neighborhoods.service.ts`, `b/platform/platform.service.ts` | cubierto: n.º 171 y 172; 1 descartado (robustez, no seguridad) (15 dic) |
| c18 | Candados de una campaña que frenan a todas: restaurar, borrar una campaña y descargas sin leer, frente a entrar | Archivos y recursos | `b/backups/backups.service.ts`, `b/tenancy/tenancy.service.ts`, `b/shared/in-parts.ts`, `b/app.module.ts` | cubierto: n.º 170; 1 descartado (solo lo provoca el Super Admin) (15 dic) |
| c19 | Otras expresiones con vuelta atrás sobre lo que escribe la gente: la ciudad (municipios), direcciones armadas y caminos pedidos | Archivos y recursos | `b/shared/municipalities.ts`, `b/shared`, `b/cities`, `b/digitizers`, `b/campaign-verify`, `f/utils` | cubierto: n.º 168 y 174 (15 dic) |
| c20 | El candado de la base que comparten los índices de búsqueda de cada campaña y el respaldo de la noche | Archivos y recursos | `b/people/person-search.ts`, `b/backups/backups.service.ts`, `b/tenancy` | cubierto: n.º 176; n.º 178 por validar (depende de Railway) (15 dic) |
| c21 | Pedidos de todas las campañas que esperan en el pool principal a una tabla con candado (permiso del coordinador, presencia, verificadores) | Archivos y recursos | `b/auth/jwt.strategy.ts`, `b/campaign-verify`, `b/backups`, `b/app.module.ts` | cubierto: n.º 173 y 177; 1 sin veredicto (el sistema cortó la prueba; decide el usuario) (15 dic) |
| c22 | La «Distancia a pie» de cada noche: una campaña que falla corta a las que vienen después | Archivos y recursos | `b/transport/transport-walk.service.ts`, `b/google-maps`, `b/jobs` | n.º 181 por validar (depende de Google y de Railway) (15 dic) |
| c23 | Restaurar un respaldo con las suscripciones a avisos del celular: vuelve lo que se había soltado al cambiar de campaña | Cadena de confianza | `b/backups/backups.service.ts`, `b/backups/restore-access.ts`, `b/transport/transport-push.service.ts` | cubierto: n.º 179 (15 dic) |
| c24 | Ficha entera de otras personas a los roles de campo: Pedagogo de líderes, Pedagogo de afiliados y Llamador | Abuso y fugas | `b/pedagogy`, `b/affiliate-pedagogy`, `b/calls` | 1 confirmado: n.º 180; 1 validando; dejó un tema más para el crítico final (15 dic) |

## Tabla B (la edita solo la sesión B)

| # | Tema | Clase | Dónde empezar | Estado |
|---|---|---|---|---|
| 17 | Coordinador y ayudante | Permisos | `b/digitizers/coordinator-digit.service.ts`, `b/digitizers/coordinator-digit.rules.ts`, `b/digitizers/coordinator-helpers.service.ts` | pendiente |
| 4 | Líder: sus afiliados y fotos | Permisos | `b/affiliates/affiliates.controller.ts`, `b/affiliates/affiliates.service.ts`, `b/storage/photo-storage.ts` | pendiente |
| 22 | Mapa de planeación y puestos | Permisos | `b/map`, `b/voting-places` | pendiente |
| 18 | Digitador y verificador | Permisos | `b/digitizers/digitizers.service.ts`, `b/digitizers/digitizer-sheets.service.ts`, `b/digitizers/digitizer-rate.ts` | pendiente |
| 24 | Visor, auxiliar y libreta | Permisos | `b/notebook` | pendiente |
| 28 | Lo que escriben o borran el Supervisor y el Visor | Permisos | `b/qa/__snapshots__/route-permissions.txt`, `b/auth/roles.guard.ts`, `b/leaders/leaders.controller.ts` | pendiente |
| 37 | Lista blanca de la campaña Edil | Permisos | `b/tenancy/campaign-features.ts`, `b/tenancy/tenant.middleware.ts`, `b/affiliates/affiliates.controller.ts` | pendiente |
| 2 | Actividades con los líderes | Permisos | `b/activities` | pendiente |
| 31 | Registros, errores, Historial y Movimientos | Abuso y fugas | `b/sensitive-log`, `b/movements`, `b/shared/safe-exceptions.filter.ts` | pendiente |
| 45 | Respuestas con más datos de los que el rol necesita | Abuso y fugas | `b/users`, `b/lookup`, `b/digitizers/coordinator-helpers.service.ts` | pendiente |
| 33 | Cargas de Excel en el servidor | Archivos y recursos | `b/shared/upload-file.ts`, `b/shared/spreadsheet-reader.ts`, `b/shared/spreadsheet.worker.ts` | pendiente |
| 50 | Archivos leídos en el navegador (Excel, zip, gz) | Archivos y recursos | `f/utils/zipReader.js`, `f/utils/backupExcel.js`, `f/pages/ExcelUploadCard.jsx` | pendiente |
| 29 | Avisar al Historial de un exporte y los formatos de informe | Inyección | `b/sensitive-log`, `b/report-formats` | pendiente |
| 34 | Exportes e informes (Excel y datos de los PDF) | Abuso y fugas | `b/shared/xlsx-stream.ts`, `b/affiliates/affiliate-report-data.ts`, `b/calls` | pendiente |
| 47 | Lo guardado en el navegador al salir, en un 401, al cambiar de cuenta o de rol | Abuso y fugas | `f/App.jsx`, `f/api/axios.js`, `f/utils/offlineData.js` | pendiente |
| 51 | Service worker y avisos al celular | Cadena de confianza | `frontend-eve/sw/sw.js`, `f/utils/webPush.js`, `b/transport/transport-push.service.ts` | pendiente |
| 48 | Colas sin señal que se reenvían | Lógica | `f/hooks/useOfflineQueue.js`, `f/utils/offlineQueue.js`, `f/utils/transportQueue.js` | pendiente |
| 49 | Parámetros de la dirección y lo que la pantalla pinta o abre | Inyección | `f/utils/hashRoute.js`, `f/pages/PersonDetailPanel.jsx`, `f/pages/PersonDetailProvider.jsx` | pendiente |
| 52 | Encabezados, marcos y CORS del servidor | Lo obvio | `frontend-eve/vercel.json`, `frontend-eve/vite.config.js`, `frontend-eve/index.html` | pendiente |
