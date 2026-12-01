/**
 * **A column worked out from the others** (D-236): an identity read from its answering
 * column's side — *is `kcal` worked out from your other columns?* — as parts of a
 * multiplier and columns, optionally less one column (`4 * (carbs_g - fiber_g)`).
 * A view over `IdentityDeclaration.expression` (D-232), written back through `balance.ts`.
 * Anything else (a divisor, a conversion, a bare number) is `undefined`, not a failure:
 * the text box still holds it. A round trip reads `a - b` and `a + (-1) * b` alike, as
 * one part less a column, so a typed `-1` multiplier collapses two parts into one.
 */

import { balanceOfText, termOf, textOf, type Balance, type Term } from './balance.ts'

/**
 * One part of the answer: `4 * protein_g`, `unit_price * quantity`,
 * `4 * (carbs_g - fiber_g)`.
 */
export interface Part {
  /** `4` in `4 * protein_g`. `1` is the resting state; negative subtracts the part. */
  readonly multiplier: number
  /** The columns multiplied together. One, usually; never none. */
  readonly columns: readonly string[]
  /**
   * One column taken off before the multiplier — the `fiber_g` in `4 * (carbs_g - fiber_g)`.
   * Only ever on a part naming a single column: `m * (a * b - c)` is not `m * a * b - m * c`.
   */
  readonly less: string | undefined
}

/** A column, and the parts that work it out. `parts` is never empty. */
export interface WorkedOut {
  readonly column: string
  readonly parts: readonly Part[]
}

/** A part at rest: one column, weighed by one. */
export function partOf(column: string, multiplier = 1): Part {
  return { multiplier, columns: [column], less: undefined }
}

/* --------------------------------------------------------------- the read */

/** The column an identity works out, or `undefined` for one that works out none. */
export function workedOutColumn(text: string): string | undefined {
  return workedOutOfText(text)?.column
}

/** What an identity's text says, read from the answering column's side. */
export function workedOutOfText(text: string): WorkedOut | undefined {
  const balance = balanceOfText(text)
  return balance === undefined ? undefined : workedOutOf(balance)
}

/**
 * The same, from a balance. The right pan first, the side this file writes; a typed
 * `kcal = 4 * protein_g` still reads, and is turned round when the surface edits it.
 */
function workedOutOf(balance: Balance): WorkedOut | undefined {
  return read(balance.right, balance.left) ?? read(balance.left, balance.right)
}

function read(answer: readonly Term[], rest: readonly Term[]): WorkedOut | undefined {
  const column = answeringColumn(answer)
  if (column === undefined) return undefined
  const parts = partsOf(rest)
  if (parts === undefined || parts.length === 0) return undefined
  return { column, parts }
}

/**
 * The column a pan holds, if it holds exactly one, unweighed, undivided and
 * unconverted; a hop (`ingredient.kcal`) is another row's column, not this row's.
 */
function answeringColumn(terms: readonly Term[]): string | undefined {
  const only = terms.length === 1 ? terms[0] : undefined
  if (only === undefined) return undefined
  if (only.coefficient !== 1 || only.divisors.length > 0 || only.divideBy !== 1) return undefined
  const factor = only.factors.length === 1 ? only.factors[0] : undefined
  if (factor === undefined || factor.unit !== undefined || factor.via !== undefined) return undefined
  return factor.column.includes('.') ? undefined : factor.column
}

function partsOf(terms: readonly Term[]): readonly Part[] | undefined {
  const flat: { readonly multiplier: number; readonly columns: readonly string[] }[] = []
  for (const term of terms) {
    // A divisor is the thing a part cannot say and the text box can. A bare
    // number (`+ 5`) names no column, which is not a part either.
    if (term.divisors.length > 0 || term.divideBy !== 1 || term.factors.length === 0) {
      return undefined
    }
    if (term.factors.some((each) => each.unit !== undefined || each.via !== undefined)) {
      return undefined
    }
    flat.push({ multiplier: term.coefficient, columns: term.factors.map((each) => each.column) })
  }

  // Two single-column terms with opposite multipliers are the bracket somebody wrote.
  const parts: Part[] = []
  for (let at = 0; at < flat.length; at += 1) {
    const one = flat[at]
    if (one === undefined) continue
    const next = flat[at + 1]
    const column = one.columns.length === 1 ? one.columns[0] : undefined
    const less = next !== undefined && next.columns.length === 1 ? next.columns[0] : undefined
    if (
      column !== undefined &&
      next !== undefined &&
      less !== undefined &&
      next.multiplier === -one.multiplier &&
      less !== column
    ) {
      parts.push({ multiplier: one.multiplier, columns: [column], less })
      at += 1
      continue
    }
    parts.push({ multiplier: one.multiplier, columns: one.columns, less: undefined })
  }
  return parts
}

/* -------------------------------------------------------------- the write */

/**
 * The text an identity stores, written by `balance.ts` so one piece of code owns the
 * signs, the omitted `1 *` and the rounding. Empty for no parts: the surface turns that
 * into *not worked out* rather than writing half an equation.
 */
export function textOfWorkedOut(worked: WorkedOut): string {
  if (worked.parts.length === 0) return ''
  return textOf(balanceOfWorkedOut(worked))
}

function balanceOfWorkedOut(worked: WorkedOut): Balance {
  return {
    left: worked.parts.flatMap(termsOfPart),
    right: [termOf(worked.column)],
  }
}

function termsOfPart(part: Part): readonly Term[] {
  const product: Term = {
    coefficient: part.multiplier,
    factors: part.columns.map((column) => ({ column, unit: undefined, via: undefined })),
    divisors: [],
    divideBy: 1,
  }
  // `less` on a product is unreachable, and is written as the product alone.
  if (part.less === undefined || part.columns.length !== 1) return [product]
  return [product, termOf(part.less, -part.multiplier)]
}
