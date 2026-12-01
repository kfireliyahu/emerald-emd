/** What the format's sheet opens on: the rollup a link asked for, the page sizes, a board's rows, the order rows are sorted in, and the shape being changed beside it. Moved out of screens/FormatRows.tsx (M67 U9, DUP-29); what the sheet reads, and the shape judged, since M67 U18. */

import { countRows, linkLabels, listRows } from '@/data/repositories/formatRowRepository.ts'
import {
  boardSettings,
  columnWidths,
  entryAsked,
  entryHeaders,
  entryHidden,
  entryInputs,
  entryPlaces,
  viewSettings,
} from '@/data/repositories/formatViewRepository.ts'
import { aggregatesOf, indexOf } from '@/data/repositories/formatJoinRepository.ts'
import { listDeclarations, planFor } from '@/data/repositories/formatRepository.ts'
import { documentCurrency, listUnits } from '@/data/repositories/unitRepository.ts'
import { listReaders } from '@/data/repositories/formatIntakeRepository.ts'
import { derivedOf } from '@/data/repositories/formatDerivedRepository.ts'
import { auditFormat, joinedTally } from '@/data/repositories/formatAuditRepository.ts'
import { type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { labelColumn, orderChange, type FormatDeclaration } from '@/domain/format/declaration.ts'
import {
  declarationOf,
  draftOf,
  draftProblems,
  followingRenames,
  renamesOf,
  type FormatDraft,
} from '@/domain/format/draft.ts'
import { Format } from '@/domain/format/format.ts'
import { readValue } from '@/domain/format/row.ts'
import { readsAsMarkdown } from '@/domain/format/view/entry.ts'
import { readyOf } from '@/domain/format/view/ready.ts'
import { roadmapOf } from '@/domain/format/view/roadmap.ts'
import { toISODate } from '@/core/time.ts'
import { filteredQuery } from '@/ui/formats/FilterBand.tsx'
import { entryMeasures, foldedVerdicts } from '@/ui/formats/entryMeasures.ts'
import { linkChoices } from '@/ui/formats/linkTargets.ts'
import { listPicture } from '@/ui/formats/listView.ts'
import { today } from '@/ui/today.ts'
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

/**
 * **What the format's screen reads** — the rows, their verdicts and totals, the
 * links' labels, the entry page's settings, a board or a list when it is the
 * view, and what the claims and the audit say. The body of the screen's one
 * `useMemo`, keyed there on the document's `revision` (M67 U18, D-725): a
 * plain function, not a hook, so the screen still reads its data where it says.
 */
export function sheetDataOf(
  db: Database,
  name: string,
  filter: RowFilter,
  order: Order | undefined,
  board: boolean,
  list: boolean,
) {
  const declarations = listDeclarations(db)
  const declaration = declarations.find((each) => each.name === name)
  if (declaration === undefined) return { declaration: undefined }

  const formats = indexOf(declarations.map((each) => Format.of(each)))
  const units = listUnits(db)
  const sort = sortOf(declaration, order)
  const { query: asked, refusal } = filteredQuery(db, declaration, filter, declarations)
  const query: RowQuery = {
    ...asked,
    ...(sort === undefined ? {} : { order: sort.column, descending: sort.descending }),
  }
  const total = countRows(db, declaration, query)
  // The whole format, whatever the filter holds — a range too (M54 F2): the band's *3 of 5*.
  const entries = countRows(db, declaration, {})
  const rows = listRows(db, declaration, { ...query, limit: PAGE })
  // The worked-out columns of the rows shown, out of the format's view (D-334).
  const worked = derivedOf(db, declaration, rows, formats, units, toISODate(today()))
  const measures = entryMeasures(declaration, rows, worked, units)

  return {
    declaration,
    declarations,
    formats,
    units,
    // What a new amount starts in when no entry above says (M29 F3, D-344).
    currency: documentCurrency(db),
    total,
    entries,
    refusal,
    // Every row the filter holds, uncapped: what the entry's list reads (M37 U2b).
    query,
    rows: rows.map((row) => ({
      row,
      verdicts: foldedVerdicts(db, declaration, row, formats, units),
      aggregates: aggregatesOf(db, declaration, row, formats, units),
      derived: worked.get(row.id) ?? [],
    })),
    // Only the formats a `link` column of this one actually targets, and only
    // once each: two columns pointing at `ingredient` are one list.
    links: linkChoices(db, declaration, formats),
    // **What the rows this page's links point at are called.** The picker
    // above has had this since U1 and the table never did, so a column of
    // uuids was the one thing on this screen nobody could read (M22 U1).
    labels: linkLabels(db, rows, declaration, declarations),
    widths: columnWidths(db, declaration.name),
    // What this format is read from (M26 U5): its readers live on it, not in
    // settings.
    readers: listReaders(db, declaration.name),
    // How each column is filled in on the entry page (M26 U6).
    chosen: entryInputs(db, declaration.name),
    // The columns its header line takes beyond their type's (M35 U2, D-401).
    headers: entryHeaders(db, declaration.name),
    // What its entry hides, and what a new entry asks for (M53 U2, D-517).
    hidden: entryHidden(db, declaration.name),
    asked: entryAsked(db, declaration.name),
    // **A text reads as markdown** unless somebody chose (D-401): any value
    // of it on the page of rows holding a line break, a line's worth, or
    // inline markdown (D-402).
    long: new Set(
      declaration.columns
        .filter((column) => column.type === 'text')
        .filter((column) =>
          readsAsMarkdown(
            rows.map((row) => {
              const value = readValue(column, row)
              return typeof value === 'string' ? value : ''
            }),
          ),
        )
        .map((column) => column.name),
    ),
    // What a bar is measured against, and the one unit a quantity is shown
    // in, over the page of rows (D-402).
    largest: measures.largest,
    oneUnit: measures.oneUnit,
    // Where each column comes on it, if somebody moved one (M26 F2, D-296).
    places: entryPlaces(db, declaration.name),
    // The board, when it is the view (M27 U3, D-301): every row up to its
    // own cap rather than the sheet's, since a lane is read whole.
    board: board ? boardData(db, declaration, declarations, query) : undefined,
    // The list, when it is the view (M53 U4, D-519): every row the filter
    // holds, uncapped, as the list beside an entry reads them.
    list: list
      ? listPicture(db, declaration, declarations, query, viewSettings(db, declaration.name, 'list'), toISODate(today()))
      : undefined,
    // Whether the tab strip offers a roadmap (M27 U4, D-302): a number to
    // run in, and another format naming this one.
    hasRoadmap:
      roadmapOf(declaration, declarations, (format) => viewSettings(db, format, 'roadmap')) !== undefined,
    // And a ready view (M27 U5, D-303), when the format declares one.
    hasReady: readyOf(declaration, viewSettings(db, declaration.name, 'ready')) !== undefined,
    // What the identities say across every entry, for the band that names
    // them (M29 U1) — the same tally the list of formats draws.
    proof:
      declaration.identities.length === 0
        ? undefined
        : joinedTally(db, declaration, formats, units),
    // What the engine can see is wrong without being asked (M34 U3, D-396).
    audit: auditFormat(db, declaration, formats, units),
  }
}

/** What the screen read, for a format the document has. */
export type SheetData = Extract<ReturnType<typeof sheetDataOf>, { readonly declaration: FormatDeclaration }>

/**
 * **The changed shape, judged on every keystroke** as a new format's is, and
 * the plan asked for only once it is a declaration the document would accept.
 * The body of the screen's `useMemo` (M67 U18).
 */
export function shapedOf(
  db: Database,
  shaping: Shaping,
  declaration: FormatDeclaration,
  declarations: SheetData['declarations'],
  units: SheetData['units'],
) {
  const renames = renamesOf(shaping.draft, shaping.origin)
  const followed = followingRenames(shaping.draft, renames)
  const problems = draftProblems(followed, declarations, units)
  const next = declarationOf(followed)
  return {
    problems,
    renames,
    next,
    // The identities a rename rewrote, said under the plan.
    followed: followed.identities
      .filter((each, at) => each.expression !== shaping.draft.identities[at]?.expression)
      .map((each) => each.name),
    plan: problems.length > 0 ? undefined : planFor(db, next, renames),
    // What a move does to the order, and to what the entries are called by (D-332).
    order: orderChange(declaration, next, renames),
    changed: JSON.stringify(next) !== JSON.stringify(declarationOf(draftOf(Format.of(declaration)))),
  }
}

/** The shape being changed, judged. */
export type Shaped = ReturnType<typeof shapedOf>
