# 0007. Lo que el Admin ve de «Mi libreta» del Visor

- Estado: Aceptado (9 nov 2026). Cambia una regla de [0006](0006-libreta-del-visor.md): la libreta
  ya no es solo de quien la escribe. Ver `docs/contexto.md`, punto 36 («Lo que ve el Admin»).

## Contexto

El usuario pidió que el Admin vea las reuniones del Visor (con quién llegó) y que las notas, que
son más personales, sigan privadas: que el Admin solo vea cuántas hay y que, para leerlas, tenga que
poner el código de seguridad de la campaña. Las notas pueden tener cosas delicadas (lo que dijo un
líder, problemas de una persona), así que abrirlas no puede ser un clic más.

## Decisión

- Rutas nuevas `/notebook-admin/*` (`backend-eve/src/notebook/notebook-admin.*`), solo para el Admin
  (cada ruta con `@Roles('admin')`) y **solo para leer**: no hay ninguna que cambie la libreta.
  Las consultas son las mismas de «Mi libreta», con el usuario del Visor.
- Reuniones: lista, detalle (con quién llegó, fotos, Excel y PDF) y, en la ficha de una persona,
  a cuáles fue. Marcar, agregar y borrar siguen siendo solo del Visor.
- Notas: el Admin solo ve cuántas hay (en total, por recordar, y en la ficha cuántas de esa
  persona). Para leerlas pone el **código de seguridad de la campaña** (el mismo de los borrados,
  lo revisa el servidor). Quedan abiertas **15 minutos, solo para ese Admin y solo para leer**, con
  «Cerrar ahora». Sin abrirlas, las rutas de notas responden 403 y no mandan ningún texto.
- 5 códigos malos seguidos: espera de 15 minutos, con la misma regla de «entrar»
  (`LoginAttempts`, con su propia cuenta `libreta-notas:<campaña>:<admin>`). El código malo es un
  400 (un 401 sacaría al Admin de EVE).
- Registro `notebook_note_access` (tabla de la campaña): quién abrió las notas de qué Visor, cuándo
  y hasta cuándo. El Visor lo ve en su libreta («El Admin abrió tus notas» con «Entendido», y
  «Quién vio mis notas» con las últimas 20 veces).
- En el menú del Admin, «Libreta del Visor» en Campo (solo donde hay Credenciales: una Edil no
  crea Visor). Si hay varios Visores, «De: …» para escoger.

## Alternativas

- Que el Admin vea las notas sin más: el usuario pidió que sean privadas.
- No mostrarle nada de las notas: el usuario quiere saber cuántas hay y poder leerlas si hace falta.
- Un código propio del Visor: es otra clave más que manejar; el de la campaña ya lo tiene el Admin
  y se usa para lo delicado (los borrados).
- Que el Visor no se entere: el aviso es lo que hace que confíe en que sus notas siguen siendo suyas.
- Dejarlas abiertas toda la sesión: 15 minutos bastan para leer y no quedan abiertas en un equipo
  que se queda prendido.

## Consecuencias

- Una tabla más en cada campaña (`notebook_note_access`), que entra sola en los respaldos.
- Quien sepa el código de seguridad de la campaña puede leer las notas del Visor (y el Visor se
  entera). Cambiar el código (Super Admin) corta ese acceso para quien ya no lo sepa.
- El soporte del Super Admin («entrar como» el Visor) ve lo mismo que el Visor, como en todo EVE;
  eso no queda en este registro.
