import { describe, expect, it } from 'vitest'
import { clickSelection, EMPTY, pruneSelection } from '../src/renderer/src/selection'

const order = ['a', 'b', 'c', 'd', 'e']
const meta = { meta: true, shift: false }
const shift = { meta: false, shift: true }

describe('sidebar multi-selection', () => {
  it('⌘-click starts from the open session and toggles rows', () => {
    const one = clickSelection(EMPTY, 'c', order, meta, 'a')
    expect(one).toEqual({ ids: ['a', 'c'], anchor: 'c' })
    expect(clickSelection(one, 'a', order, meta, 'a')).toEqual({ ids: ['c'], anchor: 'a' })
    // Nothing open (or it isn't in the list): just the clicked row.
    expect(clickSelection(EMPTY, 'c', order, meta, null).ids).toEqual(['c'])
    expect(clickSelection(EMPTY, 'c', order, meta, 'gone').ids).toEqual(['c'])
  })

  it('⇧-click selects the range from the anchor, either direction', () => {
    expect(clickSelection(EMPTY, 'd', order, shift, 'b')).toEqual({ ids: ['b', 'c', 'd'], anchor: 'b' })
    const fromC = { ids: ['c'], anchor: 'c' }
    expect(clickSelection(fromC, 'a', order, shift, null).ids).toEqual(['a', 'b', 'c'])
    // ⇧ alone replaces; ⌘⇧ adds the range to what was selected.
    const picked = { ids: ['e'], anchor: 'b' }
    expect(clickSelection(picked, 'c', order, shift, null).ids).toEqual(['b', 'c'])
    expect(clickSelection(picked, 'c', order, { meta: true, shift: true }, null).ids).toEqual(['e', 'b', 'c'])
  })

  it('drops rows that are no longer shown', () => {
    const sel = { ids: ['a', 'x', 'c'], anchor: 'x' }
    expect(pruneSelection(sel, order)).toEqual({ ids: ['a', 'c'], anchor: null })
    const same = { ids: ['a'], anchor: 'a' }
    expect(pruneSelection(same, order)).toBe(same)
  })
})
