# 0022. Campos obligatorios a la medida de cada persona, suspender coordinadores y una sola forma de escribir los nombres

- Estado: Aceptado (13 dic 2026). Ver `docs/contexto.md`, punto 92, y la maqueta
  https://claude.ai/artifact/QLfmbdkje8UHypsp1andLN (privada).

## Contexto

Los campos obligatorios al digitar (punto 86) eran una regla por campaña con dos columnas: coordinadores (con su
ayudante y, desde el punto 91, los líderes que digitan) y digitadores. El usuario quiso poder hacerle una excepción a
una persona o a muchas («si a un líder le hago la excepción en algún campo, o x persona… masivo o algo así»), el enlace
a la ficha en «Líderes que digitan», y una sola forma de escribir los nombres. Antes de empezar preguntó qué pasa con
los líderes que digitan si suspende a su coordinador («se me puede olvidar»). Respuestas: «sí a todo», «mayúscula
primero» y «dale, haz todo como me recomiendas».

## Decisión

- **Tres columnas en la tarjeta:** Coordinadores (y su ayudante), Líderes que digitan y Digitadores. La de líderes
  nace igual a la de coordinadores (`readRequiredFields`: si no está guardada, copia la de coordinadores), para que nada
  cambie solo al montar.
- **A la medida de cada persona:** una tabla por campaña, `required_field_overrides` (grupo, cédula, campos en jsonb;
  única por grupo y cédula). Por cada campo: «Como todos» (no se guarda), «Pedirlo» o «No pedirlo». Lo que se le pide
  de verdad es lo de su columna, más lo que se le pide a él, menos lo que no (`effectiveFields`). Si todo vuelve a
  «Como todos», se borra la fila. El ayudante sigue lo de su coordinador (se busca con la cédula del coordinador).
- **Uno o muchos:** desde Coordinadores, Líderes que digitan y Equipo se marcan y «Campos obligatorios…»; también
  «Cambiar» en la fila. Va de a 1.000 (`OWN_BULK_MAX`) con avance, pide el código de seguridad de la campaña (el mismo
  de la tarjeta) y queda en el Historial con nombres y sin cédulas. El servidor solo guarda a quienes de verdad son del
  grupo (un líder que no es líder no se toca y se dice cuántos). La tarjeta plegada dice «A la medida de cada persona
  · N · Ver» y abierta los lista con «Cambiar» y «Volver a lo de todos».
- **Sin señal funciona igual:** la lista de cada persona viaja en su `me`, que ya se guarda en el equipo.
- **Suspender a un coordinador no apaga solo a sus líderes que digitan** (el permiso del líder es suyo), pero no se
  olvida: al suspender o eliminar en Credenciales a coordinadores con líderes que pueden digitar, la ventana pregunta
  «¿Qué hacemos con ellos?» («Que sigan digitando» / «Apagarles digitar también») y no deja seguir sin escoger. Apagar
  borra lo prendido uno por uno con ese coordinador y le quita la confianza; al reactivarlo no se prende solo. En
  «Líderes que digitan», la etiqueta «Su coordinador está suspendido» (o «se le venció la cuenta») y el aviso «N
  líderes siguen digitando aunque…  · Ver». Al quitarle digitar a un coordinador, sus líderes siguen, y se dice.
- **El ayudante sí se corta** con su coordinador suspendido: todas sus rutas responden «Tu coordinador está suspendido:
  no puedes digitar hasta que el admin lo reactive.» y vuelve solo al reactivarlo. La pantalla lo muestra aunque ya
  estuviera abierta.
- **Nombres en pantalla con mayúscula inicial** («María de la Cruz»; `titleCaseName`, que deja en minúscula de, del,
  la, y…). Solo cambia cómo se ve: en la base siguen igual, las búsquedas no cambian, lo que se escribe se guarda en
  mayúsculas y los informes, Excel, PDF y planillas siguen en mayúsculas (son documentos). `PersonLink` lo hace solo
  con lo que llega en mayúsculas (los rótulos como «Sin coordinador» no se tocan) y en los informes va `asIs`.

## Consecuencias

- Una tabla nueva por campaña, que el servidor crea al montar (`synchronize`); sin variables nuevas.
- Rutas nuevas, solo del Admin: `GET`/`POST /digitizers/required-fields/people` (el `POST` con el código de
  seguridad), `POST /leader-digit/of-coordinators` y `POST /leader-digit/off-for-coordinators` (en el retrato de
  permisos). En una Edil solo la columna de digitadores (lo de líderes no está en su lista blanca).
- Las pruebas de la QA que buscaban un nombre en mayúsculas en pantalla ahora lo buscan con mayúscula inicial.
