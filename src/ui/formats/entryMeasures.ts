/** An entry's measures beside the sheet: its name, its verdicts folded, its linked rows, and where a problem is said. Moved out of screens/FormatRows.tsx (M67 U9, DUP-29). */

import { inputsWithAggregates } from '@/data/repositories/formatJoinRepository.ts'
import { labelColumn, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { evaluateIdentity } from '@/domain/format/identity.ts'
import { readValue, screenWords, type RowVerdict, type StoredRow } from '@/domain/format/row.ts'
import { cellText } from '@/ui/formats/cellText.ts'
import { oneUnitOf } from '@/domain/format/view/ready.ts'
import { entryLinked } from '@/data/repositories/formatLinkViewRepository.ts'
import { figureOf, isPercentFigure } from '@/ui/formats/EntryValue.tsx'
import { linkedRowOf, type LinkedRow } from '@/ui/formats/LinkViews.tsx'
import type { RowDerived } from '@/data/repositories/formatDerivedRepository.ts'
import { convert, type UnitTable } from '@/domain/format/unit.ts'
import type { Database } from 'sql.js'
import { type Translate } from '@/i18n/current.ts'

/** What a row is called, as a delete names it: its first column with something in it, else its id. */
export function rowName(declaration: FormatDeclaration, row: StoredRow): string {
  // Its name first — its first text column, what every list calls it by — then anything it has.
  const named = labelColumn(declaration)
  const name = named === undefined ? '' : cellText(readValue(named, row))
  if (name !== '') return name
  return (
    declaration.columns.map((column) => cellText(readValue(column, row))).find((text) => text !== '') ?? row.id
  )
}

/**
 * One row's identities, judged through the join.
 *
 * `verdictsOf` alone would be cheaper and would be wrong for any identity that
 * names a total: it would say `unchecked` on this screen for a row a
 * conversation reports as `proved`. See the head of this file.
 */
export function foldedVerdicts(
  db: Parameters<typeof inputsWithAggregates>[0],
  declaration: FormatDeclaration,
  row: StoredRow,
  formats: Parameters<typeof inputsWithAggregates>[3],
  units: Parameters<typeof inputsWithAggregates>[4],
): readonly RowVerdict[] {
  if (declaration.identities.length === 0) return []
  const inputs = inputsWithAggregates(db, declaration, row, formats, units)
  return declaration.identities.map((identity) => ({
    identity,
    verdict: evaluateIdentity(identity, inputs, units),
  }))
}

/**
 * **What the entry's ways measure against, over the page of rows** (D-402): the
 * largest figure of each number column and worked-out figure — a percent's in
 * percent, a quantity's in the one unit it is shown in — and that one unit.
 */
export function entryMeasures(
  declaration: FormatDeclaration,
  rows: readonly StoredRow[],
  worked: ReadonlyMap<string, readonly RowDerived[]>,
  units: UnitTable,
): { largest: ReadonlyMap<string, number>; oneUnit: ReadonlyMap<string, string> } {
  const largest = new Map<string, number>()
  const oneUnit = new Map<string, string>()
  const keep = (name: string, figure: number | undefined): void => {
    if (figure === undefined || !Number.isFinite(figure)) return
    largest.set(name, Math.max(largest.get(name) ?? figure, figure))
  }
  for (const column of declaration.columns) {
    if (column.type === 'quantity') {
      const read = rows.map((row) => readValue(column, row))
      const amounts = read.flatMap((value) =>
        typeof value === 'object' && value !== null && 'amount' in value ? [value] : [],
      )
      const into = oneUnitOf(column.unit, amounts.map((each) => each.unit))
      if (into === undefined) continue
      oneUnit.set(column.name, into)
      for (const each of amounts) {
        const converted = each.unit === into ? { value: each.amount } : convert(units, each.amount, each.unit, into)
        if ('value' in converted) keep(column.name, converted.value)
      }
      continue
    }
    if (!['integer', 'real', 'decimal', 'percent'].includes(column.type)) continue
    for (const row of rows) {
      const value = readValue(column, row)
      if (typeof value === 'number' || typeof value === 'string') keep(column.name, figureOf(column, String(value)))
    }
  }
  for (const derived of worked.values()) {
    for (const each of derived) {
      if (each.value.kind !== 'NUMBER') continue
      keep(each.compiled.declaration.name, isPercentFigure(each, declaration.columns) ? each.value.value * 100 : each.value.value)
    }
  }
  return { largest, oneUnit }
}

/** The rows one row's links name, as words a card or a list draws (D-402). */
export function linkedRows(
  db: Database,
  declaration: FormatDeclaration,
  declarations: readonly FormatDeclaration[],
  row: StoredRow,
  t: Translate,
): ReadonlyMap<string, LinkedRow> {
  const lines = entryLinked(db, declaration, declarations, row)
  const labels = new Map([...lines].map(([id, line]) => [id, linkedRowOf(line, new Map(), t).name]))
  return new Map([...lines].map(([id, line]) => [id, linkedRowOf(line, labels, t)]))
}

/** A problem with an entry, at its field — or about the row, when `column` is nothing (M55 U5, D-545). */
export interface EntryProblem {
  readonly column: string | undefined
  readonly reason: string
}

/**
 * A sentence said under its own field, without the field's name in front —
 * `milestone: no milestone is called "M9".` reads `No milestone is called "M9".`
 * there (M55 U5, D-545).
 */
export function atItsField(reason: string, column: string | undefined): string {
  if (column === undefined || !reason.startsWith(`${column}: `)) return reason
  const rest = reason.slice(column.length + 2)
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Every problem as one line, or nothing when there is none. */
export function joined(problems: readonly EntryProblem[]): string | undefined {
  return problems.length === 0 ? undefined : problems.map((each) => each.reason).join(' ')
}

/** A refusal as the screen says it: the conversation's keys and tool names left out (M33 U2). */
export function spoken(reason: string | undefined, declaration: FormatDeclaration): string | undefined {
  return reason === undefined ? undefined : screenWords(reason, declaration)
}
