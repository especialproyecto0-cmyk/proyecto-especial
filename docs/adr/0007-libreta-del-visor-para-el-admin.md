# 0007. Lo que el Admin ve de «Mi libreta» del Visor

- Estado: Aceptado (9 nov 2026; ajustado el 10 nov: sin aviso al Visor, abiertas por sesión,
  filtros y fotos de reuniones en la ficha). Cambia una regla de [0006](0006-libreta-del-visor.md):
  la libreta ya no es solo de quien la escribe. Ver `docs/contexto.md`, punto 36 («Lo que ve el Admin»).

## Contexto

El usuario pidió que el Admin vea las reuniones del Visor (con quién llegó) y que las notas, que
son más personales, sigan privadas: que el Admin solo vea cuántas hay y que, para leerlas, tenga que
poner el código de seguridad de la campaña. Las notas pueden tener cosas delicadas (lo que dijo un
líder, problemas de una persona), así que abrirlas no puede ser un clic más.

## Decisión

- Rutas nuevas `/notebook-admin/*` (`backend-eve/src/notebook/notebook-admin.*`), solo para el Admin
  (cada ruta con `@Roles('admin')`) y **solo para leer**: no hay ninguna que cambie la libreta.
  Las consultas son las mismas de «Mi libreta», con el usuario del Visor.
- Reuniones: lista con los mismos filtros de «Mi libreta», detalle (con quién llegó, fotos, Excel y
  PDF) y, en la ficha de una persona, a cuáles fue. Marcar, agregar y borrar siguen siendo solo del
  Visor. En «📷 Fotos» de la ficha, el grupo «Reuniones a las que fue» (Admin: de cualquier Visor;
  Visor: las suyas), de a 24.
- Notas: el Admin solo ve cuántas hay (en total, por recordar, y en la ficha cuántas de esa
  persona). Para leerlas pone el **código de seguridad de la campaña** (el mismo de los borrados,
  lo revisa el servidor). Quedan abiertas **solo para ese Admin, en esa sesión (el pase de ese
  equipo) y solo para leer**, hasta «Cerrar las notas» o cerrar sesión (a más tardar las 8 horas del
  pase); al entrar de nuevo se pide el código otra vez. Sin abrirlas, las rutas de notas responden
  403 y no mandan ningún texto. Abiertas, tienen los mismos filtros de «Mi libreta».
- 5 códigos malos seguidos: espera de 15 minutos, con la misma regla de «entrar»
  (`LoginAttempts`, con su propia cuenta `libreta-notas:<campaña>:<admin>`). El código malo es un
  400 (un 401 sacaría al Admin de EVE).
- Registro `notebook_note_access` (tabla de la campaña): quién abrió las notas de qué Visor, cuándo
  y desde qué sesión. Solo lo ve el Admin («Quién las ha abierto»). **El Visor no ve nada de esto**
  (decisión del usuario el 10 nov: ya sabe que el Admin puede leerlas con el código).
- En el menú del Admin, «Libreta del Visor» en Campo (solo donde hay Credenciales: una Edil no
  crea Visor). Si hay varios Visores, «De: …» para escoger.

## Alternativas

- Que el Admin vea las notas sin más: el usuario pidió que sean privadas.
- No mostrarle nada de las notas: el usuario quiere saber cuántas hay y poder leerlas si hace falta.
- Un código propio del Visor: es otra clave más que manejar; el de la campaña ya lo tiene el Admin
  y se usa para lo delicado (los borrados).
- Avisarle al Visor cada vez («El Admin abrió tus notas»): se hizo el 9 nov y el usuario lo quitó el
  10 nov; no hace falta.
- 15 minutos abiertas: obligaba a poner el código muchas veces; quedó por sesión.
- Abiertas para siempre con un solo código: el código dejaría de proteger las notas.

## Consecuencias

- Una tabla más en cada campaña (`notebook_note_access`), que entra sola en los respaldos.
- Quien sepa el código de seguridad de la campaña puede leer las notas del Visor. Cambiar el código
  (Super Admin) corta ese acceso para quien ya no lo sepa (en su siguiente sesión).
- El soporte del Super Admin («entrar como» el Visor) ve lo mismo que el Visor, como en todo EVE;
  eso no queda en este registro.
