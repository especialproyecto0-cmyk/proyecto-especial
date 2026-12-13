# 0021. El líder digita su propia gente, si el Admin se lo prende

- Estado: Aceptado (12 dic 2026). Ver `docs/contexto.md`, punto 91, y la maqueta
  https://claude.ai/artifact/4nAtWuyauFLHH87LKCyQjS (privada).

## Contexto

Hasta ahora solo digitaban el coordinador (y sus ayudantes), los digitadores y el Admin. El líder solo veía sus afiliados.
El usuario (12 dic 2026): «si mis jefes están en las calles conociendo amigos, y hay uno que dice "yo tengo 10 amigos"…
lo mejor sería que yo creara un coordinador, pusiera esa gente como líderes y ya les paso el link… también para
coordinadores de confianza… que le salga avisado "este líder tiene permiso para digitar", y que el coordinador pueda
digitar también». Decisiones: «1. solo el admin, 2. sí dale, 3. sí», y «ten en cuenta el masivo, asignar y quitar
masivamente».

## Decisión

- **Sobre lo de digitar del coordinador**, no un camino nuevo: el líder es un tercer «quién digita» (con el coordinador y
  el ayudante). Lo suyo va a las planillas del coordinador (`fromCoordinator`) con el nombre «NOMBRE, LÍDER», y lo revisa
  el verificador de su coordinador (si no tiene, el Admin). Mismas reglas: su foto si «Foto obligatoria» está prendida,
  campos obligatorios, avisos de datos raros, tope por minuto, sin señal, «Ya está con otro líder» sin decir con quién.
- **Solo para sí mismo, lo obliga el servidor:** en cada ruta de `coordinator-digit` el líder solo puede usar su propia
  cédula (`assertLeaderFor`) y solo ve y cambia lo que él digitó (`ownOnly`, como el ayudante). No ve a los demás líderes
  ni a los ayudantes, ni la cédula de su coordinador.
- **Solo el Admin lo prende y lo apaga**, en Digitadores › «Líderes que digitan» (`/leader-digit`, solo Admin), uno o
  muchos: buscar, por coordinador, filtros, marcar los que se ven, todos los del filtro o pegar cédulas / subir Excel;
  prender, cambiar el plazo o apagar de a 1.000, con avance; generar las cuentas que falten y darle a cada uno su mensaje
  (WhatsApp, copiar o Excel). Queda en el Historial (con nombres, sin cédulas).
- **El permiso no se copia: se calcula.** Columnas nuevas:
  - `leaders.digitSetting` ('on', 'off' o vacío), `leaders.digitUntil` y `leaders.digitFor` (el coordinador con el que
    se prendió). Lo propio vale solo mientras siga con ese coordinador: si pasa a otro, se apaga solo (salvo que el
    nuevo sea de confianza).
  - `coordinators.leadersDigit` y `coordinators.leadersDigitUntil`: **coordinador de confianza**, todos sus líderes
    pueden, también los que se le agreguen después. Viene apagado.
  - A un líder de un coordinador de confianza se le puede apagar solo: queda «Apagado a mano» y no se le vuelve a prender
    por su coordinador. Al quitarle la confianza (lo pregunta antes) sus líderes dejan de poder, salvo los que se
    prendieron uno por uno.
- **Cada líder con su plazo.** Al prenderlo se propone el de su coordinador; también los atajos de Credenciales, una
  fecha o sin fecha límite. Pasado el plazo se cierra solo. Se puede alargar la cuenta hasta esa fecha.
- **El líder entra a la pantalla del coordinador** (pestañas «Mis afiliados», «Digitar» y, si aplica, «Lo que no
  entró»), que digita solo para él. Sin permiso, su panel de siempre. Se revisa al entrar y cada 5 minutos. Si se lo
  apagan con algo guardado sin señal, ve qué pasó con eso.
- **El coordinador** ve «Puede digitar · hasta el …» en sus líderes y el aviso de cuáles digitan; sigue pudiendo digitar
  para ellos. El calendario y el Historial de digitación cuentan lo de cada líder.
- **Nada de enlace que entre sin contraseña:** el mensaje lleva el enlace, el usuario y la contraseña (o «tu contraseña
  de siempre»).
- **No aplica en las campañas Edil** (sin «Líderes que digitan» ni las rutas de digitar).

## Alternativas

- Que el coordinador prenda a sus líderes: el usuario decidió «solo el admin».
- Copiar el permiso de un coordinador de confianza a cada líder: se descuadra al agregar o mover líderes; calcularlo no.
- Un enlace mágico sin contraseña para el líder: más fácil de reenviar a quien no es; se queda con usuario y contraseña.
- Un rol nuevo «líder digitador»: dos cuentas para la misma persona; con el permiso sobre su cuenta de líder basta.

## Consecuencias

- Columnas nuevas en `leaders` y `coordinators` (las crea el servidor al arrancar). Rutas nuevas `/leader-digit` (solo
  Admin); el líder entra a 13 rutas de `coordinator-digit`, a las fotos de persona (solo la suya) y a
  `GET /system/cities` y `GET /neighborhoods` (las listas del formulario).
- La lista del Admin cuenta y pagina en la base (de a 50), con lo que digitó cada líder: medida con 3.000 líderes.
- Lo que digita el líder cuenta para su coordinador en el verificador, el calendario y los informes de digitación.
