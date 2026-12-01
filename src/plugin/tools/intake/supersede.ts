/** `supersede_reading`: an earlier reading's rows replaced by a new one's. Split from tools/intake.ts (M67 U9, DUP-27). */

import { listIntakes, supersedeIntake, type Intake } from '@/data/repositories/formatIntakeRepository.ts'
import { listFormats, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { indexOf } from '@/data/repositories/formatJoinRepository.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { count, instant, paragraphs, plural, table as asTable } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { resolveWritable } from '../formats/record.ts'
import { commitArg, PATH_PROP, booleanProp, optionalString, requireString, stringProp, type PluginTool } from '../tool.ts'

// --- supersede_reading ------------------------------------------------------

interface SupersedePlan {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly intakes: readonly Intake[]
  readonly chosen: Intake | undefined
  readonly unknown: string | undefined
}

function supersedeMutation(name: string, id: string | undefined): Mutation<SupersedePlan> {
  return {
    // Listing what a format has read is the whole of a call with no `reading`,
    // and it writes nothing — so it must not invite a commit, and must not take
    // a copy of the document to say so (D-217, D-220).
    refuses: (plan) =>
      plan.blocked !== undefined ||
      plan.unknown !== undefined ||
      plan.chosen === undefined ||
      plan.chosen.rowCount === 0,
    // Taking back a large reading is a large removal (D-399).
    copyBefore: (plan) =>
      plan.chosen === undefined
        ? undefined
        : { what: `taking back ${plan.chosen.fileName}`, rows: plan.chosen.rowCount },

    plan: (document) => {
      const found = resolveWritable(document, name)
      if ('refusal' in found) {
        return {
          declaration: undefined,
          blocked: found.refusal,
          intakes: [],
          chosen: undefined,
          unknown: undefined,
        }
      }
      const intakes = listIntakes(document.db, found.format.declaration.name)
      const chosen = id === undefined ? undefined : intakes.find((one) => one.id === id)
      return {
        declaration: found.format.declaration,
        blocked: undefined,
        intakes,
        chosen,
        unknown: id !== undefined && chosen === undefined ? id : undefined,
      }
    },

    describe: (plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      if (plan.intakes.length === 0) {
        return `No file has been read onto ${declaration.title}. There is nothing to take back.`
      }

      const listing = asTable(
        ['Reading', 'File', 'Read on', 'Rows it still has'],
        plan.intakes.map((one) => [
          one.id,
          one.fileName,
          instant(one.readAt),
          one.rowCount === 0 ? 'none — already superseded' : count(one.rowCount),
        ]),
      )

      if (plan.unknown !== undefined) {
        return paragraphs(
          `${declaration.title} has no reading \`${plan.unknown}\`. It has:`,
          listing,
        )
      }

      if (plan.chosen === undefined) {
        return paragraphs(
          `Every file read onto **${declaration.title}**, most recent first.`,
          listing,
          'Call this again with `reading` set to one of those ids to take back what it wrote. ' +
            '**The rows go and the reader stays**, so reading a corrected export is one call ' +
            'rather than a fresh reader.',
        )
      }

      if (plan.chosen.rowCount === 0) {
        return paragraphs(
          `The reading of **${plan.chosen.fileName}** has no rows left — it was superseded ` +
            'already, and its reader is kept so the file can be read again.',
          listing,
        )
      }

      return paragraphs(
        `**${plural(plan.chosen.rowCount, 'row')} would be taken out of ${declaration.title}** — ` +
          `exactly the rows ${plan.chosen.fileName} wrote on ${instant(plan.chosen.readAt)}, and ` +
          'no others' +
          (plan.chosen.reading.header === undefined
            ? '.'
            : ` — and the one row of ${plan.chosen.reading.header.format} it wrote as their header.`),
        'The reader that read that file **stays**. Removing rows and forgetting how to read a ' +
          'document are two different acts, and supersede → correct the file → read it again is ' +
          'the ordinary flow.',
        'A row somebody has since corrected by hand goes with the rest: the document records ' +
          'which rows that file wrote, not which of them are still as it left them.',
      )
    },

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const declaration = plan.declaration
      const chosen = plan.chosen
      if (declaration === undefined || chosen === undefined) return 'Nothing was taken back.'

      const removed = supersedeIntake(
        document.db,
        chosen.id,
        declaration,
        indexOf(listFormats(document.db)),
      )
      return paragraphs(
        `**${plural(removed, 'row')} taken out of ${declaration.title}**, which now holds ` +
          `${plural(rowCountOf(document.db, declaration), 'row')}.`,
        removed === chosen.rowCount
          ? undefined
          : `The reading wrote ${plural(chosen.rowCount, 'row')}; ${count(removed)} were still ` +
            'there. The rest had been removed by hand already, and the count above is what ' +
            'actually happened.',
        `The reader for ${chosen.fileName} is kept. Read the corrected file with ` +
          '`read_onto_format` and it will be recognised by its header.',
        chosen.reading.header === undefined
          ? undefined
          : `The header row it wrote into ${chosen.reading.header.format} went with them.`,
      )
    },
  }
}

export const supersedeReadingTool: PluginTool = {
  definition: {
    name: 'supersede_reading',
    title: 'Take back what one file wrote',
    description:
      'Take back the rows one file wrote onto a declared format — **exactly those rows and no ' +
      'others**. Called with no `reading`, it lists every file read onto the format with when, ' +
      'and how many rows each still has. **Dry-runs by default** and writes nothing until ' +
      '`commit: true`. **The reader is kept** (forgetting one is `readers`), so supersede → ' +
      'correct the file → read it again is one call each. This is how a file read twice stops ' +
      'being two copies; a file is matched by its bytes, never row by row.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format, by name.'),
        reading: stringProp(
          'The reading to take back, by id. Omit to list what this format has read.',
        ),
        commit: booleanProp('Do it. Omit or false for the dry run.'),
      },
      required: ['path', 'format'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const name = requireString(args, 'format')
    return mutatingCall(
      path,
      commitArg(args),
      supersedeMutation(name, optionalString(args, 'reading')),
    )
  },
}
