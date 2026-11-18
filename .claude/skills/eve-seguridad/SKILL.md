---
name: eve-seguridad
description: Revisión y auditoría de seguridad de EVE (servidor NestJS con una base por campaña, pantallas React y QA). Úsalo junto con el skill security-audit siempre que se revise la seguridad de EVE - la revisión rápida antes de subir a main, la auditoría por áreas o la de a fondo antes de montar con datos reales - y para cualquier pregunta de seguridad sobre este repositorio. Dice qué es lo delicado aquí, dónde está en el código y las reglas que no se rompen.
---

# Seguridad de EVE

Encima de `.claude/skills/security-audit/` (el de Cloudflare, sin cambios). Ese pone el método (fases, veredictos,
validadores); este pone lo de EVE: qué proteger, dónde mirar y las reglas de la casa. Si los dos chocan, gana este.
El plan completo está en `docs/plan-seguridad.md` y quién usa EVE y qué podría salir mal, en
`docs/seguridad/modelo-de-amenazas.md`. Leer los dos antes de empezar.

## Reglas que no se rompen

1. **Solo en local.** La base de prueba (`evesim`) o una copia suya (como hace `qa/escribe/run.mjs`), el servidor y
   las pantallas en `localhost`, el simulador de Amazon y sin Google (sin `GOOGLE_MAPS_API_KEY`). Nunca contra
   Railway, nunca con datos reales, nunca contra servicios de afuera.
2. **Lo que escribe, sobre una copia** o una campaña nueva de la copia; la base de prueba queda como estaba. No
   reiniciar el servidor ni sembrar datos mientras corre la QA.
3. **Nunca a la vista**: valores de claves (`qa/.env.qa`, las variables del servidor, `JWT_SECRET`,
   `SUPERADMIN_2FA_KEY`), contraseñas, claves de la app de autenticación, el código de seguridad de una campaña ni
   cédulas, celulares o direcciones de personas. Ni en el chat, ni en los informes, ni en las capturas. En lo que se
   guarde, un número de 6 cifras o más va tapado («…»).
4. **Los informes completos van fuera del repositorio**, en la carpeta temporal de la sesión
   (`<scratchpad>/security-audit/eve/run-<N>`; nunca dentro de EVE). Al repositorio solo sube el resumen sin
   datos, `docs/seguridad/hallazgos.md`.
5. **La auditoría no arregla.** Cada hueco confirmado se le explica al usuario en español y en palabras simples
   (qué pasa, quién podría hacerlo, qué tan grave), con una propuesta. Se arregla con su «dale», con pruebas y la
   QA completa, como cualquier cambio.
6. **Código de afuera no se corre.** Para probar algo se usa lo que ya está en el repositorio (EVE, su QA, sus
   dependencias instaladas). No se instala nada nuevo para auditar. Lo que no se pueda probar así queda «por validar»
   con el dato exacto que falta.
7. **El skill de Cloudflare pide un ambiente aislado sin internet para ejecutar código.** Aquí no lo hay completo:
   la app propia corre en el ambiente local de la QA (es el mismo que usan las pruebas de siempre) y las pruebas van
   solo contra `localhost`. Lo que necesite más aislamiento que eso, «por validar».

## Cómo se usa

- **Revisión rápida en cada entrega** (fase 3 del plan): antes de subir a main, perfil `quick`, solo sobre lo que
  cambió (`git diff origin/main...HEAD`). Además de lo del perfil, revisar la lista corta de abajo («En cada
  entrega»). Si sale algo, se dice antes de subir.
- **Auditoría por áreas** (fase 1): perfil `standard`, un área a la vez, en el orden de la tabla. Cada área es una
  corrida acotada a sus carpetas; las corridas se suman (la siguiente lee los `coverage-ledger.json` y
  `findings.json` de las anteriores, en la carpeta temporal).
- **A fondo** (fase 4): perfil `deep`, dos veces, antes de montar con datos reales.
- Para una pregunta suelta de seguridad: el modo guía del de Cloudflare, sin crear archivos.

## Qué es EVE, en lo que importa para la seguridad

- Servidor `backend-eve/` (NestJS + TypeORM + Postgres). **Una base aparte por campaña**: el schema `campaign_N`;
  lo compartido (campañas, Super Admin, censo, puestos, sesiones, intentos de entrar, Historial, Movimientos) en
  `public`. La campaña de cada petición la pone `tenancy/tenant.middleware.ts` desde el token, y los repositorios
  de cada campaña la toman de ahí (`TenancyService.repositoryProxy`, `tenantStorage`). El SQL a mano usa
  `schemaFor(id)`.
- El usuario es único entre todas las campañas: el login encuentra la campaña por el usuario
  (`TenancyService.locateUsername`).
- Roles: Super Admin (la plataforma) y, en cada campaña, Admin, Supervisor, Visor, Revisor, Pedagogo de Líderes,
  Pedagogo de Afiliados, Llamador, Coordinador, Líder, Digitador, Ayudante de coordinador y Encargado de punto.
  Cada ruta dice qué roles la usan (`@Roles` + `auth/roles.guard.ts`); el retrato de todas está en
  `backend-eve/src/qa/__snapshots__/route-permissions.txt` (lo revisa `route-security.spec.ts`).
- Campaña **Edil**: lista blanca de rutas en `tenancy/campaign-features.ts` (lo que no está, no pasa).
- Pantallas `frontend-eve/` (React + Vite), se instalan como app y guardan cosas para trabajar sin señal.
- Fotos y respaldos en Amazon S3 con permisos firmados (`storage/`); respaldos que se suben y se restauran
  (`backups/`).

## Las áreas, en orden, y dónde mirar

| # | Área | Qué tiene que ser cierto | Dónde mirar primero |
|---|---|---|---|
| 1 | Aislamiento entre campañas | Nadie de una campaña ve ni toca nada de otra. Lo del Super Admin solo lo usa el Super Admin. | `tenancy/` (`tenant.middleware.ts`, `tenancy.service.ts`, `entities.ts`: toda tabla de una campaña va en `TENANT_ENTITIES`), `schemaFor` en SQL a mano, `platform/`, `backups/` (respaldar, subir, restaurar toda o por personas), integrar y verificar otra campaña (`campaign-verify/`), «Entrar como soporte» (`impersonatedBy`), lo que está en `public` (`sensitive-log/`, `movements/`). |
| 2 | Permisos por rol | Cada rol usa solo sus rutas y solo su gente: el coordinador sus líderes, el líder sus afiliados, el digitador lo asignado, el ayudante lo de su coordinador, el encargado su punto, el Visor sin escribir. | `@Roles` de cada controlador, `roles.guard.ts` (también el encargado de punto y el ayudante), el retrato `route-permissions.txt`, `campaign-features.ts`, los filtros por dueño en los servicios (por ejemplo `calls`, `pedagogy`, `coordinator-digit`, `affiliates/by-leader`). |
| 3 | Entrada y sesiones | No se entra sin la clave, sin el código de dos pasos donde aplica, con una cuenta suspendida, vencida o eliminada, ni con un pase viejo. | `auth/` (`auth.service.ts`, `jwt.strategy.ts`, `login-attempts.service.ts`, `login-sessions.service.ts`, `two-factor.service.ts`, `admin-two-factor.service.ts`, `secret-box.ts`), `sessionVersion`, `accessUntil`, `users/removed-accounts.service.ts`. |
| 4 | Datos sensibles | Cédulas, celulares, direcciones y fotos no salen en registros del servidor, mensajes de error, nombres de archivo, el Historial ni respuestas de más. Los códigos y claves nunca se devuelven. | `sensitive-log/sensitive-rules.ts` (`hideNumbers`), los `Logger` del servidor, `publicUser` en `users/user.entity.ts`, los mensajes de `BadRequestException`, `helperSecret`, `securityCode`. |
| 5 | Archivos | Un Excel, una foto o un respaldo que se sube no rompe el servidor ni mete datos en otra campaña. | Los `FileInterceptor` (tamaño), `xlsx` y `dbffile`, `storage/photo-storage.ts` (llaves por campaña, permisos firmados con tamaño y tipo), `backups/` (restaurar). |
| 6 | Descargas e informes | Un Excel o PDF trae solo lo que ese rol puede ver. | Las rutas `export.xlsx`, `report-data`, `affiliates/page`, `lookup/`, y lo que arma la vista previa en las pantallas (`ExportPreview.jsx`, `reportUtils.js`). |
| 7 | Pantallas | Nada de otra persona queda en el navegador al salir; no se puede meter código en la página con un nombre o una nota. | `localStorage`/`sessionStorage`, la cola sin señal (`useOfflineQueue.js`), el `sw/`, `dangerouslySetInnerHTML`, el modo discreto (`utils/look.js`). |
| 8 | Costos y abuso | Nadie gasta Google de más ni tumba el servidor con lo de todos los días. | `google-maps/` (tope del mes), límites de intentos de entrar (`LOGIN_IP_LIMIT`), `digitizers/digitizer-rate.ts`, listas grandes por partes (`shared/in-parts.ts`), lo que se pide solo cada tanto. |
| 9 | Servidor y montaje | Lo que depende de Railway está escrito y revisado. | `main.ts` (CORS, encabezados, tamaño de lo que llega), las variables del servidor (`docs/contexto.md` §5), `docs/por-checar-al-montar.md`, las dependencias (`package.json`, solo mirar). |

## Lo que ya existe (no reportarlo como si faltara; sí revisar que funcione)

- El retrato de permisos por ruta y su prueba (`route-security.spec.ts`), y la QA por rol (`qa/api`, `qa/e2e`).
- La lista blanca de la Edil.
- El código de seguridad de la campaña y un respaldo antes de cada borrado grande (`RequireSecurityCode`,
  `BackupBefore`).
- 5 intentos fallidos = 15 minutos de pausa por usuario (y un tope por conexión); verificación en dos pasos del
  Super Admin y, si el Super Admin la prende, del Admin; las sesiones con su lista y «Cerrar»; el pase sube de
  versión al cambiar la clave, suspender o recuperar una cuenta.
- El Historial de lo delicado (ADR 0012), sin cédulas.

## En cada entrega (la lista corta)

Sobre lo que cambió:

1. ¿Ruta nueva o con otro rol? Mirar el cambio en `route-permissions.txt` y que el servicio filtre por dueño.
2. ¿Tabla nueva? Si es de una campaña, en `TENANT_ENTITIES`; si va en `public`, que cada consulta filtre por campaña.
3. ¿SQL a mano? Valores siempre como parámetros (`$1`); nombres de tabla solo con `schemaFor`/`ident`.
4. ¿Algo que se sube o se descarga? Tamaño, tipo y que solo traiga lo del rol.
5. ¿Mensajes, registros o el Historial con datos de personas? Tapados.
6. ¿Algo nuevo en el navegador (guardado, sin señal, `innerHTML`)?
7. ¿Ruta nueva que escribe en una Edil? Solo si está en la lista blanca a propósito.

## Resumen en el repositorio

`docs/seguridad/hallazgos.md`: una fila por hallazgo (número, área, qué pasa en palabras simples, gravedad, estado,
fecha), sin datos de personas, claves ni pasos para aprovecharlo. Los detalles quedan en la carpeta temporal de la
corrida. Lo que encuentre la otra sesión también se anota ahí y en `docs/contexto.md`.
