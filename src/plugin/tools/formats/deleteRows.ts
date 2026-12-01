/** `delete_format_rows`: removing rows, dry-run until `commit: true` (D-573). Split from tools/formats.ts (M67 U9). */

import { type StoredRow } from '@/domain/format/row.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { listFormats, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { deleteRows, linkingSentences, readRow, rowsLinkingTo } from '@/data/repositories/formatRowRepository.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { SEEDED_UNITS, type UnitTable } from '@/domain/format/unit.ts'
import { paragraphs, plural } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { commitArg, ToolInputError, booleanProp, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { rowBlock } from './read.ts'
import { refusalText, type Refused, resolveWritable } from './record.ts'
import { BATCH_MAX } from './resolve.ts'

// --- delete_format_rows -----------------------------------------------------

interface RemovePlan {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly rows: readonly StoredRow[]
  readonly refusals: readonly Refused[]
  /**
   * The units the document held when this was planned (U4a, D-223).
   *
   * Carried on the plan rather than read again in `describe`, which has no
   * document: a preview that judged a row against a different unit table from
   * the one the count came off would be a verifier proving something other than
   * what it checked, which is the law this file is built on (D-138).
   */
  readonly units: UnitTable
}

function removeMutation(name: string, ids: readonly string[]): Mutation<RemovePlan> {
  return {
    copyBefore: (plan) => ({ what: `removing ${plan.rows.length} rows of ${name}`, rows: plan.rows.length }),
    // Whole or not at all, so a refused batch takes no copy of the document
    // to explain that nothing happened.
    refuses: (plan) => plan.blocked !== undefined || plan.refusals.length > 0,

    plan: (document) => {
      const resolved = resolveWritable(document, name)
      if ('refusal' in resolved) {
        return {
          declaration: undefined,
          blocked: resolved.refusal,
          rows: [],
          refusals: [],
          units: SEEDED_UNITS,
        }
      }
      const declaration = resolved.format.declaration

      const rows: StoredRow[] = []
      const refusals: Refused[] = []
      ids.forEach((id, index) => {
        const row = readRow(document.db, declaration, id)
        if (row === undefined) refusals.push({ index, reason: `No row with id ${id}.` })
        else rows.push(row)
      })

      // Refused, not cascaded, while anything links to them (M24 U11, D-263) —
      // the same check `deleteRows` makes, asked first so the dry run says it.
      const linking = rowsLinkingTo(
        document.db,
        declaration,
        rows.map((row) => row.id),
        listFormats(document.db),
      )
      if (linking.length > 0) {
        return {
          declaration,
          blocked: paragraphs(
            `**Nothing would be removed from ${declaration.title}**: other rows still link to ` +
              `${rows.length === 1 ? 'it' : 'them'}, and would be left naming nothing.`,
            linkingSentences(document.db, declaration, linking)
              .map((sentence) => `- ${sentence}`)
              .join('\n'),
            'Re-link or clear those rows first with `update_format_rows`, or remove them in the ' +
              'same call if they belong to this format. Nothing is removed on anybody’s behalf.',
          ),
          rows,
          refusals,
          units: SEEDED_UNITS,
        }
      }
      return { declaration, blocked: undefined, rows, refusals, units: listUnits(document.db) }
    },

    describe: (plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'id')
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      return paragraphs(
        `${plural(plan.rows.length, 'row')} of ${declaration.title} would be removed. ` +
          '**There is no undo for this beyond the copy taken before the write.**',
        plan.rows.map((row) => rowBlock(declaration, row, plan.units)).join('\n\n'),
      )
    },

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'id')
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      const gone = deleteRows(
        document.db,
        declaration,
        plan.rows.map((row) => row.id),
        listFormats(document.db),
      )
      return paragraphs(
        `${plural(gone.length, 'row')} removed from ${declaration.title}, which now holds ` +
          `${plural(rowCountOf(document.db, declaration), 'row')}.`,
        'The copy taken before this write is the way back.',
      )
    },
  }
}

export const deleteFormatRowsTool: PluginTool = {
  definition: {
    name: 'delete_format_rows',
    title: 'Remove rows of a declared format',
    description:
      'Remove rows from a declared format by id — **a list of them in one call**. ' +
      '**Refused while any other row still links ' +
      'to one of them** — the dry run names those rows; re-link or clear them first. The app ' +
      'removes one row at a time from ' +
      '`#/formats/<name>`; this is how thirty go at once, after printing every one of them in ' +
      'full. Writes nothing until `commit: true`; a copy of the document is taken first, and it ' +
      'is the only way back.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format, by name.'),
        ids: {
          type: 'array',
          description: `Row ids, as \`format_rows\` printed them. Up to ${String(BATCH_MAX)}.`,
          items: { type: 'string' },
        },
        commit: booleanProp('Remove them. Omit or false for the dry run.'),
      },
      required: ['path', 'format', 'ids'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const name = requireString(args, 'format')

    const raw = args['ids']
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new ToolInputError('`ids` must be a non-empty array of row ids.')
    }
    if (raw.length > BATCH_MAX) {
      throw new ToolInputError(
        `That is ${String(raw.length)} ids; the ceiling is ${String(BATCH_MAX)} in one call.`,
      )
    }
    const ids = raw.map((id, index) => {
      if (typeof id !== 'string' || id.trim() === '') {
        throw new ToolInputError(`\`ids[${String(index)}]\` must be a non-empty string.`)
      }
      return id
    })

    return mutatingCall(path, commitArg(args), removeMutation(name, ids))
  },
}
