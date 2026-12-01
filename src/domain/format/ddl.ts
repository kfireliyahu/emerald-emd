/**
 * A declaration becomes SQL — real columns, real storage classes, real `CHECK`s
 * (M19 U1, D-214).
 *
 * **Every string this file produces is built from a validated declaration and
 * nothing else.** Names are matched against `NAME_PATTERN` before they get here
 * and quoted anyway; the only free text that reaches SQL is an enum's members
 * and they are escaped as literals. There is no path from a model's answer to
 * an executed clause, which is the same discipline as every other model surface
 * in this app: what a model may produce is a mapping or a position, never a
 * value and never a program (D-137, D-132).
 *
 * **U4b brought the key** (D-224). A `link` column carries a real `REFERENCES`
 * clause, and it is worth knowing exactly what that buys, because it is not
 * enforcement: **this app never sets `PRAGMA foreign_keys = ON`** (D-067), so
 * SQLite will not refuse a row naming an id that is not there. The clause is in
 * the file for the person who opens the `.emd` in another tool, and the refusal
 * that actually holds is in `row.ts` and names the column — which is the same
 * division U1 already made, and the same reason: *"CHECK constraint failed"*
 * with no column in it is read by a model about to try again.
 *
 * **M24 U4 brought the one index** (D-255): a `unique` column is a
 * `CREATE UNIQUE INDEX` named `<table>__<column>__unique`, separate from the
 * table so it can be added to a column that already exists and dropped without
 * rebuilding one.
 *
 * **M24 U7 brought the triggers** (D-259): a row constraint is a pair — `BEFORE
 * INSERT` and `BEFORE UPDATE` — named `<table>__check_<key>__insert` and
 * `__update`, raising the constraint's own sentence. A trigger rather than a
 * table `CHECK` for the index's reason: SQLite cannot add a `CHECK` to a table
 * that exists without rebuilding it, and a trigger is added and dropped by name.
 *
 * **M25 E1 made `one row per` the one constraint that is an index** (D-270):
 * `<table>__check_<key>__index`, partial when it has a `when`. A trigger could
 * only ask the table with a subquery on every write; the index is what SQLite
 * already does, and an index on a sixty-thousand-row table is also the lookup
 * the refusal makes.
 * Still not here: `ON DELETE` of any kind.
 * Deleting a format that another links to is refused by the repository rather
 * than cascaded, because nothing in this app is auto-deleted.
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
 * A `CREATE TABLE` for a format, as one statement.
 *
 * `IF NOT EXISTS` is not used and that is deliberate: the reconciler decides
 * whether a table needs creating by looking, and a `CREATE TABLE IF NOT EXISTS`
 * would quietly succeed against a table of the same name with the wrong shape —
 * which is the one outcome the reconciler exists to prevent.
 */
export function createTableSql(declaration: FormatDeclaration): string {
  const lines = [
    // Every row has an identity, because U4b's links will name one. `TEXT
    // PRIMARY KEY` is what every table in this document already uses.
    `  ${quoteIdentifier(ROW_ID_COLUMN)} TEXT PRIMARY KEY NOT NULL`,
    ...declaration.columns.flatMap((column) => columnClauses(column).map((clause) => `  ${clause}`)),
  ]
  return `CREATE TABLE ${quoteIdentifier(tableNameFor(declaration))} (\n${lines.join(',\n')}\n)`
}

/**
 * An `ALTER TABLE … ADD COLUMN` per stored column, for a column being added to a
 * table that already exists.
 *
 * One statement per stored column rather than one per declared column, because
 * `money` is two and SQLite adds one at a time.
 *
 * **SQLite refuses a `NOT NULL` column with no default on a table that has
 * rows**, which is a third thing the reconciler cannot decide by itself — see
 * `reconcile.ts`. By the time these statements are built that question has
 * already been answered.
 */
export function addColumnSql(
  declaration: FormatDeclaration,
  column: ColumnDeclaration,
): readonly string[] {
  const table = quoteIdentifier(tableNameFor(declaration))
  return columnClauses(column).map((clause) => `ALTER TABLE ${table} ADD COLUMN ${clause}`)
}

/** The one index a `unique` column has. Its name is how `observe` finds it again. */
function uniqueIndexName(declaration: FormatDeclaration, column: string): string {
  return `${tableNameFor(declaration)}__${column}__unique`
}

/**
 * The index that makes a column unique. Only ever built for a type in
 * `UNIQUE_TYPES`, each of which is one stored column under its own name.
 */
export function createUniqueIndexSql(declaration: FormatDeclaration, column: string): string {
  return `CREATE UNIQUE INDEX ${quoteIdentifier(uniqueIndexName(declaration, column))} ON ${quoteIdentifier(tableNameFor(declaration))} (${quoteIdentifier(column)})`
}

/**
 * Dropping it — before the column goes, too, because SQLite refuses to drop an
 * indexed column rather than taking the index with it.
 */
export function dropUniqueIndexSql(declaration: FormatDeclaration, column: string): string {
  return `DROP INDEX IF EXISTS ${quoteIdentifier(uniqueIndexName(declaration, column))}`
}

/** What a constraint's triggers are called, before the `__insert` or `__update`. */
export function checkTriggerPrefix(declaration: FormatDeclaration): string {
  return `${tableNameFor(declaration)}__check_`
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
 * `one row per` is the one that reads other rows (D-270): a row keeps it when
 * no other row of the table shares every one of its columns. So `reference`
 * has to be qualified — `"row"."x"` against `FROM <table> AS "row"` — or the
 * subquery would read its own row back. It is what counts the rows an index
 * would refuse; the index itself is `createCheckTriggersSql`'s.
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
  declaration: FormatDeclaration,
  each: RowConstraint,
): readonly string[] {
  const table = quoteIdentifier(tableNameFor(declaration))
  const name = `${checkTriggerPrefix(declaration)}${constraintKey(each)}`
  if (isTableConstraint(each)) {
    // `one row per` is an index (D-270). SQLite's own words when it fires are
    // *UNIQUE constraint failed*, which is why `repeatedValues` refuses first.
    const where =
      each.when === undefined
        ? ''
        : ` WHERE ${quoteIdentifier(each.when)} IN (${each.is.map(quoteLiteral).join(', ')})`
    return [
      `CREATE UNIQUE INDEX ${quoteIdentifier(`${name}__index`)} ON ${table} (${each.columns
        .map((column) => quoteIdentifier(figureColumnOf(declaration, column)))
        .join(', ')})${where}`,
    ]
  }
  const condition = constraintConditionSql(declaration, each, (stored) => `NEW.${quoteIdentifier(stored)}`)
  const message = quoteLiteral(`${declaration.name}: ${constraintText(each)}`)
  return (['insert', 'update'] as const).map(
    (event) =>
      `CREATE TRIGGER ${quoteIdentifier(`${name}__${event}`)} BEFORE ${event.toUpperCase()} ON ${table} FOR EACH ROW WHEN NOT (${condition}) BEGIN SELECT RAISE(ABORT, ${message}); END`,
  )
}

/**
 * Dropping a constraint's triggers — or its index, for `one row per` — by the
 * key its name carries. A key is all a dropped constraint leaves, so both go.
 */
export function dropCheckTriggersSql(declaration: FormatDeclaration, key: string): readonly string[] {
  const name = `${checkTriggerPrefix(declaration)}${key}`
  return [
    ...['insert', 'update'].map((event) => `DROP TRIGGER IF EXISTS ${quoteIdentifier(`${name}__${event}`)}`),
    `DROP INDEX IF EXISTS ${quoteIdentifier(`${name}__index`)}`,
  ]
}

/** Dropping one stored column. Only ever reached for a column holding no data. */
export function dropColumnSql(
  declaration: FormatDeclaration,
  storedColumn: string,
): string {
  return `ALTER TABLE ${quoteIdentifier(tableNameFor(declaration))} DROP COLUMN ${quoteIdentifier(storedColumn)}`
}

/**
 * The column definitions one declared column contributes — its name, its
 * storage class, its nullability and its checks.
 *
 * A `CHECK` is written against the column by name rather than inline, so the
 * same clause reads the same whether it arrives through `CREATE TABLE` or
 * through `ADD COLUMN`. SQLite accepts a `CHECK` on an added column, including
 * on a table that already holds rows — it is not re-verified against them, which
 * is worth knowing and is exactly why the reconciler refuses a *type* change
 * rather than adding a constraint over data it never saw. What each type
 * compiles to is its own (`columnType.ts`, M67 U10).
 */
export function columnClauses(column: ColumnDeclaration): readonly string[] {
  return typeOf(column).clauses(column)
}

/**
 * The table a `links` column keeps its members in (M27 U2, D-300): one row per
 * member, the row it belongs to, the row it names, and its place in the list.
 *
 * **A table and not a delimited cell**, for the two things a cell cannot do: a
 * member whose row is deleted is a row a query finds by id rather than a name
 * buried in text, and a name with the separator in it is not a question. The
 * primary key refuses the same member twice in one list. `REFERENCES` is
 * documentation, as on a `link` — see the head of this file.
 */
export function createMemberTableSql(declaration: FormatDeclaration, column: ColumnDeclaration): string {
  const owner = quoteIdentifier(tableNameFor(declaration))
  const target = quoteIdentifier(`${TABLE_PREFIX}${column.target ?? ''}`)
  const id = quoteIdentifier(ROW_ID_COLUMN)
  const row = quoteIdentifier(MEMBER_COLUMNS.row)
  const member = quoteIdentifier(memberColumnOf(column))
  const position = quoteIdentifier(MEMBER_COLUMNS.position)
  // **Several of a list** (M34 U5, D-398): the member is the word itself, and
  // the `CHECK` names the list — so every member is checked by SQLite as an
  // enum's one value is, and never a word inside a delimited cell.
  if (column.type === 'enums') {
    return (
      `CREATE TABLE ${quoteIdentifier(memberTableNameFor(declaration, column))} (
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
    `CREATE TABLE ${quoteIdentifier(memberTableNameFor(declaration, column))} (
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
export function dropMemberTableSql(declaration: FormatDeclaration, column: Pick<ColumnDeclaration, 'name'>): string {
  return `DROP TABLE IF EXISTS ${quoteIdentifier(memberTableNameFor(declaration, column))}`
}

/** Every SQL column a declaration occupies, `id` included, in order. */
export function storedColumnsFor(declaration: FormatDeclaration): readonly string[] {
  return [ROW_ID_COLUMN, ...declaration.columns.flatMap(storedColumnsOf)]
}

/* ------------------------------------------------------------- a filter */

/** Whether an empty cell leaves a filter undecided — D-260's `is` and `is one of` only. */
export function undecidable(filter: AggregateFilter): boolean {
  return filter.not !== true && !isEmptyTest(filter)
}

/**
 * One filter as a condition on `sql`, the cell it reads (M36 U04, D-380).
 * `members` are the member literals or placeholders, already in SQL.
 *
 * `keepUndecided` is a rollup's: a row with nothing where D-260's `is` reads is
 * kept, so its group can say it is `unchecked` rather than quietly smaller. A
 * condition that has to say yes or no — `spendable`'s — drops it instead.
 *
 * A window around today (D-472) is the days it takes once `today` is known, as
 * the engine's own `YYYY-MM-DD` literals; a reader that was told no today has
 * no answer to give, and says so rather than guessing one.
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
 * literals — **what a query outside the rollup reads to see the same rows**
 * (M36 U04): the ledger's statistics read `transaction.spending`'s, so which
 * rows count is said once, in the declaration. A hop is a subquery on the
 * linked row's id rather than a join, so the condition drops into any `WHERE`.
 *
 * `skip` names columns whose filters the caller says itself — a direction, when
 * the query reads both ways. Every identifier comes from a declaration
 * `rollupRejection` passed, and every member is one the column declares.
 */
export function rollupFilterSql(
  declaration: FormatDeclaration,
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
    const own = Format.of(declaration).column(first)
    let column: ColumnDeclaration | undefined
    let sql: string
    if (second === undefined) {
      column = own
      sql = `${alias}.${quoteIdentifier(column === undefined ? first : (storedColumnsOf(column)[0] ?? first))}`
    } else {
      const target = own?.target === declaration.name ? declaration : neighbours.find((one) => one.name === own?.target)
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
