/** Sidebar multi-selection, as in Finder: ⌘-click toggles a row, ⇧-click selects a range. */
export interface Selection {
  ids: string[]
  /** Where a ⇧-click range starts: the last row ⌘- or plain-clicked. */
  anchor: string | null
}

export const EMPTY: Selection = { ids: [], anchor: null }

/**
 * The selection after a ⌘- or ⇧-click on `id`. `order`: the rows as shown,
 * top to bottom. `active`: the open session, which counts as selected when a
 * selection starts, as Finder's highlighted item does.
 */
export function clickSelection(
  sel: Selection,
  id: string,
  order: string[],
  mods: { meta: boolean; shift: boolean },
  active: string | null
): Selection {
  const seeded = sel.ids.length ? sel.ids : active && order.includes(active) ? [active] : []
  if (mods.shift) {
    const anchor = sel.anchor ?? (active && order.includes(active) ? active : id)
    const [a, b] = [order.indexOf(anchor), order.indexOf(id)]
    if (a < 0 || b < 0) return { ids: [id], anchor: id }
    const range = order.slice(Math.min(a, b), Math.max(a, b) + 1)
    // ⌘⇧-click adds the range; ⇧-click alone replaces the selection with it.
    const ids = mods.meta ? [...new Set([...seeded, ...range])] : range
    return { ids, anchor }
  }
  const ids = seeded.includes(id) ? seeded.filter((x) => x !== id) : [...seeded, id]
  return { ids, anchor: id }
}

/** Drops rows no longer shown (deleted, collapsed away), keeping the order. */
export function pruneSelection(sel: Selection, order: string[]): Selection {
  const shown = new Set(order)
  const ids = sel.ids.filter((id) => shown.has(id))
  if (ids.length === sel.ids.length) return sel
  return { ids, anchor: sel.anchor && shown.has(sel.anchor) ? sel.anchor : null }
}
