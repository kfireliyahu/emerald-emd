/**
 * **The foot's writes** (M26 U2): what is typed or pasted at the foot of the
 * sheet, and the batches it writes — whole or not at all — with what still
 * stops the ones refused. Moved out of screens/FormatRows.tsx (M67 U18); the
 * foot's state stays the screen's, and these are its handlers.
 */

import type { Database } from 'sql.js'
import { toISODate } from '@/core/time.ts'
import { stageRows } from '@/data/repositories/formatBatchRepository.ts'
import { type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { describeTableError, insertRows } from '@/data/repositories/formatRowRepository.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { Format } from '@/domain/format/format.ts'
import { gridOf, pasted } from '@/domain/format/paste.ts'
import { type StoredRow } from '@/domain/format/row.ts'
import { blankDraft, isEmpty, offeredOf, withField, type RowDraft } from '@/domain/format/rowDraft.ts'
import { FOOT_ROWS, type FootProblem, type FootState, nextGroup } from '@/ui/formats/foot.ts'
import { newRowDefaults, typedOf } from '@/ui/formats/savedView.ts'
import { today } from '@/ui/today.ts'

/** What the foot's handlers read and write. */
export interface FootContext {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  /** The last entry drawn, whose currency and unit a blank row carries. */
  readonly last: StoredRow | undefined
  readonly currency: string | undefined
  readonly filter: RowFilter
  readonly foot: FootState
  readonly setFoot: (foot: FootState) => void
  /** The drafts a write last took (see the screen). */
  readonly spent: { current: readonly RowDraft[] | undefined }
  readonly mutate: (work: (database: Database) => void) => void
}

/**
 * The drafts typed or pasted and not yet written, padded with empty rows so
 * there are always a few to type into and one below the last that holds
 * anything — and the three things done at the foot: a cell typed, a row left,
 * a block pasted.
 */
export function footOf({ db, declaration, declarations, last, currency, filter, foot, setFoot, spent, mutate }: FootContext) {
  // A blank row carries the currency and unit of the last entry, as Add does
  // (`blankDraft`), and **starts where Add and quick add start** (M55 U2,
  // D-536): the one defaults rule, drawn in its cells and not counted as typed
  // — so a row given only a title takes its state, as Add's does, rather than
  // being refused for it (M54 U1).
  const startsAt = newRowDefaults(db, declaration, filter, toISODate(today()))
  const blank: RowDraft = { ...blankDraft(Format.of(declaration), last, currency), ...startsAt }
  const untyped = (draft: RowDraft): boolean => isEmpty(typedOf(declaration, draft, startsAt))
  const lastTyped = foot.drafts.reduce(
    (last, draft, at) => (untyped(draft) ? last : at),
    -1,
  )
  const shown = [
    ...foot.drafts,
    ...Array.from(
      { length: Math.max(0, Math.max(FOOT_ROWS, lastTyped + 2) - foot.drafts.length) },
      () => blank,
    ),
  ]

  /**
   * **What still stops the rows that were left and refused** (M29 F2). Every
   * refused batch is held until it is written, and judged again as it now
   * stands — so a cell stops being red the moment it holds what was missing,
   * the mark moves to whatever still stops it, and **a row written after a
   * refused one never wipes the refused one's sentence**, which is how a page
   * of rows typed one after another used to leave a row behind unwritten with
   * nothing saying so.
   */
  const judge = (
    drafts: readonly RowDraft[],
    groups: readonly number[],
    held: readonly number[],
    said?: { readonly group: number; readonly refusals: FootState['refusals'] },
  ): FootState['refusals'] => {
    const found: FootProblem[] = []
    for (const group of held) {
      if (said?.group === group) {
        found.push(...said.refusals)
        continue
      }
      const typed = groups
        .flatMap((each, at) => (each === group ? [at] : []))
        .filter((at) => !untyped(drafts[at] ?? blank))
      if (typed.length === 0) continue
      const refusals = stageRows(
        db,
        declaration,
        typed.map((at) => offeredOf(Format.of(declaration), drafts[at] ?? blank, toISODate(today()))),
        declarations.map((each) => Format.of(each)),
      ).refusals
      for (const each of refusals) {
        found.push({ row: typed[each.index] ?? 0, column: each.column, reason: each.reason })
      }
    }
    // Every cell at once, each said under it (M55 U5, D-545) — never the first
    // and then the next once it is put right.
    return [...found].sort((a, b) => a.row - b.row)
  }

  /** Write these foot rows as one batch, or write none of them and say why. */
  const commit = (
    drafts: readonly RowDraft[],
    groups: readonly number[],
    rows: readonly number[],
    dropped = 0,
  ): void => {
    if (drafts === spent.current) return
    const group = groups[rows[0] ?? -1]
    const others = foot.held.filter((each) => each !== group && groups.includes(each))
    const typed = rows.filter((at) => !untyped(drafts[at] ?? blank))
    if (typed.length === 0) {
      setFoot({ drafts, groups, held: others, refusals: judge(drafts, groups, others), dropped })
      return
    }
    const batch = stageRows(
      db,
      declaration,
      typed.map((at) => offeredOf(Format.of(declaration), drafts[at] ?? blank, toISODate(today()))),
      declarations.map((each) => Format.of(each)),
    )
    const refuse = (refusals: FootState['refusals']): void => {
      const held = group === undefined ? others : [...others, group]
      setFoot({
        drafts,
        groups,
        dropped,
        held,
        refusals: judge(drafts, groups, held, group === undefined ? undefined : { group, refusals }),
      })
    }
    if (batch.refusals.length > 0) {
      refuse(batch.refusals.map((each) => ({ row: typed[each.index] ?? 0, column: each.column, reason: each.reason })))
      return
    }
    // A write the batch's checks passed and the document still refused is a
    // refusal of the first row like any other, never an exception nobody sees.
    try {
      mutate((database) => {
        insertRows(
          database,
          declaration,
          batch.accepted.map((each) => each.cells),
          batch.accepted.map((each) => each.id),
        )
      })
    } catch (error) {
      const said = describeTableError(declaration, error)
      refuse([{ row: typed[0] ?? 0, column: said.column, reason: said.reason }])
      return
    }
    spent.current = drafts
    const written = new Set(typed)
    const left = drafts.filter((_, at) => !written.has(at))
    const leftGroups = groups.filter((_, at) => !written.has(at))
    setFoot({
      drafts: left,
      groups: leftGroups,
      held: others,
      refusals: judge(left, leftGroups, others),
      dropped,
    })
  }

  const typeAt = (row: number, key: string, text: string): void => {
    const drafts = [...foot.drafts]
    const groups = [...foot.groups]
    while (drafts.length <= row) {
      drafts.push(blank)
      groups.push(nextGroup())
    }
    drafts[row] = withField(drafts[row] ?? blank, key, text)
    setFoot({
      ...foot,
      drafts,
      groups,
      refusals: foot.held.length === 0 ? [] : judge(drafts, groups, foot.held),
    })
  }

  // A row typed alone is its own batch; a pasted block is one batch, and a
  // fix to any row of it writes the whole block or none of it.
  const leave = (row: number): void => {
    const group = foot.groups[row]
    if (group === undefined) return
    commit(
      foot.drafts,
      foot.groups,
      foot.groups.flatMap((each, at) => (each === group ? [at] : [])),
    )
  }

  const paste = (row: number, column: number, text: string): void => {
    const laid = pasted(foot.drafts, declaration.columns, gridOf(text), row, column, blank)
    const group = nextGroup()
    const groups = laid.drafts.map((_, at) =>
      laid.touched.includes(at) ? group : (foot.groups[at] ?? nextGroup()),
    )
    commit(laid.drafts, groups, laid.touched, laid.dropped)
  }

  return { shown, typeAt, leave, paste }
}
