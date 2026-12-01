/**
 * **Dimension and conversion — the engine's half of a unit** (D-223).
 * The engine converts inside a dimension; a factor that crosses one (a density)
 * is a column somebody declared, never a constant here (D-225).
 * The table is seeded rows in the document, so a convention (a tablespoon is
 * 20 ml in Australia) stays visible and editable (D-212, D-114).
 * Conversion happens only where asked (`identity.ts`'s `in`): sums are never
 * dimension-checked, because `4*protein_g + … = kcal` is correct.
 */

/**
 * What a unit measures — physics, not one pack's needs. `COUNT` holds only
 * `each`: what a clove weighs is a fact about garlic, not a conversion.
 */
export const DIMENSIONS = ['MASS', 'VOLUME', 'LENGTH', 'TIME', 'ENERGY', 'COUNT', 'RATIO'] as const

export type Dimension = (typeof DIMENSIONS)[number]

/** What each dimension counts in. Every `perBase` below is a multiple of these. */
export const BASE_UNITS: Readonly<Record<Dimension, string>> = {
  MASS: 'g',
  VOLUME: 'ml',
  LENGTH: 'mm',
  TIME: 's',
  ENERGY: 'kJ',
  COUNT: 'each',
  // A part of a whole (D-257). The percent is the base because it is
  // what a fee schedule prints; a basis point is a hundredth of one.
  RATIO: '%',
}

/**
 * `SEEDED` is one this build shipped; `USER` is one somebody added. The split lets
 * a later build fix a seeded factor without overwriting a person's (D-212).
 */
export type UnitOrigin = 'SEEDED' | 'USER'

/** One unit the document knows. */
export interface UnitRow {
  /** `kg`, `tbsp`, `µg` — written in a declaration and after an `in`. */
  readonly symbol: string
  readonly dimension: Dimension
  /**
   * How many of this dimension's base units one of these is. `kg` is `1000`.
   * A plain `number` is safe: a `money` column carries no unit (`columnRejection`
   * refuses one), so this multiply never reaches an amount (D-003).
   */
  readonly perBase: number
  readonly origin: UnitOrigin
  /** What it is, or which convention it follows. Prose, stored, never parsed. */
  readonly note: string
}

export type UnitTable = readonly UnitRow[]

/**
 * `kg`, `µg`, `tbsp` — no space, no arithmetic: a symbol is read back out of an
 * identity's text, where a space ends the token and `-` subtracts. Case is kept
 * (`mg` and `Mg` are a thousandfold apart).
 */
const SYMBOL_PATTERN = /^[\p{L}%°][\p{L}\p{N}%°_]*$/u

const MAX_SYMBOL_LENGTH = 16

/** Why this row cannot be a unit, in a sentence, or nothing. */
export function unitRejection(row: UnitRow): string | undefined {
  if (row.symbol.trim() === '') return 'A unit needs a symbol.'
  if (!SYMBOL_PATTERN.test(row.symbol)) {
    return `${row.symbol} is not a usable unit symbol. Use letters and digits with no spaces and no arithmetic — g, kg, µg, tbsp.`
  }
  if (row.symbol.length > MAX_SYMBOL_LENGTH) {
    return `The unit symbol ${row.symbol} is longer than ${MAX_SYMBOL_LENGTH} characters.`
  }
  if (!(DIMENSIONS as readonly string[]).includes(row.dimension)) {
    return `The unit ${row.symbol} measures ${String(row.dimension)}, which is not one of ${DIMENSIONS.join(', ')}.`
  }
  if (!Number.isFinite(row.perBase) || row.perBase <= 0) {
    return `The unit ${row.symbol} needs to say how many ${BASE_UNITS[row.dimension]} one of them is, as a number above zero.`
  }
  return undefined
}

/* ------------------------------------------------------------- the seeding */

function seeded(
  dimension: Dimension,
  symbol: string,
  perBase: number,
  note = '',
): UnitRow {
  return { symbol, dimension, perBase, origin: 'SEEDED', note }
}

/**
 * What a new document is seeded with, and what a caller holding no document
 * falls back to. Every factor is exact to full precision or its note names it a
 * convention a person may change. `in` asks for a conversion, so the inch can
 * never be a unit here.
 */
export const SEEDED_UNITS: UnitTable = [
  // Mass. The base is the gram because it is what a label prints.
  seeded('MASS', 'µg', 0.000001),
  seeded('MASS', 'mcg', 0.000001, 'The same as µg, for a keyboard without one.'),
  seeded('MASS', 'mg', 0.001),
  seeded('MASS', 'g', 1),
  seeded('MASS', 'kg', 1000),
  seeded('MASS', 'oz', 28.349523125, 'The avoirdupois ounce, exact by definition.'),
  seeded('MASS', 'lb', 453.59237, 'Exact by definition.'),

  // Volume.
  seeded('VOLUME', 'ml', 1),
  seeded('VOLUME', 'cl', 10),
  seeded('VOLUME', 'dl', 100),
  seeded('VOLUME', 'l', 1000),
  seeded('VOLUME', 'tsp', 5, 'A convention, not a definition. The metric teaspoon.'),
  seeded('VOLUME', 'tbsp', 15, 'A convention, not a definition. 20 ml in Australia — change this row if that is your kitchen.'),
  seeded('VOLUME', 'cup', 240, 'A convention, not a definition. The US legal cup; a metric cup is 250.'),
  seeded('VOLUME', 'floz', 29.5735295625, 'The US fluid ounce. The imperial one is 28.4131.'),

  // Length.
  seeded('LENGTH', 'mm', 1),
  seeded('LENGTH', 'cm', 10),
  seeded('LENGTH', 'm', 1000),
  seeded('LENGTH', 'km', 1000000),

  // Time.
  seeded('TIME', 's', 1),
  seeded('TIME', 'min', 60),
  seeded('TIME', 'h', 3600),
  seeded('TIME', 'day', 86400),
  seeded('TIME', 'week', 604800),

  // Energy. The base is the kilojoule because the calorie is defined from it
  // and not the other way round, so every factor here stays exact.
  seeded('ENERGY', 'kJ', 1),
  seeded('ENERGY', 'kj', 1, 'The same as kJ, because a label prints it both ways.'),
  seeded('ENERGY', 'kcal', 4.184, 'The thermochemical calorie, exact by definition.'),

  // Count. One and only one, and the reason is in `DIMENSIONS` above.
  seeded('COUNT', 'each', 1),

  // Ratio (D-257). Nothing converts a ratio into money: a money column has no
  // unit (D-223). Per mille is absent because `‰` fails the symbol rule.
  seeded('RATIO', '%', 1, 'Parts per hundred. The base of the dimension.'),
  seeded('RATIO', 'bp', 0.01, 'A basis point, a hundredth of a percent.'),
]

/* --------------------------------------------------------- the conversion */

/** The row for a symbol, or nothing. Exact, because `mg` is not `Mg`. */
export function unitNamed(units: UnitTable, symbol: string): UnitRow | undefined {
  return units.find((each) => each.symbol === symbol)
}

/**
 * A conversion, or the sentence explaining why there is not one — never a throw,
 * since every caller puts the answer beside a field or into a verdict (D-219).
 */
type Conversion =
  | { readonly factor: number }
  | { readonly problem: string }

/**
 * How many `to` one `from` is, against the units this document knows. Across
 * dimensions it names the missing fact and says it belongs in a column.
 */
export function conversionBetween(units: UnitTable, from: string, to: string): Conversion {
  if (from === to) return { factor: 1 }

  const source = unitNamed(units, from)
  if (source === undefined) return { problem: unknownUnit(units, from) }
  const target = unitNamed(units, to)
  if (target === undefined) return { problem: unknownUnit(units, to) }

  if (source.dimension !== target.dimension) {
    return {
      problem: `${from} measures ${word(source.dimension)} and ${to} measures ${word(target.dimension)}. A factor between them — ${bridge(source.dimension, target.dimension)} — is a fact about the thing being measured rather than about the units, so it belongs in a column of this format rather than in the app.`,
    }
  }

  const factor = source.perBase / target.perBase
  if (!Number.isFinite(factor) || factor === 0) {
    return { problem: `The factor between ${from} and ${to} did not come out as a number.` }
  }
  return { factor }
}

/**
 * A figure and what it is in — what a `quantity` column holds (D-225). Two cells
 * in the table, one value here, so the unit never travels apart from the figure.
 */
export interface Quantity {
  readonly amount: number
  readonly unit: string
}

/**
 * The fact that crosses a dimension, as a person declared it: **one `per` is
 * `amount` of `unit`** (D-225). `{ amount: 0.94, unit: 'g', per: 'ml' }` is a
 * density. Both symbols come from the column's own declaration.
 */
interface Ratio {
  readonly amount: number
  readonly unit: string
  readonly per: string
}

/** The dimension a symbol measures, or nothing if this document has no such unit. */
export function dimensionOf(units: UnitTable, symbol: string): Dimension | undefined {
  return unitNamed(units, symbol)?.dimension
}

/**
 * A conversion that may cross a dimension, given the declared fact that crosses
 * it (D-225). The ratio is used only when the dimensions differ, so one identity
 * answers both `150 g` and `200 ml` rows; it works in either direction.
 */
export function convertAcross(
  units: UnitTable,
  value: number,
  from: string,
  to: string,
  ratio: Ratio,
): { readonly value: number } | { readonly problem: string } {
  const direct = conversionBetween(units, from, to)
  if ('factor' in direct) {
    // Same dimension: consulting the ratio here would apply a second factor.
    return { value: value * direct.factor }
  }

  const source = dimensionOf(units, from)
  const target = dimensionOf(units, to)
  if (source === undefined || target === undefined) return direct

  const held = dimensionOf(units, ratio.unit)
  const per = dimensionOf(units, ratio.per)
  if (held === undefined) return { problem: unknownUnit(units, ratio.unit) }
  if (per === undefined) return { problem: unknownUnit(units, ratio.per) }

  if (ratio.amount === 0 || !Number.isFinite(ratio.amount)) {
    return {
      problem: `The figure bridging ${word(source)} and ${word(target)} is ${String(ratio.amount)} ${ratio.unit} per ${ratio.per}, which nothing can be converted through.`,
    }
  }

  // Forward: the figure is in the dimension the ratio is *per*, and multiplying
  // by it lands in the dimension the ratio is *of*.
  if (source === per && target === held) {
    const into = convert(units, value, from, ratio.per)
    if ('problem' in into) return into
    return finish(units, into.value * ratio.amount, ratio.unit, to)
  }
  // Backward, and it is the same fact read the other way.
  if (source === held && target === per) {
    const into = convert(units, value, from, ratio.unit)
    if ('problem' in into) return into
    return finish(units, into.value / ratio.amount, ratio.per, to)
  }

  return {
    problem: `${ratio.unit} per ${ratio.per} relates ${word(held)} and ${word(per)}, and this converts ${word(source)} into ${word(target)}. It is the wrong fact for the crossing — ${bridge(source, target)} is what this needs.`,
  }
}

function finish(
  units: UnitTable,
  value: number,
  from: string,
  to: string,
): { readonly value: number } | { readonly problem: string } {
  const converted = convert(units, value, from, to)
  if ('problem' in converted) return converted
  if (!Number.isFinite(converted.value)) {
    return { problem: `The conversion into ${to} did not come out as a number.` }
  }
  return converted
}

/** The converted figure, or the sentence saying there is no converting it. */
export function convert(
  units: UnitTable,
  value: number,
  from: string,
  to: string,
): { readonly value: number } | { readonly problem: string } {
  const conversion = conversionBetween(units, from, to)
  if ('problem' in conversion) return conversion
  const converted = value * conversion.factor
  if (!Number.isFinite(converted)) {
    return { problem: `${value} ${from} in ${to} did not come out as a number.` }
  }
  return { value: converted }
}

/** `mass`, `volume` — the dimension as a person says it. */
export function word(dimension: Dimension): string {
  return dimension.toLowerCase()
}

/** What a document would have to know to cross these two dimensions, named as the thing. */
function bridge(from: Dimension, to: Dimension): string {
  const pair = [from, to].sort().join('-')
  switch (pair) {
    case 'MASS-VOLUME':
      return 'a density'
    case 'COUNT-MASS':
      return 'what one of them weighs'
    case 'COUNT-VOLUME':
      return 'what one of them measures'
    case 'ENERGY-MASS':
      return 'an energy density'
    default:
      return 'a factor'
  }
}

function unknownUnit(units: UnitTable, symbol: string): string {
  const known = units.map((each) => each.symbol)
  const near = known.filter((each) => each.toLowerCase() === symbol.toLowerCase())
  if (near.length > 0) {
    return `This document has no unit called ${symbol}. It has ${near.join(' and ')}, and a unit symbol is read exactly as written — mg and Mg are a thousand apart.`
  }
  return `This document has no unit called ${symbol}. Add it, saying what it measures and how many of that dimension's base unit one of them is — ${known.length === 0 ? 'this document knows none at all' : `it knows ${known.slice(0, 8).join(', ')}`}.`
}

/** The units of one dimension, smallest first — the order a picker shows. */
export function unitsOf(units: UnitTable, dimension: Dimension): UnitTable {
  return units
    .filter((each) => each.dimension === dimension)
    .slice()
    .sort((a, b) => a.perBase - b.perBase || a.symbol.localeCompare(b.symbol))
}
