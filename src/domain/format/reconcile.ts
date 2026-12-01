/**
 * **A declared table needs a reconciler, not a migration chain** (D-214): on open, the
 * tables are made to match the document's declarations, idempotently.
 * Whatever would lose or re-mean data — dropping a filled column, changing its type or
 * unit, tightening a constraint over rows (D-255, D-259), a required column on a filled
 * table — is a refusal for a person to answer; loosening and a list every row fits
 * (D-412) are rebuilt, and an empty column is simply redone. Only `fmt_` tables are
 * touched, and only a pack's own format may vouch for dropping a filled column.
 */

import {
  isListType,
  memberTableNameFor,
  storedColumnsOf,
  tableNameFor,
  ROW_ID_COLUMN,
  type ColumnDeclaration,
  type FormatDeclaration,
} from './declaration.ts'
import { constraintKey, constraintText, isTableConstraint } from './constraint.ts'
import {
  addColumnSql,
  columnClauses,
  createCheckTriggersSql,
  createMemberTableSql,
  dropMemberTableSql,
  createTableSql,
  createUniqueIndexSql,
  dropCheckTriggersSql,
  dropColumnSql,
  dropUniqueIndexSql,
  storedColumnsFor,
} from './ddl.ts'
import { quoteIdentifier } from './sqlText.ts'
import { typeOf } from './columnType.ts'
import { Format } from './format.ts'

/** One SQL column as the database actually has it — `PRAGMA table_info` plus a count. */
export interface ObservedColumn {
  readonly name: string
  /** SQLite's declared type, upper-cased: `TEXT`, `INTEGER`, `REAL`. */
  readonly storageClass: string
  readonly notNull: boolean
  /**
   * How many different values it holds — `COUNT(DISTINCT column)`. Less than
   * `filled` is a column that cannot be made unique as it stands (D-255).
   */
  readonly distinct: number
  /** Whether the reconciler's unique index is on it. */
  readonly unique: boolean
  /**
   * The different values it holds, for a column the declaration being adopted calls
   * an enum — what a re-listing is checked against. Missing is not asked.
   */
  readonly values?: readonly string[]
  /** How many rows hold something here — `COUNT(column)`; the number every refusal turns on. */
  readonly filled: number
}

/** A declared table as the database actually has it. */
export interface ObservedTable {
  readonly name: string
  readonly rowCount: number
  readonly columns: readonly ObservedColumn[]
  /**
   * The keys of the row constraints whose triggers the table has (D-259) — the
   * reconciler's own, found by the name it gives them. Missing is none.
   */
  readonly checks?: readonly string[]
  /**
   * For each constraint the declaration being adopted carries, by key, how many
   * rows break it as the table stands. A constraint the table already has is
   * not asked about: its trigger has kept it.
   */
  readonly unheld?: Readonly<Record<string, number>>
  /**
   * The member tables a `links` column keeps (D-300), by column name,
   * each with how many members it holds. Missing is a table that is not there.
   */
  readonly members?: Readonly<Record<string, number>>
  /**
   * The table's `CREATE TABLE` as SQLite keeps it (D-343). Missing is not known —
   * as after a rename, since the text still has the old names.
   */
  readonly sql?: string | undefined
}

/** Something the reconciler will do. */
export type ReconcileStep =
  | { readonly kind: 'CREATE_TABLE'; readonly column: undefined; readonly sql: readonly string[] }
  | { readonly kind: 'ADD_COLUMN'; readonly column: string; readonly sql: readonly string[] }
  | { readonly kind: 'DROP_COLUMN'; readonly column: string; readonly sql: readonly string[] }
  /**
   * A required column made optional keeps its values: SQLite cannot drop a `NOT NULL`
   * in place, so it is copied into a nullable twin, dropped, and the twin renamed back.
   */
  | { readonly kind: 'LOOSEN_COLUMN'; readonly column: string; readonly sql: readonly string[] }
  /**
   * The table made again in its declared shape, every row copied — what a new list
   * takes, since SQLite cannot alter a `CHECK`. `column` names the columns that asked.
   */
  | { readonly kind: 'REBUILD_TABLE'; readonly column: string; readonly sql: readonly string[] }
  /**
   * A column keeps its values under a new name. `column` is the new
   * name and `from` the old; asked for, never inferred — see `planReconcile`.
   */
  | {
      readonly kind: 'RENAME_COLUMN'
      readonly column: string
      readonly from: string
      readonly sql: readonly string[]
    }
  /** A column becomes unique, or stops being — an index and nothing else (D-255). */
  | { readonly kind: 'ADD_INDEX'; readonly column: string; readonly sql: readonly string[] }
  | { readonly kind: 'DROP_INDEX'; readonly column: string; readonly sql: readonly string[] }
  /**
   * A row constraint's triggers, added or taken away (D-259); `column` is its sentence.
   * `kept` marks one taken down and put back around a rebuild, which a printed plan omits.
   */
  | { readonly kind: 'ADD_CHECK'; readonly column: string; readonly sql: readonly string[]; readonly kept?: true }
  | { readonly kind: 'DROP_CHECK'; readonly column: string; readonly sql: readonly string[]; readonly kept?: true }

/** Why it will not. */
type RefusalReason =
  | 'DROP_WITH_DATA'
  | 'TYPE_CHANGED'
  | 'UNIT_CHANGED'
  | 'TARGET_CHANGED'
  | 'CONSTRAINT_CHANGED'
  | 'REQUIRED_ON_ROWS'
  | 'STORAGE_MISMATCH'
  /** Making a column unique that already repeats a value (D-255). */
  | 'NOT_UNIQUE'
  /** Adding a row constraint that rows already break (D-259). */
  | 'NOT_HELD'
  /** A rename onto a name the table already has a column under. */
  | 'NAME_TAKEN'

export interface Refusal {
  readonly column: string
  readonly reason: RefusalReason
  /** A sentence a person can act on. Read by someone who cannot ask a follow-up. */
  readonly detail: string
}

export interface ReconcilePlan {
  readonly format: string
  readonly table: string
  readonly steps: readonly ReconcileStep[]
  readonly refusals: readonly Refusal[]
}

/** Nothing to do and nothing to ask: the table already matches. */
export function planIsSettled(plan: ReconcilePlan): boolean {
  return plan.steps.length === 0 && plan.refusals.length === 0
}

/** A plan with a refusal in it must not be applied, whole or in part. */
export function planIsApplicable(plan: ReconcilePlan): boolean {
  return plan.refusals.length === 0 && plan.steps.length > 0
}

/**
 * What it would take to make the document match `next`, against `held` — the
 * declaration the document holds, the only place a unit lives — and `seen`, the table
 * as it is. On open `next` and `held` are one, so only the table is compared.
 */
export function planReconcile(
  next: Format,
  held: FormatDeclaration | undefined,
  seen: ObservedTable | undefined,
  renames: ReadonlyMap<string, string> = new Map(),
  /** Columns the owning pack vouches may be dropped with data; ignored for a person's format. */
  vouched: ReadonlySet<string> = new Set(),
): ReconcilePlan {
  const table = tableNameFor(next.declaration)
  const steps: ReconcileStep[] = []
  const refusals: Refusal[] = []
  const vouches = next.declaration.owner === undefined ? new Set<string>() : vouched
  const relisted: string[] = []
  // A rename is asked for, never inferred: `price` gone and `cost` arrived is a
  // drop and an add. `renames` maps new to old; the table is renamed first and
  // then compared as though it always had the new name.
  const { observed, current } = renameFirst(next, held, seen, renames, steps, refusals)

  if (observed === undefined) {
    // No table yet, so nothing can be lost.
    return {
      format: next.name,
      table,
      steps: [
        {
          kind: 'CREATE_TABLE',
          column: undefined,
          sql: [
            createTableSql(next),
            ...next.columns.flatMap((each) => indexOf(next, each)),
            ...next.columns.flatMap((each) => (isListType(each.type) ? [createMemberTableSql(next, each)] : [])),
            ...(next.declaration.constraints ?? []).flatMap((each) => createCheckTriggersSql(next, each)),
          ],
        },
      ],
      refusals: [],
    }
  }

  const present = new Map(observed.columns.map((column) => [column.name, column]))

  // Whether a column the plan otherwise leaves alone needs its index added or
  // taken away; a rebuilt one carries its index in its own `ADD_COLUMN`.
  const settleIndex = (column: ColumnDeclaration): void => {
    const seen = present.get(column.name)
    if (seen === undefined) return
    if (column.unique && !seen.unique) {
      const repeated = seen.filled - seen.distinct
      if (repeated > 0) {
        refusals.push({
          column: column.name,
          reason: 'NOT_UNIQUE',
          detail: `${column.name} is now unique, and ${rows(repeated)} in ${table} ${repeated === 1 ? 'repeats a value' : 'repeat a value'} another row already holds. Make them different first, or leave it as it was.`,
        })
        return
      }
      steps.push({ kind: 'ADD_INDEX', column: column.name, sql: [createUniqueIndexSql(next, column.name)] })
    } else if (!column.unique && seen.unique) {
      steps.push({ kind: 'DROP_INDEX', column: column.name, sql: [dropUniqueIndexSql(next, column.name)] })
    }
  }
  const currentColumns = new Map((current?.columns ?? []).map((column) => [column.name, column]))
  const declared = new Set(storedColumnsFor(next))

  const members = observed.members ?? {}
  for (const column of next.columns) {
    const was = currentColumns.get(column.name)
    // A `links` or `enums` column is a member table, not a column (D-300, D-398),
    // so it is settled on its own terms.
    if (isListType(column.type) || (was !== undefined && isListType(was.type))) {
      settleMembers(next, column, was, observed, members, steps, refusals)
      continue
    }
    const stored = storedColumnsOf(column)
    const held = stored.reduce((total, name) => total + (present.get(name)?.filled ?? 0), 0)
    const missing = stored.filter((name) => !present.has(name))
    const change = was === undefined ? undefined : changeBetween(was, column)

    if (missing.length === stored.length) {
      // Wholly absent, so it is an addition — unless SQLite will not take it.
      if (column.required && observed.rowCount > 0) {
        refusals.push({
          column: column.name,
          reason: 'REQUIRED_ON_ROWS',
          detail: `${column.name} is required, and ${table} already has ${rows(observed.rowCount)} with no value for it. Make it optional, or fill it in and require it afterwards.`,
        })
      } else {
        steps.push({
          kind: 'ADD_COLUMN',
          column: column.name,
          sql: [...addColumnSql(next, column), ...indexOf(next, column)],
        })
      }
      continue
    }

    if (missing.length > 0 && change === undefined) {
      // Half of a pair with no edit behind it: something outside the app edited
      // the file, so say so rather than repair it. Only with `change` undefined —
      // a `real` re-declared as a `quantity` also looks like half a pair (D-225).
      refusals.push({
        column: column.name,
        reason: 'STORAGE_MISMATCH',
        detail: `${column.name} stores itself as ${stored.join(' and ')}, and ${table} has only ${stored.filter((name) => present.has(name)).join(' and ')}. Something outside the app changed this table.`,
      })
      continue
    }

    if (change === undefined) {
      // The declaration has not moved, so a table disagreeing with it was edited
      // elsewhere. Only reached with `change` undefined: an allowed `real` →
      // `integer` on an empty column still has the old storage class.
      const wrongClass = stored.find(
        (name) => present.get(name)?.storageClass !== storageClassOfStored(column, name),
      )
      if (wrongClass !== undefined) {
        refusals.push({
          column: column.name,
          reason: 'STORAGE_MISMATCH',
          detail: `${table}.${wrongClass} is ${present.get(wrongClass)?.storageClass ?? 'missing'} where the declaration asks for ${storageClassOfStored(column, wrongClass)}. Something outside the app changed this table.`,
        })
        continue
      }
      // A column whose definition is not what its declaration compiles to (D-343):
      // a real timesheet's time column still checked as a date refused every row.
      // Empty, it is rebuilt; holding anything, it is left.
      const definitions = observed.sql
      if (
        definitions !== undefined &&
        held === 0 &&
        missing.length === 0 &&
        !(column.required && observed.rowCount > 0) &&
        columnClauses(column).some((clause) => !definitions.includes(clause))
      ) {
        steps.push({
          kind: 'DROP_COLUMN',
          column: column.name,
          sql: stored.flatMap((stale) => [
            ...(present.get(stale)?.unique === true ? [dropUniqueIndexSql(next, stale)] : []),
            dropColumnSql(next, stale),
          ]),
        })
        steps.push({ kind: 'ADD_COLUMN', column: column.name, sql: [...addColumnSql(next, column), ...indexOf(next, column)] })
        continue
      }
      settleIndex(column)
      continue
    }

    // Loosening refuses no value held, so the values are kept (`LOOSEN_COLUMN`).
    if (held > 0 && was !== undefined && missing.length === 0 && onlyLoosened(was, column)) {
      steps.push({ kind: 'LOOSEN_COLUMN', column: column.name, sql: loosenSql(next, column, present) })
      continue
    }
    // A list re-declared over rows that all fit it is rebuilt (D-412); a value held
    // and not listed, or a repeat under a new `unique`, is refused here by name.
    if (held > 0 && was !== undefined && missing.length === 0 && onlyRelisted(was, column)) {
      const seen = present.get(column.name)
      const values = column.type === 'enum' ? seen?.values : []
      const dropped = (values ?? []).filter((value) => !column.values.includes(value))
      const repeated = column.unique && seen?.unique !== true ? (seen?.filled ?? 0) - (seen?.distinct ?? 0) : 0
      if (values !== undefined && dropped.length === 0 && repeated === 0) {
        relisted.push(column.name)
        continue
      }
      refusals.push(
        repeated > 0
          ? {
              column: column.name,
              reason: 'NOT_UNIQUE',
              detail: `${column.name} is now unique, and ${rows(repeated)} in ${table} ${repeated === 1 ? 'repeats a value' : 'repeat a value'} another row already holds.`,
            }
          : {
              column: column.name,
              reason: was.type === column.type ? 'CONSTRAINT_CHANGED' : 'TYPE_CHANGED',
              detail:
                values === undefined
                  ? `What ${column.name} holds could not be checked against its list, so it is left as it is.`
                  : `${column.name} would allow only ${listed(column.values)}, and rows in ${table} hold ${dropped.join(', ')}. Change those rows, or list ${dropped.length === 1 ? 'it' : 'them'} too.`,
            },
      )
      continue
    }
    if (held > 0) {
      refusals.push({ column: column.name, reason: change.reason, detail: `${change.detail} ${rows(held)} in ${table} ${held === 1 ? 'holds' : 'hold'} a value for it, and what is stored may not still mean what it meant.` })
      continue
    }
    // Nothing stored: a unit is the declaration's alone and no SQL says it —
    // unless the storage shape moved too, as `real` to `quantity` does (D-225).
    if (change.reason === 'UNIT_CHANGED' && missing.length === 0) {
      settleIndex(column)
      continue
    }
    // Empty, so it is simply rebuilt in its new shape.
    steps.push({
      kind: 'DROP_COLUMN',
      column: column.name,
      // What the table has, not what the new declaration wants: they differ when
      // a type change crosses the one-column/two-column line (`real` to `quantity`).
      sql: storedColumnsOf(was ?? column)
        .filter((stale) => present.has(stale))
        .flatMap((stale) => [
          ...(present.get(stale)?.unique === true ? [dropUniqueIndexSql(next, stale)] : []),
          dropColumnSql(next, stale),
        ]),
    })
    steps.push({
      kind: 'ADD_COLUMN',
      column: column.name,
      sql: [...addColumnSql(next, column), ...indexOf(next, column)],
    })
  }

  // What a vouched column is stored as, since a dropped one is seen by its SQL names.
  const vouchedStored = new Set([
    ...vouches,
    ...(current?.columns ?? []).filter((column) => vouches.has(column.name)).flatMap((column) => storedColumnsOf(column)),
  ])
  for (const column of observed.columns) {
    if (column.name === ROW_ID_COLUMN || declared.has(column.name)) continue
    if (column.filled > 0 && !vouchedStored.has(column.name)) {
      refusals.push({
        column: column.name,
        reason: 'DROP_WITH_DATA',
        detail: `The declaration no longer has ${column.name}, and ${rows(column.filled)} in ${table} ${column.filled === 1 ? 'holds' : 'hold'} a value for it. Put the column back, or empty it first if you meant to lose those figures.`,
      })
      continue
    }
    steps.push({
      kind: 'DROP_COLUMN',
      column: column.name,
      sql: [
        ...(column.unique ? [dropUniqueIndexSql(next, column.name)] : []),
        dropColumnSql(next, column.name),
      ],
    })
  }

  // A member table whose column the declaration no longer has as a `links` —
  // gone, or re-declared, which `settleMembers` has already answered.
  for (const [name, count] of Object.entries(members)) {
    if (next.columns.some((column) => column.name === name)) continue
    if (count > 0) {
      refusals.push({
        column: name,
        reason: 'DROP_WITH_DATA',
        detail: `The declaration no longer has ${name}, and ${table} has ${count === 1 ? 'a member' : `${String(count)} members`} listed in it. Put the column back, or clear it first if you meant to lose them.`,
      })
      continue
    }
    steps.push({ kind: 'DROP_COLUMN', column: name, sql: [dropMemberTableSql(next, { name })] })
  }

  // Last, once every other step has left the table holding each column the
  // declaration stores: the copy names them all.
  if (relisted.length > 0) {
    steps.push({ kind: 'REBUILD_TABLE', column: relisted.join(', '), sql: rebuildTableSql(next) })
  }
  settleChecks(next, observed, steps, refusals)
  return { format: next.name, table, steps, refusals }
}

/**
 * One column that is, or was, a member table (D-300): missing is made, unchanged is
 * left, changed is rebuilt when empty and refused when not.
 */
function settleMembers(
  next: Format,
  column: ColumnDeclaration,
  was: ColumnDeclaration | undefined,
  observed: ObservedTable,
  members: Readonly<Record<string, number>>,
  steps: ReconcileStep[],
  refusals: Refusal[],
): void {
  const table = tableNameFor(next.declaration)
  const present = new Map(observed.columns.map((each) => [each.name, each]))
  const change = was === undefined ? undefined : changeBetween(was, column)
  const listed = members[column.name]
  // What the column holds now, whichever shape it is in.
  const held =
    was !== undefined && !isListType(was.type)
      ? storedColumnsOf(was).reduce((total, name) => total + (present.get(name)?.filled ?? 0), 0)
      : (listed ?? 0)

  if (change === undefined) {
    if (isListType(column.type) && listed === undefined) {
      steps.push({ kind: 'ADD_COLUMN', column: column.name, sql: [createMemberTableSql(next, column)] })
    }
    return
  }
  if (held > 0) {
    refusals.push({
      column: column.name,
      reason: change.reason,
      detail: `${change.detail} ${rows(held)} in ${table} ${held === 1 ? 'holds' : 'hold'} a value for it, and what is stored may not still mean what it meant.`,
    })
    return
  }
  const drop =
    was !== undefined && isListType(was.type)
      ? listed === undefined
        ? []
        : [dropMemberTableSql(next, was)]
      : storedColumnsOf(was ?? column)
          .filter((stale) => present.has(stale))
          .flatMap((stale) => [
            ...(present.get(stale)?.unique === true ? [dropUniqueIndexSql(next, stale)] : []),
            dropColumnSql(next, stale),
          ])
  if (drop.length > 0) steps.push({ kind: 'DROP_COLUMN', column: column.name, sql: drop })
  steps.push({
    kind: 'ADD_COLUMN',
    column: column.name,
    sql:
      isListType(column.type)
        ? [createMemberTableSql(next, column)]
        : [...addColumnSql(next, column), ...indexOf(next, column)],
  })
}

/**
 * The renames a caller asked for, as steps, and the table and held declaration as
 * they will be after. Renamed in place, so SQLite rewrites any trigger that reads the
 * column; a unique index is named after its column, so it is remade under the new name.
 */
function renameFirst(
  next: Format,
  current: FormatDeclaration | undefined,
  observed: ObservedTable | undefined,
  renames: ReadonlyMap<string, string>,
  steps: ReconcileStep[],
  refusals: Refusal[],
): { readonly observed: ObservedTable | undefined; readonly current: FormatDeclaration | undefined } {
  if (observed === undefined || current === undefined || renames.size === 0) {
    return { observed, current }
  }
  const table = tableNameFor(next.declaration)
  let seen: ObservedTable = observed
  const moved = new Map<string, string>()
  let renamedMembers = false
  const columns = new Map(current.columns.map((column) => [column.name, column]))

  for (const [to, from] of renames) {
    const was = Format.of(current).column(from)
    if (was === undefined || to === from || !next.columns.some((column) => column.name === to)) continue
    // A list column's members are a table named after it (D-300), so the table is renamed.
    if (isListType(was.type)) {
      const count: number | undefined = seen.members?.[from]
      columns.delete(from)
      columns.set(to, { ...was, name: to })
      steps.push({
        kind: 'RENAME_COLUMN',
        column: to,
        from,
        sql:
          count === undefined
            ? []
            : [
                `ALTER TABLE ${quoteIdentifier(memberTableNameFor(next.declaration, was))} RENAME TO ${quoteIdentifier(memberTableNameFor(next.declaration, { name: to }))}`,
              ],
      })
      if (count !== undefined) {
        const rest = Object.fromEntries(Object.entries(seen.members ?? {}).filter(([name]) => name !== from))
        seen = { ...seen, members: { ...rest, [to]: count } }
      }
      renamedMembers = true
      continue
    }
    const olds = storedColumnsOf(was)
    const news = storedColumnsOf({ ...was, name: to })
    const taken = news.find((name) => seen.columns.some((column) => column.name === name) && !olds.includes(name))
    if (taken !== undefined) {
      refusals.push({
        column: to,
        reason: 'NAME_TAKEN',
        detail: `${table} already has a column called ${taken}, so ${from} cannot take that name. Pick another, or empty and remove the one that has it first.`,
      })
      continue
    }
    const sql: string[] = []
    olds.forEach((old, index) => {
      const now = news[index]
      const found = seen.columns.find((column) => column.name === old)
      if (now === undefined || found === undefined) return
      if (found.unique) sql.push(dropUniqueIndexSql(next, old))
      sql.push(`ALTER TABLE ${quoteIdentifier(table)} RENAME COLUMN ${quoteIdentifier(old)} TO ${quoteIdentifier(now)}`)
      if (found.unique) sql.push(createUniqueIndexSql(next, now))
      moved.set(old, now)
    })
    columns.delete(from)
    columns.set(to, { ...was, name: to })
    steps.push({ kind: 'RENAME_COLUMN', column: to, from, sql })
  }
  if (moved.size === 0) {
    return renamedMembers ? { observed: seen, current: { ...current, columns: [...columns.values()] } } : { observed, current }
  }

  return {
    observed: {
      ...seen,
      columns: seen.columns.map((column) => ({ ...column, name: moved.get(column.name) ?? column.name })),
      sql: undefined,
    },
    current: { ...current, columns: [...columns.values()] },
  }
}

/**
 * The row constraints' triggers (D-259): a dropped one goes, an added one comes unless
 * rows break it (`NOT_HELD`). Drops first and adds last — SQLite will not drop a column
 * a trigger reads — so a plan that drops any column takes every trigger down and back.
 */
function settleChecks(
  next: Format,
  observed: ObservedTable,
  steps: ReconcileStep[],
  refusals: Refusal[],
): void {
  const present = new Set(observed.checks ?? [])
  const declared = new Map((next.declaration.constraints ?? []).map((each) => [constraintKey(each), each]))
  const rebuilding = steps.some(
    (step) => step.kind === 'DROP_COLUMN' || step.kind === 'LOOSEN_COLUMN' || step.kind === 'REBUILD_TABLE',
  )
  const drops: ReconcileStep[] = []
  const adds: ReconcileStep[] = []

  for (const key of present) {
    const kept = declared.get(key)
    if (kept !== undefined && !rebuilding) continue
    drops.push({
      kind: 'DROP_CHECK',
      column: kept === undefined ? key : constraintText(kept),
      sql: dropCheckTriggersSql(next, key),
      ...(kept === undefined ? {} : { kept: true as const }),
    })
  }
  for (const [key, each] of declared) {
    const text = constraintText(each)
    if (!present.has(key)) {
      const broken = observed.unheld?.[key] ?? 0
      if (broken > 0) {
        refusals.push({
          column: each.columns[0] ?? text,
          reason: 'NOT_HELD',
          detail: isTableConstraint(each)
            ? `"${text}" is new, and ${rows(broken)} in ${observed.name} share those values with another row already. Make them different first, or leave the constraint out.`
            : `"${text}" is new, and ${rows(broken)} in ${observed.name} ${broken === 1 ? 'breaks' : 'break'} it already. Correct ${broken === 1 ? 'it' : 'them'} first, or leave the constraint out.`,
        })
        continue
      }
    } else if (!rebuilding) {
      continue
    }
    adds.push({
      kind: 'ADD_CHECK',
      column: text,
      sql: createCheckTriggersSql(next, each),
      ...(present.has(key) ? { kept: true as const } : {}),
    })
  }
  steps.unshift(...drops)
  steps.push(...adds)
}

/**
 * How one column's declaration changed, or nothing — worst first: changes that alter
 * no SQL and only the meaning (target, unit, per) come before the rest.
 */
function changeBetween(
  was: ColumnDeclaration,
  now: ColumnDeclaration,
): { readonly reason: RefusalReason; readonly detail: string } | undefined {
  // A re-pointed link alters no SQL, and every id still resolves — to a
  // different thing (D-224).
  if (was.target !== now.target) {
    return {
      reason: 'TARGET_CHANGED',
      detail: `${now.name} pointed at ${was.target ?? 'nothing'} and now points at ${now.target ?? 'nothing'}.`,
    }
  }
  if (was.unit !== now.unit) {
    return {
      reason: 'UNIT_CHANGED',
      detail: `${now.name} was ${unitWord(was.unit)} and is now ${unitWord(now.unit)}.`,
    }
  }
  // `g` per `ml` made `g` per `l` alters no SQL and is wrong by a thousand (D-225).
  if (was.per !== now.per) {
    return {
      reason: 'UNIT_CHANGED',
      detail: `${now.name} was ${perWord(was)} and is now ${perWord(now)}.`,
    }
  }
  if (was.type !== now.type) {
    return {
      reason: 'TYPE_CHANGED',
      detail: `${now.name} was a ${was.type} and is now a ${now.type}.`,
    }
  }
  // A moved decimal point re-means every figure: `350` at two places is 3.50, at
  // three 0.350 (D-257). Filed as a type change so an empty column is rebuilt —
  // its bounds are compiled onto the stored integer.
  if (was.scale !== now.scale) {
    return {
      reason: 'TYPE_CHANGED',
      detail: `${now.name} kept ${String(was.scale)} places and now keeps ${String(now.scale)}.`,
    }
  }
  if (was.required !== now.required) {
    return {
      reason: 'CONSTRAINT_CHANGED',
      detail: `${now.name} ${now.required ? 'was optional and is now required' : 'was required and is now optional'}.`,
    }
  }
  if (!sameValues(was.values, now.values)) {
    return {
      reason: 'CONSTRAINT_CHANGED',
      detail: `${now.name} allowed ${listed(was.values)} and now allows ${listed(now.values)}.`,
    }
  }
  if (was.minimum !== now.minimum || was.maximum !== now.maximum) {
    return {
      reason: 'CONSTRAINT_CHANGED',
      detail: `${now.name} was bounded ${bound(was)} and is now bounded ${bound(now)}.`,
    }
  }
  return undefined
}

/**
 * Whether the one change to a column is its list — an enum re-listed, a text made an
 * enum or back — perhaps also no longer required. The values held are asked separately.
 */
function onlyRelisted(was: ColumnDeclaration, now: ColumnDeclaration): boolean {
  const listy = (column: ColumnDeclaration): boolean => column.type === 'enum' || column.type === 'text'
  return (
    listy(was) &&
    listy(now) &&
    (was.type === 'enum' || now.type === 'enum') &&
    (now.required ? was.required : true) &&
    changeBetween({ ...was, type: now.type, values: now.values, required: now.required }, now) === undefined
  )
}

/** Whether the one change between two declarations of a column is that it stopped being required. */
function onlyLoosened(was: ColumnDeclaration, now: ColumnDeclaration): boolean {
  return was.required && !now.required && changeBetween({ ...was, required: false }, now) === undefined
}

/**
 * A required column made optional, its values kept: copied into a nullable twin,
 * dropped with its index, and the twin renamed back; a pair moves pair for pair.
 */
function loosenSql(
  next: Format,
  column: ColumnDeclaration,
  present: ReadonlyMap<string, { readonly unique: boolean }>,
): readonly string[] {
  const table = quoteIdentifier(tableNameFor(next.declaration))
  const twin: ColumnDeclaration = { ...column, name: `${column.name}__loosened`, unique: false }
  const olds = storedColumnsOf(column)
  const news = storedColumnsOf(twin)
  return [
    ...addColumnSql(next, twin),
    `UPDATE ${table} SET ${olds.map((old, index) => `${quoteIdentifier(news[index] ?? old)} = ${quoteIdentifier(old)}`).join(', ')}`,
    ...olds.flatMap((old) => [
      ...(present.get(old)?.unique === true ? [dropUniqueIndexSql(next, old)] : []),
      dropColumnSql(next, old),
    ]),
    ...olds.map((old, index) => `ALTER TABLE ${table} RENAME COLUMN ${quoteIdentifier(news[index] ?? old)} TO ${quoteIdentifier(old)}`),
    ...indexOf(next, column),
  ]
}

/**
 * The table made again under a working name, every row copied, the old one dropped
 * with its triggers and indexes, and the new one renamed in. Constraint triggers come
 * back in `settleChecks`; member tables are not touched.
 */
function rebuildTableSql(next: Format): readonly string[] {
  const table = tableNameFor(next.declaration)
  const working = `${table}__rebuilt`
  const named = createTableSql(next).replace(quoteIdentifier(table), quoteIdentifier(working))
  const columns = storedColumnsFor(next).map(quoteIdentifier).join(', ')
  return [
    named,
    `INSERT INTO ${quoteIdentifier(working)} (${columns}) SELECT ${columns} FROM ${quoteIdentifier(table)}`,
    `DROP TABLE ${quoteIdentifier(table)}`,
    `ALTER TABLE ${quoteIdentifier(working)} RENAME TO ${quoteIdentifier(table)}`,
    ...next.columns.flatMap((each) => indexOf(next, each)),
  ]
}

/** The index a column brings with it when it is made, or none. */
function indexOf(format: Format, column: ColumnDeclaration): readonly string[] {
  return column.unique ? [createUniqueIndexSql(format, column.name)] : []
}

/** What storage class one of a declared column's SQL columns should have. */
function storageClassOfStored(column: ColumnDeclaration, stored: string): string {
  return typeOf(column).storage(column, stored)
}

function sameValues(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function unitWord(unit: string | undefined): string {
  return unit === undefined ? 'unitless' : `in ${unit}`
}

/** `g per ml`, or what a column that is no longer a ratio has become. */
function perWord(column: ColumnDeclaration): string {
  if (column.per === undefined) return 'a plain figure'
  return `${column.unit ?? 'something'} per ${column.per}`
}

function listed(values: readonly string[]): string {
  return values.length === 0 ? 'anything' : values.join(', ')
}

function bound(column: ColumnDeclaration): string {
  const low = column.minimum === undefined ? '−∞' : String(column.minimum)
  const high = column.maximum === undefined ? '∞' : String(column.maximum)
  return `${low} to ${high}`
}

function rows(count: number): string {
  return count === 1 ? '1 row' : `${count} rows`
}
