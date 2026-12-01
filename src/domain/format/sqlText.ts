/**
 * **SQLite's quoting**, below everything that writes SQL text (M67 U10): the
 * DDL, the column types (`columnType.ts`) and the repositories all quote here,
 * so none of them has to import another to name a column.
 */

/** SQLite identifier quoting. Doubling the quote is the whole of the escape. */
export function quoteIdentifier(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

/** SQLite string-literal quoting, for an enum member. */
export function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}
