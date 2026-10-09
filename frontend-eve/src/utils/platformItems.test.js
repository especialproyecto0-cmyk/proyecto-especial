import { describe, it, expect } from 'vitest'
import {
  campaignOptionLabel,
  coordinatorItems,
  leaderItems,
  groupItems,
  parseCedulaList,
  invalidReasonText,
  conflictTexts,
  outcomeLabel,
  compareBlocker,
} from './platformItems.js'

describe('panel del Super Admin: textos de campañas y estructura', () => {
  it('la campaña con el usuario de su responsable', () => {
    expect(campaignOptionLabel({ name: 'Edil Carlos', responsible: { username: 'carlos.ruiz' } })).toBe('Edil Carlos · usuario carlos.ruiz')
    expect(campaignOptionLabel({ name: 'Edil Carlos', responsible: null }, '600 afiliados')).toBe('Edil Carlos · 600 afiliados')
  })

  it('coordinadores con su grupo, líderes con su coordinador, grupos con su código', () => {
    const structure = {
      groups: [{ code: 'R', name: 'GRUPO R' }],
      coordinators: [{ cedula: '1', name: 'ANA', groupCode: 'R' }],
      leaders: [{ cedula: '2', name: null, coordinatorName: 'ANA' }],
    }
    expect(coordinatorItems(structure)).toEqual([{ value: '1', label: 'ANA', sub: 'CC 1 · grupo GRUPO R' }])
    expect(leaderItems(structure)).toEqual([{ value: '2', label: '2', sub: 'CC 2 · coord. ANA' }])
    expect(groupItems(structure)).toEqual([{ value: 'R', label: 'GRUPO R', sub: 'Código R' }])
    expect(coordinatorItems(null)).toEqual([])
  })
})

describe('integrar específico: textos', () => {
  it('lee cédulas pegadas de cualquier forma', () => {
    expect(parseCedulaList('123\n456, 789;123  000')).toEqual(['123', '456', '789', '000'])
    expect(parseCedulaList('')).toEqual([])
  })

  it('dice por qué alguien marcado no puede entrar', () => {
    expect(invalidReasonText({ reason: 'notInSource', role: 'leader' }, 'Edil Carlos')).toBe('Ya no está en «Edil Carlos»')
    expect(invalidReasonText({ reason: 'roleNotAllowed', role: 'coordinator' }, 'X')).toBe('En «X» ya no es coordinador')
    expect(invalidReasonText({ reason: 'noTarget', role: 'affiliate' }, 'X')).toBe('Ese líder ya no existe en el destino')
    expect(invalidReasonText({ reason: 'self', role: 'affiliate' }, 'X')).toBe('No puede quedar como afiliado de sí mismo')
  })

  it('quien ya está con otro: dónde iba, dónde está y las dos opciones', () => {
    expect(conflictTexts({ role: 'affiliate', toName: 'YELIS', fromName: 'PEDRO' })).toEqual({
      what: 'Va con YELIS · hoy es afiliado de PEDRO',
      keep: 'Dejarlo con PEDRO',
      bring: 'Traerlo con YELIS',
    })
    expect(conflictTexts({ role: 'leader', toName: 'MARÍA', fromName: 'JUAN' }).bring).toBe('Pasarlo a MARÍA')
    expect(conflictTexts({ role: 'coordinator', toName: 'NORTE', fromName: 'SUR' }).keep).toBe('Dejarlo en SUR')
    expect(outcomeLabel('kept')).toBe('Se quedó donde estaba')
  })

  it('dice por qué Cruzar está apagado', () => {
    const side = (campaignId, kind = 'campaign', cedula = '') => ({ campaignId, kind, cedula })
    expect(compareBlocker(side(''), side('2'))).toBe('Elige la campaña del lado A.')
    expect(compareBlocker(side('1', 'leader'), side('2'))).toBe('Elige el líder del lado A.')
    expect(compareBlocker(side('1'), side('1'))).toContain('dos campañas distintas')
    expect(compareBlocker(side('1'), side('2', 'coordinator', '9'))).toBeNull()
  })
})
