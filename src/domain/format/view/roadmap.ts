/** A roadmap: rows in their order, folded under the row they belong to. Split from format/view.ts by job (M67 U9). */

import { type LineShape, lineShapeOf, linksNaming, type LinkViewColumn, orderColumns, type SettingsOf, type ViewFormat } from './links.ts'

/**
 * **The roadmap and the page** — M27 U4, D-302.
 *
 * Two more kinds of the one thing, and both read links rather than lanes: the
 * roadmap is *rows of X in order, with the Ys that name each*, and the page is
 * *one row, with what it names and what names it*. Both are one hop (D-224):
 * a page shows the next step of a chain and never walks it, and a roadmap
 * folds the rows that name a row and not the rows that name those.
 *
 * Neither keeps anything but settings, so both re-render from the document on
 * every revision and hold no copy of their own — which is what M27 U6 needs of
 * the roadmap when a session moves a unit while it is open.
 */

/**
 * What a roadmap keeps, per column of the format it is set on:
 *
 * - `order` — the number column the rows run in. A format naming none runs by
 *   its first number column, so a roadmap needs nothing declared to exist.
 * - `under` — on a link column of *another* format: that format's rows fold
 *   under the row the link names. When no format says `under` toward a
 *   roadmap, every format linking to it folds, in the document's order.
 * - `line` — a column shown on a row's line after its name, on the roadmap's
 *   own rows and on the rows folded under them.
 */
type RoadmapPart = 'order' | 'line' | 'under'

export function isRoadmapPart(word: string): word is RoadmapPart {
  return word === 'order' || word === 'line' || word === 'under'
}

/** The rows folded under a roadmap's rows: one format, through one of its links. */
export interface Fold<F, C> extends LineShape<C> {
  readonly format: F
  readonly through: C
}

/** What a roadmap draws. */
export interface RoadmapShape<F, C> extends LineShape<C> {
  readonly order: C
  readonly folds: readonly Fold<F, C>[]
}

/**
 * The roadmap a format draws, or nothing when it has no number to run in or
 * nothing names its rows — a roadmap with nothing under it is the sheet,
 * sorted. A format's link to itself never folds: a row drawn under a row of
 * its own list is a chain, and a chain is the page's to show one step of.
 */
export function roadmapOf<C extends LinkViewColumn, F extends ViewFormat<C>>(
  format: F,
  formats: readonly F[],
  settings: SettingsOf,
): RoadmapShape<F, C> | undefined {
  const own = settings(format.name)
  const numbers = orderColumns(format.columns)
  const order = numbers.find((column) => own.get(column.name) === 'order') ?? numbers[0]
  if (order === undefined) return undefined
  const naming = linksNaming<C, F>(formats, format.name).filter((each) => each.format.name !== format.name)
  const said = naming.filter((each) => settings(each.format.name).get(each.column.name) === 'under')
  const folds = (said.length > 0 ? said : naming).map(({ format: child, column }) => ({
    format: child,
    through: column,
    ...lineShapeOf(child.columns, settings(child.name), [column]),
  }))
  if (folds.length === 0) return undefined
  return { order, folds, ...lineShapeOf(format.columns, own, [order]) }
}

/**
 * Rows in a roadmap's order: by the number, rows with none last, ties by name
 * the way a person counts.
 */
export function inRoadmapOrder<R>(
  rows: readonly R[],
  numberOf: (row: R) => number | undefined,
  nameOf: (row: R) => string,
): readonly R[] {
  return [...rows].sort((a, b) => {
    const x = numberOf(a)
    const y = numberOf(b)
    if (x !== y) {
      if (x === undefined) return 1
      if (y === undefined) return -1
      return x - y
    }
    return byName(nameOf(a), nameOf(b))
  })
}

/** Names compared as a person counts them: `M27 U2` before `M27 U10`. */
export function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * Folded rows grouped under the row each names, in name order. A row naming
 * none of the roadmap's rows is kept apart rather than dropped, so a roadmap
 * never draws fewer rows than its formats hold.
 */
export function foldUnder<R>(
  roots: ReadonlySet<string>,
  rows: readonly R[],
  idsOf: (row: R) => readonly string[],
  nameOf: (row: R) => string,
): { readonly under: ReadonlyMap<string, readonly R[]>; readonly loose: readonly R[] } {
  const under = new Map<string, R[]>()
  const loose: R[] = []
  for (const row of [...rows].sort((a, b) => byName(nameOf(a), nameOf(b)))) {
    const named = idsOf(row).filter((id) => roots.has(id))
    if (named.length === 0) loose.push(row)
    for (const id of named) under.set(id, [...(under.get(id) ?? []), row])
  }
  return { under, loose }
}
