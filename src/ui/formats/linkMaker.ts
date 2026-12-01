/**
 * **A link field makes what is missing in place** (M55 U6, D-550): the row
 * checked and written as `record_format_rows` writes it, so no new write.
 * Moved out of screens/FormatRows.tsx (M67 U18).
 */

import type { Database } from 'sql.js'
import { toISODate } from '@/core/time.ts'
import { describeTableError, insertRows } from '@/data/repositories/formatRowRepository.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { Format } from '@/domain/format/format.ts'
import { rowWriteRefusalOnScreen } from '@/domain/format/owner.ts'
import { screenWords } from '@/domain/format/row.ts'
import { atItsField } from '@/ui/formats/entryMeasures.ts'
import { type LinkMaker } from '@/ui/formats/Field.tsx'
import { linkChoicesOf, newLinked, stageLinked } from '@/ui/formats/linkTargets.ts'
import { type SheetData } from '@/ui/formats/sheetData.ts'
import { today } from '@/ui/today.ts'

/** What a link field of a format whose rows can be written makes in place. */
export function linkMakerOf(
  db: Database,
  declarations: readonly FormatDeclaration[],
  units: SheetData['units'],
  mutate: (work: (database: Database) => void) => void,
): LinkMaker {
  const targetOf = (name: string): FormatDeclaration | undefined => declarations.find((each) => each.name === name)
  return {
    one: (target) => (targetOf(target)?.title ?? target).toLowerCase(),
    plan: (target, typed) => {
      const format = targetOf(target)
      // A pack's format is written only through the pack (D-269).
      if (format === undefined || rowWriteRefusalOnScreen(Format.of(format)) !== undefined) return undefined
      return newLinked(db, format, typed, toISODate(today()))
    },
    choices: (target) => {
      const format = targetOf(target)
      return format === undefined ? [] : linkChoicesOf(db, format)
    },
    make: (made) => {
      const staged = stageLinked(db, made, toISODate(today()), declarations)
      // Said as a screen says it, at its field (M55 U5).
      if ('refusals' in staged) {
        return {
          refusals: staged.refusals.map((each) => ({
            column: each.column,
            reason: atItsField(screenWords(each.reason, made.format), each.column),
          })),
        }
      }
      try {
        mutate((database) => {
          insertRows(database, made.format, [staged.row.cells], [staged.row.id])
        })
      } catch (error) {
        return { refusals: [{ column: undefined, reason: describeTableError(made.format, error).reason }] }
      }
      return { id: staged.row.id }
    },
    units,
    today: toISODate(today()),
  }
}
