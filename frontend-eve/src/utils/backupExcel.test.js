import { describe, it, expect } from 'vitest'
import * as XLSX from 'xlsx'
import { backupText, bogotaDateTime, campaignSheets, campaignTables, campaignWorkbook } from './backupExcel.js'

const line = (obj) => `#${JSON.stringify(obj)}\n`
const header = {
  format: 'eve-respaldo',
  version: 1,
  id: '20261005-080000-auto-ab12',
  createdAt: '2026-10-05T08:00:00.000Z',
  kind: 'auto',
  reason: null,
  campaigns: [
    { id: 1, name: 'Principal', counts: {} },
    { id: 2, name: 'Edil', counts: {} },
  ],
}
const text = [
  line({ header }),
  line({ table: { section: 'global', name: 'voting_places', columns: ['key'], rows: 1 } }),
  '{"key":"P1"}\n',
  line({ table: { section: 1, name: 'persons', columns: ['cedula', 'firstName', 'lastName'], rows: 2 } }),
  '{"cedula":"1","firstName":"ANA","lastName":"RUIZ"}\n',
  '{"cedula":"2","firstName":"LUIS","lastName":null}\n',
  line({ table: { section: 1, name: 'leaders', columns: ['personCedula', 'coordinatorCedula', 'registeredAt'], rows: 1 } }),
  '{"personCedula":"2","coordinatorCedula":"1","registeredAt":"2026-10-05T13:30:00.123"}\n',
  line({ table: { section: 1, name: 'users', columns: ['id', 'personCedula', 'username', 'passwordHash', 'role'], rows: 1 } }),
  '{"id":1,"personCedula":"1","username":"ana","passwordHash":"$2b$10$x","role":"viewer"}\n',
  line({ table: { section: 2, name: 'persons', columns: ['cedula'], rows: 1 } }),
  '{"cedula":"9"}\n',
  line({ end: { tables: 5, rows: 6 } }),
].join('')

describe('Excel completo de una campaña (desde un respaldo)', () => {
  it('solo toma las tablas de esa campaña', () => {
    const { header: h, tables } = campaignTables(text, 1)
    expect(h.id).toBe(header.id)
    expect([...tables.keys()]).toEqual(['persons', 'leaders', 'users'])
    expect(campaignTables(text, 2).tables.get('persons').rows).toEqual([{ cedula: '9' }])
  })

  it('hojas en español, el nombre al lado de cada cédula, sin contraseñas', () => {
    const sheets = campaignSheets(campaignTables(text, 1).tables)
    expect(sheets.map((s) => s.name)).toEqual(['Líderes', 'Personas', 'Usuarios'])
    expect(sheets[0].rows).toEqual([
      ['Cédula', 'Nombre', 'Cédula coordinador', 'Coordinador', 'Registrado el'],
      ['2', 'LUIS', '1', 'ANA RUIZ', '2026-10-05 08:30'],
    ])
    expect(sheets[2].rows).toEqual([
      ['ID', 'Cédula', 'Nombre', 'Usuario', 'Rol'],
      [1, '1', 'ANA RUIZ', 'ana', 'Visor'],
    ])
    expect(JSON.stringify(sheets)).not.toContain('$2b$')
  })

  it('el libro trae un resumen y se puede escribir', () => {
    const { wb, campaign } = campaignWorkbook(XLSX, text, 1)
    expect(campaign.name).toBe('Principal')
    expect(wb.SheetNames).toEqual(['Resumen', 'Líderes', 'Personas', 'Usuarios'])
    const resumen = XLSX.utils.sheet_to_json(wb.Sheets.Resumen, { header: 1 })
    expect(resumen[0]).toEqual(['Campaña', 'Principal'])
    expect(resumen[2]).toEqual(['Motivo', 'Respaldo automático de la noche'])
    expect(resumen.slice(-3)).toEqual([
      ['Líderes', 1],
      ['Personas', 2],
      ['Usuarios', 1],
    ])
    expect(() => campaignWorkbook(XLSX, text, 7)).toThrow('no trae esa campaña')
  })

  it('lee el .gz tal cual se descarga', async () => {
    const gz = await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
    expect(await backupText(gz)).toBe(text)
  })

  it('fechas en hora de Colombia', () => {
    expect(bogotaDateTime('2026-10-05T03:15:00')).toBe('2026-10-04 22:15')
    expect(bogotaDateTime('2026-10-05T08:00:00.000Z')).toBe('2026-10-05 03:00')
    expect(bogotaDateTime('1990-05-01')).toBe('1990-05-01')
  })
})
