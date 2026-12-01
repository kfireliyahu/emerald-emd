/** `delete_format`: a declared format and its table removed. Split from tools/formats.ts (M67 U9). */

import { type FormatDeclaration, tableNameFor } from '@/domain/format/declaration.ts'
import { deleteFormat, formatsPointingAt, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { plural, verb } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { deleteFormatRefusal } from '@/domain/format/owner.ts'
import { commitArg, booleanProp, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { Format } from '@/domain/format/format.ts'

// --- delete_format ----------------------------------------------------------

/**
 * **Take a format away** — M24 U3, D-254. The widest destructive act the engine
 * has, and D-251 left open whether a conversation may do it at all. It may, on
 * the terms the screen already sets: **refused while another format links to it
 * or folds it** (`formatsPointingAt`, the screen's own guard — nothing here is
 * removed on somebody's behalf), a dry run that says how many rows go with it,
 * and the backup every commit takes. Refusing it outright would leave a
 * conversation that made a format by mistake unable to undo it, which is the
 * more dangerous half on its own — the argument `supersede_reading` was built on.
 */
interface DeleteFormatPlan {
  readonly declaration: FormatDeclaration | undefined
  readonly rows: number
  readonly blocked: string | undefined
}

function deleteFormatMutation(name: string): Mutation<DeleteFormatPlan> {
  return {
    copyBefore: (plan) => ({ what: `removing ${name}`, rows: plan.rows }),
    refuses: (plan) => plan.blocked !== undefined,

    plan: (document) => {
      const nothing = (blocked: string): DeleteFormatPlan => ({
        declaration: undefined,
        rows: 0,
        blocked,
      })
      const resolved = document.format(name)
      if ('refusal' in resolved) return nothing(resolved.refusal)
      const declaration = resolved.format.declaration
      const owned = deleteFormatRefusal(Format.of(declaration))
      if (owned !== undefined) return nothing(owned)

      const referrers = formatsPointingAt(document.db, declaration.name)
      if (referrers.length > 0) {
        return nothing(
          `\`${declaration.name}\` cannot go while ${referrers.map((each) => `\`${each}\``).join(', ')} ` +
            `${verb(referrers.length, 'refers', 'refer')} to it — a link would be left naming rows ` +
            'that are not there, and an aggregate folding a table that is gone. **Nothing was ' +
            'written.** Nothing in this document is removed on somebody’s behalf: take the link ' +
            'or the aggregate out first — `extend_format` `remove`, the link once its cells are ' +
            'emptied — or remove those formats.',
        )
      }
      return { declaration, rows: rowCountOf(document.db, declaration), blocked: undefined }
    },

    describe: (plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const declaration = plan.declaration
      if (declaration === undefined) return 'No declaration resolved.'
      return (
        `Would remove **${declaration.title}** (\`${declaration.name}\`): its declaration, the ` +
        `table \`${tableNameFor(declaration)}\` and **${plural(plan.rows, 'row')}** in it, and the ` +
        'record of which files wrote them. Nothing else in the document refers to it. A copy of ' +
        'the document is taken before the write, and that copy is the only way back.'
      )
    },

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const declaration = plan.declaration
      if (declaration === undefined) return 'No declaration resolved.'
      deleteFormat(document.db, declaration.name)
      return `**${declaration.title}** is gone, with ${plural(plan.rows, 'row')}.`
    },
  }
}

export const deleteFormatTool: PluginTool = {
  definition: {
    name: 'delete_format',
    title: 'Remove a format and every row in it',
    description:
      'Remove a declared format: its declaration, its table and **every row in it**. Refused ' +
      'while another format links to it or folds its rows. The dry run says how many rows go; ' +
      'show that to the user, and call again with `commit: true` only on a plain yes. To remove ' +
      'some rows, use `delete_format_rows` instead.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The format to remove, by name.'),
        commit: booleanProp('Remove it. Omit or false for the dry run.'),
      },
      required: ['path', 'format'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) =>
    mutatingCall(
      requireString(args, 'path'),
      commitArg(args),
      deleteFormatMutation(requireString(args, 'format')),
    ),
}
