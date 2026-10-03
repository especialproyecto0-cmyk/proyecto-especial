import { describe, it, expect } from 'vitest'
import { LEADER_PEDAGOGY_TABS, AFFILIATE_PEDAGOGY_TABS } from './pedagogyTabs.js'
import { pendingActions } from './homeSummary.js'

describe('pedagogyTabs', () => {
  it('cada vista a la que lleva Inicio existe en la pestaña que le toca', () => {
    const summary = {
      photos: { uploaded: 0 },
      census: { notCrossed: 0 },
      leaderPedagogy: { flagged: 1, revisit: 1 },
      affiliatePedagogy: { flagged: 1 },
    }
    for (const a of pendingActions(summary, ['pedagogy'])) {
      const tabs = a.sub === 'affiliates' ? AFFILIATE_PEDAGOGY_TABS : LEADER_PEDAGOGY_TABS
      expect(Object.values(tabs)).toContain(a.view)
    }
  })

  it('palabras de URL únicas dentro de cada pantalla', () => {
    for (const tabs of [LEADER_PEDAGOGY_TABS, AFFILIATE_PEDAGOGY_TABS]) {
      expect(new Set(Object.values(tabs)).size).toBe(Object.values(tabs).length)
    }
  })
})
