# Plan para arreglar los hallazgos de la sesión A

Propuesta del 15 dic 2026, con la decisión del usuario de corregir todo (también lo bajo y lo informativo). Los arregla
la sesión B, porque a la sesión A se le está acabando el plan de la semana. Los hallazgos son los de la sección
«Pasada 2 — sesión A» de `docs/seguridad/hallazgos.md` en su rama (`claude/ecstatic-maxwell-ky0tyy`, último cambio
el 15 dic a las 13:12): **64, del n.º 69 al 182: 4 altos, 21 medios, 33 bajos, 2 informativos y 4 por validar**.
Ninguno está arreglado todavía.

## Cómo se trabaja cada tanda

Igual que las tandas 1 a 4 de la sesión B:

1. **Volver a encontrarlo.** Los detalles de la sesión A (cómo se reproduce, en qué archivo) quedaron en su carpeta de
   trabajo, que la sesión B no ve. Por eso cada hallazgo se vuelve a buscar en el código y se reproduce en una copia
   local de la base de prueba, antes de tocar nada.
2. **Arreglarlo** con su prueba, que falla sin el arreglo.
3. **Verificar:** pruebas, lint y compilación (servidor y pantallas), la QA completa (la que mira y la que escribe), la
   prueba contra el arreglo y, si toca algo que muestre o baje «de todos», la medición con la base grande. En el
   navegador (computador y celular) si cambia una pantalla.
4. **Anotar** el estado en `hallazgos.md` y en `docs/contexto.md`, y subir a la rama. A main, solo con «súbelo a main».

## Las tandas

Ordenadas por gravedad; dentro de cada una, lo que toca los mismos archivos.

| Tanda | Tema | Hallazgos | Qué se busca que quede |
|---|---|---|---|
| A1 | Lo grave | 150 (alta), 151, 161 (alta), 167 (alta), 168 (alta), 174 | Ninguna campaña ve ni borra fotos de otra. Ningún texto, por raro o largo que sea, frena el servidor. |
| A2 | Textos sin tope de largo | 163, 164, 169, 175, 165 | Cada campo con su tope de largo, como ya se hizo en Pedagogía de afiliados (n.º 63). Los respaldos ya no fallan por una nota gigante. |
| A3 | Rutas que mandan todo de una vez | 156, 162 | Las rutas que ninguna pantalla usa se quitan; las que sí, por partes. (El n.º 151 salió con el 150: es la misma ruta.) |
| A4 | Esperas sin fin y conexiones | 88, 170, 173, 176, 177, 178 | Toda espera tiene un tiempo máximo, y una persona o campaña no deja esperando a las demás. |
| A5 | Entrar y sesiones | 69, 70, 73, 77, 79, 91, 95, 96, 99 | Entrar no se puede trabar desde afuera, el usuario del Super Admin no se adivina, y un usuario viejo del Super Admin deja de servir. |
| A6 | Respaldos, restaurar e integrar | 71, 72, 80, 160, 166, 179, 81, 86, 97 | Un respaldo no da roles de más ni tumba el arranque, el «antes de borrar todo» no se pierde, y verificar e integrar no muestran ni pasan lo que no toca. |
| A7 | Lo que pide el código de seguridad y los cruces de tiempo | 74, 90, 94, 157, 158 | Sin código de antes escrito en el programa, lo del dueño cerrado también en el servidor, y dos personas que guardan a la vez no deshacen lo del otro. |
| A8 | Transporte | 92, 93, 152, 153, 159 | Una placa, un solo líder en el día; avisos y pedidos con tope; las conexiones en vivo se cierran. |
| A9 | Google, barrios y ciudades | 82, 85, 154, 171, 172, 181 | Cada campaña con su parte del cupo de Google, nada de Google en campañas suspendidas, y barrios y ciudades con tope y sin frenar el servidor. |
| A10 | Lo que se ve de más y permisos finos | 75, 78, 83, 84 (y el n.º 119 de la sesión B), 180, 182 | Cada rol recibe solo lo que su pantalla usa; el «Restaurado por» nunca muestra al Super Admin. |
| A11 | El censo, la QA y lo que depende de Railway | 87, 155, 98 | Un archivo de censo dañado no traba el servidor. La QA deja el censo como estaba (y con eso las pruebas del censo de la sesión B dejan de fallar). La conexión a la base revisa que sea la base de verdad: falta un dato de Railway. |

**Ya arreglados por la sesión B (se comprueban y se cierran):** n.º 76 es el mismo caso del n.º 106 (tanda 1) y n.º 89
es el mismo del n.º 103 (tanda 2).

**Los por validar:** el n.º 98 y el n.º 99 necesitan saber cómo está Railway (lo puede mirar el Claude de Chrome, sin
claves). El n.º 178 y el n.º 181 se arreglan en el código sin esperar ese dato, como se hizo con los n.º 120 y 121.

## Antes de empezar

- **La sesión A deja de tocar sus documentos.** Su sección de `hallazgos.md`, su tabla de `pasada-2.md` y su parte del
  punto 90 los pasa a llevar la sesión B, que junta la rama de la sesión A en la suya (solo trae documentos: su código
  ya está en main). Si la sesión A todavía tiene candidatos sin validar, los anota antes de parar; lo que quede a
  medias lo termina la sesión B.
- **Si la sesión A alcanza, que deje dónde está cada uno** (archivo y función, y el arreglo que propone, sin los pasos
  para aprovecharlo). No es obligatorio: sin eso, la sesión B los vuelve a buscar, solo que tarda más.

## Avance

| Tanda | Estado | Hallazgos cerrados |
|---|---|---|
| A1 | arreglada en la rama (15 dic 2026); QA completa pasada (la que escribe 238/238; en la que mira, solo las 4 del censo que dependen del disco) | 150, 151, 161, 167, 168, 174 |
| A2 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 163, 164, 165, 169, 175 |
| A3 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 156, 162 |
| A4 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 88, 170, 173, 176, 177, 178 |
| A5 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 69, 70, 73, 77, 79, 91, 95, 96, 99 |
| A6 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 71, 72, 80, 81, 86, 97, 160, 166, 179 |
| A7 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 74, 90, 94, 157, 158 |
| A8 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 92, 93, 152, 153, 159 |
| A9 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 82, 85, 154, 171, 172, 181 |
| A10 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 75, 78, 83, 84 (y el 119 de la sesión B), 180, 182 |
| A11 | arreglada en la rama (15 y 16 dic 2026); QA completa con A2 a A11 juntas: la que mira 6.072/0, la que escribe 238/238 | 87, 155; 98 listo para activar (falta el certificado de Railway) |
| — | ya estaban arreglados: el n.º 76 es el 106 y el 89 es el 103 (tandas 1 y 2 de la sesión B) | 76, 89 |

## La lista (los 64 hallazgos de la sesión A)

Copiada de su `hallazgos.md` (15 dic, 13:12), en palabras simples y sin pasos para aprovecharlos. La columna
«Tanda» dice en cuál de arriba se arregla.

| # | Gravedad | Área | Qué pasa | Tanda |
|---|---|---|---|---|
| 69 | media | Costos y abuso / Entrada y sesiones | Antes de revisar cualquier límite, la entrada procesa completa una lista de direcciones que manda quien pide. Con una lista muy larga, cada intento de entrar, aun sin cuenta, ocupa el servidor unos milisegundos; muchos a la vez lo vuelven lento para todas las campañas. | A5 |
| 70 | media | Costos y abuso / Entrada y sesiones | Todas las entradas de todas las campañas pasan por una misma fila de turnos, sin tope de los que esperan y sin soltar a quien ya se fue. Alguien sin cuenta, con muchos intentos seguidos, puede llenarla, y mientras tanto las personas de verdad no logran entrar. | A5 |
| 71 | media | Respaldos / Costos y abuso | El freno de un respaldo cada 2 minutos antes de un borrado grande se anota cuando el respaldo termina. Si el Admin (con el código) pide varios borrados a la vez, cada uno arma su propio respaldo completo al mismo tiempo; con una campaña grande eso agota las conexiones a la base y la memoria del servidor, y lo sienten todas las campañas. | A6 |
| 72 | media | Respaldos / Permisos por rol | Al restaurar una campaña que existe, lo de entrar debería quedar como hoy, pero el rol de cada cuenta y la persona a la que pertenece salen del archivo. Un respaldo alterado (por quien pueda tocar los archivos de respaldo) puede volver Admin una cuenta conocida o meter un Admin nuevo que entra. | A6 |
| 73 | media | Entrada y sesiones / Servidor y montaje | Si se cambia en Railway el usuario del Super Admin (por ejemplo, después de una filtración), el anterior no se da de baja: sigue con su clave, sus dos pasos y sus sesiones, y puede seguir entrando como Super Admin. | A5 |
| 74 | media | Permisos por rol / Servidor y montaje | Las campañas que no tienen código de seguridad propio aceptan el código de antes, que está escrito en el programa. Quien lo conozca y tenga cuenta de Admin en una de esas campañas puede hacer lo que pide el código (borrar todo, restaurar…) sin que se lo hayan dado. Ya estaba como observación de la pasada 1; queda como hallazgo. | A7 |
| 75 | baja | Permisos por rol | Un Pedagogo de Afiliados puede reemplazar la marca «para eliminar» que otro Pedagogo puso sobre un afiliado de un líder que tiene asignado, y después quitarla. La regla es que solo quien marcó la quita. | A10 |
| 76 | baja | Datos sensibles / Permisos por rol | Al aprobar o rechazar una foto, el Revisor recibe la ficha completa del afiliado (correo, fecha de nacimiento, segundo celular y ubicación), que sus listas le recortan a propósito. | ya (n.º 106) |
| 77 | baja | Entrada y sesiones | Si al entrar la clave llega en un formato que no es texto, el usuario del Super Admin responde con un error distinto al de los demás. Así, alguien sin cuenta puede averiguar cuál es el usuario del Super Admin (no su clave). | A5 |
| 78 | baja | Permisos por rol | Un coordinador que también es líder y tiene «Mis Líderes» apagado puede pasar igual a su panel de líder pidiéndolo directo al servidor: la regla de no dejarlo pasar solo está en la pantalla. | A10 |
| 79 | baja | Costos y abuso | Cada intento de entrar con un usuario inventado deja una fila guardada por un día en la parte compartida de la base. Con muchos intentos sin cuenta, esa tabla crece sin tope y su limpieza se vuelve más pesada para todas las campañas. | A5 |
| 80 | baja | Respaldos | De cada campaña se guardan solo los 60 respaldos más nuevos. Un Admin con el código puede llenar ese tope con respaldos nuevos y hacer que se borre solo el que se guardó antes de «Borrar TODO», con lo que la campaña ya no se recupera desde ahí. | A6 |
| 81 | baja | Aislamiento entre campañas / Datos sensibles | Con «Verificar antes de integrar», el Admin de la campaña que verifica ve en el historial de sus digitadores la cédula y el nombre de las personas de la otra campaña que ellos decidieron. Lo sigue viendo después de que el Super Admin apaga la verificación o suspende la campaña de origen. | A6 |
| 82 | baja | Costos y abuso | El cupo de Google del mes es uno para toda la plataforma. El Admin de una campaña puede gastarlo entero con las búsquedas de puestos (sin freno y sin reusar lo ya buscado), y las demás campañas se quedan sin Google hasta el mes siguiente. No pasa del tope en dólares. | A9 |
| 83 | baja | Permisos por rol | Un afiliado eliminado puede volver a entrar si un digitador lo registra como líder: no le sale al Admin en «Por revisar» (solo en «Volvieron a entrar», sin cómo ni quién) y, en modo planilla, entra sin que el Admin lo marque, al contrario de lo que promete la regla de eliminados. | A10 |
| 84 | baja | Datos sensibles | La búsqueda y algunas listas (líderes, coordinadores, afiliados de un líder) devuelven el dato de «restaurado por» tal como está guardado. En lo restaurado antes del 27 nov ahí está el usuario del Super Admin, que una campaña nunca debe ver (la ficha sí lo tapa). | A10 |
| 85 | baja | Aislamiento entre campañas | La lista de barrios es una para todas las campañas. Un barrio que escribe cualquier usuario de una campaña queda al momento en la lista que ven y escogen las demás, sin revisión del Super Admin ni tope: se puede llenar de nombres falsos o de texto que no es un barrio. | A9 |
| 86 | baja | Aislamiento entre campañas | Con «Verificar antes de integrar», si el origen cambia los datos o la foto de una persona aprobada mientras la integración está copiando, a la campaña destino le llega lo cambiado y no lo que se aprobó. | A6 |
| 87 | baja | Archivos / Costos y abuso | Un archivo de censo con la cabecera alterada o incompleta (lo sube el Super Admin) deja al servidor trabajando sin parar o sin memoria, y lo sienten todas las campañas: el lector cree lo que dice la cabecera sin compararlo con el tamaño real del archivo. | A11 |
| 88 | baja | Costos y abuso / Descargas e informes | Las descargas grandes de Excel y la lectura de los Excel que se suben usan turnos para todo el servidor, sin reparto por campaña y sin soltar el turno de quien ya se fue. Una persona de una campaña puede dejar esperando las descargas de todas las campañas sin leer lo que pidió, y una campaña con muchas subidas deja esperando las de las demás. | A4 |
| 89 | baja | Archivos | El permiso para subir la foto de un registro digitado vale 10 minutos y apunta al mismo lugar donde queda guardada la foto. Quien lo pidió (coordinador, ayudante o digitador) puede cambiar la foto después de que el registro se verificó, mientras el permiso no vence. | ya (n.º 103) |
| 90 | baja | Permisos por rol / Servidor y montaje | En las instalaciones que se venden (CLIENT_MODE), las herramientas que son solo del dueño (Credenciales, Revisión de fotos, Censo, los interruptores de lo que ven los líderes y la distancia con Google) se esconden en la pantalla, pero el servidor se las sigue dando al Admin del cliente si las pide directo. | A7 |
| 91 | baja | Entrada y sesiones / Servidor y montaje | Si una campaña queda en la lista del servidor sin su tabla de cuentas (un momento al crearla o al borrarla, o si eso falla a medias), nadie de ninguna campaña puede entrar en ese servidor; solo el Super Admin. | A5 |
| 92 | baja | Permisos por rol | En Transporte, una entrega que llega con la hora del celular de ayer cuenta en los totales, pero no bloquea la placa: el punto puede entregar otra vez el mismo carro ese día. | A8 |
| 93 | baja | Permisos por rol | En Transporte, el punto puede entregar dos veces la misma placa en el día si al entregar escoge un carro de los que esperaban con otra placa: la regla «una placa, un solo líder en el día» se revisa con la placa equivocada. | A8 |
| 94 | baja | Permisos por rol | Quitar un digitador pide el código de seguridad en su pantalla, pero desde Credenciales el Admin hace exactamente lo mismo sin el código (borra la cuenta, sus asignaciones y libera el cupo). | A7 |
| 95 | baja | Entrada y sesiones | Si una cuenta se quita justo cuando otra persona le cambia el plazo, la suspende o la reactiva, o le da clave nueva, la cuenta vuelve a existir. | A5 |
| 96 | baja | Pantallas / Entrada y sesiones | Si «Entrar como soporte» termina de golpe porque la campaña o la cuenta ya no existe, la pantalla vuelve a la entrada, pero el pase del Super Admin queda guardado en ese navegador y su sesión sigue abierta. | A5 |
| 97 | informativa | Aislamiento entre campañas / Datos sensibles | Al verificar personas de otra campaña, el aviso «el mismo celular (o la misma dirección) lo tienen N personas» cuenta también a personas que la otra campaña ya quitó. El verificador solo ve el número, no quiénes son. | A6 |
| 98 | por validar | Servidor y montaje | La conexión del servidor a la base va cifrada, pero no revisa que del otro lado esté de verdad la base. Si ese camino pasa por una red donde alguien pueda meterse, podría leer o cambiar lo que pasa. | A11 |
| 99 | por validar | Entrada y sesiones | El tope de intentos por conexión depende de un dato de red que pone Railway. Si Railway deja pasar ese dato como lo manda quien pide, alguien sin cuenta podría apagar ese tope (el de 5 intentos por usuario sigue). | A5 |
| 150 | alta | Aislamiento entre campañas / Archivos | El Admin de una campaña puede ver y borrar fotos de otra campaña: al crear una persona por una ruta directa, el servidor guarda tal cual el camino de la foto que se le mande, y después la lee o la borra sin revisar que sea de la misma campaña. Le basta saber la cédula de un afiliado de la otra campaña (no pasa en las campañas Edil). | A1 |
| 151 | media | Costos y abuso | Una ruta que ninguna pantalla usa manda todas las personas de la campaña en una sola respuesta, sin tope. Medido con 287 mil personas: 150 MB en 4 segundos, los demás esperan casi 2 segundos y la memoria del servidor sube unos 600 MB; varias a la vez pueden tumbarlo para todas las campañas. Lo puede pedir un Admin (no en las Edil). | A1 |
| 152 | media | Costos y abuso / Entrada y sesiones | Los avisos en vivo de Transporte no tienen tope de conexiones ni vida máxima: la cuenta de un punto (compartida entre voluntarios), un Visor o el Admin pueden dejar abiertas las que quieran, y una conexión que no lee va guardando en la memoria del servidor de todas las campañas cada aviso que le llega. Además, siguen abiertas y recibiendo avisos aunque al punto le cambien la clave. | A8 |
| 153 | baja | Costos y abuso / Permisos por rol | La cuenta de un punto puede mandar avisos sin tope (guardando la misma foto una y otra vez) y con eso dejar quieta la pantalla «El día» del Admin y los Visores, o ponerla a recalcular todo el día varias veces por segundo. | A8 |
| 154 | baja | Costos y abuso | Una campaña suspendida sigue corriendo cada noche «Distancia a pie»: gasta el cupo de Google de toda la plataforma y manda a Google direcciones de una campaña que ya no debería trabajar. Una corrida empezada antes de suspenderla tampoco se detiene. | A9 |
| 155 | informativa | Servidor y montaje (QA) | La QA que escribe deja en el servidor de prueba de quien la corre el censo de mentira que sube, en vez de devolver el que había. Solo afecta el equipo de quien corre la QA. | A11 |
| 156 | media | Costos y abuso | Dos rutas que ninguna pantalla usa mandan todos los afiliados de la campaña en una sola respuesta, sin tope, y las puede pedir un Visor, un Supervisor o el Revisor de fotos. Medido con 286 mil afiliados: el servidor de todas las campañas deja de contestar de 10 a 13 segundos por pedido y toma 1,4 GB de memoria que no suelta; unos pocos pedidos pueden tumbarlo. | A3 |
| 157 | media | Permisos por rol | Si el Super Admin suspende una campaña (o le cambia el código de seguridad, le quita el censo o le pide los 2 pasos) justo cuando el Admin de esa campaña guarda algo en Planillas, el guardado del Admin lo deshace: la campaña sigue activa aunque al Super Admin se le muestre suspendida. El Admin lo puede provocar repitiendo guardados que no cambian nada. | A7 |
| 158 | baja | Entrada y sesiones / Permisos por rol | Si en Organización alguien borra un afiliado, líder o coordinador justo cuando otra persona lo está editando, vuelve a aparecer (el afiliado, sin pasar por «Por revisar»); y si dos cambian a la misma persona a la vez, se pierde lo que hizo uno (la foto o la aprobación). | A7 |
| 159 | baja | Costos y abuso / Permisos por rol | La cuenta de un punto de transporte puede mandar pedidos de carros sin tope, y cada uno hace sonar con urgencia el celular de cada Admin de la campaña. Con un programa, los celulares de los Admin suenan sin parar hasta que apagan los avisos de EVE, y ahí dejan de ver los pedidos de verdad. | A8 |
| 160 | baja | Aislamiento entre campañas / Archivos | Si el Super Admin restaura un respaldo de una campaña de origen hecho antes de los arreglos del 24 y 28 nov, en el siguiente reinicio del servidor lo que se aprobó en esa época queda «verificado» para la campaña destino de hoy, aunque nadie de ese destino lo revisara y aunque la foto, el nacimiento o el sexo hayan cambiado. Al integrar, esas personas pasan como verificadas. | A6 |
| 161 | alta | Costos y abuso | Al ordenar una dirección corregida, una forma especial de texto hace que el servidor tarde mucho más de lo normal (crece con el cuadrado del largo). Un Pedagogo de líderes, con una sola visita, puede dejar al servidor de todas las campañas sin contestar a nadie: medido, 14 segundos con un texto de 80 mil caracteres, y serían horas con lo máximo que se acepta. | A1 |
| 162 | media | Costos y abuso | Una ruta vieja de Llamadas que ninguna pantalla usa manda todos los afiliados de la campaña en una sola respuesta, sin tope. Medido con 286 mil afiliados: 207 MB en 23 segundos, los demás esperan hasta 11 segundos y la memoria del servidor sube a 1,8 GB y no baja. La puede pedir el Admin de cualquier campaña. | A3 |
| 163 | media | Costos y abuso / Permisos por rol | El Pedagogo de líderes puede guardar visitas con textos de varios MB (la observación y el estado no tienen tope, y el estado tampoco se revisa). Cada vez que el Admin, el Supervisor o el Visor abren Visitas, el servidor de todas las campañas arma todo eso: con 30 notas, unos 120 MB y 400 MB más de memoria. Es lo mismo que ya se arregló en las marcas de Pedagogía de Afiliados (n.º 63). | A2 |
| 164 | media | Costos y abuso / Permisos por rol | El Llamador puede guardar llamadas con notas de varios MB, sin tope de largo ni de cuántas, y después pedir él mismo el historial de ese afiliado, que las trae todas enteras. Con 30 notas, unos 120 MB por pedido y unos 450 MB más de memoria en el servidor de todas las campañas. | A2 |
| 165 | media | Respaldos / Costos y abuso | Los respaldos se arman enteros en la memoria del servidor. Con notas de visita enormes (que casi no pesan en la base), el respaldo de esa campaña falla, y con él cualquier borrado que pide respaldo antes: el Admin no puede borrar esas notas. El de la noche junta todas las campañas en uno solo, así que falla para todas mientras esas notas existan. | A2 |
| 166 | media | Respaldos / Servidor y montaje | Si una restauración trae un afiliado marcado «para eliminar» por un Pedagogo de afiliados que ya no está en la campaña, en el siguiente reinicio el servidor no arranca para ninguna campaña hasta que alguien arregle esa fila a mano en la base. Pasa con restauraciones normales del Super Admin hechas en cierto orden. | A6 |
| 167 | alta | Costos y abuso | Un coordinador o un ayudante puede guardar una dirección con una forma especial de texto (no tiene tope de largo). Desde entonces, cada vez que el Admin o el verificador abren Verificar, el servidor de todas las campañas deja de atender varios segundos (medido: hasta 10 s), y la pantalla para quitar ese registro también lo dispara. En main de hoy también lo puede guardar el líder que digita. | A1 |
| 168 | alta | Costos y abuso | Una ciudad escrita con una forma especial de texto hace que el servidor tarde con el cuadrado del largo al leerla, y mientras tanto no atiende a ninguna campaña (medido: más de 1 s por pedido, y crece con el largo). La pueden guardar roles de menos confianza (digitador, coordinador o ayudante) y vuelve a pasar cada vez que se relee (Ciudades del Super Admin, integrar, verificar). | A1 |
| 169 | media | Costos y abuso | El nombre de un grupo no tiene tope de largo y la lista de Coordinadores lo repite una vez por cada coordinador. Con un nombre de varios MB que pone un Supervisor, cada apertura de esa lista pesa cientos de MB: medido con 60 coordinadores, 280 MB; la memoria del servidor de todas las campañas subió a 1,5 GB y las demás esperaron 1,5 s. | A2 |
| 170 | media | Respaldos / Costos y abuso | Una descarga de Excel que alguien de la campaña abre y no termina de leer deja sus tablas tomadas sin tiempo máximo. Mientras tanto, borrar o restaurar esa campaña (Super Admin) se queda esperando sin fin, y la restauración además frena cualquier otra restauración. Suspender la campaña no corta esa descarga. | A4 |
| 171 | media | Costos y abuso | El Admin de una campaña puede dejar decenas de miles de ciudades inventadas. Cada vez que el Super Admin abre su panel o la pantalla Ciudades, el servidor de todas las campañas deja de atender mientras las revisa (medido: 19,5 s con 40 mil y 27 s con 60 mil). | A9 |
| 172 | media | Costos y abuso | El Admin de una campaña puede dejar miles de barrios nuevos en la lista que comparten todas. Después, la vista previa de «Cargar la lista de barrios por Excel» del Super Admin tarda con el cuadrado de la lista y deja sin atender a todas las campañas (medido: 18 s con 40 mil barrios); «Cargar» lo repite. | A9 |
| 173 | media | Costos y abuso / Permisos por rol | «Pedir paquete» en la verificación en equipo espera un candado sin tiempo máximo y, mientras tanto, ocupa una de las conexiones que comparten todas las campañas. Un digitador con permiso de verificar, pidiendo muchos a la vez, ocupó 53 de las 60 por decenas de segundos. Que eso cuelgue del todo a las demás campañas no quedó medido aparte. | A4 |
| 174 | media | Costos y abuso / Lista blanca Edil | En una campaña Edil, cualquier cuenta (aun con la campaña suspendida) puede mandar pedidos con un camino armado de cierta forma, que el servidor revisa con un trabajo que crece con el cuadrado del largo antes de mirar permisos. Cada uno ocupa unos 90 ms el servidor de todas las campañas (unas 50 veces un pedido normal); con pedidos seguidos, las deja sin servicio. | A1 |
| 175 | baja | Costos y abuso | Dirección, correo, celulares, sexo y ciudad de una persona no tienen tope de largo. Un digitador puede guardar textos enormes, y las listas que leen otros (la del líder, cada 15 s, y las del Admin) crecen en la misma proporción. En la prueba, a ese tamaño, no se vio costo en el servidor. | A2 |
| 176 | baja | Respaldos / Costos y abuso | El índice de búsqueda de una campaña y el respaldo de la noche usan el mismo candado. Mientras alguien deja abierta una descarga sin leer, una campaña que se crea o se restaura no termina su índice y el respaldo de la noche de todas las campañas no se hace (y no se avisa hasta las 26 h). | A4 |
| 177 | baja | Costos y abuso | Mientras el Super Admin restaura una campaña en uso, si coincide con una lectura larga, los pedidos de sus coordinadores pueden llenar las conexiones que comparten todas las campañas y dejar a las demás sin respuesta más de 10 s. Es raro: tienen que coincidir tres cosas. | A4 |
| 178 | por validar | Costos y abuso / Servidor y montaje | Cada campaña que espera el candado del índice de búsqueda tiene tomada, sin tiempo máximo, una de las 60 conexiones que comparten todas; al arrancar el servidor son todas las campañas a la vez. | A4 |
| 179 | baja | Respaldos / Aislamiento entre campañas | Al restaurar una campaña vuelven las suscripciones a avisos del celular que había en el respaldo, aunque ese navegador ya se haya pasado a una cuenta de otra campaña. Desde entonces, los avisos de Transporte de la campaña restaurada (nombre del punto, cuántos carros, la nota y la respuesta del Admin) también le llegan a ese celular, hasta que vuelva a abrir Transporte. | A6 |
| 180 | baja | Datos sensibles / Permisos por rol | El Pedagogo de líderes recibe la ficha entera de sus líderes y de sus coordinadores (correo, fecha de nacimiento, sexo, segundo celular y ubicación) y los usuarios de entrada de cuentas de digitador, que su pantalla no usa. Es dentro de la misma campaña y solo de lectura. | A10 |
| 181 | por validar | Costos y abuso | La «Distancia a pie» de cada noche corre las campañas una tras otra sin aislarlas: si la de una falla (algo que el Admin de una campaña puede provocar con sus propios datos), las campañas que vienen después se quedan sin su corrida esa noche. | A9 |
| 182 | baja | Datos sensibles / Permisos por rol | El Pedagogo de afiliados recibe la ficha entera de sus líderes y de sus coordinadores (correo, fecha de nacimiento, sexo, segundo celular y ubicación) y los usuarios de entrada de otras cuentas (digitadores y, en lo restaurado de ciertas fechas, el del Super Admin), que su pantalla no usa. Es dentro de la misma campaña y solo de lectura. | A10 |

## Al final

Con las 11 tandas en main, la revisión final «a fondo» del plan de seguridad (fase 4): dos veces, antes de montar con
datos reales. Lo que encuentre, por el mismo camino.
