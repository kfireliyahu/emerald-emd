/** The sheet's foot (M26 U2): the rows typed or pasted and not yet written, and the batches left and refused. Moved out of screens/FormatRows.tsx (M67 U9, DUP-29). */

import { type RowDraft } from '@/domain/format/rowDraft.ts'
import { type FootRefusal } from '@/ui/formats/RowSheet.tsx'
import { type Translate } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'

/** One cell, or one row, of the foot that stops a write — and why (M55 U5, D-545). */
export type FootProblem = FootRefusal & { readonly reason: string }

/** " Two cells to put right, each said under it." — or nothing when every problem is a row's. */
export function cellsToPutRight(refusals: readonly FootProblem[], t: Translate): string {
  const cells = refusals.filter((each) => each.column !== undefined).length
  if (cells === 0) return ''
  return ` ${t(countKey('formats.rows.cellsToPutRight', cells), { count: cells })}`
}

/** The foot's drafts, the batch each belongs to, and every refusal. */
export interface FootState {
  readonly drafts: readonly RowDraft[]
  readonly groups: readonly number[]
  readonly refusals: readonly FootProblem[]
  /** The batches left and refused, by group, until they are written (M29 F2). */
  readonly held: readonly number[]
  /** Cells a paste had past the last column. */
  readonly dropped: number
}

export const EMPTY_FOOT: FootState = { drafts: [], groups: [], refusals: [], held: [], dropped: 0 }

/** Empty rows at the foot, at the least. */
export const FOOT_ROWS = 3

let groupCount = 0
/** A batch's name. Only ever compared for equality, inside one screen. */
export function nextGroup(): number {
  groupCount += 1
  return groupCount
}
