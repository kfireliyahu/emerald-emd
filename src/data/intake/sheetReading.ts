/**
 * A spreadsheet as the engine reads one (D-226): `src/domain/format/` may import neither the
 * pack nor a parser (`boundary.test.ts`, D-221), so this seam sits between `sheetTable.ts` and
 * the engine. It drops error cells and the time of day on a date; nothing else.
 */

import type { ReadCell, ReadTable } from '@/domain/format/reading.ts'
import type { SheetCell, SheetTable } from '../importer/sheetTable.ts'

/** A sheet as a table the engine can run a reading over. */
export function readTableOf(sheet: SheetTable): ReadTable {
  return {
    rows: sheet.rows.map((row) => row.map(readCellOf)),
    columnCount: sheet.columnCount,
  }
}

/**
 * One cell.
 *
 * **An error cell becomes empty and a date loses its time**, which are the two
 * places this conversion is lossy and both are deliberate. `#REF!` is not a
 * value of any column, and a spreadsheet date carrying 00:00:00 is a date —
 * D-004's *dates are date-only values* is the rule that has held since the first
 * commit, and the place it gets broken is a conversion like this one.
 */
function readCellOf(cell: SheetCell): ReadCell {
  switch (cell.kind) {
    case 'string':
      return cell.value.trim() === '' ? { kind: 'empty', text: cell.text } : { kind: 'text', text: cell.value }
    case 'number':
      return { kind: 'number', text: cell.text, value: cell.value }
    case 'boolean':
      return { kind: 'boolean', text: cell.text, value: cell.value }
    case 'date':
      return {
        kind: 'date',
        text: cell.text,
        year: cell.value.year,
        month: cell.value.month,
        day: cell.value.day,
      }
    default:
      return { kind: 'empty', text: cell.text }
  }
}
