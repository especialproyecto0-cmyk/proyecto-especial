# 0016. Actividades con los líderes: entregas con foto que hacen los coordinadores y los pedagogos

- Estado: Aceptado (21 nov 2026). Ver `docs/contexto.md`, punto 64, y la maqueta
  https://claude.ai/artifact/P4M1Ys8XUVbnQ5iwegCAkG (privada).

## Contexto

A veces la campaña hace actividades con los líderes: entrega anchetas, camisetas o bonos. Alguien las reparte y
hoy no queda constancia de a quién se le entregó. A veces las reparte el mismo coordinador a sus líderes y a veces
otra persona. Pedidos del usuario (20 y 21 nov 2026):

- no es un rol nuevo: es una pestaña que el Admin habilita. Que le salga al coordinador con sus líderes y también
  al pedagogo de líderes, por si la reparte otra persona;
- cada entrega con su foto (cámara o galería), sin las preguntas de la visita de Pedagogía (dirección, celular,
  publicidad);
- que quien entregó pueda corregir mientras la actividad esté abierta, y que el Admin pueda borrar una entrega
  equivocada. No va en las campañas Edil;
- todo en la ficha del líder; si se elimina el líder, que sus fotos sigan relacionadas;
- pensado a gran escala, con filtros.

## Decisión

- **Un módulo aparte** (`backend-eve/src/activities/`), no dentro de Pedagogía: las visitas tienen estados,
  correcciones e historial que una entrega no tiene. Dos tablas de cada campaña (`TENANT_ENTITIES`):
  - `activities`: nombre, qué se entrega, fecha límite (solo para mostrar), quién la entrega (coordinadores,
    pedagogos o los dos), a qué líderes (todos, o solo los de unos coordinadores) y si está abierta;
  - `activity_deliveries`: una por líder y actividad (`UNIQUE (activityId, leaderCedula)`), con el id que pone el
    celular (`clientId`, único), la foto, la nota, cuándo se entregó y quién: nombre, rol y cédula como texto,
    sin llave foránea, así no amarra a nadie en «Borrar TODO».
- **El líder va suelto** (`leaderCedula` sin llave foránea, como las notas de Pedagogía), con su nombre y su
  coordinador de ese día. Si se elimina el líder, la entrega y su foto quedan («Ya no es líder» en la actividad,
  y en la ficha por su cédula). Si se vuelve a subir con la misma cédula, la entrega se reconecta sola. Las
  cuentas («312 de 487») son de los líderes de hoy.
- **Quién entrega**: el coordinador, solo a sus líderes; el pedagogo de líderes, a los de sus coordinadores
  asignados y a los que le asignaron sueltos. El servidor lo revisa en cada pedido. El ayudante no entrega. La
  ruta `/activities/mine` entra en la lista del coordinador con «Mis Líderes» apagado (`coordinator-digit.rules.ts`):
  el Admin abre la actividad para todos los coordinadores, tengan o no «Mis Líderes», y solo ven nombre y barrio
  de sus líderes.
- **Una por líder**: si el coordinador y un pedagogo tienen al mismo líder, cuenta el primero. Al segundo le sale
  «Ya la entregó … (rol) el …» (409), pero solo si el líder es suyo: así no se puede averiguar quién entregó a un
  líder ajeno.
- **La foto**: el celular pide un permiso firmado y sube la foto directo a Amazon, a
  `c<campaña>/actividades/act-<id>/<líder>/<id del celular>.jpg` (y su miniatura). Después guarda la entrega con
  ese camino. El servidor revisa que el camino sea de esa campaña, actividad y líder, y que la foto ya esté en
  Amazon. Si rechaza la entrega, borra esa foto, pero solo si ninguna entrega la usa: no se puede mandar a
  propósito el camino de la foto de otra persona para que se la borren.
- **Sin señal**: el celular guarda la entrega con la foto ya achicada en IndexedDB (`utils/activityQueue.js`,
  como lo del punto de transporte). La sube en orden al abrir, al volver la señal y cada 30 s. Si llega dos
  veces, el `clientId` hace que quede una sola. La lista de sus líderes queda guardada en el equipo
  (`getKept`) para abrirla sin señal.
- **Corregir y borrar**: solo quien la entregó cambia la foto o la nota, y solo mientras la actividad esté
  abierta; la foto vieja se borra. El Admin borra una entrega equivocada con el motivo. El líder vuelve a
  «Faltan», la foto se borra y queda en el Historial (ADR 0012) con el motivo. Una actividad con entregas no se
  borra: se cierra. Cerrada no sale en los celulares y queda todo lo hecho; se puede volver a abrir.
- **Qué ve cada pedagogo** (`users.fieldTabs`): Visitas y Actividades (como viene), solo Visitas o solo
  Actividades. Lo cambia el Admin en Pedagogía › Asignaciones y queda en el Historial. Con «Solo Actividades»
  el servidor no le entrega las visitas.
- **A gran escala**: lo del Admin va por páginas con filtros (cómo va por coordinador, quién entregó, y los
  líderes Entregados, que Faltan o «Ya no es líder», por coordinador, rol o persona, fechas y nombre o cédula).
  El Excel se arma por partes (`readInParts`, `sendXlsx`) y queda en el Historial. Al celular le llega su lista
  entera de una vez (hasta 2.000 líderes, sin fotos), para buscar y trabajar sin señal.
- **No es de las campañas Edil**: sus rutas no están en la lista blanca (`campaign-features.ts`) y la pantalla
  no sale (`campaignFeatures.js`).

## Consecuencias

- La ficha de cualquier persona pide sus actividades (una consulta chica por cédula). Las fotos de las entregas
  salen en «Actividades (entregas)», junto a las de Pedagogía.
- Las fotos de las entregas viven bajo la carpeta de la campaña: se van con ella si se elimina la campaña, y
  entran en sus respaldos como cualquier tabla de la campaña.
- Integrar una campaña en otra no pasa sus actividades (como las visitas de Pedagogía).
- Medido con la base grande (266.500 afiliados, 3.000 líderes, 4.800 entregas): ver `docs/contexto.md`, punto 64.

## Punto 87: actividades para los coordinadores (3 dic 2026)

- **«¿A quién va?»** al crearla: a los líderes (todo lo de arriba) o a los coordinadores mismos (un kit, una
  invitación). Queda en `activities.target` y no cambia después.
- **Mismas entregas**: una de coordinadores usa `activity_deliveries` con el coordinador en el lugar del líder (una
  por coordinador, la foto con la misma llave, corregir, borrar con motivo, la ficha y el Excel). Quien la registra:
  él mismo desde su usuario (si el Admin lo deja: `forCoordinators`), la pedagoga que el Admin le repartió o el Admin
  desde la oficina (`deliveredByRole = 'admin'`).
- **El reparto es de cada actividad** (`activity_handouts`: actividad, coordinador, pedagoga) y no toca Pedagogía ›
  Asignaciones; «Traer lo de Pedagogía» solo llena a los que no tienen. A la pedagoga le sale esa actividad aunque
  tenga «Solo Visitas»; el servidor revisa el reparto en cada paso.
- **Sin rol nuevo**: alguien que solo registra actividades es un pedagogo de líderes con «Solo Actividades».
- **«Solo Visitas» por defecto**: `users.fieldTabs` vacío ahora es «Solo Visitas» y «Visitas y Actividades» se guarda
  como `'both'`. Antes de montar con datos reales, así que nadie pierde lo que tenía.
