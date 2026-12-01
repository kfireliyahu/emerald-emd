/**
 * **A pack's formats: read anywhere, written only through the pack** (D-269).
 * Every generic row write refuses in one sentence naming where to go; reads stay open
 * (D-214). A person may add columns and claims but never change or drop the pack's.
 * The lock sits in the generic callers, never in the row functions, which the pack's
 * own code writes through. It is kept in the document (`pack:`, `written:`,
 * `pack columns:`), not derived from pack code the engine-only server never loads.
 */

import { labelColumn, type ColumnDeclaration, type FormatDeclaration } from './declaration.ts'
import { constraintKey } from './constraint.ts'
import { rollupText } from './rollup.ts'
import { ruleSetText } from './rule.ts'
import { Format } from './format.ts'

/** Who owns a format, and where its rows are written instead. */
export interface FormatOwner {
  /** The pack's name: `ledger`. */
  readonly pack: string
  /**
   * Where the rows are written, as the pack says it — the tail of the refusal:
   * *on the Categories screen, or with `create_category`*.
   */
  readonly written: string
  /** The columns the pack declared. Any other column is a person's own. */
  readonly columns: readonly string[]
}

/** Why a generic surface may not write this format's rows, or nothing. */
export function rowWriteRefusal(format: Format): string | undefined {
  const owner = format.declaration.owner
  if (owner === undefined) return undefined
  return (
    `${format.declaration.title} belongs to the ${owner.pack} pack, so its rows are written only ` +
    `through it — ${owner.written}. Reading them here is fine.`
  )
}

/**
 * The same for a person on a screen: the places without the tools, so *on the Debts
 * screen, or with a tool* reads *on the Debts screen*, and tools alone read *in the
 * pack's own screens*.
 */
export function rowWriteRefusalOnScreen(format: Format): string | undefined {
  const owner = format.declaration.owner
  if (owner === undefined) return undefined
  const places = owner.written
    .split(/,\s*(?:or\s+)?|\s+or\s+/)
    .map((each) => each.trim())
    .filter((each) => each !== '' && !each.includes('`'))
  const where =
    places.length === 0
      ? `in the ${owner.pack} pack's own screens`
      : places.length === 1
        ? (places[0] ?? '')
        : `${places.slice(0, -1).join(', ')} or ${places.at(-1) ?? ''}`
  return `${format.declaration.title} belongs to the ${owner.pack} pack, so its rows are written only through it — ${where}. Reading them here is fine.`
}

/** Why a generic surface may not delete this format, or nothing. */
export function deleteFormatRefusal(format: Format): string | undefined {
  const owner = format.declaration.owner
  if (owner === undefined) return undefined
  return `${format.declaration.title} belongs to the ${owner.pack} pack, and only the pack can take it away.`
}

/**
 * Why a generic surface may not turn `before` into `after`, or nothing. Anything the
 * format held stays: a generic surface cannot tell which of it was the pack's.
 */
export function declarationChangeRefusal(
  before: Format,
  after: FormatDeclaration,
): string | undefined {
  const owner = before.declaration.owner
  if (owner === undefined) return undefined
  const whose = `${before.declaration.title} belongs to the ${owner.pack} pack`

  if (!sameOwner(owner, after.owner)) {
    return `${whose}, and which pack owns a format is the pack's to say.`
  }
  for (const name of owner.columns) {
    const was = before.column(name)
    if (was === undefined) continue
    const now = Format.of(after).column(name)
    if (now === undefined) {
      return `${whose}, and ${name} is one of its columns, so it stays. A column of your own can go.`
    }
    if (!sameColumn(was, now)) {
      return `${whose}, and ${name} is one of its columns, so it stays as the pack declared it. Add a column of your own instead.`
    }
  }
  // Columns move freely, but a text column moved ahead of the naming one would
  // rename every entry where it is read back — links, pickers, headings (D-332).
  const naming = labelColumn(before.declaration)?.name
  if (naming !== undefined && owner.columns.includes(naming) && labelColumn(after)?.name !== naming) {
    return `${whose}, and its entries are called by their ${naming}, so ${naming} stays its first text column.`
  }

  const kept = (
    kind: string,
    was: readonly string[],
    now: readonly string[],
  ): string | undefined => {
    const missing = was.find((each) => !now.includes(each))
    return missing === undefined ? undefined : `${whose}, and ${kind} ${missing} stays as it is.`
  }
  return (
    kept(
      'the constraint',
      (before.declaration.constraints ?? []).map(constraintKey),
      (after.constraints ?? []).map(constraintKey),
    ) ??
    kept(
      'the claim',
      before.declaration.identities.map((each) => `${each.name}: ${each.expression}`),
      after.identities.map((each) => `${each.name}: ${each.expression}`),
    ) ??
    kept(
      'the aggregate',
      before.declaration.aggregates.map((each) => JSON.stringify(each)),
      after.aggregates.map((each) => JSON.stringify(each)),
    ) ??
    kept(
      'the rollup',
      (before.declaration.rollups ?? []).map((each) => `${each.name}: ${rollupText(each)}`),
      (after.rollups ?? []).map((each) => `${each.name}: ${rollupText(each)}`),
    ) ??
    kept(
      'the rule set',
      (before.declaration.ruleSets ?? []).map((each) => `${each.name}: ${ruleSetText(each)}`),
      (after.ruleSets ?? []).map((each) => `${each.name}: ${ruleSetText(each)}`),
    )
  )
}

export function sameOwner(a: FormatOwner | undefined, b: FormatOwner | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return (
    a.pack === b.pack &&
    a.written === b.written &&
    a.columns.length === b.columns.length &&
    a.columns.every((each, index) => b.columns[index] === each)
  )
}

function sameColumn(a: ColumnDeclaration, b: ColumnDeclaration): boolean {
  return JSON.stringify(normal(a)) === JSON.stringify(normal(b))
}

/** A column with its optional fields spelled out, so an absent and an undefined agree. */
function normal(column: ColumnDeclaration): unknown {
  return {
    name: column.name,
    type: column.type,
    unit: column.unit ?? null,
    per: column.per ?? null,
    scale: column.scale ?? null,
    required: column.required,
    unique: column.unique === true,
    values: column.values,
    minimum: column.minimum ?? null,
    maximum: column.maximum ?? null,
    target: column.target ?? null,
    note: column.note,
  }
}
