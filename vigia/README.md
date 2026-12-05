# Vigía de EVE

Un servicio pequeño, **aparte de EVE**, que cada minuto mira los servidores y avisa al celular cuando algo se acerca a
su límite: el disco de la base, las conexiones, la memoria, un servicio caído, una consulta trabada… Así se sabe
**antes** de que la gente note que algo falla. Nació el 26 nov 2026, cuando el disco de Postgres del Railway de prueba
se llenó y la base se cayó sin que nadie se enterara (ver `docs/contexto.md`, punto 76, y `docs/adr/0019`).

- No importa nada de `backend-eve/` ni de `frontend-eve/`, y EVE no sabe que existe. Si el vigía se cae, EVE sigue igual.
- **Solo lee.** En Postgres entra con un usuario de monitoreo (`pg_monitor`) que no puede leer las tablas: nunca ve
  cédulas, nombres ni nada de personas. Los avisos llevan el servicio, el dato y el número.
- Pesa unos 70 MB de memoria y casi nada de CPU (medido en local): alrededor de **US$1 al mes** del crédito de Railway.

## Qué vigila

| De dónde | Qué | Aviso / crítico (de partida) |
|---|---|---|
| Railway (con un token) | Cada servicio del ambiente: si se cayó (`CRASHED`, crítico) o si falló el último despliegue (`FAILED`, aviso) | — |
| | CPU frente a su límite, sostenida 5 minutos | 80 % / 95 % |
| | Memoria frente a su límite | 75 % / 90 % |
| | El disco de cada volumen (el mayor entre la gráfica de Railway › Metrics y el tamaño del volumen); el de Postgres, además, en cuántos días se llena a este ritmo | 70 % / 85 % |
| Postgres (usuario `vigia`) | Conexiones usadas frente a las que acepta la base | 70 % / 85 % |
| | Una consulta esperando un bloqueo | 30 s / 120 s |
| | La consulta más larga que está corriendo | 60 s / 300 s |
| | El diario de cambios (WAL) frente al espacio libre del disco (lo que llenó el disco de prueba) | 50 % / 75 % |
| | Bloqueos mutuos (deadlocks) nuevos | 1 |
| EVE desde afuera | Que el servidor y las pantallas respondan | crítico si no responden 3 veces seguidas |
| | Cuánto tardan en responder, sostenido 3 minutos | 2 s / 5 s |
| El propio vigía | Que cada fuente conteste (Railway, Postgres) | Railway: aviso a las 5 revisiones sin contestar (la gráfica del disco, a las 30: mientras tanto usa el tamaño del volumen). Postgres: crítico a las 3 |

Google Maps, Amazon S3 y Vercel tienen sus propios avisos de gasto: se configuran una vez en cada consola
(`docs/por-checar-al-montar.md`, «Avisos de los servicios»). El vigía no los repite.

## Los avisos

Llegan a la app **ntfy** (gratis, para Android y iPhone) suscrita a un tema privado.

- **⚠ Aviso** o **🚨 Crítico** cuando algo pasa su límite. Ejemplo: «⚠ Aviso: Disco de Postgres — Disco de Postgres:
  860 MB de 1.000 MB (86 %). A este ritmo se llena en ~3 días.»
- **Se recuerda cada 2 horas** si sigue igual, y **✅ Normal otra vez** cuando se arregla. No repite cada minuto.
- **Un resumen cada día a las 7 a. m.** (hora de Colombia): «todo bien», o lo que estuvo cerca y cómo está ahora.
- **👀 Vigía encendido** cada vez que arranca (al montarlo o después de un despliegue): así se sabe que está vivo.

## Montarlo en Railway (una vez por proyecto)

Todo se pone en las variables del servicio del vigía en Railway. **Ninguna clave va en el chat ni en el repositorio.**

1. **El celular.** Instalar **ntfy** (Play Store o App Store) › «+» › «Subscribe to topic» › un nombre **largo y al
   azar**, por ejemplo con el generador de contraseñas del celular (20 letras y números o más, sin espacios). Ese
   nombre es como una clave: quien lo sepa puede leer los avisos. Guardarlo para el paso 4 (`NTFY_TEMA`).
2. **El usuario de monitoreo en Postgres.** En Railway › Postgres › **Data** (o con `psql` desde «Connect»), con una
   clave larga al azar en lugar de `<clave>`:

   ```sql
   CREATE ROLE vigia LOGIN PASSWORD '<clave>';
   GRANT pg_monitor TO vigia;
   ```

   `pg_monitor` deja ver las estadísticas, el tamaño de la base y el diario, pero **no** leer las tablas.
3. **El token de Railway.** Railway › el proyecto › **Settings › Tokens** › crear un token **del proyecto** para el
   ambiente (por ejemplo `production`). Solo se usa para leer el estado, las métricas y los volúmenes.
4. **El servicio.** Railway › el proyecto › **+ Create › GitHub Repo** › este repositorio. En el servicio nuevo:
   - **Settings › Source › Root Directory**: `vigia`
   - **Settings › Source › Watch Paths**: `/vigia/**` (así un cambio de EVE no lo vuelve a desplegar, y viceversa si
     los servicios de EVE también tienen sus Watch Paths)
   - **Settings › Deploy › Start Command**: `npm start` (Railway lo encuentra solo; dejarlo así)
   - **Settings › Networking**: sin dominio público (el vigía no recibe nada)
   - **Settings › Deploy › Restart Policy**: «Always» u «On Failure»
   - **Variables** (Raw Editor):

     | Variable | Valor | |
     |---|---|---|
     | `NTFY_TEMA` | el nombre del paso 1 | clave |
     | `RAILWAY_TOKEN` | el token del paso 3 | clave |
     | `VIGIA_DATABASE_URL` | `postgresql://vigia:<clave>@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}` | clave (por la red interna de Railway) |
     | `EVE_API_URL` | la dirección pública del servidor de EVE, con `/` al final | |
     | `EVE_WEB_URL` | la dirección de las pantallas (Vercel) | |

5. **Probarlo.** En **Deploy Logs** sale «Vigía encendido…» y, debajo, lo que vio en la primera revisión, una línea
   por cosa (✓ bien, ⚠ aviso, 🚨 crítico, ✗ no responde). Al celular llega «👀 Vigía encendido».
   - Si dice «✗ Railway: no responde (Railway: …)», la API de Railway cambió algún nombre: copiar **ese mensaje** (no
     lleva claves) para ajustar `src/fuentes/railway.mjs`. Lo demás sigue funcionando.
   - Para ver llegar un aviso de verdad: poner `DISCO_AVISO` = `1` y desplegar; llega «⚠ Aviso: Disco de Postgres».
     Después quitar la variable. Al quitarla no llega «✅ Normal otra vez» sino otra vez «👀 Vigía encendido»: cambiar
     una variable lo reinicia y olvida lo que había avisado. «Normal otra vez» se ve con algo que pase y se arregle
     sin reiniciarlo (una consulta larga, un bloqueo, la carga de una prueba).
   - La línea «Disco de la base: lo dice Railway (gráfica … MB; volumen … MB; se usa el mayor)» muestra los dos
     números de Railway. El 5 dic 2026, en producción, el volumen decía 363 MB y la gráfica 891,62 MB.
6. Dejarlo una semana y revisar en Railway › el servicio › Metrics lo que gasta y que no lleguen avisos de más.

## Las variables

Las claves (`NTFY_TEMA`, `NTFY_TOKEN`, `RAILWAY_TOKEN`, `VIGIA_DATABASE_URL`) nunca se escriben en el registro.

| Variable | De partida | Qué es |
|---|---|---|
| `RAILWAY_TOKEN` | — | Token del proyecto (Settings › Tokens). Sin él, no mira Railway |
| `RAILWAY_TOKEN_TIPO` | `proyecto` | `cuenta` si es un token de la cuenta o del equipo (va como `Authorization: Bearer`) |
| `RAILWAY_VOLUMEN` | — | El nombre del volumen de Postgres, si no lo encuentra solo (busca el del servicio que se llama Postgres) |
| `VIGIA_DATABASE_URL` | — | La conexión del usuario `vigia`. Sin ella, no mira Postgres |
| `EVE_API_URL`, `EVE_WEB_URL` | — | El servidor y las pantallas. Sin ellas, no mira que respondan |
| `NTFY_TEMA` | — | El tema de ntfy. Sin él, los avisos solo quedan en Deploy Logs |
| `NTFY_URL`, `NTFY_TOKEN` | `https://ntfy.sh`, — | Para un servidor de ntfy propio o con usuario |
| `DISCO_BASE_MB` | — | El tamaño del disco de la base en MB, solo si no hay token de Railway (se calcula con la base y el diario) |
| `VIGIA_CADA_SEGUNDOS` | `60` | Cada cuánto revisa |
| `VIGIA_RECORDAR_HORAS` | `2` | Cada cuánto recuerda lo que sigue mal |
| `VIGIA_RESUMEN_HORA` | `7` | La hora del resumen diario, en Colombia |
| `DISCO_AVISO`, `DISCO_CRITICO` | `70`, `85` | % del disco |
| `DIARIO_AVISO`, `DIARIO_CRITICO` | `50`, `75` | % del espacio libre que ocupa el diario de Postgres |
| `MEMORIA_AVISO`, `MEMORIA_CRITICO` | `75`, `90` | % de la memoria de cada servicio |
| `CPU_AVISO`, `CPU_CRITICO`, `CPU_MINUTOS` | `80`, `95`, `5` | % de CPU, sostenido tantos minutos |
| `CONEXIONES_AVISO`, `CONEXIONES_CRITICO` | `70`, `85` | % de las conexiones de Postgres |
| `BLOQUEO_SEGUNDOS_AVISO`, `BLOQUEO_SEGUNDOS_CRITICO` | `30`, `120` | Segundos esperando un bloqueo |
| `CONSULTA_SEGUNDOS_AVISO`, `CONSULTA_SEGUNDOS_CRITICO` | `60`, `300` | Segundos de la consulta más larga |
| `RESPUESTA_MS_AVISO`, `RESPUESTA_MS_CRITICO` | `2000`, `5000` | Milisegundos que tarda EVE en responder (sostenido 3 minutos) |
| `CAIDO_VECES` | `3` | Revisiones seguidas sin responder para el crítico |

## En local

```bash
cd vigia && npm install
npm test
EVE_API_URL=http://localhost:3000/ VIGIA_DATABASE_URL=postgres://vigia:…@localhost:5432/evesim DISCO_BASE_MB=2000 npm run una-vez
```

`npm run una-vez` hace una sola revisión, la imprime y sale (con código 1 si alguna fuente no respondió). Sin
`NTFY_TEMA`, los avisos solo se escriben en la consola.

## Cómo está hecho

- `src/main.mjs`: el ciclo de cada minuto, el resumen diario y `--una-vez`. Lee todas las fuentes a la vez; una que
  falla no tumba a las demás.
- `src/fuentes/railway.mjs`, `postgres.mjs`, `web.mjs`: cada una devuelve sus lecturas (`{ id, nombre, valor, detalle,
  aviso, critico… }`). `src/disco.mjs` junta el disco de Railway con el diario de Postgres.
- `src/reglas.mjs`: en qué nivel está cada cosa, cuándo avisar, recordar y decir «normal otra vez», y en cuántos días se
  llena el disco. No sabe de dónde salen las lecturas.
- `src/avisos.mjs`: ntfy. Cambiar a otra app (Telegram, Pushover…) es cambiar esta función.
- `src/config.mjs`: las variables.
- Recuerda en memoria qué avisos ya mandó: si se reinicia, como mucho repite uno.
