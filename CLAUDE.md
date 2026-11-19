# EVE

Plataforma de campañas electorales: `backend-eve/` (NestJS + Postgres, una base aparte por campaña: `campaign_N`), `frontend-eve/` (React + Vite, se instala como app), `qa/` (pruebas).

## Cómo trabajar

- Al empezar, leer `docs/contexto.md`: qué es EVE, qué decidimos y qué está pendiente. Cada propuesta, decisión y entrega se anota ahí (sección «Propuestas y pendientes» e historial) y se sube junto con el cambio.
- Responder siempre en español.
- Proponer y explicar antes de programar; empezar solo cuando el usuario apruebe («dale, hazlo así»).
- Diseñar todo a gran escala: mejor que sobre a que falte (campañas de 200–300 mil afiliados, digitadores trabajando todos los días durante 8 meses o más: los 8 meses son aproximados).
- Actuar como experto en UX/UI: textos claros, en español, desde el lado de quien usa la pantalla. Usar las ventanas de la app, nunca `alert`, `confirm` ni `prompt` del navegador.
- Nunca pedir ni aceptar valores de claves en el chat. No mostrar el código de seguridad de una campaña (tampoco en capturas).

## Ramas, verificación y main

- Trabajar y subir a la rama de la sesión. A main solo cuando el usuario diga «súbelo a main», y con la QA completa pasada.
- Antes de entregar: pruebas unitarias, lint y compilación (servidor y pantallas), revisar en el navegador en computador y en celular, y la QA completa (`cd qa && npm run qa`).
- Medir con la base grande antes de entregar (la de `qa/escala/jornada-base.sql`: 287 mil afiliados, 300 coordinadores, 500 líderes): toda pantalla, lista o descarga nueva o cambiada que muestre, cuente o baje «de todos» (afiliados, llamadas, fotos, cuentas, historial…). Se abre en computador y en celular con el procesador 4 veces más lento, y se mide el tiempo, el peso y si el servidor atiende a los demás mientras tanto. Los números van en `docs/contexto.md` con la entrega. Lo que se pruebe con pocos datos no cuenta como medido.
- Antes de subir a main, además de la QA completa, el chequeo de escala con la base grande: `cd qa && npm run escala:pantallas` (ver `qa/escala/pantallas.mjs`). Sin «falla»; los «aviso» se miran y se explican.
- No reiniciar el servidor ni sembrar datos mientras corre la QA.
- La QA nunca escribe sobre datos reales. Las pruebas locales que escriben dejan la base como estaba.
- `qa/.env.qa` no se sube nunca.

## Código

- No correr `prettier --write` sobre archivos existentes de `frontend-eve/`. En archivos nuevos sí: `--print-width 140 --no-semi --single-quote`.
- Las listas que pueden crecer (de un archivo o de toda la campaña) van a la base por partes: `backend-eve/src/shared/in-parts.ts`.
- Lo que haya que revisar al montar se anota en `docs/por-checar-al-montar.md`.
- No usar `pgrep -f` ni `pkill -f`. Para detener el servidor local: `ps -eo pid,args | grep -E "node dist/main.js" | grep -v grep | awk '{print $1}' | xargs -r kill`.
- Evitar `rm -rf`; para carpetas temporales, `mktemp -d`.

## Investigar el código: primero Graphify

Antes de buscar o leer archivos para entender el código (dónde está algo, qué lo llama, qué toca un cambio), consulta el grafo de Graphify: gasta muchos menos tokens que recorrer archivos. Abre un archivo solo cuando ya sepas cuál y qué líneas necesitas.

- Instalar si falta: `uv tool install graphifyy` (o `pip install graphifyy`). El comando es `graphify`.
- Armar o refrescar el grafo, desde la raíz: `graphify update .` (unos 15 s; lee el código y los títulos de los `.md`, todo local y sin IA). Hacerlo al empezar a investigar y después de cambiar código.
- Consultar con los nombres del código, en inglés (las frases en español no encuentran nada):
  - `graphify explain "<archivo>::<símbolo>"`: quién lo llama y qué llama, con archivo y línea. Ej.: `graphify explain "backend-eve/src/census/census.service.ts::.crossAffiliates()"`.
  - `graphify query "<nombres de funciones o clases>" --budget 1500`: lo que rodea a esas piezas.
  - `graphify path "A" "B" --undirected`: cómo se conectan dos piezas.
  - Si un nombre está en dos archivos, Graphify lo dice: repetir con `"<archivo>::<símbolo>"`.
  - `graphify-out/GRAPH_REPORT.md`: los grupos del código y las piezas centrales.
- Solo análisis local: no usar `graphify extract` sin `--code-only`, `graphify label`, `graphify add` ni `graphify clone`, que mandan contenido a un modelo de IA o a internet.
- `graphify-out/` no se sube al repositorio (está en `.gitignore`).
- Si el grafo no alcanza (código recién escrito sin refrescar, textos de pantalla, SQL dentro de strings), buscar con grep como siempre.
