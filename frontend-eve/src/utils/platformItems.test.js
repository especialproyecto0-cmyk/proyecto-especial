import { describe, it, expect } from 'vitest'
import {
  campaignOptionLabel,
  coordinatorItems,
  leaderItems,
  groupItems,
  parseCedulaList,
  selectedOutcomeText,
  followersText,
  roleNotAllowedText,
  selectedPreviewBlocker,
  selectedIntegrateBlocker,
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

  it('cuenta qué le pasa a cada uno', () => {
    expect(selectedOutcomeText({ outcome: 'new' }, 'affiliate', 'ANA', 'Edil Carlos')).toBe('Entra como afiliado de ANA')
    expect(selectedOutcomeText({ outcome: 'new' }, 'leader', 'ANA', 'Edil Carlos', true)).toBe('Entró como líder del coordinador ANA')
    expect(selectedOutcomeText({ outcome: 'kept', fromName: 'LUIS' }, 'affiliate', 'ANA', 'X')).toBe(
      'Ya es afiliado de LUIS: no se mueve (queda en Cruces)',
    )
    expect(selectedOutcomeText({ outcome: 'moved', fromName: 'GRUPO E' }, 'coordinator', 'GRUPO R', 'X')).toBe(
      'Se mueve al grupo GRUPO R: estaba en GRUPO E',
    )
    expect(selectedOutcomeText({ outcome: 'notInSource' }, 'leader', 'ANA', 'Edil Carlos')).toBe('No está en Edil Carlos')
  })

  it('resume la gente que viene detrás', () => {
    expect(followersText(null)).toBe('')
    expect(followersText({ newLeaders: 1, keptLeaders: 0, newAffiliates: 40, conflicts: 3, already: 0 })).toBe(
      'Con su gente: 1 líder nuevo, 40 afiliados nuevos, 3 ya eran de otro líder (Cruces)',
    )
    expect(followersText({ newLeaders: 0, keptLeaders: 0, newAffiliates: 0, conflicts: 0, already: 0 })).toBe(
      'Con su gente: no trae a nadie más',
    )
  })
})

describe('integrar específico: cada uno solo con un papel que ya tiene', () => {
  it('explica por qué no entra y cómo sí', () => {
    expect(roleNotAllowedText(['coordinator'], 'affiliate', 'Edil Carlos')).toBe(
      'No puede entrar como afiliado: en Edil Carlos es coordinador, y un coordinador va arriba de sus líderes, no debajo de un líder ni de otro coordinador. Tráelo como coordinador.',
    )
    expect(roleNotAllowedText(['leader', 'affiliate'], 'coordinator', 'X')).toBe(
      'No puede entrar como coordinador: en X es líder, y un líder no sube a coordinador al integrarlo. Tráelo como líder o afiliado.',
    )
    expect(roleNotAllowedText(['affiliate'], 'leader', 'X')).toBe(
      'No puede entrar como líder: en X es afiliado, y un afiliado no tiene gente a cargo. Tráelo como afiliado.',
    )
    expect(roleNotAllowedText([], 'leader', 'X')).toBe('En X no es coordinador, líder ni afiliado: no hay cómo traerlo')
    expect(selectedOutcomeText({ outcome: 'roleNotAllowed', roles: ['affiliate'] }, 'leader', 'ANA', 'X')).toContain(
      'No puede entrar como líder',
    )
  })

  it('dice por qué cada botón está apagado', () => {
    expect(selectedPreviewBlocker({ picked: 0, as: 'affiliate', target: '' })).toBe('Falta el paso 1: elige a quién traes.')
    expect(selectedPreviewBlocker({ picked: 2, as: 'coordinator', target: '' })).toBe('Falta el paso 2: elige el grupo donde van a quedar.')
    expect(selectedPreviewBlocker({ picked: 2, as: 'leader', target: '1' })).toBeNull()
    expect(selectedIntegrateBlocker({ changes: 0, invalid: 2, selected: 2 })).toBe(
      'Nadie de la lista se puede integrar así: mira el motivo de cada uno.',
    )
    expect(selectedIntegrateBlocker({ changes: 0, invalid: 0, selected: 2 })).toBe('Ya está todo así: integrar no cambiaría nada.')
    expect(selectedIntegrateBlocker({ changes: 3, invalid: 1, selected: 4 })).toBeNull()
    const side = (campaignId, kind = 'campaign', cedula = '') => ({ campaignId, kind, cedula })
    expect(compareBlocker(side(''), side('2'))).toBe('Elige la campaña del lado A.')
    expect(compareBlocker(side('1', 'leader'), side('2'))).toBe('Elige el líder del lado A.')
    expect(compareBlocker(side('1'), side('1'))).toContain('dos campañas distintas')
    expect(compareBlocker(side('1'), side('2', 'coordinator', '9'))).toBeNull()
  })
})
