# 0023. Palabras neutras para la gente de calle, y la frase, el color y el fondo del modo discreto

- Estado: Aceptado (14 dic 2026), fase 1. Ver `docs/contexto.md`, punto 94, y la maqueta
  https://claude.ai/artifact/EMUFBriNvkv88AwZ1xWWfT (privada). Se suma al ADR 0015 (modo discreto en toda la app).

## Contexto

El modo discreto (ADR 0011 y 0015) cambia el nombre y el ícono y quita EVE, pero las pantallas de la gente que
trabaja en la calle seguían diciendo líder, coordinador, afiliado, puesto de votación, mesa…: ~330 textos en ~50
archivos, más los mensajes del servidor, las descargas y lo que se comparte por WhatsApp. El usuario: que a esa
gente se le reemplacen esas palabras, «la idea es que confunda realmente», y que la entrada se parezca menos a EVE.

Con la maqueta decidió (14 dic 2026):

- las palabras neutras van con **su propio interruptor**, aparte del modo discreto: en Super Admin › Campañas, dos
  líneas, «Modo discreto» y «Palabras neutras», cada una con «Cambiar ▾»;
- las palabras se escogen de **listas cerradas**, para que las frases queden bien escritas;
- por defecto aplican a coordinador, ayudante, líder, digitador, llamador, los dos pedagogos y el encargado de punto;
  el Revisor queda sin marcar. Admin, Supervisor, Visor y Super Admin siempre ven las de siempre;
- con el modo discreto: una **frase** opcional debajo del nombre en la entrada, un **color** de la app y un **fondo**;
- la fachada (una calculadora que abre la entrada) quedó descartada.

## Decisión

- **Datos.** En `public.platform_settings` (la fila 1), junto al modo discreto: `neutralWords` (el interruptor),
  `neutralWordsChoice` y `neutralWordsRoles`; `discreetPhrase`, `discreetColor` y `discreetBackground`. Cada
  servidor los tiene en memoria con el resto del modo discreto (`TenancyService.look()`, repaso cada 10 s).
- **Las listas** (`backend-eve/src/tenancy/neutral-words.ts`; la primera de cada una, la recomendada): campaña →
  programa; coordinador → gestor, jefe de zona o supervisor de zona; líder → promotor, enlace o referente (nunca
  «gestor»); afiliado → contacto; pedagogo → visitador (pedagogía → visitas); puesto de votación → sede; mesa →
  grupo; votos → contactos; día de elecciones → día de la jornada. Dos personas (coordinador, líder, afiliado,
  pedagogo) no pueden quedar con la misma palabra. Las formas femeninas («coordinadora») quedan con la general.
- **Rutas.** `GET`/`PATCH /platform/neutral-words` (solo el Super Admin): `{ on, words, roles }`; la respuesta trae
  también las listas y los roles que se pueden marcar, para la pantalla. `PATCH /platform/discreet-mode` acepta
  además `phrase` (hasta 40 letras, sin EVE ni palabras de la campaña), `color` y `background` (de la lista).
- **Lo que recibe la app.** `userLook(look, role)`, en la entrada, el cambio de vista, «Entrar como soporte» y el
  «sigo aquí»:
  - `neutralWords`: las palabras escogidas, **solo** si el interruptor está prendido y el rol de quien entra está
    marcado; si no, `null`. Al Admin, el Supervisor, el Visor y el Super Admin nunca les llegan.
  - `neutralWordsPlan`: solo al Admin y con el interruptor prendido, las palabras y los roles, para su línea de
    Configuración.
  - `discreetPhrase`, `discreetColor` y `discreetBackground`, solo con el modo discreto prendido. `GET /look` trae
    los mismos tres para la entrada sin sesión (la frase no, con «Nada: solo el formulario»).
- **Pantallas.**
  - Un **diccionario único**, `frontend-eve/src/utils/words.js`, con singular, plural, género y las formas con
    artículo («la campaña» → «el programa», «tu puesto» → «tu sede»). Quien no tiene palabras neutras recibe las de
    siempre: con el interruptor apagado todo queda igual que antes. Las palabras se toman de `user.campaign` al
    entrar y cambian solas con el «sigo aquí» (menos de un minuto), sin volver a entrar.
  - Fase 1: las pantallas del coordinador, el ayudante y el líder (también el líder que digita, Transporte,
    Actividades, las alertas, la barra sin señal y el encabezado). Las direcciones cambian con la palabra
    (`#/mis-promotores`); las de siempre (`#/mis-lideres`, `#/mis-afiliados`) siguen sirviendo.
  - El **color** cambia las variables `--brand-*` y el **fondo** `--apple-canvas` de `frontend-eve/src/index.css`,
    para todos menos el Super Admin; las tarjetas siguen blancas. El equipo los recuerda (`look.painted`) y
    `index.html` los pinta antes de que cargue la app, como el nombre.
  - El Admin ve una línea en Configuración («Palabras neutras prendidas · la gente de calle ve…»), con «Ver más»
    para saber a quiénes y cada palabra; no tiene interruptor.
- **Cómo se garantiza.** La QA `qa/escribe/e2e/94-palabras-neutras.spec.mjs`, con los dos interruptores prendidos,
  entra como gestor, ayudante, promotor y promotor que digita, abre sus pantallas y falla si aparece «líder»,
  «coordinador», «campaña», «afiliado», «voto», «elecciones», «puesto de votación», «mesa» o «EVE» (en el texto, las
  ayudas de los campos, los nombres para el lector de pantalla y el título de la pestaña).

## Alternativas

- **Las palabras dentro del modo discreto, con un solo interruptor.** Descartado por el usuario: se puede querer
  uno sin el otro.
- **Palabras libres (que el Super Admin escriba la que quiera).** Descartado: las frases tienen plural, género y
  artículo («un afiliado nuevo», «tus líderes»); con palabras libres saldrían mal escritas.
- **La fachada de calculadora.** Descartada por el usuario («mejor olvida eso de fachada, mejor no»).

## Consecuencias

- Las pantallas de la calle toman sus palabras del diccionario: un texto nuevo con «líder» o «afiliado» en esas
  pantallas debe salir de `words()`/`useWords()`, o la QA 94 falla.
- **Fase 2** (pendiente): los demás roles (digitador, llamador, los pedagogos y el encargado de punto), las
  descargas, los mensajes que arma el servidor (por ejemplo, un motivo de «Lo que no entró» puede decir «afiliado»),
  los avisos al celular y lo que se comparte por WhatsApp.
- No tapa lo que escribe la campaña (actividades, guiones, notas, mensajes), lo que sale en fotos de papeles, el
  código por dentro ni la dirección web sin dominio neutro; la app ya instalada conserva su nombre hasta instalarla
  de nuevo.
