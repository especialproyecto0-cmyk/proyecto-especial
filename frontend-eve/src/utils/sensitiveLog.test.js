import { describe, expect, it } from 'vitest'
import {
  adminTiles,
  dayHeading,
  deviceLine,
  exportPayload,
  groupByDay,
  historyParams,
  rangeDays,
  timeText,
  warnTag,
  whenText,
} from './sensitiveLog.js'

// Sábado 14 de noviembre de 2026, 10:42 a. m. en Colombia
const NOW = new Date('2026-11-14T15:42:00Z')

describe('Historial: lo que avisa la vista previa', () => {
  it('un Excel: cuántas filas y qué columnas salieron (nunca los datos)', () => {
    const preview = { kind: 'excel', filename: 'General_de_Afiliados_2026-11-14.xlsx', columns: ['Nombre', 'Cédula', 'Celular'] }
    const built = {
      sheets: [
        {
          name: 'Afiliados',
          rows: [
            { Nombre: 'ANA', Celular: '300' },
            { Nombre: 'LUIS', Celular: '301' },
          ],
        },
      ],
    }
    const payload = exportPayload({ preview, built, options: {}, action: 'descargar', screen: 'Informes' })
    expect(payload).toEqual({
      fileName: 'General_de_Afiliados_2026-11-14.xlsx',
      format: 'excel',
      action: 'descargar',
      rows: 2,
      columns: ['Nombre', 'Celular'],
      screen: 'Informes',
    })
    expect(JSON.stringify(payload)).not.toContain('ANA')
  })

  it('un PDF grande: el total de filas, y las columnas que se dejaron', () => {
    const preview = { kind: 'pdf', filename: 'lista.pdf', columns: ['Nombre', 'Celular', 'Dirección'] }
    const built = { partial: { rows: 300, total: 12430 } }
    const payload = exportPayload({ preview, built, options: { columns: { hidden: ['Dirección'] } }, action: 'imprimir' })
    expect(payload.rows).toBe(12430)
    expect(payload.columns).toEqual(['Nombre', 'Celular'])
  })

  it('sin filas no se avisa nada', () => {
    expect(exportPayload({ preview: { kind: 'empty', filename: 'x.xlsx' }, action: 'descargar' })).toBeNull()
  })
})

describe('Historial: fechas en Colombia', () => {
  it('los rangos de «Fechas»', () => {
    expect(rangeDays('7', NOW)).toEqual({ from: '2026-11-08', to: '2026-11-14' })
    expect(rangeDays('30', NOW)).toEqual({ from: '2026-10-16', to: '2026-11-14' })
    expect(rangeDays('month', NOW)).toEqual({ from: '2026-11-01', to: '2026-11-14' })
    expect(rangeDays('all', NOW)).toEqual({ from: null, to: null })
    expect(rangeDays('custom', NOW, { from: '2026-10-01' })).toEqual({ from: '2026-10-01', to: null })
  })

  it('hoy, ayer y los demás días', () => {
    expect(dayHeading('2026-11-14', NOW)).toBe('Hoy · sábado 14 de noviembre')
    expect(dayHeading('2026-11-13', NOW)).toBe('Ayer · viernes 13 de noviembre')
    expect(dayHeading('2026-11-11', NOW)).toBe('Miércoles 11 de noviembre')
    expect(dayHeading('2025-12-31', NOW)).toBe('Miércoles 31 de diciembre de 2025')
  })

  it('la hora y el cuándo', () => {
    expect(timeText('2026-11-14T15:42:00Z')).toBe('10:42 a. m.')
    expect(timeText('2026-11-14T23:05:00Z')).toBe('6:05 p. m.')
    expect(whenText('2026-11-14T15:42:00Z', NOW)).toBe('Hoy, sábado 14 de noviembre, a las 10:42 a. m.')
  })

  it('agrupa por día de Colombia (las 11 p. m. del viernes siguen siendo viernes)', () => {
    const groups = groupByDay(
      [
        { id: 3, at: '2026-11-14T15:00:00Z' },
        { id: 2, at: '2026-11-14T04:00:00Z' },
        { id: 1, at: '2026-11-13T12:00:00Z' },
      ],
      NOW,
    )
    expect(groups.map((g) => [g.label, g.entries.map((e) => e.id)])).toEqual([
      ['Hoy · sábado 14 de noviembre', [3]],
      ['Ayer · viernes 13 de noviembre', [2, 1]],
    ])
  })
})

describe('Historial: cómo se ve', () => {
  it('el equipo', () => {
    expect(deviceLine({ device: 'computer', os: 'Windows', browser: 'Chrome' })).toBe('Computador con Windows · Chrome')
    expect(deviceLine({ device: 'phone', os: 'iPhone', browser: 'Safari' })).toBe('iPhone · Safari')
    expect(deviceLine({ device: null })).toBe('')
  })

  it('las marcas que avisan', () => {
    expect(warnTag('Con celular y dirección')).toBe(true)
    expect(warnTag('Con claves')).toBe(true)
    expect(warnTag('Sin celular ni dirección')).toBe(false)
    expect(warnTag('12.430 personas')).toBe(false)
  })

  it('lo de arriba', () => {
    const tiles = adminTiles({ descarga: { count: 3, contact: 2, people: 0 }, borrado: { count: 2, contact: 0, people: 301 } })
    expect(tiles.map((t) => [t.label, t.value, t.sub])).toEqual([
      ['Descargas e impresiones', 3, '2 con celular o dirección'],
      ['Borrados', 2, '301 registros'],
      ['Cuentas y permisos', 0, 'Cuentas, claves y permisos'],
      ['Traspasos', 0, 'A otro líder, coordinador o digitador'],
    ])
  })

  it('los filtros como los pide el servidor', () => {
    expect(historyParams({ kind: 'borrado', who: 'laura', range: '7', q: '  general ' }, NOW)).toEqual({
      kind: 'borrado',
      who: 'laura',
      from: '2026-11-08',
      to: '2026-11-14',
      q: 'general',
    })
    expect(historyParams({ range: 'all', campaignId: 7, big: true }, NOW)).toEqual({ campaignId: 7, big: 'true' })
  })
})

describe('Historial: el aviso del Inicio', () => {
  it('quién, cuántas personas y qué datos; cuándo, qué y desde dónde', async () => {
    const { alertHeadline, alertDetail } = await import('./sensitiveLog.js')
    const e = {
      title: 'Descargó «General de Afiliados» en Excel',
      actorName: 'Laura Gómez',
      people: 12430,
      hasPhone: true,
      hasAddress: true,
      at: '2026-11-14T15:42:00Z',
      device: { device: 'computer', os: 'Windows', browser: 'Chrome' },
    }
    expect(alertHeadline(e)).toBe('Laura Gómez descargó 12.430 personas con celular y dirección')
    expect(alertHeadline({ ...e, title: 'Imprimió «Lista» en PDF', hasAddress: false })).toBe(
      'Laura Gómez imprimió 12.430 personas con celular',
    )
    expect(alertDetail(e, NOW)).toBe(
      'Hoy, sábado 14 de noviembre, a las 10:42 a. m. · «General de Afiliados» en Excel · Computador con Windows · Chrome',
    )
  })
})
