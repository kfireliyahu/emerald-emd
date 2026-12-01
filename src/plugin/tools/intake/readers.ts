/** `readers`: the saved readers a document keeps, listed, kept and forgotten. Split from tools/intake.ts (M67 U9, DUP-27). */

import { forgetReader, listReaders, renameReader } from '@/data/repositories/formatIntakeRepository.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { readerId, readerName, type Reader } from '@/domain/format/reader.ts'
import { instant, paragraphs, plural, table as asTable } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { resolveWritable } from '../formats/record.ts'
import { commitArg, PATH_PROP, ToolInputError, booleanProp, requireString, stringProp, type Args, type PluginTool } from '../tool.ts'

// --- readers ----------------------------------------------------------------

interface ReadersPlan {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly readers: readonly Reader[]
  readonly renames: readonly { readonly reader: Reader; readonly name: string }[]
  readonly forgets: readonly Reader[]
  readonly unknown: readonly string[]
}

interface ReaderChanges {
  readonly rename: readonly { readonly reader: string; readonly name: string }[]
  readonly forget: readonly string[]
}

function readerChangesFrom(args: Args): ReaderChanges {
  const rename = args['rename'] ?? []
  const forget = args['forget'] ?? []
  if (!Array.isArray(rename)) throw new ToolInputError('`rename` must be a list of `{ reader, name }`.')
  if (!Array.isArray(forget)) throw new ToolInputError('`forget` must be a list of reader ids.')
  return {
    rename: rename.map((each: unknown) => {
      if (typeof each !== 'object' || each === null) {
        throw new ToolInputError('Every `rename` entry is `{ reader, name }`.')
      }
      const entry = each as Record<string, unknown>
      const reader = entry['reader']
      const name = entry['name']
      if (typeof reader !== 'string' || typeof name !== 'string') {
        throw new ToolInputError('Every `rename` entry is `{ reader, name }`, both text.')
      }
      return { reader, name }
    }),
    forget: forget.map((each: unknown) => {
      if (typeof each !== 'string') throw new ToolInputError('`forget` is a list of reader ids, as text.')
      return each
    }),
  }
}

/**
 * Name or forget a format's readers — the sheet's two icons, from a
 * conversation (M26 F1, D-227/D-234). Called with nothing to change it lists
 * them, with the id a conversation names one by: a name is neither required
 * nor unique, and the file it last read can be the same for two layouts.
 */
function readersMutation(name: string, changes: ReaderChanges): Mutation<ReadersPlan> {
  const changing = changes.rename.length + changes.forget.length > 0
  const mutation: Mutation<ReadersPlan> = {
    // A call with nothing to change is the listing, and writes nothing.
    refuses: (plan) => plan.blocked !== undefined || plan.unknown.length > 0 || !changing,

    plan: (document) => {
      const found = resolveWritable(document, name)
      if ('refusal' in found) {
        return {
          declaration: undefined,
          blocked: found.refusal,
          readers: [],
          renames: [],
          forgets: [],
          unknown: [],
        }
      }
      const readers = listReaders(document.db, found.format.declaration.name)
      const byId = new Map(readers.map((each) => [readerId(each), each]))
      const unknown = [...changes.rename.map((each) => each.reader), ...changes.forget].filter(
        (id) => !byId.has(id),
      )
      return {
        declaration: found.format.declaration,
        blocked: undefined,
        readers,
        renames: changes.rename.flatMap((each) => {
          const reader = byId.get(each.reader)
          return reader === undefined ? [] : [{ reader, name: each.name.trim() }]
        }),
        forgets: changes.forget.flatMap((id) => {
          const reader = byId.get(id)
          return reader === undefined ? [] : [reader]
        }),
        unknown,
      }
    },

    describe: (plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'
      if (plan.readers.length === 0) {
        return (
          `${declaration.title} has no readers yet. A reader is made the first time a file is ` +
          'read onto it with `read_onto_format`.'
        )
      }
      const listing = asTable(
        ['Reader', 'Name', 'Files it has read', 'Last read'],
        plan.readers.map((each) => [
          readerId(each),
          readerName(each) + (each.name === undefined ? ' (the file it last read)' : ''),
          each.files.join(', '),
          instant(each.lastReadAt),
        ]),
      )
      if (plan.unknown.length > 0) {
        return paragraphs(
          `${declaration.title} has no reader ${plan.unknown.map((each) => `\`${each}\``).join(', ')}. It has:`,
          listing,
        )
      }
      if (!changing) {
        return paragraphs(
          `The readers of **${declaration.title}** — one per kind of file it has been read from, newest first.`,
          listing,
          'Send `rename: [{ reader, name }]` to name one (an empty name goes back to the file it ' +
            'last read), or `forget: [reader]` to stop offering one. **Forgetting a reader takes ' +
            'nothing back**: the rows it wrote stay, and `supersede_reading` can still remove them.',
        )
      }
      return paragraphs(
        ...plan.renames.map(
          (each) =>
            `The reader for **${readerName(each.reader)}** would be ` +
            (each.name === '' ? 'named by the file it last read again.' : `named **${each.name}**.`),
        ),
        ...plan.forgets.map(
          (each) =>
            `The reader for **${readerName(each)}** would be forgotten: a file with its header is ` +
            'no longer read by it, and reading one makes a new reader. The rows it wrote stay.',
        ),
      )
    },

    apply: (document, plan) => {
      const declaration = plan.declaration
      if (declaration === undefined || plan.blocked !== undefined || plan.unknown.length > 0 || !changing) {
        // `commit: true` on a call that changes nothing answers as the dry run does.
        return mutation.describe(plan)
      }
      for (const each of plan.renames) {
        renameReader(document.db, declaration.name, each.reader.signature, each.name)
      }
      for (const each of plan.forgets) forgetReader(document.db, declaration.name, each.signature)
      return paragraphs(
        plan.renames.length === 0 ? undefined : `${plural(plan.renames.length, 'reader')} renamed.`,
        plan.forgets.length === 0
          ? undefined
          : `${plural(plan.forgets.length, 'reader')} forgotten. Nothing they wrote was taken back.`,
      )
    },
  }
  return mutation
}

export const readersTool: PluginTool = {
  definition: {
    name: 'readers',
    title: 'A format’s readers',
    description:
      'List a declared format’s readers — one per kind of file it has read — or name and ' +
      'forget them. Dry-runs until `commit: true`. Forgetting takes back no row.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The format, by name.'),
        rename: {
          type: 'array',
          description: '`{ reader, name }`, by id; an empty name restores the file’s.',
          items: { type: 'object' },
        },
        forget: { type: 'array', description: 'Reader ids.', items: { type: 'string' } },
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
    return mutatingCall(path, commitArg(args), readersMutation(name, readerChangesFrom(args)))
  },
}
