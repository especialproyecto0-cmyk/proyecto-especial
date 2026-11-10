# 0009. Contactos del Visor y «Del Visor» del Admin (con envío en bloque)

- Estado: Aceptado (10 nov 2026). Completa [0006](0006-libreta-del-visor.md) (la tercera pestaña de «Mi
  libreta»). Ver `docs/contexto.md`, punto 36 («Contactos»).

## Contexto

El Visor (el jefe o su asistente) conoce gente en la calle y en reuniones que no está en EVE. Quiere
guardarla con su foto y, cuando sirva, pedir que entre como afiliado. El Visor no cambia datos de la
campaña: lo que manda lo decide el Admin. El usuario pidió (10 nov) **mandar varios a la vez**: después de
una reunión con 20 personas nuevas, no uno por uno.

## Decisión

- **Tabla de la campaña `notebook_contacts`** (`backend-eve/src/notebook/notebook.entities.ts`).
  - Cada contacto es del Visor que lo guardó (`ownerUserId`) y lleva `clientId`, para que lo guardado sin
    señal entre una sola vez.
  - Guarda nombres, apellidos, celular, cédula (opcional), dónde lo conoció, nota y foto (en
    `c<campaña>/libreta/contacto-<id>/`).
  - Sin llaves foráneas, como el resto de la libreta.
- **Los de fuera de una reunión pasan solos a Contactos** (`clientId` `g-…`, con la reunión como «dónde lo
  conoció»).
  - Si se quitan de la reunión antes de mandarlos, salen también de Contactos.
  - Llegan con el nombre entero en «Nombres»: para mandarlos hacen falta los apellidos y la cédula.
- **«Pasar a afiliado», uno o varios** (`POST /notebook/contacts/send`): un líder para todos los marcados
  (decisión del usuario).
  - No se van los que no tienen cédula o apellidos, los que ya están en EVE, los que ya esperan y la cédula
    repetida en lo marcado. El resultado dice cuáles y por qué.
  - Mientras espera, el Visor no lo cambia; lo puede «Retirar».
- **«Del Visor»** (Validación del Admin, `/visor-contacts`, cada ruta con `@Roles('admin')`): sale solo
  mientras hay algo por revisar, y solo donde hay Visor (no en una Edil).
  - El Admin solo ve lo que le mandaron (con su nota y foto), nunca el resto de la libreta.
  - Revisión de cada uno: si ya está en EVE, si sale en el censo (con la mesa), si ya se había eliminado
    (ADR 0008) y si la cédula se repite.
  - **Agregar o no agregar, uno o varios a la vez**, y puede cambiar el líder de cualquiera.
  - Agregar usa `AffiliatesService.create` (reglas de siempre: repetidos, cruces, rastro de eliminados),
    con «Digitado por <Visor> (Visor)».
  - Un cruce queda como «No se agregó: ya es afiliado de otro líder» y en el reporte de Cruces.
  - «No agregar» lleva motivo: No vota aquí, Ya está en EVE, Datos incompletos, Otro.
- **El Visor ve cómo quedó cada uno**: «Esperando al admin», «Ya es afiliado de X», «No se agregó: motivo».
- **Sin señal**: un contacto nuevo queda en el equipo y se sube solo (`utils/notebookSync.js`). La foto
  necesita señal.
- **Escala**:
  - las listas van de a 30;
  - se manda hasta 500 por llamada y el Admin decide hasta 200 por llamada (las pantallas parten lo que
    sobra);
  - las búsquedas por cédulas van por partes (`shared/in-parts.ts`).

## Alternativas

- Que el Visor agregue afiliados directo: el Visor no cambia datos de la campaña.
- Cada contacto con su líder al mandar varios: más lento; el usuario prefirió un líder para todos (el Admin
  lo cambia si hace falta).
- Mezclar los de fuera de las reuniones y los contactos en una sola tabla: los de fuera son parte de la
  lista de la reunión (su asistencia); se copian a Contactos para no escribirlos dos veces.

## Consecuencias

- Una tabla más en cada campaña, que entra sola en los respaldos. «Borrar TODO» no la borra, porque la
  libreta es del Visor.
- Las fotos de los contactos van en `c<campaña>/libreta/contacto-<id>/`, como las de las reuniones.
- Lo que el Admin agrega queda como cualquier afiliado nuevo (sale en Informes, Cruces y Censo).
