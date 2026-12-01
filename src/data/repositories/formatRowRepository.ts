/**
 * Rows of a declared table — reading, writing, correcting and removing them (D-217).
 *
 * The one place SQL is written against a `fmt_` table. Every identifier comes from the
 * document's own declaration, already matched against `NAME_PATTERN` and quoted; every value
 * is bound, never interpolated (D-137). The filters stay shaped — `match`, `search`, `order`,
 * `limit` and a few more — never a general query (D-095). Nothing here reconciles: callers
 * hand in a table `reconcileFormats` has settled (D-216).
 */

import type { Database } from 'sql.js'

import {
  isLinkType,
  isListType,
  labelColumn,
  MEMBER_COLUMNS,
  memberColumnOf,
  memberTableNameFor,
  moneyColumnNames,
  quantityColumnNames,
  ROW_ID_COLUMN,
  storedColumnsOf,
  tableNameFor,
  type ColumnDeclaration,
  type FormatDeclaration,
} from '@/domain/format/declaration.ts'
import { constraintText } from '@/domain/format/constraint.ts'
import { derivedValueSql } from '@/domain/format/derived.ts'
import { rangeSql, type DateRange } from '@/domain/format/clock.ts'
import { PERCENT_PLACES } from '@/domain/format/percent.ts'
import { quoteIdentifier } from '@/domain/format/sqlText.ts'
import { type StoredRow, type StoredValue } from '@/domain/format/row.ts'
import { idsIn } from '@/domain/format/columnType.ts'
import { newId } from '@/core/id.ts'
import { MINOR_DIGITS_BY_CURRENCY } from '@/core/money.ts'
import { inTransaction, query } from '../db/database.ts'
import { errorText } from '@/core/errorText.ts'
import { Format } from '@/domain/format/format.ts'

/**
 * What to show of a declared table; an absent field is not a filter. `match` is exact
 * equality, case-insensitive for text-shaped types: a name typed back from a conversation
 * will not keep its capitals.
 */
export interface RowQuery {
  /** Stored column to the cell it must equal — or a `HeldTo`, for several values or none of them. */
  readonly match?: ReadonlyMap<string, StoredValue | HeldTo>
  /**
   * A date column (or a computed date) to the days it must fall in, both ends taken, as
   * `filterQuery` worked them out (D-472). An empty date falls in none.
   */
  readonly windows?: ReadonlyMap<string, DateRange>
  /**
   * A money or quantity column to its range in one currency or unit — `filterQuery`'s
   * reading of `10..50 ILS`, ends already in what the column stores (minor units for money).
   */
  readonly ranges?: ReadonlyMap<string, FigureRange>
  /** The asking runtime's day, `YYYY-MM-DD`, for a computed column that reads `today` (D-472). */
  readonly today?: string
  /** A substring, looked for in every column as it is shown — see `searchedText`. */
  readonly search?: string
  /** The document's formats, so a search reads a link by its row's name; without them links are not searched. */
  readonly formats?: readonly Format[]
  /** A stored or computed column to order by (D-471); a computed one across a link needs `formats`. */
  readonly order?: string
  readonly descending?: boolean
  /**
   * A stored column that breaks ties in `order`, before the id (D-601): an export orders ties
   * by the label, so two documents holding the same rows write the same file.
   */
  readonly thenBy?: string
  readonly limit?: number
  readonly offset?: number
}

/**
 * A column held to several values, or turned round (D-476): the cell is any of `values`
 * (`null` is the empty cell) — or, with `not`, none of them, where an empty cell passes unless
 * `null` is listed. A list column (`links`, `enums`) is held by whether it lists any of them.
 * Compiled to one `IN`, never a re-filter of rows already read.
 */
export interface HeldTo {
  readonly values: readonly (string | number | null)[]
  readonly not?: boolean | undefined
}

/**
 * A figure held between two ends, in one currency or unit; either end may be open. A row in
 * another currency or unit, or with no figure, falls outside.
 */
export interface FigureRange {
  readonly unit: string
  readonly from?: number | undefined
  readonly to?: number | undefined
}

/** Whether a held value is several (or turned round) rather than one cell. */
export function isHeldTo(value: StoredValue | HeldTo): value is HeldTo {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** How many rows a query would find, before any limit is applied. */
export function countRows(db: Database, declaration: FormatDeclaration, query_: RowQuery = {}): number {
  const where = whereClause(declaration, query_)
  const rows = query(
    db,
    `SELECT COUNT(*) AS found FROM ${quoteIdentifier(tableNameFor(declaration))}${where.sql}`,
    sqlBindings(where.bindings),
  )
  const found = rows[0]?.['found']
  return typeof found === 'number' ? found : 0
}

/**
 * One column summed over the rows a query finds (D-521), with `countRows`' own `WHERE`. Money
 * sums minor units per currency, never across two, and comes back as minor units for the
 * caller to make a `Money`; integer, real and decimal (scaled, as stored) sum as they are.
 * `rows` is how many rows held a figure. Any other type sums nothing.
 */
export function sumColumn(
  db: Database,
  declaration: FormatDeclaration,
  name: string,
  query_: RowQuery = {},
): readonly { readonly currency?: string; readonly total: number; readonly rows: number }[] {
  const column = columnOf(declaration, name)
  if (column === undefined) return []
  const where = whereClause(declaration, query_)
  const table = quoteIdentifier(tableNameFor(declaration))
  const and = (condition: string): string => (where.sql === '' ? ` WHERE ${condition}` : `${where.sql} AND ${condition}`)
  if (column.type === 'money') {
    const names = moneyColumnNames(column)
    const minor = quoteIdentifier(names.minor)
    const currency = quoteIdentifier(names.currency)
    return query(
      db,
      `SELECT ${currency} AS currency, SUM(${minor}) AS total, COUNT(${minor}) AS rows FROM ${table}` +
        `${and(`${minor} IS NOT NULL`)} GROUP BY ${currency} ORDER BY ${currency}`,
      sqlBindings(where.bindings),
    ).flatMap((row) => {
      const total = row['total']
      const rows = row['rows']
      const code = row['currency']
      return typeof total === 'number' && typeof rows === 'number' && typeof code === 'string' ? [{ currency: code, total, rows }] : []
    })
  }
  if (column.type !== 'integer' && column.type !== 'real' && column.type !== 'decimal') return []
  const quoted = quoteIdentifier(column.name)
  const found = query(
    db,
    `SELECT SUM(${quoted}) AS total, COUNT(${quoted}) AS rows FROM ${table}${and(`${quoted} IS NOT NULL`)}`,
    sqlBindings(where.bindings),
  )[0]
  const total = found?.['total']
  const rows = found?.['rows']
  return [{ total: typeof total === 'number' ? total : 0, rows: typeof rows === 'number' ? rows : 0 }]
}

/** The rows themselves, in the order asked for. */
export function listRows(
  db: Database,
  declaration: FormatDeclaration,
  query_: RowQuery = {},
): readonly StoredRow[] {
  const stored = storedColumnsFor(declaration)
  const where = whereClause(declaration, query_)

  const order = orderClause(declaration, query_)
  const limit = query_.limit === undefined ? '' : ` LIMIT ${Math.max(0, Math.floor(query_.limit))}`
  const offset =
    query_.offset === undefined || query_.offset <= 0
      ? ''
      : ` OFFSET ${Math.floor(query_.offset)}`

  const rows = query(
    db,
    `SELECT ${stored.map(quoteIdentifier).join(', ')} FROM ` +
      `${quoteIdentifier(tableNameFor(declaration))}${where.sql}${order}${limit}${offset}`,
    sqlBindings(where.bindings),
  ).map((row) => toStoredRow(stored, row))
  return withMembers(db, declaration, rows)
}

/**
 * One value of a column and how many rows hold it: the stored cell (an id for a link, a member
 * for a list, the currency or unit for a figure, with its `least` and `most`); `null` is the
 * empty cell or an empty list.
 */
export interface ValueCount {
  readonly value: string | number | null
  readonly count: number
  readonly least?: number | undefined
  readonly most?: number | undefined
}

/**
 * What one column holds among the rows a query finds, counted by `GROUP BY` over the same
 * `WHERE` as `listRows`, never tallied afterwards. Text groups folded, as `match` compares; a
 * list column counts rows per member; a figure counts per currency or unit.
 */
export function valueCounts(
  db: Database,
  declaration: FormatDeclaration,
  column: ColumnDeclaration,
  query_: RowQuery = {},
): readonly ValueCount[] {
  const table = quoteIdentifier(tableNameFor(declaration))
  const where = whereClause(declaration, query_)
  const bound = sqlBindings(where.bindings)
  const counted = (rows: readonly Record<string, unknown>[]): ValueCount[] =>
    rows.map((row) => {
      const value = row['value']
      const least = row['least']
      const most = row['most']
      return {
        value: typeof value === 'string' || typeof value === 'number' ? value : null,
        count: typeof row['found'] === 'number' ? row['found'] : 0,
        ...(typeof least === 'number' ? { least } : {}),
        ...(typeof most === 'number' ? { most } : {}),
      }
    })

  if (isListType(column.type)) {
    const members = quoteIdentifier(memberTableNameFor(declaration, column))
    const row = quoteIdentifier(MEMBER_COLUMNS.row)
    const id = quoteIdentifier(ROW_ID_COLUMN)
    const found = `SELECT ${id} FROM ${table}${where.sql}`
    const listed = query(
      db,
      `SELECT ${quoteIdentifier(memberColumnOf(column))} AS value, COUNT(DISTINCT ${row}) AS found ` +
        `FROM ${members} WHERE ${row} IN (${found}) GROUP BY value`,
      bound,
    )
    const none = query(
      db,
      `SELECT COUNT(*) AS found FROM ${table}${where.sql === '' ? ' WHERE ' : `${where.sql} AND `}${id} NOT IN (SELECT ${row} FROM ${members})`,
      bound,
    )
    const empty = typeof none[0]?.['found'] === 'number' ? none[0]['found'] : 0
    return [...counted(listed), ...(empty === 0 ? [] : [{ value: null, count: empty }])]
  }

  if (column.type === 'money' || column.type === 'quantity') {
    const [figure, unit] =
      column.type === 'money'
        ? [moneyColumnNames(column).minor, moneyColumnNames(column).currency]
        : [quantityColumnNames(column).amount, quantityColumnNames(column).unit]
    return counted(
      query(
        db,
        `SELECT ${quoteIdentifier(unit)} AS value, COUNT(*) AS found, MIN(${quoteIdentifier(figure)}) AS least, ` +
          `MAX(${quoteIdentifier(figure)}) AS most FROM ${table}${where.sql} GROUP BY value`,
        bound,
      ),
    )
  }

  const cell = quoteIdentifier(column.name)
  return counted(
    query(
      db,
      `SELECT MIN(${cell}) AS value, COUNT(*) AS found FROM ${table}${where.sql} ` +
        `GROUP BY CASE WHEN typeof(${cell}) = 'text' THEN LOWER(${cell}) ELSE ${cell} END`,
      bound,
    ),
  )
}

/** Whether a column holds a passage — a value longer than `longest`, or a line break: to search, not to list. */
export function holdsPassages(db: Database, declaration: FormatDeclaration, column: ColumnDeclaration, longest: number): boolean {
  if (isListType(column.type) || column.type === 'money' || column.type === 'quantity') return false
  const cell = quoteIdentifier(column.name)
  return (
    query(
      db,
      `SELECT 1 AS found FROM ${quoteIdentifier(tableNameFor(declaration))} WHERE typeof(${cell}) = 'text' ` +
        `AND (LENGTH(${cell}) > ? OR INSTR(${cell}, char(10)) > 0) LIMIT 1`,
      [longest],
    ).length > 0
  )
}

/**
 * Rows with each `links` column's members in their cells, in order (D-300) — one query per
 * column and chunk, never one per row. A row with none holds an empty list.
 */
export function withMembers(
  db: Database,
  declaration: FormatDeclaration,
  rows: readonly StoredRow[],
): readonly StoredRow[] {
  // And each `enums` column's, which are words of its list (D-398).
  const lists = declaration.columns.filter((column) => isListType(column.type))
  if (lists.length === 0 || rows.length === 0) return rows
  const found = new Map<string, Map<string, string[]>>()
  const ids = rows.map((row) => row.id)
  for (const column of lists) {
    const byRow = new Map<string, string[]>()
    for (let start = 0; start < ids.length; start += LINK_CHUNK) {
      const chunk = ids.slice(start, start + LINK_CHUNK)
      for (const member of query(
        db,
        `SELECT ${quoteIdentifier(MEMBER_COLUMNS.row)} AS row_id, ${quoteIdentifier(memberColumnOf(column))} AS member_id ` +
          `FROM ${quoteIdentifier(memberTableNameFor(declaration, column))} ` +
          `WHERE ${quoteIdentifier(MEMBER_COLUMNS.row)} IN (${chunk.map(() => '?').join(', ')}) ` +
          `ORDER BY ${quoteIdentifier(MEMBER_COLUMNS.row)}, ${quoteIdentifier(MEMBER_COLUMNS.position)}`,
        chunk,
      )) {
        const owner = String(member['row_id'])
        const list = byRow.get(owner) ?? []
        list.push(String(member['member_id']))
        byRow.set(owner, list)
      }
    }
    found.set(column.name, byRow)
  }
  return rows.map((row) => ({
    id: row.id,
    cells: {
      ...row.cells,
      ...Object.fromEntries(lists.map((column) => [column.name, found.get(column.name)?.get(row.id) ?? []])),
    },
  }))
}

/** Replace one row's members of every `links` column `cells` names — the whole list, in the given order. */
function writeMembers(
  db: Database,
  declaration: FormatDeclaration,
  id: string,
  cells: Readonly<Record<string, StoredValue>>,
): void {
  for (const column of declaration.columns) {
    if (!isListType(column.type) || !(column.name in cells)) continue
    const table = quoteIdentifier(memberTableNameFor(declaration, column))
    db.run(`DELETE FROM ${table} WHERE ${quoteIdentifier(MEMBER_COLUMNS.row)} = ?`, [id])
    const members = [...new Set(idsIn(cells[column.name]))]
    members.forEach((member, position) => {
      db.run(
        `INSERT INTO ${table} (${quoteIdentifier(MEMBER_COLUMNS.row)}, ${quoteIdentifier(memberColumnOf(column))}, ` +
          `${quoteIdentifier(MEMBER_COLUMNS.position)}) VALUES (?, ?, ?)`,
        [id, member, position],
      )
    })
  }
}

/** A list is never bound — it is a table of its own — so a binding is a scalar. */
function sqlBindings(values: readonly StoredValue[]): (string | number | null)[] {
  return values.map((value) => (typeof value === 'string' || typeof value === 'number' ? value : null))
}

/**
 * What the rows a link points at are called, for every link in this batch. A link stores a
 * generated id only, so an identity does not move when a name is edited — and a reader wants
 * `D-232`, not a uuid.
 *
 * Resolved by the ids actually referenced, never a first page of the target: the one row a
 * link names must resolve, whether it is the third or the four-thousandth. One flat map, as
 * ids are unique across the document; an id with no entry is a dangling link (`danglingLinks`).
 */
export function linkLabels(
  db: Database,
  rows: readonly StoredRow[],
  declaration: FormatDeclaration,
  declared: readonly FormatDeclaration[],
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>()
  if (rows.length === 0) return labels

  for (const column of declaration.columns) {
    if (!isLinkType(column.type) || column.target === undefined) continue
    const target = declared.find((each) => each.name === column.target)
    if (target === undefined) continue
    const naming = labelColumn(target)
    if (naming === undefined) continue

    // A `links` cell is several ids (D-300), each named the same way.
    const wanted = [...new Set(rows.flatMap((row) => idsIn(row.cells[column.name])))].filter(
      (id) => !labels.has(id),
    )
    if (wanted.length === 0) continue

    // Identifiers come from the declaration and every value is bound, which is
    // this file's whole discipline — a caller's string never reaches a clause.
    const found = query(
      db,
      `SELECT ${quoteIdentifier(ROW_ID_COLUMN)}, ${quoteIdentifier(naming.name)} FROM ` +
        `${quoteIdentifier(tableNameFor(target))} WHERE ${quoteIdentifier(ROW_ID_COLUMN)} IN ` +
        `(${wanted.map(() => '?').join(', ')})`,
      wanted,
    )
    for (const row of found) {
      const id = row[ROW_ID_COLUMN]
      const label = row[naming.name]
      if (typeof id !== 'string') continue
      if (typeof label !== 'string' || label === '') continue
      labels.set(id, label)
    }
  }
  return labels
}

/** One row by the identity the document gave it, or nothing. */
export function readRow(
  db: Database,
  declaration: FormatDeclaration,
  id: string,
): StoredRow | undefined {
  const stored = storedColumnsFor(declaration)
  const rows = query(
    db,
    `SELECT ${stored.map(quoteIdentifier).join(', ')} FROM ` +
      `${quoteIdentifier(tableNameFor(declaration))} WHERE ${quoteIdentifier(ROW_ID_COLUMN)} = ?`,
    [id],
  )
  const row = rows[0]
  return row === undefined ? undefined : withMembers(db, declaration, [toStoredRow(stored, row)])[0]
}


/**
 * Write rows and return their ids in the order the cells came, so the caller needs no search.
 *
 * `ids` is for the one caller whose ids must not be random (D-247): a document read from text
 * has none in the file, and `formatDocumentRepository` derives them from the rows so the same
 * file keeps its identity. Every other caller gets `newId`.
 */
export function insertRows(
  db: Database,
  declaration: FormatDeclaration,
  rows: readonly Readonly<Record<string, StoredValue>>[],
  ids?: readonly string[],
): readonly string[] {
  const stored = declaration.columns.flatMap(storedColumnsOf)
  const columns = [ROW_ID_COLUMN, ...stored]
  const sql =
    `INSERT INTO ${quoteIdentifier(tableNameFor(declaration))} ` +
    `(${columns.map(quoteIdentifier).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`

  // One statement for the batch: compiling the insert again for every row was
  // most of what sixty thousand of them cost.
  return inTransaction(db, () => {
    const statement = db.prepare(sql)
    try {
      return rows.map((cells, at) => {
        const id = ids?.[at] ?? newId()
        statement.run(sqlBindings([id, ...stored.map((name) => cells[name] ?? null)]))
        writeMembers(db, declaration, id, cells)
        return id
      })
    } finally {
      statement.free()
    }
  })
}

/**
 * Change the cells named and leave the rest. Returns whether the row was there: a gone row is
 * a stale id, not a failed write, and the caller has to tell the two apart.
 */
export function updateRow(
  db: Database,
  declaration: FormatDeclaration,
  id: string,
  cells: Readonly<Record<string, StoredValue>>,
): boolean {
  const names = Object.keys(cells)
  if (names.length === 0) return readRow(db, declaration, id) !== undefined

  releaseSeeds(db, declaration, [id], 'EDITED', cells)
  // A `links` column is its own table (D-300), so it is not a column
  // the `UPDATE` can set.
  const lists = new Set(declaration.columns.filter((column) => isListType(column.type)).map((column) => column.name))
  const scalars = names.filter((name) => !lists.has(name))
  if (scalars.length < names.length) {
    if (readRow(db, declaration, id) === undefined) return false
    writeMembers(db, declaration, id, cells)
    if (scalars.length === 0) return true
  }
  const assignments = scalars.map((name) => `${quoteIdentifier(name)} = ?`).join(', ')
  db.run(
    `UPDATE ${quoteIdentifier(tableNameFor(declaration))} SET ${assignments} ` +
      `WHERE ${quoteIdentifier(ROW_ID_COLUMN)} = ?`,
    sqlBindings([...scalars.map((name) => cells[name] ?? null), id]),
  )
  return db.getRowsModified() > 0 || scalars.length < names.length
}

/** A row the table itself would not take, by its place in the rows asked about. */
export interface TableRefusal {
  readonly at: number
  /** The declared column SQLite named, when it named one. */
  readonly column: string | undefined
  readonly reason: string
}

/**
 * What the table itself would say to these rows, asked by writing them and taking the write
 * back (D-343). Every earlier check is the engine's reading of the declaration; a write that
 * passed them all could still throw inside `mutate`, where a button press has nobody to tell.
 * One dry run for the batch, then each row alone only when it is refused. `{ existing }` asks
 * about an edit of that row.
 */
export function tableRefusals(
  db: Database,
  declaration: FormatDeclaration,
  rows: readonly Readonly<Record<string, StoredValue>>[],
  /** The ids the rows will be written under, or the one row being edited. */
  ids?: { readonly drawn: readonly string[] } | { readonly existing: string },
): readonly TableRefusal[] {
  const write = (batch: readonly Readonly<Record<string, StoredValue>>[], from: number): void => {
    if (ids !== undefined && 'existing' in ids) {
      for (const cells of batch) updateRow(db, declaration, ids.existing, cells)
    } else insertRows(db, declaration, batch, ids?.drawn.slice(from, from + batch.length))
  }
  // A document open read-only (the plugin's dry run, D-094) cannot be asked
  // this way; its commit opens it writable and asks then.
  if (rows.length === 0 || isQueryOnly(db) || dryRun(db, () => write(rows, 0)) === undefined) return []
  const refusals: TableRefusal[] = []
  rows.forEach((cells, at) => {
    const error = dryRun(db, () => write([cells], at))
    if (error !== undefined) refusals.push({ at, ...describeTableError(declaration, error) })
  })
  // Each alone is taken and together they are not — say so of the first rather
  // than nothing of any.
  if (refusals.length === 0) {
    const error = dryRun(db, () => write(rows, 0))
    if (error !== undefined) refusals.push({ at: 0, ...describeTableError(declaration, error) })
  }
  return refusals
}

/** Whether the document was opened for a dry run (D-094), which no write can be asked of. */
export function isQueryOnly(db: Database): boolean {
  return db.exec('PRAGMA query_only')[0]?.values[0]?.[0] === 1
}

/** Taken back whatever happened: a write's error, or nothing when it would have stood. */
const TAKEN_BACK = Symbol('taken back')
function dryRun(db: Database, work: () => void): unknown {
  try {
    inTransaction(db, () => {
      work()
      throw TAKEN_BACK
    })
  } catch (error) {
    return error === TAKEN_BACK ? undefined : error
  }
  return undefined
}

/**
 * SQLite's refusal as the declared column it is about and a sentence. SQLite names the stored
 * column (`fmt_shift.price_minor`), so a money's or quantity's half is read back to its column.
 */
export function describeTableError(
  declaration: FormatDeclaration,
  error: unknown,
): { readonly column: string | undefined; readonly reason: string } {
  const message = errorText(error)
  const words = new Set(message.split(/[^A-Za-z0-9_]+/))
  const column = declaration.columns.find((each) => storedColumnsOf(each).some((name) => words.has(name)))
  return {
    column: column?.name,
    reason: `The document’s table would not take ${column === undefined ? 'this row' : column.name} (${message}).`,
  }
}

/** The rows of one format that name, through one link column, rows about to be removed (D-263). */
export interface LinkingRows {
  readonly format: FormatDeclaration
  readonly column: string
  /** A removed row's id to how many rows name it through this column. */
  readonly counts: ReadonlyMap<string, number>
}

/**
 * Every link removing these rows would leave naming nothing. A row itself among `ids` does not
 * count. Ids go in chunks to stay under SQLite's bound-parameter limit.
 */
export function rowsLinkingTo(
  db: Database,
  declaration: FormatDeclaration,
  ids: readonly string[],
  formats: Iterable<Format>,
): readonly LinkingRows[] {
  const going = new Set(ids)
  const found: LinkingRows[] = []
  if (going.size === 0) return found

  for (const format of formats) {
    for (const column of format.columns) {
      if (!isLinkType(column.type) || column.target !== declaration.name) continue

      const counts = new Map<string, number>()
      for (let start = 0; start < ids.length; start += LINK_CHUNK) {
        const chunk = ids.slice(start, start + LINK_CHUNK)
        // A member of a `links` list names a row as surely as a link does, so
        // deleting it is refused the same way (D-300): a list that
        // quietly lost a member is the sum that skipped a row.
        const rows = query(
          db,
          column.type === 'links'
            ? `SELECT ${quoteIdentifier(MEMBER_COLUMNS.row)} AS id, ${quoteIdentifier(MEMBER_COLUMNS.member)} AS target ` +
                `FROM ${quoteIdentifier(memberTableNameFor(format, column))} WHERE ${quoteIdentifier(MEMBER_COLUMNS.member)} IN ` +
                `(${chunk.map(() => '?').join(', ')})`
            : `SELECT ${quoteIdentifier(ROW_ID_COLUMN)} AS id, ${quoteIdentifier(column.name)} AS target ` +
                `FROM ${quoteIdentifier(tableNameFor(format))} WHERE ${quoteIdentifier(column.name)} IN ` +
                `(${chunk.map(() => '?').join(', ')})`,
          chunk,
        )
        for (const row of rows) {
          if (format.name === declaration.name && going.has(String(row['id']))) continue
          const target = String(row['target'])
          counts.set(target, (counts.get(target) ?? 0) + 1)
        }
      }
      if (counts.size > 0) found.push({ format: format.declaration, column: column.name, counts })
    }
  }
  return found
}

const LINK_CHUNK = 500

/** `rowsLinkingTo` as sentences, one per linking column — the same words on screen and in a conversation. */
export function linkingSentences(
  db: Database,
  declaration: FormatDeclaration,
  linking: readonly LinkingRows[],
): readonly string[] {
  const naming = labelColumn(declaration)
  const nameOf = (id: string): string => {
    const cell = naming === undefined ? undefined : readRow(db, declaration, id)?.cells[naming.name]
    return typeof cell === 'string' && cell !== '' ? `“${cell}”` : id
  }
  return linking.map(({ format, column, counts }) => {
    const total = [...counts.values()].reduce((sum, each) => sum + each, 0)
    const named = [...counts]
      .map(([id, count]) => (counts.size === 1 ? nameOf(id) : `${nameOf(id)} (${String(count)})`))
      .join(', ')
    return `${String(total)} ${total === 1 ? 'row' : 'rows'} of ${format.title} name ${named} through ${column}.`
  })
}

/**
 * Refused: removing these rows would leave links naming nothing (D-263). Thrown by `deleteRows`
 * itself, so a caller that forgot to ask first cannot delete through it.
 */
export class LinkedRowsError extends Error {
  constructor(
    readonly declaration: FormatDeclaration,
    readonly linking: readonly LinkingRows[],
    sentences: readonly string[],
  ) {
    super(
      `Nothing was removed from ${declaration.title}: other rows still link to it. ` +
        `${sentences.join(' ')} Re-link or clear those first; nothing is removed on anybody’s behalf.`,
    )
  }
}

/**
 * Remove rows by id; returns the ids that were there. Refused whole with `LinkedRowsError`
 * while any row of `formats` links to one (D-263): no foreign key stops it, since they are
 * never turned on (D-067), and a cascade would be the same silent loss. The caller re-links or
 * clears first.
 */
export function deleteRows(
  db: Database,
  declaration: FormatDeclaration,
  ids: readonly string[],
  /** Every format in the document; the ones whose links could dangle. */
  formats: Iterable<Format>,
): readonly string[] {
  const linking = rowsLinkingTo(db, declaration, ids, formats)
  if (linking.length > 0) {
    throw new LinkedRowsError(declaration, linking, linkingSentences(db, declaration, linking))
  }

  const sql =
    `DELETE FROM ${quoteIdentifier(tableNameFor(declaration))} ` +
    `WHERE ${quoteIdentifier(ROW_ID_COLUMN)} = ?`

  const lists = declaration.columns.filter((column) => isListType(column.type))
  return inTransaction(db, () => {
    releaseSeeds(db, declaration, ids, 'REMOVED')
    return ids.filter((id) => {
      // A removed row's own lists go with it: they are its cells.
      for (const column of lists) {
        db.run(
          `DELETE FROM ${quoteIdentifier(memberTableNameFor(declaration, column))} WHERE ${quoteIdentifier(MEMBER_COLUMNS.row)} = ?`,
          [id],
        )
      }
      db.run(sql, [id])
      return db.getRowsModified() > 0
    })
  })
}

/** A link another row had to a row being taken away: which row, through which column. */
export interface TakenLink {
  readonly format: string
  readonly column: string
  readonly row: string
  readonly target: string
}

/**
 * What a delete takes away, kept so an Undo can put it back whole (D-628): each row under its
 * id, the names of those a pack seeded, and every link another row had to one of them —
 * read first, because a caller usually clears those before `deleteRows`.
 */
export interface TakenRows {
  readonly rows: readonly StoredRow[]
  readonly seeded: readonly string[]
  readonly links: readonly TakenLink[]
}

/**
 * Read what removing these rows will take, before anything is removed. A `links` list is not
 * followed: `deleteRows` refuses while one names a row.
 */
export function takeRows(
  db: Database,
  declaration: FormatDeclaration,
  ids: readonly string[],
  /** Every format in the document; the ones whose links name these rows. */
  formats: Iterable<FormatDeclaration>,
): TakenRows {
  const rows = ids.flatMap((id) => {
    const row = readRow(db, declaration, id)
    return row === undefined ? [] : [row]
  })

  const naming = labelColumn(declaration)
  const seededKeys = new Set(
    query(db, `SELECT seed_key FROM format_seed WHERE format_name = ? AND state = 'SEEDED'`, [
      declaration.name,
    ]).map((row) => String(row['seed_key'])),
  )
  const seeded = rows.flatMap((row) => {
    const name = naming === undefined ? undefined : row.cells[naming.name]
    return typeof name === 'string' && seededKeys.has(name) ? [name] : []
  })

  const going = new Set(ids)
  const links: TakenLink[] = []
  for (const format of formats) {
    for (const column of format.columns) {
      if (!isLinkType(column.type) || column.type === 'links' || column.target !== declaration.name) continue
      for (let start = 0; start < ids.length; start += LINK_CHUNK) {
        const chunk = ids.slice(start, start + LINK_CHUNK)
        const linking = query(
          db,
          `SELECT ${quoteIdentifier(ROW_ID_COLUMN)} AS id, ${quoteIdentifier(column.name)} AS target ` +
            `FROM ${quoteIdentifier(tableNameFor(format))} WHERE ${quoteIdentifier(column.name)} IN ` +
            `(${chunk.map(() => '?').join(', ')})`,
          chunk,
        )
        for (const row of linking) {
          const id = String(row['id'])
          if (format.name === declaration.name && going.has(id)) continue
          links.push({ format: format.name, column: column.name, row: id, target: String(row['target']) })
        }
      }
    }
  }
  return { rows, seeded, links }
}

/**
 * Put back what `takeRows` read — the Undo of a delete (D-628), never a way to make a row: each
 * row under its own id, seeded ones back to seeded, and each link whose row is still there and
 * not linked elsewhere since. A row already back is left alone. Returns the ids put back.
 */
export function restoreRows(
  db: Database,
  declaration: FormatDeclaration,
  taken: TakenRows,
  formats: Iterable<FormatDeclaration>,
): readonly string[] {
  const byName = new Map([...formats].map((format) => [format.name, format]))
  return inTransaction(db, () => {
    const back = taken.rows.filter((row) => readRow(db, declaration, row.id) === undefined)
    if (back.length === 0) return []
    insertRows(
      db,
      declaration,
      back.map((row) => row.cells),
      back.map((row) => row.id),
    )
    for (const key of taken.seeded) {
      db.run(
        `UPDATE format_seed SET state = 'SEEDED' WHERE format_name = ? AND seed_key = ? AND state = 'REMOVED'`,
        [declaration.name, key],
      )
    }
    const returned = new Set(back.map((row) => row.id))
    for (const link of taken.links) {
      const format = byName.get(link.format)
      if (format === undefined || !returned.has(link.target)) continue
      db.run(
        `UPDATE ${quoteIdentifier(tableNameFor(format))} SET ${quoteIdentifier(link.column)} = ? ` +
          `WHERE ${quoteIdentifier(ROW_ID_COLUMN)} = ? AND ${quoteIdentifier(link.column)} IS NULL`,
        [link.target, link.row],
      )
    }
    return back.map((row) => row.id)
  })
}

/**
 * A seeded row a person touches is theirs from then on (D-264) — here, so no caller can
 * forget. An edit deletes the seed record; a removal leaves `REMOVED`, so a reseed does not
 * bring the row back. Read by name before the write, since the edit may be the rename.
 * `format_seed` is otherwise `formatSeedRepository`'s, which writes rows through this file.
 */
function releaseSeeds(
  db: Database,
  declaration: FormatDeclaration,
  ids: readonly string[],
  as: 'EDITED' | 'REMOVED',
  /** An edit's new cells: one that changes nothing is not an edit. */
  cells: Readonly<Record<string, StoredValue>> = {},
): void {
  const naming = labelColumn(declaration)
  if (naming === undefined) return
  const seeded = new Set(
    query(db, `SELECT seed_key FROM format_seed WHERE format_name = ? AND state = 'SEEDED'`, [
      declaration.name,
    ]).map((row) => String(row['seed_key'])),
  )
  if (seeded.size === 0) return

  for (const id of ids) {
    const row = readRow(db, declaration, id)
    const name = row?.cells[naming.name]
    if (typeof name !== 'string' || !seeded.has(name)) continue
    const unchanged = Object.entries(cells).every(([key, value]) => row?.cells[key] === value)
    if (as === 'EDITED' && unchanged) continue
    // **A rename takes the seed away**. With the record deleted, the
    // next seeding would find no record and no row by the seed's name, and add
    // the pack's row back beside the one the person renamed.
    const renamed = naming.name in cells && cells[naming.name] !== name
    db.run(
      as === 'EDITED' && !renamed
        ? 'DELETE FROM format_seed WHERE format_name = ? AND seed_key = ?'
        : `UPDATE format_seed SET state = 'REMOVED' WHERE format_name = ? AND seed_key = ?`,
      [declaration.name, name],
    )
  }
}

/**
 * Every SQL column a declaration occupies, `id` first — the read order. Exported so the join
 * reads a linked row with the column list this file writes it with.
 */
export function storedColumnsFor(declaration: FormatDeclaration): readonly string[] {
  return [ROW_ID_COLUMN, ...declaration.columns.flatMap(storedColumnsOf)]
}

function toStoredRow(
  stored: readonly string[],
  row: Readonly<Record<string, unknown>>,
): StoredRow {
  const cells: Record<string, StoredValue> = {}
  for (const name of stored) {
    if (name === ROW_ID_COLUMN) continue
    const value = row[name]
    cells[name] =
      typeof value === 'string' || typeof value === 'number' ? value : null
  }
  return { id: String(row[ROW_ID_COLUMN] ?? ''), cells }
}

/**
 * The filters as one clause with its bindings. Text compares folded with `LOWER`, not
 * `COLLATE NOCASE`: neither folds Hebrew, but `LOWER` folds the same on every column.
 */
function whereClause(
  declaration: FormatDeclaration,
  query_: RowQuery,
): { readonly sql: string; readonly bindings: readonly StoredValue[] } {
  const conditions: string[] = []
  const bindings: StoredValue[] = []

  for (const [name, value] of query_.match ?? new Map<string, StoredValue | HeldTo>()) {
    const column = columnOf(declaration, name)
    // A computed date is held to a value in the SQL its view is (D-471).
    const quoted = (column === undefined ? computedSql(declaration, name, query_) : undefined) ?? quoteIdentifier(name)
    const held: HeldTo = isHeldTo(value)
      ? value
      : { values: [Array.isArray(value) ? (idsIn(value)[0] ?? null) : (value as string | number | null)] }
    const members = held.values.filter((each): each is string | number => each !== null)
    const empty = held.values.some((each) => each === null)
    if (members.length === 0 && !empty) {
      // Held to nothing at all: no row is any of none, and every row is none of them.
      if (held.not !== true) conditions.push('0 = 1')
      continue
    }
    const anyOf: string[] = []
    // A list column (`links`, `enums`) matches a row listing the member named — or any of
    // several (D-300, D-398); `null` matches an empty list.
    if (column !== undefined && isListType(column.type)) {
      const table = quoteIdentifier(memberTableNameFor(declaration, column))
      const row = quoteIdentifier(MEMBER_COLUMNS.row)
      if (members.length > 0) {
        anyOf.push(
          `${quoteIdentifier(ROW_ID_COLUMN)} IN (SELECT ${row} FROM ${table} WHERE ` +
            `${quoteIdentifier(memberColumnOf(column))} IN (${members.map(() => '?').join(', ')}))`,
        )
        bindings.push(...members.map(String))
      }
      if (empty) anyOf.push(`${quoteIdentifier(ROW_ID_COLUMN)} NOT IN (SELECT ${row} FROM ${table})`)
    } else {
      // Text compares folded, a figure as itself; an empty cell is `IS NULL`.
      const texts = members.filter((each): each is string => typeof each === 'string')
      const figures = members.filter((each): each is number => typeof each === 'number')
      if (texts.length > 0) {
        anyOf.push(`LOWER(${quoted}) IN (${texts.map(() => 'LOWER(?)').join(', ')})`)
        bindings.push(...texts)
      }
      if (figures.length > 0) {
        anyOf.push(`${quoted} IN (${figures.map(() => '?').join(', ')})`)
        bindings.push(...figures)
      }
      if (empty) anyOf.push(`${quoted} IS NULL`)
    }
    const either = anyOf.length === 1 ? (anyOf[0] ?? '') : `(${anyOf.join(' OR ')})`
    // **`is not` lets an empty cell through** (D-380): the comparison is unknown
    // there, and an uncategorised line is not a transfer — so it is read as no.
    conditions.push(held.not === true ? `NOT COALESCE(${either}, 0)` : either)
  }

  for (const [name, range] of query_.windows ?? new Map<string, DateRange>()) {
    const quoted = (columnOf(declaration, name) === undefined ? computedSql(declaration, name, query_) : undefined) ?? quoteIdentifier(name)
    const window = rangeSql(quoted, range)
    conditions.push(window.sql)
    bindings.push(...window.bindings)
  }

  for (const [name, range] of query_.ranges ?? new Map<string, FigureRange>()) {
    const column = columnOf(declaration, name)
    if (column === undefined || (column.type !== 'money' && column.type !== 'quantity')) continue
    const [figure, unit] =
      column.type === 'money'
        ? [moneyColumnNames(column).minor, moneyColumnNames(column).currency]
        : [quantityColumnNames(column).amount, quantityColumnNames(column).unit]
    conditions.push(`${quoteIdentifier(unit)} = ?`)
    bindings.push(range.unit)
    if (range.from !== undefined) {
      conditions.push(`${quoteIdentifier(figure)} >= ?`)
      bindings.push(range.from)
    }
    if (range.to !== undefined) {
      conditions.push(`${quoteIdentifier(figure)} <= ?`)
      bindings.push(range.to)
    }
  }

  const search = query_.search?.trim()
  if (search !== undefined && search !== '') {
    const searchable = declaration.columns
      .map((column) => searchedText(column, (query_.formats ?? []).map((each) => each.declaration), declaration))
      .filter((expression): expression is string => expression !== undefined)
    if (searchable.length === 0) {
      // Nothing to look in is not the same as nothing matching, and answering
      // "no rows" to a search over a format with nothing searchable would read
      // as the data being absent rather than the question being unanswerable.
      conditions.push('0 = 1')
    } else {
      conditions.push(
        `(${searchable.map((expression) => `LOWER(${expression}) LIKE LOWER(?) ESCAPE '\\'`).join(' OR ')})`,
      )
      for (const _ of searchable) bindings.push(`%${escapeLike(search)}%`)
    }
  }

  return {
    sql: conditions.length === 0 ? '' : ` WHERE ${conditions.join(' AND ')}`,
    bindings,
  }
}

/**
 * A column as the text a search looks in — as the table prints it, so `12.9` finds `₪12.90`
 * and `D-240` finds a row whose `supersedes` names it:
 *
 * - money: minor units written back as major with the currency's digits (`core/money.ts`),
 *   integer arithmetic only, the code searched too;
 * - decimal and percent: the integer over ten to its scale, a percent at four places (D-333);
 * - a link: the target's `labelColumn`, one hop (D-224) — not searched without `formats`.
 *
 * A yes/no column is never searched: `e` or `o` would match every row holding a value.
 */
export function searchedText(
  column: ColumnDeclaration,
  formats: readonly FormatDeclaration[],
  declaration: FormatDeclaration,
): string | undefined {
  const quoted = quoteIdentifier(column.name)
  switch (column.type) {
    case 'links': {
      // Every member's name, as the list prints them (D-300).
      const target = formats.find((each) => each.name === column.target)
      const naming = target === undefined ? undefined : labelColumn(target)
      if (target === undefined || naming === undefined) return undefined
      const members = quoteIdentifier(memberTableNameFor(declaration, column))
      return (
        `(SELECT group_concat(t.${quoteIdentifier(naming.name)}, ', ') FROM ${members} AS m ` +
        `JOIN ${quoteIdentifier(tableNameFor(target))} AS t ON t.${quoteIdentifier(ROW_ID_COLUMN)} = m.${quoteIdentifier(MEMBER_COLUMNS.member)} ` +
        `WHERE m.${quoteIdentifier(MEMBER_COLUMNS.row)} = ${quoteIdentifier(tableNameFor(declaration))}.${quoteIdentifier(ROW_ID_COLUMN)})`
      )
    }
    case 'enums': {
      // Every member, as the list prints them (D-398).
      const members = quoteIdentifier(memberTableNameFor(declaration, column))
      return (
        `(SELECT group_concat(m.${quoteIdentifier(memberColumnOf(column))}, ', ') FROM ${members} AS m ` +
        `WHERE m.${quoteIdentifier(MEMBER_COLUMNS.row)} = ${quoteIdentifier(tableNameFor(declaration))}.${quoteIdentifier(ROW_ID_COLUMN)})`
      )
    }
    case 'text':
    case 'enum':
    case 'date':
    case 'time':
    case 'month':
    case 'instant':
    case 'elsewhere':
    case 'file':
      return quoted
    case 'integer':
    case 'real':
      return figureText(quoted)
    case 'quantity':
      return `(${figureText(quoted)} || ' ' || IFNULL(${quoteIdentifier(quantityColumnNames(column).unit)}, ''))`
    case 'decimal':
      return scaledText(quoted, String(column.scale ?? 0), String(10 ** (column.scale ?? 0)))
    case 'percent':
      // As it prints — `12.5%` — so its trailing zeros go (D-333). Four places
      // always, so there is always a point for the zeros to stop at.
      return `(RTRIM(RTRIM(${scaledText(quoted, String(PERCENT_PLACES), String(10 ** PERCENT_PLACES))}, '0'), '.') || '%')`
    case 'money': {
      const names = moneyColumnNames(column)
      const minor = quoteIdentifier(names.minor)
      const currency = quoteIdentifier(names.currency)
      // Codes are three letters from `core/money.ts`, never from a document.
      const entries = Object.entries(MINOR_DIGITS_BY_CURRENCY)
      const by = (value: (places: number) => number): string =>
        `(CASE UPPER(${currency}) ${entries
          .map(([code, places]) => `WHEN '${code}' THEN ${String(value(places))}`)
          .join(' ')} ELSE ${String(value(2))} END)`
      return `(${scaledText(minor, by((places) => places), by((places) => 10 ** places))} || ' ' || IFNULL(${currency}, ''))`
    }
    case 'link': {
      const target = formats.find((each) => each.name === column.target)
      const naming = target === undefined ? undefined : labelColumn(target)
      if (target === undefined || naming === undefined) return undefined
      return (
        `(SELECT ${quoteIdentifier(naming.name)} FROM ${quoteIdentifier(tableNameFor(target))} ` +
        `WHERE ${quoteIdentifier(ROW_ID_COLUMN)} = ${quoted})`
      )
    }
    case 'boolean':
      return undefined
  }
}

/** A figure as JavaScript prints it: SQLite writes a whole `REAL` as `750.0`, the table shows `750`. */
function figureText(figure: string): string {
  return (
    `(CASE WHEN ${figure} = CAST(${figure} AS INTEGER) ` +
    `THEN CAST(CAST(${figure} AS INTEGER) AS TEXT) ELSE CAST(${figure} AS TEXT) END)`
  )
}

/**
 * An integer with `places` implied decimals as the decimal it stands for (`-1290` at 2 is
 * `-12.90`). `places` and `unit` are SQL so money can ask its currency; integer division only.
 */
function scaledText(integer: string, places: string, unit: string): string {
  const magnitude = `ABS(${integer})`
  return (
    `(CASE WHEN ${integer} IS NULL THEN NULL ` +
    `WHEN ${places} = 0 THEN CAST(${integer} AS TEXT) ` +
    `ELSE (CASE WHEN ${integer} < 0 THEN '-' ELSE '' END) || (${magnitude} / ${unit}) || '.' || ` +
    `printf('%0*d', ${places}, ${magnitude} % ${unit}) END)`
  )
}

/**
 * Order by a declared column, or by id. An unknown name falls back to `id` rather than reaching
 * SQLite — not for injection (it is quoted) but because the error would name a table nobody
 * asked about, for a typo in one argument.
 */
function orderClause(declaration: FormatDeclaration, query_: RowQuery): string {
  const identity = ` ORDER BY ${quoteIdentifier(ROW_ID_COLUMN)} ASC`
  if (query_.order === undefined) return identity

  const column = columnOf(declaration, query_.order)
  const direction = query_.descending === true ? 'DESC' : 'ASC'
  // A computed column sorts by what its view says (D-471).
  const computed = column === undefined ? computedSql(declaration, query_.order, query_) : undefined
  const tie = query_.thenBy === undefined ? undefined : columnOf(declaration, query_.thenBy)
  const then = tie === undefined || isListType(tie.type) ? '' : `${quoteIdentifier(tie.type === 'money' ? moneyColumnNames(tie).minor : tie.name)} ASC, `
  if (computed !== undefined) return ` ORDER BY ${computed} ${direction}, ${then}${quoteIdentifier(ROW_ID_COLUMN)} ASC`
  // A list has no one value to sort by (D-300).
  if (column === undefined || isListType(column.type)) return then === '' ? identity : ` ORDER BY ${then}${quoteIdentifier(ROW_ID_COLUMN)} ASC`

  const stored = column.type === 'money' ? moneyColumnNames(column).minor : column.name
  return ` ORDER BY ${quoteIdentifier(stored)} ${direction}, ${then}${quoteIdentifier(ROW_ID_COLUMN)} ASC`
}

/** A computed column's value for the row being read, or nothing when it is not one that compiles. */
function computedSql(declaration: FormatDeclaration, name: string, query_: RowQuery): string | undefined {
  if (!(declaration.derived ?? []).some((each) => each.name === name)) return undefined
  const neighbours = (query_.formats ?? []).filter((each) => each.name !== declaration.name)
  return derivedValueSql(declaration, neighbours.map((each) => each.declaration), name, undefined, query_.today)?.sql
}

function columnOf(declaration: FormatDeclaration, name: string): ColumnDeclaration | undefined {
  return Format.of(declaration).column(name)
}

/** `%`, `_` and the escape itself, so a search for "50%" finds one. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`)
}

/**
 * The row holding each value in a unique column, at the value's place, or `undefined`: how a
 * read of any file finds the row a line already is.
 */
export function rowsHolding(
  db: Database,
  declaration: FormatDeclaration,
  column: string,
  values: readonly StoredValue[],
): readonly (string | undefined)[] {
  const sql =
    `SELECT ${quoteIdentifier(ROW_ID_COLUMN)} AS id FROM ${quoteIdentifier(tableNameFor(declaration))} ` +
    `WHERE ${quoteIdentifier(column)} = ? LIMIT 1`
  return values.map((value) => {
    if (value === undefined || value === null || typeof value === 'object' || typeof value === 'boolean') return undefined
    const id = query(db, sql, [value])[0]?.['id']
    return typeof id === 'string' ? id : undefined
  })
}

/** One unique value a write would repeat (D-255). */
export interface Repeat {
  /** Which of the rows handed in, from 0. */
  readonly row: number
  readonly column: string
  readonly message: string
}

/**
 * The values these rows would repeat in a `unique` column, held by a table row or an earlier
 * row of the batch — refused naming the column and the row that holds it (D-242), where the
 * `UNIQUE` index's own error names no row.
 *
 * `ids` is for an update: a row keeping its value does not repeat itself, and a column the
 * cells do not name is not checked. Judged by where the batch ends, so moving `Current` from
 * one row to another is one batch.
 */
export function repeatedValues(
  db: Database,
  declaration: FormatDeclaration,
  rows: readonly Readonly<Record<string, StoredValue>>[],
  ids: readonly (string | undefined)[] = [],
): readonly Repeat[] {
  const unique = declaration.columns.filter((column) => column.unique)
  const onePer = (declaration.constraints ?? []).filter((each) => each.kind === 'ONE_PER')
  if (unique.length === 0 && onePer.length === 0) return []
  const table = quoteIdentifier(tableNameFor(declaration))
  const repeats: Repeat[] = []
  const shownAs = (value: StoredValue): string =>
    typeof value === 'string' ? `"${value}"` : String(value)
  // The rows of the table this batch rewrites in all these columns: what they
  // hold now is not where they end, and the batch is compared with itself.
  const rewritten = (columns: readonly string[]): ReadonlySet<string> =>
    new Set(
      rows.flatMap((cells, at) => {
        const id = ids[at]
        return id !== undefined && columns.every((name) => cells[name] !== undefined) ? [id] : []
      }),
    )
  const holderOf = (sql: string, bound: readonly (string | number)[], self: string, batch: ReadonlySet<string>): unknown =>
    query(db, sql, [...bound, self])
      .map((found) => found['id'])
      .find((id) => typeof id !== 'string' || !batch.has(id))

  for (const column of unique) {
    const seen = new Map<string, number>()
    const batch = rewritten([column.name])
    const sql =
      `SELECT ${quoteIdentifier(ROW_ID_COLUMN)} AS id FROM ${table} ` +
      `WHERE ${quoteIdentifier(column.name)} = ? AND ${quoteIdentifier(ROW_ID_COLUMN)} <> ? LIMIT ${String(batch.size + 1)}`
    rows.forEach((cells, row) => {
      const value = cells[column.name]
      if (value === undefined || value === null || typeof value === 'object') return
      const shown = typeof value === 'string' ? `"${value}"` : String(value)
      const key = `${typeof value}:${String(value)}`
      const earlier = seen.get(key)
      if (earlier !== undefined) {
        repeats.push({
          row,
          column: column.name,
          message: `${column.name} is ${shown} here and in row ${String(earlier + 1)} of the same batch. It is unique, so each value is held once.`,
        })
        return
      }
      seen.set(key, row)
      const holder = holderOf(sql, [value], ids[row] ?? '', batch)
      if (holder !== undefined) {
        repeats.push({
          row,
          column: column.name,
          message: `${column.name} is ${shown}, which the row ${String(holder)} already holds. It is unique, so each value is held once.`,
        })
      }
    })
  }

  // `one row per` (D-270): the same question over several columns, asked only of a row that
  // fills them all and, with a `when`, is one of its members — the index covers no other. An
  // update hands in the row as it would stand.
  for (const each of onePer) {
    const text = constraintText(each)
    const scope = each.when === undefined ? '' : ` AND ${quoteIdentifier(each.when)} IN (${each.is.map(() => '?').join(', ')})`
    const batch = rewritten([...each.columns, ...(each.when === undefined ? [] : [each.when])])
    const sql =
      `SELECT ${quoteIdentifier(ROW_ID_COLUMN)} AS id FROM ${table} WHERE ` +
      each.columns.map((name) => `${quoteIdentifier(name)} = ?`).join(' AND ') +
      `${scope} AND ${quoteIdentifier(ROW_ID_COLUMN)} <> ? LIMIT ${String(batch.size + 1)}`
    const seen = new Map<string, number>()
    rows.forEach((cells, row) => {
      const values = each.columns.map((name) => cells[name] ?? null)
      if (values.some((value) => value === null)) return
      if (each.when !== undefined) {
        const decider = cells[each.when]
        if (typeof decider !== 'string' || !each.is.includes(decider)) return
      }
      const named = `${each.columns.join(', ')} ${each.columns.length === 1 ? 'is' : 'are'} ${values.map((value) => shownAs(value as StoredValue)).join(', ')}`
      const key = JSON.stringify(values.map((value) => [typeof value, String(value)]))
      const earlier = seen.get(key)
      if (earlier !== undefined) {
        repeats.push({
          row,
          column: each.columns[0] ?? text,
          message: `${named} here and in row ${String(earlier + 1)} of the same batch, and the format says "${text}".`,
        })
        return
      }
      seen.set(key, row)
      const holder = holderOf(sql, [...(values as (string | number)[]), ...each.is], ids[row] ?? '', batch)
      if (holder !== undefined) {
        repeats.push({
          row,
          column: each.columns[0] ?? text,
          message: `${named}, which the row ${String(holder)} already holds, and the format says "${text}".`,
        })
      }
    })
  }
  return repeats.sort((a, b) => a.row - b.row)
}

/**
 * The values a column holds more than once, most-repeated first (D-255): which ones a person
 * must change before the column can be unique — the reconciler only counts them.
 */
export function repeatsIn(
  db: Database,
  declaration: FormatDeclaration,
  column: string,
  limit = 10,
): readonly { readonly value: StoredValue; readonly rows: number }[] {
  const quoted = quoteIdentifier(column)
  return query(
    db,
    `SELECT ${quoted} AS value, COUNT(*) AS rows FROM ${quoteIdentifier(tableNameFor(declaration))} ` +
      `WHERE ${quoted} IS NOT NULL GROUP BY ${quoted} HAVING COUNT(*) > 1 ` +
      `ORDER BY COUNT(*) DESC, ${quoted} LIMIT ?`,
    [limit],
  ).map((row) => ({ value: (row['value'] ?? null) as StoredValue, rows: Number(row['rows'] ?? 0) }))
}
