# 0008. El rastro de los afiliados eliminados (y la alerta si vuelven a entrar)

- Estado: Aceptado (10 nov 2026). Ver `docs/contexto.md`, punto 37. Ampliado por el ADR 0020 (punto 77): al integrar no entran salvo que el Admin
  los marque, y «Volvieron a entrar» pasó a ser Validación › Afiliados eliminados.

## Contexto

En Pedagogía de Afiliados se elimina a alguien (falleció, no vive aquí…). La persona queda en EVE
sin rol, y otro coordinador con Digitar (o un digitador) puede volver a digitarla «como si no hubiera
pasado nada». Hasta ahora EVE no guardaba quién se eliminó, cuándo ni por qué: solo sobrevivía la
marca de Pedagogía, que se reconectaba sin avisar.

El usuario quiere detectarlo **sin que lo vea quien digita**: que salga en la verificación (la del
verificador y la del Admin). Si es el Admin quien vuelve a subir a alguien (por Excel, o porque borró
la base y la sube otra vez), no es una alerta: «volvieron a entrar».

## Decisión

- Tabla nueva de cada campaña, `affiliate_removals` (`backend-eve/src/affiliates/affiliate-removal.entity.ts`),
  sin llaves foráneas: guarda cómo estaba ese día (nombre, líder, coordinador), de dónde
  (`pedagogia`, `ficha`, `lista`), el motivo (opcional; en Pedagogía, el del pedagogo, con la ronda y
  quién lo marcó), quién lo eliminó y cuándo. Si vuelve a entrar: cuándo, cómo (`admin` o `digitado`),
  quién y si el Admin ya lo revisó (`reviewedAt`). Índices por cédula y por lo pendiente.
- **Solo cuentan las eliminaciones de un afiliado puntual**: Pedagogía de Afiliados, eliminar uno
  desde su ficha y «Borrar Afiliados por lista de cédulas». Los que se van al borrar a su líder o a su
  coordinador no dejan rastro. **«Borrar TODO» vacía la tabla**: si se borra la base y se sube otra
  vez, no hay nada que avisar.
- Motivo opcional al eliminar desde la ficha o por lista (Falleció, No vive aquí, Otro compromiso,
  No lo ubican, Repetido o error, Otro, y una nota corta), en la ventana de la app.
- **Quien digita no ve nada**: ni el coordinador ni el digitador (al revisar la cédula, al guardar,
  en su planilla ni en sus filas). El servidor no se lo manda.
- **Dónde sale**:
  - Verificación de lo que digitan los coordinadores: alerta `removed_before` (roja) «Ya se eliminó
    como afiliado el 3 nov 2026 · Pedagogía de Afiliados (Ronda 1): No vive aquí · lo marcó Ana»,
    y el motivo de rechazo «Ya se había eliminado como afiliado».
  - Planillas, para el Admin: «⚠ N ya se habían eliminado» en la planilla, el detalle en cada persona y
    el aviso antes de integrar. Lo que el Admin integra queda revisado (ya lo vio).
  - Lo que entra sin verificación (digitador en modo directo): queda pendiente para el Admin en
    Validación › «Volvieron a entrar» (la opción sale solo mientras haya alguno), con «Dejarlo» o
    «Eliminar otra vez» (con el mismo motivo).
  - Lo que sube o crea el Admin (Excel, manual): sin alerta; el resultado del Excel dice «N volvieron
    a entrar» y queda revisado.
  - En la ficha (Admin y Supervisor): «⚠ Se eliminó antes como afiliado», con lo que pasó.
- Rutas `/affiliate-removals/*`, cada una con su `@Roles` (Admin; la de la ficha, también Supervisor).
- Escala: las búsquedas por lista de cédulas van por partes (`shared/in-parts.ts`); la lista del Admin
  va de a 30, con buscador.

## Alternativas

- Mostrarle el aviso a quien digita: el usuario no quiere que el coordinador lo vea.
- Bloquear que vuelva a entrar: a veces es correcto (se eliminó por error, volvió a vivir aquí); decide
  el verificador o el Admin.
- Guardar el rastro en la persona (una columna): se perdería el historial y el detalle de cada vez.
- Contar también las eliminaciones en cascada (al borrar un líder o coordinador): serían miles de
  avisos que no son de alguien puntual.

## Consecuencias

- Una tabla más en cada campaña, que entra sola en los respaldos y se vacía con «Borrar TODO».
- Una consulta más (por partes) al verificar, al revisar planillas y en las cargas del Admin.
- Si se restaura un respaldo, vuelve el rastro que tenía ese respaldo.
