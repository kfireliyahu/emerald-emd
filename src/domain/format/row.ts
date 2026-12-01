/**
 * A row of a declared format: what a caller offers, and what the table stores (D-217).
 *
 * Values are checked here even though the table's `CHECK`s hold too: a fired `CHECK`
 * names no column, and its reader is a model about to try again.
 * Forgiving at the edge, strict underneath: a coercion may never change which value
 * was meant — `"4"` is four and `Label` is `label`; anything else is refused, naming the column.
 */

import type { Money } from '@/core/money.ts'
import { err, ok, type Result } from '@/core/result.ts'

import { COLUMN_TYPE, idsIn, isBlank, typeOf } from './columnType.ts'
import { constraintHolds, constraintText } from './constraint.ts'
import { figureColumnOf } from './ddl.ts'
import { rulePatternProblems } from './rule.ts'
import { decimalValue } from './decimal.ts'
import { PERCENT_DENOMINATOR, percentValue } from './percent.ts'
import { isPointType, pointOrdinal, type Point } from './span.ts'
import {
  isLinkType,
  moneyColumnNames,
  quantityColumnNames,
  ROW_ID_COLUMN,
  storedColumnsOf,
  type ColumnDeclaration,
  type FormatDeclaration,
} from './declaration.ts'
import {
  evaluateIdentity,
  type Fraction,
  type IdentityDeclaration,
  type IdentityInputs,
  type Verdict,
} from './identity.ts'
import { SEEDED_UNITS, type Quantity, type UnitTable } from './unit.ts'
import { Format } from './format.ts'

/**
 * What one SQL cell of a declared table holds — or, for a `links` column, the
 * ids of its members in order, which are rows of a table of their own and come
 * back beside the row's cells under the column's name (D-300).
 */
export type StoredValue = string | number | null | readonly string[]

/** A row as the table has it: its identity, and a cell per stored column. */
export interface StoredRow {
  readonly id: string
  readonly cells: Readonly<Record<string, StoredValue>>
}

/**
 * What a declared column holds, read back out. `money`'s two cells come back as one
 * `Money`, so nothing downstream ever holds an amount as a float.
 */
export type ReadValue = string | number | boolean | Money | Quantity | readonly string[] | undefined

/** A cell as one value — a list is none, since a constraint reads one figure. */
function scalarOf(cell: StoredValue | undefined): string | number | null {
  return typeof cell === 'string' || typeof cell === 'number' ? cell : null
}

/** Whether a value read back is a `links` column's list (D-300). */
export function isList(value: ReadValue | StoredValue): value is readonly string[] {
  return Array.isArray(value)
}

/**
 * **A row may not name itself** through a link into its own format (D-303): a unit
 * blocked by itself is never ready. Empty when nothing does. `id` is the row's own —
 * an edit's, or the id a batch drew for a new row (D-256).
 */
export function selfLinks(
  declaration: { readonly name: string; readonly columns: readonly ColumnDeclaration[] },
  id: string,
  cells: Readonly<Record<string, StoredValue>>,
): readonly string[] {
  return declaration.columns
    .filter(
      (column) =>
        isLinkType(column.type) &&
        column.target === declaration.name &&
        idsIn(cells[column.name]).includes(id),
    )
    .map(
      (column) =>
        `${column.name} names this row itself. A row of ${declaration.name} can name other rows through it, never its own.`,
    )
}

/**
 * The key a caller uses to say what currency a `money` column is in — the stored
 * column's own name, so `price` (major units) is offered beside `price_currency`.
 */
export function currencyKeyOf(column: Pick<ColumnDeclaration, 'name'>): string {
  return moneyColumnNames(column).currency
}

/**
 * The key a caller uses to say what a `quantity` column's figure is in (D-225), as
 * for a currency: an `amount` of 150 beside an `amount_unit` of `g`.
 */
export function unitKeyOf(column: Pick<ColumnDeclaration, 'name'>): string {
  return quantityColumnNames(column).unit
}

/** The companion key a column has, for the two types that store as two columns. */
export function companionKeyOf(column: ColumnDeclaration): string | undefined {
  if (column.type === 'money') return currencyKeyOf(column)
  if (column.type === 'quantity') return unitKeyOf(column)
  return undefined
}

/**
 * Every key a caller may use for this declaration — the one list a tool's schema
 * and its refusals are both built from.
 */
export function offeredKeysOf(format: Format): readonly string[] {
  return format.columns.flatMap((column) => {
    const companion = companionKeyOf(column)
    return companion === undefined ? [column.name] : [column.name, companion]
  })
}

/**
 * One declared column's worth of a caller's row, as cells. `beside` is what was sent
 * for its companion key — a currency for `money`, a unit for `quantity`.
 */
export function coerceValue(
  column: ColumnDeclaration,
  offered: unknown,
  beside: unknown,
  units: UnitTable = SEEDED_UNITS,
): Result<Record<string, StoredValue>, string> {
  return typeOf(column).coerce(column, offered, beside, units)
}

/**
 * A whole row, checked against the declaration before anything is written. An unknown
 * key is refused, never dropped: whoever sent `protein` for `protein_g` believes the
 * figure was written (D-138).
 */
export function coerceRow(
  format: Format,
  offered: Readonly<Record<string, unknown>>,
  units: UnitTable = SEEDED_UNITS,
): Result<Record<string, StoredValue>, string> {
  const known = new Set(offeredKeysOf(format))
  const unknownKey = firstUnknownKey(Object.keys(offered), known, format.declaration)
  if (unknownKey !== undefined) return err(unknownKey)

  const cells: Record<string, StoredValue> = {}
  for (const column of format.columns) {
    const coerced = coerceOffered(column, offered, units)
    if (!coerced.ok) return coerced
    Object.assign(cells, coerced.value)
  }
  return ok(cells)
}

/**
 * Everything `coerceRow` would refuse in a row, every column at once (D-545). An
 * unknown key names no column and is said alone. Empty when `coerceRow` would accept.
 */
export function coerceProblems(
  format: Format,
  offered: Readonly<Record<string, unknown>>,
  units: UnitTable = SEEDED_UNITS,
): readonly { readonly column: string | undefined; readonly reason: string }[] {
  const unknownKey = firstUnknownKey(Object.keys(offered), new Set(offeredKeysOf(format)), format.declaration)
  if (unknownKey !== undefined) return [{ column: undefined, reason: unknownKey }]
  const problems: { column: string | undefined; reason: string }[] = []
  for (const column of format.columns) {
    const coerced = coerceOffered(column, offered, units)
    if (!coerced.ok) problems.push({ column: column.name, reason: coerced.error })
  }
  return problems
}

/**
 * The cells a *partial* row touches — an edit, where a column nobody named is left
 * as it was. Emptying a required column is still refused, by `coerceValue`.
 */
export function coerceEdit(
  format: Format,
  offered: Readonly<Record<string, unknown>>,
  units: UnitTable = SEEDED_UNITS,
): Result<Record<string, StoredValue>, string> {
  const known = new Set(offeredKeysOf(format))
  const named = Object.keys(offered)
  if (named.length === 0) return err('This edit names no columns, so there is nothing to change.')
  const unknownKey = firstUnknownKey(named, known, format.declaration)
  if (unknownKey !== undefined) return err(unknownKey)

  const cells: Record<string, StoredValue> = {}
  for (const column of format.columns) {
    const companion = companionKeyOf(column)
    const mentioned =
      Object.hasOwn(offered, column.name) ||
      (companion !== undefined && Object.hasOwn(offered, companion))
    if (!mentioned) continue

    const coerced = coerceOffered(column, offered, units)
    if (!coerced.ok) return coerced
    Object.assign(cells, coerced.value)
  }
  return ok(cells)
}

/** One column of an offered row, its companion cell beside it — what every row reader here coerces. */
function coerceOffered(column: ColumnDeclaration, offered: Readonly<Record<string, unknown>>, units: Parameters<typeof coerceValue>[3]) {
  const companion = companionKeyOf(column)
  return coerceValue(column, offered[column.name], companion === undefined ? undefined : offered[companion], units)
}

/** What a stored row holds for one declared column, as something to print. */
export function readValue(column: ColumnDeclaration, row: StoredRow): ReadValue {
  return typeOf(column).read(column, row)
}

/**
 * The stored cell a `match` filter compares against. Money is refused by name, never
 * ignored: its cell is minor units, and a filter would have to name a currency.
 */
export function coerceMatch(
  column: ColumnDeclaration,
  offered: unknown,
): Result<StoredValue, string> {
  if (column.type === 'money') {
    return err(`${column.name} is money, and an amount is not something to match a row by — hold it to a range in one currency: \`10..50 ILS\`, \`10.. ILS\`, \`..50 ILS\`.`)
  }
  if (column.type === 'quantity') {
    // A bare 150 would quietly match the row measured in millilitres.
    return err(
      `${column.name} is a quantity, and a figure without the unit it is in is not something to match a row by — hold it to a range in one unit: \`100..500 g\`.`,
    )
  }
  if (isBlank(offered)) return ok(null)
  // A list matches a row that holds the one row named (D-300).
  if (column.type === 'links' && typeof offered !== 'string') {
    return err(`${column.name} is a list, so a match names one row it should hold, by id or name.`)
  }
  // And several of a list, a row that holds the one member named (D-398).
  if (column.type === 'enums') {
    if (typeof offered !== 'string') {
      return err(`${column.name} is a list, so a match names one member it should hold — one of ${column.values.join(', ')}.`)
    }
    const coerced = COLUMN_TYPE.enums.coerce(column, offered, undefined, SEEDED_UNITS)
    if (!coerced.ok) return coerced
    const [member] = idsIn(coerced.value[column.name])
    return ok(member ?? null)
  }
  const coerced = coerceValue(column, offered, undefined)
  if (!coerced.ok) return coerced
  return ok(coerced.value[column.name] ?? null)
}

function firstUnknownKey(
  keys: readonly string[],
  known: ReadonlySet<string>,
  declaration: FormatDeclaration,
): string | undefined {
  for (const key of keys) {
    if (key === ROW_ID_COLUMN) {
      return `${ROW_ID_COLUMN} is the identity this document gives a row, not something to set.`
    }
    if (!known.has(key)) {
      return `${declaration.name} has no ${key}. It has ${[...known].join(', ')}.`
    }
  }
  return undefined
}

/**
 * The links in a row that name a row that is not there, each a refusal naming the
 * column and the id (D-224). The caller supplies the looking-up; kept apart from
 * `coerceValue`, which proves a value's shape and nothing else (D-138).
 */
export function missingTargets(
  declaration: Format,
  cells: Readonly<Record<string, StoredValue>>,
  exists: (format: string, id: string) => boolean,
  namedBy: (format: string) => NamingColumn | undefined = () => undefined,
  /** The rows a name is held by, and the parent it was looked for within. */
  heldBy: (format: string, name: string) => NameHolders = () => ({ holders: [], within: undefined }),
): readonly string[] {
  const problems: string[] = []
  for (const column of declaration.columns) {
    if (!isLinkType(column.type) || column.target === undefined) continue
    for (const id of idsIn(cells[column.name])) {
      if (!exists(column.target, id)) {
        const naming = namedBy(column.target)
        const held = naming === undefined ? undefined : heldBy(column.target, id)
        problems.push(
          `${column.name} points at ${column.target} "${id}". ${
            held !== undefined && held.holders.length > 1
              ? heldByMany(column.target, naming?.name ?? 'name', held)
              : held?.within !== undefined
                ? `${column.target} has no row with that id, and none of ${held.within.label} with that ${naming?.name ?? 'name'}. \`format_rows\` on ${column.target} lists what it does have.`
                : notFound(column.target, naming)
          }`,
        )
      }
    }
  }
  return problems
}

/** Who holds a name, and the parent it was looked for within, if one. */
interface NameHolders {
  readonly holders: readonly string[]
  readonly within: { readonly column: string; readonly label: string } | undefined
}

function heldByMany(target: string, naming: string, held: NameHolders): string {
  const some = held.holders.length > 5 ? 'More than five' : String(held.holders.length)
  const where = held.within === undefined ? '' : ` of ${held.within.label}`
  return (
    `${some} ${target} rows${where} have that ${naming}: ${held.holders.slice(0, 5).join(', ')}. ` +
    `They are told apart by one more column — {"${naming}": "…", "<column>": "…"} — or by the id.`
  )
}

/**
 * The row constraints this row breaks, one sentence each (D-259). `cells` is the whole
 * row as it would be stored — for an edit, the edit laid over the row — and the logic is
 * the reconciler's triggers', so a dry run refuses exactly what the write would.
 */
export function brokenConstraints(
  format: Format,
  cells: Readonly<Record<string, StoredValue>>,
): readonly string[] {
  return [
    ...(format.declaration.constraints ?? [])
      .filter(
        (each) => !constraintHolds(each, (name) => scalarOf(cells[figureColumnOf(format.declaration, name)])),
      )
      .map((each) => `This row breaks "${constraintText(each)}".`),
    // A rule's pattern (D-273): empty, too long, or a regex that will not
    // compile is refused at its write rather than matching nothing forever.
    ...rulePatternProblems(format.declaration.ruleSets ?? [], cells),
  ]
}

/**
 * The column a format's rows are called by, and whether a write may name a row
 * with it (D-256). Only a `unique` one may: a name two rows share is
 * not a name, and a link resolved to the first of them is a guess stored.
 */
interface NamingColumn {
  readonly name: string
  readonly unique: boolean
}

/**
 * The second half of a dangling link's sentence: when the naming column is not
 * unique, why the name was not read, not that an id it never sent is missing.
 */
function notFound(target: string, naming: NamingColumn | undefined): string {
  const listing = `\`format_rows\` on ${target} lists what it does have.`
  if (naming === undefined) return `${target} has no row with that id. ${listing}`
  if (naming.unique) return `${target} has no row with that id or that ${naming.name}. ${listing}`
  return (
    `${target} has no row with that id, and not exactly one with that ${naming.name}. Two rows ` +
    `sharing a ${naming.name} are told apart by one more column: {"${naming.name}": "…", "<column>": "…"}. ${listing}`
  )
}

/**
 * A refusal in a screen's words: the sentences above speak to a conversation in keys
 * and tools; a person typed beside a currency and picked from a list. Only the
 * phrasing changes, never the check (D-217). Matches the sentences above verbatim.
 */
export function screenWords(reason: string, declaration: FormatDeclaration): string {
  let said = reason
  for (const column of declaration.columns) {
    const name = column.name
    if (column.type === 'money') {
      const names = moneyColumnNames(column)
      said = said
        .replace(
          `${name} is money: give the amount in major units as a number — ${name}: 12.90 — and its currency as ${names.currency}.`,
          `${name} is money: an amount such as 12.90, in the currency beside it.`,
        )
        .replace(`${name} needs ${names.currency} as a three-letter code`, `${name} needs its currency, a three-letter code`)
    } else if (column.type === 'quantity') {
      const names = quantityColumnNames(column)
      said = said
        .replace(
          `${name} is a quantity: give the figure as a number — ${name}: 150 — and what it is in as ${names.unit}.`,
          `${name} is a quantity: a figure such as 150, in the unit beside it.`,
        )
        .replace(`${name} needs ${names.unit} as well`, `${name} needs its unit as well`)
    }
  }
  // A link that found nothing: the row is picked from a list on a screen, so
  // what was not found is a name, and an id or a second column is no help.
  said = said.replace(
    /(\S+) points at (\S+) "([^"]*)"\. \2 has no row with that id[^.]*\.(?: Two rows sharing [^.]*\.)?/g,
    (_, column: string, target: string, typed: string) => `${column}: no ${target} is called "${typed}". Pick one from the list.`,
  )
  return said
    .replace(/ ?`format_rows` on \S+ lists what it does have\./g, '')
    .replace(/: \{"[^}]*\}\./g, '.')
}

/* ------------------------------------------------------- what has to hold */

/** One identity's answer about one row (D-222). */
export interface RowVerdict {
  readonly identity: IdentityDeclaration
  readonly verdict: Verdict
}

/**
 * One row, as numbers an identity can be put through. Money enters as minor units
 * with its currency beside it, so two currencies in one sum are refused; anything not
 * a number is absent, and an identity naming it comes back `unchecked`.
 */
export function identityInputsOf(
  format: Format,
  row: StoredRow,
): IdentityInputs {
  const numbers = new Map<string, number>()
  const currencies = new Map<string, string>()
  // What each figure is *in*: from the declaration, except a `quantity`, whose
  // unit is the cell beside it (D-223, D-225). Nothing in the table records a
  // declared unit, which is why a unit change is the reconciler's riskiest refusal.
  const units = new Map<string, string>()
  // The other half of a ratio column, always from the declaration: what a
  // density is *per* is a fact about the column, not the row.
  const per = new Map<string, string>()
  // What an aggregate's filter asks of the row (D-260) — never a figure.
  const members = new Map<string, string>()
  // A decimal's and a percent's figure as the fraction it is (D-333);
  // a whole number needs no entry, because its double already is exact.
  const exact = new Map<string, Fraction>()
  // Each date, time and instant as where it falls — never a figure, only ever
  // one side of `end - start` (D-335).
  const points = new Map<string, Point>()
  // Every column that holds something, for `is empty`.
  const filled = new Set<string>()
  for (const column of format.columns) {
    if (isFilled(column, row)) filled.add(column.name)
    if (column.unit !== undefined) units.set(column.name, column.unit)
    if (column.per !== undefined) per.set(column.name, column.per)
    if (isPointType(column.type)) {
      const ordinal = pointOrdinal(column.type, row.cells[column.name])
      if (ordinal !== undefined) points.set(column.name, { type: column.type, ordinal })
      continue
    }
    const member = memberOf(column, row)
    if (member !== undefined) {
      members.set(column.name, member)
      continue
    }
    // A decimal enters as its figure, not its stored integer (D-257), and a percent
    // as its fraction — 12.5% is 0.125 (D-333) — each with an exact fraction beside
    // the double, so a money identity lands on the agora rather than a hair beside it.
    if (column.type === 'decimal' || column.type === 'percent') {
      const figure = scaledFigureOf(column, row.cells[column.name])
      if (figure !== undefined) {
        numbers.set(column.name, figure.value)
        exact.set(column.name, figure.exact)
      }
      continue
    }
    const value = readValue(column, row)
    if (typeof value === 'number') {
      numbers.set(column.name, value)
      continue
    }
    if (typeof value === 'object' && value !== null && 'minor' in value) {
      numbers.set(column.name, value.minor)
      currencies.set(column.name, value.currency)
      continue
    }
    if (typeof value === 'object' && value !== null && 'amount' in value) {
      numbers.set(column.name, value.amount)
      units.set(column.name, value.unit)
    }
  }
  return { numbers, currencies, units, per, members, exact, points, filled }
}

/** Whether a row's column holds anything — what `is empty` asks. */
export function isFilled(column: ColumnDeclaration, row: StoredRow): boolean {
  const value = readValue(column, row)
  return value !== undefined && value !== ''
}

/**
 * A `decimal` or `percent` cell as an identity reads it — the double, and the
 * exact fraction beside it (D-333). Nothing for any other type, an
 * empty cell, or a cell that is not the whole number it should be.
 */
export function scaledFigureOf(
  column: ColumnDeclaration,
  cell: unknown,
): { readonly value: number; readonly exact: Fraction } | undefined {
  if (typeof cell !== 'number' || !Number.isSafeInteger(cell)) return undefined
  if (column.type === 'percent') {
    return { value: percentValue(cell), exact: { n: BigInt(cell), d: BigInt(PERCENT_DENOMINATOR) } }
  }
  if (column.type !== 'decimal') return undefined
  const scale = column.scale ?? 0
  return { value: decimalValue(cell, scale), exact: { n: BigInt(cell), d: 10n ** BigInt(scale) } }
}

/**
 * An `enum` or `boolean` cell as a filter compares it — the member, or `true`
 * / `false` — and nothing for an empty cell or any other type.
 */
export function memberOf(column: ColumnDeclaration, row: StoredRow): string | undefined {
  if (column.type !== 'enum' && column.type !== 'boolean') return undefined
  const value = readValue(column, row)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * Every identity this format declares, judged against one row — computed on read and
 * never stored, since a stored verdict outlives the declaration it judged (D-210).
 */
export function verdictsOf(
  format: Format,
  row: StoredRow,
  units: UnitTable = SEEDED_UNITS,
): readonly RowVerdict[] {
  const inputs = identityInputsOf(format, row)
  return format.declaration.identities.map((identity) => ({
    identity,
    verdict: evaluateIdentity(identity, inputs, units),
  }))
}

/** How many rows proved, failed and could not be checked. */
export interface Tally {
  readonly proved: number
  readonly failed: number
  readonly unchecked: number
}

/**
 * One tally over many rows and every identity. A row counts once, at its worst:
 * summing identities would report nine proofs over three rows and hide the wrong one.
 */
export function tally(
  format: Format,
  rows: readonly StoredRow[],
  units: UnitTable = SEEDED_UNITS,
): Tally {
  let proved = 0
  let failed = 0
  let unchecked = 0
  for (const row of rows) {
    const verdicts = verdictsOf(format, row, units)
    if (verdicts.length === 0) continue
    if (verdicts.some((each) => each.verdict.kind === 'FAILED')) failed += 1
    else if (verdicts.some((each) => each.verdict.kind === 'UNCHECKED')) unchecked += 1
    else proved += 1
  }
  return { proved, failed, unchecked }
}

/** Re-exported so a caller needs one import to name a declared table's columns. */
export { storedColumnsOf }
