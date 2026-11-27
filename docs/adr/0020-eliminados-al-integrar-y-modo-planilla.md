# 0020. Los eliminados al integrar, Validación › Afiliados eliminados y el modo planilla por defecto

- Estado: Aceptado (27 nov 2026). Ver `docs/contexto.md`, punto 77; sigue al ADR 0008 (el rastro de los eliminados).
  Maqueta: https://claude.ai/artifact/4hQLad8fyXkQjc6u61gEe7 (privada).

## Contexto

Con el ADR 0008, quien verifica y el Admin ven «Ya se eliminó como afiliado…» cuando alguien vuelve a digitar a una
persona eliminada. Pero al integrar era todo o nada: en una planilla de digitador (sin verificador) el Admin veía el
aviso y, si integraba, la persona volvía a entrar con las demás; en una de coordinador, lo que el verificador había
aprobado entraba sin que el Admin pudiera dejarlo por fuera. Y solo había una lista de los que volvieron sin que nadie
los viera («Volvieron a entrar»), que salía mientras hubiera alguno.

El usuario (27 nov 2026): «tengo 20 para integrar, pero hay 1 que me sale que ya se había eliminado, ¿puedo integrar
los 19 y dejar ese por fuera?», «¿tengo la posibilidad de ver quién se eliminó y otra vez lo tengo en la base de datos
de manera masiva?» y «cuando yo desde el super admin habilito el modo planilla a esa campaña, quisiera que por defecto
se ponga EN planilla y que para cambiar al otro modo, pida la clave de seguridad».

## Decisión

- **Al integrar, el eliminado no entra salvo que el Admin lo marque.** La ventana «Integrar» muestra aparte a los que
  tienen el rastro abierto, con cuándo, dónde y por qué se eliminaron y quién los digitó, cada uno con «Que entre
  igual» sin marcar. Lo decide el servidor en el momento de integrar (`letIn`, por el id de la fila): lo que se eliminó
  mientras la ventana estaba abierta también queda por fuera. No es una lista que espera: el que queda por fuera se
  cierra como «No entró» (`result = 'left-out'`), sale en «⬇ No entraron» y el rastro sigue abierto (si lo vuelven a
  digitar, el aviso vuelve a salir).
- **Lo que aprobó el mismo Admin al verificar entra sin volver a preguntar**; lo que aprobó otro verificador sale en la
  ventana, sin marcar: la última palabra es del Admin.
- **Quien digita sigue sin ver el porqué** (ADR 0008): el digitador, el coordinador y el verificador ven «Lo dejó por
  fuera el Admin». El Admin ve «Lo dejaste por fuera: ya se eliminó…».
- **Validación › Afiliados eliminados, siempre a la vista** (reemplaza a «Volvieron a entrar»; la dirección vieja lleva aquí):
  «Por revisar» (lo que entró directo sin que nadie lo viera, con «Dejarlo» o «Eliminar otra vez»), «Volvieron a
  entrar» (todos, por cualquier camino) y «Siguen eliminados». Una persona sale una vez, con su última eliminación, en
  «Volvieron» si hoy es afiliado o en «Siguen» si no. Con buscador, filtros, el Excel de lo que se ve (al Historial) y
  «Eliminar otra vez» a varios: con el código de seguridad y un respaldo antes, como «Borrar por lista de cédulas».
  Cómo volvió cada uno se guarda en `affiliate_removals."returnedHow"`.
- **Modo planilla por defecto**: al prenderlo el Super Admin, la campaña queda «En planilla». Pasar a «Directo a la
  base» pide el código de seguridad (el mismo contador de intentos de siempre) y queda en el Historial; volver a
  planilla no lo pide. Las campañas que ya lo tenían prendido siguen como estaban.

## Alternativas

- Una lista aparte de «por aceptar» al integrar: el usuario aclaró que no («¿queda en otra lista y espera que yo la
  acepte otra vez?»); se decide en la ventana y queda cerrado.
- Que por defecto entren (y el Admin desmarque): el usuario no quiere volver a meterlos («lógicamente no la quiero
  volver a ingresar»).
- Pedir el código también para volver a planilla: no hace falta; planilla es lo más seguro.

## Consecuencias

- Un valor nuevo de `digitizer_drafts.result` (`left-out`) que cuentan los totales de «no entró» del coordinador, del
  verificador y de las planillas.
- Una columna nueva en el rastro (`returnedHow`), que se crea sola al arrancar.
- La lista y el Excel se arman con la última eliminación de cada persona: con decenas de miles de filas, primero se
  escoge la página y después sus líderes y coordinadores; el Excel lee con un cursor que planea para leerlo todo.
- Una ruta nueva que borra (`remove-again`), con su línea en Movimientos e Historial.
