/**
 * **When each format last changed** (D-462): `format.updated_at`, set whenever a row
 * of it (or of a `links`/`enums` member table) is added, changed or removed.
 *
 * Set by SQLite `AFTER` triggers, never by callers — half the ledger's writes are raw
 * SQL. The triggers name no column; a rebuilt table loses them, so they are put back
 * after every reconcile and adopt and on every plugin open. Named
 * `<table>__changed__<event>`, which no constraint trigger or member table can be.
 */

import { quoteIdentifier, quoteLiteral } from './sqlText.ts'
import { isListType, memberTableNameFor, tableNameFor } from './declaration.ts'
import { Format } from './format.ts'

const EVENTS = ['insert', 'update', 'delete'] as const

/** What marks a format's change triggers, after the table's name. */
const CHANGED_TRIGGER_MARKER = '__changed__'

/** Now in epoch milliseconds, by SQLite's own clock — the unit `format.updated_at` is in. */
const NOW_MS_SQL = "CAST(ROUND((julianday('now') - 2440587.5) * 86400000) AS INTEGER)"

/** One trigger: its name, the table it is on, and the statement that makes it. */
interface ChangeTrigger {
  readonly name: string
  readonly table: string
  readonly sql: string
}

/** Every table a format's rows live in: its own, and one per `links` or `enums` column. */
function tablesOf(format: Format): readonly string[] {
  return [
    tableNameFor(format.declaration),
    ...format.columns.filter((column) => isListType(column.type)).map((column) => memberTableNameFor(format.declaration, column)),
  ]
}

/** The triggers that keep the format's mark — three per table its rows live in. */
export function changeTriggersFor(format: Format): readonly ChangeTrigger[] {
  return tablesOf(format).flatMap((table) =>
    EVENTS.map((event) => {
      const name = `${table}${CHANGED_TRIGGER_MARKER}${event}`
      return {
        name,
        table,
        sql:
          `CREATE TRIGGER ${quoteIdentifier(name)} AFTER ${event.toUpperCase()} ON ${quoteIdentifier(table)} ` +
          `FOR EACH ROW BEGIN UPDATE format SET updated_at = ${NOW_MS_SQL} ` +
          `WHERE name = ${quoteLiteral(format.name)}; END`,
      }
    }),
  )
}

/** Whether a trigger's name is one of the marks' — so a stale one can be found and dropped. */
export function isChangeTrigger(name: string): boolean {
  return /__changed__(insert|update|delete)$/.test(name)
}
