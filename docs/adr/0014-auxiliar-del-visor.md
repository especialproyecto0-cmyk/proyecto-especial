# 0014. El Auxiliar del Visor: una cuenta propia que trabaja en la libreta de su Visor

- Estado: Aceptado (19 nov 2026). Ver `docs/contexto.md`, punto 60, y la maqueta
  https://claude.ai/artifact/U3o9zb7Ts8ojmpRoDycvbj (privada).

## Contexto

«Mi libreta» del Visor (ADR 0006, 0007 y 0009) es de UN usuario: sus notas privadas, sus reuniones con lista
de asistencia y sus contactos. El jefe y su asistente entraban con el mismo usuario del Visor, así que no se
sabía quién hizo qué, el asistente veía las notas privadas del jefe y además todo lo que ve un Visor
(Organización, Informes, Mapa…).

Pedido del usuario (19 nov 2026): un rol para darle credenciales a alguien que le ayude al Visor a poner
notas, crear reuniones y agregar contactos. Decidió:

- el auxiliar ve **solo sus notas** (las del Visor siguen privadas);
- la cuenta la crea **el Admin**;
- el auxiliar **borra solo lo suyo**; el Visor puede borrar todo, también lo del auxiliar.

## Decisión

- **Un rol nuevo**, `visor_aux` («Auxiliar del Visor»). La cuenta es como la de un ayudante del coordinador:
  identificación interna (AUX-…), usuario «carlos.perez.aux1» y contraseña guardada además cifrada con la llave
  del servidor (`helperSecret`, ver `secret-box.ts`) para que el Admin y el Visor la puedan ver y pasar.
  `helperOf` guarda la cédula de la persona del Visor al que ayuda. La crea, suspende, le cambia la contraseña
  y la quita el Admin en Credenciales › «Auxiliares del Visor» (`/visor-aux`, `VisorAuxService`); cada cambio
  queda en el Historial. Quitarlo la deja en «Eliminados» (ADR 0013) y se recupera con su mismo Visor.
- **La libreta es la del Visor**: en cada pedido, `NotebookActors` resuelve de quién es la libreta (el Visor:
  la suya; el auxiliar: la de su Visor) y quién hace la acción. Si el Visor ya no está, está suspendido o se le
  venció el plazo de acceso (Credenciales › Plazo), el auxiliar no puede trabajar: el plazo del Visor alcanza a
  sus auxiliares (decisión del usuario, 14 dic 2026; hallazgo de seguridad n.º 105). En los tres casos el servidor
  responde 403 con el motivo y la pantalla del auxiliar lo muestra («Por ahora no puedes usar la libreta», con
  «Intentar de nuevo»). La ventana «Plazo» lo avisa cuando entre las cuentas hay un Visor.
- **Quién hizo qué**: las notas, reuniones, fotos de reunión y contactos guardan `authorUserId` y
  `authorName` (null: el Visor, como todo lo de antes); los contactos, además, quién los mandó al Admin
  (`sentByUserId`, `sentByName`). Las reglas están en `notebook-actor.ts`, sin base de datos:
  - notas: el Visor (y el Admin con el código) ve todas; el auxiliar, solo las que escribió él;
  - corregir y borrar: el Visor, todo; el auxiliar, solo lo que creó (las respuestas dicen `canChange`);
  - reuniones y contactos los ven los dos; el auxiliar pasa lista, sube fotos y termina cualquier reunión.
- **Nada más de la campaña**: el `RolesGuard` le deja al auxiliar solo `/notebook`, su latido y entrar o
  salir (`auxRouteAllowed`), ni siquiera las rutas sin `@Roles`. En vez de la ficha completa ve una ficha corta
  (`/notebook/person/:cedula/card`: quién es, de quién, su celular, sus reuniones y sus notas). No baja Excel
  ni PDF.
- **Pantallas**: el auxiliar entra a «Libreta de <Visor>» (`VisorAuxHome`); el Visor ve «Tus auxiliares» con su
  usuario y contraseña, «por Ana» y «Todas · Mías · De Ana»; el Admin ve «Creada por … (auxiliar)» en la Libreta
  del Visor y «lo mandó Ana, auxiliar de …» en «Del Visor».

## Consecuencias

- Las notas siguen siendo privadas del Visor frente a su auxiliar; frente al Admin, como antes (con el código).
- Las tablas de la libreta tienen 2 columnas más (y los contactos 4); lo de antes queda como del Visor.
- Si se quitan muchos auxiliares, su nombre sigue en lo que hicieron (`authorName`), aunque la cuenta ya no esté.
- El auxiliar no tiene «Sesiones abiertas» (como el ayudante): se le cierra la sesión al cambiarle la contraseña,
  suspenderlo o quitarlo.
