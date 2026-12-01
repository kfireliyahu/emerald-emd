/** Reading a `declare_format` call's arguments into a declaration: columns, aggregates, constraints, rule sets, rollups and identities, and what is wrong with them. Split from tools/formats.ts (M67 U9). */

import { type ReconcilePlan } from '@/domain/format/reconcile.ts'
import { identity, readTolerance, type IdentityDeclaration } from '@/domain/format/identity.ts'
import { type StoredValue } from '@/domain/format/row.ts'
import { column, COLUMN_TYPES, type ColumnDeclaration, type ColumnType, DECLARATION_LANGUAGE, type FormatDeclaration, isLinkType, tableNameFor } from '@/domain/format/declaration.ts'
import { type DeclarationProblem, declarationProblems } from '@/domain/format/declarationProblems.ts'
import { parseConstraint, type RowConstraint } from '@/domain/format/constraint.ts'
import { parseRollup, type RollupDeclaration } from '@/domain/format/rollup.ts'
import { listFormats, planFor, unreadableFormats } from '@/data/repositories/formatRepository.ts'
import { parseRuleSet, type RuleSetDeclaration } from '@/domain/format/rule.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { danglingLinks as danglingLinksIn, type FormatIndex } from '@/data/repositories/formatJoinRepository.ts'
import { aggregate, AGGREGATE_KINDS, parseFilter, type AggregateDeclaration, type AggregateFilter, type AggregateKind } from '@/domain/format/aggregate.ts'
import { parseFoundBy, type FoundBy } from '@/domain/format/foundBy.ts'
import { type Result } from '@/core/result.ts'
import { type Document } from '../../document.ts'
import { paragraphs, plural, section, table, verb } from '../../format.ts'
import { type DerivedDeclaration } from '@/domain/format/derived.ts'
import { ToolInputError, optionalString, type Args } from '../tool.ts'
import type { DeclareArgs } from './declare.ts'
import { COLUMNS_MAX } from './resolve.ts'
import { columnRow, constraintsText, derivedOfOffered, derivedText, identitiesText, rollupsText, ruleSetsText, variantsText } from './text.ts'
import { Format } from '@/domain/format/format.ts'

// --- declare_format ---------------------------------------------------------

/**
 * The keys a column object may carry.
 *
 * **An unknown one refuses the declaration rather than being dropped**, which
 * is D-217's rule about row keys applied one level up and for the same reason:
 * a caller that sent `enum: [...]` instead of `values` believes it declared an
 * enum, and a text column that silently arrived instead would be wrong in every
 * row anybody ever puts in it.
 */
const COLUMN_KEYS = [
  'name',
  'type',
  'target',
  'unit',
  'per',
  'required',
  'unique',
  'scale',
  'values',
  'minimum',
  'maximum',
  'note',
  'found_by',
]

const AGGREGATE_KEYS = [
  'name',
  'of',
  'over_format',
  'over_column',
  'every',
  'works_out',
  'unit',
  'where',
  'by',
  'note',
]

export interface DeclarePlan {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly reconcile: ReconcilePlan | undefined
}

/**
 * The two slips forgiven here, and they are D-217's two.
 *
 * A number sent as a string and an enum member in the wrong case are
 * unambiguous — nothing else could have been meant — and the line is that a
 * coercion may never change *which* value was meant. Everything else is
 * refused by naming what was expected, because the reader of that sentence is a
 * model about to try again.
 */
function boundValue(value: unknown, key: string, column: string): Result<number | undefined, string> {
  if (value === undefined || value === null) return { ok: true, value: undefined }
  const number = typeof value === 'string' ? Number(value.trim()) : value
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    return { ok: false, error: `The column ${column} has a ${key} of ${String(value)}, which is not a number.` }
  }
  return { ok: true, value: number }
}

function columnTypeOf(value: unknown, column: string): Result<ColumnType, string> {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const type = COLUMN_TYPES.find((each) => each === text)
  if (type === undefined) {
    return {
      ok: false,
      error:
        `The column ${column} has type ${JSON.stringify(value)}. It has to be one of ` +
        `${COLUMN_TYPES.join(', ')}.`,
    }
  }
  return { ok: true, value: type }
}

/** One offered column object as a declared column, or the sentence saying why not. */
export function columnOf(offered: unknown, index: number): Result<ColumnDeclaration, string> {
  const where = `Column ${String(index + 1)}`
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not an object of column properties.` }
  }
  const entry = offered as Record<string, unknown>

  const rawName = entry['name']
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (name === '') return { ok: false, error: `${where} has no name.` }

  const unknown = Object.keys(entry).filter((key) => !COLUMN_KEYS.includes(key))
  if (unknown.length > 0) {
    return {
      ok: false,
      error:
        `The column ${name} was given ${unknown.join(', ')}, which ${verb(unknown.length, 'is', 'are')} ` +
        `not part of a column. A column has ${COLUMN_KEYS.join(', ')}.`,
    }
  }

  const type = columnTypeOf(entry['type'], name)
  if (!type.ok) return type

  const minimum = boundValue(entry['minimum'], 'minimum', name)
  if (!minimum.ok) return minimum
  const maximum = boundValue(entry['maximum'], 'maximum', name)
  if (!maximum.ok) return maximum

  const rawValues = entry['values']
  if (rawValues !== undefined && !Array.isArray(rawValues)) {
    return { ok: false, error: `The column ${name} has \`values\` that are not a list.` }
  }
  const values = (rawValues ?? []).map((each) => (typeof each === 'string' ? each.trim() : String(each)))

  const rawUnit = entry['unit']
  const unit = typeof rawUnit === 'string' && rawUnit.trim() !== '' ? rawUnit.trim() : undefined

  // The other half of a ratio (U4c, D-225). Refused rather than dropped when it
  // is not text, for the reason every other key here is: a caller that sent one
  // believes it declared a bridge, and a column that quietly arrived without it
  // would be a `via` that resolves to nothing on every row.
  const rawPer = entry['per']
  const per = typeof rawPer === 'string' && rawPer.trim() !== '' ? rawPer.trim() : undefined

  // The places a `decimal` keeps (M24 U6, D-257). A number sent as a string is
  // D-217's forgiven slip; anything else is refused rather than dropped, since
  // a decimal without its scale is a column that cannot be made.
  const rawScale = entry['scale']
  const scale =
    rawScale === undefined || rawScale === null
      ? undefined
      : typeof rawScale === 'number'
        ? rawScale
        : typeof rawScale === 'string' && /^\d+$/.test(rawScale.trim())
          ? Number(rawScale.trim())
          : Number.NaN
  if (scale !== undefined && Number.isNaN(scale)) {
    return {
      ok: false,
      error: `The column ${name} has a \`scale\` of ${JSON.stringify(rawScale)}; a scale is how many places a decimal keeps, 1 to 9.`,
    }
  }

  const rawTarget = entry['target']
  const target =
    typeof rawTarget === 'string' && rawTarget.trim() !== '' ? rawTarget.trim() : undefined
  if (isLinkType(type.value) && target === undefined) {
    return {
      ok: false,
      error: `The column ${name} is a link and was given no \`target\`. A link holds the id of a row of another format, and the target is which format \u2014 \`ingredient\`.`,
    }
  }

  // How a link is found (M29 F8, D-350): `date in period`. Refused rather than
  // dropped when it does not read, for every other key's reason.
  const rawFound = entry['found_by']
  let foundBy: FoundBy | undefined
  if (rawFound !== undefined && rawFound !== null && rawFound !== '') {
    if (typeof rawFound !== 'string') {
      return { ok: false, error: `The column ${name} has a \`found_by\` that is not a sentence — \`date in period\`.` }
    }
    const parsed = parseFoundBy(rawFound)
    if (!parsed.ok) return { ok: false, error: `The column ${name}: ${parsed.error}` }
    foundBy = parsed.value
  }

  return {
    ok: true,
    value: column(name, type.value, {
      unit,
      per,
      target,
      foundBy,
      required: entry['required'] === true,
      unique: entry['unique'] === true,
      scale,
      values,
      minimum: minimum.value,
      maximum: maximum.value,
      note: typeof entry['note'] === 'string' ? entry['note'] : '',
    }),
  }
}

/** The keys an offered claim may carry. Anything else refuses the call. */
/**
 * One offered aggregate, or the sentence saying why it is not one (U4b, D-224).
 *
 * The same shape as `columnOf` and `identityOf`, and the same rule: an unknown
 * key refuses rather than being dropped, because a caller that sent `sum` when
 * the key is `of` believes it said which fold it wanted, and a default that
 * quietly stood in for it would be a figure nobody asked for.
 */
export function aggregateOf(offered: unknown, index: number): Result<AggregateDeclaration, string> {
  const where = `Aggregate ${String(index + 1)}`
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not an object of aggregate properties.` }
  }
  const entry = offered as Record<string, unknown>

  const rawName = entry['name']
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (name === '') return { ok: false, error: `${where} has no name.` }

  const unknown = Object.keys(entry).filter((key) => !AGGREGATE_KEYS.includes(key))
  if (unknown.length > 0) {
    return {
      ok: false,
      error:
        `The aggregate ${name} was given ${unknown.join(', ')}, which ${verb(unknown.length, 'is', 'are')} ` +
        `not part of an aggregate. One has ${AGGREGATE_KEYS.join(', ')}.`,
    }
  }

  const rawKind = entry['of']
  const kind = AGGREGATE_KINDS.find(
    (each) => each.toLowerCase() === String(rawKind ?? '').trim().toLowerCase(),
  )
  if (kind === undefined) {
    return {
      ok: false,
      error: `The aggregate ${name} is a ${JSON.stringify(rawKind)}. \`of\` is one of ${AGGREGATE_KINDS.map((each) => each.toLowerCase()).join(', ')}.`,
    }
  }

  const overFormat = typeof entry['over_format'] === 'string' ? entry['over_format'].trim() : ''
  const overColumn = typeof entry['over_column'] === 'string' ? entry['over_column'].trim() : ''
  // **Every row, said in a word** (M34 U4, D-397): `every: true` instead of
  // the column, never a column left out \u2014 a forgotten column is still refused.
  const every = entry['every'] === true
  if (every && overColumn !== '') {
    return {
      ok: false,
      error: `The aggregate ${name} says both \`every\` and \`over_column\`. It folds every row of ${overFormat || 'its format'}, or the rows whose ${overColumn} names this one \u2014 one of the two.`,
    }
  }
  if (overFormat === '' || (overColumn === '' && !every)) {
    return {
      ok: false,
      error: `The aggregate ${name} needs \`over_format\` and \`over_column\` \u2014 the format whose rows it folds, and that format's link column pointing back at this one \u2014 or \`over_format\` and \`every: true\` for every row of it.`,
    }
  }

  const rawExpression = entry['works_out']
  const expression = typeof rawExpression === 'string' ? rawExpression.trim() : ''
  if (kind !== 'COUNT' && expression === '') {
    return {
      ok: false,
      error: `The aggregate ${name} has no \`works_out\`. It is what to work out on each row of ${overFormat} \u2014 \`amount_g / 100 * ingredient.kcal\`. A fold with nothing to fold is a count.`,
    }
  }

  const rawUnit = entry['unit']
  const unit = typeof rawUnit === 'string' && rawUnit.trim() !== '' ? rawUnit.trim() : undefined

  // One sentence, the artefact's spelling (U8, D-260). Whether the column and
  // the member are real is the declaration's check, against the source.
  let filter: AggregateFilter | undefined
  const rawWhere = entry['where']
  if (rawWhere !== undefined && rawWhere !== null && rawWhere !== '') {
    if (typeof rawWhere !== 'string') {
      return {
        ok: false,
        error: `The aggregate ${name}'s \`where\` is one sentence \u2014 \`kind is OUTFLOW\`, \`kind is not TRANSFER\`, \`kind is one of TAX, HEALTH\`, \`employer is not empty\`, or through a link, \`deduction_type.reduces_net is true\`.`,
      }
    }
    const parsed = parseFilter(rawWhere)
    if ('problem' in parsed) return { ok: false, error: `The aggregate ${name}: ${parsed.problem}` }
    filter = parsed
  }

  // What a latest or earliest picks by (M25 E3, D-272): one column name.
  // Whether the kind takes one, and whether the column can order, is the
  // declaration's check against the source.
  const rawBy = entry['by']
  let by: string | undefined
  if (rawBy !== undefined && rawBy !== null && rawBy !== '') {
    if (typeof rawBy !== 'string') {
      return {
        ok: false,
        error: `The aggregate ${name}'s \`by\` is one column of ${overFormat} — \`as_of\`.`,
      }
    }
    by = rawBy.trim()
  }

  return {
    ok: true,
    value: aggregate(
      name,
      kind as AggregateKind,
      every ? { format: overFormat } : { format: overFormat, column: overColumn },
      {
        expression,
        unit,
        note: typeof entry['note'] === 'string' ? entry['note'] : '',
        where: filter,
        by,
      },
    ),
  }
}

/**
 * Whether every link in these cells names a row that is actually there (U4b,
 * D-224).
 *
 * **The refusal that holds**, because the `REFERENCES` clause in the table does
 * not: this app never sets `PRAGMA foreign_keys = ON` (D-067), so SQLite will
 * take an id pointing at nothing without a word. A row written that way is a
 * join that silently returns nothing for the rest of its life and an aggregate
 * that folds to `unchecked` with no obvious cause — which is why it is caught
 * here, at the moment it is written, with the column and the id in the sentence.
 */
/**
 * The links in a row that name a row that is not there.
 *
 * **One implementation, in the repository** (M20 U1): U1's row form writes rows
 * too, and a second copy of this check is how a screen and a tool come to hold
 * different opinions about the same document. This is the document-shaped
 * wrapper around it and nothing more.
 */
export function danglingLinks(
  document: Document,
  declaration: FormatDeclaration,
  cells: Readonly<Record<string, StoredValue>>,
  formats: FormatIndex,
  pending?: ReadonlySet<string>,
): readonly string[] {
  return danglingLinksIn(document.db, declaration, cells, formats, pending)
}

const IDENTITY_KEYS = ['name', 'expression', 'tolerance', 'note']

/**
 * One offered row constraint (M24 U7, D-259): a `rule`, the sentence the
 * artefact writes, and a `note`. The three shapes are the grammar; whether the
 * columns and members exist is `declarationProblems`', in one pass with the
 * rest. A sentence is read into fields and never reaches SQL as text.
 */
export function constraintOf(offered: unknown, index: number): Result<RowConstraint, string> {
  const where = `Constraint ${String(index + 1)}`
  if (typeof offered === 'string') return parseConstraint(offered)
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not a rule or an object with a \`rule\`.` }
  }
  const entry = offered as Record<string, unknown>
  const unknown = Object.keys(entry).filter((key) => key !== 'rule' && key !== 'note')
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `${where} was given ${unknown.join(', ')}; a constraint has a \`rule\` and a \`note\`.`,
    }
  }
  const rule = entry['rule']
  if (typeof rule !== 'string' || rule.trim() === '') {
    return { ok: false, error: `${where} has no \`rule\`.` }
  }
  return parseConstraint(rule, typeof entry['note'] === 'string' ? entry['note'] : '')
}

/** One offered rule set (M25 E4, D-273): a `name`, the `sets` sentence and a `note`. */
export function ruleSetOf(offered: unknown, index: number): Result<RuleSetDeclaration, string> {
  const where = `Rule set ${String(index + 1)}`
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not an object with a \`name\` and \`sets\`.` }
  }
  const entry = offered as Record<string, unknown>
  const unknown = Object.keys(entry).filter((key) => !['name', 'sets', 'note'].includes(key))
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `${where} was given ${unknown.join(', ')}; a rule set has a \`name\`, \`sets\` and a \`note\`.`,
    }
  }
  const name = typeof entry['name'] === 'string' ? entry['name'].trim() : ''
  const sets = entry['sets']
  if (typeof sets !== 'string' || sets.trim() === '') {
    return { ok: false, error: `${where}${name === '' ? '' : ` (${name})`} has no \`sets\`.` }
  }
  return parseRuleSet(name, sets, typeof entry['note'] === 'string' ? entry['note'] : '')
}

/**
 * One offered rollup (M25 E2, D-271): a `name`, `works_out` — the sentence the
 * artefact writes — and a `note`. Whether its columns exist is
 * `declarationProblems`', in one pass with the rest.
 */
export function rollupOf(offered: unknown, index: number): Result<RollupDeclaration, string> {
  const where = `Rollup ${String(index + 1)}`
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not an object with a \`name\` and \`works_out\`.` }
  }
  const entry = offered as Record<string, unknown>
  const unknown = Object.keys(entry).filter((key) => !['name', 'works_out', 'note'].includes(key))
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `${where} was given ${unknown.join(', ')}; a rollup has a \`name\`, \`works_out\` and a \`note\`.`,
    }
  }
  const name = typeof entry['name'] === 'string' ? entry['name'].trim() : ''
  const worksOut = entry['works_out']
  if (typeof worksOut !== 'string' || worksOut.trim() === '') {
    return { ok: false, error: `${where}${name === '' ? '' : ` (${name})`} has no \`works_out\`.` }
  }
  return parseRollup(name, worksOut, typeof entry['note'] === 'string' ? entry['note'] : '')
}

/**
 * One offered identity, or the sentence saying why it is not one.
 *
 * `tolerance` is read the way the artefact writes it — `exactly`, `± 2`, `2%` —
 * and a bare number is taken as an absolute. **The equation itself is not
 * validated here**: `declarationProblems` does that against the columns, in one
 * pass with every other problem, so a caller gets *"the identity atwater names
 * fibre_g, and this format has no such column"* rather than a parser's opinion
 * in isolation.
 */
export function identityOf(offered: unknown, index: number): Result<IdentityDeclaration, string> {
  const where = `Claim ${String(index + 1)}`
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not an object of claim properties.` }
  }
  const entry = offered as Record<string, unknown>

  const rawName = entry['name']
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (name === '') return { ok: false, error: `${where} has no name.` }

  const unknown = Object.keys(entry).filter((key) => !IDENTITY_KEYS.includes(key))
  if (unknown.length > 0) {
    return {
      ok: false,
      error:
        `The claim ${name} was given ${unknown.join(', ')}, which ${verb(unknown.length, 'is', 'are')} ` +
        `not part of a claim. One has ${IDENTITY_KEYS.join(', ')}.`,
    }
  }

  const expression = entry['expression']
  if (typeof expression !== 'string' || expression.trim() === '') {
    return {
      ok: false,
      error: `The claim ${name} has no \`expression\`. It is an equation over this format's own numeric columns — \`4*protein_g + 4*carbs_g + 9*fat_g + 2*fiber_g = kcal\`.`,
    }
  }

  const rawTolerance = entry['tolerance']
  const tolerance =
    rawTolerance === undefined || rawTolerance === null
      ? { kind: 'ABSOLUTE' as const, amount: 0 }
      : readTolerance(typeof rawTolerance === 'number' ? String(rawTolerance) : String(rawTolerance))
  if (tolerance === undefined) {
    return {
      ok: false,
      error: `The claim ${name} has a tolerance of ${JSON.stringify(rawTolerance)}. It is \`exactly\`, a number like \`2\`, or a percentage like \`2%\`.`,
    }
  }

  return {
    ok: true,
    value: identity(name, expression.trim(), {
      tolerance,
      note: typeof entry['note'] === 'string' ? entry['note'] : '',
    }),
  }
}

/** One thing wrong, and the column it is about if it is about one. */
export interface Wrong {
  readonly column: string | undefined
  readonly message: string
}

/**
 * Everything wrong with the declaration, each naming its column.
 *
 * **A list rather than the first one**, which is what `declarationProblems`
 * exists for (D-219): the reader here is a model that will rewrite the whole
 * call, and telling it one of four mistakes costs four round trips for no
 * reason. The editor draws the same sentences beside their fields.
 */
export function wrongText(problems: readonly Wrong[]): string {
  return paragraphs(
    'This declaration cannot be accepted, so **nothing was written**. ' +
      `${plural(problems.length, 'thing')} to fix:`,
    problems
      .map(
        (problem) =>
          `- ${problem.column === undefined ? '' : `\`${problem.column}\` — `}${problem.message}`,
      )
      .join('\n'),
  )
}

export function problemText(
  declaration: FormatDeclaration,
  problems: readonly DeclarationProblem[],
): string {
  return wrongText(
    problems.map((problem) => ({
      column:
        problem.columnIndex === undefined
          ? (declaration.identities[problem.identityIndex ?? -1]?.name ??
            declaration.derived?.[problem.derivedIndex ?? -1]?.name)
          : declaration.columns[problem.columnIndex]?.name,
      message: problem.message,
    })),
  )
}

/** What the declaration would create, before it creates it. */
export function describeDeclaration(declaration: FormatDeclaration): string {
  return paragraphs(
    `**${declaration.title}** — \`${declaration.name}\`, a new format in this document, stored ` +
      `as \`${tableNameFor(declaration)}\` with ${plural(declaration.columns.length, 'column')}.`,
    table(
      ['Column', 'Type', 'Unit', 'Constraint', 'Values', 'Bounds', 'What it means'],
      declaration.columns.map(columnRow),
    ),
    identitiesText(declaration),
    constraintsText(declaration),
    variantsText(declaration),
    rollupsText(declaration),
    ruleSetsText(declaration),
    derivedText(declaration, []),
    declaration.notes.trim() === ''
      ? 'It carries no notes. The prose around a format is kept word for word and is usually ' +
          'the half that stops the figures being read wrongly later — offer to write some.'
      : section('What the declaration will say about this format', declaration.notes.trim()),
    'Nothing in this document is changed by it: a declared table is prefixed `fmt_` and no ' +
      'built-in table carries that prefix.',
  )
}

/** A declaration from the arguments, or every way its shape is wrong, at once. */
export function parseDeclare(
  args: DeclareArgs,
): { readonly declaration: FormatDeclaration } | { readonly blocked: string } {
  // Shape first, and **all of it** — a column object that is not a column
  // cannot become one, so these cannot be merged with the declaration's own
  // problems below. Reporting them one at a time was the version of this
  // that cost a round trip per mistake.
  const columns: ColumnDeclaration[] = []
  const malformed: Wrong[] = []
  args.columns.forEach((offered, index) => {
    const parsed = columnOf(offered, index)
    if (parsed.ok) columns.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })

  const identities: IdentityDeclaration[] = []
  args.identities.forEach((offered, index) => {
    const parsed = identityOf(offered, index)
    if (parsed.ok) identities.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })

  const aggregates: AggregateDeclaration[] = []
  args.aggregates.forEach((offered, index) => {
    const parsed = aggregateOf(offered, index)
    if (parsed.ok) aggregates.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })

  const constraints: RowConstraint[] = []
  args.constraints.forEach((offered, index) => {
    const parsed = constraintOf(offered, index)
    if (parsed.ok) constraints.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })
  const rollups: RollupDeclaration[] = []
  args.rollups.forEach((offered, index) => {
    const parsed = rollupOf(offered, index)
    if (parsed.ok) rollups.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })
  const ruleSets: RuleSetDeclaration[] = []
  args.ruleSets.forEach((offered, index) => {
    const parsed = ruleSetOf(offered, index)
    if (parsed.ok) ruleSets.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })
  const derived: DerivedDeclaration[] = []
  args.derived.forEach((offered, index) => {
    const parsed = derivedOfOffered(offered, index)
    if (parsed.ok) derived.push(parsed.value)
    else malformed.push({ column: undefined, message: parsed.error })
  })
  if (malformed.length > 0) return { blocked: wrongText(malformed) }

  const declaration: FormatDeclaration = {
    language: DECLARATION_LANGUAGE,
    name: args.name.trim(),
    title: args.title.trim(),
    notes: args.notes ?? '',
    columns,
    identities,
    aggregates,
    ...(constraints.length === 0 ? {} : { constraints }),
    ...(rollups.length === 0 ? {} : { rollups }),
    ...(ruleSets.length === 0 ? {} : { ruleSets }),
    ...(derived.length === 0 ? {} : { derived }),
    nothingMustHold: args.nothingMustHold,
  }

  return { declaration }
}

/**
 * Whether this document may take the declaration: not a name it has, nothing it
 * cannot read, no problem `declarationProblems` finds — judged against what it
 * declares **and `others`**, the formats declared beside it in the same call
 * (M34 U2) — and one `CREATE TABLE`.
 */
export function judgeDeclaration(
  document: Document,
  declaration: FormatDeclaration,
  others: readonly FormatDeclaration[],
): DeclarePlan {
  const nothing = (blocked: string): DeclarePlan => ({ declaration: undefined, blocked, reconcile: undefined })

  const declared = listFormats(document.db)
  if (declared.some((each) => each.name === declaration.name)) {
    return nothing(
      `This document already declares \`${declaration.name}\`, and this tool brings a format ` +
        'into existence rather than altering one. **To change it**, `extend_format` adds, renames, ' +
        'retypes and removes, judged against the rows the table already holds, and ' +
        '`connect_formats` links it to another format. `formats` prints what it declares now.',
    )
  }

  const unreadable = unreadableFormats(document.db).find(
    (each) => each.name === declaration.name,
  )
  if (unreadable !== undefined) {
    return nothing(
      `This document already declares \`${declaration.name}\`, but ${unreadable.reason} ` +
        'Declaring over it would replace something nobody here can read, so nothing was ' +
        'written. Update the app, then open the document — `#/formats` lists a declaration ' +
        'this build cannot read and leaves it exactly as it is.',
    )
  }

  const problems = declarationProblems(Format.of(declaration), [...declared, ...others.map((each) => Format.of(each))], listUnits(document.db))
  if (problems.length > 0) return nothing(problemText(declaration, problems))

  // **The last gate, and it is checked rather than assumed.** With the two
  // refusals above passed, a format the document has not got can only plan
  // to one `CREATE TABLE` — unless a `fmt_` table of that name is sitting
  // there with no declaration behind it at all, which the app leaves
  // strictly alone and so does this. A verifier proves what it checks
  // (D-138), and what is claimed here is that this call creates and never
  // alters. **This branch has no test**: reaching it means a `fmt_` table
  // with its declaration rows gone, and building one needs raw SQL, which
  // `src/plugin/` forbids with no exemptions (D-095). Kept anyway — the
  // cost is eight lines and the thing it prevents is a silent `ALTER`.
  const reconcile = planFor(document.db, declaration)
  const step = reconcile.steps[0]
  if (
    reconcile.refusals.length > 0 ||
    reconcile.steps.length !== 1 ||
    step?.kind !== 'CREATE_TABLE'
  ) {
    return nothing(
      `\`${tableNameFor(declaration)}\` is already in this document with no declaration ` +
        'behind it, so declaring this format would change a table rather than create one. ' +
        'Nothing here touches a table it cannot see a declaration for. Open `#/formats` in ' +
        'the app, which lists an orphaned table and leaves it exactly as it is.',
    )
  }

  return { declaration, blocked: undefined, reconcile }
}

/**
 * A list argument under its name, or under the one it had before M33 U3a:
 * `claims` was `identities` and `computed` was `derived`. A model reads the new
 * name in the schema; a conversation that learned the old one is still
 * answered. Both at once is refused rather than merged.
 */
export function renamedList(args: Args, key: string, before: string): unknown {
  const now = args[key]
  const was = args[before]
  if (now !== undefined && was !== undefined) {
    throw new ToolInputError(`Send \`${key}\` — \`${before}\` is the name it had before — not both.`)
  }
  return now ?? was
}

/** The arguments of one declaration, checked for shape: `declare_format`'s own, or one entry of its `formats`. */
export function declareArgsFrom(args: Args): DeclareArgs {
  const columns = args['columns']
  if (!Array.isArray(columns) || columns.length === 0) {
    throw new ToolInputError('`columns` must be a list with at least one column in it.')
  }
  const offeredIdentities = renamedList(args, 'claims', 'identities')
  if (offeredIdentities !== undefined && !Array.isArray(offeredIdentities)) {
    throw new ToolInputError('`claims` must be a list of claim objects.')
  }
  const identities = offeredIdentities ?? []
  const offeredAggregates = args['aggregates']
  if (offeredAggregates !== undefined && !Array.isArray(offeredAggregates)) {
    throw new ToolInputError('`aggregates` must be a list of aggregate objects.')
  }
  const aggregates = offeredAggregates ?? []
  const offeredConstraints = args['constraints']
  if (offeredConstraints !== undefined && !Array.isArray(offeredConstraints)) {
    throw new ToolInputError('`constraints` must be a list of constraint objects.')
  }
  const constraints = offeredConstraints ?? []
  const offeredRollups = args['rollups']
  if (offeredRollups !== undefined && !Array.isArray(offeredRollups)) {
    throw new ToolInputError('`rollups` must be a list of rollup objects.')
  }
  const rollups = offeredRollups ?? []
  const offeredRuleSets = args['rule_sets']
  if (offeredRuleSets !== undefined && !Array.isArray(offeredRuleSets)) {
    throw new ToolInputError('`rule_sets` must be a list of rule set objects.')
  }
  const ruleSets = offeredRuleSets ?? []
  const offeredDerived = renamedList(args, 'computed', 'derived')
  if (offeredDerived !== undefined && !Array.isArray(offeredDerived)) {
    throw new ToolInputError('`computed` must be a list of computed column objects.')
  }
  const derived = offeredDerived ?? []
  if (derived.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(derived.length)} computed columns is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  if (ruleSets.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(ruleSets.length)} rule sets is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  if (rollups.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(rollups.length)} rollups is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  if (constraints.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(constraints.length)} constraints is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  if (aggregates.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(aggregates.length)} aggregates is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  if (identities.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(identities.length)} claims is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  if (columns.length > COLUMNS_MAX) {
    throw new ToolInputError(
      `${String(columns.length)} columns is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
    )
  }
  // The name and the title are read leniently here and judged by
  // `declarationProblems` — one authority on what a declaration may be, and
  // it is the one whose sentences name the format. `requireString` would
  // answer an empty title with a sentence about an argument.
  return {
    name: optionalString(args, 'format') ?? '',
    title: optionalString(args, 'title') ?? '',
    notes: optionalString(args, 'notes'),
    columns,
    identities,
    aggregates,
    constraints,
    rollups,
    ruleSets,
    derived,
    // **Nothing to add up is the default** (M38 U5): a list needs no flag
    // saying so, and the trial's books spent a refusal learning the word.
    nothingMustHold: identities.length === 0,
  }
}
