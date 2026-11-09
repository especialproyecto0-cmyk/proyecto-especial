# 0006. «Mi libreta» del Visor: notas privadas y reuniones con lista de asistencia

- Estado: Aceptado (8 nov 2026, Notas y Reuniones; Contactos y «Pasar a afiliado» siguen propuestos).
  Ver `docs/contexto.md`, punto 36. Lo que ve el Admin (reuniones para mirar, notas con el código
  de seguridad) cambió el 9 nov: ver [0007](0007-libreta-del-visor-para-el-admin.md).

## Contexto

El jefe (o su asistente, con el mismo usuario Visor) quiere anotar lo que le dicen los líderes,
que la app se lo recuerde, y pasar lista en sus reuniones de coordinadores y líderes desde el
celular, muchas veces sin señal. El Visor no cambia los datos de la campaña.

## Decisión

- Tablas de la campaña (`campaign_N`) nuevas: `notebook_notes`, `meetings`, `meeting_attendees`,
  `meeting_guests` y `meeting_photos` (`backend-eve/src/notebook/`). Todo va con el usuario
  (`ownerUserId`): cada uno ve solo lo suyo (el Admin, desde el 9 nov, ve las reuniones y lee las
  notas solo con el código: ver 0007). Solo el rol Visor entra (cada ruta
  lleva `@Roles('viewer')`, porque el RolesGuard no lee el de la clase).
- Sin llaves foráneas a personas: la lista de una reunión guarda lo que decía ese día (nombre,
  celular, rol, coordinador). Si se borra una persona, la libreta queda igual.
- La lista se arma por grupos (líderes de uno o varios coordinadores, coordinadores, personas
  sueltas, copiar otra reunión), hasta 5.000 personas.
- Sin señal: la lista queda en el celular y lo marcado queda en fila (`localStorage`); se sube solo
  en lote. Si llegan dos marcas de la misma persona, gana la más nueva (`markedAt`); los de fuera de
  EVE entran una sola vez (`clientId`).
- Recordatorios dentro de la app («Para hoy»), sin notificaciones al celular por ahora.

## Alternativas

- Guardar las notas en la ficha de la persona (visibles para todos): las notas son privadas.
- Llaves foráneas a `persons`: «Borrar TODO» o borrar a alguien rompería o borraría la libreta.
- Pasar lista solo con señal: en las reuniones de barrio muchas veces no hay.
- Notificaciones al celular (Web Push) desde ya: depende de la decisión de avisos (ADR 0004).

## Consecuencias

- Cinco tablas más en cada campaña, que entran solas en los respaldos.
- Fotos de las reuniones en `c<campaña>/libreta/reunion-<id>/` del mismo bucket.
- Borrar una nota o una reunión no hace respaldo completo antes (son del usuario; las copias de
  cada noche las incluyen).
