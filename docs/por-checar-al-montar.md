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
- [ ] **CloudFront para las fotos** (por definir el detalle). Hoy las fotos se
      sirven directo del bucket de Amazon con enlaces firmados que duran 2
      horas (`backend-eve/src/storage/photo-storage.ts`, `photoViewUrl`).
      CloudFront (la red de distribución de Amazon) iría delante del bucket:
      fotos más rápidas y transferencia más barata cuando muchos las miran,
      con el bucket cerrado al público. Hay que crearlo en AWS y cambiar el
      código para que firme los enlaces de CloudFront en vez de los de S3.
- [ ] **Bucket de respaldos** (`S3_BUCKET_RESPALDOS`): revisar que no tenga una
      regla propia de vencimiento que choque con la de la app (la app ya
      borra sola: los de cada noche se guardan 14; los manuales y los de
      «antes de…», 30 días y máximo 60; ver
      `backend-eve/src/backups/backup-format.ts`).

## Datos para llevar al servidor nuevo

- [ ] **La lista de barrios ya revisada, sin las correcciones.** En el
      servidor de pruebas se limpiaron ~500 «Por revisar» y la lista quedó
      mucho más completa que los 121 iniciales. La idea: que el servidor nuevo
      arranque con esa lista (todos en «La lista», «Por revisar» en 0) y sin
      las correcciones (los alias de «Unir»/«Corregir»), porque con la lista
      completa lo nuevo llega con menos errores. Lo propuesto (falta hacerlo):
      en Super Admin › Barrios, «⬇ Descargar la lista» (un Excel con una
      columna BARRIO) en el servidor de ahora y «⬆ Cargar una lista» en el
      nuevo (muestra cuántos quedan antes de confirmar; la lista queda igual al
      archivo). Otra forma: pasar el archivo y dejarlo como lista inicial en
      `backend-eve/src/neighborhoods/neighborhood-names.ts` (solo entra si la
      tabla de barrios está vacía, o sea en un servidor nuevo).

## Funciones que quedaron para después

- [ ] **Datos personales en las tarjetas del Pedagogo de Afiliados**
      (dirección, teléfono): se dejó en «todavía no».

## A futuro (solo si la base crece mucho)

- [ ] Los respaldos se arman completos en la memoria del servidor y se suben
      de una sola vez (y al restaurar se leen completos). Va bien hasta varios
      millones de registros (una campaña de 300.000 afiliados ≈ 35–70 MB por
      respaldo). Si algún día fueran decenas de millones, cambiarlo para que se
      suba por partes mientras se genera.
