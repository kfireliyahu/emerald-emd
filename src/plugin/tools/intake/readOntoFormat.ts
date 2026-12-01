/**
 * **Reading a document onto a declared format, from a conversation** (D-235): the
 * general form of `statement_preview` and `import_statement`, through the screen's own
 * `guessReading`, `readRows` and `tally`. The dry run is the preview, each binding beside
 * its header cell and a sample, since a remembered reading follows a moved column by its
 * header. A named link is checked by `danglingLinks`, as `REFERENCES` enforces nothing
 * here (D-067); rows that would not type and rows that do not add up stay two counts.
 */

import { lineCounts } from '@/data/intake/readingPlan.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { commitArg, PATH_PROP, ToolInputError, booleanProp, numberProp, requireString, stringProp, type PluginTool } from '../tool.ts'
import { DATE_ORDERS, FILE_PROP, RECURSIVE_PROP } from './file.ts'
import { applyBatch, askedFrom, type Batch, batchOf, batchRefuses, describeBatch } from './readMany.ts'
import { applyPlan, describePlan, type Plan, planOf, writesNothing } from './readOne.ts'

export const readOntoFormatTool: PluginTool = {
  definition: {
    name: 'read_onto_format',
    title: 'Read a file onto a declared format',
    description:
      'Read what the user already keeps onto a declared format: any .csv, .xlsx (or .xls) or .json of rows, a file ' +
      'row per table row; or **a folder of Markdown notes**, a note per row: `title`, `file`, ' +
      'each frontmatter key, `inline tags`, `body links` and `body`, with a link read from `[[name]]` or ' +
      '`[text](file.md)`; a body link naming no row is left out and named, the note still read; a hidden file is not read; ' +
      'links between notes of one folder are filled; `items` reads list items or table rows onto another format, each linked to its note. ' +
      '**Dry-runs by default**: the reader with each key\u2019s header cell and first value, the ' +
      'rows as stored, the rows that would not type and why, and **what the format claims, ' +
      'checked before a row exists**. Writes on `commit: true`. Keys come from `formats`. ' +
      '**The user maps the columns; this only guesses** — show the reader, correct it with ' +
      '`columns`. `fixed` gives a key one value for the file (a currency, a unit, the row every ' +
      'line belongs to). A column fills a `link` only by the exact unique name of its row, and ' +
      'a line naming none is refused; a link is guessed only from a header that names it. `header` writes the file\u2019s ' +
      'total, period or card as one row of another format that every line links to. ' +
      '**A source read again updates its rows** by note file name, and any file by a unique column (so a later ' +
      'export updates what an earlier one wrote): changed, added ' +
      'and gone named; gone kept unless `remove_gone`. `supersede_reading` takes a reading back. **Several ' +
      'files in one call**: `files`, each `{ file, format }` with its own columns — read in the ' +
      'order their links need, so a line names a row from a file above it; one dry run for the ' +
      'lot, written whole or not at all.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format to read onto, by name. Not with `files`.'),
        file: FILE_PROP,
        files: {
          type: 'array',
          description:
            'Instead of `format` and `file`: each `{ file, format }`, plus that file’s own columns.',
          items: { type: 'object', additionalProperties: true },
        },
        sheet: stringProp('Which sheet, or key of a .json object; defaults to the first.'),
        recursive: RECURSIVE_PROP,
        header_row: numberProp(
          'Force the header row, from 0, when the guess is wrong — exports often have a preamble.',
        ),
        date_order: stringProp(
          `How a written date is ordered: one of ${DATE_ORDERS.join(', ')}. Inferred from the ` +
            'file when omitted.',
        ),
        columns: {
          type: 'object',
          description:
            'Column number → key of the format, from what the user confirmed, or → null to read ' +
            'nothing from that column. Applied over the reader the dry run showed, so send only ' +
            'what changes; a column not named keeps its key. Omit to take the guess, or the ' +
            'reading this document already has for a file with this header.',
        },
        fixed: {
          type: 'object',
          description:
            'Key → one value for every row of this file. A currency for a `money` column, a ' +
            'unit for a `quantity` one, or the row a `link` points at, by id or unique name.',
        },
        separators: {
          type: 'object',
          description:
            'Key → what splits one cell into several members, for a column holding several of a ' +
            'list (`enums`): `{ "tags": "," }` reads `vegan, quick` as two. Never guessed; without ' +
            'one a cell is one member, and a member off the list refuses its line by name.',
        },
        header: {
          type: 'object',
          description:
            '`{ format, link, cells, fixed }`: the one row of another format this file writes and ' +
            'every line links to through `link`. `cells` is key → [row, column], **a position, ' +
            'never a value**, from 0; a negative row counts up from the last row with anything ' +
            '(a total under the lines is `[-1, 0]`). An aggregate and a claim there check it.',
        },
        items: stringProp(
          '"list" or "table": a folder’s list items or table rows as rows of `format`, each linked to its ' +
            'note’s row (read the notes in the same `files`, or before).',
        ),
        under: stringProp('With `items`: only those under this heading.'),
        remove_gone: booleanProp(
          'Read again: remove rows whose line is gone (else named, kept). Per file in `files`.',
        ),
        commit: booleanProp('Write it. Omit or false for the dry run.'),
      },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const asked = await askedFrom(args)
    if (args['files'] !== undefined && args['files'] !== null) {
      const batch: Mutation<Batch> = {
        refuses: batchRefuses,
        // A read of many lines keeps a named copy first (D-399).
        copyBefore: (plan) => ({
          what: asked.length === 1 ? `reading ${asked[0]?.loaded.fileName ?? ''}` : `reading ${asked.length} files`,
          rows: plan.plans.reduce((sum, each) => sum + lineCounts(each).typed, 0),
        }),
        plan: (document) => batchOf(document, asked),
        describe: (plan) => describeBatch(asked, plan),
        apply: (document, plan) => applyBatch(document, asked, plan),
      }
      return mutatingCall(path, commitArg(args), batch)
    }
    const name = asked[0]?.format ?? ''
    const loaded = asked[0]?.loaded
    if (loaded === undefined) throw new ToolInputError('Name a `file` to read.')

    const mutation: Mutation<Plan> = {
      refuses: writesNothing,
      copyBefore: (plan) => ({ what: `reading ${loaded.fileName}`, rows: lineCounts(plan).typed }),
      plan: (document) => planOf(document, name, loaded, args),
      describe: (plan) => describePlan(loaded, plan),
      apply: (document, plan) => applyPlan(document, loaded, plan),
    }
    return mutatingCall(path, commitArg(args), mutation)
  },
}
