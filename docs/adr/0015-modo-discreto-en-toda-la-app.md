# 0015. Modo discreto en toda la app: un solo interruptor del Super Admin

- Estado: Aceptado (20 nov 2026). Reemplaza la parte «por campaña» del ADR 0011. Ver `docs/contexto.md`, punto 61, y
  la maqueta https://claude.ai/artifact/CmEpeCwJULPaLbG8Pk2gSq (privada).

## Contexto

El modo discreto del ADR 0011 era **por campaña**: el Super Admin lo prendía en cada una, el Admin seguía viendo EVE
y la entrada, que sale antes de saber de qué campaña es quien entra, solo era neutra desde la dirección neutra o en un
equipo donde ya había entrado alguien de una campaña discreta. Así, el link de siempre en un celular nuevo decía EVE.

El usuario (20 nov 2026): «es para aplicar a toda la app: apenas lo habilite y alguien busque la app con el link,
enseguida le cambia para toda la app, también campañas, todas en general». Con la maqueta decidió:

- un solo interruptor del Super Admin, con un solo nombre; se quita el de cada campaña;
- prendido, todos lo ven neutro, **también el Admin**;
- el Super Admin sigue viendo EVE dentro de su panel; su entrada sale neutra como la de todos;
- el aviso de «prendido» no se queda fijo: sale al prenderlo o apagarlo y se va solo.

## Decisión

- **Datos.** En `public.platform_settings` (la fila 1): `discreet` y `discreetName`, junto a `neutralHost`. Cada
  servidor los tiene en memoria y los repasa cada 10 s con la lista de campañas (`TenancyService.look()`).
  - La primera vez (`discreet` sin decidir), si alguna campaña estaba discreta, queda prendido para todas con el
    primer nombre propio que tuviera alguna (`lookFromCampaigns`): nadie que estaba tapado queda a la vista. Las
    columnas `campaigns.discreet` y `discreetName` se quedan solo para eso: quitarlas las borraría al arrancar.
- **Rutas.** `GET` y `PATCH /platform/discreet-mode` (solo el Super Admin) con `discreet` y `discreetName`. Crear o
  cambiar una campaña ya no toca el modo discreto.
- **Sin sesión.** `GET /look?host=` responde `{ neutral, discreet, name }`: neutra con el modo prendido (con su
  nombre) desde cualquier dirección, o desde la dirección neutra (sin nombre). Sigue sin decir cuál es la dirección
  neutra.
- **Lo que recibe la app.** La campaña de quien entra trae `discreet`, `discreetName` y `neutralHost` del modo de
  toda la app (`userLook`), en la entrada, el cambio de vista, «Entrar como soporte» y el «sigo aquí».
- **Cómo se ve** (`frontend-eve/src/utils/look.js`):
  - EVE solo para el Super Admin. Todos los demás, también el Admin, ven el nombre neutro con el ícono sin letras.
  - **Nada de EVE hasta que el servidor lo diga.** La app pregunta `GET /look` cada vez que abre, y al entrar o
    salir. Mientras tanto sale neutra: con el nombre si la última vez estaba prendido, si no sin nombre. `index.html`
    ya no repone un EVE guardado. Sin internet, se queda con lo último que supo.
  - Quien está adentro ve el cambio en menos de un minuto (el «sigo aquí», cada 30 s, más el repaso de 10 s de cada
    servidor), sin volver a entrar.
- **Lo que se reparte** (mensajes del ayudante y del auxiliar, credenciales del digitador) y el aviso al celular del
  encargado de punto siguen la misma regla: con el modo prendido, sin EVE.
- **El Admin.** Su menú y su pestaña dicen el nombre neutro. Arriba de Configuración le sale «Toda la app está en modo
  discreto», sin interruptor y sin nombrar EVE. Su app de autenticación queda con el nombre neutro si activa la
  verificación en dos pasos (o cambia de celular) con el modo prendido.
- **El Super Admin.** En Campañas, la tarjeta «Modo discreto en toda la app»: interruptor con confirmación (dice qué
  pasa), el nombre con «Guardar el nombre», la vista de cómo se ve y la dirección neutra. Al prenderlo o apagarlo
  sale «Listo…» unos 6 s y se va.

## Plegado, el ícono y «sin nada» (20 nov 2026, puntos 62 y 63)

El usuario: que la tarjeta «no estorbe», poder cambiar el ícono «cuando quiera» y «dejarlo sin nada: ni título ni
ícono, solo el login». Con la maqueta (https://claude.ai/artifact/1UALuiodLWkShYNhkJGjg2) y su «dale»:

- **Plegado.** En Super Admin › Campañas, el modo discreto es una línea («Modo discreto: prendido · la gente ve
  «…»») con «Cambiar ▾»; abierta tiene el interruptor, qué ve la gente en la entrada, el nombre, el ícono y la
  dirección neutra, y siempre arranca plegada. El aviso del Admin en Configuración, igual: una línea con «Ver más».
- **El ícono.** Una galería de 12 dibujos neutros y 8 colores, o una imagen propia (PNG o JPG) que se mueve y se
  acerca dentro de un cuadro. El navegador del Super Admin arma las imágenes PNG de cada tamaño (64 pestaña, 180
  iPhone, 192 y 512, y una a sangre para Android) y el servidor solo revisa que sean PNG del tamaño justo y no muy
  pesadas: no abre ni convierte imágenes. Se guardan en `public.platform_icons` y la elección en
  `platform_settings` (`discreetIconId`, `discreetIconColor`, `discreetIconVersion`). Rutas: `PUT` y `DELETE
  /platform/discreet-mode/icon` (solo el Super Admin) y `GET /look/icon/<tamaño>.png?v=` sin sesión, en memoria de
  cada servidor por versión y guardada en el navegador mientras no cambie la versión. Lo llevan la pestaña, la
  entrada, el menú, el aviso del Admin, el manifiesto de la app instalada y el aviso al celular del encargado de
  punto (para él se guarda la dirección pública del servidor al guardar el ícono, `discreetIconBase`).
- **«Nada: solo el formulario para entrar»** (`discreetBare`): la entrada sin nombre ni ícono, la pestaña sin
  título (el navegador muestra la dirección) y con un ícono en blanco, el menú sin nombre. La app instalada en el
  celular sí necesita un nombre y un ícono: usa los escogidos.

## Consecuencias

- Con el modo apagado, cada vez que la app abre sale neutra un instante (lo que tarda en preguntar) y luego EVE.
- Lo que el interruptor solo no tapa, como en el ADR 0011: la dirección de la página (hace falta el dominio neutro),
  la app ya instalada con el nombre EVE (hay que instalarla de nuevo) y los rastros en el código.
- Los Admin que ya activaron la verificación en dos pasos siguen viendo «EVE» en su app de autenticación hasta que
  usen «Cambiar de celular» con el modo prendido.
- Ya no se puede tener una campaña discreta y otra no: es todo o nada.
- El ícono de una app ya instalada no lo cambia la app: en Android lo cambia el celular cuando revisa (puede tardar
  hasta un día y a veces le pregunta a la persona); en iPhone queda el de antes hasta instalarla de nuevo.
- Lo que muestre una imagen propia es responsabilidad del Super Admin (que no diga EVE ni el nombre de un candidato).
