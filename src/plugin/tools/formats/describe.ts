/** `formats`: what a document declares, told to a conversation, compact or in full (M19 U2). Split from tools/formats.ts (M67 U9). */

import { planIsSettled } from '@/domain/format/reconcile.ts'
import { type FormatDeclaration, tableNameFor } from '@/domain/format/declaration.ts'
import { changeMarks, listFormats, orphanedTables, planFor, rowCountOf, unreadableFormats } from '@/data/repositories/formatRepository.ts'
import { documentCurrency, listUnits, chosenWeekStart } from '@/data/repositories/unitRepository.ts'
import { readDocument } from '../../document.ts'
import { count, paragraphs, plural, section, table, verb } from '../../format.ts'
import { changesSince } from '../since.ts'
import { optionalString, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { recordFormatRowsTool } from './record.ts'
import { withFormat } from './resolve.ts'
import { changedDay, compactColumn, describeFormat, unitsText } from './text.ts'
import { updateFormatRowsTool } from './update.ts'

/**
 * **What a row looks like, one line per format** (M47 U2, D-460) — what
 * `start_here` appends after its views, so that the first call of a session is
 * enough to write a row.
 *
 * A week on three documents found every session calling `formats` once per
 * format it was about to write, up to eight times, 3 to 6 KB each, before it
 * could record a unit. The columns belong to the document, so nothing beside
 * it can say them; this is them, generated from the declarations, so it cannot
 * be stale. `formats` stays the whole declaration, with its prose.
 *
 * **A pack's locked format is named, never spelled out**: its rows are written
 * only through the pack (D-269), so its columns are not what a writer needs,
 * and a ledger's thirty-four would be most of the answer.
 */
export function compactDeclarations(declarations: readonly FormatDeclaration[]): string {
  if (declarations.length === 0) return ''
  const open = declarations.filter((each) => each.owner === undefined)
  const packs = new Map<string, string[]>()
  for (const each of declarations) {
    if (each.owner === undefined) continue
    packs.set(each.owner.pack, [...(packs.get(each.owner.pack) ?? []), each.name])
  }
  const lines = open.map((declaration) => {
    const columns = [
      ...declaration.columns.map(compactColumn),
      ...(declaration.derived ?? []).map((each) => `${each.name} = \`${each.expression}\``),
    ]
    return `- \`${declaration.name}\` — ${columns.join(' · ')}`
  })
  return paragraphs(
    '### What a row looks like',
    open.length === 0
      ? undefined
      : '**Bold** is required, a column with no type is text, `a|b` is one of and `[a|b]` several, ' +
          '`→ x` is a row of x and `→ [x]` a list of them, and `name = …` is worked out, never written.',
    lines.join('\n'),
    open.length === 0
      ? undefined
      : '`record_format_rows` and `update_format_rows` write on the first call (`commit: false` previews); ' +
          '`delete_format_rows` is a dry run until `commit: true`. A link takes the row’s id, or its name when one row has it. ' +
          '`formats` with a `format` is the whole declaration: its notes, units and what must hold.',
    writeShapeText(open),
    ...[...packs].map(
      ([pack, names]) =>
        `Written only through the ${pack} pack: ${names.join(', ')}. \`formats\` reads any of them.`,
    ),
  )
}

/** The one array a write tool's schema takes — `rows`, `edits` — and what each entry of it may hold. */
function batchKeyOf(tool: PluginTool): { readonly key: string; readonly entry: readonly string[] } {
  const properties = (tool.definition.inputSchema.properties ?? {}) as Record<string, { type?: string; items?: { properties?: object } }>
  const found = Object.entries(properties).find(([, each]) => each.type === 'array')
  if (found === undefined) throw new Error(`${tool.definition.name} takes no list.`)
  return { key: found[0], entry: Object.keys(found[1].items?.properties ?? {}) }
}

/**
 * **What a write looks like, in one line** (M51 F4) — read off the two tools'
 * own schemas, so it cannot name a key they have not got: a driver took three
 * tries at an edit's shape, guessing `rows`, `match` and `set` before `edits`,
 * `where` and `values`. The row named is a declared format's own unique column.
 */
function writeShapeText(open: readonly FormatDeclaration[]): string | undefined {
  const keyed = open.find((each) => each.columns.some((column) => column.unique && column.type === 'text'))
  if (keyed === undefined) return undefined
  const unique = keyed.columns.find((column) => column.unique && column.type === 'text')?.name ?? 'id'
  const record = batchKeyOf(recordFormatRowsTool)
  const update = batchKeyOf(updateFormatRowsTool)
  const where = update.entry.includes('where') ? 'where' : 'id'
  const values = update.entry.includes('values') ? 'values' : (update.entry[0] ?? 'values')
  return (
    `A write’s shape: \`record_format_rows format:${keyed.name} ${record.key}:[{…}]\` · ` +
    `\`update_format_rows format:${keyed.name} ${update.key}:[{${where}:{${unique}:…}, ${values}:{…}}]\`.`
  )
}

export const formatsTool: PluginTool = {
  definition: {
    name: 'formats',
    title: 'Declared formats',
    description:
      'What kinds of thing this document holds — every format ' +
      'declared in it, with its columns, their types, units, bounds and enum members, and the ' +
      'prose the author wrote around them. The columns are declared per document: `start_here` ' +
      'ends with one line per format, enough to write a row, and this is the whole declaration. ' +
      'Name a `format` for its full column list; omit it for the list of ' +
      'what is declared. Give `since` for the rows added, changed and removed since an earlier ' +
      'version — before a commit message, or to close a sitting. Reads the file; never modifies it.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('One declared format by name, for its full column list.'),
        since: stringProp(
          '`commit` for the document’s last git commit, or the absolute path of an earlier `.emd`, such as a copy Emerald kept.',
        ),
      },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const wanted = optionalString(args, 'format')
    const since = optionalString(args, 'since')

    return readDocument(path, (document) => {
      // M66 U4 (D-663): which rows changed, rather than when.
      if (since !== undefined) return changesSince(document, since, wanted)
      if (wanted !== undefined) {
        return withFormat(document, wanted, (declaration) => describeFormat(document, declaration))
      }

      const declared = listFormats(document.db)
      const unreadable = unreadableFormats(document.db)
      const orphans = orphanedTables(document.db)

      if (declared.length === 0 && unreadable.length === 0) {
        return paragraphs(
          `${document.path} declares no formats.`,
          'A format is a kind of thing this document can hold — an ingredient, a book, a ' +
            'workout — declared as markdown and compiled to a real typed table at `#/formats` ' +
            'in the app, or by `declare_format` here. Ask the user what one row is, what they ' +
            'will want to ask of it later, and whether any of its figures relate; the columns ' +
            'fall out of those answers. If they already keep it — a spreadsheet, a .json of rows, ' +
            'or a folder of Markdown notes — declare the format and then `read_onto_format` it onto it.',
        )
      }

      const marks = changeMarks(document.db)
      const unsettledNames = declared
        .filter((declaration) => !planIsSettled(planFor(document.db, declaration)))
        .map((declaration) => declaration.name)

      return paragraphs(
        `${plural(declared.length, 'format')} declared in ${document.path}.`,
        declared.length === 0
          ? undefined
          : table(
              ['Format', 'Name', 'Table', 'Columns', 'Rows', 'Last changed'],
              declared.map((declaration) => [
                declaration.title,
                declaration.name,
                tableNameFor(declaration),
                count(declaration.columns.length),
                count(rowCountOf(document.db, declaration)),
                // M47 U5 (D-462): a format nobody writes says so.
                changedDay(marks.get(declaration.name)),
              ]),
            ),
        declared.length === 0
          ? undefined
          : 'Call this again with a `format` name for its columns — that is what says what a ' +
            'row looks like, and the columns belong to this document rather than to this build.',
        unsettledNames.length === 0
          ? undefined
          : `${plural(unsettledNames.length, 'format')} — ${unsettledNames.join(', ')} — ` +
            `${verb(unsettledNames.length, 'has', 'have')} a table that does not match the ` +
            'declaration, and nothing here will touch one until the app has opened the ' +
            'document once.',
        unreadable.length === 0
          ? undefined
          : section(
              'Declared, and not readable by this build',
              table(
                ['Format', 'Why'],
                unreadable.map((one) => [one.name, one.reason]),
              ),
            ),
        orphans.length === 0
          ? undefined
          : `${plural(orphans.length, 'table')} — ${orphans.join(', ')} — ${verb(orphans.length, 'carries', 'carry')} ` +
            'the declared-format prefix with no declaration behind it. Left strictly alone.',
        unitsText(listUnits(document.db), documentCurrency(document.db), chosenWeekStart(document.db)),
      )
    })
  },
}
