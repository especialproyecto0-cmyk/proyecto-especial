# 0019. El vigía: un servicio aparte de EVE que avisa al celular

- Estado: Aceptado (26 nov 2026). Ver `docs/contexto.md`, punto 76, y `vigia/README.md`.

## Contexto

El 26 nov 2026 el disco de Postgres del Railway de prueba (500 MB, plan Hobby) se llenó al restaurar una campaña y la
base se cayó: con el disco lleno no podía terminar de arrancar. Nadie se enteró hasta que la app dejó de funcionar.
Lo que llenó el disco fue el diario de cambios de Postgres (224 MB), no los datos (182 MB). Cada servicio (Railway,
Amazon, Google, Vercel) tiene su gráfica por aparte y EVE no tiene métricas propias ni una ruta de salud.

El usuario pidió «un agente de monitoreo para tener los datos de los servidores de todos los que tenemos… identificar
si hay cuello de botella, posible saturación o alerta por llegar a los límites de uso». Eligió: solo los servicios
de afuera; avisos al celular; «un servicio aparte de EVE para no tener dependencia»; sin vigía de afuera de Railway
por ahora.

## Decisión

- **Dos partes.** Los avisos de gasto que ya traen Railway, Amazon (Budgets), Google Cloud y Vercel se configuran una
  vez en cada consola (`docs/por-checar-al-montar.md`). Para lo que esas consolas no avisan (disco, diario,
  conexiones, bloqueos, memoria, servicios caídos, EVE sin responder), **el vigía**.
- **Aparte de EVE**: la carpeta `vigia/` del mismo repositorio, con su `package.json` (como `qa/`), que no importa nada
  de `backend-eve/` ni de `frontend-eve/`. Se monta como otro servicio del mismo proyecto de Railway, con Root
  Directory `vigia` y Watch Paths `/vigia/**`. Si el vigía falla, EVE sigue igual; un cambio de EVE no lo despliega.
- **Solo lee.** Railway por su API GraphQL con un token del proyecto; Postgres con un usuario `vigia` que solo tiene
  `pg_monitor` (estadísticas, tamaños y el diario; no puede leer las tablas, probado en local: «permission denied»);
  EVE desde afuera con un `GET` sin sesión, como cualquiera.
- **Cada minuto**, con niveles bien / aviso / crítico y límites en variables. Un pico de un minuto no avisa donde se
  pide sostenido (CPU 5 minutos, tiempo de respuesta 3). Avisa al cambiar de nivel, recuerda cada 2 horas si sigue
  mal, avisa cuando vuelve a lo normal y manda un resumen cada día a las 7 a. m. (hora de Colombia). El disco dice en
  cuántos días se llena con lo que creció en las últimas 6 horas.
- **Los avisos por ntfy** (app gratis; el vigía hace un POST a un tema privado con un nombre largo al azar). Llevan el
  servicio, el dato y el número; nunca datos de personas, claves, el texto de una consulta ni direcciones internas.
  Cambiar a otra app es cambiar `src/avisos.mjs`.
- **Recuerda en memoria** qué avisos ya mandó (sin base propia): si se reinicia, como mucho repite uno.
- **Una fuente que no contesta** también avisa: Railway a las 5 revisiones, Postgres como crítico a las 3.

## Consecuencias

- Un costo pequeño: unos 70 MB de memoria y casi nada de CPU (medido en local), cerca de US$1 al mes de Railway.
- Si se cae Railway entero, el vigía se cae con él y no avisa: los avisos de Railway por correo y, más adelante, un
  vigía de afuera (UptimeRobot o similar) cubrirían eso. Por ahora no («No por ahora»).
- Los nombres de los campos de la API de Railway se tomaron de su API pública sin poder probarlos desde aquí: se
  validan al montarlo (la primera revisión queda en Deploy Logs, una línea por cosa). Si Railway cambia algo, el vigía
  avisa «Railway no responde» con el mensaje de Railway y lo demás sigue.
- El token de Railway da mucho acceso al proyecto: va solo en las variables del vigía, y el vigía solo hace consultas
  de lectura. El tema de ntfy es como una clave: quien lo sepa puede leer los avisos (que no tienen datos de personas).
- Lo que queda para después: un agente que lea los datos y escriba informes, una página del vigía con gráficas, S3
  por CloudWatch y el vigía de afuera de Railway.
