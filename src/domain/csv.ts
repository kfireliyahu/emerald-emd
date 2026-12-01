/**
 * CSV for a spreadsheet a person will open: RFC 4180 quoting, CRLF, and
 * formula neutralizing (`neutralize`). Rows to a string only; the byte-order
 * mark Excel needs for Hebrew is added in src/data/export/download.ts.
 */

/** Fields needing quotes: the separator, a quote, a newline, or edge whitespace. */
const MUST_QUOTE = /[",\r\n]|^\s|\s$/

/** What starts a formula. Excel skips leading whitespace first, so `\t=A1` is one too. */
const FORMULA_LEAD = /^[=+\-@\t\r]/

/** What we are willing to let start with `-` because it is genuinely a number. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/

/**
 * Stop a cell from being executed: merchant text came from a statement file and
 * is not to be obeyed (D-114). An apostrophe prefix, only on what could be a
 * formula and is not a plain number — `-421.05` must stay summable.
 */
export function neutralize(value: string): string {
  if (!FORMULA_LEAD.test(value)) return value
  if (PLAIN_NUMBER.test(value)) return value
  return `'${value}`
}

/** One field, guarded and quoted as needed. */
export function csvField(value: string): string {
  const guarded = neutralize(value)
  return MUST_QUOTE.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded
}

/** Rows to a CSV document, the header being a row like any other. CRLF, as RFC 4180 and Excel want. */
export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(csvField).join(',')).join('\r\n')
}
