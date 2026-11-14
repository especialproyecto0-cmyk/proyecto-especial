# 0012. Historial de lo delicado: quién descargó, borró, pasó o cambió permisos

- Estado: Aceptado (14 nov 2026). Ver `docs/contexto.md`, punto 11, y la maqueta
  https://claude.ai/artifact/Q5KV9SX1e7dH6Cizvq7wBk (privada).

## Contexto

La idea (1 nov 2026) era saber quién fue si algo se pierde o se filtra: quién borró, movió, cambió permisos o
exportó datos con celulares y direcciones. Hasta ahora solo quedaban los borrados, en «Movimientos» (ADR 0010),
para el Super Admin y sin el detalle de quién. Las descargas, las cuentas, los permisos y la Configuración no
quedaban en ninguna parte.

Decisiones del usuario (14 nov 2026), con la maqueta:

- lo ve el Admin, el de su campaña; el Super Admin, el de todas;
- **al Admin no le sale nada de lo que hace el Super Admin** (ni que entró como soporte ni lo que hizo adentro);
- se guarda mientras exista la campaña y un año más;
- aviso de descargas grandes en el Inicio del Admin, desde 1.000 personas, con el número en Configuración
  (0 = no avisar).

## Decisión

- **Una tabla en `public`**, `sensitive_log` (`backend-eve/src/sensitive-log/`), una fila por acción, con la
  campaña (y su nombre de ese momento), la hora, qué (descarga, borrado, traspaso, cuenta o permiso,
  configuración, soporte), el título en palabras, quién (usuario, nombre y rol), si lo hizo el Super Admin, el
  equipo (el mismo de «Dónde tienes tu sesión abierta», sin la IP), cuántas personas, si llevaba celular,
  dirección o claves, marcas cortas y el detalle (pares «qué: valor»).
  - Está en `public` para que quede aunque se borre TODO o se restaure un respaldo, y para que el Super Admin
    lo vea de todas sin entrar a cada una.
  - **Sin cédulas, celulares ni direcciones**: solo cuántos, qué columnas, nombres de usuarios y de archivos.
    Por si algo se cuela, cualquier número de 6 cifras o más queda tapado («…») antes de guardar.
  - Nadie la puede borrar ni cambiar desde la app: no hay rutas para eso.
- **Cómo se anota** (`SensitiveLogService`, global; si anotar falla, la acción de la persona sigue igual):
  - **Descargas, impresiones y «Compartir»**: los informes se arman en el navegador, así que la vista previa
    de siempre (`ExportPreview.jsx`, que usan los 34 informes y los que vengan) le avisa al servidor
    (`POST /history/exports`) qué archivo, cuántas filas y qué columnas, sin esperar respuesta. Los Excel que
    arma el servidor (afiliados por puesto del mapa, plan de transporte, verificación, lo que digitó alguien)
    se anotan en el servidor.
  - **Borrados grandes**: el `BackupBeforeInterceptor`, que ya envuelve las rutas que borran con respaldo, los
    anota igual que en Movimientos, con cuántos, el motivo y «Quedó un respaldo».
  - **Lo demás**: la marca `@Sensitive(spec)` en cada ruta (cuentas, claves, suspender, plazos, desbloquear,
    permisos de los coordinadores, Configuración, pasar asignaciones a otro digitador, pasar un líder o un
    afiliado, borrar uno por uno). Cada `spec` (`sensitive-specs.ts`) puede mirar lo de antes del cambio (cómo
    estaba la Configuración, el nombre de quien se va a borrar) y dice qué anotar con lo que respondió la ruta.
    Si la ruta falla, no se anota nada. Una prueba revisa que las rutas delicadas tengan su marca.
  - **El Super Admin**: lo que hace dando soporte queda como suyo (`bySuperAdmin`); su entrada como soporte
    también. Las rutas del Admin filtran `NOT "bySuperAdmin"`.
- **Pantallas**:
  - Admin › Administración › «Historial»: lo de los últimos 7 días arriba, filtros (qué, quién, fechas,
    buscar), la lista por día de a 50, el detalle al lado (computador) o en una ventana (celular) y el Excel.
  - Super Admin › Seguridad › «Historial de las campañas» (al lado de «Tu cuenta»): lo de todas, con la campaña
    y «Solo descargas de más de 1.000 personas con celular o dirección».
  - El aviso del Inicio del Admin: descargas de otras personas de más de N personas con celular o dirección
    (`system_settings.bigDownloadAlert`, 1.000 por defecto, 0 = no avisar). «Entendido» guarda hasta dónde vio
    cada uno (`sensitive_alert_seen`); el Super Admin dando soporte no lo marca por el Admin.
- **Cuánto se guarda**: mientras exista la campaña. Al eliminarla, sus filas quedan marcadas para borrarse en
  un año (`purgeAfter`), y cada hora se borra lo vencido, por partes y con candado (`pg_try_advisory_xact_lock`)
  para que dos servidores no lo hagan a la vez.
- **Escala**: una fila por acción, no por persona (unas pocas miles en 8 meses aunque haya 300 mil afiliados);
  índices por campaña y fecha; la lista va de a 50 por id; el Excel, por partes de 5.000 (hasta 100.000).

## Opciones que se dejaron

- **Anotar en el servidor cada lista que se pide** (en vez de que avise la vista previa): habría anotado cada
  vez que alguien mira una pantalla, no cuando descarga, y el historial se llenaría de ruido. A cambio, lo que
  avisa la vista previa depende de la app: alguien que llame la API directo con herramientas propias no queda
  anotado como descarga (sí queda lo que hace por las rutas marcadas).
- **Guardarlo dentro de cada campaña**: se perdería con «Borrar TODO» y al restaurar un respaldo.
- **Mostrarle al Admin lo del Super Admin**: el usuario no lo quiso.
- **Bloquear las descargas grandes o pedir permiso**: frena el trabajo; se prefirió avisar.
