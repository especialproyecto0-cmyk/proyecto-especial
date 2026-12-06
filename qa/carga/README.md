# Pruebas de carga de EVE (k6) y simulacro de alarmas

Simula cientos de personas usando EVE al mismo tiempo (digitadores, coordinadores, verificadores, llamadores,
líderes, pedagogos y Admin, con el ritmo de `qa/escala/jornada.mjs`) y mide cuánto tarda cada cosa y qué falla. Corre
**solo contra una campaña inventada que se llame «CARGA…»**, nunca contra una real. Especificación y tareas:
`docs/superpowers/specs/2026-12-05-pruebas-de-carga-y-alarmas-design.md` y
`docs/superpowers/plans/2026-12-05-pruebas-de-carga-y-alarmas.md`.

## Qué hay

| Tarea (`TAREA`) | Qué hace | Cuánto dura |
|---|---|---|
| `ninguna` | En pausa: no corre nada. Es la que queda puesta entre prueba y prueba, porque el servicio se despliega solo con cada subida a la rama | — |
| `buscar` | Dice el número de la campaña «CARGA…» (la pantalla del Super Admin no lo muestra) y si está vacía o ya sembrada. Solo lee: número, nombre, tipo y cuántos | segundos |
| `sembrar` | Llena la campaña de carga con `qa/escala/jornada-base.sql`: 266.500 afiliados, 3.000 líderes, 300 coordinadores, 8 meses de historia y ~1.400 cuentas `carga.*` (1.000 de líderes) | ~30 s en local |
| `humo` | 9 personas (una de cada rol y los tres tipos de Admin), todo más rápido | 2,5 min |
| `jornada` | 300 personas (la mezcla «normal») | 30 min |
| `pico` | 1.000 personas entrando en 5 min (la mañana de elecciones) | 25 min |
| `quiebre` | Sube de 200 en 200 cada 2 min hasta 3.000; **se frena solo** si en un nivel lo diario pasa de 2 s (p95) o falla más del 1 % | hasta 30 min |
| `aguante` | 300 personas 8 horas (entran otra vez a las 7,5 h: el pase dura 8) | 8 h 5 min |
| `simulacro` | Para las alarmas del vigía: un bloqueo de 100 s, una consulta de 150 s y un bloqueo mutuo, sobre una tabla de juguete de la campaña de carga que se borra al final | ~10 min |
| `fotos` | Fotos livianas (~130 KB con su miniatura; ~35 GB en total) para los líderes y coordinadores (de a 50, como Cargas › Fotos de personas) y para los afiliados (como las sube un líder: quedan «por revisar»). Entra con `carga.admin1`; EVE da el permiso y la foto va directo a Amazon. Retoma donde quedó. `FOTOS_HILOS` (24) a la vez y `FOTOS_MAX` para una corrida corta | ~1,5–3 h para todas (estimado) |
| `cerrar` | Al terminar: las cuentas `carga.*` de la semilla, menos `carga.admin1`, con una clave al azar que nadie conoce y fuera de su sesión. Los datos se quedan. Después, k6 ya no corre (pide esas cuentas) | segundos |

Lo que se acepta en cada una está en `k6/escenarios.js` (`umbrales`). Al final, k6 escribe en el registro un resumen:
cada acción con cuántas, p50, p95, p99, máximo y fallas; por tipo; por nivel del quiebre (dónde se frenó); por hora del
aguante; y «RESULTADO». No sube fotos ni usa Google.

## Las variables

| Variable | Qué es |
|---|---|
| `TAREA` | Una de la tabla de arriba |
| `CARGA_CONFIRMO` | Exactamente `SOLO-CAMPANA-DE-CARGA`. Sin esto no corre nada (menos `ninguna` y `buscar`, que no cambian nada) |
| `CARGA_CAMPANA` | El número de la campaña de carga: lo dice `TAREA=buscar` |
| `QA_CARGA_CLAVE` | La clave de las cuentas `carga.*`. **La escribe el usuario a mano**; nunca va en el chat ni en el repositorio |
| `CARGA_DESTINO` | La dirección del servidor de EVE (k6 y `fotos`) |
| `DATABASE_URL` | La base (`buscar`, `sembrar`, `simulacro`, `fotos`, que solo la lee, y `cerrar`). En Railway, la referencia a la de Postgres |
| Opcionales | `GENTE`, `MINUTOS`, `SUBIDA_MIN`, `HORAS`, `QUIEBRE_DESDE`/`PASO`/`HASTA`, `RITMO`, `CORRIDA` (4–9, para repetir un escenario sin chocar cédulas), `SIMULACRO_BLOQUEO_S`/`CONSULTA_S`/`PAUSA_S`, `FOTOS_HILOS`, `FOTOS_MAX`, `K6_BIN` |

Guardas (`lib/guardas.js`): no siembra si la campaña no se llama «CARGA…», no está vacía o ya está sembrada; k6 entra
primero con `carga.admin1` y se detiene si es de otra campaña o la campaña no es de carga; el simulacro solo corre en
una campaña de carga sembrada.

## En Railway (lo configura el Claude de Chrome)

Un servicio temporal «carga» en el proyecto: el repositorio y la rama de las pruebas, **Root Directory `qa`**, la
variable `RAILWAY_DOCKERFILE_PATH=carga/Dockerfile`, sin dominio, reinicio **Never**, y las variables de arriba
(`DATABASE_URL` como referencia a la de Postgres; `QA_CARGA_CLAVE` a mano). Para cada prueba: cambiar `TAREA` y
desplegar; el resultado queda en sus Deploy Logs. **Al terminar cada prueba, `TAREA=ninguna`**: el servicio se
despliega solo con cada subida a la rama y correría otra vez la prueba que tenga puesta. El primer paso es
`TAREA=buscar`, que dice qué poner en `CARGA_CAMPANA`. La imagen (`Dockerfile`) trae k6 1.8.3 y Node 22; con
`.dockerignore` solo entran `carga/` y `escala/jornada-base.sql`.

## En local

```bash
cd qa/carga && npm ci && npm test
# un servidor local con una copia de la base y una campaña «CARGA…» creada por el Super Admin
TAREA=sembrar CARGA_CONFIRMO=SOLO-CAMPANA-DE-CARGA CARGA_CAMPANA=3 QA_CARGA_CLAVE=… \
  DATABASE_URL=postgres://postgres@localhost:5433/<copia> node correr.mjs
TAREA=humo CARGA_CONFIRMO=SOLO-CAMPANA-DE-CARGA CARGA_CAMPANA=3 QA_CARGA_CLAVE=… \
  CARGA_DESTINO=http://localhost:3600 K6_BIN=<ruta a k6> node correr.mjs
```

## Al terminar

La campaña de carga se borra desde Super Admin › Campañas (queda su respaldo «antes de borrar») o, si se decide
dejarla (decisión del usuario, 6 dic 2026), `TAREA=cerrar`: las cuentas `carga.*` quedan con una clave que nadie conoce,
menos `carga.admin1`. El servicio «carga» se borra de Railway.

Probado en local (6 dic 2026) sobre una copia de la base de prueba con una campaña «CARGA…» creada por el Super Admin:
`fotos` con 200 + 200 y después 20 + 20 (retoma), 880 archivos en el Amazon simulado (~130 KB por persona), la foto
de un afiliado se ve en la app; `cerrar` dejó fuera a 1.397 cuentas, `carga.admin1` sigue entrando y la cuenta del
responsable no se tocó.
