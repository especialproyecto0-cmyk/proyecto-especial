# 0011. Modo discreto: que la gente de fuera no vea el nombre EVE

- Estado: Aceptado (11 nov 2026). Ver `docs/contexto.md`, punto 41. Maqueta (privada):
  https://claude.ai/artifact/2PecMDmPJ3BAG1enkQQ9it
- **20 nov 2026: el modo discreto ya no es por campaña.** Es uno solo para toda la app, también para el Admin, y la
  entrada sale neutra desde cualquier dirección (ADR 0015). Lo demás de aquí (el nombre, el ícono, la dirección
  neutra, el manifiesto, los textos sin EVE) sigue igual.

## Contexto

El usuario pidió (11 nov) algo «como el modo incógnito»: que en una campaña no salga nada con el nombre de EVE
para la gente de fuera, ni en los mensajes ni en el título de la página, para que no sepan qué página es. Que se
prenda para toda la campaña.

Decisiones del usuario, con la maqueta:
- lo maneja el **Super Admin**, no el Admin;
- aplica a **todos menos el Admin**, también al Supervisor y al Visor;
- el Super Admin escribe el **nombre neutro** («Registro» si va vacío);
- habrá una **dirección neutra** (un dominio que compra el usuario), una para toda la plataforma.

Por qué lo maneja el Super Admin:
- es la marca de la plataforma y va con el dominio neutro, que maneja él;
- se deja puesto al crear la campaña, antes de repartir usuarios e instalar la app;
- un Admin no puede apagarlo por error y mostrarle el nombre a miles de personas.

## Decisión

- **Datos.**
  - En la campaña (`public.campaigns`): `discreet` (apagado de entrada) y `discreetName` (null = «Registro»).
  - En `public.platform_settings` (una fila, id 1): `neutralHost`, solo el dominio.
  - Las dos están en memoria en cada servidor y se repasan cada 10 s, como la lista de campañas.
  - Reglas en `backend-eve/src/tenancy/look.ts`: el nombre no puede decir EVE, hasta 30 letras y solo signos
    simples; la dirección queda en minúsculas, sin https, www ni barra.
- **Rutas.**
  - El Super Admin:
    - `PATCH /platform/campaigns/:id` con `discreet` y `discreetName`;
    - lo mismo al crear la campaña;
    - `GET` y `PATCH /platform/neutral-address`.
  - Sin sesión, porque la entrada todavía no sabe quién entra:
    - `GET /look?host=` responde solo sí o no; no le cuenta a nadie cuál es la dirección neutra;
    - `GET /look/manifest.webmanifest?name=`: el manifiesto de la app instalada con un nombre propio.
- **Lo que recibe la app.** La campaña de quien entra trae `discreet`, `discreetName` y `neutralHost`.
  - Lo traen la entrada y el cambio de vista.
  - También el «sigo aquí» (cada 30 s): quien está adentro ve el cambio en menos de un minuto, sin volver a
    entrar.
- **Las direcciones que pueden llamar al servidor** (CORS) son las de `CORS_ORIGIN` más la dirección neutra
  (https, con o sin www.). Al poner el dominio en el panel no hay que tocar variables.
- **Cómo se ve** (`frontend-eve/src/utils/look.js`):
  - para todos menos el Admin y el Super Admin, si la campaña es discreta: el nombre neutro con un ícono sin
    letras (`public/neutral/`). Va en la pestaña, la entrada, el panel del Supervisor y el Visor, y la app
    instalada (el manifiesto y el nombre en el iPhone);
  - `index.html` arranca con lo neutro y un script pone lo que se pintó la última vez, antes de cargar la
    app y también sin internet. En la dirección de siempre, la primera vez sale neutra un momento y luego
    EVE;
  - **la entrada**, antes de saber quién entra:
    - si se abrió desde la dirección neutra, sale neutra y sin nombre («Ingresa»);
    - si en ese equipo ya entró alguien de una campaña discreta, sale con el nombre de esa campaña;
    - lo que hagan el Admin o el Super Admin en ese equipo no lo cambia.
- **Textos.** Se quitó «EVE» de los mensajes para todas las campañas: «Instala la app», «La app se
  actualizó», «No está en la campaña», «Entró a la app». Así el modo discreto solo cambia el nombre y el
  ícono, y lo nuevo no se escapa. Siguen con EVE solo las pantallas del Super Admin y lo del Admin que no se
  reparte.
- **Lo que se reparte.** En una campaña discreta, el mensaje para el ayudante y las credenciales del digitador
  van sin EVE y con la dirección neutra. El aviso al celular del encargado de transporte usa el ícono sin
  letras.
- **El Admin** sigue viendo EVE. Arriba de Configuración le sale el aviso de que la campaña está en modo
  discreto (sin interruptor).

## Consecuencias

- Lo que el interruptor solo no tapa:
  - la dirección de la página: hace falta el dominio neutro;
  - la app que ya estaba instalada con el nombre EVE: hay que instalarla de nuevo;
  - los rastros en el código, que solo ve quien abre las herramientas del navegador. Por ejemplo, la
    dirección del servidor de datos, si dice «eve».
- El nombre propio en la app instalada en Android y en el computador depende de que Chrome acepte el
  manifiesto que arma el servidor. Con «Registro» es un archivo fijo de las pantallas. Hay que probarlo al
  montar (ver `docs/por-checar-al-montar.md`).
- La QA `qa/escribe/e2e/53-modo-discreto.spec.mjs` recorre las pantallas de cada rol de fuera y falla si
  aparece «EVE». Una pantalla nueva para esos roles no debe decir EVE.
