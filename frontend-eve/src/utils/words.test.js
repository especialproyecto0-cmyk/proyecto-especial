import { afterEach, describe, expect, it, vi } from 'vitest'
import { count, setWords, slug, startWords, subscribeWords, usualWords, words } from './words.js'

// Palabras neutras (punto 94): un solo diccionario para las pantallas de la gente de calle
const CHOICE = {
  campaign: 'programa',
  coordinator: 'gestor',
  leader: 'promotor',
  affiliate: 'contacto',
  pedagogo: 'visitador',
  votingPlace: 'sede',
  table: 'grupo',
  votes: 'contactos',
  electionDay: 'día de la jornada',
}

afterEach(() => setWords(null))

describe('las palabras de siempre', () => {
  it('sin palabras neutras: líder, coordinador, campaña…', () => {
    const w = words()
    expect(w.neutral).toBe(false)
    expect([w.leader.one, w.leader.many, w.leader.Many]).toEqual(['líder', 'líderes', 'Líderes'])
    expect(w.coordinator.many).toBe('coordinadores')
    expect(w.campaign.the).toBe('la campaña')
    expect(w.campaign.ofThe).toBe('de la campaña')
    expect(w.table.One).toBe('Mesa')
    expect(w.votingPlace.Short).toBe('Puesto')
    expect(w.electionDay.one).toBe('día de elecciones')
    expect(w.pedagogo.Activity).toBe('Pedagogía')
  })
})

describe('las palabras neutras', () => {
  it('cambian las palabras y los artículos según cada una', () => {
    setWords(CHOICE)
    const w = words()
    expect(w.neutral).toBe(true)
    expect([w.leader.one, w.leader.many, w.leader.Many]).toEqual(['promotor', 'promotores', 'Promotores'])
    expect(w.affiliate.many).toBe('contactos')
    // «la campaña» → «el programa»; «la mesa» → «el grupo»; «el puesto» → «la sede»
    expect(w.campaign.the).toBe('el programa')
    expect(w.campaign.The).toBe('El programa')
    expect(w.campaign.ofThe).toBe('del programa')
    expect(w.campaign.g('este', 'esta')).toBe('este')
    expect(w.table.the).toBe('el grupo')
    expect(w.votingPlace.the).toBe('la sede')
    expect(w.votingPlace.Short).toBe('Sede')
    expect(w.votes.many).toBe('contactos')
    expect(w.electionDay.one).toBe('día de la jornada')
    expect(w.pedagogo.activity).toBe('visitas')
    expect(w.pedagogo.activityMany).toBe(true)
  })

  it('las que se escogen de la lista, con su plural', () => {
    setWords({ ...CHOICE, coordinator: 'jefe de zona', leader: 'referente' })
    expect(words().coordinator.many).toBe('jefes de zona')
    expect(words().coordinator.Many).toBe('Jefes de zona')
    expect(words().leader.many).toBe('referentes')
    setWords({ ...CHOICE, coordinator: 'supervisor de zona', leader: 'enlace' })
    expect(words().coordinator.many).toBe('supervisores de zona')
    expect(words().leader.the).toBe('el enlace')
  })

  it('una palabra que no está en la lista queda con la primera de su lista', () => {
    setWords({ leader: 'jefe' })
    expect(words().leader.one).toBe('promotor')
    expect(words().campaign.one).toBe('programa')
  })

  it('solo avisa a las pantallas si cambió algo', () => {
    const listener = vi.fn()
    const stop = subscribeWords(listener)
    setWords(CHOICE)
    setWords({ ...CHOICE })
    expect(listener).toHaveBeenCalledTimes(1)
    setWords(null)
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
  })

  it('al abrir, las de quien quedó adentro; sin nada o con algo dañado, las de siempre', () => {
    const storage = (value) => ({ getItem: () => value })
    startWords(storage(JSON.stringify({ role: 'leader', campaign: { neutralWords: CHOICE } })))
    expect(words().leader.one).toBe('promotor')
    startWords(storage('{dañado'))
    expect(words().neutral).toBe(false)
    startWords(storage(null))
    expect(words().leader.one).toBe('líder')
  })

  it('las de siempre siguen a la mano para quien nunca las cambia', () => {
    setWords(CHOICE)
    expect(usualWords().leader.one).toBe('líder')
  })
})

describe('ayudas', () => {
  it('la dirección sin tildes ni espacios, y la cuenta con su palabra', () => {
    expect(slug('Mis líderes')).toBe('mis-lideres')
    expect(slug('mis jefes de zona')).toBe('mis-jefes-de-zona')
    expect(count(1, words().leader)).toBe('1 líder')
    expect(count(1200, words().leader)).toBe('1.200 líderes')
  })
})
