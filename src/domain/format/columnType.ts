/**
 * **One object per column type** (M67 U10, D-667): what each of the eighteen
 * compiles to in its format's table, what it takes from a caller and how it
 * refuses, what a stored cell reads back as, and what an export writes for it.
 *
 * These were a `switch (column.type)` in each of `ddl.ts`, `reconcile.ts`,
 * `row.ts` and `export.ts`, so a new type (`percent`, `time`, `file`) meant an
 * arm in every one. Now it is one entry here, and `COLUMN_TYPE` is a record over
 * the closed list, so a type with no entry is a compile error, as a missing arm
 * was. The declaration stays plain JSON: a column is looked up here by its
 * `type`, never turned into an instance.
 *
 * **What is not here, and why.** How a type is *shown* — the ways a view may draw
 * it, a sheet's default width, a field's control, the plugin's compact line — is
 * presentation, and each surface keys its own record by the same names. What a
 * type is searched as is SQL a repository owns (`searchedText`). What it is in a
 * formula is the formula's (`derived.ts`), and how a document's text is read
 * toward it is intake's (`reading.ts`).
 */

import { fromMajorUnits, money, type CurrencyCode, type Money } from '@/core/money.ts'
import { err, ok, type Result } from '@/core/result.ts'
import { isValidDate, parseISODate, toISODate } from '@/core/time.ts'

import { parseCurrency } from './currency.ts'
import {
  moneyColumnNames,
  quantityColumnNames,
  ROW_ID_COLUMN,
  TABLE_PREFIX,
  type ColumnDeclaration,
  type ColumnType,
} from './declaration.ts'
import { formatDecimal, parseDecimal } from './decimal.ts'
import { elsewhereText, parseElsewhere } from './elsewhere.ts'
import { parseFile } from './file.ts'
import { decimalText, FRACTION_PLACES, plainNumber, scaledNumber, type JsonValue } from './jsonValue.ts'
import { formatStoredPercent, parsePercent, readPercent } from './percent.ts'
import type { ReadValue, StoredRow, StoredValue } from './row.ts'
import { parseTime } from './span.ts'
import { quoteIdentifier, quoteLiteral } from './sqlText.ts'
import { unitNamed, type UnitTable } from './unit.ts'

/** SQLite's storage classes, as the eighteen types use three of them. */
export type StorageClass = 'INTEGER' | 'REAL' | 'TEXT'

/** A caller's value for one column, as the cells it stores, or the sentence refusing it. */
export type Coerced = Result<Record<string, StoredValue>, string>

/** What one column type is. */
export interface ColumnTypeBehaviour {
  /**
   * **What it compiles to**: its column definitions in its format's
   * `CREATE TABLE` — one for most, two for money and a quantity, none for a
   * list, which is a table of its own (`createMemberTableSql`).
   */
  clauses(column: ColumnDeclaration): readonly string[]
  /** The storage class one of its SQL columns should have, by that column's name. */
  storage(column: ColumnDeclaration, stored: string): StorageClass
  /**
   * **What it takes, and how it refuses**: a caller's value as cells. `beside`
   * is its companion key's value — a currency, a unit — ignored by every other
   * type; `units` the document's, for a quantity.
   */
  coerce(column: ColumnDeclaration, offered: unknown, beside: unknown, units: UnitTable): Coerced
  /** What a stored row holds for it, read back — `Money` for money, the figure at its places for a decimal. */
  read(column: ColumnDeclaration, row: StoredRow): ReadValue
  /** What an export writes for it alone, or `undefined` when it is empty. */
  exported(column: ColumnDeclaration, row: StoredRow): JsonValue | undefined
}

/** The behaviour of a column's type. */
export function typeOf(column: Pick<ColumnDeclaration, 'type'>): ColumnTypeBehaviour {
  return COLUMN_TYPE[column.type]
}

// --- the pieces several types share ----------------------------------------

/**
 * A type stored as one SQL column of its own name: its storage class, the
 * `CHECK`s its shape takes, and its bounds as the stored cell compares against
 * them. Each check is `column IS NULL OR …`, so an optional column may be empty
 * and a required one is already refused by `NOT NULL`: written the other way — a
 * check that a `NULL` fails — every optional column would be secretly mandatory.
 */
function oneColumn(
  storage: StorageClass,
  shape: (quoted: string, column: ColumnDeclaration) => readonly string[] = () => [],
  bound: (column: ColumnDeclaration, bound: number) => string = (_, at) => String(at),
): Pick<ColumnTypeBehaviour, 'clauses' | 'storage'> {
  return {
    storage: () => storage,
    clauses: (column) => {
      const quoted = quoteIdentifier(column.name)
      const nullable = `${quoted} IS NULL OR `
      const checks = shape(quoted, column).map((check) => `${nullable}${check}`)
      if (column.minimum !== undefined) checks.push(`${nullable}${quoted} >= ${bound(column, column.minimum)}`)
      if (column.maximum !== undefined) checks.push(`${nullable}${quoted} <= ${bound(column, column.maximum)}`)
      return [
        [quoted, storage, column.required ? 'NOT NULL' : '', ...checks.map((check) => `CHECK (${check})`)]
          .filter((part) => part !== '')
          .join(' '),
      ]
    },
  }
}

/** A type whose value is one cell: a blank offer is empty, or refused when the column is required. */
function filled(coerce: (column: ColumnDeclaration, offered: unknown) => Coerced): ColumnTypeBehaviour['coerce'] {
  return (column, offered) => {
    if (isBlank(offered)) {
      if (column.required) return err(`${column.name} is required and was not given.`)
      return ok({ [column.name]: null })
    }
    return coerce(column, offered)
  }
}

/** The cell as it is stored, when there is one to print. */
function plainRead(column: ColumnDeclaration, row: StoredRow): string | number | undefined {
  const cell = row.cells[column.name]
  return typeof cell === 'string' || typeof cell === 'number' ? cell : undefined
}

/** An empty list is nothing to print, like an empty link (M27 U2, D-300). */
function listRead(column: ColumnDeclaration, row: StoredRow): ReadValue {
  const ids = idsIn(row.cells[column.name])
  return ids.length === 0 ? undefined : ids
}

/** A link, a day, a member, a row elsewhere: their stored text. */
function textExported(column: ColumnDeclaration, row: StoredRow): JsonValue | undefined {
  const cell = row.cells[column.name]
  return typeof cell === 'string' && cell !== '' ? cell : typeof cell === 'number' ? String(cell) : undefined
}

function numberExported(column: ColumnDeclaration, row: StoredRow): JsonValue | undefined {
  const cell = row.cells[column.name]
  return typeof cell === 'number' ? plainNumber(cell) : undefined
}

function listExported(column: ColumnDeclaration, row: StoredRow): JsonValue | undefined {
  const members = idsIn(row.cells[column.name])
  return members.length === 0 ? undefined : members
}

/** The ids a link cell holds — one, several (M27 U2, D-300), or none. */
export function idsIn(cell: StoredValue | undefined): readonly string[] {
  if (typeof cell === 'string') return cell === '' ? [] : [cell]
  if (cell === null || cell === undefined || typeof cell === 'number') return []
  return cell.filter((id) => id !== '')
}

/** `undefined`, `null` and the empty string all mean "nothing was given". */
export function isBlank(offered: unknown): boolean {
  return offered === undefined || offered === null || (typeof offered === 'string' && offered.trim() === '')
}

/** A number, or a string that is exactly one. See the head of `row.ts`. */
function asNumber(offered: unknown): number | undefined {
  if (typeof offered === 'number') return Number.isFinite(offered) ? offered : undefined
  if (typeof offered !== 'string') return undefined
  const trimmed = offered.trim()
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : undefined
}

function asBoolean(offered: unknown): boolean | undefined {
  if (typeof offered === 'boolean') return offered
  if (typeof offered === 'number') {
    if (offered === 1) return true
    if (offered === 0) return false
    return undefined
  }
  if (typeof offered !== 'string') return undefined
  const word = offered.trim().toLowerCase()
  if (['true', 'yes', '1'].includes(word)) return true
  if (['false', 'no', '0'].includes(word)) return false
  return undefined
}

/** What was actually sent, for a message somebody has to act on. */
function describeOffered(offered: unknown): string {
  if (offered === null) return 'null'
  if (Array.isArray(offered)) return 'a list'
  if (typeof offered === 'object') return 'an object'
  if (typeof offered === 'string') return `the text "${offered}"`
  return `${typeof offered} ${String(offered)}`
}

/** An integer or a real: a number, a whole one for an integer, inside its bounds. */
function coerceNumber(column: ColumnDeclaration, offered: unknown): Coerced {
  const value = asNumber(offered)
  if (value === undefined) {
    return err(`${column.name} is a ${column.type}, and was given ${describeOffered(offered)}.`)
  }
  if (column.type === 'integer' && !Number.isInteger(value)) {
    return err(`${column.name} is a whole number, and was given ${String(value)}.`)
  }
  if (column.minimum !== undefined && value < column.minimum) {
    return err(`${column.name} is ${String(value)}, below its minimum of ${String(column.minimum)}.`)
  }
  if (column.maximum !== undefined && value > column.maximum) {
    return err(`${column.name} is ${String(value)}, above its maximum of ${String(column.maximum)}.`)
  }
  return ok({ [column.name]: value })
}

/**
 * `YYYY-MM`, with a month from 01 to 12, or nothing.
 *
 * A date is refused rather than cut down to its month: `2026-09-01` sent to a
 * billing period may be the first day of September or a misread column, and
 * only the sender knows which.
 */
function parseMonth(text: string): string | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(text)
  if (match === null) return undefined
  const month = Number(match[2])
  return month >= 1 && month <= 12 ? text : undefined
}

const INSTANT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})$/

/**
 * A moment, as the one spelling the column stores — UTC, to the millisecond
 * (M24 U6, D-257).
 *
 * **Its offset or its refusal.** `2026-09-23T14:05` is a different moment in
 * Tel Aviv and in London, and a column of instants that guessed would be a
 * column of guesses. Finer than a millisecond is refused rather than cut, for
 * `decimal.ts`'s reason.
 */
function parseInstant(text: string): Result<string, string> {
  const match = INSTANT_PATTERN.exec(text)
  if (match === null) {
    return err(`"${text}" is not a moment. Write it with its offset — 2026-09-23T14:05:00Z, or 2026-09-23T17:05:00+03:00.`)
  }
  const [, year, month, day, hour, minute, second = '0', fraction = ''] = match
  if (!isValidDate(Number(year), Number(month), Number(day))) {
    return err(`"${text}" names a day that does not exist.`)
  }
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) {
    return err(`"${text}" names a time of day that does not exist.`)
  }
  if (fraction.replace(/0+$/, '').length > 3) {
    return err(`"${text}" is finer than a millisecond, which is as fine as a moment is kept.`)
  }
  const at = Date.parse(text)
  if (Number.isNaN(at)) return err(`"${text}" is not a moment.`)
  return ok(new Date(at).toISOString())
}

// --- the eighteen ----------------------------------------------------------

/** A string. A name, a brand, a source. */
const text: ColumnTypeBehaviour = {
  ...oneColumn('TEXT'),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') return err(`${column.name} is text, and was given ${describeOffered(offered)}.`)
    return ok({ [column.name]: offered })
  }),
  read: plainRead,
  exported: textExported,
}

const integer: ColumnTypeBehaviour = {
  ...oneColumn('INTEGER'),
  coerce: filled(coerceNumber),
  read: plainRead,
  exported: numberExported,
}

const real: ColumnTypeBehaviour = {
  ...oneColumn('REAL'),
  coerce: filled(coerceNumber),
  read: plainRead,
  exported: numberExported,
}

/** Date-only, `YYYY-MM-DD`, never an epoch (D-023). */
const date: ColumnTypeBehaviour = {
  // `GLOB` is the only pattern SQLite offers that distinguishes a digit, and it
  // is what `024_holdings` already uses for the same shape.
  ...oneColumn('TEXT', (quoted) => [`${quoted} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`]),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') return err(`${column.name} is a date, and was given ${describeOffered(offered)}.`)
    const parsed = parseISODate(offered)
    if (parsed === undefined) return err(`${column.name} must be a date as YYYY-MM-DD; got "${offered}".`)
    return ok({ [column.name]: toISODate(parsed) })
  }),
  read: plainRead,
  exported: textExported,
}

const boolean: ColumnTypeBehaviour = {
  ...oneColumn('INTEGER', (quoted) => [`${quoted} IN (0, 1)`]),
  coerce: filled((column, offered) => {
    const value = asBoolean(offered)
    if (value === undefined) {
      return err(`${column.name} is true or false, and was given ${describeOffered(offered)}.`)
    }
    return ok({ [column.name]: value ? 1 : 0 })
  }),
  read: (column, row) => {
    const cell = plainRead(column, row)
    return cell === undefined ? undefined : cell === 1
  },
  exported: (column, row) => {
    const cell = row.cells[column.name]
    return typeof cell === 'number' ? cell === 1 : undefined
  },
}

/** One of the values written down with it. */
const enumType: ColumnTypeBehaviour = {
  ...oneColumn('TEXT', (quoted, column) => [`${quoted} IN (${column.values.map(quoteLiteral).join(', ')})`]),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') {
      return err(`${column.name} is one of ${column.values.join(', ')}, and was given ${describeOffered(offered)}.`)
    }
    // Case-insensitively, and stored as the declaration spells it: a model
    // answering `Label` meant `label`, and the `CHECK` would refuse it with
    // nothing in the message to act on.
    const member = column.values.find((value) => value.toLowerCase() === offered.trim().toLowerCase())
    if (member === undefined) {
      return err(`${column.name} must be one of ${column.values.join(', ')}; got "${offered}".`)
    }
    return ok({ [column.name]: member })
  }),
  read: plainRead,
  exported: textExported,
}

/** Minor units beside a currency code: two columns, and no float in the money path, ever. */
const moneyType: ColumnTypeBehaviour = {
  clauses: (column) => {
    const names = moneyColumnNames(column)
    const nullability = column.required ? ' NOT NULL' : ''
    return [
      // Minor units as an integer. The app's oldest rule, kept in a table the
      // user declared: no floating point in the money path, ever.
      `${quoteIdentifier(names.minor)} INTEGER${nullability}`,
      `${quoteIdentifier(names.currency)} TEXT${nullability} CHECK (${quoteIdentifier(names.currency)} IS NULL OR ${quoteIdentifier(names.currency)} GLOB '[A-Z][A-Z][A-Z]')`,
    ]
  },
  storage: (_, stored) => (stored.endsWith('_minor') ? 'INTEGER' : 'TEXT'),
  coerce: (column, offered, currency) => {
    const names = moneyColumnNames(column)
    if (isBlank(offered) && isBlank(currency)) {
      if (column.required) return err(`${column.name} is required and was not given.`)
      return ok({ [names.minor]: null, [names.currency]: null })
    }
    const amount = asNumber(offered)
    if (amount === undefined) {
      return err(
        `${column.name} is money: give the amount in major units as a number — ` +
          `${column.name}: 12.90 — and its currency as ${names.currency}.`,
      )
    }
    // The code, from the picker or typed (M29 F3, D-344); a sign such as `$` is
    // refused by naming the codes it could be.
    const parsed = typeof currency === 'string' && !isBlank(currency) ? parseCurrency(currency) : undefined
    if (parsed === undefined || !parsed.ok) {
      return err(
        `${column.name} needs ${names.currency} as a three-letter code such as ILS. ` +
          (parsed?.error.includes('the sign of') === true ? `${parsed.error} ` : '') +
          'A currency is stored per row because one thing bought here and one bought abroad ' +
          'are two rows of one format.',
      )
    }
    const code: CurrencyCode = parsed.value
    // The one float boundary on this path, called once, at the edge, on a number
    // that came from outside — which is exactly what `fromMajorUnits` documents
    // itself as being for.
    const value: Money = fromMajorUnits(amount, code)
    return ok({ [names.minor]: value.minor, [names.currency]: code })
  },
  read: (column, row) => {
    const names = moneyColumnNames(column)
    const minor = row.cells[names.minor]
    const currency = row.cells[names.currency]
    if (typeof minor !== 'number' || typeof currency !== 'string') return undefined
    return money(minor, currency)
  },
  exported: (column, row) => {
    const value = moneyType.read(column, row)
    return value !== undefined && typeof value === 'object' && 'minor' in value ? decimalText(value.minor, value.currency) : undefined
  },
}

/**
 * The id of a row of another format. Its `REFERENCES` is documentation rather
 * than enforcement — see the head of `ddl.ts` — and what holds it is `row.ts`.
 */
const link: ColumnTypeBehaviour = {
  clauses: (column) => {
    // The target is a declaration name and the table is that name prefixed,
    // which is the one place that has to know the two differ.
    const target = column.target ?? ''
    return [
      [
        quoteIdentifier(column.name),
        'TEXT',
        column.required ? 'NOT NULL' : '',
        `REFERENCES ${quoteIdentifier(`${TABLE_PREFIX}${target}`)} (${quoteIdentifier(ROW_ID_COLUMN)})`,
      ]
        .filter((part) => part !== '')
        .join(' '),
    ]
  },
  storage: () => 'TEXT',
  coerce: filled((column, offered) => {
    // **A string and nothing else** (U4b, D-224). Whether it is a row's id,
    // or a row's name under a unique naming column (M24 U5, D-256), is a
    // question about the *document*, and this file has none — `linksByName`
    // swaps a name for its id and `missingTargets` refuses what is left, and
    // the repository runs both before a write. Two refusals rather than one
    // because they are two mistakes: a link given a number is a caller that
    // misunderstood the column, and one that names nothing misread a listing.
    if (typeof offered !== 'string') {
      return err(
        `${column.name} points at a row of ${column.target ?? 'another format'}, so it takes that row's id or name, and was given ${describeOffered(offered)}.`,
      )
    }
    const id = offered.trim()
    if (id === '') return err(`${column.name} was given an id with nothing in it.`)
    return ok({ [column.name]: id })
  }),
  read: plainRead,
  exported: textExported,
}

/**
 * A figure and the unit it is in, as two cells (U4c, D-225). **The figure keeps
 * the declared name and the unit sits beside it**: money renames its figure to
 * `_minor` because minor units are not what the declaration called for; a
 * quantity's amount is the amount.
 */
const quantity: ColumnTypeBehaviour = {
  clauses: (column) => {
    const names = quantityColumnNames(column)
    const nullability = column.required ? ' NOT NULL' : ''
    return [
      `${quoteIdentifier(names.amount)} REAL${nullability}`,
      // **Not an `IN (…)` of the units this document knows**, and the reason is
      // the reason those units are rows at all (D-223): the list is closed at
      // the moment it is used rather than at the moment the table was made, and
      // a `CHECK` naming today's symbols would refuse a unit somebody adds
      // tomorrow, in a table nothing would then reconcile. What holds here is
      // that the cell is a symbol at all; that it is a symbol this document
      // knows is `coerce` below, which can name the column and list the alternatives.
      `${quoteIdentifier(names.unit)} TEXT${nullability} CHECK (${quoteIdentifier(names.unit)} IS NULL OR ${quoteIdentifier(names.unit)} <> '')`,
    ]
  },
  // The opposite arrangement to money's, and the reason this is its own line.
  storage: (column, stored) => (stored === column.name ? 'REAL' : 'TEXT'),
  /**
   * **The symbol is checked against the document here**, which is the one thing
   * the `CHECK` deliberately does not do. `g` and `G` are not the same unit and
   * no case is forgiven: `mg` and `Mg` are a thousandfold apart (D-217).
   */
  coerce: (column, offered, beside, units) => {
    const names = quantityColumnNames(column)
    if (isBlank(offered) && isBlank(beside)) {
      if (column.required) return err(`${column.name} is required and was not given.`)
      return ok({ [names.amount]: null, [names.unit]: null })
    }
    const amount = asNumber(offered)
    if (amount === undefined) {
      return err(
        `${column.name} is a quantity: give the figure as a number — ${column.name}: 150 — ` +
          `and what it is in as ${names.unit}.`,
      )
    }
    if (typeof beside !== 'string' || beside.trim() === '') {
      return err(
        `${column.name} needs ${names.unit} as well — a quantity is a figure and what it is in, ` +
          'and the two are stored together because one row of a format is in grams and the next ' +
          'is in millilitres.',
      )
    }
    const symbol = beside.trim()
    if (unitNamed(units, symbol) === undefined) {
      const known = units.map((each) => each.symbol)
      return err(
        `${column.name} is in ${symbol}, which is not a unit this document knows. ` +
          (known.length === 0
            ? 'This document knows none at all; add one, saying what it measures.'
            : `It knows ${known.slice(0, 12).join(', ')}${known.length > 12 ? ' and others' : ''}. ` +
              'A symbol is read exactly as written — mg and Mg are a thousand apart.'),
      )
    }
    return ok({ [names.amount]: amount, [names.unit]: symbol })
  },
  read: (column, row) => {
    // **Both cells or nothing** (U4c, D-225). Half a quantity is a figure whose
    // unit is missing, and a caller handed the figure alone would print it
    // beside whatever unit it assumed — the factor-of-a-thousand this type
    // exists to prevent.
    const names = quantityColumnNames(column)
    const amount = row.cells[names.amount]
    const unit = row.cells[names.unit]
    if (typeof amount !== 'number' || typeof unit !== 'string' || unit === '') return undefined
    return { amount, unit }
  },
  exported: (column, row) => {
    const value = quantity.read(column, row)
    return value !== undefined && typeof value === 'object' && 'amount' in value ? String(value.amount) : undefined
  },
}

/**
 * The integer the ledger's `_micro` columns always were (M24 U6, D-257): the
 * figure times ten to its scale, so its bounds compare as that integer too.
 */
const decimal: ColumnTypeBehaviour = {
  ...oneColumn('INTEGER', undefined, (column, at) => {
    if (column.scale === undefined) return String(at)
    const scaled = parseDecimal(String(at), column.scale)
    return scaled.ok ? String(scaled.value) : String(at)
  }),
  coerce: filled((column, offered) => {
    // As text or as a number, and never through a float on the way in: the
    // digits are split at the point by `decimal.ts` (M24 U6, D-257).
    if (typeof offered !== 'string' && typeof offered !== 'number') {
      return err(`${column.name} is a decimal, and was given ${describeOffered(offered)}.`)
    }
    const scale = column.scale ?? 0
    const scaled = parseDecimal(offered, scale)
    if (!scaled.ok) return err(`${column.name}: ${scaled.error}`)
    const figure = formatDecimal(scaled.value, scale)
    for (const [word, bound, outside] of [
      ['below its minimum', column.minimum, (at: number) => scaled.value < at],
      ['above its maximum', column.maximum, (at: number) => scaled.value > at],
    ] as const) {
      if (bound === undefined) continue
      const at = parseDecimal(String(bound), scale)
      if (at.ok && outside(at.value)) return err(`${column.name} is ${figure}, ${word} of ${String(bound)}.`)
    }
    return ok({ [column.name]: scaled.value })
  }),
  // **Out as the figure, at the column's places** — `3.500000` rather than the
  // `3500000` the table holds, and a string, so nothing downstream turns it back
  // into a float to print it.
  read: (column, row) => {
    const cell = plainRead(column, row)
    return typeof cell === 'number' ? formatDecimal(cell, column.scale ?? 0) : cell
  },
  exported: (column, row) => {
    const cell = row.cells[column.name]
    return typeof cell === 'number' ? scaledNumber(cell, column.scale ?? 0) : undefined
  },
}

/** `YYYY-MM` (M24 U6, D-257): the period a salary is paid for. */
const month: ColumnTypeBehaviour = {
  // The GLOB holds the shape and the first digit of the month; `coerce` refuses
  // a thirteenth month with the column named.
  ...oneColumn('TEXT', (quoted) => [`${quoted} GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'`]),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') return err(`${column.name} is a month, and was given ${describeOffered(offered)}.`)
    const parsed = parseMonth(offered.trim())
    if (parsed === undefined) return err(`${column.name} must be a month as YYYY-MM; got "${offered}".`)
    return ok({ [column.name]: parsed })
  }),
  read: plainRead,
  exported: textExported,
}

/** A moment, in UTC to the millisecond — which is what makes it sort by time as text. */
const instant: ColumnTypeBehaviour = {
  ...oneColumn('TEXT', (quoted) => [
    `${quoted} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'`,
  ]),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') {
      return err(`${column.name} is a moment, written as 2026-09-23T14:05:00Z, and was given ${describeOffered(offered)}.`)
    }
    const parsed = parseInstant(offered.trim())
    if (!parsed.ok) return err(`${column.name}: ${parsed.error}`)
    return ok({ [column.name]: parsed.value })
  }),
  read: plainRead,
  exported: textExported,
}

/**
 * Several rows of another format, in order (M27 U2, D-300) — a table of its own
 * and no column of this one. **Never a string split on a separator**: a name may
 * hold a comma, and the list is the caller's to say. The same row named twice
 * is refused rather than kept once, because a caller who sent it twice meant
 * something.
 */
const links: ColumnTypeBehaviour = {
  clauses: () => [],
  storage: () => 'TEXT',
  coerce: (column, offered) => {
    if (isBlank(offered)) return ok({ [column.name]: [] })
    const listed: readonly unknown[] = Array.isArray(offered) ? offered : [offered]
    const ids: string[] = []
    for (const each of listed) {
      if (typeof each !== 'string') {
        return err(
          `${column.name} names rows of ${column.target ?? 'another format'}, so it takes a list of their ids or names, and was given ${describeOffered(each)} in it.`,
        )
      }
      const id = each.trim()
      if (id === '') return err(`${column.name} was given an id with nothing in it.`)
      if (ids.includes(id)) return err(`${column.name} names ${id} twice. A row is in the list once.`)
      ids.push(id)
    }
    return ok({ [column.name]: ids })
  },
  read: listRead,
  exported: listExported,
}

/**
 * Millionths of the whole (M29 U3, D-333), taken as a person types it — `87`,
 * `"87%"` or `0.87` are all 87% (M29 F3, D-344) — without a float on the way in.
 * A bound is the percent figure, always.
 */
const percent: ColumnTypeBehaviour = {
  ...oneColumn('INTEGER', undefined, (_, at) => {
    const stored = parsePercent(String(at))
    return stored.ok ? String(stored.value) : String(at)
  }),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string' && typeof offered !== 'number') {
      return err(`${column.name} is a percent, and was given ${describeOffered(offered)}.`)
    }
    const stored = readPercent(offered)
    if (!stored.ok) return err(`${column.name}: ${stored.error}`)
    for (const [word, bound, outside] of [
      ['below its minimum', column.minimum, (at: number) => stored.value < at],
      ['above its maximum', column.maximum, (at: number) => stored.value > at],
    ] as const) {
      if (bound === undefined) continue
      const at = parsePercent(String(bound))
      if (at.ok && outside(at.value)) {
        return err(`${column.name} is ${formatStoredPercent(stored.value)}, ${word} of ${String(bound)}%.`)
      }
    }
    return ok({ [column.name]: stored.value })
  }),
  // `12.5%`, for a decimal's reason.
  read: (column, row) => {
    const cell = plainRead(column, row)
    return typeof cell === 'number' ? formatStoredPercent(cell) : cell
  },
  exported: (column, row) => {
    const cell = row.cells[column.name]
    return typeof cell === 'number' ? scaledNumber(cell, FRACTION_PLACES) : undefined
  },
}

/** `HH:MM` in twenty-four hours (M29 U4, D-335). */
const time: ColumnTypeBehaviour = {
  // The GLOB holds the shape and the comparison the hour, so `24:00` and
  // `25:61` never reach a row.
  ...oneColumn('TEXT', (quoted) => [`(${quoted} GLOB '[0-2][0-9]:[0-5][0-9]' AND ${quoted} <= '23:59')`]),
  coerce: filled((column, offered) => {
    // Typed plainly — `9`, `9:30`, `21:00`, `9pm`. A number is refused rather
    // than read as an hour or as a fraction of a day: both are guesses.
    if (typeof offered !== 'string') {
      return err(`${column.name} is a time of day, written as "09:30", and was given ${describeOffered(offered)}.`)
    }
    const parsed = parseTime(offered)
    if (!parsed.ok) return err(`${column.name}: ${parsed.error}`)
    return ok({ [column.name]: parsed.value })
  }),
  read: plainRead,
  exported: textExported,
}

/**
 * Several members of its list (M34 U5, D-398), a table of its own whose `CHECK`
 * is on the member table. Each matched case-insensitively and stored as the
 * declaration spells it; **one outside the list is refused by name**.
 */
const enums: ColumnTypeBehaviour = {
  clauses: () => [],
  storage: () => 'TEXT',
  coerce: (column, offered) => {
    if (isBlank(offered)) return ok({ [column.name]: [] })
    const listed: readonly unknown[] = Array.isArray(offered) ? offered : [offered]
    const members: string[] = []
    for (const each of listed) {
      if (typeof each !== 'string') {
        return err(
          `${column.name} is any of ${column.values.join(', ')}, so it takes a list of them, and was given ${describeOffered(each)} in it.`,
        )
      }
      const written = each.trim()
      if (written === '') return err(`${column.name} was given a member with nothing in it.`)
      const member = column.values.find((value) => value.toLowerCase() === written.toLowerCase())
      if (member === undefined) {
        return err(`${column.name} has no "${written}" on its list; it is any of ${column.values.join(', ')}.`)
      }
      if (members.includes(member)) return err(`${column.name} names ${member} twice. A member is in the list once.`)
      members.push(member)
    }
    return ok({ [column.name]: members })
  },
  read: listRead,
  exported: listExported,
}

/**
 * A row in another document, `<path>.emd <name>` (M47 U4, D-461). **The shape,
 * never the reach**: whether the other file is there is a read's question, and a
 * row in a document that is not there is still written.
 */
const elsewhere: ColumnTypeBehaviour = {
  ...oneColumn('TEXT', (quoted) => [`lower(${quoted}) GLOB '*.emd ?*'`]),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') {
      return err(
        `${column.name} is a row in another document, written F:/projects/site/site.emd S1 U5, and was given ${describeOffered(offered)}.`,
      )
    }
    const parsed = parseElsewhere(offered)
    if (!parsed.ok) return err(`${column.name}: ${parsed.error}`)
    return ok({ [column.name]: elsewhereText(parsed.value) })
  }),
  read: plainRead,
  exported: textExported,
}

/**
 * A file on this computer (M37 U6): **where, never whether** — a file that has
 * gone reads *missing* and never stops a write. Not empty, and nothing more.
 */
const file: ColumnTypeBehaviour = {
  ...oneColumn('TEXT', (quoted) => [`length(trim(${quoted})) > 0`]),
  coerce: filled((column, offered) => {
    if (typeof offered !== 'string') {
      return err(`${column.name} is a file — a path on this computer — and was given ${describeOffered(offered)}.`)
    }
    const parsed = parseFile(offered)
    if (!parsed.ok) return err(`${column.name}: ${parsed.error}`)
    return ok({ [column.name]: parsed.value })
  }),
  read: plainRead,
  exported: textExported,
}

/** Every column type, by the name a declaration gives it. A type with no entry does not compile. */
export const COLUMN_TYPE: { readonly [Type in ColumnType]: ColumnTypeBehaviour } = {
  text,
  integer,
  real,
  date,
  boolean,
  enum: enumType,
  money: moneyType,
  link,
  quantity,
  decimal,
  month,
  instant,
  links,
  percent,
  time,
  enums,
  elsewhere,
  file,
}
