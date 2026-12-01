/** `update_format_rows`: edits to rows a call addresses by key or by match. Split from tools/formats.ts (M67 U9). */

import { brokenConstraints, coerceEdit, selfLinks, type StoredRow, type StoredValue } from '@/domain/format/row.ts'
import { type ColumnDeclaration, type FormatDeclaration, moneyColumnNames } from '@/domain/format/declaration.ts'
import { listFormats, listDeclarations } from '@/data/repositories/formatRepository.ts'
import { isHeldTo, linkLabels, listRows, readRow, repeatedValues, updateRow } from '@/data/repositories/formatRowRepository.ts'
import { findersFor, rulesSetting, withRules } from '@/data/repositories/formatRuleRepository.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { linksByColumns, linksByName, indexOf } from '@/data/repositories/formatJoinRepository.ts'
import { err, ok, type Result } from '@/core/result.ts'
import type { Database } from 'sql.js'
import { paragraphs, plural, table } from '../../format.ts'
import { withFilesPlaced } from '@/domain/format/file.ts'
import { changesPart, partValues, type Passage } from '../partEdit.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { matchCells } from '@/data/repositories/formatFilterRepository.ts'
import { filterRefusalText } from '@/data/export/formatExport.ts'
import { requireString, stringProp, PATH_PROP, WRITES_NOW_PROP, writesNow, type PluginTool } from '../tool.ts'
import { nearValues, nearWhereText } from '../../near.ts'
import { danglingLinks } from './declareParse.ts'
import { cellText } from './read.ts'
import { batchOf, refusalText, type Refused, resolveWritable } from './record.ts'
import { BATCH_MAX } from './resolve.ts'
import { Format } from '@/domain/format/format.ts'

// --- update_format_rows -----------------------------------------------------

interface Edit {
  readonly id: string
  readonly cells: Readonly<Record<string, StoredValue>>
  readonly before: StoredRow
  /** Where it was in the batch, for a refusal found after the others (D-255). */
  readonly index: number
  /** What its parts of a field changed, shown instead of the field twice (M66 U1, D-660). */
  readonly passages: readonly Passage[]
}

/**
 * Members of a list column, offered as `values` would take them, to what is
 * stored — by the same steps a whole list takes, so a member `values` would
 * refuse is refused here in the same words.
 */
function listMembers(
  db: Database,
  declaration: FormatDeclaration,
  column: ColumnDeclaration,
  members: unknown,
  formats: ReturnType<typeof indexOf>,
): Result<readonly string[], string> {
  const offered = { [column.name]: members }
  const byColumns = linksByColumns(db, declaration, offered, formats)
  if (!byColumns.ok) return err(byColumns.error.reason)
  const coerced = coerceEdit(Format.of(declaration), byColumns.value, listUnits(db))
  if (!coerced.ok) return err(coerced.error)
  const [named = coerced.value] = linksByName(db, declaration, [coerced.value], formats)
  const list = named[column.name]
  return ok(Array.isArray(list) ? (list as readonly string[]) : [])
}

/** What an edit's row shows for one column: its passage when a part changed it, else the cell. */
function changedText(edit: Edit, column: ColumnDeclaration, which: 'was' | 'is'): string {
  const passages = edit.passages.filter((one) => one.column === column.name)
  if (passages.length > 0) return passages.map((one) => one[which]).join(' · ')
  return which === 'was' ? cellText(column, edit.before) : cellText(column, { id: edit.id, cells: edit.cells })
}

interface UpdatePlan {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly edits: readonly Edit[]
  readonly refusals: readonly Refused[]
}

export function updateMutation(name: string, offered: readonly Record<string, unknown>[]): Mutation<UpdatePlan> {
  return {
    copyBefore: (plan) => ({ what: `changing ${plan.edits.length} rows of ${name}`, rows: plan.edits.length }),
    // Whole or not at all, so a refused batch takes no copy of the document
    // to explain that nothing happened.
    refuses: (plan) => plan.blocked !== undefined || plan.refusals.length > 0,

    plan: (document) => {
      const resolved = resolveWritable(document, name)
      if ('refusal' in resolved) {
        return { declaration: undefined, blocked: resolved.refusal, edits: [], refusals: [] }
      }
      const declaration = resolved.format.declaration

      const declarationFormat = Format.of(declaration)
      const edits: Edit[] = []
      const refusals: Refused[] = []
      const listed = listFormats(document.db)
      const formats = indexOf(listed)
      const rules = rulesSetting(document.db, declaration, listed)
      const finders = findersFor(document.db, declaration, listed)
      offered.forEach((entry, index) => {
        const found = rowAddressed(document.db, declaration, entry)
        if (!found.ok) {
          refusals.push({ index, reason: found.error })
          return
        }
        const before = found.value
        const id = before.id
        // **A conditional write** (M27 U6): the edit lands only on the row as
        // the caller last saw it. Checked here, inside the plan that runs again
        // in the write transaction under the document's lock, so of two
        // sessions claiming one unit the second is refused rather than both
        // being told it is theirs.
        const unmet = unmetExpectations(document.db, declaration, before, entry['expect'])
        if (unmet !== undefined) {
          refusals.push({ index, reason: unmet })
          return
        }
        const values = entry['values'] ?? (changesPart(entry) ? {} : undefined)
        if (typeof values !== 'object' || values === null || Array.isArray(values)) {
          refusals.push({
            index,
            reason:
              values === undefined
                ? 'This edit names no `values`, and no part of a field to change with `append`, `replace`, `add` or `remove`.'
                : '`values` must be an object of column name to value.',
          })
          return
        }
        // Part of a field (M66 U1, D-660): each part comes to its column's whole
        // new value on the row as it stands, and from here is judged as `values` is.
        const parts = partValues(declaration, before, entry, new Set(Object.keys(values)), {
          resolve: (column, members) => listMembers(document.db, declaration, column, members, formats),
          names: (column, members) => {
            const row = { id, cells: { [column.name]: members } }
            return cellText(column, row, linkLabels(document.db, [row], declaration, listed.map((each) => each.declaration)))
          },
        })
        if (!parts.ok) {
          refusals.push({ index, reason: parts.error })
          return
        }
        const offeredValues = { ...(values as Record<string, unknown>), ...parts.value.values }
        const [placed = {}] = withFilesPlaced(declarationFormat, [offeredValues], document.path)
        const byColumns = linksByColumns(document.db, declaration, placed, formats)
        if (!byColumns.ok) {
          refusals.push({ index, reason: byColumns.error.reason })
          return
        }
        const coerced = coerceEdit(declarationFormat, byColumns.value, listUnits(document.db))
        if (!coerced.ok) {
          refusals.push({ index, reason: coerced.error })
          return
        }
        // A name resolves against the document as it stands (D-256): an edit
        // renaming a row and another naming it by its new name in the same
        // batch is two calls, because the batch is judged before any of it
        // lands.
        const [named = coerced.value] = linksByName(document.db, declaration, [coerced.value], formats)
        // The rules read the row as it would stand (D-273): an edit to the text
        // they match re-sorts a row that is theirs, and an edit to the link is a
        // person's.
        const ruled = withRules(document.db, declaration, named, before.cells, rules, finders)
        // A link found by a date that found no row, or two (D-350).
        if (ruled.refusals.length > 0) {
          refusals.push({ index, reason: ruled.refusals.map((one) => one.reason).join(' ') })
          return
        }
        const cells = ruled.cells
        const dangling = [...danglingLinks(document, declaration, cells, formats), ...selfLinks(declaration, id, cells)]
        if (dangling.length > 0) {
          refusals.push({ index, reason: dangling.join(' ') })
          return
        }
        // Judged on the row as it would stand: an edit naming one column of a
        // constraint over two is still held to both (D-259).
        const broken = brokenConstraints(declarationFormat, { ...before.cells, ...cells })
        if (broken.length > 0) {
          refusals.push({ index, reason: broken.join(' ') })
          return
        }
        edits.push({ id, cells, before, index, passages: parts.value.passages })
      })

      for (const repeat of repeatedValues(
        document.db,
        declaration,
        // The row as it would stand: an edit to one column of a `one row per`
        // collides in the others it left alone (D-270).
        edits.map((each) => ({ ...each.before.cells, ...each.cells })),
        edits.map((each) => each.id),
      )) {
        refusals.push({ index: edits[repeat.row]?.index ?? repeat.row, reason: repeat.message })
      }
      refusals.sort((a, b) => a.index - b.index)

      return { declaration, blocked: undefined, edits, refusals }
    },

    describe: (plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'edit')
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      return paragraphs(
        `${plural(plan.edits.length, 'row')} of ${declaration.title} would change.`,
        table(
          ['Id', 'Column', 'Now', 'Would become'],
          plan.edits.flatMap((edit) =>
            declaration.columns
              .filter((column) => touches(column, edit.cells))
              .map((column) => [edit.id, column.name, changedText(edit, column, 'was'), changedText(edit, column, 'is')]),
          ),
        ),
        plan.edits.some((edit) => edit.passages.length > 0)
          ? 'Where part of a field changes, only that passage is shown, with a little of the field either side.'
          : undefined,
        'Columns not named above are left exactly as they are.',
      )
    },

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'edit')
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      // In an order the table takes (M48 U1): the batch was judged by where it ends.
      const written = updateInOrder(document.db, declaration, plan.edits)
      const changed = plan.edits.filter((_, at) => written[at] === true)
      const passages = changed.flatMap((edit) => edit.passages.map((passage) => [edit.id, passage.column, passage.was, passage.is]))
      return paragraphs(
        `${plural(changed.length, 'row')} of ${declaration.title} changed.`,
        table(
          ['Id', 'Columns changed'],
          changed.map((edit) => [
            edit.id,
            declaration.columns
              .filter((column) => touches(column, edit.cells))
              .map((column) => column.name)
              .join(', '),
          ]),
        ),
        // Part of a field (M66 U1): the passage it changed, never the field whole.
        passages.length > 0 ? table(['Id', 'Column', 'Was', 'Is'], passages) : undefined,
      )
    },
  }
}

/**
 * **Several edits, written in an order the table takes** (M48 U1). A batch is
 * judged by where it ends (`repeatedValues`), but the table's unique indexes
 * judge each `UPDATE` as it lands: moving `Current` from one semester to the
 * next refuses if the new one is set before the old one is cleared. So an edit
 * the index refuses waits for the rest and is tried again, until a round writes
 * nothing more — the clears land first whatever order the batch was written
 * in. What still refuses then is a cycle no order settles (two rows swapping a
 * unique value), and it throws, inside the caller's transaction, so nothing of
 * the batch is kept.
 *
 * Returns, per edit, whether its row was there. A screen corrects one row at a
 * time, so this is the tool's alone, and every write in it is `updateRow`.
 */
function updateInOrder(
  db: Database,
  declaration: FormatDeclaration,
  edits: readonly { readonly id: string; readonly cells: Readonly<Record<string, StoredValue>> }[],
): readonly boolean[] {
  const done = new Map<number, boolean>()
  let waiting = edits.map((_, at) => at)
  for (;;) {
    const failed: number[] = []
    let last: unknown
    for (const at of waiting) {
      const edit = edits[at]
      if (edit === undefined) continue
      try {
        done.set(at, updateRow(db, declaration, edit.id, edit.cells))
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('UNIQUE constraint failed')) throw error
        failed.push(at)
        last = error
      }
    }
    if (failed.length === 0) break
    if (failed.length === waiting.length) throw last
    waiting = failed
  }
  return edits.map((_, at) => done.get(at) ?? false)
}

/**
 * The one row an edit means: by `id`, or by `where` — column values that name
 * exactly one row (M27 U6). **`where` is how a session addresses a row it read
 * in an earlier call**: a document stored as text gives every row a new id on
 * every write (D-247), so `M27 U6` is a name that survives somebody else's
 * write between the two calls and an id is not.
 */
function rowAddressed(
  db: Database,
  declaration: FormatDeclaration,
  entry: Record<string, unknown>,
): Result<StoredRow, string> {
  const id = entry['id']
  const where = entry['where']
  if (id !== undefined && where !== undefined) {
    return err('Name the row by `id` or by `where`, not both.')
  }
  if (where !== undefined) {
    const cells = namedCells(db, declaration, where, 'where')
    if (!cells.ok) return cells
    if (cells.value.size === 0) return err('`where` names no columns.')
    const said = [...cells.value.keys()].map((name) => `${name} ${offeredText(where, name)}`).join(' and ')
    const rows = listRows(db, declaration, { match: cells.value, limit: 2 })
    const [row] = rows
    if (row === undefined) {
      // What the column holds near the value asked (M66 U3, D-662).
      const near = nearValues(db, declaration, where as Record<string, unknown>, listFormats(db))
      return err(`${declaration.name} has no row where ${said}.${near.length === 0 ? '' : ` ${nearWhereText(near, where as Record<string, unknown>)}`}`)
    }
    if (rows.length > 1) {
      return err(`More than one ${declaration.name} row has ${said}, so \`where\` must say more, or name a unique column.`)
    }
    return ok(row)
  }
  if (typeof id !== 'string' || id.trim() === '') {
    return err('No id and no `where`. `format_rows` prints the id of every row; `where` names one by a unique column.')
  }
  const row = readRow(db, declaration, id)
  return row === undefined ? err(`${declaration.name} has no row with id ${id}.`) : ok(row)
}

/** A value as the caller offered it, for a sentence. */
function offeredText(offered: unknown, name: string): string {
  const value = (offered as Record<string, unknown>)[name]
  return typeof value === 'string' || typeof value === 'number' ? String(value) : 'empty'
}

/**
 * Column values, coerced the way `match` coerces them and with a link read by
 * the name of the row it points at — what `where` and `expect` both take.
 */
function namedCells(
  db: Database,
  declaration: FormatDeclaration,
  raw: unknown,
  field: string,
): Result<ReadonlyMap<string, StoredValue>, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return err(`\`${field}\` must be an object of column name to value.`)
  }
  const cells = matchCells(db, declaration, raw as Record<string, unknown>, listDeclarations(db))
  if (!cells.ok) return err(filterRefusalText(field, declaration, cells.error))
  // One row is named by one value a column holds; several, or `not`, is a filter's (M37 U3).
  const one = new Map<string, StoredValue>()
  for (const [name, value] of cells.value) {
    if (isHeldTo(value)) return err(`\`${field}\` names one value per column, and ${name} is given several or a \`not\`.`)
    one.set(name, value)
  }
  return ok(one)
}

/**
 * What an edit's `expect` says the row holds and it does not, as the refusal —
 * or nothing when every expectation holds or there are none. Compared as
 * `match` compares: text and enums without regard to case, a list by whether
 * it holds the row named, and empty as empty.
 */
function unmetExpectations(
  db: Database,
  declaration: FormatDeclaration,
  before: StoredRow,
  raw: unknown,
): string | undefined {
  if (raw === undefined) return undefined
  const expected = namedCells(db, declaration, raw, 'expect')
  if (!expected.ok) return expected.error
  const missed = [...expected.value].filter(([name, value]) => !holds(before.cells[name], value))
  if (missed.length === 0) return undefined
  return (
    `${rowLabel(declaration, before)} is not as this edit expected: ` +
    missed
      .map(([name]) => {
        const column = Format.of(declaration).column(name)
        const now = column === undefined ? '' : cellText(column, before)
        return `${name} is ${now === '' ? 'empty' : now}, not ${offeredText(raw, name)}`
      })
      .join('; ') +
    '. It changed since it was read; read it again before deciding.'
  )
}

function holds(cell: StoredValue | undefined, expected: StoredValue): boolean {
  if (expected === null) {
    return cell === null || cell === undefined || (Array.isArray(cell) && cell.length === 0)
  }
  if (Array.isArray(cell)) return typeof expected === 'string' && cell.includes(expected)
  if (typeof cell === 'string' && typeof expected === 'string') {
    return cell.toLowerCase() === expected.toLowerCase()
  }
  return cell === expected
}

function rowLabel(declaration: FormatDeclaration, row: StoredRow): string {
  const naming = declaration.columns.find((one) => one.type === 'text')
  const name = naming === undefined ? undefined : row.cells[naming.name]
  return typeof name === 'string' && name !== ''
    ? `${declaration.name} ${name}`
    : `${declaration.name} row ${row.id}`
}

/** Whether this edit names this declared column — either of a money pair does. */
function touches(column: ColumnDeclaration, cells: Readonly<Record<string, StoredValue>>): boolean {
  if (column.type !== 'money') return Object.hasOwn(cells, column.name)
  const names = moneyColumnNames(column)
  return Object.hasOwn(cells, names.minor) || Object.hasOwn(cells, names.currency)
}

export const updateFormatRowsTool: PluginTool = {
  definition: {
    name: 'update_format_rows',
    title: 'Correct rows of a declared format',
    description:
      'Change columns of rows already stored — **a list of edits in one call**. Each names its ' +
      'row by `id` or by `where` (`{ref: "INV-0042"}`, which survives another writer; a text ' +
      'document renews ids on every write), and the `values` to change. ' +
      '`expect` (`{state: "planned"}`) refuses the batch unless the row still holds that, so two ' +
      'sessions cannot both take one row. Every column not named is left ' +
      'exactly as it was. A required column cannot be emptied. A `link` value may be the name of ' +
      'the row it points at, or a unique column of it (`course: {notion_id: "a1b2"}`), as in `record_format_rows`. ' +
      '**Change part of a long field without sending it whole.** `append` adds text to the end of a text column, after a new line. ' +
      '`replace` swaps one passage, `{from, to}`, refused unless `from` occurs exactly once (or `count` times). ' +
      '`add` and `remove` change members of a list column, refusing one already there or absent. ' +
      'Writes on this call, checked like `values`, ' +
      'and answers with the before-and-after — of a part, only the passage; a refused batch writes nothing and says why. `commit: false` previews instead.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format, by name.'),
        edits: {
          type: 'array',
          description: `One entry per row. Up to ${String(BATCH_MAX)} in a call.`,
          items: {
            type: 'object',
            properties: {
              id: stringProp('The row’s id, as `format_rows` printed it. Or `where`.'),
              where: { type: 'object', description: 'Instead of `id`: values naming exactly one row.', additionalProperties: true },
              expect: { type: 'object', description: 'Values the row must still hold.', additionalProperties: true },
              values: {
                type: 'object',
                description: 'Column name to its new value. Columns left out do not change.',
                additionalProperties: true,
              },
              append: { type: 'object', description: 'Text column to text to add at its end.', additionalProperties: true },
              replace: { type: 'object', description: 'Text column to `{from, to, count?}`, or a list of them.', additionalProperties: true },
              add: { type: 'object', description: 'List column to members to put in.', additionalProperties: true },
              remove: { type: 'object', description: 'List column to members to take out.', additionalProperties: true },
            },
            additionalProperties: false,
          },
        },
        commit: WRITES_NOW_PROP,
      },
      required: ['path', 'format', 'edits'],
      additionalProperties: false,
    },
    // Not idempotent since M66 U1: the same `append` twice adds its text twice.
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const name = requireString(args, 'format')
    const edits = batchOf(args, 'edits', 'edit')
    return mutatingCall(path, writesNow(args), updateMutation(name, edits))
  },
}
