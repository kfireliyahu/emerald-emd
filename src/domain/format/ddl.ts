/**
 * A declaration becomes SQL — real columns, real storage classes, real `CHECK`s (D-214).
 *
 * - Every string here is built from a validated declaration; names are quoted, enum members escaped as literals (D-132, D-137).
 * - A link's `REFERENCES` is documentation, not enforcement: foreign keys are off (D-067); `row.ts` refuses, naming the column.
 * - A `unique` column is its own index, and a row constraint a `BEFORE INSERT`/`BEFORE UPDATE` trigger pair, so either is added and dropped by name without rebuilding the table (D-255, D-259).
 * - `one row per` is a partial unique index rather than a trigger (D-270).
 * - No `ON DELETE` of any kind: nothing is auto-deleted.
 */

import {
  
  MEMBER_COLUMNS,
  memberColumnOf,
  memberTableNameFor,
  moneyColumnNames,
  quantityColumnNames,
  ROW_ID_COLUMN,
  storedColumnsOf,
  TABLE_PREFIX,
  tableNameFor,
  type ColumnDeclaration,
  type FormatDeclaration,
} from './declaration.ts'
import { filterMembers, isEmptyTest, type AggregateFilter } from './aggregate.ts'
import { clockRange, type Weekday } from './clock.ts'
import { constraintKey, constraintText, isTableConstraint, type RowConstraint } from './constraint.ts'
import type { RollupDeclaration } from './rollup.ts'
import { quoteIdentifier, quoteLiteral } from './sqlText.ts'
import { typeOf } from './columnType.ts'
import { Format } from './format.ts'

/**
 * A `CREATE TABLE` for a format, as one statement. Never `IF NOT EXISTS`: it
 * would quietly succeed against a same-named table of the wrong shape.
 */
export function createTableSql(format: Format): string {
  const lines = [
    `  ${quoteIdentifier(ROW_ID_COLUMN)} TEXT PRIMARY KEY NOT NULL`,
    ...format.columns.flatMap((column) => columnClauses(column).map((clause) => `  ${clause}`)),
  ]
  return `CREATE TABLE ${quoteIdentifier(tableNameFor(format.declaration))} (\n${lines.join(',\n')}\n)`
}

/**
 * An `ALTER TABLE … ADD COLUMN` per stored column — `money` is two, and SQLite
 * adds one at a time. A `NOT NULL` column on a table with rows has already been
 * settled by `reconcile.ts`, since SQLite refuses one with no default.
 */
export function addColumnSql(
  format: Format,
  column: ColumnDeclaration,
): readonly string[] {
  const table = quoteIdentifier(tableNameFor(format.declaration))
  return columnClauses(column).map((clause) => `ALTER TABLE ${table} ADD COLUMN ${clause}`)
}

/** The one index a `unique` column has. Its name is how `observe` finds it again. */
function uniqueIndexName(format: Format, column: string): string {
  return `${tableNameFor(format.declaration)}__${column}__unique`
}

/**
 * The index that makes a column unique. Only ever built for a type in
 * `UNIQUE_TYPES`, each of which is one stored column under its own name.
 */
export function createUniqueIndexSql(format: Format, column: string): string {
  return `CREATE UNIQUE INDEX ${quoteIdentifier(uniqueIndexName(format, column))} ON ${quoteIdentifier(tableNameFor(format.declaration))} (${quoteIdentifier(column)})`
}

/**
 * Dropping it — before the column goes, too, because SQLite refuses to drop an
 * indexed column rather than taking the index with it.
 */
export function dropUniqueIndexSql(format: Format, column: string): string {
  return `DROP INDEX IF EXISTS ${quoteIdentifier(uniqueIndexName(format, column))}`
}

/** What a constraint's triggers are called, before the `__insert` or `__update`. */
export function checkTriggerPrefix(format: Format): string {
  return `${tableNameFor(format.declaration)}__check_`
}

/**
 * The SQL column a declared column's figure is in — the minor units of a
 * `money`, the amount of a `quantity`, and the column itself otherwise. A
 * constraint reads the figure: a money column is filled when it has an amount.
 */
export function figureColumnOf(
  declaration: Pick<FormatDeclaration, 'columns'>,
  name: string,
): string {
  const column = declaration.columns.find((each) => each.name === name)
  if (column?.type === 'money') return moneyColumnNames(column).minor
  if (column?.type === 'quantity') return quantityColumnNames(column).amount
  return name
}

/**
 * The condition a row keeps, as SQL — the same logic as `constraintHolds`.
 *
 * `reference` turns a stored column into what the condition reads: `NEW."x"`
 * in a trigger, `"x"` when counting the rows that break it, and `NULL` for a
 * column the table has not got yet. Every name in it was validated against the
 * declaration and is quoted anyway; the members are literals.
 *
 * `one row per` reads other rows (D-270), so `reference` has to be qualified —
 * `"row"."x"` against `FROM <table> AS "row"` — or the subquery reads its own
 * row back. The index itself is `createCheckTriggersSql`'s.
 */
export function constraintConditionSql(
  declaration: Pick<FormatDeclaration, 'name' | 'columns'>,
  each: RowConstraint,
  reference: (stored: string) => string = (stored) => quoteIdentifier(stored),
): string {
  const figure = (name: string): string => reference(figureColumnOf(declaration, name))
  const appliesTo = (read: (name: string) => string): string =>
    // An empty `when` is not one of the members; `IN` would answer NULL for it.
    `COALESCE(${read(each.when ?? '')} IN (${each.is.map(quoteLiteral).join(', ')}), 0)`
  if (each.kind === 'AT_MOST_ONE') {
    return `(${each.columns.map((name) => `(${figure(name)} IS NOT NULL)`).join(' + ')}) <= 1`
  }
  if (each.kind === 'ONE_PER') {
    // A column the table has not got yet is empty in every row, and an empty
    // cell collides with nothing — nor could the subquery name it.
    const named = [...each.columns, ...(each.when === undefined ? [] : [each.when])]
    if (named.some((name) => figure(name) === 'NULL')) return '1'
    const other = (name: string): string => `"other".${quoteIdentifier(figureColumnOf(declaration, name))}`
    const same = each.columns.map((name) => `${other(name)} = ${figure(name)}`)
    const scope = each.when === undefined ? [] : [appliesTo(other)]
    return (
      `${each.columns.map((name) => `${figure(name)} IS NULL`).join(' OR ')}` +
      (each.when === undefined ? '' : ` OR NOT ${appliesTo(figure)}`) +
      ` OR NOT EXISTS (SELECT 1 FROM ${quoteIdentifier(tableNameFor(declaration))} AS "other" WHERE ` +
      [`"other".${quoteIdentifier(ROW_ID_COLUMN)} <> ${reference(ROW_ID_COLUMN)}`, ...same, ...scope].join(' AND ') +
      ')'
    )
  }
  const applies = appliesTo(figure)
  const value = figure(each.columns[0] ?? '')
  if (each.kind === 'REQUIRED_WHEN') {
    return each.only
      ? `${applies} = (${value} IS NOT NULL)`
      : `NOT ${applies} OR ${value} IS NOT NULL`
  }
  return `NOT ${applies} OR ${value} IS NULL OR ${value} ${each.sign === 'AT_LEAST_ZERO' ? '>=' : '<='} 0`
}

/**
 * The two triggers a constraint compiles to. **The message is the sentence**,
 * so even a write that reached SQLite without `row.ts` — another tool, a bug —
 * is refused in words that name the columns rather than *constraint failed*.
 */
export function createCheckTriggersSql(
  format: Format,
  each: RowConstraint,
): readonly string[] {
  const table = quoteIdentifier(tableNameFor(format.declaration))
  const name = `${checkTriggerPrefix(format)}${constraintKey(each)}`
  if (isTableConstraint(each)) {
    // `one row per` is an index (D-270). SQLite's own words when it fires are
    // *UNIQUE constraint failed*, which is why `repeatedValues` refuses first.
    const where =
      each.when === undefined
        ? ''
        : ` WHERE ${quoteIdentifier(each.when)} IN (${each.is.map(quoteLiteral).join(', ')})`
    return [
      `CREATE UNIQUE INDEX ${quoteIdentifier(`${name}__index`)} ON ${table} (${each.columns
        .map((column) => quoteIdentifier(figureColumnOf(format.declaration, column)))
        .join(', ')})${where}`,
    ]
  }
  const condition = constraintConditionSql(format.declaration, each, (stored) => `NEW.${quoteIdentifier(stored)}`)
  const message = quoteLiteral(`${format.name}: ${constraintText(each)}`)
  return (['insert', 'update'] as const).map(
    (event) =>
      `CREATE TRIGGER ${quoteIdentifier(`${name}__${event}`)} BEFORE ${event.toUpperCase()} ON ${table} FOR EACH ROW WHEN NOT (${condition}) BEGIN SELECT RAISE(ABORT, ${message}); END`,
  )
}

/**
 * Dropping a constraint's triggers — or its index, for `one row per` — by the
 * key its name carries. A key is all a dropped constraint leaves, so both go.
 */
export function dropCheckTriggersSql(format: Format, key: string): readonly string[] {
  const name = `${checkTriggerPrefix(format)}${key}`
  return [
    ...['insert', 'update'].map((event) => `DROP TRIGGER IF EXISTS ${quoteIdentifier(`${name}__${event}`)}`),
    `DROP INDEX IF EXISTS ${quoteIdentifier(`${name}__index`)}`,
  ]
}

/** Dropping one stored column. Only ever reached for a column holding no data. */
export function dropColumnSql(
  format: Format,
  storedColumn: string,
): string {
  return `ALTER TABLE ${quoteIdentifier(tableNameFor(format.declaration))} DROP COLUMN ${quoteIdentifier(storedColumn)}`
}

/**
 * The column definitions one declared column contributes (`columnType.ts`),
 * the same through `CREATE TABLE` or `ADD COLUMN`. A `CHECK` on an added column
 * is not verified against existing rows, which is why the reconciler refuses a
 * type change.
 */
export function columnClauses(column: ColumnDeclaration): readonly string[] {
  return typeOf(column).clauses(column)
}

/**
 * The table a list column keeps its members in (D-300): one row per member,
 * the row it belongs to, the member, and its place in the list. A table, not a
 * delimited cell, so a deleted target is a row a query finds and a separator in
 * a name is no question. The primary key refuses a member twice.
 */
export function createMemberTableSql(format: Format, column: ColumnDeclaration): string {
  const owner = quoteIdentifier(tableNameFor(format.declaration))
  const target = quoteIdentifier(`${TABLE_PREFIX}${column.target ?? ''}`)
  const id = quoteIdentifier(ROW_ID_COLUMN)
  const row = quoteIdentifier(MEMBER_COLUMNS.row)
  const member = quoteIdentifier(memberColumnOf(column))
  const position = quoteIdentifier(MEMBER_COLUMNS.position)
  // For `enums` the member is the word itself, and the `CHECK` names the list (D-398).
  if (column.type === 'enums') {
    return (
      `CREATE TABLE ${quoteIdentifier(memberTableNameFor(format.declaration, column))} (
` +
      `  ${row} TEXT NOT NULL REFERENCES ${owner} (${id}),
` +
      `  ${member} TEXT NOT NULL CHECK (${member} IN (${column.values.map(quoteLiteral).join(', ')})),
` +
      `  ${position} INTEGER NOT NULL,
` +
      `  PRIMARY KEY (${row}, ${member})
)`
    )
  }
  return (
    `CREATE TABLE ${quoteIdentifier(memberTableNameFor(format.declaration, column))} (
` +
    `  ${row} TEXT NOT NULL REFERENCES ${owner} (${id}),
` +
    `  ${member} TEXT NOT NULL REFERENCES ${target} (${id}),
` +
    `  ${position} INTEGER NOT NULL,
` +
    `  PRIMARY KEY (${row}, ${member})
)`
  )
}

/** Dropping one — only ever when it holds nothing, which the reconciler decides. */
export function dropMemberTableSql(format: Format, column: Pick<ColumnDeclaration, 'name'>): string {
  return `DROP TABLE IF EXISTS ${quoteIdentifier(memberTableNameFor(format.declaration, column))}`
}

/** Every SQL column a declaration occupies, `id` included, in order. */
export function storedColumnsFor(format: Format): readonly string[] {
  return [ROW_ID_COLUMN, ...format.columns.flatMap(storedColumnsOf)]
}

/* ------------------------------------------------------------- a filter */

/** Whether an empty cell leaves a filter undecided — D-260's `is` and `is one of` only. */
export function undecidable(filter: AggregateFilter): boolean {
  return filter.not !== true && !isEmptyTest(filter)
}

/**
 * One filter as a condition on `sql`, the cell it reads (D-380).
 * `members` are the member literals or placeholders, already in SQL.
 *
 * `keepUndecided` is a rollup's: a row with nothing where D-260's `is` reads is
 * kept, so its group can say it is `unchecked` rather than quietly smaller. A
 * condition that has to say yes or no — `spendable`'s — drops it instead.
 *
 * A window around today (D-472) becomes `YYYY-MM-DD` literals once `today` is
 * known; without one it throws rather than guess.
 */
export function filterConditionSql(
  sql: string,
  filter: AggregateFilter,
  members: readonly string[],
  keepUndecided: boolean,
  today?: string,
  /** The document's first day of the week, for `this week` (D-528); Monday when not said. */
  weekStart?: Weekday,
): string {
  if (filter.clock !== undefined) {
    const range = today === undefined ? undefined : clockRange(filter.clock, today, weekStart)
    if (range === undefined) throw new Error(`where ${filter.column} is ${filter.is} needs to be told what day it is.`)
    const parts = [
      ...(range.from === undefined ? [] : [`${sql} >= ${quoteLiteral(range.from)}`]),
      ...(range.through === undefined ? [] : [`${sql} <= ${quoteLiteral(range.through)}`]),
    ]
    const within = `(${parts.join(' AND ')})`
    return keepUndecided ? `(${within} OR ${sql} IS NULL)` : within
  }
  const empty = `(${sql} IS NULL OR ${sql} = '')`
  if (isEmptyTest(filter)) return filter.not === true ? `NOT ${empty}` : empty
  const among = `${sql} IN (${members.join(', ')})`
  if (filter.not === true) return `(${sql} IS NULL OR ${sql} NOT IN (${members.join(', ')}))`
  return keepUndecided ? `(${among} OR ${sql} IS NULL)` : among
}

/**
 * A rollup's filters as one condition on a table aliased `alias`, members as
 * literals — **what a query outside the rollup reads to see the same rows**:
 * the ledger's statistics read `transaction.spending`'s, so which
 * rows count is said once, in the declaration. A hop is a subquery on the
 * linked row's id rather than a join, so the condition drops into any `WHERE`.
 *
 * `skip` names columns whose filters the caller says itself — a direction, when
 * the query reads both ways. Every identifier comes from a declaration
 * `rollupRejection` passed, and every member is one the column declares.
 */
export function rollupFilterSql(
  format: Format,
  each: RollupDeclaration,
  neighbours: readonly FormatDeclaration[],
  alias: string,
  skip: readonly string[] = [],
  today?: string,
  weekStart?: Weekday,
): string {
  const parts: string[] = []
  for (const filter of each.where) {
    if (skip.includes(filter.column)) continue
    const [first = '', second] = filter.column.split('.')
    const own = format.column(first)
    let column: ColumnDeclaration | undefined
    let sql: string
    if (second === undefined) {
      column = own
      sql = `${alias}.${quoteIdentifier(column === undefined ? first : (storedColumnsOf(column)[0] ?? first))}`
    } else {
      const target = own?.target === format.name ? format.declaration : neighbours.find((one) => one.name === own?.target)
      column = Format.of(target)?.column(second)
      const read = quoteIdentifier(column === undefined ? second : (storedColumnsOf(column)[0] ?? second))
      sql = `(SELECT h.${read} FROM ${quoteIdentifier(tableNameFor(target ?? { name: own?.target ?? '' }))} AS h WHERE h.${quoteIdentifier(ROW_ID_COLUMN)} = ${alias}.${quoteIdentifier(first)})`
    }
    const members = filterMembers(filter).map((member) =>
      column?.type === 'boolean' ? (member === 'true' ? '1' : '0') : quoteLiteral(member),
    )
    parts.push(filterConditionSql(sql, filter, members, false, today, weekStart))
  }
  return parts.length === 0 ? '1 = 1' : parts.join(' AND ')
}
