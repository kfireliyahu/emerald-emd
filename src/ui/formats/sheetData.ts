/** What the format's sheet opens on: the rollup a link asked for, the page sizes, a board's rows, the order rows are sorted in, and the shape being changed beside it. Moved out of screens/FormatRows.tsx (M67 U9, DUP-29). */

import { countRows, linkLabels, listRows } from '@/data/repositories/formatRowRepository.ts'
import { boardSettings } from '@/data/repositories/formatViewRepository.ts'
import { labelColumn, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { type FormatDraft } from '@/domain/format/draft.ts'
import { type Order } from '@/ui/formats/RowSheet.tsx'
import { boardOf } from '@/domain/format/view/board.ts'
import type { RowQuery } from '@/data/repositories/formatRowRepository.ts'
import type { Database } from 'sql.js'
import { type ShapeFocus } from '@/ui/formats/ShapePanel.tsx'

/** The rollup a dashboard's block asked its format's page to open on (M53 U7), or nothing. */
export function rollupAsked(state: unknown): string | undefined {
  if (typeof state !== 'object' || state === null) return undefined
  const rollup = (state as { readonly rollup?: unknown }).rollup
  return typeof rollup === 'string' ? rollup : undefined
}


/** The time of day as the bar says a write happened: `09:41`. */
export function clockNow(): string {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

/**
 * How many rows the screen draws at once.
 *
 * A cap rather than a pager, and it is honest about what it is: a row costs a
 * fold per aggregate, so an uncapped table over a format with a total on it is
 * a query count linear in the rows. The search box is the way past it, and it
 * is the filter the repository already had (`RowQuery.search`).
 */
export const PAGE = 200

/**
 * How many rows a board draws (M27 U3). Higher than the sheet's cap: a board
 * folds no aggregate per row, and a lane cut short is a lane that lies about
 * what is in it — so it says so above the lanes rather than quietly.
 */
const BOARD_PAGE = 1000

/** A format's board, or nothing when it has no enum to lay lanes by. */
export function boardData(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  query: RowQuery,
) {
  const shape = boardOf(declaration.columns, boardSettings(db, declaration.name))
  if (shape === undefined) return undefined
  const rows = listRows(db, declaration, { ...query, limit: BOARD_PAGE })
  const total = countRows(db, declaration, query)
  return {
    shape,
    rows,
    capped: total > rows.length ? total : undefined,
    labels: linkLabels(db, rows, declaration, declarations),
  }
}

/**
 * Which column the table is in the order of.
 *
 * **It needs a default and the default cannot be the row's id.** `listRows`
 * orders by `id` when nobody says otherwise, which is right for a repository —
 * it is the one column every declared table has — and useless on a screen,
 * because an id here is a UUID and a table in UUID order is a table in no order
 * at all. So the first text column, which is what every format written against
 * this engine has been using as a name since D-216 — and since M22 U1 the
 * language does have a word for it: `labelColumn`, the same one a link is read
 * back through. This comment used to end "without the language having a word
 * for it", which is how the fourth copy of the rule got written.
 */
function defaultOrder(declaration: FormatDeclaration): Order | undefined {
  const first = labelColumn(declaration)
  return first === undefined ? undefined : { column: first.name, descending: false }
}

/**
 * **The order the table is in: the address's, when it names a column the
 * format has** (M42 F14) — stored or worked out — and the default otherwise:
 * a bookmark kept from before a column was renamed sorts by the name, not by id.
 */
export function sortOf(declaration: FormatDeclaration, order: Order | undefined): Order | undefined {
  if (order === undefined) return defaultOrder(declaration)
  const named = (each: { readonly name: string }): boolean => each.name === order.column
  return declaration.columns.some(named) || (declaration.derived ?? []).some(named) ? order : defaultOrder(declaration)
}

/**
 * What the formats screen hands this one when a declaration it read in names a
 * format the document already has (M29 U1): the declaration, to open as a
 * change. Location state, so nothing about it lives in the document.
 */
export interface ImportedShape {
  readonly imported: FormatDeclaration
}

/** The format's shape while it is being changed, and each column's name when it opened. */
export interface Shaping {
  readonly draft: FormatDraft
  readonly focus: ShapeFocus
  readonly origin: ReadonlyMap<string, string>
}
