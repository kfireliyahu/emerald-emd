/**
 * A row of a declared format: what a caller offers, and what the table stores
 * (M19 U2, D-217).
 *
 * U1 made a declaration compile to a real table. **Nothing could put a row in
 * it** — which is why U1's review entry says the four refusals have never been
 * seen on screen: there was no way to give a declared table any data. This file
 * is the other end of that. One declared column at a time, a value a
 * conversation offered becomes the cells SQLite holds, or a sentence saying why
 * it cannot.
 *
 * **It imports nothing from the ledger and nothing in the ledger imports it**,
 * which is D-214's *beside the finance app, touching none of it* said in the
 * import graph, exactly as `declaration.ts` says it.
 *
 * ## Why the checks are here and not left to the `CHECK`
 *
 * The table already refuses a bad value: `ddl.ts` writes the bounds, the enum
 * members and the date shape as real constraints, and they hold against
 * whatever calls `db.run`. But a constraint that fires comes back as *"CHECK
 * constraint failed"* with no column in it, and the reader of that sentence is
 * a model about to try again. It is the reasoning `create_category` already
 * uses for a parent it could have left to a trigger: **refuse here, name the
 * column, and let the constraint catch what this file got wrong** — which is
 * what makes the constraint worth having rather than redundant.
 *
 * ## Forgiving at the edge, strict underneath
 *
 * A value that arrives here came out of a conversation, and two slips are
 * common enough that refusing them costs a round trip to teach nothing: a
 * number sent as a string, and an enum member sent with the wrong case. Both
 * are unambiguous, so both are accepted and normalised. **Everything else is
 * refused with the column named.** The line is that a coercion may not change
 * which value was meant — `"4"` is four and `Label` is `label`, while `"about
 * four"` is a question only the user can answer.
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

/**
 * What one SQL cell of a declared table holds — or, for a `links` column, the
 * ids of its members in order, which are rows of a table of their own and come
 * back beside the row's cells under the column's name (M27 U2, D-300).
 */
export type StoredValue = string | number | null | readonly string[]

/** A row as the table has it: its identity, and a cell per stored column. */
export interface StoredRow {
  readonly id: string
  readonly cells: Readonly<Record<string, StoredValue>>
}

/**
 * What a declared column holds, read back out.
 *
 * `money` is the one that does not come back the shape it went in, and that is
 * the point: two cells go in and a `Money` comes out, so nothing downstream
 * ever holds an amount as a float.
 */
export type ReadValue = string | number | boolean | Money | Quantity | readonly string[] | undefined

/** A cell as one value — a list is none, since a constraint reads one figure. */
function scalarOf(cell: StoredValue | undefined): string | number | null {
  return typeof cell === 'string' || typeof cell === 'number' ? cell : null
}

/** Whether a value read back is a `links` column's list (M27 U2, D-300). */
export function isList(value: ReadValue | StoredValue): value is readonly string[] {
  return Array.isArray(value)
}

/**
 * **A row may not name itself** — M27 U5, D-303. Through a link into its own
 * format: a unit blocked by itself is never ready, and a decision superseding
 * itself is a chain with no next step. Refused at the write, by every surface
 * that writes a row, beside `danglingLinks`; empty when nothing does.
 *
 * `id` is the row's own — an edit's, or the id a batch drew for a new row,
 * since a batch can name its own rows by name (D-256).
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
 * The key a caller uses to say what currency a `money` column is in.
 *
 * Deliberately the same name the column is *stored* under. A money column
 * `price` is offered as `price` (major units) beside `price_currency`, and the
 * second of those is a column SQLite actually has — so the word a person types
 * and the word the database holds are one word rather than two kept in step.
 */
export function currencyKeyOf(column: Pick<ColumnDeclaration, 'name'>): string {
  return moneyColumnNames(column).currency
}

/**
 * The key a caller uses to say what a `quantity` column's figure is in (U4c,
 * D-225).
 *
 * The same arrangement as a currency and for the same reason: the word a person
 * types and the word the database holds are one word rather than two kept in
 * step. An `amount` of 150 is offered beside an `amount_unit` of `g`.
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
 * Every key a caller may use for this declaration.
 *
 * Exported because both a tool's schema and its refusals are built from it: an
 * unknown key is refused by naming the ones that exist, and a surface that
 * derived that list a second way would eventually name a key nothing reads.
 */
export function offeredKeysOf(declaration: FormatDeclaration): readonly string[] {
  return declaration.columns.flatMap((column) => {
    const companion = companionKeyOf(column)
    return companion === undefined ? [column.name] : [column.name, companion]
  })
}

/**
 * One declared column's worth of a caller's row, as cells.
 *
 * `offered` is what was sent for the column itself; `beside` is what was sent
 * for its companion key — a currency for `money`, a unit symbol for `quantity`
 * — and is ignored by every other type.
 *
 * What each type takes and how it refuses is its own (`columnType.ts`, M67 U10).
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
 * A whole row, checked against the declaration before anything is written.
 *
 * **An unknown key is refused rather than dropped.** A conversation that sent
 * `protein` to a format declaring `protein_g` has not written a row with a
 * missing figure — it believes it wrote the figure, and every check that ever
 * runs over that row is wrong quietly. That is D-138's law in its smallest
 * form: a write that reports what it wrote has to report what was *offered*.
 */
export function coerceRow(
  declaration: FormatDeclaration,
  offered: Readonly<Record<string, unknown>>,
  units: UnitTable = SEEDED_UNITS,
): Result<Record<string, StoredValue>, string> {
  const known = new Set(offeredKeysOf(declaration))
  const unknownKey = firstUnknownKey(Object.keys(offered), known, declaration)
  if (unknownKey !== undefined) return err(unknownKey)

  const cells: Record<string, StoredValue> = {}
  for (const column of declaration.columns) {
    const coerced = coerceOffered(column, offered, units)
    if (!coerced.ok) return coerced
    Object.assign(cells, coerced.value)
  }
  return ok(cells)
}

/**
 * **Everything `coerceRow` would refuse in a row, every column at once** —
 * M55 U5, D-545: a form or a sheet that names the first problem only makes a
 * person fix three things in three rounds. Each problem names its column; an
 * unknown key is about the row and names none, and is said alone, as
 * `coerceRow` says it. Empty when `coerceRow` would accept the row.
 */
export function coerceProblems(
  declaration: FormatDeclaration,
  offered: Readonly<Record<string, unknown>>,
  units: UnitTable = SEEDED_UNITS,
): readonly { readonly column: string | undefined; readonly reason: string }[] {
  const unknownKey = firstUnknownKey(Object.keys(offered), new Set(offeredKeysOf(declaration)), declaration)
  if (unknownKey !== undefined) return [{ column: undefined, reason: unknownKey }]
  const problems: { column: string | undefined; reason: string }[] = []
  for (const column of declaration.columns) {
    const coerced = coerceOffered(column, offered, units)
    if (!coerced.ok) problems.push({ column: column.name, reason: coerced.error })
  }
  return problems
}

/**
 * The cells a *partial* row touches — an edit, where a column nobody named is a
 * column left exactly as it was.
 *
 * The difference from `coerceRow` is the whole of what makes an edit an edit:
 * there, a missing required column is a row with a hole in it; here it is a
 * column nobody mentioned. **What is still not permitted is emptying a required
 * column**, and `coerceValue` refuses that on its own, because a blank offer
 * for a required column is a blank offer whichever call it arrived in.
 */
export function coerceEdit(
  declaration: FormatDeclaration,
  offered: Readonly<Record<string, unknown>>,
  units: UnitTable = SEEDED_UNITS,
): Result<Record<string, StoredValue>, string> {
  const known = new Set(offeredKeysOf(declaration))
  const named = Object.keys(offered)
  if (named.length === 0) return err('This edit names no columns, so there is nothing to change.')
  const unknownKey = firstUnknownKey(named, known, declaration)
  if (unknownKey !== undefined) return err(unknownKey)

  const cells: Record<string, StoredValue> = {}
  for (const column of declaration.columns) {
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
 * The value a `match` filter compares against, which is a stored cell and never
 * a declared one.
 *
 * A money column is deliberately not matchable: the cell is minor units, a
 * filter would have to name a currency to mean anything, and *"the ingredient
 * that cost exactly 12.90"* is not a question anybody asks. Refused by name
 * rather than quietly ignored, which is the difference between a filter that
 * found nothing and a filter that was not applied.
 */
export function coerceMatch(
  column: ColumnDeclaration,
  offered: unknown,
): Result<StoredValue, string> {
  if (column.type === 'money') {
    return err(`${column.name} is money, and an amount is not something to match a row by — hold it to a range in one currency: \`10..50 ILS\`, \`10.. ILS\`, \`..50 ILS\`.`)
  }
  if (column.type === 'quantity') {
    // The same refusal as money, for the nearer reason: *the line that uses
    // 150* is a question about a figure whose unit the filter never said, and
    // it would quietly match the row measured in millilitres.
    return err(
      `${column.name} is a quantity, and a figure without the unit it is in is not something to match a row by — hold it to a range in one unit: \`100..500 g\`.`,
    )
  }
  if (isBlank(offered)) return ok(null)
  // A list matches a row that holds the one row named (M27 U2, D-300).
  if (column.type === 'links' && typeof offered !== 'string') {
    return err(`${column.name} is a list, so a match names one row it should hold, by id or name.`)
  }
  // And several of a list, a row that holds the one member named (M34 U5, D-398).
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

/** Re-exported so a caller naming a row's cells needs one import. */

/**
 * The links in a row that name a row that is not there (U4b, D-224).
 *
 * **A predicate rather than a database**, because `src/domain/` imports no
 * sql.js and this is the layer that knows what a link *means*. The repository
 * supplies the looking-up; what is decided here is that a dangling link is a
 * refusal with the column and the id in it, rather than a row written and a
 * join that silently returns nothing for the rest of its life.
 *
 * It is separate from `coerceValue` for the reason D-138 keeps giving: the
 * coercion proves the shape of a value and nothing else, and a function that
 * quietly grew a second kind of check would be reporting one thing while having
 * verified another.
 */
export function missingTargets(
  declaration: FormatDeclaration,
  cells: Readonly<Record<string, StoredValue>>,
  exists: (format: string, id: string) => boolean,
  namedBy: (format: string) => NamingColumn | undefined = () => undefined,
  /**
   * The rows a name is held by, and the parent it was looked for within
   * (M48 U1) — so a name two rows share is refused naming both, and a name
   * looked for in one course says which.
   */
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

/** Who holds a name, and the parent it was looked for within, if one (M48 U1). */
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
 * The row constraints this row breaks, one sentence each (M24 U7, D-259).
 *
 * `cells` is the whole row as it would be stored — for an edit, the row as it
 * stands with the edit laid over it, since a constraint is about two columns
 * and an edit may name one. The same logic the reconciler's triggers compile,
 * so a dry run refuses exactly what the write would, and names the rule.
 */
export function brokenConstraints(
  declaration: FormatDeclaration,
  cells: Readonly<Record<string, StoredValue>>,
): readonly string[] {
  return [
    ...(declaration.constraints ?? [])
      .filter(
        (each) => !constraintHolds(each, (name) => scalarOf(cells[figureColumnOf(declaration, name)])),
      )
      .map((each) => `This row breaks "${constraintText(each)}".`),
    // A rule's pattern (D-273): empty, too long, or a regex that will not
    // compile is refused at its write rather than matching nothing forever.
    ...rulePatternProblems(declaration.ruleSets ?? [], cells),
  ]
}

/**
 * The column a format's rows are called by, and whether a write may name a row
 * with it (M24 U5, D-256). Only a `unique` one may: a name two rows share is
 * not a name, and a link resolved to the first of them is a guess stored.
 */
interface NamingColumn {
  readonly name: string
  readonly unique: boolean
}

/**
 * The second half of a dangling link's sentence — what was looked for, and
 * what would have been taken. A caller that wrote a name into a format whose
 * naming column is not unique needs to hear why the name was not read, not
 * that an id it never sent is missing.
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
 * **A refusal in a screen's words** (M33 U2). The sentences above are written
 * for a conversation, which writes a row as keys — `total_currency`, `{"name":
 * "…"}` — and is told which tool lists what exists. A person on a sheet typed
 * into a cell beside a currency and picked a row from a list; the same refusal,
 * in those words. **The same check and the same reason**: only the phrasing of
 * what to send changes, so the two can never disagree about whether a row is
 * written (D-217).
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

/** One identity's answer about one row (U3, D-222). */
export interface RowVerdict {
  readonly identity: IdentityDeclaration
  readonly verdict: Verdict
}

/**
 * One row, as numbers an identity can be put through.
 *
 * **A money column enters as its minor units**, with its currency beside it so
 * that two currencies meeting in one sum can be refused rather than added
 * (`identity.ts` argues it). Everything that is not a number this build can do
 * arithmetic on is simply absent, and an identity naming an absent column comes
 * back `unchecked` — which is the honest answer and not a failure.
 */
export function identityInputsOf(
  declaration: FormatDeclaration,
  row: StoredRow,
): IdentityInputs {
  const numbers = new Map<string, number>()
  const currencies = new Map<string, string>()
  // What each figure is *in* — **from the declaration for eight types and from
  // the row for the ninth** (U4a, D-223; U4c, D-225). A unit declared on a
  // column is read once from the declaration and never from a cell, which is
  // why a unit change is the reconciler's most dangerous refusal: nothing in
  // the table records that the meaning moved. A `quantity` is the exception the
  // type exists to be — the cell beside it says, every row for itself, and
  // there is nothing to re-mean.
  const units = new Map<string, string>()
  // The other half of a ratio column, read only where an expression bridges
  // through it. From the declaration always: what a density is *per* is a fact
  // about the column, not about the row.
  const per = new Map<string, string>()
  // What an aggregate's filter asks of the row (M24 U8, D-260) — never a figure.
  const members = new Map<string, string>()
  // A decimal's and a percent's figure as the fraction it is (M29 U3, D-333);
  // a whole number needs no entry, because its double already is exact.
  const exact = new Map<string, Fraction>()
  // Each date, time and instant as where it falls — never a figure, only ever
  // one side of `end - start` (M29 U4, D-335).
  const points = new Map<string, Point>()
  // Every column that holds something, for `is empty` (M36 U04).
  const filled = new Set<string>()
  for (const column of declaration.columns) {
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
    // A decimal enters as the figure it is, not as its stored integer (M24 U6,
    // D-257), and a percent as its fraction — 12.5% is 0.125 — because that is
    // what `price * (1 + vat)` means (M29 U3, D-333). Both exactly as well,
    // beside the double, so a money identity lands on the agora it should
    // rather than a hair beside it.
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

/** Whether a row's column holds anything — what `is empty` asks (M36 U04). */
export function isFilled(column: ColumnDeclaration, row: StoredRow): boolean {
  const value = readValue(column, row)
  return value !== undefined && value !== ''
}

/**
 * A `decimal` or `percent` cell as an identity reads it — the double, and the
 * exact fraction beside it (M29 U3, D-333). Nothing for any other type, an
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
 * / `false` — and nothing for an empty cell or any other type (M24 U8).
 */
export function memberOf(column: ColumnDeclaration, row: StoredRow): string | undefined {
  if (column.type !== 'enum' && column.type !== 'boolean') return undefined
  const value = readValue(column, row)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * Every identity this format declares, judged against one row.
 *
 * **Computed on read and never stored.** A stored verdict is a fact about a
 * declaration that has since changed — the exact disease the vault suffered,
 * where a table of totals was computed once by a model and frozen into prose
 * while its inputs moved underneath it (D-210). Recomputing costs a polynomial
 * over one row, and the answer is therefore about the declaration as it is now.
 */
export function verdictsOf(
  declaration: FormatDeclaration,
  row: StoredRow,
  units: UnitTable = SEEDED_UNITS,
): readonly RowVerdict[] {
  const inputs = identityInputsOf(declaration, row)
  return declaration.identities.map((identity) => ({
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
 * One tally over many rows and every identity.
 *
 * **A row counts once, at its worst**: a row with a failed identity is a failed
 * row whatever else holds, and a row with nothing to fail on but something
 * unchecked is unchecked. Summing the identities instead would report nine
 * proofs over three rows and hide that one of the three is wrong — which is
 * D-138 in a counter, and D-138 is what this whole unit exists to serve.
 */
export function tally(
  declaration: FormatDeclaration,
  rows: readonly StoredRow[],
  units: UnitTable = SEEDED_UNITS,
): Tally {
  let proved = 0
  let failed = 0
  let unchecked = 0
  for (const row of rows) {
    const verdicts = verdictsOf(declaration, row, units)
    if (verdicts.length === 0) continue
    if (verdicts.some((each) => each.verdict.kind === 'FAILED')) failed += 1
    else if (verdicts.some((each) => each.verdict.kind === 'UNCHECKED')) unchecked += 1
    else proved += 1
  }
  return { proved, failed, unchecked }
}

/** Re-exported so a caller needs one import to name a declared table's columns. */
export { storedColumnsOf }
