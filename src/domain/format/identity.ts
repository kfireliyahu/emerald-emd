/**
 * Identities — what has to add up: `4·protein + 4·carbs + 9·fat = kcal`, within a tolerance (D-222).
 * - A `CHECK` refuses a row; an identity reports on it, so none becomes SQL and changing one alters no storage (D-216).
 * - The verdict is proved, failed or unchecked, and unchecked whenever the row cannot answer (D-149).
 * - The grammar: `+ - × ÷`, brackets, numbers, the format's numeric columns, `in <unit>` (D-223), `via <column>`
 *   after one (D-225), and one hop through a link (D-224) — an expression, never a program (D-132, D-137).
 * - Parsed and evaluated here over numbers, never by the database; one that does not parse is refused when declared.
 */

import { formatMoney, minorUnitDigits, money } from '@/core/money.ts'

import type { ColumnDeclaration } from './declaration.ts'
import { roundHalfAway } from './percent.ts'
import {
  DAY_WORDS,
  dateOfOrdinal,
  isPointType,
  lonePointProblem,
  mixedSpanProblem,
  movedPointProblem,
  shiftedPoint,
  spanBetween,
  spanPair,
  SPAN_UNITS,
  type Point,
} from './span.ts'
import {
  conversionBetween,
  convert,
  convertAcross,
  dimensionOf,
  SEEDED_UNITS,
  unitNamed,
  word as dimensionWord,
  type UnitTable,
} from './unit.ts'

/** How close is close enough. */
export type Tolerance =
  /** `|left − right| ≤ amount`. Zero is exact, which is what money wants. */
  | { readonly kind: 'ABSOLUTE'; readonly amount: number }
  /** `|left − right| ≤ |right| × percent ÷ 100`. What a rounded label wants. */
  | { readonly kind: 'RELATIVE'; readonly percent: number }

/** One thing that has to hold, in the person's own words and arithmetic. */
export interface IdentityDeclaration {
  /** `snake_case`, unique within the format. A verdict is reported by it. */
  readonly name: string
  /** `4*protein_g + 4*carbs_g + 9*fat_g + 2*fiber_g = kcal`, exactly as typed. */
  readonly expression: string
  readonly tolerance: Tolerance
  /** Why this has to hold, in the person's words. Prose, stored, never parsed. */
  readonly note: string
}

/** An identity with nothing in it yet. */
export function identity(
  name: string,
  expression: string,
  extra: Partial<Omit<IdentityDeclaration, 'name' | 'expression'>> = {},
): IdentityDeclaration {
  return {
    name,
    expression,
    tolerance: extra.tolerance ?? { kind: 'ABSOLUTE', amount: 0 },
    note: extra.note ?? '',
  }
}

/* ------------------------------------------------------------- the grammar */

export type Expression =
  | { readonly kind: 'NUMBER'; readonly value: number }
  /**
   * `7 days`, `2 weeks` — whole days said after a number (D-471). Beside a date it
   * moves the date (`span.ts`); anywhere else it is a figure in days.
   */
  | { readonly kind: 'DAYS'; readonly days: number; readonly text: string }
  | { readonly kind: 'COLUMN'; readonly name: string }
  | { readonly kind: 'NEGATE'; readonly of: Expression }
  /**
   * `serving_weight in g` — the one place a conversion happens (D-223). Postfix and
   * binding tighter than `*`: `weight in kg * price` is `(weight in kg) * price`, and
   * a whole expression is converted by bracketing it.
   */
  | {
      readonly kind: 'IN'
      readonly of: Expression
      readonly unit: string
      /**
       * The column holding the fact that crosses a dimension — `amount in g via
       * ingredient.density` (D-225); one hop is allowed in it. Read only when the
       * row's unit actually crosses one, so a line already in grams never needs it.
       */
      readonly via: string | undefined
    }
  | {
      readonly kind: 'ADD' | 'SUBTRACT' | 'MULTIPLY' | 'DIVIDE'
      readonly left: Expression
      readonly right: Expression
    }

/** The two sides of the one `=` an identity carries. */
export interface Equation {
  readonly left: Expression
  readonly right: Expression
}

/**
 * The equation, or why it is not one, as a sentence (D-219).
 * `×` and `·` are accepted for `*`, `÷` for `/`, `−` for `-`. Implicit multiplication
 * is not: `4 protein_g` is a parse error, since a space must not change the meaning.
 */
export function parseIdentity(text: string): Equation | { readonly problem: string } {
  const sides = splitEquation(text)
  if ('problem' in sides) return sides

  const left = parseSide(sides.left, 'left')
  if ('problem' in left) return left
  const right = parseSide(sides.right, 'right')
  if ('problem' in right) return right

  return { left: left.expression, right: right.expression }
}

function splitEquation(
  text: string,
): { readonly left: string; readonly right: string } | { readonly problem: string } {
  const parts = text.split('=')
  if (parts.length === 1) {
    return { problem: 'A claim needs an `=` — it is two sides that have to agree.' }
  }
  if (parts.length > 2) {
    return { problem: 'A claim has one `=`. Two things at a time, or two claims.' }
  }
  const [left, right] = parts
  if (left === undefined || right === undefined) return { problem: 'A claim needs an `=`.' }
  if (left.trim() === '' || right.trim() === '') {
    return { problem: 'Both sides of the `=` need something on them.' }
  }
  return { left, right }
}

/**
 * One expression on its own, with no `=` — what an aggregate folds. The same grammar
 * as a side of an identity, shared so the two cannot drift.
 */
export function parseExpression(text: string): Expression | { readonly problem: string } {
  if (text.trim() === '') {
    return { problem: 'There is nothing here to work out.' }
  }
  if (text.includes('=')) {
    return {
      problem: 'This is one expression rather than two sides, so it takes no `=`. What it should come to goes in a claim.',
    }
  }
  const parsed = parseSide(text, 'left')
  return 'problem' in parsed ? parsed : parsed.expression
}

function parseSide(
  text: string,
  side: 'left' | 'right',
): { readonly expression: Expression } | { readonly problem: string } {
  const tokens = tokenize(text)
  if ('problem' in tokens) return tokens

  const reader = { tokens: tokens.tokens, at: 0 }
  const expression = readSum(reader)
  if (expression === undefined) {
    return { problem: `The ${side} of the \`=\` is not an expression this build can read.` }
  }
  if (reader.at < reader.tokens.length) {
    const rest = reader.tokens[reader.at]
    if (rest?.kind === 'VIA') {
      // Said specifically: whoever wrote `via` was reaching for a conversion.
      return {
        problem: `The ${side} of the \`=\` has a \`${BRIDGE_WORD}\` that follows no conversion. A \`${BRIDGE_WORD}\` names the fact an \`in\` crosses a dimension through — \`amount in g via ingredient.density\`.`,
      }
    }
    return {
      problem: `The ${side} of the \`=\` has \`${rest?.text ?? ''}\` where nothing more was expected. Two names or numbers side by side need a \`*\` between them.`,
    }
  }
  return { expression }
}

interface Token {
  readonly kind: 'NUMBER' | 'NAME' | 'OPERATOR' | 'OPEN' | 'CLOSE' | 'IN' | 'UNIT' | 'VIA' | 'DAYS'
  readonly text: string
  /** A `DAYS` token's count, in days. */
  readonly days?: number
}

const NAME_START = /[a-z]/
const DIGIT = /[0-9]/

/**
 * The word that asks for a conversion (D-223). It reserves a column name, refused in
 * `declaration.ts`, and a unit: the inch can never be seeded.
 */
const CONVERSION_WORD = 'in'

/**
 * The word naming the fact a conversion crosses a dimension through (D-225); the
 * second reserved column name. What follows it is an ordinary name.
 */
const BRIDGE_WORD = 'via'

/**
 * What a unit symbol after `in` may be made of — wider than a column name and matching
 * `unit.ts`, so `µg` and `°c` read here as they do in a declaration.
 */
const UNIT_CHARACTER = /[\p{L}\p{N}%°_]/u

/** `×`, `·` and `÷` are the same operators somebody's keyboard produced. */
const OPERATORS: Readonly<Record<string, string>> = {
  '+': '+',
  '-': '-',
  '−': '-',
  '*': '*',
  '×': '*',
  '·': '*',
  '/': '/',
  '÷': '/',
}

function tokenize(text: string): { readonly tokens: readonly Token[] } | { readonly problem: string } {
  const tokens: Token[] = []
  let at = 0
  while (at < text.length) {
    const character = text[at] ?? ''
    if (character.trim() === '') {
      at += 1
      continue
    }
    if (OPERATORS[character] !== undefined) {
      tokens.push({ kind: 'OPERATOR', text: OPERATORS[character] ?? character })
      at += 1
      continue
    }
    if (character === '(') {
      tokens.push({ kind: 'OPEN', text: '(' })
      at += 1
      continue
    }
    if (character === ')') {
      tokens.push({ kind: 'CLOSE', text: ')' })
      at += 1
      continue
    }
    if (DIGIT.test(character) || (character === '.' && DIGIT.test(text[at + 1] ?? ''))) {
      let end = at
      while (end < text.length && (DIGIT.test(text[end] ?? '') || text[end] === '.')) end += 1
      const literal = text.slice(at, end)
      if (!Number.isFinite(Number(literal))) {
        return { problem: `\`${literal}\` is not a number.` }
      }
      // `7 days`, `2 weeks` (D-471): the one place a word follows a number, and
      // only these words; anything else after a number is a missing `*`.
      let wordAt = end
      while (wordAt < text.length && (text[wordAt] ?? '').trim() === '') wordAt += 1
      let wordEnd = wordAt
      while (wordEnd < text.length && /[a-z0-9_]/.test(text[wordEnd] ?? '')) wordEnd += 1
      const word = text.slice(wordAt, wordEnd)
      const per = DAY_WORDS[word]
      if (per !== undefined && text[wordEnd] !== '.') {
        if (!Number.isInteger(Number(literal))) {
          return {
            problem: `\`${literal} ${word}\` is part of a day. A date moves by whole days and weeks — write it in days.`,
          }
        }
        tokens.push({ kind: 'DAYS', text: `${literal} ${word}`, days: Number(literal) * per })
        at = wordEnd
        continue
      }
      if (/^(month|months|year|years)$/.test(word)) {
        // Said, because it is the next thing anybody reaches for (D-471).
        return {
          problem: `\`${literal} ${word}\` is not a number of days — a ${word.replace(/s$/, '')} is not always as long — so a date moves by days and weeks only. Write the days: \`+ 30 days\`.`,
        }
      }
      tokens.push({ kind: 'NUMBER', text: literal })
      at = end
      continue
    }
    if (NAME_START.test(character)) {
      let end = at
      while (end < text.length && /[a-z0-9_]/.test(text[end] ?? '')) end += 1
      // One hop through a link, and exactly one: `ingredient.kcal` is a name,
      // `ingredient.supplier.kcal` is not, and refusing the second here is what
      // keeps a traversal from having a syntax (D-224).
      if (text[end] === '.' && NAME_START.test(text[end + 1] ?? '')) {
        end += 1
        while (end < text.length && /[a-z0-9_]/.test(text[end] ?? '')) end += 1
        if (text[end] === '.') {
          // Reported here rather than as a meaningless `.`, so the person hears
          // it is the one thing this language will not do.
          return {
            problem: `\`${text.slice(at, end + 1)}…\` reaches through two links. An expression may follow one — \`ingredient.kcal\` — and no more: a second hop is a traversal, and a declaration that could traverse would be a program.`,
          }
        }
      }
      const word = text.slice(at, end)
      at = end
      if (word === BRIDGE_WORD) {
        // Just the word: the name after it is read by the name rule on the next
        // pass, so a second hop there is refused the same way as anywhere else.
        tokens.push({ kind: 'VIA', text: BRIDGE_WORD })
        continue
      }
      if (word !== CONVERSION_WORD) {
        tokens.push({ kind: 'NAME', text: word })
        continue
      }
      // `in` and its unit are read together: the unit is made of characters
      // nothing else is, and is legal only as the answer to `in`.
      tokens.push({ kind: 'IN', text: CONVERSION_WORD })
      while (at < text.length && (text[at] ?? '').trim() === '') at += 1
      let unitEnd = at
      while (unitEnd < text.length && UNIT_CHARACTER.test(text[unitEnd] ?? '')) unitEnd += 1
      if (unitEnd === at) {
        return {
          problem: '`in` needs a unit after it — `serving_weight in g`.',
        }
      }
      tokens.push({ kind: 'UNIT', text: text.slice(at, unitEnd) })
      at = unitEnd
      continue
    }
    return {
      problem: `\`${character}\` has no meaning here. Only column names, numbers, \`+ - * /\` and brackets.`,
    }
  }
  return { tokens }
}

interface Reader {
  readonly tokens: readonly Token[]
  at: number
}

function peek(reader: Reader): Token | undefined {
  return reader.tokens[reader.at]
}

function readSum(reader: Reader): Expression | undefined {
  let left = readProduct(reader)
  if (left === undefined) return undefined
  for (;;) {
    const token = peek(reader)
    if (token?.kind !== 'OPERATOR' || (token.text !== '+' && token.text !== '-')) return left
    reader.at += 1
    const right = readProduct(reader)
    if (right === undefined) return undefined
    left = { kind: token.text === '+' ? 'ADD' : 'SUBTRACT', left, right }
  }
}

function readProduct(reader: Reader): Expression | undefined {
  let left = readUnary(reader)
  if (left === undefined) return undefined
  for (;;) {
    const token = peek(reader)
    if (token?.kind !== 'OPERATOR' || (token.text !== '*' && token.text !== '/')) return left
    reader.at += 1
    const right = readUnary(reader)
    if (right === undefined) return undefined
    left = { kind: token.text === '*' ? 'MULTIPLY' : 'DIVIDE', left, right }
  }
}

function readUnary(reader: Reader): Expression | undefined {
  const token = peek(reader)
  if (token?.kind === 'OPERATOR' && (token.text === '-' || token.text === '+')) {
    reader.at += 1
    const of = readUnary(reader)
    if (of === undefined) return undefined
    return token.text === '-' ? { kind: 'NEGATE', of } : of
  }
  return readPostfix(reader)
}

/**
 * An atom and whatever `in`s follow it, each with its optional `via`. A loop, so
 * `x in kg in g` is legal (and pointless). A `via` belongs to the `in` it follows
 * and is never a term in the arithmetic.
 */
function readPostfix(reader: Reader): Expression | undefined {
  let of = readAtom(reader)
  if (of === undefined) return undefined
  for (;;) {
    if (peek(reader)?.kind !== 'IN') return of
    reader.at += 1
    const unit = peek(reader)
    if (unit?.kind !== 'UNIT') return undefined
    reader.at += 1
    let via: string | undefined
    if (peek(reader)?.kind === 'VIA') {
      reader.at += 1
      const name = peek(reader)
      if (name?.kind !== 'NAME') return undefined
      reader.at += 1
      via = name.text
    }
    of = { kind: 'IN', of, unit: unit.text, via }
  }
}

function readAtom(reader: Reader): Expression | undefined {
  const token = peek(reader)
  if (token === undefined) return undefined
  if (token.kind === 'NUMBER') {
    reader.at += 1
    return { kind: 'NUMBER', value: Number(token.text) }
  }
  if (token.kind === 'DAYS') {
    reader.at += 1
    return { kind: 'DAYS', days: token.days ?? 0, text: token.text }
  }
  if (token.kind === 'NAME') {
    reader.at += 1
    return { kind: 'COLUMN', name: token.text }
  }
  if (token.kind === 'OPEN') {
    reader.at += 1
    const inside = readSum(reader)
    if (inside === undefined) return undefined
    if (peek(reader)?.kind !== 'CLOSE') return undefined
    reader.at += 1
    return inside
  }
  return undefined
}

/** Every column the equation names, in the order it names them, without repeats. */
export function columnsNamedBy(equation: Equation): readonly string[] {
  const names: string[] = []
  walkEquation(equation, (expression) => {
    if (expression.kind === 'COLUMN' && !names.includes(expression.name)) {
      names.push(expression.name)
    }
    // A `via` names a column read off the row like any other (D-225), so every
    // check on a named column covers it too.
    if (expression.kind === 'IN' && expression.via !== undefined && !names.includes(expression.via)) {
      names.push(expression.via)
    }
  })
  return names
}

/**
 * Every node of both sides, in reading order — an `in` after what it converts, so
 * names and problems come out in the order they are written.
 */
function walkEquation(equation: Equation, visit: (expression: Expression) => void): void {
  const walk = (expression: Expression): void => {
    if (expression.kind === 'IN') {
      walk(expression.of)
      visit(expression)
      return
    }
    visit(expression)
    switch (expression.kind) {
      case 'NUMBER':
      case 'DAYS':
      case 'COLUMN':
        return
      case 'NEGATE':
        walk(expression.of)
        return
      default:
        walk(expression.left)
        walk(expression.right)
    }
  }
  walk(equation.left)
  walk(equation.right)
}

/* --------------------------------------------------- what converts, before a row */

/**
 * Whether every `in` in this equation could ever convert, judged against the
 * declaration alone (D-223), so a conversion wrong on every row is refused when
 * declared instead of being a silent `unchecked`. It refuses an unknown unit, a
 * figure with no unit, and crossing a dimension without a fitting bridge; an
 * expression whose unit only the row can tell is left to the row.
 */
export function identityUnitProblem(
  equation: Equation,
  columns: readonly ColumnDeclaration[],
  units: UnitTable = SEEDED_UNITS,
): string | undefined {
  const declared = new Map(columns.map((each) => [each.name, each]))
  let problem: string | undefined
  walkEquation(equation, (expression) => {
    if (problem !== undefined || expression.kind !== 'IN') return
    if (unitNamed(units, expression.unit) === undefined) {
      problem = `${expression.unit} is not a unit this document knows. Add it, or convert into one it has.`
      return
    }
    const source = staticUnitOf(expression.of, declared)
    if (source.kind === 'NONE') {
      problem = `Nothing on the left of \`in ${expression.unit}\` has a unit, so there is nothing to convert. Declare a unit on the column, or take the conversion out.`
      return
    }

    if (expression.via !== undefined) {
      problem = bridgeProblem(expression.via, expression.unit, source, declared, units)
      return
    }

    // A quantity is `150 g` on one line and `200 ml` on the next: the row it
    // fails on reports it.
    if (source.kind === 'ROW' || source.kind === 'MIXED') return

    const conversion = conversionBetween(units, source.unit, expression.unit)
    if ('problem' in conversion) {
      // The way out, named where the refusal is read: once the missing factor is
      // a column, a `via` crosses through it.
      problem = `${conversion.problem} Once it is a column, a claim crosses through it by naming it — \`${describe(expression.of)} in ${expression.unit} via density\`.`
    }
  })
  return problem
}

/**
 * Whether the column named after a `via` could ever bridge this conversion, judged
 * against the declaration alone (D-225). A column it cannot see is left to
 * `identityRejection`, so the mistake is not reported twice.
 */
function bridgeProblem(
  via: string,
  into: string,
  source: StaticUnit,
  declared: ReadonlyMap<string, ColumnDeclaration>,
  units: UnitTable,
): string | undefined {
  const column = declared.get(via)
  if (column === undefined) return undefined

  if (column.unit === undefined || column.per === undefined) {
    return `${via} is not a ratio, so nothing can be converted through it. A bridge between two dimensions is a column declared as one unit per another — a density is \`g\` per \`ml\`.`
  }
  const held = dimensionOf(units, column.unit)
  const per = dimensionOf(units, column.per)
  if (held === undefined) {
    return `${via} is in ${column.unit}, which is not a unit this document knows, so nothing can be converted through it.`
  }
  if (per === undefined) {
    return `${via} is per ${column.per}, which is not a unit this document knows, so nothing can be converted through it.`
  }
  if (held === per) {
    return `${via} is ${column.unit} per ${column.per}, and both measure ${dimensionWord(held)}. A bridge relates two dimensions; a factor inside one is arithmetic this app already does.`
  }

  const target = dimensionOf(units, into)
  if (target !== held && target !== per) {
    return `${via} relates ${dimensionWord(held)} and ${dimensionWord(per)}, and this converts into ${into}, which measures ${dimensionWord(target ?? held)}. Nothing bridged through it could land there.`
  }

  if (source.kind !== 'UNIT') return undefined

  const from = dimensionOf(units, source.unit)
  if (from === undefined) {
    return `The figure on the left of \`in ${into}\` is in ${source.unit}, which is not a unit this document knows.`
  }
  if (from === target) {
    // Dead weight rather than danger, refused because a `via` never read is a
    // fact a person believes is being checked.
    return `${source.unit} and ${into} both measure ${dimensionWord(from)}, so this converts without ${via} and the ratio is never read. Take the \`via\` out.`
  }
  if (from !== held && from !== per) {
    return `The figure on the left is in ${source.unit}, which measures ${dimensionWord(from)}, and ${via} relates ${dimensionWord(held)} and ${dimensionWord(per)}. It is the wrong fact for this crossing.`
  }
  return undefined
}

/** An expression as the shortest thing that stands for it in a sentence. */
function describe(expression: Expression): string {
  return expression.kind === 'COLUMN' ? expression.name : 'the figure'
}

/** What an expression is in, as far as the declaration can say without a row. */
type StaticUnit =
  | { readonly kind: 'UNIT'; readonly unit: string }
  /** Determinately a bare number — every leaf is a literal or a unitless column. */
  | { readonly kind: 'NONE' }
  /** Two units met, and `unitAfter` names no unit for what came out. */
  | { readonly kind: 'MIXED' }
  /**
   * A `quantity` is involved, so the row says the unit and the declaration cannot
   * (D-225) — determinate on every row, just not here.
   */
  | { readonly kind: 'ROW' }

const NONE: StaticUnit = { kind: 'NONE' }
const MIXED: StaticUnit = { kind: 'MIXED' }
const ROW: StaticUnit = { kind: 'ROW' }

/**
 * The declaration-time twin of `unitAfter`, and it must agree with it: the same
 * rules, with `undefined` split into NONE, MIXED and ROW.
 */
function staticUnitOf(
  expression: Expression,
  declared: ReadonlyMap<string, ColumnDeclaration>,
): StaticUnit {
  switch (expression.kind) {
    case 'NUMBER':
      return NONE
    case 'DAYS':
      return { kind: 'UNIT', unit: 'day' }
    case 'COLUMN': {
      const column = declared.get(expression.name)
      if (column === undefined) return NONE
      if (column.type === 'quantity') return ROW
      return column.unit === undefined ? NONE : { kind: 'UNIT', unit: column.unit }
    }
    case 'NEGATE':
      return staticUnitOf(expression.of, declared)
    case 'IN':
      return { kind: 'UNIT', unit: expression.unit }
    default: {
      // `end - start` over two points is a span, in hours or days (D-335).
      const pair = spanPair(expression)
      const pointType = pair === undefined ? undefined : declared.get(pair.end)?.type
      if (pair !== undefined && isPointType(pointType) && declared.get(pair.start)?.type === pointType) {
        return { kind: 'UNIT', unit: SPAN_UNITS[pointType] }
      }
      const left = staticUnitOf(expression.left, declared)
      const right = staticUnitOf(expression.right, declared)
      if (left.kind === 'MIXED' || right.kind === 'MIXED') return MIXED
      if (expression.kind === 'ADD' || expression.kind === 'SUBTRACT') {
        if (left.kind === 'NONE') return right
        if (right.kind === 'NONE') return left
        // One of the two units is only knowable on the row.
        if (left.kind === 'ROW' || right.kind === 'ROW') return MIXED
        return left.unit === right.unit ? left : MIXED
      }
      if (expression.kind === 'DIVIDE') return right.kind === 'NONE' ? left : MIXED
      if (left.kind === 'NONE') return right
      return right.kind === 'NONE' ? left : MIXED
    }
  }
}

/* ---------------------------------------------------------- the evaluation */

/**
 * The types an identity may name. Not an enum, nor a point (a point only takes
 * `end - start` or moves by days, D-335, D-471); `boolean` is left out on purpose.
 */
export const IDENTITY_TYPES = ['integer', 'real', 'money', 'quantity', 'decimal', 'percent'] as const

/**
 * A figure held exactly — `n ÷ d`, both whole — beside the printed double (D-333).
 * Decimals, percents, money (minor units) and literals stay exact, so
 * `1999 × (1 + 17%)` is `233883/100`; a `real`, a `quantity` or a unit conversion
 * falls back to the double.
 */
export interface Fraction {
  readonly n: bigint
  readonly d: bigint
}

/**
 * What one row says, ready to be put through an equation. A money column enters as
 * its minor units (19.90 is `1990`), so a tolerance on money is in minor units too;
 * its currency travels beside it so two can be refused rather than added — the
 * engine owns no exchange rate (D-138).
 */
export interface IdentityInputs {
  /** Which row this is, when known — so a sentence can name the row to fix. */
  readonly id?: string
  /**
   * Dotted keys are one hop through a link (D-224): `ingredient.kcal` is the `kcal`
   * of the row `ingredient` names. The repository resolves the hop; one that found
   * nothing is an absent key, so `unchecked`.
   */
  readonly numbers: ReadonlyMap<string, number>
  readonly currencies: ReadonlyMap<string, string>
  /**
   * What each named column's figure is in — from the declaration, or from the row
   * for a `quantity` (D-223, D-225). Absent for a column with no unit, so
   * `servings in g` is refused rather than guessed.
   */
  readonly units?: ReadonlyMap<string, string>
  /** The other half of a ratio column — `units` per `per` (D-225); read only after a `via`. */
  readonly per?: ReadonlyMap<string, string>
  /**
   * Each `enum` and `boolean` column as a member or `true` / `false`, keyed like
   * `numbers` (D-260). Never arithmetic: an aggregate's filter reads it, and an
   * empty cell is absent, which the filter refuses rather than reads as *not a member*.
   */
  readonly members?: ReadonlyMap<string, string>
  /**
   * Every column that holds something, under the same names and dotted keys
   * — what `is empty` and `is not empty` ask, of a column of any
   * type. Never arithmetic.
   */
  readonly filled?: ReadonlySet<string>
  /**
   * The exact figure of a `decimal` or `percent` column, under the same names
   * and dotted keys as `numbers` (D-333). A whole number in `numbers`
   * is exact already and needs no entry; a figure with neither is a double.
   */
  readonly exact?: ReadonlyMap<string, Fraction>
  /**
   * Each `date`, `time` and `instant`, keyed like `numbers` but never in it (D-335):
   * a point is not a figure, and an expression only subtracts one of its kind from
   * it or moves a date by days (D-471).
   */
  readonly points?: ReadonlyMap<string, Point>
  /**
   * The totals no row points at, and the sentence each says (D-465). Their figure is
   * zero in `numbers`; an identity naming one that would fail is `unchecked` with
   * this sentence instead, and one that holds over zero is proved.
   */
  readonly unfolded?: ReadonlyMap<string, string>
}

export type Verdict =
  | {
      readonly kind: 'PROVED' | 'FAILED'
      readonly left: number
      readonly right: number
      readonly difference: number
      readonly allowed: number
      /**
       * The currency both sides are in, when they are money — and then every
       * figure here is in its minor units, which is how a surface
       * prints `₪84.00` rather than `8400`.
       */
      readonly currency?: string | undefined
      /**
       * The two sides as the points they are, when the claim holds two dates,
       * times or instants (D-471) — `left` and `right` are then where each
       * falls, and `difference` is in days, minutes or milliseconds.
       */
      readonly points?: { readonly type: Point['type']; readonly left: string; readonly right: string } | undefined
    }
  /** The row cannot answer the question, and saying so is the third state. */
  | { readonly kind: 'UNCHECKED'; readonly reason: string }

/** A figure the evaluator arrived at, or the reason there is not one. */
export type Value =
  | {
      readonly kind: 'NUMBER'
      readonly value: number
      readonly currency: string | undefined
      /**
       * What this figure is in, as far as the arithmetic can say. `undefined` is not
       * an error until an `in` asks for it.
       */
      readonly unit: string | undefined
      /** The same figure exactly, when everything it was made of was exact (D-333). */
      readonly exact?: Fraction | undefined
    }
  | { readonly kind: 'UNKNOWN'; readonly reason: string }

/**
 * Put one row through one identity. Total: an empty column, a zero divisor, two
 * currencies or an overflow is `unchecked` with a printable reason, never a throw.
 */
export function evaluateIdentity(
  declaration: IdentityDeclaration,
  inputs: IdentityInputs,
  units: UnitTable = SEEDED_UNITS,
): Verdict {
  const equation = parseIdentity(declaration.expression)
  if ('problem' in equation) return { kind: 'UNCHECKED', reason: equation.problem }

  const dated = pointVerdict(equation, declaration.tolerance, inputs)
  if (dated !== undefined) return dated

  const left = evaluate(equation.left, inputs, units)
  if (left.kind === 'UNKNOWN') return { kind: 'UNCHECKED', reason: left.reason }
  const right = evaluate(equation.right, inputs, units)
  if (right.kind === 'UNKNOWN') return { kind: 'UNCHECKED', reason: right.reason }

  if (
    left.currency !== undefined &&
    right.currency !== undefined &&
    left.currency !== right.currency
  ) {
    return {
      kind: 'UNCHECKED',
      reason: `One side is in ${left.currency} and the other in ${right.currency}. Nothing here knows a rate between them.`,
    }
  }

  // A side in money is a figure a money column could hold (D-333): whole minor
  // units, halves away from zero. `1999 × (1 + 17%)` is 2338.83 agorot, compared
  // as 2339, so `exactly` means to the agora and a tolerance is in agorot.
  const money = left.currency !== undefined || right.currency !== undefined
  const l = money ? toWhole(left) : left
  const r = money ? toWhole(right) : right

  const difference =
    l.exact !== undefined && r.exact !== undefined
      ? fractionNumber(fractionAbs(fractionSub(l.exact, r.exact)))
      : Math.abs(l.value - r.value)
  const allowed = allowanceOf(declaration.tolerance, r.value)
  if (!Number.isFinite(difference) || !Number.isFinite(allowed)) {
    return { kind: 'UNCHECKED', reason: 'The arithmetic did not come out as a number.' }
  }

  const kind = difference <= allowed ? 'PROVED' : 'FAILED'
  if (kind === 'FAILED' && inputs.unfolded !== undefined) {
    const empty = columnsNamedBy(equation).find((name) => inputs.unfolded?.has(name))
    const reason = empty === undefined ? undefined : inputs.unfolded.get(empty)
    if (reason !== undefined) return { kind: 'UNCHECKED', reason }
  }
  const currency = left.currency ?? right.currency
  return { kind, left: l.value, right: r.value, difference, allowed, ...(currency === undefined ? {} : { currency }) }
}

/**
 * **A claim between two points** (D-471) — `next_review = last_reviewed
 * + 7 days` — or nothing when neither side is one, so the figures go on. Each
 * side is where its point falls, moved by its days; the tolerance is a number
 * of days (a percent of a date is nothing), and an empty point is `unchecked`.
 */
function pointVerdict(equation: Equation, tolerance: Tolerance, inputs: IdentityInputs): Verdict | undefined {
  const sides = [equation.left, equation.right].map((side) => {
    const shifted = shiftedPoint(side)
    const point = shifted === undefined ? undefined : inputs.points?.get(shifted.name)
    return { shifted, point }
  })
  const [l, r] = sides
  if (l === undefined || r === undefined) return undefined
  const present = l.point ?? r.point
  if (present === undefined) return undefined
  for (const [side, other] of [
    [l, r],
    [r, l],
  ] as const) {
    if (side.shifted === undefined) {
      const named = other.shifted?.name ?? ''
      return { kind: 'UNCHECKED', reason: lonePointProblem(named, present.type) }
    }
    if (side.point === undefined) {
      return {
        kind: 'UNCHECKED',
        reason: inputs.numbers.has(side.shifted.name)
          ? lonePointProblem(other.shifted?.name ?? side.shifted.name, present.type)
          : `This row has nothing in ${side.shifted.name}, so there is nothing to check.`,
      }
    }
    if (side.shifted.moved && side.point.type !== 'date') {
      return { kind: 'UNCHECKED', reason: movedPointProblem(side.shifted.name, side.point.type) }
    }
  }
  if (l.point === undefined || r.point === undefined || l.shifted === undefined || r.shifted === undefined) return undefined
  if (l.point.type !== r.point.type) {
    return { kind: 'UNCHECKED', reason: mixedSpanProblem(l.shifted.name, r.shifted.name, l.point.type, r.point.type) }
  }
  const type = l.point.type
  const left = l.point.ordinal + l.shifted.days
  const right = r.point.ordinal + r.shifted.days
  const difference = Math.abs(left - right)
  const allowed = tolerance.kind === 'ABSOLUTE' ? Math.abs(tolerance.amount) : 0
  return {
    kind: difference <= allowed ? 'PROVED' : 'FAILED',
    left,
    right,
    difference,
    allowed,
    points: { type, left: pointText(type, left), right: pointText(type, right) },
  }
}

/** Where a point falls, as it is stored and shown. */
function pointText(type: Point['type'], ordinal: number): string {
  switch (type) {
    case 'date':
      return dateOfOrdinal(ordinal)
    case 'time':
      return `${String(Math.floor(ordinal / 60)).padStart(2, '0')}:${String(ordinal % 60).padStart(2, '0')}`
    case 'instant':
      return new Date(ordinal).toISOString()
  }
}

/** A distance between two points of a claim, in what they are counted in. */
function pointDistance(type: Point['type'], amount: number): string {
  const unit = type === 'date' ? 'day' : type === 'time' ? 'minute' : 'millisecond'
  return `${figureText(amount)} ${unit}${amount === 1 ? '' : 's'}`
}

/** A money side, rounded to whole minor units with halves away from zero (D-333). */
export function toWhole(side: { readonly value: number; readonly exact?: Fraction | undefined }): {
  readonly value: number
  readonly exact?: Fraction | undefined
} {
  if (side.exact !== undefined) {
    const whole = roundHalfAway(side.exact.n, side.exact.d)
    return { value: Number(whole), exact: { n: whole, d: 1n } }
  }
  const whole = Math.sign(side.value) * Math.round(Math.abs(side.value))
  return { value: whole === 0 ? 0 : whole }
}

/** How far apart the two sides may be, in the units the row is stated in. */
export function allowanceOf(tolerance: Tolerance, right: number): number {
  return tolerance.kind === 'ABSOLUTE'
    ? Math.abs(tolerance.amount)
    : (Math.abs(right) * Math.abs(tolerance.percent)) / 100
}

/**
 * One expression against one row — a number with what it is in, or why not.
 * Shared with aggregates so there is one evaluator.
 */
export function evaluateExpression(
  expression: Expression,
  inputs: IdentityInputs,
  units: UnitTable = SEEDED_UNITS,
): Value {
  return evaluate(expression, inputs, units)
}

function evaluate(expression: Expression, inputs: IdentityInputs, units: UnitTable): Value {
  switch (expression.kind) {
    case 'NUMBER':
      return {
        kind: 'NUMBER',
        value: expression.value,
        currency: undefined,
        unit: undefined,
        exact: literalFraction(expression.value),
      }
    case 'DAYS':
      return {
        kind: 'NUMBER',
        value: expression.days,
        currency: undefined,
        unit: 'day',
        exact: { n: BigInt(expression.days), d: 1n },
      }
    case 'COLUMN': {
      const value = inputs.numbers.get(expression.name)
      const point = inputs.points?.get(expression.name)
      if (value === undefined && point !== undefined) {
        return { kind: 'UNKNOWN', reason: lonePointProblem(expression.name, point.type) }
      }
      if (value === undefined) {
        return {
          kind: 'UNKNOWN',
          reason: `This row has nothing in ${expression.name}, so there is nothing to check.`,
        }
      }
      return {
        kind: 'NUMBER',
        value,
        currency: inputs.currencies.get(expression.name),
        unit: inputs.units?.get(expression.name),
        exact:
          inputs.exact?.get(expression.name) ??
          (Number.isSafeInteger(value) ? { n: BigInt(value), d: 1n } : undefined),
      }
    }
    case 'NEGATE': {
      const of = evaluate(expression.of, inputs, units)
      if (of.kind === 'UNKNOWN') return of
      return {
        ...of,
        value: -of.value,
        exact: of.exact === undefined ? undefined : { n: -of.exact.n, d: of.exact.d },
      }
    }
    case 'IN': {
      const of = evaluate(expression.of, inputs, units)
      if (of.kind === 'UNKNOWN') return of
      if (of.unit === undefined) {
        return {
          kind: 'UNKNOWN',
          reason: `Nothing here says what to convert into ${expression.unit} — the figure on the left of the \`in\` carries no unit.`,
        }
      }
      const converted =
        expression.via === undefined
          ? convert(units, of.value, of.unit, expression.unit)
          : across(expression.via, of.value, of.unit, expression.unit, inputs, units)
      if ('problem' in converted) return { kind: 'UNKNOWN', reason: converted.problem }
      // A conversion's factor is a double, so the exact figure stops here.
      return { kind: 'NUMBER', value: converted.value, currency: of.currency, unit: expression.unit }
    }
    default: {
      const span = spanValue(expression, inputs)
      if (span !== undefined) return span
      const left = evaluate(expression.left, inputs, units)
      if (left.kind === 'UNKNOWN') return left
      const right = evaluate(expression.right, inputs, units)
      if (right.kind === 'UNKNOWN') return right
      return combine(expression.kind, left, right)
    }
  }
}

/**
 * `end - start` over two points of this row, as a span — hours for two times
 * or two instants, days for two dates, two times wrapping at midnight (D-335).
 * Nothing when the expression is not that, so the arithmetic goes on.
 */
function spanValue(expression: Expression, inputs: IdentityInputs): Value | undefined {
  const pair = spanPair(expression)
  if (pair === undefined) return undefined
  const end = inputs.points?.get(pair.end)
  const start = inputs.points?.get(pair.start)
  if (end === undefined && start === undefined) return undefined
  if (end === undefined || start === undefined) {
    const [other, present, name] =
      end === undefined ? [pair.end, start, pair.start] : [pair.start, end, pair.end]
    // A figure on the other side is a point used as one; nothing there is a row
    // that has not said yet.
    if (inputs.numbers.has(other) && present !== undefined) {
      return { kind: 'UNKNOWN', reason: lonePointProblem(name, present.type) }
    }
    return { kind: 'UNKNOWN', reason: `This row has nothing in ${other}, so there is nothing to check.` }
  }
  if (end.type !== start.type) {
    return { kind: 'UNKNOWN', reason: mixedSpanProblem(pair.end, pair.start, end.type, start.type) }
  }
  if (pair.moved && end.type !== 'date') {
    return { kind: 'UNKNOWN', reason: movedPointProblem(pair.end, end.type) }
  }
  // Either end moved by whole days (D-471) is the span plus the days between.
  const exact = spanBetween(end.type, end.ordinal + pair.days, start.ordinal)
  return {
    kind: 'NUMBER',
    value: fractionNumber(exact),
    currency: undefined,
    unit: SPAN_UNITS[end.type],
    exact: reduce(exact),
  }
}

/**
 * One conversion through a declared fact, for one row (D-225) — the row's own
 * bridge, so each recipe line reaches its own ingredient's density. No answer is a
 * sentence, so `unchecked` (in an aggregate, the whole fold, D-224).
 */
function across(
  via: string,
  value: number,
  from: string,
  to: string,
  inputs: IdentityInputs,
  units: UnitTable,
): { readonly value: number } | { readonly problem: string } {
  // The bridge is demanded only when a dimension is crossed: a line already in
  // grams must not go `unchecked`, and take an aggregate's total with it (D-224),
  // because its ingredient has no density.
  const direct = conversionBetween(units, from, to)
  if ('factor' in direct) return { value: value * direct.factor }

  const amount = inputs.numbers.get(via)
  if (amount === undefined) {
    return {
      problem: `This row has nothing in ${via}, so there is no fact here to convert ${from} into ${to} through.`,
    }
  }
  const held = inputs.units?.get(via)
  const per = inputs.per?.get(via)
  if (held === undefined || per === undefined) {
    return {
      problem: `${via} is not declared as one unit per another, so nothing here says what it converts between.`,
    }
  }
  return convertAcross(units, value, from, to, { amount, unit: held, per })
}

function combine(
  kind: 'ADD' | 'SUBTRACT' | 'MULTIPLY' | 'DIVIDE',
  left: { value: number; currency: string | undefined; unit: string | undefined; exact?: Fraction | undefined },
  right: { value: number; currency: string | undefined; unit: string | undefined; exact?: Fraction | undefined },
): Value {
  if (
    left.currency !== undefined &&
    right.currency !== undefined &&
    left.currency !== right.currency
  ) {
    return {
      kind: 'UNKNOWN',
      reason: `${left.currency} and ${right.currency} meet in one sum, and nothing here knows a rate between them.`,
    }
  }
  const currency = left.currency ?? right.currency
  const unit = unitAfter(kind, left.unit, right.unit)

  const exactly = (operate: (a: Fraction, b: Fraction) => Fraction, fallback: number): Value => {
    const owned = kind === 'DIVIDE' ? left.currency : currency
    if (left.exact === undefined || right.exact === undefined) {
      return { kind: 'NUMBER', value: fallback, currency: owned, unit }
    }
    const exact = operate(left.exact, right.exact)
    return { kind: 'NUMBER', value: fractionNumber(exact), currency: owned, unit, exact }
  }

  switch (kind) {
    case 'ADD':
      return exactly(fractionAdd, left.value + right.value)
    case 'SUBTRACT':
      return exactly(fractionSub, left.value - right.value)
    case 'MULTIPLY':
      return exactly(fractionMul, left.value * right.value)
    case 'DIVIDE':
      if (right.value === 0 || right.exact?.n === 0n) {
        return { kind: 'UNKNOWN', reason: 'Something in this row divides by zero.' }
      }
      return exactly(fractionDiv, left.value / right.value)
  }
}

/* ------------------------------------------------ exact, beside the double */

/**
 * A literal's exact figure, read through its shortest printed form — the digits
 * somebody typed. One that prints with an exponent has none.
 */
function literalFraction(value: number): Fraction | undefined {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(String(value))
  if (match === null) return undefined
  const fraction = match[3] ?? ''
  const n = BigInt(`${match[2] ?? '0'}${fraction}`)
  return reduce({ n: match[1] === '-' ? -n : n, d: 10n ** BigInt(fraction.length) })
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) [x, y] = [y, x % y]
  return x
}

function reduce(f: Fraction): Fraction {
  if (f.n === 0n) return { n: 0n, d: 1n }
  const sign = f.d < 0n ? -1n : 1n
  const g = gcd(f.n, f.d)
  return { n: (sign * f.n) / g, d: (sign * f.d) / g }
}

function fractionAdd(a: Fraction, b: Fraction): Fraction {
  return reduce({ n: a.n * b.d + b.n * a.d, d: a.d * b.d })
}

function fractionSub(a: Fraction, b: Fraction): Fraction {
  return reduce({ n: a.n * b.d - b.n * a.d, d: a.d * b.d })
}

function fractionMul(a: Fraction, b: Fraction): Fraction {
  return reduce({ n: a.n * b.n, d: a.d * b.d })
}

function fractionDiv(a: Fraction, b: Fraction): Fraction {
  return reduce({ n: a.n * b.d, d: a.d * b.n })
}

function fractionAbs(a: Fraction): Fraction {
  return a.n < 0n ? { n: -a.n, d: a.d } : a
}

/** The nearest double — whole part and remainder apart, so a large figure keeps its digits. */
function fractionNumber(a: Fraction): number {
  const whole = a.n / a.d
  return Number(whole) + Number(a.n - whole * a.d) / Number(a.d)
}

/**
 * What the result of one operation is in, or `undefined` where this file will not
 * say (D-223). Deliberately not dimensional analysis: it only decides whether an
 * `in` has something to convert, and `4 * protein_g = kcal` is right though the 4
 * is kcal/g and nothing declares it. A sum keeps the unit both sides agree on, a
 * product the unit of its one side that has one.
 */
function unitAfter(
  kind: 'ADD' | 'SUBTRACT' | 'MULTIPLY' | 'DIVIDE',
  left: string | undefined,
  right: string | undefined,
): string | undefined {
  if (kind === 'ADD' || kind === 'SUBTRACT') {
    if (left === undefined) return right
    if (right === undefined) return left
    return left === right ? left : undefined
  }
  if (kind === 'DIVIDE') return right === undefined ? left : undefined
  if (left === undefined) return right
  return right === undefined ? left : undefined
}

/* --------------------------------------------------------- saying it aloud */

/** `± 2`, `± 2%`, or `exactly`. The artefact writes this and reads it back. */
export function toleranceText(tolerance: Tolerance, figure: (value: number) => string = figureText): string {
  if (tolerance.kind === 'RELATIVE') return `± ${figureText(tolerance.percent)}%`
  return tolerance.amount === 0 ? 'exactly' : `± ${figure(tolerance.amount)}`
}

/** The other direction. `undefined` when the cell is not one of the three. */
export function readTolerance(text: string): Tolerance | undefined {
  const cleaned = text.replace(/±/g, '').replace(/\s+/g, '').toLowerCase()
  if (cleaned === '' || cleaned === 'exactly' || cleaned === 'exact' || cleaned === '0') {
    return { kind: 'ABSOLUTE', amount: 0 }
  }
  const relative = cleaned.endsWith('%')
  const amount = Number(relative ? cleaned.slice(0, -1) : cleaned)
  if (!Number.isFinite(amount) || amount < 0) return undefined
  return relative ? { kind: 'RELATIVE', percent: amount } : { kind: 'ABSOLUTE', amount }
}

/**
 * One line about what a row did, for a plugin answer or a screen. Figures print as
 * the balance prints them (D-232), so the sentence and the picture agree.
 */
export function verdictSentence(
  declaration: IdentityDeclaration,
  verdict: Verdict,
  figure: (value: number) => string = figureIn(verdict.kind === 'UNCHECKED' ? undefined : verdict.currency),
): string {
  if (verdict.kind === 'UNCHECKED') return `${declaration.name}: unchecked — ${verdict.reason}`
  if (verdict.points !== undefined) {
    // Two points are said as the points they are (D-471), never as ordinals.
    const type = verdict.points.type
    const sides = `${verdict.points.left} against ${verdict.points.right}`
    const off = pointDistance(type, verdict.difference)
    if (verdict.kind === 'PROVED') {
      return verdict.difference === 0
        ? `${declaration.name}: proved — ${sides}.`
        : `${declaration.name}: proved — ${sides}, off by ${off} of an allowed ${pointDistance(type, verdict.allowed)}.`
    }
    return `${declaration.name}: failed — ${sides}, off by ${off} where ${pointDistance(type, verdict.allowed)} ${verdict.allowed === 1 ? 'is' : 'are'} allowed.`
  }
  const sides = `${figure(verdict.left)} against ${figure(verdict.right)}`
  if (verdict.kind === 'PROVED') {
    return verdict.allowed === 0
      ? `${declaration.name}: proved — ${sides}.`
      : `${declaration.name}: proved — ${sides}, off by ${figure(verdict.difference)} of an allowed ${figure(verdict.allowed)}.`
  }
  return `${declaration.name}: failed — ${sides}, off by ${figure(verdict.difference)} where ${figure(verdict.allowed)} is allowed.`
}

/**
 * A figure kept as its fraction, printed as the percent it is — `0.55` is
 * `55%` — for a check over percents alone (D-402): the person wrote 55%.
 */
export function percentText(value: number): string {
  return `${figureText(value * 100)}%`
}

/**
 * How a verdict's figures print: as money when its sides were money (they are minor
 * units, so `8400` means ₪84.00), else as `figureText`. A figure that is not whole
 * minor units (a percent tolerance's allowance) keeps `figureText` over the major unit.
 */
export function figureIn(currency: string | undefined): (value: number) => string {
  if (currency === undefined) return figureText
  const scale = 10 ** minorUnitDigits(currency)
  return (value) =>
    Number.isSafeInteger(value) ? formatMoney(money(value, currency)) : `${currency} ${figureText(value / scale)}`
}

/**
 * One figure, as a surface prints it: six significant digits at most, so an
 * identity over reals shows `61.6`, not `61.599999999999994`. Shared with the
 * balance (D-232), so there is one rounding.
 */
export function figureText(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  const rounded = Number(value.toPrecision(6))
  return String(rounded)
}


/**
 * The columns an identity may name, as a set, for a caller that has to judge
 * one before the declaration exists.
 */
export function isIdentityType(column: Pick<ColumnDeclaration, 'type'>): boolean {
  return (IDENTITY_TYPES as readonly string[]).includes(column.type)
}

/**
 * An expression with one of its own columns renamed.
 *
 * `from` as a name of this format, and as the link half of a hop —
 * `from.kcal` reads through the renamed link — but never as the column half of
 * somebody else's hop (`ingredient.from` is the other format's), and never as
 * the unit after `in`, which only looks like a name.
 */
export function renameInExpression(text: string, from: string, to: string): string {
  // A column name is `[a-z][a-z0-9_]*`, so it carries nothing a pattern reads.
  const name = /^[a-z][a-z0-9_]*$/.test(from) ? from : undefined
  if (name === undefined) return text
  return text.replace(new RegExp(`(?<![a-z0-9_.])(?<!\\bin\\s+)${name}(?![a-z0-9_])`, 'g'), to)
}
