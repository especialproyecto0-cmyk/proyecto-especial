import { describe, it, expect } from 'vitest'
import { pendingActions, percentOf, titleCaseName, birthdayHeadline } from './homeSummary.js'

const summary = {
  structure: { groups: 2, coordinators: 3, leaders: 10, affiliates: 40 },
  census: { found: 30, notFound: 6, notCrossed: 4 },
  photos: { pending: 20, uploaded: 5, approved: 12, rejected: 3 },
  leaderPedagogy: { ok: 4, revisit: 2, flagged: 1, notVisited: 3 },
  affiliatePedagogy: { flagged: 0 },
  calls: { total: 15, affiliatesCalled: 9, confirmed: 4 },
}

const ADMIN = ['home', 'review', 'census', 'pedagogy', 'calls']
const SUPERVISOR = ['home', 'pedagogy']

describe('pendingActions', () => {
  it('Admin: todo lo que tenga algo pendiente, en orden de urgencia, sin los que están en 0', () => {
    expect(pendingActions(summary, ADMIN).map((a) => a.id)).toEqual(['photos', 'notCrossed', 'leadersFlagged', 'leadersRevisit'])
  })

  it('nunca ofrece ir a una pantalla que el rol no tiene (Supervisor no revisa fotos ni cruza censo)', () => {
    expect(pendingActions(summary, SUPERVISOR).map((a) => a.target)).toEqual(['pedagogy', 'pedagogy'])
  })

  it('lo de Pedagogía abre la pestaña que corresponde (Líderes o Afiliados)', () => {
    const withAffiliates = { ...summary, affiliatePedagogy: { flagged: 3 } }
    const subs = Object.fromEntries(pendingActions(withAffiliates, ADMIN).map((a) => [a.id, a.sub]))
    expect(subs).toMatchObject({ leadersFlagged: 'leaders', leadersRevisit: 'leaders', affiliatesFlagged: 'affiliates', photos: null })
    const views = Object.fromEntries(pendingActions(withAffiliates, ADMIN).map((a) => [a.id, a.view]))
    expect(views).toMatchObject({ leadersFlagged: 'marcados', leadersRevisit: 'volver-a-ver', affiliatesFlagged: 'marcados', photos: null })
  })

  it('singular y plural bien escritos', () => {
    const [flagged] = pendingActions(summary, SUPERVISOR)
    expect(flagged.text).toBe('líder marcado para eliminar en Pedagogía')
    expect(pendingActions(summary, ADMIN)[0].text).toBe('fotos esperan validación')
  })

  it('sin cifras todavía, nada', () => {
    expect(pendingActions(null, ADMIN)).toEqual([])
  })
})

describe('percentOf', () => {
  it('redondea y no divide por cero', () => {
    expect(percentOf(30, 40)).toBe(75)
    expect(percentOf(1, 3)).toBe(33)
    expect(percentOf(5, 0)).toBe(0)
  })
})

describe('aviso de cumpleaños en Inicio', () => {
  it('nombres como se escriben', () => {
    expect(titleCaseName('MARÍA FERNANDA GÓMEZ DE LA HOZ')).toBe('María Fernanda Gómez de la Hoz')
    expect(titleCaseName('  ÁNGEL  PEÑA ')).toBe('Ángel Peña')
  })

  it('cuántos y quiénes', () => {
    expect(birthdayHeadline([])).toBeNull()
    expect(birthdayHeadline([{ name: 'ANA RUIZ' }])).toEqual({ title: 'Hoy cumple 1', who: 'Ana Ruiz' })
    expect(birthdayHeadline([{ name: 'ANA RUIZ' }, { name: 'LUIS PÉREZ' }])).toEqual({ title: 'Hoy cumplen 2', who: 'Ana Ruiz y Luis Pérez' })
    expect(birthdayHeadline([{ name: 'ANA RUIZ' }, { name: 'LUIS PÉREZ' }, { name: 'JOSÉ DÍAZ' }])).toEqual({
      title: 'Hoy cumplen 3',
      who: 'Ana Ruiz, Luis Pérez y 1 más',
    })
  })
})
