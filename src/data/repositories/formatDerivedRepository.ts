/**
 * A format's derived columns, read (D-334) — the view's own `SELECT` from `derived.ts`, run here
 * so a document not yet reconciled answers the same. An empty cell gets its reason from the
 * TypeScript evaluator over the same row: the view says nothing, the screen says why.
 */

import type { Database } from 'sql.js'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { evaluateDerived, type CompiledDerived, type DerivedValue } from '@/domain/format/derived.ts'
import type { StoredRow } from '@/domain/format/row.ts'
import { SEEDED_UNITS, type UnitTable } from '@/domain/format/unit.ts'

import {
  derivedCellOf,
  derivedFiguresOf,
  inputsWithAggregates,
  type FormatIndex,
} from './formatJoinRepository.ts'

/** One derived column's figure on one row. */
export interface RowDerived {
  readonly compiled: CompiledDerived
  readonly value: DerivedValue
}

/**
 * The derived figures of these rows, by row id, in declaration order.
 *
 * Empty when the format declares none. A cell SQL left empty carries the
 * sentence saying which input is missing, worked out only for those cells.
 */
export function derivedOf(
  db: Database,
  declaration: FormatDeclaration,
  rows: readonly StoredRow[],
  formats: FormatIndex,
  units: UnitTable = SEEDED_UNITS,
  /**
   * The asking runtime's day, `YYYY-MM-DD` — the app's `ui/today.ts` or the
   * plugin's — for a column that reads `today` (D-472). Without it
   * such a column is empty, saying so.
   */
  today?: string,
): ReadonlyMap<string, readonly RowDerived[]> {
  const out = new Map<string, readonly RowDerived[]>()
  if ((declaration.derived ?? []).length === 0 || rows.length === 0) return out
  // The SQL half lives beside the join: a total over this format
  // reads the same figures, so the two can never disagree about a row.
  const { compiled, figures } = derivedFiguresOf(db, declaration, rows, formats, units, today)

  for (const row of rows) {
    const found = figures.get(row.id)
    let inputs: ReturnType<typeof inputsWithAggregates> | undefined
    const values = compiled.map((each): RowDerived => {
      const value = derivedCellOf(each, found)
      if (value !== undefined) return { compiled: each, value }
      if (each.clock && today === undefined) {
        return { compiled: each, value: { kind: 'EMPTY', reason: 'It reads today, and nothing here said what day it is.' } }
      }
      inputs ??= inputsWithAggregates(db, declaration, row, formats, units)
      const worked = evaluateDerived(each, inputs, units, today)
      return {
        compiled: each,
        value:
          worked.kind === 'EMPTY'
            ? worked
            : // SQL said nothing and TypeScript has a figure: two currencies
              // met on this row.
              { kind: 'EMPTY', reason: 'Two currencies meet here, and nothing knows a rate between them.' },
      }
    })
    out.set(row.id, values)
  }
  return out
}

