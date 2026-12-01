/**
 * A balance — an identity as a picture: two pans of weighted chips, read from and written back to the expression text (D-232).
 * - A view over `IdentityDeclaration.expression`, never stored: `balanceOfText` reads, `textOf` writes, and a round trip is the same balance (D-227).
 * - A chip is a signed product over a product; `4 * (a - b)` distributes, and a number in a divisor stays one (`/ 100`, not `0.01 *`).
 * - A sum in a divisor, a conversion on a bracket and a product of two sums do not flatten: `undefined`, and the editor keeps the text box.
 * - The verdict is `evaluateIdentity`'s and each pan's total is its side evaluated as written; the chips never decide it.
 */

import {
  columnsNamedBy,
  evaluateExpression,
  evaluateIdentity,
  parseIdentity,
  type Equation,
  type Expression,
  type IdentityDeclaration,
  type IdentityInputs,
  type Value,
  type Verdict,
} from './identity.ts'
import { SEEDED_UNITS, type UnitTable } from './unit.ts'

/* ------------------------------------------------------------- the picture */

/** One column on a chip, with its conversion; `column` may be a one-hop name (D-224). */
interface Factor {
  readonly column: string
  /** `in g` — what this figure is to be read as before the arithmetic. */
  readonly unit: string | undefined
  /** `via ingredient.density` — the declared fact a conversion crosses a dimension through. */
  readonly via: string | undefined
}

/**
 * One chip: a signed product over a product — `4 * carbs_g`, `unit_price * quantity`,
 * `total_kcal / servings`. No factors at all is a plain number.
 */
export interface Term {
  readonly coefficient: number
  readonly factors: readonly Factor[]
  /** Columns the product is divided by — `servings` in `total_kcal / servings`. */
  readonly divisors: readonly Factor[]
  /**
   * The figure the product is divided by — `100` in `amount_g * kcal / 100`; `1`
   * when nothing is written. Kept apart, since `per 100 g` is what a label means.
   */
  readonly divideBy: number
}

/** Two pans. Each is a signed sum of chips, and neither is ever empty. */
export interface Balance {
  readonly left: readonly Term[]
  readonly right: readonly Term[]
}

/** A chip for one column, weighed by one number. The resting state of a new one. */
export function termOf(column: string, coefficient = 1): Term {
  return {
    coefficient,
    factors: column === '' ? [] : [{ column, unit: undefined, via: undefined }],
    divisors: [],
    divideBy: 1,
  }
}

/* --------------------------------------------------------------- the read */

/** The balance an equation draws as, or `undefined` for one that does not flatten. */
function balanceOf(equation: Equation): Balance | undefined {
  const left = flatten(equation.left, 1)
  if (left === undefined) return undefined
  const right = flatten(equation.right, 1)
  if (right === undefined) return undefined
  return { left, right }
}

/** The same, from the text an identity actually stores. */
export function balanceOfText(text: string): Balance | undefined {
  const equation = parseIdentity(text)
  return 'problem' in equation ? undefined : balanceOf(equation)
}

function flatten(expression: Expression, sign: number): readonly Term[] | undefined {
  switch (expression.kind) {
    case 'NUMBER':
      return [{ coefficient: sign * expression.value, factors: [], divisors: [], divideBy: 1 }]
    case 'COLUMN':
      return [
        {
          coefficient: sign,
          factors: [{ column: expression.name, unit: undefined, via: undefined }],
          divisors: [],
          divideBy: 1,
        },
      ]
    case 'IN':
      // Only a bare column converts into a chip. `(a + b) in g` is a real
      // expression and a chip cannot say it, so the text box keeps it.
      if (expression.of.kind !== 'COLUMN') return undefined
      return [
        {
          coefficient: sign,
          factors: [
            { column: expression.of.name, unit: expression.unit, via: expression.via },
          ],
          divisors: [],
          divideBy: 1,
        },
      ]
    case 'NEGATE':
      return flatten(expression.of, -sign)
    case 'ADD':
    case 'SUBTRACT': {
      const left = flatten(expression.left, sign)
      if (left === undefined) return undefined
      const right = flatten(expression.right, expression.kind === 'ADD' ? sign : -sign)
      if (right === undefined) return undefined
      return [...left, ...right]
    }
    case 'MULTIPLY': {
      const left = flatten(expression.left, sign)
      if (left === undefined) return undefined
      const right = flatten(expression.right, 1)
      if (right === undefined) return undefined
      // `4 * (carbs - fiber)` distributes. Two sums multiplied are refused: the
      // chips would no longer be the terms somebody wrote.
      if (left.length > 1 && right.length > 1) return undefined
      return left.flatMap((one) => right.map((other) => times(one, other)))
    }
    case 'DIVIDE': {
      const left = flatten(expression.left, sign)
      if (left === undefined) return undefined
      const right = flatten(expression.right, 1)
      if (right === undefined) return undefined
      // A sum in a divisor is refused; one term turns inside out — its factors
      // become divisors and its divisors factors.
      const only = right[0]
      if (right.length !== 1 || only === undefined || only.coefficient === 0) return undefined
      return left.map((one) => ({
        coefficient: one.coefficient * Math.sign(only.coefficient) * only.divideBy,
        factors: [...one.factors, ...only.divisors],
        divisors: [...one.divisors, ...only.factors],
        divideBy: one.divideBy * Math.abs(only.coefficient),
      }))
    }
  }
}

function times(one: Term, other: Term): Term {
  return {
    coefficient: one.coefficient * other.coefficient,
    factors: [...one.factors, ...other.factors],
    divisors: [...one.divisors, ...other.divisors],
    divideBy: one.divideBy * other.divideBy,
  }
}

/* -------------------------------------------------------------- the write */

/** The equation a balance is, as the text an identity stores. */
export function textOf(balance: Balance): string {
  return `${panText(balance.left)} = ${panText(balance.right)}`
}

function panText(terms: readonly Term[]): string {
  return terms
    .map((term, index) => {
      const body = termText(term)
      if (index === 0) return term.coefficient < 0 ? `-${body}` : body
      return term.coefficient < 0 ? ` - ${body}` : ` + ${body}`
    })
    .join('')
}

/**
 * One chip, without its sign. Every factor is written before every divisor, so no
 * brackets are needed: `*` and `/` are left-associative and `in` binds tighter.
 */
export function termText(term: Term): string {
  const size = Math.abs(term.coefficient)
  const pieces = term.factors.map(factorText)
  if (pieces.length === 0 || size !== 1) pieces.unshift(figure(size))
  const product = pieces.join(' * ')
  const over = term.divideBy === 1 ? product : `${product} / ${figure(term.divideBy)}`
  return term.divisors.reduce((text, each) => `${text} / ${factorText(each)}`, over)
}

function factorText(factor: Factor): string {
  const conversion = factor.unit === undefined ? '' : ` in ${factor.unit}`
  const bridge = factor.via === undefined ? '' : ` via ${factor.via}`
  return `${factor.column}${conversion}${bridge}`
}

function figure(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(12))) : String(value)
}

/* ------------------------------------------------------------ the weighing */

/** One chip, and what it came to in this row. */
interface WeighedTerm {
  readonly term: Term
  /** What the chip reads, unsigned — `4 * carbs_g`. */
  readonly text: string
  /** `-1` for a chip the pan subtracts, `1` otherwise. */
  readonly sign: number
  readonly value: Value
}

/** One pan, and what the side of the equation it draws came to. */
export interface WeighedPan {
  readonly terms: readonly WeighedTerm[]
  readonly total: Value
}

/** A row, drawn on the balance. The verdict is `evaluateIdentity`'s, unaltered. */
export interface WeighedBalance {
  readonly balance: Balance
  readonly left: WeighedPan
  readonly right: WeighedPan
  readonly verdict: Verdict
}

/**
 * One identity, one row, as the picture — or `undefined` when the equation does
 * not draw as one, which leaves the caller its sentence.
 */
export function weighIdentity(
  declaration: IdentityDeclaration,
  inputs: IdentityInputs,
  units: UnitTable = SEEDED_UNITS,
): WeighedBalance | undefined {
  const equation = parseIdentity(declaration.expression)
  if ('problem' in equation) return undefined
  const balance = balanceOf(equation)
  if (balance === undefined) return undefined
  // `end - start` is one span, not two chips: a time on a pan would be weighed
  // as a figure it is not (D-335). The sentence says it instead.
  if (columnsNamedBy(equation).some((name) => inputs.points?.has(name) === true)) return undefined

  return {
    balance,
    left: weighPan(balance.left, equation.left, inputs, units),
    right: weighPan(balance.right, equation.right, inputs, units),
    verdict: evaluateIdentity(declaration, inputs, units),
  }
}

function weighPan(
  terms: readonly Term[],
  side: Expression,
  inputs: IdentityInputs,
  units: UnitTable,
): WeighedPan {
  return {
    terms: terms.map((term) => ({
      term,
      text: termText(term),
      sign: term.coefficient < 0 ? -1 : 1,
      value: evaluateExpression(expressionOf(unsigned(term)), inputs, units),
    })),
    // The side as written — the figure the verdict came from, not a sum of chips.
    total: evaluateExpression(side, inputs, units),
  }
}

function unsigned(term: Term): Term {
  return { ...term, coefficient: Math.abs(term.coefficient) }
}

/** One chip as something the evaluator can be given. Built, never re-parsed. */
function expressionOf(term: Term): Expression {
  const factors = term.factors.map(factorExpression)
  let product: Expression
  const [first, ...rest] = factors
  if (first === undefined) {
    product = { kind: 'NUMBER', value: term.coefficient }
  } else {
    product = rest.reduce<Expression>(
      (left, right) => ({ kind: 'MULTIPLY', left, right }),
      first,
    )
    if (term.coefficient !== 1) {
      product = {
        kind: 'MULTIPLY',
        left: { kind: 'NUMBER', value: term.coefficient },
        right: product,
      }
    }
  }
  const over: Expression =
    term.divideBy === 1
      ? product
      : { kind: 'DIVIDE', left: product, right: { kind: 'NUMBER', value: term.divideBy } }
  return term.divisors.reduce<Expression>(
    (left, each) => ({ kind: 'DIVIDE', left, right: factorExpression(each) }),
    over,
  )
}

function factorExpression(factor: Factor): Expression {
  const column: Expression = { kind: 'COLUMN', name: factor.column }
  if (factor.unit === undefined) return column
  return { kind: 'IN', of: column, unit: factor.unit, via: factor.via }
}
