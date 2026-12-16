# Por checar al montar con todo lo real

Cosas que quedaron pendientes para cuando la plataforma salga con los datos
reales. Se van tachando a medida que se hacen.

## Amazon (S3)

- [ ] **Versionado en el bucket de fotos** (`S3_BUCKET_IMAGENES`). Hoy una
      foto se pierde cuando: el líder la quita (si no está aprobada), se sube
      otra en su lugar (cada afiliado tiene un solo archivo; igual en las
      rondas de pedagogía), o vence el respaldo de antes de eliminar una
      campaña que no se restauró. Con el versionado, la versión anterior se
      puede recuperar. Se activa en la consola de AWS → el bucket →
      Propiedades → Control de versiones. Conviene ponerle también una regla
      de ciclo de vida que borre las versiones viejas pasado un tiempo (ej.
      90 días), para que no crezca sin fin.
- [x] **CloudFront para las fotos** — **hecho el 14 dic 2026** (lo que quedó, en el punto 89 de `docs/contexto.md`;
      «Revisar conexión» en ✅). Queda aquí para volver atrás o cambiar la llave. (El código, punto 89 de
      `docs/contexto.md`.) Las fotos siguen en el mismo bucket; CloudFront va delante, con el bucket cerrado al
      público, y solo entrega una foto con el enlace firmado que da el servidor. Lo hace el Claude de Chrome; lo que
      dice «el usuario» no se le pasa a nadie (ni en el chat):
      1. **Las llaves, en el computador del usuario** (una terminal; la privada no sale de ahí hasta Railway):
         `openssl genrsa -out cloudfront-privada.pem 2048` y
         `openssl rsa -pubout -in cloudfront-privada.pem -out cloudfront-publica.pem`. Guardar la privada en el
         gestor de claves; la pública (`cloudfront-publica.pem`) sí se puede pegar en Amazon.
      2. **CloudFront › Key management › Public keys › Create public key:** nombre `eve-fotos` y el contenido de
         `cloudfront-publica.pem`. Anotar su **ID** (va en `CLOUDFRONT_KEY_PAIR_ID`).
      3. **Key groups › Create key group:** nombre `eve-fotos`, con esa llave pública.
      4. **Distributions › Create distribution**, cobrando **por uso** (si ofrece un plan fijo, no: punto 35):
         - Origin domain: el bucket de fotos (la opción «….s3.us-east-2.amazonaws.com», no la de «website»).
         - Origin access: **Origin access control settings (recommended)** → crear uno nuevo («Sign requests»).
         - Viewer protocol policy: **Redirect HTTP to HTTPS**; Allowed HTTP methods: **GET, HEAD**.
         - **Restrict viewer access: Yes** → Trusted key groups → `eve-fotos`.
         - Cache policy: **CachingDisabled** (las fotos son privadas y el navegador ya las guarda una hora; con caché
           en CloudFront podría salir una foto vieja después de reemplazarla). Origin request policy y Response
           headers policy: ninguna.
         - WAF: **no** (cuesta aparte y las fotos ya piden firma). Price class: **todas las ubicaciones** (incluye
           Sudamérica; lo gratis alcanza). HTTP/2 y HTTP/3: sí. Default root object: vacío. Logging: no.
      5. **La política del bucket:** al crearla, CloudFront ofrece «Copy policy». En S3 › bucket de fotos ›
         Permissions › Bucket policy › Edit, **agregar** ese bloque a lo que ya haya (sin borrar lo de antes).
         «Block all public access» sigue prendido. Si el bucket usa cifrado con KMS (no con la llave de S3), avisar:
         hay que darle permiso a CloudFront también ahí.
      6. Esperar a que la distribución diga **Deployed** y anotar su **Distribution domain name**
         (`d….cloudfront.net`, va en `CLOUDFRONT_DOMAIN`).
      7. **Railway › proyecto-especial › Variables** (cuando la rama ya esté en main, que es lo que corre el
         servidor): `CLOUDFRONT_DOMAIN` y `CLOUDFRONT_KEY_PAIR_ID` (el Claude de Chrome) y `CLOUDFRONT_PRIVATE_KEY`
         (**el usuario, a mano**: todo el contenido de `cloudfront-privada.pem`, desde «-----BEGIN» hasta el final).
         Desplegar.
      8. **Super Admin › Respaldos › «Revisar conexión»:** el paso «CloudFront (para ver las fotos)» debe salir ✅
         («con firma entregó el archivo de prueba y sin firma no»). Si sale ❌, dice qué revisar. En Deploy Logs del
         servidor sale «Las fotos se ven por CloudFront («d….cloudfront.net»)» o, si algo está mal, por qué no.
      9. **En la app, en computador y en celular:** una lista con miniaturas (Revisión de fotos de la campaña de carga,
         con 271 mil) y una foto grande; en las herramientas del navegador (Red), que vengan de `….cloudfront.net` con
         protocolo h2 o h3. Medir Revisión de fotos antes y después (tiempo hasta ver la primera página de fotos).
      10. **Volver atrás:** quitar las tres variables y desplegar: las fotos vuelven a salir de S3 al momento (no se
          mueve ningún archivo).
- [ ] **Bucket de respaldos** (`S3_BUCKET_RESPALDOS`): revisar que no tenga una
      regla propia de vencimiento que choque con la de la app (la app ya
      borra sola: los de cada noche se guardan 14; los manuales y los de
      «antes de…», 30 días y máximo 60; ver
      `backend-eve/src/backups/backup-format.ts`).

- [ ] **Los respaldos subidos desde el computador** quedan unas horas en el
      mismo bucket de respaldos, aparte, en la carpeta `subidos/` (así los ve
      cualquier servidor). Si el bucket tiene bloqueo de objetos (Object
      Lock), al borrarlos Amazon igual guarda la copia hasta que vence el
      bloqueo: conviene una regla de ciclo de vida para `subidos/` que borre
      las versiones viejas en pocos días (son archivos grandes y se suben
      poco).
- [ ] **La foto en «Imprimir ficha»** la lee el servidor directo del bucket
      de fotos (la miniatura; si no hay, la foto, hasta 3 MB) y la mete en el
      PDF (`readPhoto` en `backend-eve/src/storage/photo-storage.ts`). Revisar
      que el usuario de Amazon del servidor tenga `s3:GetObject` sobre
      `S3_BUCKET_IMAGENES` (los enlaces firmados ya lo necesitan) y que una
      ficha con foto se imprima con la foto arriba a la derecha.
- [ ] **Fotos al integrar una campaña en otra** (noviembre 2026): la foto de
      cada persona se COPIA dentro del mismo bucket de fotos, a la carpeta de
      la campaña destino (`c<id>/personas/…`), solo a quien en el destino no
      tiene foto; va en segundo plano después de integrar
      (`backend-eve/src/platform/integration-photos.ts`). Copiar usa los
      mismos permisos que ya tiene el servidor (`s3:GetObject` y
      `s3:PutObject` sobre `S3_BUCKET_IMAGENES`). Después de montar: integrar
      una campaña de prueba con fotos en otra y revisar, a los pocos minutos,
      que las fotos se vean en las fichas del destino (en los registros del
      servidor sale «Fotos de la campaña X a la Y: N copiadas»).
- [ ] **Las campañas Edil ya ponen la foto de la persona** (ficha, Cargas ›
      Manual y Cargas › Fotos de personas). La foto del volante (Revisión de
      fotos) sigue cerrada para ellas. Revisar en una Edil que la pestaña
      «Fotos de personas» salga y que una foto subida se vea en la ficha.

## Google Maps (distancia a pie, punto 44, noviembre 2026)

- [ ] **Prender «Routes API»** en el proyecto de Google Cloud de la clave
      (`GOOGLE_MAPS_API_KEY`), y que la clave tenga permitidas Geocoding API y
      Routes API. Sin eso, «Calcular» se detiene con «Google rechazó la
      consulta: revisa la clave de Google Maps».
- [ ] **Un límite diario en Google Cloud** (Cuotas) para Geocoding y para
      «Compute Route Matrix», y una alerta de presupuesto de US$1: es la red
      de seguridad por si algo en EVE falla (EVE ya cuenta y se detiene en
      10.000 de cada uno al mes). Con unos 320 al día nunca se pasa de lo
      gratis, pero un coordinador grande tarda días; con más al día es más
      rápido y depende de la cuenta de EVE. Decidirlo con el jefe; subirlo
      cuando el Super Admin ponga un tope.
- [ ] **Variables** (opcionales, ya tienen valor): `GOOGLE_FREE_GEOCODE` y
      `GOOGLE_FREE_ROUTES` (10.000 al mes), `GOOGLE_PRICE_PER_1000` (5),
      `GOOGLE_ROUTES_PER_MINUTE` (2.400) y `WALK_NIGHTLY=false` para que ese
      servidor no corra el «cada noche» (con dos servidores no hace falta:
      solo uno lo corre, con candado en la base).
- [ ] **La primera factura**: confirmar que el camino a pie se cobra como
      «Essentials» y que el precio por 1.000 es el de `GOOGLE_PRICE_PER_1000`;
      si no, cambiar la variable (la pantalla calcula el costo con ella).
- [ ] **Las casas que ya estaban ubicadas** no tienen guardada qué tan exacta
      quedó (`persons.geoPrecision`): el primer «Calcular» las vuelve a ubicar
      y eso cuenta en lo gratis o en el tope (100 mil casas ≈ US$450 de lista).
      Empezar con unos coordinadores, como dijo el usuario.
- [ ] **Tablas y columnas nuevas** (las crea el servidor solo):
      `public.google_usage`, `google_settings`, `google_campaign_settings`,
      `google_runs`; `persons.geoPrecision`; `affiliates.walkMeters`,
      `walkSeconds`, `walkKey`, `walkAt`; `voting_places.placedBy`,
      `placedAt`, `googleTriedAt`.
- [ ] **Las condiciones de Google** también tocan las distancias guardadas
      (igual que las coordenadas, ver abajo): decidir junto con eso.

## Servidores y base de datos (Railway)

- [ ] **La memoria del servidor de EVE en Railway, 4 GB o más** (29 nov 2026, hallazgo de seguridad n.º 64, por
      validar). Una carga masiva del Admin con un Excel de 300 mil filas usa unos 2,8 GB entre el servidor y el proceso
      que lee el Excel (medido en la copia de la base grande); «Cruzar» y «Comparar base externa», hasta unos 500 MB.
      Mirar en Railway › servidor › Settings cuánta memoria puede usar. Si es menos de 4 GB, avisar para bajar el tope
      de filas por archivo (propuesta: 150 mil, con «pártelo en varios»). El vigía avisa al 75 % y al 90 %.
- [ ] **Algo que limite los pedidos delante de EVE** (29 nov 2026, hallazgo de seguridad n.º 66). Con muchos intentos
      de entrar a la vez desde muchas conexiones, entrar a EVE se vuelve lento para todas las campañas (con 600 a la
      vez, 11 s; con el arreglo del 29 nov, 1,4 s). Mirar si Railway (o lo que se ponga delante, por ejemplo Cloudflare)
      limita cuántos pedidos llegan por conexión o en total, y si se puede prender. Junto con prender
      `LOGIN_IP_LIMIT=on` cuando se valide la dirección.
- [ ] **Postgres sin el soporte de Railway (6 dic 2026).** Al aplicar a mano los límites de 2 vCPU y 4 GB, Railway
      avisó «Postgres will lose Railway support … Railway support will not troubleshoot, configure or recover this
      database» y el usuario aceptó. Los datos y la base siguen igual; lo que cambia es que, si la base falla,
      recuperarla depende de nosotros. Por hacer: (1) preguntar por escrito al soporte de Railway si volver a los
      límites de antes devuelve el soporte (y si los respaldos de Railway siguen funcionando); (2) revisar cada mañana
      en Super Admin › Respaldos que esté el respaldo de la noche en el balde nuevo, y prender en Railway › Postgres ›
      Backups los respaldos del volumen si los deja; (3) un simulacro de restaurar un respaldo en una base aparte
      antes de cargar datos reales.
- [ ] **El disco de la base (Railway › Postgres › volume) de 5 GB o más, con aviso al 80 %** (26 nov 2026). Con 287 mil
      afiliados la base pesa unos **420 MB** (medido en la base grande de prueba), más el censo completo (~200 MB), más
      el **diario de cambios de Postgres (WAL)**, que con la configuración de siempre (`max_wal_size` = 1 GB) puede llegar
      a 1 GB después de una restauración o una carga grande y se va soltando solo. Regla: el disco con al menos los datos
      ×2 + 1 GB libres. Pasó en el Railway de prueba (Hobby, disco de **500 MB**): al restaurar una campaña (punto 2c de
      la lista de pruebas) el disco llegó al 97 % y Postgres se cayó y no podía terminar de arrancar (con el disco lleno
      no completa su recuperación). Tenía **182 MB de datos y 224 MB de diario**; sin réplicas ni archivo del diario. Se
      arregló agrandando el disco (a 1 GB): arrancó solo con los datos. Con el disco lleno, Postgres deja de guardar y EVE
      falla; por eso el aviso al 80 %.
- [ ] **El límite de CPU del servidor de EVE: Railway lo da en 20 vCPU, no en 2** (pruebas de carga, 7 dic 2026; punto
      88). La base sí quedó en 2 vCPU / 4 GB. No cuesta más (se cobra lo usado), pero la alarma de CPU del vigía avisa al
      80 % del límite y con 20 nunca sonaría. Mirar Railway › proyecto-especial › Settings y ponerlo en 2–4 vCPU (en las
      pruebas el servidor no pasó de 0,74 vCPU). **Decidido (7 dic 2026): 2 vCPU y 4 GB** (la memoria no baja a 2 GB:
      un Excel de 300 mil filas usa ~2,9 GB); la base sigue en 2 vCPU y 4 GB. Pedido al Claude de Chrome; comprobar
      después que la primera línea del vigía diga «proyecto-especial: CPU: … de 2 vCPU».
- [ ] **Los hilos de ayuda del servidor se quedan en 4** (lo que trae Node: no poner `UV_THREADPOOL_SIZE`; decidido el
      7 dic 2026 con el servidor en 2 vCPU). Con 2 vCPU y 4 GB EVE aguantó 2.400 personas a la vez sin fallas y se puso
      lento con 2.600 (lo diario p95 3 s), sin llegar al tope de CPU; lo más probable es que lo frenara «Informes»
      armando la tabla de todos en el hilo principal, no los hilos de ayuda (punto 88). Solo si el servidor pasa a
      4 vCPU o más: probar `UV_THREADPOOL_SIZE=8` repitiendo el quiebre (`qa/carga`, con las cuentas `carga.*`
      reabiertas un rato), junto con lo de `BULK_HASH_AT_ONCE` y `LOGIN_AT_ONCE` (más abajo). Nunca menos de 4: con
      2, generar cuentas de staff ocuparía todos los hilos y nadie podría entrar mientras tanto.
- [ ] **Quitar el servicio «carga» de Railway** al terminar las pruebas de carga, y borrar el token de Railway del
      proyecto que se usó para manejarlo (lo hace el usuario). Mientras exista, el vigía manda «🚨 Servicio carga se
      cayó» cuando k6 se frena a propósito (falsa alarma).

- [ ] **Censo completo antes de cargar el censo real (hallazgo n.º 5, decidido el 25 nov 2026).** Con el censo
      recortado (sin `CENSO_FULL`, como estaba), una campaña puede saber si una cédula es afiliada de otra, y los
      «votantes registrados» del mapa son la suma de los afiliados de todas. Además, el que se digita después de cargar
      el censo sale «No encontrado» hasta la próxima carga. Al montar, ANTES de cargar el censo real:
      1. En Railway › Postgres › Volume (o Metrics): que haya unos **0,5 GB libres** (2 millones de registros ocupan
         unos 200 MB, medido; mientras se vuelve a cargar puede llegar al doble).
      2. Railway › backend › Variables: que esté `CENSO_FULL` = `true` (no es una clave). Ya quedó creada el 25 nov 2026
         en el Railway de hoy; si el oficial es otro, crearla ahí (+ New Variable › Add › **Deploy**).
      3. Super Admin › Censo: cargar el censo (si pide el archivo, subirlo otra vez) y después cruzar las campañas.
      Si el disco no alcanza: pedir el arreglo en el código (con el censo recortado, cada registro guarda de qué
      campañas era afiliado y cada campaña solo encuentra a los suyos; «votantes registrados» y el % de cobertura solo
      con el censo completo). Mientras tanto, con la variable puesta, **no volver a cargar el censo** en el Railway de
      prueba: se traería los 2 millones y cobraría (decisión del usuario: «no voy a cargar censo, yo ya sé»).

- [ ] **Usuario único entre campañas (hallazgo n.º 8), al subirlo:** al arrancar, la base arma sola la lista de
      usuarios de toda la plataforma (`public.username_owners`) con los de cada campaña y les pone el trigger que no
      deja repetirlos. Después, mirar en Deploy Logs si sale «Campaña N: … usuario(s) de sus cuentas ya eran de otra
      campaña desde antes» o «El usuario del Super Admin (SUPERADMIN_USERNAME) ya es de una cuenta de una campaña»: son
      repetidos de antes del arreglo (esas cuentas no pueden entrar); cambiarles el usuario en Credenciales. Si no sale
      nada, no hay repetidos. La ruta `POST /users` ya no existe (ninguna pantalla la usaba).

- [ ] **Carros recomendados (punto 65, ADR 0017), al subirlo:** al arrancar, la base le pone a `transport_trusted_cars`
      la columna `driverCedula` y deja opcional `coordinatorCedula` (probado en local: los carros anotados se quedan).
      Después, en cada campaña que ya usaba Transporte, abrir Admin › Transporte › «Carros recomendados» y revisar
      «¿Quién puede recomendar carros?»: la primera vez queda en «Solo los que escojas» con los que tenían carros o ya
      habían anotado. Los anotados antes salen con «Falta la cédula»: pedírsela a cada coordinador antes de mandarle el
      Excel a la empresa.

- [ ] **Transporte: claves para avisar al celular con EVE cerrada** (Web Push, ADR 0004). Generarlas
      una vez con `npx web-push generate-vapid-keys` y ponerlas en Railway: `VAPID_PUBLIC_KEY`,
      `VAPID_PRIVATE_KEY` (nunca en el chat) y `VAPID_SUBJECT` (un `mailto:` del proveedor). Sin ellas no
      salen notificaciones con EVE cerrada; lo demás de Transporte funciona igual (avisos con la app abierta).
      Si se cambian, cada persona vuelve a tocar «Activar avisos».
- [ ] **Transporte: conexiones abiertas para los avisos al instante.** Revisar en Railway que no corte
      las conexiones largas (`/transport/plan/live/stream` y `/transport/point/stream`; el servidor manda
      una señal de vida cada 25 s). Con dos servidores, cada uno abre una conexión más a Postgres para
      escuchar (`LISTEN eve_transport`), fuera del grupo de conexiones.
- [ ] **Transporte en modo cliente** (`CLIENT_MODE`): ahora sale para el cliente; adentro solo se
      esconde «Distancia al puesto» (calcula con Google).
- [ ] **Transporte, antes del día de elecciones:** el Super Admin crea los puntos de la ciudad; el admin
      pone el día de elecciones (con él vencen las cuentas de los puntos a medianoche) y prueba con los
      encargados el modo práctica (lo que anotan antes del día no cuenta).

- [ ] **«Mi libreta» del Visor** (noviembre 2026): al arrancar, cada campaña crea sola sus tablas
      nuevas (`notebook_notes`, `meetings`, `meeting_attendees`, `meeting_guests`, `meeting_photos`), vacías.
      Las fotos de las reuniones van al mismo bucket en `c<campaña>/libreta/reunion-<id>/` (y su miniatura
      en `c<campaña>/miniaturas/libreta/…`); no hay que configurar nada. Revisar en el servidor montado:
      entrar como Visor → «Mi libreta» (debajo de Inicio), anotar sobre alguien, crear una reunión y pasar
      lista desde el celular; con el Admin, la opción no sale y el servidor responde «no permitido».
      Las tablas entran solas en los respaldos (son de la campaña).

- [ ] **«Libreta del Visor» del Admin** (9–10 nov 2026, ADR 0007): al arrancar, cada campaña crea sola
      la tabla `notebook_note_access`; desde el 10 nov la sincronización le quita la columna `seenAt` (vacía,
      ya no se usa) y le agrega `sessionId`. No hay que configurar nada. Revisar en el servidor montado:
      con el Admin, Campo › «Libreta del Visor»: las reuniones del Visor con sus filtros (solo mirar) y de
      las notas solo el número; «Ver las notas» pide el código de seguridad de la campaña (el de los
      borrados) y quedan abiertas en ese equipo (al recargar siguen; al cerrar sesión y volver a entrar
      se pide otra vez). En la ficha de alguien que llegó a una reunión con fotos, «📷 Fotos» trae
      «Reuniones a las que fue». Con el Visor, nada de esto se ve. Los 5 códigos malos usan la tabla de
      intentos de entrar (`public.login_attempts`, llave `libreta-notas:…`); en Credenciales no salen
      como usuario en pausa.

- [ ] **Contactos del Visor y «Del Visor»** (10 nov 2026, ADR 0009): al arrancar, cada campaña crea sola
      la tabla `notebook_contacts` (vacía). Las fotos van al mismo bucket, en
      `c<campaña>/libreta/contacto-<id>/` (y su miniatura en `c<campaña>/miniaturas/libreta/…`); no hay que
      configurar nada. Revisar en el servidor montado:
      - con el Visor, «Mi libreta» › Contactos: guardar uno con foto, marcar varios y «Mandar al admin» con
        un líder;
      - con el Admin, Validación › «Del Visor»: agregar uno y no agregar otro;
      - el Visor ve cómo quedó cada uno.
      Los de fuera que ya había en reuniones pasan a Contactos la primera vez que el Visor abre la pestaña.

- [ ] **Rastro de afiliados eliminados** (10 nov 2026, ADR 0008): al arrancar, cada campaña crea sola
      la tabla `affiliate_removals` (vacía; se llena desde ese día con lo que se elimine). No hay que
      configurar nada. Revisar en el servidor montado: eliminar un afiliado de prueba desde su ficha con un
      motivo; que un coordinador con Digitar lo vuelva a digitar (él no ve ningún aviso) y que su verificador
      vea «Ya se eliminó como afiliado…»; con un digitador en modo directo, que le salga al Admin
      Validación › «Volvieron a entrar». La tabla entra sola en los respaldos y «Borrar TODO» la vacía.

- [ ] **Índice de afiliados por cédula** (noviembre 2026): al arrancar, cada servidor arma en cada
      campaña el índice `affiliates_cedula_order` (para ordenar Organización › Afiliados por cédula
      como número). Se arma sin frenar a nadie (CONCURRENTLY) y una sola vez; en los registros sale
      «Índice de afiliados por cédula listo en la campaña N». Con campañas de cientos de miles puede
      tardar unos segundos la primera vez. Si no sale, ordenar por cédula funciona igual, solo más lento.

- [ ] **«Cubierto» de cada campaña** (18 nov 2026, punto 55): al arrancar, el servidor pasa una sola vez lo
      que estaba marcado como cubierto en la tabla de puestos (que es de toda la plataforma) a cada campaña que
      tiene afiliados en ese puesto, y lo apaga en la tabla de puestos. En los registros sale la línea «Cubierto» pasó
      a cada campaña: N puestos marcados…; después ya no hace nada. Revisar en el servidor montado: el Mapa de
      planeación de cada campaña muestra sus cubiertos de antes; marcar uno en una campaña no lo cambia en otra.
      La columna `covered` de la tabla de puestos queda sin usar (se puede quitar más adelante).

- [ ] **Índice de las últimas fotos** (18 nov 2026, punto 56): igual que el de arriba, al arrancar cada
      servidor arma en cada campaña `affiliates_uploaded_at` (la hora de subida de la foto, solo de los
      que ya tienen foto), para «Actividad en vivo» del Mapa de planeación. Sin frenar a nadie y una sola
      vez; en los registros sale «Índice de las últimas fotos listo en la campaña N». Si no sale, el
      panel funciona igual, solo más lento para el Admin, el supervisor y el visor. Revisar en el
      servidor montado: el Mapa de planeación abre, «Actividad en vivo» muestra las últimas fotos y los
      números de arriba (Ubicados, Sin censo, Sin coords) son los mismos que antes de subirlo.

- [ ] **Índice del historial de llamadas** (19 nov 2026, punto 58): igual, al arrancar arma en cada campaña
      `call_logs_called_at` (las llamadas por fecha), para que Llamadas abra por páginas con las más nuevas
      arriba. En los registros sale «Índice del historial de llamadas listo en la campaña N». Si no sale,
      Llamadas funciona igual, más lento con cientos de miles de llamadas.

- [ ] **Excel grandes de a partes** (19 nov 2026, punto 58): el Excel de afiliados del Mapa, el de la
      Verificación y el de Llamadas salen del servidor mientras se leen, comprimidos y sin un tamaño fijo
      de antemano (el navegador no muestra el porcentaje de la descarga; la pantalla dice «Preparando el
      Excel…»). Revisar en el servidor montado, con una campaña grande: que el Excel de afiliados del Mapa
      baje completo (las mismas filas que afiliados) y se abra en Excel y en Google Sheets, y que mientras
      baja la app siga respondiendo a los demás. Si Railway corta descargas largas, avisar: la de 287 mil
      afiliados tardó 6–9 s en local; con un celular lento puede tardar más, pero el servidor no espera
      (manda a medida que el teléfono recibe). Hasta 3 de estos Excel se arman a la vez; el cuarto espera.

- [ ] **Credenciales de a partes** (19 nov 2026, punto 58): generar, restablecer y crear cuentas de staff
      van de a 100 por pedido, con el avance en pantalla; el servidor cifra 2 claves a la vez (para todo el
      servidor) y deja libres los demás hilos para las entradas. 2.500 líderes tardaron 1 min 30 s–1 min
      40 s en local, sin que nadie esperara al entrar. Si el servidor montado tiene más procesadores, se
      puede subir con las variables `BULK_HASH_AT_ONCE=3` (o 4) y `UV_THREADPOOL_SIZE=8` (las dos juntas:
      la segunda da más hilos; no es una clave). Un pedido con más de 500 cuentas se rechaza con «Recarga
      la página»: si queda abierta una versión vieja de la app, al recargar ya manda de a partes.

- [ ] **Entradas de a 32 a la vez** (29 nov 2026, hallazgo de seguridad n.º 66): el servidor revisa como mucho 32
      entradas a la vez y las demás esperan en fila (con un usuario que no existe se espera lo de una revisión, sin
      hacerla). Con 600 intentos falsos a la vez, entrar con la clave buena tarda ~1,4 s (antes 11 s). Si el servidor
      montado tiene más procesadores, se puede subir con `LOGIN_AT_ONCE` (no es una clave); mirar en el vigía la
      memoria y el procesador si se cambia.

- [ ] **Cambiar todas las claves de Railway** por el incidente de seguridad de
      Railway (21 de octubre de 2026): `JWT_SECRET` (todos vuelven a entrar),
      la contraseña de la base (`DATABASE_URL`), las claves de Amazon
      (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`: crear una nueva en IAM,
      ponerla en Railway, y después desactivar la vieja),
      `SUPERADMIN_PASSWORD` y `GOOGLE_MAPS_API_KEY`.
- [x] **Verificación en dos pasos del Super Admin** (obligatoria desde
      octubre 2026; ver `backend-eve/src/auth/two-factor.service.ts`).
      **Activa** (lo confirmó el usuario el 14 nov 2026). Lo de abajo queda
      como referencia (no cambiar `SUPERADMIN_2FA_KEY`; los 10 códigos de
      respaldo, guardados fuera del celular):
      - **Antes de subir:** crear en Railway la variable `SUPERADMIN_2FA_KEY`,
        un texto largo al azar (como `JWT_SECRET`). Es la llave con la que se
        guarda cifrada la clave de la app de autenticación. Si no está, el
        servidor usa una de desarrollo y lo avisa en los registros. **No
        cambiarla después:** si cambia, el código de la app deja de servir
        (se entra con un código de respaldo y se cambia de celular).
        Con la misma llave se guardan cifradas las contraseñas de los
        **ayudantes de los coordinadores** (para que el coordinador y el admin
        las vean): si cambia, salen como «(dale «Nueva contraseña»)» y hay que
        darles una nueva desde la ventana «Ayudantes»; sus ayudantes siguen
        entrando con la de antes hasta que se cambie.
      - **La primera vez que entres después de subirlo**, con el celular a la
        mano: la app pide activarla (QR y primer código) y muestra 10 códigos
        de respaldo. Guárdalos fuera del celular. Las sesiones del Super Admin
        de antes, y las de soporte en las campañas, se cierran solas.
      - **Si se pierde el celular y los códigos:** en Railway poner
        `SUPERADMIN_2FA_RESET` con cualquier texto (ej. la fecha), reiniciar,
        y entrar enseguida a activarla otra vez: mientras no esté activa,
        quien sepa la contraseña podría activarla con su celular. Se aplica
        una sola vez por valor (no se vuelve a apagar en cada reinicio), pero
        conviene quitar la variable después.
      - **QA contra el servidor real:** poner en `qa/.env.qa` la clave de la
        app (`QA_SUPERADMIN_2FA`, la de «Escribe la clave a mano»). Solo en ese
        archivo, nunca en el chat.
- [ ] **Recuperar cuentas eliminadas** (punto 49, 17 nov 2026; ver ADR 0013).
      - La tabla nueva `removed_users` en cada `campaign_N` la crea el servidor
        solo al arrancar (vacía). Revisar en los registros que arranque sin
        errores: desde ahora, al crear un usuario se revisa también esa tabla en
        todas las campañas.
      - Las cuentas que se eliminaron **antes** de montar esto no se pueden
        recuperar (ya no existen): solo las que se eliminen desde ahora.
      - Probar en el servidor real: crear un pedagogo de prueba, asignarle un
        coordinador, eliminarlo, verlo en Credenciales › «Eliminados»,
        recuperarlo y entrar con la contraseña nueva; después eliminarlo otra vez.
      - Entra solo en los respaldos (es de la campaña); no hay que configurar nada.
- [ ] **Verificación en dos pasos del Admin de campaña** (punto 48,
      noviembre 2026; ver `backend-eve/src/auth/admin-two-factor.service.ts`).
      - La tabla nueva `admin_two_factor` en cada `campaign_N` y la columna
        `adminTwoFactor` de `public.campaigns` las crea el servidor solo al
        arrancar. Revisar en los registros que arranque sin errores.
      - **Tabla que sobra:** el primer montaje del 17 nov creó también
        `trusted_devices` en cada `campaign_N` («No pedirlo en este equipo por
        30 días», que se quitó ese mismo día). Ya no se usa y el servidor no la
        borra sola. Se puede dejar (está vacía o casi) o borrar con calma:
        `DROP TABLE IF EXISTS campaign_N.trusted_devices;` en cada campaña.
      - Las campañas que ya existen quedan **apagadas**; las nuevas nacen
        **prendidas**. El Super Admin la prende en cada una desde Campañas.
        Antes de prenderla, avisarle al Admin que tenga el celular a mano: la
        próxima vez que entre, sin activarla no entra.
      - La clave de la app de cada Admin también se guarda cifrada con
        `SUPERADMIN_2FA_KEY`. **No cambiarla:** si cambia, los Admins entran con
        un código de respaldo y cambian de celular, o el Super Admin se la
        quita («Quitársela») y la activan otra vez.
- [ ] **Dónde tienes tu sesión abierta** (noviembre 2026; ver
      `backend-eve/src/auth/login-sessions.service.ts`). La tabla
      `public.login_sessions` la crea el servidor solo al arrancar. Al subir:
      - Las sesiones que ya estaban abiertas no salen en la lista ni se pueden
        cerrar desde ella; se vencen solas en 8 horas. Mejor subir de noche, o
        pedirle al admin, al supervisor y al visor que vuelvan a entrar.
      - Probar en el servidor real: entrar como admin en el computador y en el
        celular (también con la app instalada), ver los dos en la lista con el
        equipo bien escrito, cerrar el del celular y ver el aviso en él.
      - Con dos servidores funciona igual (la lista vive en la base). No usa la
        IP: un intermediario (Cloudflare) no lo afecta.
      - Cambiar `SUPERADMIN_PASSWORD` en Railway no cierra las sesiones del
        Super Admin: para eso, «Cerrar las otras» en Seguridad.
- [ ] **Dos servidores (réplicas) para la temporada electoral**, o antes si se
      nota lento. Un servidor aguanta ~140 consultas por segundo del panel del
      líder (medido con 100 mil afiliados); 2.000 líderes con el panel
      abierto, que se refresca cada 15 s, son ~133 por segundo. Con 2 hay el
      doble, y si uno se cae el otro sigue. Se sube en Railway, en la
      configuración del servicio (Replicas = 2). Cuesta más o menos el doble
      del servidor. La app ya está lista para eso (octubre 2026):
      - la lista de campañas se repasa sola cada 10 s y al no encontrar una
        (una campaña creada en un servidor se usa enseguida en el otro; una
        suspendida queda afuera en el otro a más tardar en ~10 s);
      - los respaldos subidos desde el computador van al bucket (`subidos/`),
        no al disco de un servidor;
      - el avance de la importación del censo y las corridas de ubicar
        direcciones (Transporte, Pedagogía) se anotan en la base
        (`public.platform_jobs`): cualquiera las ve y no arrancan dos a la
        vez; si un servidor se cae a mitad, a los 5 minutos se puede volver a
        arrancar;
      - Barrios y el respaldo de cada noche ya estaban preparados.
- [ ] **Con 2 servidores, poner `TENANT_POOL_MAX` = 25** (variable en Railway,
      sin tocar código). Cada servidor abre hasta 60 conexiones generales más
      `TENANT_POOL_MAX` (hoy 40) por cada campaña que esté trabajando en ese
      momento; las quietas se cierran solas. Con 1 servidor y 40 caben ~11
      campañas trabajando a la vez en 500 conexiones; con 2 servidores y 40,
      solo ~5; con 2 y 25, ~8. Revisar el máximo real de la base (en el
      servicio de Postgres: `SHOW max_connections;`). No bajarlo de más:
      con 15, el panel del líder respondió un 20 % más lento.
- [ ] **Potencia para la campaña real** (medido con la jornada simulada,
      `qa/escala/jornada.mjs`, octubre 2026: 250 mil afiliados, 3.000
      líderes, 300 coordinadores, y hasta 1.500 personas trabajando a la vez):
      - **Servidor de EVE: mínimo 2 vCPU y 2 GB** en Railway (Settings →
        Replica Limits). Con 1 GB no alcanza: en la ronda más pesada el
        servidor llegó a ~950 MB, y armar los datos de Informes con 250 mil
        afiliados pide de golpe unos 60 MB más. Para pruebas puede quedarse
        en 1 vCPU / 1 GB.
      - **La base (servicio de Postgres) es la que más trabaja:** en la
        ronda «fuerte» (~750 personas) usó 3,5 de 4 núcleos. Darle por lo
        menos 4 vCPU y 4 GB en la temporada fuerte.
      - **Conexiones:** cada servidor puede abrir hasta 60 generales más
        `TENANT_POOL_MAX` (40) por campaña trabajando. Si `SHOW
        max_connections;` da 100 (lo que trae Postgres si no se toca), con
        una sola campaña y un servidor apenas cabe (en la prueba se usaron
        hasta 58 a la vez); con dos campañas activas o dos servidores ya no.
        Subirlo a 300–500 en el servicio de Postgres, o bajar
        `TENANT_POOL_MAX` como dice el punto de arriba.
        - [x] **Revisado el 1 de noviembre de 2026:** en Railway
          `max_connections` da **500**. Alcanza: con un servidor caben ~11
          campañas trabajando a la vez; con dos servidores, ~5 (o ~8 con
          `TENANT_POOL_MAX` = 25).
        - [ ] **Volver a verificarlo** (servicio de Postgres, pestaña
          Database/Data: `SHOW max_connections;`) antes de la temporada
          fuerte, y siempre que se cambie el plan de Railway, se cree una
          base nueva o se restaure la base en otro servicio: una base nueva
          puede venir con 100.
      - **Tareas pesadas del admin en plena jornada** (ronda mezclada,
        `qa/escala/pesadas.mjs`, noviembre 2026, con ~750 personas
        trabajando y 287 mil afiliados): un Excel de 20.000 afiliados entró
        en 3,8 s; 500 fotos en bloque, 5 s; cruzar todos con el censo, 18 s;
        exportar 3 a la vez, 7 s; «Hacer respaldo ahora» (todas las
        campañas, 20 MB), 10 s. Ninguna dio error y a los demás no se les
        cayó nada: lo más lento de su día a día subió a ~0,3 s menos de un
        minuto y volvió a lo normal. El servidor llegó a ~920 MB (cabe en
        los 2 GB de arriba).
      - Informes y Gráficas muestran lo armado hasta hace 2 minutos (en plena
        jornada los datos cambian cada segundo y rearmarlos cada vez tumbaba
        la base). Si lo armado tiene entre 2 y 15 minutos, sale enseguida y
        lo nuevo se arma por detrás para quien entre después (nadie espera);
        más viejo, se espera a lo de ese momento. Exportar siempre baja lo de
        ese momento. La lista
        «Coordinadores» del admin muestra las alertas de datos raros de hasta
        hace 1 minuto.
- [x] **Prueba de carga en Railway** (hecha del 6 al 7 dic 2026; punto 88). Al final no fue en un ambiente aparte sino
      en producción, sobre la campaña inventada «CARGA PRUEBA» (decisión del usuario: nadie usaba EVE ese mes), con el
      servicio «carga» (`qa/carga/`, k6) y el servidor y la base en 2 vCPU / 4 GB. Pasaron jornada (300 personas), pico
      (1.000) y aguante (8 h); el quiebre aguantó bien hasta 2.400 personas a la vez, sin fallas; 274.718 fotos subidas
      sin fallas. Los números y las recomendaciones, en `docs/contexto.md` punto 88; lo que queda por hacer, en
      «Servidores y base de datos (Railway)» y en «Fotos».
- [ ] **Menú nuevo, la foto al verificar y el historial con descargas** (5 nov 2026; no
      cambia tablas). Después de montar, con una campaña de prueba:
      - Super Admin › **Verificación**: salen las tarjetas de las verificaciones
        que van; «+ Nueva verificación» prende una; «Integrar lo verificado»
        abre Integrar ya escogido. En Integrar queda una sola línea.
      - Admin: **Digitadores** es una opción del menú (con su número) y
        «Verificar «X»» sale en Validación mientras se verifica. Los enlaces
        guardados a `#/cargas/digitadores` siguen llevando a Digitadores.
      - Devolver por **«La foto»**: en «Por corregir» de la campaña de origen,
        «Cambiar la foto» sube la nueva (usa el mismo bucket de fotos) y solo
        así deja mandarla otra vez.
      - **Historial** y **⬇ Descargar** en la actividad de un coordinador y de un
        digitador: medir cuánto tarda el Excel con el coordinador que más ha
        digitado (se arma por partes de 10.000) y abrir el PDF.
- [ ] **Verificar lo de los coordinadores con la tabla de otra campaña** (6 nov 2026; ver
      `backend-eve/src/digitizers/coordinator-digit.service.ts`). Al arrancar se crea sola la
      columna `verifierFixes` en `digitizer_drafts` de cada campaña (cómo estaba lo que corrigió el
      verificador, para «Deshacer»). Después de montar, con una campaña de prueba, en Digitadores ›
      Verificar › «Tabla»: corregir un dato en la celda y «Deshacer»; marcar varios sin alerta y
      «✓ Correctos»; «Ver los N» en un celular repetido; que la miniatura de la foto de registro salga
      (se pide aparte, de a 100 filas). Con el Admin, que la tabla no se salga por el costado.
- [ ] **Verificar otra campaña en equipo** (noviembre 2026; ver
      `backend-eve/src/campaign-verify/verify-rules.ts`, «En equipo»). Al
      arrancar se crean solas `public.campaign_verify_team` (quiénes
      verifican) y `public.campaign_verify_holds` (el paquete de cada uno), y
      las columnas `mode` e `idleDays` en `campaign_verify_setups` y
      `reviewAskedAt`, `reviewNote`, `reviewWas` en `campaign_verify_records`.
      Las verificaciones que ya estaban prendidas quedan en «Solo» con el
      equipo vacío: siguen recibiendo trabajo los que tenían coordinadores
      asignados (ahora «coordinadores fijos»); para repartir entre varios, el
      admin de la campaña destino marca su equipo. Después de montar, con una
      campaña de prueba:
      - Admin de la destino › Validación › «Verificar «X»»: marcar
        a dos verificadores; cada uno, en «Verificar», recibe un paquete
        distinto.
      - Integrar toda la campaña: sale la pantalla con los pasos y, al
        terminar, el resumen. Corre como trabajo del servidor (en
        `public.platform_jobs`, clave `integrate:<id de la destino>`): con
        dos servidores, cualquiera la ve y no arrancan dos a la vez en la
        misma destino. Si un servidor se reinicia a mitad, no entra nada y a
        los 5 minutos se puede volver a intentar.
      - Admin de la de origen › «Verificación» (antes «Por corregir»;
        `#/por-corregir` sigue llevando ahí): Resumen, No entraron (pedir
        revisión), Entraron y los Excel.
      Medido con 288 mil personas: apartar un paquete ~1 s (una vez cada
      ~200 decisiones), abrir el paquete o una ficha unos milisegundos, el
      resumen ~1 s.
- [ ] **Verificar una campaña antes de integrarla** (noviembre 2026; ver
      `backend-eve/src/campaign-verify/verify-rules.ts`). Al arrancar se crean
      solas sus tablas: `public.campaign_verify_setups` y
      `public.campaign_verify_assignments` (qué se verifica y quién verifica a
      quién) y `campaign_verify_records` en cada campaña (lo decidido de cada
      persona). Después de montar, con una campaña de prueba:
      - En Super Admin › Integrar, prender «Verificar antes de integrar» y
        asignar un verificador (digitador con «Verificar» de la campaña
        destino) a un coordinador de la de origen.
      - Como ese digitador, en «Verificar» escoger la campaña y decidir unos
        cuantos (✓, ✗, devolver uno por la cédula).
      - Como admin de la campaña de origen, en «Por corregir», corregir la
        cédula devuelta: debe volver al verificador marcado «Corregido».
      - Integrar: solo debe entrar lo aprobado.
      Medido con 270 mil personas en la campaña de origen: la lista del
      verificador ~0,01 s; el avance del Super Admin ~1,3 s; integrar suma
      ~0,8 s para saber qué está aprobado.
- [ ] **Modo discreto** (11 nov 2026; punto 41 del contexto y ADR 0011). Al
      arrancar se crean solas las columnas `discreet` y `discreetName` en
      `public.campaigns` (apagado en todas) y la tabla `public.platform_settings`.
      Al montar:
      - **Ya cambia para todas las campañas**: la entrada y el título salen
        neutros un momento la primera vez y luego dicen EVE; los mensajes dicen
        «la app» o «la campaña» en vez de «EVE».
      - **El dominio neutro** (cuando el usuario lo compre):
        1. Conectarlo donde están publicadas las pantallas, como dominio propio,
           con sus registros DNS y el certificado https.
        2. Ponerlo en Super Admin › Campañas › «Dirección neutra». No hay que
           tocar `CORS_ORIGIN`: el servidor lo deja llamar solo (https, con o
           sin www.).
        3. Abrir la app desde ahí en una ventana privada: la entrada dice
           «Ingresa» con el ícono sin letras, y la pestaña, «Ingresar».
      - **Probar con una campaña de prueba discreta**:
        - instalar la app en un Android y en un iPhone desde la dirección
          neutra, con «Registro» y con un nombre propio. El nombre propio en
          Android lo arma el servidor (`/look/manifest.webmanifest`): revisar
          que el ícono quede con ese nombre;
        - que el aviso de transporte al celular salga con el ícono sin letras.
      - Si se quiere tapar también la dirección del servidor de datos (solo se
        ve con las herramientas del navegador), darle un dominio propio y
        cambiar `VITE_API_URL`.
- [ ] **Modo discreto en toda la app** (20 nov 2026; punto 61 del contexto y
      ADR 0015). Al arrancar se crean solas las columnas `discreet` y
      `discreetName` en `public.platform_settings`. La primera vez: si alguna
      campaña tenía el modo discreto de antes, queda **prendido para toda la
      app** (también para los Admin), con el primer nombre propio que tuviera;
      si ninguna, apagado. El servidor lo anota en el registro («había campañas
      discretas, quedó prendido en toda la app»). Al montar:
      - Revisar en Super Admin › Campañas › «Modo discreto en toda la app» que
        quedó como se quiere, y el nombre.
      - Con el modo prendido, abrir el link de siempre en una ventana privada y
        en un celular donde nunca se entró: sale neutro desde el primer instante.
      - Los Admin que ya tenían la verificación en dos pasos siguen viendo
        «EVE» en su app de autenticación: si molesta, que usen «Cambiar de
        celular» en Seguridad de tu cuenta con el modo prendido.
      - Avisar a quien ya instaló la app con el nombre EVE que la quite y la
        instale de nuevo.
- [ ] **Ícono del modo discreto y «sin nada»** (20 nov 2026; puntos 62 y 63
      del contexto, ADR 0015). Al arrancar se crean solas la tabla
      `public.platform_icons` y las columnas `discreetBare`, `discreetIconId`,
      `discreetIconColor`, `discreetIconVersion` y `discreetIconBase` en
      `public.platform_settings` (sin ícono propio y sin «sin nada»). Al montar:
      - Escoger el ícono en Super Admin › Campañas › «Modo discreto › Cambiar» y
        abrir la entrada en una ventana privada: la pestaña y la entrada con él.
      - Instalar la app en un Android y en un iPhone con el ícono propio:
        revisar que el ícono quede bien (el de Android a sangre, el del iPhone
        con las esquinas que pone el iPhone).
      - Si el servidor de datos va detrás de un proxy, revisar que el aviso al
        celular del encargado de punto salga con el ícono: usa la dirección
        pública que vio el servidor al guardar el ícono (`discreetIconBase`).
        Si sale el de siempre, volver a guardar el ícono desde la dirección
        pública.
- [ ] **Los líderes solo ven nombre y cédula** (11 nov 2026; punto 42 del
      contexto). Al montar, se crea sola la columna `leadersOnlyNameAndCedula`
      en `system_settings` de cada campaña, **apagada**: los líderes siguen
      viendo a sus afiliados como siempre hasta que el Admin la prenda en
      Configuración › «Los líderes solo ven nombre y cédula». Para probarlo en
      una campaña de prueba: prenderlo y entrar como líder desde un celular (y
      como un coordinador que también es líder, con «Ver como: Líder»): cada
      afiliado sale solo con nombre y cédula, y el volante se sube igual.
- [ ] **Historial de visitas de los Pedagogos** (11 nov 2026; punto 40 del
      contexto). Al montar, se crea sola la columna `pedagogosSeeHistory` en
      `system_settings` de cada campaña, **apagada**: desde ese momento los
      Pedagogos de Líderes dejan de ver las visitas anteriores (lo pidió el
      usuario). Si en alguna campaña sí las necesitan, el Admin lo prende en
      Configuración › «Los Pedagogos ven el historial de visitas».
- [ ] **Movimientos de cada campaña** (10 nov 2026; ver ADR 0010 y
      `backend-eve/src/movements/`). Al arrancar se crean solas cuatro tablas
      en `public`: `campaign_movements`, `campaign_day_activity`,
      `campaign_day_totals` y `campaign_movement_starts`. Después de montar:
      - El primer arranque anota en cada campaña desde cuándo se registra (la
        hora de ese arranque). Todo servidor que corra tiene que llevar este
        código: lo que entre por uno viejo después de esa hora no queda ni
        anotado ni reconstruido.
      - A los 3 minutos (y después cada hora; con dos servidores lo hace uno
        solo) se reconstruye lo de antes con la fecha de registro y se mide el
        total del día. Revisar en Super Admin › Movimientos que una campaña con
        datos muestre su historia marcada «reconstruido» y la curva.
      - Subir un Excel y borrar algo en una campaña de prueba: deben salir en
        el día de hoy con el archivo, quién y el motivo.
      - `MOVEMENTS_AUTO=false` apaga la vuelta de cada hora (solo para
        pruebas).
- [ ] **Historial de lo delicado** (14 nov 2026; ver ADR 0012 y
      `backend-eve/src/sensitive-log/`). Al arrancar se crean solas dos
      tablas en `public` (`sensitive_log` y `sensitive_alert_seen`), y cada
      campaña gana la columna `bigDownloadAlert` en `system_settings` (1.000
      por defecto). No hay nada de antes: empieza vacío el día que se monta.
      Después de montar:
      - Con una cuenta de Supervisor o Visor, descargar un informe en Excel y
        en PDF: el Admin lo debe ver en Administración › Historial con
        cuántas filas, las columnas y el equipo.
      - Una descarga de más de 1.000 personas con celular: el aviso en el
        Inicio del Admin; «Entendido» lo quita.
      - Entrar como soporte desde el Super Admin y cambiar algo: el Admin no
        lo ve; el Super Admin sí, en Seguridad › Historial de las campañas.
      - Todos los servidores tienen que llevar este código: lo que se haga por
        uno viejo no queda anotado.
      - Cada hora se borra lo de campañas eliminadas hace más de un año (con
        dos servidores lo hace uno solo). Nada que configurar.
      - Si alguna vez la QA de solo mirar se corre contra el servidor real,
        sus descargas quedan anotadas en el historial de la campaña de prueba
        (y pueden sacar el aviso de descargas grandes): es lo esperado.
- [ ] **El coordinador ve y maneja lo de sus ayudantes** (punto 39 de
      `docs/contexto.md`). Al arrancar, cada campaña gana tres columnas en
      `digitizer_drafts` (`correctedBy`, `correctedByName`,
      `correctedByRole`: quién corrigió lo devuelto). Después de montar:
      - Con un coordinador real que tenga ayudantes, abrir Digitar: «Tus
        líderes» y «Tus ayudantes» deben cargar rápido aunque tenga miles de
        registros (se busca por `fromCoordinator`, que tiene índice).
      - Lo corregido antes de montar dice solo «Corregido» en el verificador:
        no se sabe quién lo corrigió.
- [ ] **Seguridad, hallazgos n.º 13 y 14** (`docs/seguridad/hallazgos.md`).
      Sin variables nuevas. Después de montar:
      - Abrir en el navegador, sin entrar, la dirección del servidor con
        `/uploads/census/censo.dbf` al final: debe decir que no existe (404) y
        no bajar nada. Antes se bajaba el censo completo.
      - En Railway → Deploy Logs, los errores internos salen en una sola línea
        («ERROR [ExceptionsHandler] GET /ruta · QueryFailedError: … (Postgres
        …)») con dónde pasó debajo, sin `query:`, `parameters:` ni `detail:`.
        Si alguna vez aparece una línea con cédulas, celulares o direcciones,
        avisar: es este mismo hueco por otro camino.
      - Los registros viejos de Railway (de antes de este cambio) pueden tener
        datos de personas de errores pasados: revisar cuánto tiempo los guarda
        Railway y si hay algún servicio de registros conectado.

- [ ] **Seguridad, hallazgo n.º 19: archivos que se suben** (`docs/seguridad/hallazgos.md`).
      Sin variables nuevas. Las cargas de Excel (afiliados, líderes,
      coordinadores, llamadas, cruce externo, «Eliminar afiliados marcados»,
      registros extra del censo) se reciben en un temporal en el disco
      (`/tmp/eve-cargas`), con tope de 500 MB; el de «Digitar sin internet», 10 MB.
      Al montar:
      - Que el disco del servicio en Railway tenga espacio para varias cargas a
        la vez (cada una hasta 500 MB; se borran al terminar y las que queden de
        un reinicio, en la primera carga después).
      - Cuánta memoria tiene el servicio y si Railway corta las peticiones
        grandes antes de 500 MB (si las corta antes, ese pasa a ser el tope y la
        pantalla debería decirlo).
      - Subir un Excel de prueba de más de 500 MB: la pantalla avisa «El archivo
        pesa más de 500 MB…» sin subirlo; y uno normal entra como siempre.

- [ ] **Seguridad, área 9 (servidor y montaje)** (`docs/seguridad/hallazgos.md`, n.º 26 y punto 53).
      - `JWT_SECRET` y `SUPERADMIN_2FA_KEY` en Railway: que existan, largas (32 o más caracteres) y al azar. **Desde
        el arreglo del n.º 26, sin cualquiera de las dos el servidor no arranca** y lo dice en Deploy Logs («Falta
        JWT_SECRET…»): ponerlas antes de desplegar. Si alguna es corta, solo avisa: cambiar `JWT_SECRET` por una larga
        (todos vuelven a entrar); `SUPERADMIN_2FA_KEY` no se cambia sin leer su punto de arriba.
      - Después de desplegar, un soporte del Super Admin que esté abierto pide entrar otra vez (el pase de soporte
        ahora lleva su sesión).
      - Que **no** existan en Railway `GOOGLE_GEOCODING_URL` ni `GOOGLE_ROUTES_URL` (solo son para probar con un
        Google de mentira: mandarían las direcciones a otra parte).
      - `DATABASE_URL` por la dirección privada de Railway (`…railway.internal`): con la pública, la conexión no revisa
        el certificado de la base.
      - En Vercel, los encabezados de las pantallas (n.º 60): ya van en `frontend-eve/vercel.json` (que otro sitio no
        pueda meter EVE en un marco, `X-Content-Type-Options: nosniff`, `Referrer-Policy` y `Permissions-Policy`:
        cámara y ubicación solo para EVE, sin micrófono). Después de desplegar, revisar que el sitio los mande: en el
        navegador, Herramientas de desarrollo › Red › la página › Encabezados de respuesta (`X-Frame-Options:
        SAMEORIGIN` y `Content-Security-Policy: frame-ancestors 'self'`). Si no salen, revisar que el proyecto de
        Vercel tenga como raíz `frontend-eve/` (Settings › Build and Deployment › Root Directory): ahí lee el archivo.
        Revisar también que abran bien la cámara (fotos) y la ubicación (el mapa del pedagogo).
      - `synchronize: true`: antes de cada despliegue con datos reales, revisar que ningún cambio de entidades quite o
        renombre una columna (se borraría con sus datos); mejor pasar a migraciones antes de los datos reales.
      - La lista de variables del contexto (§5) no tiene todas: `ACCOUNT_ACTIVE`, `BULK_HASH_AT_ONCE`,
        `SUPERADMIN_2FA_KEY`, `SUPERADMIN_2FA_RESET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`,
        `MOVEMENTS_AUTO`, `WALK_NIGHTLY`, `LEGACY_PHOTO_CLEANUP`, `NOMINATIM_CONTACT`, `GOOGLE_ROUTES_PER_MINUTE`.

## Cuentas y entrada (tanda 1 de la fase 4 de seguridad, hallazgos n.º 28 a 33, noviembre 2026)

- [ ] Al subirlo nadie tiene que volver a entrar: los pases de hoy ya llevan el número de su cuenta y su sesión.
- [ ] Las pausas por intentos fallidos que estén corriendo en ese momento se reinician (los contadores tienen llaves
      nuevas): quien estaba en espera puede volver a intentar enseguida.
- [ ] Si alguna campaña tiene más de un Admin, desde la campaña ya no se pueden eliminar entre ellos: si uno ya no
      debe entrar, el Super Admin le cambia la contraseña (Super Admin › Campañas).

## Avisos al celular (tanda 5 de la fase 4 de seguridad, hallazgos n.º 45 a 47, noviembre 2026)

- [ ] Activar los avisos de Transporte en un Android (Chrome) y en un iPhone (Safari, con la app instalada) y ver que
      llegan: el filtro de destinos ahora es más estricto con cómo viene escrita la dirección del servicio de avisos.
      Si en algún navegador sale «Este navegador no puede recibir los avisos de EVE», avisar.
- [ ] Un equipo que no entra hace más de un mes (sesión vencida y limpiada) deja de recibir avisos: al volver a
      entrar y abrir Transporte se vuelven a activar solos.

## Fotos (tanda 4 de la fase 4 de seguridad, hallazgos n.º 42 y 43, noviembre 2026)

- [ ] Aprobar una foto del volante en Revisión de Fotos y ver que sigue saliendo (ahora se copia a
      `c<campaña>/afiliados/aprobadas/`): el usuario de Amazon del servidor necesita permiso para copiar dentro del
      bucket de fotos (ya lo usa al integrar campañas). Si al aprobar sale «No se pudo guardar la foto aprobada», revisar
      ese permiso.
- [ ] **Revisión de Fotos con 271 mil por revisar** (pruebas de carga, 7 dic 2026). La campaña «CARGA PRUEBA» quedó con
      271.468 fotos de afiliados «por revisar» (y 3.250 de líderes y coordinadores), ~34 GB en el bucket de fotos.
      Medir esa pantalla en computador y en celular (con el procesador 4 veces más lento): que abra, pase de página y
      apruebe sin traerse todo. Después, si se quiere, borrar esas fotos (cuestan ~US$0,80 al mes).
- [ ] **16 fotos guardadas en el repositorio** (`backend-eve/uploads/photos`, 11 MB, vienen del primer commit del
      repositorio nuevo) con cédulas en el nombre del archivo. Revisar si son de personas reales (no se abrieron) y, si
      lo son, sacarlas del repositorio y de su historia, y agregar `uploads/photos/` al `.gitignore` del servidor.

## Fotos (tanda 2 de la sesión B de la pasada 2, hallazgos n.º 103, 104 y 112, diciembre 2026)

- [ ] **Subir la foto de un afiliado y la de un registro** después de montar: ahora se suben a
      `c<campaña>/afiliados/subidas/…` y `c<campaña>/planillas/subidas/…` y el servidor las copia a la foto guardada
      (usa el mismo permiso de copiar dentro del bucket que aprobar fotos e integrar campañas). Si al registrar sale
      «No se pudo guardar la foto» o «La foto no llegó», revisar ese permiso. La miniatura de la lista debe salir igual.
- [ ] **Subidas sueltas:** si una foto sube a Amazon pero no se registra (se cae la señal justo ahí, o alguien usa un
      permiso viejo), queda un archivo en `…/subidas/` que nadie usa. Son pocos y livianos (~150 KB). Si algún día
      pesan, borrar los de más de un día con un trabajo programado (la regla de limpieza del bucket no sirve: va por
      carpeta y cada campaña tiene la suya).

## Fotos de personas de otra campaña (tanda A1, hallazgo n.º 150 de la sesión A, diciembre 2026)

- [ ] **Que ninguna persona tenga guardado el camino de una foto de otra campaña.** La ruta que lo permitía ya no
      está, y desde la tanda A1 esas fotos ya no se muestran ni se borran; pero si alguien la usó antes, el camino
      sigue en la base. En cada campaña `N`, `SELECT count(*) FROM campaign_N.persons WHERE "photoPath" IS NOT NULL AND
      "photoPath" !~ '^cN/'` (con el número de la campaña en lugar de `N`) debe dar 0. Si da más, contarle al usuario
      antes de tocar nada.

## Tandas A2 a A11 de la sesión A (diciembre 2026)

Antes de desplegar en Railway, y en el primer arranque:

- [ ] **Un solo Super Admin (n.º 73).** Al arrancar, el servidor deja en `public.platform_admins` solo la fila del
      usuario de `SUPERADMIN_USERNAME` y borra las demás (en los registros sale solo cuántas). Antes de desplegar,
      `SELECT count(*) FROM public.platform_admins` debe dar 1. Si da más y alguna se usa a propósito, avisar antes.
- [ ] **Cada campaña con su código de seguridad (n.º 74).** Ya no sirve el código de antes que estaba en el
      programa: la campaña que no tenga uno propio recibe uno al azar en el primer arranque. Antes de desplegar,
      `SELECT id, name FROM public.campaigns WHERE "securityCode" IS NULL OR btrim("securityCode") = ''` (solo id y
      nombre, nunca el código). Si sale alguna (por ejemplo la 16 o la 21), después del arranque el Super Admin le
      dice al Admin el código nuevo (Super Admin › Campañas). Nunca pegarlo en el chat.
- [ ] **El dato de red de Railway (n.º 99).** El tope de intentos de entrar por conexión cuenta la pareja «borde de
      Railway y persona» cuando `X-Real-IP` no coincide con el último de `X-Forwarded-For`. Ver en los registros del
      primer día si sale «x-real-ip no coincide»: si sale siempre, contarle al usuario (Railway cambió cómo manda ese
      dato).
- [ ] **El certificado de la base (n.º 98, por validar).** Sin `DATABASE_CA_CERT` el servidor avisa al arrancar «La
      conexión a la base va cifrada sin revisar su certificado». Para que lo revise: el usuario copia a mano el
      certificado del Postgres de Railway (el texto «-----BEGIN CERTIFICATE-----…») en la variable `DATABASE_CA_CERT`
      del servidor (⋮ › Edit, nunca el Raw Editor). Primero ver si `DATABASE_URL` va por la red privada
      (`postgres.railway.internal`): si es así el riesgo es bajo y puede esperar. Probar en una réplica antes: con un
      certificado equivocado el servidor no conecta.
- [ ] **El cupo de Google por campaña (n.º 82).** Cada campaña con Google prendido gasta como mucho su parte del cupo
      del mes (el cupo entre las campañas con Google). La tabla nueva `public.google_campaign_usage` la arma el
      servidor solo. Revisar a fin de mes en Super Admin › Google Maps que ninguna campaña se quedó corta sin razón.
- [ ] **Modo cliente (n.º 90).** En una instalación con `CLIENT_MODE`, el Admin de la campaña ya no usa (ni pidiéndolo
      directo al servidor) Credenciales en bloque, Revisión de fotos, Censo, el recorrido de Transporte ni los
      interruptores de lo que ven los líderes; el soporte sí. Probarlo con una cuenta de Admin antes de entregar.
- [ ] **Barrios por revisar (n.º 85).** Los barrios nuevos de una campaña solo los ven en esa campaña hasta que el
      Super Admin los revise, con tope de 3.000 por revisar por campaña (los que pasen se guardan en la persona pero
      no entran a la lista). Si en los registros sale «ya tiene 3000 barrios por revisar», revisar Super Admin ›
      Barrios.
- [ ] **El censo dañado (n.º 87).** Un Censo.DBF o divipol.DBF con la cabecera alterada ya no se guarda (la pantalla
      dice qué pasó) y no reemplaza al que estaba. Al subir el censo real, ver que entra completo como siempre.
- [ ] **Transporte (n.º 152, 153 y 159).** Un punto puede mandar 30 fotos por minuto y 5 pedidos de carros cada 10
      minutos, y el aviso al celular de los Admin sale como mucho uno cada 2 minutos por punto. El día de elecciones,
      mirar en los registros si algún punto llegó al tope de verdad (no por abuso) y avisar.

## Código y respaldos (tanda 3 de la fase 4 de seguridad, hallazgos n.º 40, 41 y 44, noviembre 2026)

- [ ] Los respaldos «antes de…» ahora se guardan hasta 60 por campaña (antes, 60 entre todas) y 30 días: revisar en
      Amazon (S3, el bucket de respaldos) cuánto ocupan después de la primera semana con campañas reales.

## Datos de más (tanda 2 de la fase 4 de seguridad, hallazgos n.º 34 a 39, noviembre 2026)

- [ ] Con una campaña en modo discreto con nombre propio: instalar la app en un Android (Chrome) y en un iPhone
      (Safari, «Agregar a inicio») y ver que sale con su nombre y su ícono. El archivo para instalarla ahora solo sale
      para una dirección de la app (la de las pantallas o la neutra); si en algún celular no sale, avisar.
- [ ] Lo restaurado antes en la ficha dice «Restaurado por Soporte de EVE» (antes decía el usuario del Super Admin).

## Eliminados al integrar y modo planilla (punto 77, noviembre 2026)

- [ ] Al subirlo, la base le pone a `affiliate_removals` (de cada campaña) la columna `returnedHow`, sola al arrancar.
      Los que volvieron antes salen como «Digitado directo» o «A mano por el Admin».
- [ ] Las campañas que ya tenían el modo planilla prendido siguen en el modo que tenían: si alguna está en «Directo a
      la base» y debe quedar en planilla, que su Admin la pase (no pide código) o el Super Admin lo apague y lo vuelva a
      prender (queda «En planilla»). Revisarlo en Super Admin › Digitadores, que ahora dice en qué modo está cada una.
- [ ] Decirle a cada Admin: al integrar, los que ya se habían eliminado no entran salvo que marquen «Que entre
      igual», y «Volvieron a entrar» ahora es Validación › Afiliados eliminados (siempre en el menú).

## Avisos de los servicios y el vigía (punto 76, noviembre 2026)

Para saber **antes** de que la gente note una falla (el 26 nov 2026 el disco de la base de prueba se llenó y nadie se
enteró hasta que EVE dejó de funcionar). Dos partes: los avisos que ya traen las consolas (una vez, sin código) y el
vigía (`vigia/`, un servicio aparte de EVE; ADR 0019). Hacerlo en el Railway de prueba y repetirlo en el oficial.

**Parte 1: los avisos de cada consola** (cada uno manda un correo; poner el del responsable):

- [ ] **Railway** › Workspace › Settings › **Usage**: «Usage Alerts» o «Spend Limit» con un tope del mes un poco
      por encima de lo previsto (en Hobby, cuidar que el límite no apague los servicios en plena campaña: mejor el
      aviso que el corte). Y en Account › Notifications, los correos de «Deploy crashed / failed».
- [ ] **Amazon** › Billing › **Budgets**: un presupuesto del mes con aviso (ya pedido en el punto 35: aviso en US$10).
- [ ] **Google Cloud** › Billing › **Budgets & alerts**: un presupuesto del mes con avisos al 50, 80 y 100 %; y en APIs
      › Quotas, un tope diario de las consultas de Maps (EVE ya se frena sola con su tope del mes; esto es por si
      acaso).
- [ ] **Vercel** › Settings › Billing › **Spend Management** (en Pro): aviso al acercarse al límite. En Hobby no hay
      gasto: solo los límites del plan (el aviso llega por correo).

**Parte 2: el vigía** (los pasos con detalle en `vigia/README.md`, «Montarlo en Railway»):

- [ ] En el celular, la app **ntfy** suscrita a un tema con un nombre largo al azar (es como una clave).
- [ ] En Postgres, el usuario `vigia` con `pg_monitor` (dos líneas de SQL; la clave, larga y al azar, solo en Railway).
- [ ] Un token **del proyecto** de Railway (Settings › Tokens).
- [ ] Un servicio nuevo del mismo repositorio con Root Directory `vigia`, Watch Paths `/vigia/**`, sin dominio y con
      sus variables: `NTFY_TEMA`, `RAILWAY_TOKEN`, `VIGIA_DATABASE_URL` (por la red interna), `EVE_API_URL` y
      `EVE_WEB_URL`.
- [ ] Revisar Deploy Logs: la primera revisión sale una línea por cosa. **Validar la parte de Railway** (los nombres de
      su API no se pudieron probar desde aquí): que salgan los servicios, la CPU, la memoria y el disco del volumen de
      Postgres, y que las cifras cuadren con Railway › Metrics (el disco de 1 GB). Si sale «✗ Railway: no responde
      (Railway: …)», pasar ese mensaje (no lleva claves) para ajustar `vigia/src/fuentes/railway.mjs`.
- [ ] Ver llegar un aviso: `DISCO_AVISO` = `1`, desplegar, esperar «⚠ Aviso: Disco de Postgres» en el celular; quitar
      la variable. Al otro día, el resumen de las 7 a. m.
- [ ] Una semana corriendo: lo que cuesta (Railway › vigía › Metrics; se espera cerca de US$1 al mes) y que no lleguen
      avisos de más. Si sobran, subir el límite con su variable (`vigia/README.md`, «Las variables»).
- [ ] Si los servicios de EVE en Railway no tienen Watch Paths, cada cambio del vigía los vuelve a desplegar (y al
      revés): ponerles `/backend-eve/**` y lo que corresponda.
- [ ] **El vigía despliega todavía desde la rama** `claude/dreamy-mendel-nnvhaw` (para probar el arreglo del disco).
      Con ese arreglo ya en main (7 dic 2026, punto 90), volverlo a main en Railway › vigia › Settings (la rama de
      donde despliega). El servicio «carga» también despliega de esa rama: no se cambia, se quita (punto 88).
- [ ] **La alarma de CPU del servidor no ve a Node saturado** (pruebas de carga, 7 dic 2026). Node trabaja en un solo
      hilo: aunque esté al tope, Railway muestra ~1 vCPU, lejos del 80 % del límite (y más con el límite en 20). En el
      quiebre, con 2.600 personas, lo diario tardó 3 s y el vigía no avisó nada (sí avisa si la revisión de EVE tarda
      más de 2 s tres veces seguidas). Propuesta, con su «dale»: que EVE diga en su revisión de salud cuánto se atrasa
      su hilo (`perf_hooks.monitorEventLoopDelay`) y el vigía avise si pasa de ~200 ms varias veces seguidas.
- [x] El resumen de las 7 a. m. llega: el 7 dic 2026 «✅ Resumen del día: todo bien», después de 8 h de aguante y las
      fotos de la prueba de carga.

## Del análisis a gran escala (octubre 2026)

Medido con una campaña de 100.000 afiliados, 1.000 líderes y 50
coordinadores. Ya se hizo: Exportar Afiliados usa la tabla compacta de
Informes (antes 31 s y el servidor subía a 1,1 GB; ahora ~7 s y +160 MB).
Quedaron, en orden:

- [x] **Límite de intentos al entrar** (octubre 2026): al 5.º intento fallido
      seguido con un usuario, queda 15 minutos en pausa (ni con la contraseña
      buena entra). Del 3.º avisa cuántos le quedan. Se desbloquea solo a los
      15 minutos, con «Desbloquear» en Credenciales o con «Restablecer»
      (contraseña nueva). La cuenta va en la base (`public.login_attempts`):
      con 2 servidores es una sola. Los usuarios que no existen responden
      igual, para no dejar averiguar cuáles son reales. El Super Admin no
      tiene quién lo desbloquee: espera los 15 minutos.
- [x] **Límite por conexión de internet** (octubre 2026, **activo** desde el
      26 oct con `LOGIN_IP_LIMIT=on`):
      además del límite por usuario, 100 fallos en 15 minutos desde una misma
      conexión, sin importar el usuario, la dejan 15 minutos en pausa (amplio
      por las capacitaciones con muchos aprendiendo a entrar en el mismo
      wifi). Frena al que prueba la misma contraseña fácil con muchos
      usuarios (4 a cada uno). Solo cuentan los fallos; los 15 minutos corren
      desde el primero.
      La IP no se guarda ni se escribe en los registros: queda una marca.
      Cómo se sabe quién es quién (comprobado en Railway, octubre 2026): el
      borde de Railway («mia1») deja `X-Forwarded-For` = "…, la persona, el
      borde" y `X-Real-IP` = la persona. La dirección del borde depende del
      servidor del borde, no de la persona (la primera versión contaba esa:
      el celular con datos y el PC salían iguales). Se cuenta la de justo
      antes del borde, y solo si coincide con `X-Real-IP`; si no cuadra, no
      cuenta para nadie. **Si se pone Cloudflare u otro intermediario delante
      del servidor, hay que revisar esto.**
      Variable `LOGIN_IP_LIMIT` en Railway: sin ella está en `watch` (cuenta
      y escribe en Deploy Logs, pero no bloquea); `on` bloquea; `off` lo
      apaga.
      - [x] Comprobado en Railway (26 oct 2026): el celular con datos y el
            PC con wifi salen con marcas distintas, cada una igual a la
            primera de afuera y a `X-Real-IP`, y la misma marca aunque entren
            por otro borde («mia1» o «yul1»). Para repetirlo: un intento malo
            desde cada uno con usuarios que no existan (prueba1, prueba2) y
            mirar en Deploy Logs «desde la conexión «…»».
      - [x] `LOGIN_IP_LIMIT=on` puesto en Railway (26 oct 2026). Al arrancar,
            Deploy Logs dice «Límite por conexión: activo…»; de ahí en
            adelante solo anota cuando una conexión queda en pausa.
      - [ ] Comprobar que Railway no deja pasar un `X-Real-IP` inventado (una
            petición desde una terminal con esa cabecera puesta a mano). Si lo
            deja pasar, ese alguien se libra de este límite (no del de 5 por
            usuario, y no puede bloquear a nadie más).
- [x] **Búsqueda más rápida** (octubre 2026): un índice de trigramas
      (`pg_trgm`) sobre todos los datos de la persona juntos, sin tildes y en
      minúsculas (`unaccent`), en Buscar, Organización › Afiliados y el panel
      del Llamador. Con 100 mil y 50 buscando a la vez: Buscar 4,5 s → 0,37 s;
      Organización 5,2 s → 0,29 s; Llamadas 7,7 s → 0,25 s. De paso encuentra
      nombre y apellido juntos y sin tildes («martinez» → MARTÍNEZ), y
      Organización también busca por celular, correo, dirección o barrio. Con
      1 o 2 letras busca como antes. El índice lo arma cada servidor al
      arrancar si falta (~4 s por cada 100 mil personas, sin frenar a nadie;
      con 2 servidores, uno espera al otro); mientras tanto, o si no se puede,
      se busca como antes. Cuesta: subir o restaurar 100 mil personas tarda
      ~5 s más, y ~10 MB más de base por cada 100 mil.
- [x] **Informes compartidos en el servidor ~30 s** (octubre 2026): los
      datos de Informes/Gráficas/Exportar (`/affiliates/report-data`) y la
      lista de líderes (`/leaders`) se arman una sola vez para todos los de
      una campaña y se guardan comprimidos hasta 30 s. Con 100 mil, abrir
      Informes 20 a la vez: 18–22 s → 1,7 s, y el servidor ya no sube a
      1–2 GB (se queda en ~350 MB). Siempre al día: cada petición que cambia
      algo sube la «versión» de la campaña en `public.campaign_data_versions`
      ANTES de responder, y con otra versión se arma de nuevo (en todos los
      servidores). Lo que corre solo en segundo plano (restaurar, cruce
      manual con el censo) tarda a lo sumo 30 s en verse; el cruce automático
      de las Edil sí sube la versión al terminar.
- [x] **Transporte: ubicar direcciones** (octubre 2026): 10 a la vez
      (2.000 direcciones distintas: ~7 min → 42 s; 100 mil, de ~6 h a ~35
      min), una sola consulta por dirección repetida (ej. una familia), y
      sin direcciones ni cédulas en los registros. "No existe" queda
      intentada; si Google falla, la dirección queda pendiente; si es la
      clave o el cupo, se detiene y Transporte/Pedagogía lo avisan en rojo
      (antes marcaba todo lo que faltaba como "no encontrada"). Lo mismo en
      Pedagogía (líderes).
- [ ] **Google cobra por dirección** (2026): 10.000 gratis al mes; de ahí
      hasta 100 mil, US$5 por cada 1.000 (100 mil afiliados ≈ US$450 la
      primera vez). Revisar el presupuesto antes de ubicar miles, y poner un
      tope de gasto en Google Cloud.
- [ ] **Las condiciones de Google** dicen que las coordenadas solo se pueden
      guardar 30 días; la app las guarda para siempre (`persons.lat/lng`).
      Decidir después de la presentación (volver a ubicar cada mes, borrar
      las viejas, u otro proveedor).
- [x] **Cruzar › «Con una lista de cédulas»** (octubre 2026): ya no espera
      la tabla de traslape (carga solo las campañas con sus totales, ~0,15
      s). Y la tabla de traslape se calcula de una sola pasada en vez de un
      cruce por pareja: con 12 campañas (10 de 30 mil), 7,5–9,6 s → 0,84 s,
      con exactamente los mismos números; con más campañas crece poco a
      poco en vez de multiplicarse.
- [x] **Digitadores › Asignaciones** (octubre 2026): igual que en
      Pedagogía. Cargas › Digitadores tiene ahora «Equipo» (tarjetas cortas:
      cuántos líderes le tocan y en cuántos empezó) y «Asignaciones» (por
      coordinador, «Solo los que no tienen digitador», todos marcados =
      coordinador completo; abajo los asignados por digitador o por
      coordinador para quitar o «Pasar a otro digitador», con «Deshacer»,
      y Excel/PDF de líderes por digitador). Al darle un coordinador completo
      se le borran sus sueltos de ese coordinador (no quedan repetidos). El
      digitador ve cuántos le tocan, «Seguir donde quedaste» y filtra por
      coordinador y por «Sin empezar / Empezados». Probado con 1.000 líderes
      y 30 en un digitador. Con más de 5 coordinadores, el coordinador se
      elige con un selector con buscador («Donde trabajaste hace poco»
      arriba) y en «Todos» cada coordinador va plegado (abiertos los que ya
      empezó); probado con 60 coordinadores y 1.040 líderes.
- [x] **Digitador: «Anotar como cruce»** (octubre 2026): antes, si la
      cédula ya era afiliada de otro líder, el botón Guardar se apagaba y el
      intento no quedaba en ningún lado. Ahora el aviso rojo ofrece «Anotar
      como cruce»: la persona sigue con su líder y para el de la planilla
      queda en «Cruzado no ingresado» (sin repetir si se anota dos veces).
      También con la planilla pendiente de otro líder (modo planilla).
- [x] **Digitar sin internet (Excel)** (octubre 2026): pestaña «Sin
      internet» en la pantalla del digitador y en Cargas › Digitadores (el
      Admin, a nombre de un digitador). Con internet se baja una plantilla
      (líderes del digitador, barrios y ciudades en listas para escoger;
      reglas para cédula y celular; hoja de instrucciones). Al volver el
      internet se sube: primero se revisa sin guardar nada (nuevos, ya
      estaban, cruces, errores; las filas con error se bajan en otro Excel
      para corregir) y después se sube de a 100 filas, con las mismas reglas
      de la app y «Digitado por» el digitador. Los cruces quedan anotados;
      gana la primera fila del archivo. Abierta en LibreOffice: conserva las
      listas. La librería de Excel (exceljs) solo se carga al bajar la
      plantilla.
- [x] **Después de montarlo, revisar «Sin internet»** (revisado en producción, octubre 2026): bajar la plantilla
      en un computador con Excel, ver que salgan las listas (líder, barrio,
      ciudad), llenar 2 o 3 filas y subirla.
- [x] **Digitar sin señal en la app** (octubre 2026, computador y
      celular): si se cae la señal con la app abierta, el digitador sigue
      en el mismo formulario. Lo que guarda queda en ese equipo (en el
      navegador, por campaña y usuario) y se sube solo cuando vuelve, en el
      orden en que se digitó, con las mismas reglas (los cruces quedan
      anotados; gana el primero). Arriba sale «Sin señal · N» y un aviso;
      en la planilla, «por subir»; «Revisar» dice qué entró, qué ya estaba,
      los cruces y lo que no entró (con «Reintentar» o «Descartar»). «Salir»
      avisa si queda algo sin subir: no se pierde, se sube al volver a
      entrar. Con dos pestañas abiertas, sube una sola. Falta el paso 2:
      que la app abra sin internet.
- [x] **Digitadores a gran escala** (octubre 2026): medido con 8 meses
      simulados (20 digitadores, 1.000 líderes, 200 mil afiliados, 9.600
      planillas). Las cifras «hoy / en total» del digitador ya no suman lo
      de todos (340 → ~35 ms en cada guardado); al guardar no se recarga
      la lista de sus líderes (se actualiza ese líder en pantalla y la
      lista se recalcula al volver: 2,4 s → 0,4 s con 1.000 líderes);
      Admin › Digitadores 2,2 s → 0,4 s. Índices nuevos en afiliados,
      líderes y planillas: se crean solos al arrancar (con 200 mil
      afiliados tarda segundos; mejor montar fuera de horas de digitar).
      Modo planilla: con más de 3 días sin revisar, un solo «Excel de todo
      lo pendiente» y los días plegados, arriba de la lista. Planillas ›
      Revisadas abre en los últimos 30 días (0,8 → 0,15 s), con «Ver
      todos los días».
- [x] **Paso 2: EVE abre sin internet** (octubre 2026, computador y
      celular): la primera vez que se abre con internet, el equipo guarda
      una copia de las pantallas (767 KB; solo archivos de la app, nada del
      servidor de datos) y, para el digitador, su cuenta, sus líderes o
      coordinadores, los grupos y los barrios. Sin internet, recargar,
      cerrar o reiniciar el equipo vuelve a abrir EVE y se sigue digitando.
      Se puede instalar con ícono (Android y PC con un botón; iPhone con
      «Compartir › Agregar a inicio», explicado en la app). «Sin internet»
      dice si el equipo ya está listo. Si la sesión vence sin internet, se
      sigue digitando y al volver la señal pide la contraseña y sube (y
      recupera lo que estaba escribiendo). «Salir» borra lo guardado (menos
      lo que falta por subir). Con internet, recargar siempre trae la
      versión nueva y la copia vieja se borra sola. Los demás roles, sin
      internet, ven «Sin conexión» en vez del error del navegador.
- [ ] **Después de montarlo, revisar el paso 2 en un celular real:** abrir
      EVE con internet como digitador, ir a «Sin internet» y ver «✓ Este
      equipo ya abre EVE sin internet»; poner modo avión, cerrar EVE del
      todo y volver a abrirlo: debe abrir. Digitar uno, quitar el modo avión
      y ver que se sube. En Android probar «Instalar»; en iPhone, «Agregar a
      inicio» (ahí pide entrar otra vez la primera vez). En Vercel, el
      archivo /sw.js no debe quedar guardado mucho tiempo (por defecto no
      queda: si alguien cambia los encabezados de caché, revisar este).
- [ ] **Después de montarlo, revisar «Sin señal»:** en el celular, con la
      planilla abierta, poner modo avión, guardar 2 personas, quitar el
      modo avión y ver «Ya se subió lo guardado sin señal».
- [ ] **Después de montarlo, revisar Digitadores:** que las tarjetas digan
      «Le toca: N líderes»; en Asignaciones, marcar algo, «Pasar a otro
      digitador…» y «Deshacer»; y que un digitador vea «líderes te tocan» y
      los botones por coordinador.

- [x] **Revisión de seguridad de lo nuevo** (octubre 2026: digitadores, sin
      señal, paso 2). Se probaron 38 ataques en local (un digitador viendo o
      tocando lo de otro, roles, otra campaña, inyección en la base,
      archivos, la entrada) y todos quedaron frenados. Se arreglaron 4 cosas:
      - **Los Excel que se suben se leen aparte**, en otro proceso con
        límite de memoria y de tiempo: las cargas del Admin hasta 3 GB y 4
        minutos, de a una por servidor (una planilla de 300.000 filas y 20
        columnas usa 2,9 GB y 94 s); revisar el Excel del digitador, 256 MB
        y 20 s, en su propia fila (no espera detrás de una carga del Admin).
        El archivo entra y las filas vuelven por partes: con una planilla de
        183 MB (200.000 filas × 20 columnas) el servidor siguió atendiendo a
        todos (la mitad de las consultas en 15 ms, la más lenta en 0,4 s);
        antes se congelaba casi un minuto. Un archivo dañado o hecho para
        tumbar el servidor se rechaza con «El archivo es demasiado pesado o
        está dañado…» sin afectar a los demás.
      - **Freno al digitador:** 60 «revisar cédula» por minuto, 60 cruces
        por minuto y 10 Excel revisados por hora (con el ritmo normal no se
        alcanza). Si lo pasa, le dice que espere un momento y sigue. Al Admin
        le sale en la tarjeta del digitador «⚠ Consultó cédulas más rápido
        de lo normal», con cuántas veces en la semana.
      - **Librerías del servidor al día** sin cambios grandes: NestJS
        12.0.2 → 12.3.2, express 5.2.1 → 5.3.0, multer 2.4.0 → 2.5.0,
        typeorm 0.3.20 → 0.3.31 (la base queda igual).
      - **Librerías de las pantallas al día:** vite 8.3.0 → 8.3.5,
        dompurify 3.4.15 → 3.4.17 y otras menores.
- [ ] **Memoria del servidor en Railway:** leer un Excel usa un proceso
      aparte mientras dura la lectura: 1.000 filas ≈ 100 MB; 50.000 filas
      ≈ 310 MB (5 s); 200.000 filas de 20 columnas ≈ 1,9 GB (47 s); 300.000
      de 20 columnas ≈ 2,9 GB (94 s). En el peor caso (una planilla gigante
      y dos Excel de digitadores a la vez) son ~3,5 GB además del servidor.
      Revisar que el límite de memoria del servicio en Railway sea de al
      menos 8 GB: si no alcanza, el sistema puede cortar la lectura o
      reiniciar el servidor.
- [ ] **Actualizar `xlsx` (la librería que lee Excel) cuando se pueda.** La
      0.18.5 tiene fallas conocidas sin arreglo en npm; ya no pueden tumbar
      ni tocar el servidor porque el archivo se lee aparte, y en las
      pantallas solo lee archivos de la misma persona. La versión arreglada
      (0.20.3) solo se baja de cdn.sheetjs.com, que desde el entorno de
      pruebas está bloqueado. Desde un computador con internet normal, en
      `backend-eve` y en `frontend-eve`:
      `npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`, y
      correr las pruebas.
- [x] **Listas de más de 65.535 cédulas** (octubre 2026). Postgres acepta
      como máximo 65.535 datos en una consulta (cada cédula de una lista, o
      cada columna de cada fila que se guarda); pasado eso, la consulta falla
      entera. Ahora van por partes (10.000 cédulas o 2.000 filas por
      consulta, ver `backend-eve/src/shared/in-parts.ts`): el cruce con el
      censo (antes, una campaña con más de 65.535 afiliados no recibía
      puesto ni mesa), los registros extra del censo (fallaban desde ~11.000
      filas, o con una cédula repetida: ahora queda la última), Comparar base
      externa, Llamadas (lista y carga), borrar por lista de cédulas,
      limpiar personas sin uso, reintentar direcciones de Transporte, quitar
      fotos de una ronda, generar cuentas y reconectar las marcas de
      Pedagogía después de una carga. La carga de llamadas por Excel además
      guarda de a 2.000 (antes una por una: 70.000 llamadas, de 153 s a 9 s).
      Probado con 70.000 afiliados en cada camino. Al agregar una consulta
      nueva con una lista que pueda crecer (de un archivo o de toda la
      campaña), usar ese ayudante.
- [ ] **Ciudad: solo de la lista de municipios** (octubre 2026). Antes el
      campo Ciudad aceptaba cualquier texto (con o sin señal) y así se
      guardaba. Ahora la lista es cerrada: solo el Super Admin le agrega
      ciudades (Super Admin › Barrios y ciudades › Ciudades › «＋ Agregar
      ciudad»). Las pantallas solo dejan escoger una de la lista; en los Excel
      (Cargas del Admin y el del digitador) las que no están se deciden antes
      de subir (la más parecida, otra o sin ciudad), y la plantilla del
      digitador no deja escribir otra. El servidor deja cada ciudad con su
      nombre oficial («bogota d.c.» → BOGOTÁ) y lo que no reconoce no se
      pierde: sale en Super Admin › Barrios y ciudades › Ciudades › «Por
      revisar», de todas las campañas. Al montar: entrar ahí y corregir lo de
      antes («Corregirlas todas» arregla de una vez las que son la misma
      ciudad escrita distinto; cada corrección guarda antes un respaldo de las
      campañas que cambian). En los celulares de campo, abrir la app con señal
      una vez para que tome la versión nueva.
- [ ] **Digitador: una persona sin rol queda con lo que se digita** (octubre
      2026). Antes, si el digitador metía una cédula que ya estaba en la base
      (por ejemplo, un afiliado que se eliminó y quedó «Sin rol»), quedaban
      los datos viejos aunque escribiera otros. Ahora, sin rol, quedan los
      que escribió (en la app con y sin señal, en su Excel y en el modo
      planilla). Si la persona tiene un rol (coordinador, líder, afiliado o
      cuenta en la app), sus datos siguen sin cambiar, pero el digitador lo
      ve en amarillo apenas escribe la cédula. Al montar: si antes de esto
      se volvió a digitar a alguien eliminado, quedó con los datos viejos;
      corregirlo con Editar en Organización.
- [ ] **Coordinadores que digitan, con verificador** (octubre 2026). Cada
      coordinador entra con su cuenta de coordinador (Credenciales) y ve lo
      que el Admin le deje en Cargas › Digitadores › Coordinadores: digitar
      los afiliados de sus líderes (hasta una fecha), lo que no entró y por
      qué, y «Mis Líderes». **Todo empieza apagado, también «Mis Líderes»:**
      al montar, los coordinadores que hoy usan su pantalla de líderes dejan
      de verla hasta que el Admin la prenda (se puede a todos a la vez:
      «Marcar todos» › «Mis Líderes ▾» › Mostrar). Lo que digitan va siempre
      a planillas (Planillas › «De coordinadores») y pasa por un digitador
      con el permiso «Verificar» (Equipo › Editar); sin verificador asignado
      se queda esperando (la pestaña avisa). Las fotos de cada registro van a
      Amazon en `c<campaña>/planillas/` (el mismo depósito y las mismas
      reglas de las demás fotos: revisar que la regla CORS del depósito de
      imágenes permita subir desde el dominio de la app, como para Pedagogía).
      Las columnas nuevas se crean solas al arrancar el servidor. Al montar:
      en el celular de un coordinador, prenderle Digitar, guardar uno con
      foto, verificarlo con el verificador e integrarlo.
- [ ] **Coordinadores en línea, un solo plazo y la foto de la persona**
      (octubre 2026). En Cargas › Digitadores › Coordinadores se ve quién
      está en línea y lo de hoy (se pone al día cada 30 s), y el plazo de
      digitar usa los atajos de Credenciales (8 horas, 1 semana…). En
      Digitar, el coordinador ve un solo plazo: el que se vence primero, el
      de digitar o el de su cuenta. **«Foto obligatoria para digitar» empieza
      prendida:** al montar, cada coordinador que digite pone primero su foto
      y, antes de digitarle a un líder, la de ese líder. Si eso frena el
      trabajo en la calle, el Admin lo apaga en la misma pestaña. Para no
      pedírselas a todos en el primer día, conviene cargar antes las fotos
      que ya se tengan en Cargas › Fotos de personas (un .zip con la cédula
      como nombre de cada archivo). Las fotos van a Amazon en
      `c<campaña>/personas/<cédula>/` (mismo depósito y mismas reglas CORS
      que las demás). Sin señal, la foto se guarda en el celular (IndexedDB)
      y sube sola. Las personas con foto sobreviven a «Borrar TODO» (como
      las geocodificadas) y se borran del todo con Configuración › Borrar
      historial guardado › «Personas sin usar, con ubicación o con foto».
      Al montar: en un celular real, poner la foto propia y la de un líder
      con la cámara, también sin señal; y en el computador cargar un .zip
      de prueba y revisar «Puestas por coordinadores».
      **La pantalla del coordinador ya va en la copia sin señal** (como la
      del digitador): abre sin señal aunque en ese celular no se haya
      abierto con la versión nueva. Sus datos (sus líderes) sí necesitan
      haberse bajado una vez con señal. La copia ahora ignora el encabezado
      «Vary» del servidor de las pantallas (si lo manda, antes no
      reconocía los archivos). Al montar: en un celular de coordinador,
      abrir EVE con señal, cerrar, poner modo avión y volver a abrir.
      **Foto de registro:** la que toma el coordinador al digitar a un
      afiliado pasa a ser su foto (arriba en la ficha, «Foto de registro»)
      cuando el registro entra a la base, si no tenía otra; y queda siempre
      en «📷 Fotos». La del volante del día importante sale abajo, como
      «Foto del volante (día importante)». Al arrancar por primera vez con
      este cambio, el servidor llena una sola vez la de los que ya habían
      entrado con foto (el registro del servidor dice cuántas personas en
      cada campaña). Si después se quita alguna, no vuelve sola. Revisar al
      montar: abrir la ficha de un afiliado que digitó un coordinador con
      foto.

- [ ] **Restaurar personas desde un respaldo** (octubre 2026). Super
      Admin › Respaldos › «Restaurar personas»: una cédula (la app busca en
      qué respaldo está, del más nuevo al más viejo) o una lista pegada o en
      Excel. Compara con hoy y trae solo lo escogido: los datos (con una
      persona, campo por campo), su lugar (afiliado de…, líder de…), lo que
      tenía debajo y su cuenta. Lo demás de la campaña no cambia; antes se
      guarda un respaldo «antes de» de la campaña, y en la ficha queda
      «Restaurado el … (respaldo del …)». Leer un respaldo grande toma unos
      segundos por respaldo (se baja de Amazon y se lee entero). Al montar:
      probarlo con un afiliado de prueba (borrarlo y traerlo de vuelta).

- [ ] **Calendario de actividad de los coordinadores** (octubre 2026).
      Cargas › Digitadores › Coordinadores › 📅 (o tocando el nombre): sus
      plazos para digitar, cuánto digitó cada día, lo que aprobó, dejó por
      fuera o devolvió el verificador, y lo que integró el admin. Un
      contador por día (tabla `coordinator_activity`, un renglón por día y
      por persona; ~15 MB en 8 meses con 300 coordinadores) y los plazos en
      `coordinator_digit_periods`. Las tablas y las columnas nuevas de
      `system_settings` se crean solas al arrancar.
      **Al arrancar por primera vez con este cambio**, el servidor arma una
      sola vez lo de antes con lo que ya estaba guardado en cada registro
      (el registro del servidor dice «Campaña N: se armó lo de antes (X
      renglones)»). De esos días no se sabe qué días entró a EVE sin
      digitar, y si un registro se devolvió dos veces cuenta una. Los
      plazos de antes no se anotaban: queda uno aproximado por coordinador
      (con ≈ en la pantalla), desde su primer registro. De ahí en adelante
      se anota todo al pasar, y alargar la fecha de un plazo abierto no
      abre uno nuevo; apagar y volver a prender, sí.
      Lo digitado sin señal cuenta el día en que se envió, no el día en que
      se digitó en el celular.
      Al montar: abrir el 📅 de un coordinador que ya digitó y revisar que
      cuadre con lo que se sabe de él.

- [ ] **Calendario de actividad de los digitadores** (octubre 2026).
      Cargas › Digitadores › Equipo › 📅 (o tocando el nombre): los plazos
      de su cuenta para entrar, lo que digitó cada día (afiliados, líderes,
      coordinadores, con la hora), lo que quedó en la base y los cruces, lo
      que verificó de cada coordinador, los días que lo frenó el límite de
      velocidad y lo que el admin integró de sus planillas (ese bloque no
      sale si la campaña digita directo). Lo digitado se cuenta de lo que
      ya está guardado en cada registro (completo también para lo de
      antes); lo verificado sale del calendario de los coordinadores. Solo
      se anotan aparte los días que entra (`login_days`, desde el primer
      arranque con este cambio: `system_settings.loginDaysSince`) y los
      plazos de su cuenta (`digitizer_periods`: crearlo, cambiarle la fecha
      en Equipo o en Credenciales, suspenderlo y reactivarlo). Al arrancar,
      cada digitador sin plazos anotados queda con uno aproximado (≈) desde
      lo primero que hizo. Lo de planilla cuenta en la base el día que se
      integró (la última vez que cambió ese registro).
      Al montar: abrir el 📅 de un digitador que ya trabajó y revisar que
      cuadre.

- [ ] **Excel de afiliados con cédulas de otro líder, y censo con cédulas
      repetidas** (noviembre 2026). Antes, una fila «Cruzado no ingresado»
      igual le cambiaba a esa persona el nombre, el celular y la fecha de
      nacimiento (y le llenaba lo vacío); ahora no la toca. No queda registro
      de los nombres que se cambiaron así: si se sospecha de alguien, el Super
      Admin trae sus datos de un respaldo con «Restaurar personas». El censo
      con una cédula repetida ya no se cae: se toma la última y, al terminar,
      se dice cuántas venían repetidas. Al montar: si la importación del
      censo había fallado antes por esto, volver a darle «Reimportar censo».

## Datos para llevar al servidor nuevo

- [ ] **La lista de barrios ya revisada, sin las correcciones.** En el
      servidor de pruebas se limpiaron ~500 «Por revisar» y la lista quedó
      mucho más completa que los 121 iniciales. Para que el servidor nuevo
      arranque con esa lista (todos en «La lista», «Por revisar» en 0) y sin
      las correcciones (los alias de «Unir»/«Corregir»): en el servidor de
      ahora, Super Admin › Barrios y ciudades › Barrios › La lista › «⬇
      Descargar la lista» (un Excel con una columna BARRIO); revisarlo en
      Excel (borrar las filas que no van); y en el nuevo, «⬆ Cargar una
      lista». Antes de confirmar dice cuántos quedan, se agregan y se quitan;
      la lista queda igual al archivo, sin historial. Para limpiar directo en
      el servidor también se puede marcar varios en «La lista» (filtro «Sin
      personas») y quitarlos o unirlos de una vez.

## Para decidir con los jefes

- [x] **¿Celular y dirección obligatorios cuando digita el coordinador?**
      Resuelto con el punto 86 (1 dic 2026): en Cargas › Digitadores › Equipo,
      «Campos obligatorios al digitar afiliados», el Admin escoge campo por
      campo (dirección, barrio, ciudad, celular, foto) para coordinadores y
      para digitadores, con el código de seguridad. Al montar: el servidor
      agrega solo la columna `system_settings."requiredAffiliateFields"`;
      no hay variables nuevas.
- [ ] **Las alertas de datos raros, ¿solo avisan o frenan?** Desde octubre
      2026 avisan (al coordinador mientras digita, al verificador en cada
      registro y al admin por coordinador) pero no frenan. Los números
      (desde cuántos iguales) se cambian en Digitadores › Coordinadores ›
      «Alertas de datos raros…». Ver
      `backend-eve/src/digitizers/coordinator-alerts.ts`.

- [ ] **Actividades con los líderes** (punto 64, ADR 0016): al montar, el
      servidor arma solo las tablas `activities` y `activity_deliveries` en
      cada campaña y la columna `users.fieldTabs`; no hay variables nuevas.
      Las fotos de las entregas van al mismo bucket de fotos, bajo
      `c<campaña>/actividades/…`, con el mismo permiso firmado de siempre
      (revisar que el CORS del bucket ya deje subir desde la dirección de la
      app, como las demás fotos). Probar con una actividad de prueba en una
      campaña real: el coordinador entrega desde su celular con la cámara y
      con la galería, y sin señal.

- [ ] **Quitarle el censo a una campaña** (punto 67, ADR 0018): al montar, el
      servidor agrega solo las columnas `campaigns."censusEnabled"` (todas
      quedan con el censo, como hoy) y `campaigns."censusOffAt"`; no hay
      variables nuevas. Con varios servidores, el Admin de otro servidor deja
      de poder cruzar de una vez (se revisa en la base), y su menú cambia con
      el próximo «sigo aquí» (30 s). Probar en una campaña de prueba:
      «Quitarle el censo», ver que su Admin ya no vea «Censo electoral» y que
      el Mapa diga que no tiene el cruce; «Devolverle el censo» y ver que
      quede cruzada como antes.

- [ ] **Arreglos del área 8** (punto 72, hallazgos n.º 22 a 25): al montar, el
      servidor agrega solo la columna `persons."geocodeMisses"` en cada campaña
      (todas empiezan en 0); no hay variables nuevas. Revisar: con Google
      apagado para una campaña (Super Admin › Google Maps), Pedagogía › Mapa
      lo dice y no deja ubicar; activar los avisos al celular desde Chrome
      (o Edge, Firefox, Safari) sigue funcionando, y si un celular de antes
      tenía otra dirección, deja de recibir y hay que activarlos otra vez.
      Los informes por coordinadores se arman de a 2 a la vez en cada
      servidor: con varios servidores, cada uno tiene sus 2.

- [ ] **El líder digita su propia gente** (punto 91, ADR 0021): al montar, el
      servidor agrega solo las columnas `leaders."digitSetting"`,
      `leaders."digitUntil"`, `leaders."digitFor"`, `coordinators."leadersDigit"`
      (empieza apagado) y `coordinators."leadersDigitUntil"` en cada campaña;
      no hay variables nuevas. Nadie queda con permiso hasta que el Admin lo
      prenda. Revisar en una campaña de prueba: Digitadores › «Líderes que
      digitan» abre; prenderle a un líder de prueba con su cuenta nueva, que
      entre desde el celular, digite uno y le llegue al verificador como
      «NOMBRE, LÍDER»; apagarlo y ver que vuelve a su panel de siempre. El
      enlace del mensaje de WhatsApp es la dirección donde el Admin tiene
      abierta la app (o la neutra, con el modo discreto): que el Admin entre
      por la dirección nueva, no por la vieja.

- [ ] **Campos a la medida y suspender coordinadores** (punto 92, ADR 0022): al
      montar, el servidor crea solo la tabla `required_field_overrides` en cada
      campaña (vacía); no hay variables nuevas. La columna «Líderes que
      digitan» nace igual a la de coordinadores, así que nada cambia solo.
      Revisar en una campaña de prueba: la tarjeta de Equipo muestra las tres
      columnas; a un coordinador de prueba ponerle «No pedirlo» en un campo
      (con el código de seguridad) y ver que su ayudante tampoco lo tiene con
      *; suspender en Credenciales a un coordinador con un líder que digita y
      ver la pregunta; los nombres salen con mayúscula inicial en pantalla y
      en mayúsculas en un Excel.

## Funciones que quedaron para después

- [x] **Datos personales en las tarjetas del Pedagogo de Afiliados**
      (dirección con barrio y celular para llamar): hecho en octubre 2026.

## A futuro (solo si la base crece mucho)

- [ ] Los respaldos se arman completos en la memoria del servidor y se suben
      de una sola vez (y al restaurar se leen completos). Va bien hasta varios
      millones de registros (una campaña de 300.000 afiliados ≈ 35–70 MB por
      respaldo). Si algún día fueran decenas de millones, cambiarlo para que se
      suba por partes mientras se genera.
