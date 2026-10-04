import { describe, it, expect } from 'vitest'
import {
  campaignOptionLabel,
  coordinatorItems,
  leaderItems,
  groupItems,
  parseCedulaList,
  selectedOutcomeText,
  followersText,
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
