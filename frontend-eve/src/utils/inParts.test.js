import { describe, expect, it } from 'vitest'
import { partsOf, sendInParts } from './inParts.js'

describe('partsOf', () => {
  it('de a tantas, y lo que tiene la misma llave queda en la misma parte', () => {
    expect(partsOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    const list = [
      { c: 'a', role: 'coordinator' },
      { c: 'b', role: 'coordinator' },
      { c: 'a', role: 'leader' },
      { c: 'c', role: 'leader' },
    ]
    const parts = partsOf(list, 2, (x) => x.c)
    expect(parts.map((p) => p.map((x) => x.c))).toEqual([
      ['a', 'a'],
      ['b', 'c'],
    ])
    expect(partsOf([], 3)).toEqual([])
  })
})

describe('sendInParts', () => {
  it('manda una parte después de otra, con { n, of }, y avisa cuántas van', async () => {
    const asked = []
    const progress = []
    const rows = await sendInParts(
      [[1, 2], [3]],
      async (part, info) => {
        asked.push(info)
        return part.map((x) => x * 10)
      },
      (done, total) => progress.push(`${done}/${total}`),
    )
    expect(rows).toEqual([10, 20, 30])
    expect(asked).toEqual([
      { n: 1, of: 2 },
      { n: 2, of: 2 },
    ])
    expect(progress).toEqual(['0/3', '2/3', '3/3'])
  })

  it('con una sola parte no dice parte', async () => {
    const asked = []
    await sendInParts([[1]], async (part, info) => (asked.push(info), part))
    expect(asked).toEqual([undefined])
  })

  it('si una parte falla, para ahí y el error lleva lo que ya salió', async () => {
    const error = await sendInParts([[1], [2], [3]], async (part) => {
      if (part[0] === 2) throw new Error('se cortó')
      return part
    }).catch((e) => e)
    expect(error.message).toBe('se cortó')
    expect(error.done).toEqual([1])
    expect(error.sent).toBe(1)
    expect(error.total).toBe(3)
  })
})
