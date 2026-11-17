# 0013. Recuperar una cuenta eliminada con su mismo usuario e historial

- Estado: Aceptado (17 nov 2026). Ver `docs/contexto.md`, punto 49, y la maqueta
  https://claude.ai/artifact/AuX58XrAM8ReAioxAFvUA1 (privada).

## Contexto

Las cuentas de staff (pedagogos, llamador, supervisor, visor, revisor, digitador, ayudante) no tienen cédula
real: EVE les pone una identificación interna (PED-…, LLA-…). Al eliminar una, se borraba la cuenta y lo que
hizo quedaba amarrado a esa identificación. Si la persona volvía, había que crearla otra vez: nacía otra
identificación con otro usuario (ej. «maria.pedagogo2»), su historial quedaba partido y había que asignarle
todo de nuevo. «Suspender» ya conservaba todo, pero había que escogerlo antes.

Pedido del usuario (17 nov 2026): si elimina a 3 pedagogos y vuelven, que tengan el mismo usuario. Con la
maqueta decidió:

- solo para los roles sin cédula real (líderes y coordinadores ya vuelven con su cédula al darles credenciales);
- contraseña nueva al recuperar;
- «Borrar TODAS las credenciales» también deja las de staff para recuperar;
- sin «Borrar para siempre».

## Decisión

- **Una tabla por campaña**, `removed_users` (`backend-eve/src/users/removed-account.entity.ts`). Eliminar
  una cuenta de staff la mueve de `users` a esa tabla en una sola transacción (`RemovedAccountsService.archive`),
  con su id de antes, su identificación, su usuario, su rol, su nombre y quién la eliminó. Así:
  - no puede entrar (el login busca en `users`), y las listas y conteos de hoy no cambian;
  - su persona y todo lo que hizo se quedan donde estaban (notas, fotos, llamadas, lo digitado);
  - las asignaciones de pedagogos y llamadores se quedan donde están y vuelven solas. Las del digitador se le
    quitaban al eliminarlo (para que no estorben) y se siguen quitando, pero se guardan en la fila y vuelven al
    recuperarlo, menos las de coordinadores o líderes que ya no existen.
- **El usuario queda reservado**: `TenancyService.isUsernameTakenElsewhere` y `usernamesTakenElsewhere`
  cuentan también los usuarios de `removed_users` de todas las campañas, así nadie más recibe ese usuario. Al
  restaurar un respaldo también se revisan.
- **Recuperar** (`RemovedAccountsService.recover`) vuelve a crear la fila en `users` con su mismo id (la Libreta
  del Visor va por él), su usuario y su identificación, una contraseña nueva (se muestra una vez) y la sesión
  de antes cerrada (sube `sessionVersion`). No se recupera si su usuario lo tiene otra cuenta, si es un
  digitador y el cupo está lleno, o si es un ayudante y su coordinador ya no está.
- **Rutas** (solo Admin): `/users/removed…` para Credenciales y `/digitizers/removed…` para Cargas › Digitadores
  (digitadores y ayudantes; también en una Edil). Lista por partes de a 50 con buscador; «similar» para
  preguntar «Ya existió» antes de crear una cuenta con el mismo nombre y rol.
- «Borrar TODAS las credenciales» pasa las de staff a `removed_users` con un solo INSERT … SELECT (sirve igual
  con miles) y borra las demás.
- «Borrar TODO» ya no borra la persona de una cuenta eliminada.
- Queda en el Historial de lo delicado: «Recuperó la cuenta de …», y eliminar dice «Queda en Eliminados».

## Consecuencias

- Las cuentas eliminadas antes de montar esto no se pueden recuperar: ya no existen.
- La tabla crece con cada cuenta de staff eliminada; son filas livianas (unos cientos en una campaña grande).
- Una cuenta eliminada guarda su usuario aunque nunca vuelva. Si hiciera falta liberarlo, sería a mano en la base.
