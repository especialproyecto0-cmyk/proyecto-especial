# Pruebas de carga con k6 y simulacro de alarmas, en producción

Fecha: 2026-12-05 · Punto 88 de `docs/contexto.md`

## Objetivo

Saber, antes de la campaña, **cuánta gente aguanta EVE en los servidores de producción** (Railway Pro, proyecto
`fabulous-renewal`: el servidor `proyecto-especial` y `Postgres`), **cuánto consumen** con esa gente y **si cada alarma
del vigía llega al celular** (ntfy) y después avisa «Normal otra vez». Pedido del usuario el 5 dic 2026: «la idea es
probar con los servidores actuales el consumo de estos y el disparo de las alarmas que tenemos en el proyecto de
alarmas», con SDD.

## Decisiones del usuario (5 dic 2026)

- Directo en producción (no un ambiente aparte).
- k6 como servicio temporal en Railway (no Grafana Cloud: el aguante de 8 h costaría ~US$360 allá).
- Las alarmas de prueba al mismo tema de ntfy de producción.
- Primero el vigía en producción (hecho el 5 dic: llegó «👀 Vigía encendido»).
- Toda la configuración la hace el Claude de Chrome; los valores de las claves, el usuario a mano.
- La campaña de carga y lo que se siembre **se quedan** cuando termine k6 (5 dic). Las fotos (hasta 500 mil) esperan a
  que el usuario escoja tamaño y costo.

## Reglas para no dañar lo real

- Todo pasa en **una campaña inventada «CARGA PRUEBA»** que crea el Super Admin (sin dos pasos para su Admin). Las
  campañas reales no se tocan: k6 entra solo con cuentas `carga.*` y solo escribe en esa campaña.
- **Guardas** (`qa/carga/lib/guardas.js`): nada corre sin `CARGA_CONFIRMO=SOLO-CAMPANA-DE-CARGA` y el número de la
  campaña; la semilla se niega si la campaña no se llama «CARGA…», no está vacía o ya está sembrada; k6 entra primero
  con `carga.admin1` y se detiene si la cuenta es de otra campaña o la campaña no es de carga; el simulacro solo corre
  en una campaña de carga sembrada.
- De noche la carga fuerte, el quiebre y el aguante, con el usuario avisado. El servidor nuevo todavía no atiende a la
  gente (usa el viejo, que comparte la base).
- **Quiebre controlado**: k6 se frena solo en el nivel donde lo diario pasa de 2 s (p95) o falla más del 1 %.
- k6 no sube fotos ni usa Google (guardar afiliados no llama a Google: solo Transporte y Pedagogía lo hacen a pedido).
- Las claves (cuentas `carga.*`, token de Railway, rol `vigia`) las pone el usuario en Railway; nunca en el chat.

## A. El vigía en producción — hecho

Servicio `vigia` (Root Directory `vigia`, sin dominio), rol `vigia` con `pg_monitor`, avisos a ntfy. Primera revisión
toda bien y «👀 Vigía encendido» en el celular. Arreglo del 5 dic: el disco de la base usa el mayor entre el tamaño del
volumen y la gráfica de Railway (`DISK_USAGE_GB`), porque el volumen decía 363 MB y la gráfica 891,62 MB. Probado el
aviso con `DISCO_AVISO=1`. Cambiar una variable reinicia el vigía y olvida lo avisado: el «Normal otra vez» se prueba
con la carga y el simulacro, que pasan sin reiniciarlo.

## B. Escenarios de carga (contra el servidor nuevo, en la campaña de carga)

La gente simulada repite el ritmo de `qa/escala/jornada.mjs` (probado con la misma semilla): digitadores guardan un
afiliado cada 30–60 s, coordinadores cada 1–2 min, verificadores revisan cada 10–20 s, llamadores llaman cada
20–40 s, líderes miran sus afiliados cada 3–6 min, pedagogos sus líderes cada 2–4 min, y tres tipos de Admin
(presencia cada 30 s; planillas e integrar; informes pesados). Todos mandan el «sigo aquí» cada 30 s, como la app.

| Escenario | Gente | Duración | Se acepta si |
|---|---|---|---|
| Humo | 9 (uno de cada rol y los tres Admin) | 2,5 min | Cero fallas y cero 5xx |
| Jornada | 300 (mezcla normal) | 30 min | Lo diario p95 < 0,5 s; fallas < 0,1 %; cero 5xx |
| Pico | 1.000 entrando en 5 min | 25 min | Entrar p95 < 5 s; lo diario p95 < 1 s; fallas < 1 % |
| Quiebre | 200, 400… hasta 3.000, cada nivel 2 min | hasta frenarse | Dice hasta cuánta gente aguanta con lo diario p95 < 2 s y fallas < 1 % |
| Aguante | 300 durante 8 h (entran otra vez a las 7,5 h) | 8 h | Lo diario p95 < 0,5 s y fallas < 0,1 % cada hora; memoria sin crecer más de 20 % entre la hora 1 y la 8 (vigía y Railway) |

Se mide: por acción, cuántas, p50, p95, p99, máximo y fallas (409 y 429 aparte); CPU, memoria, conexiones, disco y
diario de la base (el vigía y Railway › Metrics); y que el servidor viejo siga respondiendo normal.

## C. Simulacro de alarmas

| Alarma del vigía | Cómo se provoca |
|---|---|
| CPU ≥ 80 % sostenido y tiempo de respuesta ≥ 2 s | El pico y el quiebre |
| Bloqueo ≥ 30 s, consulta ≥ 60 s, bloqueo mutuo | `TAREA=simulacro`: bloqueo de 100 s, consulta de 150 s, deadlock, con 120 s de pausa entre uno y otro (el vigía mira cada 60 s) |
| Memoria, conexiones, disco, diario | Bajar un rato el límite en el vigía (`MEMORIA_AVISO`, `CONEXIONES_AVISO`, `DISCO_AVISO`, `DIARIO_AVISO`): prueba que el aviso llega |
| EVE no responde | `EVE_API_URL` del vigía a una dirección que no existe un rato |
| Resumen de las 7 a. m. | La mañana después del aguante |

## Diseño

Carpeta `qa/carga/` (no toca el servidor ni las pantallas). Un solo servicio temporal «carga» en Railway con una
imagen (k6 1.8.3 + Node 22); la variable `TAREA` dice qué corre.

- `correr.mjs`: revisa las variables y corre la tarea (`sembrar`, los cinco escenarios o `simulacro`).
- `k6/carga.js` (opciones, revisión de la campaña, resumen), `k6/roles.js` (lo que hace cada rol), `k6/escenarios.js`
  (mezclas, reparto de cuentas, etapas, umbrales) y `k6/resumen.js` (el resumen en texto para el registro).
- `sembrar.mjs`: corre `qa/escala/jornada-base.sql` con `pg`, en la campaña N y con 1.000 líderes con cuenta (para el
  pico sin repetir cuentas), con la clave guardada solo como hash (bcrypt de costo 10, como el servidor). El servidor
  ve los cambios de la campaña solo (repasa la lista cada 10 s).
- `simulacro.mjs`: tabla `carga_simulacro` en la campaña de carga; la borra al final.
- `Dockerfile` (Root Directory `qa`, `RAILWAY_DOCKERFILE_PATH=carga/Dockerfile`) y `qa/.dockerignore` en lista blanca.
- `qa/escala/jornada-base.sql` acepta `-v campana` y `-v cuentas_lider` (por defecto 1 y 500: en local sigue igual).

Cuánto queda en la base de producción: la semilla, ~266.500 afiliados, 3.000 líderes, 300 coordinadores, 60.000
llamadas y ~1.400 cuentas (en local, toda la base quedó en 252 MB); y lo que agregan las pruebas, hasta ~45.000
afiliados y ~15.000 llamadas más (el aguante es lo que más agrega). Cada respaldo de la noche lleva también esta campaña.

## Entregables

Informe con los números y la recomendación: potencia del servidor y de la base, réplicas para el día de elecciones,
`LOGIN_AT_ONCE`, `TENANT_POOL_MAX`, y si hay que ajustar los límites del vigía. Anotado en `docs/contexto.md` (puntos
5 y 88) y en `docs/por-checar-al-montar.md`.
