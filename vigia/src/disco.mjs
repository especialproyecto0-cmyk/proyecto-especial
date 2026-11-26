// El disco de la base y su diario de cambios (WAL). En la prueba del 26 nov 2026 el disco de 500 MB se llenó con
// 182 MB de datos y 224 MB de diario, y Postgres se cayó: estas dos lecturas avisan antes.
//
// volumen: lo que dice Railway del disco ({ usadoMb, totalMb }), si hay token. Si no, se calcula con lo que pesa la
// base y el diario frente a DISCO_BASE_MB (aproximado: no cuenta otros archivos de Postgres).

const mb = (n) => Number(n).toLocaleString('es-CO', { maximumFractionDigits: 0 })

export function lecturasDeDisco({ volumen = null, baseMb = null, diarioMb = null, discoBaseMb = null, limites }) {
  let usado
  let total
  let origen
  if (volumen?.totalMb) {
    ;({ usadoMb: usado, totalMb: total } = volumen)
    origen = ''
  } else if (discoBaseMb && baseMb != null) {
    usado = baseMb + (diarioMb ?? 0)
    total = discoBaseMb
    origen = ' (calculado con la base y el diario)'
  } else return []

  const pct = (usado / total) * 100
  const lecturas = [
    {
      id: 'pg.disco',
      nombre: 'Disco de Postgres',
      unidad: '%',
      valor: pct,
      usado,
      total,
      detalle: `${mb(usado)} MB de ${mb(total)} MB (${mb(pct)} %)${origen}`,
      ...limites.disco,
    },
  ]
  if (diarioMb != null) {
    const libre = Math.max(0, total - usado)
    const valor = diarioMb + libre > 0 ? (diarioMb / (diarioMb + libre)) * 100 : 0
    lecturas.push({
      id: 'pg.diario',
      nombre: 'Diario de cambios de Postgres',
      unidad: '%',
      valor,
      detalle: `ocupa ${mb(diarioMb)} MB y quedan ${mb(libre)} MB libres en el disco`,
      ...limites.diario,
    })
  }
  return lecturas
}
