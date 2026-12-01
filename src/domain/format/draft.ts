/**
 * A format being edited (D-219): every field held as the text it was typed as, since a
 * half-typed `-5` is `-`, neither a number nor nothing.
 * - Never stored and never reaches SQL: `declarationOf` is the only way out, and
 *   `declarationRejection` still governs what may be adopted (D-209).
 */

import { column, isChoiceType, isLinkType, isListType, UNIQUE_TYPES, DECLARATION_LANGUAGE, type ColumnDeclaration, type ColumnType, type FormatDeclaration } from './declaration.ts'
import { declarationProblems, type DeclarationProblem, type FormatAspect } from './declarationProblems.ts'
import {
  aggregate,
  isOrdered,
  type AggregateDeclaration,
  type AggregateFilter,
  type AggregateKind,
} from './aggregate.ts'
import { SEEDED_UNITS, type UnitTable } from './unit.ts'
import { identity, renameInExpression, type IdentityDeclaration, type Tolerance } from './identity.ts'
import type { RowConstraint } from './constraint.ts'
import { declarationChangeRefusal, type FormatOwner } from './owner.ts'
import type { RollupDeclaration } from './rollup.ts'
import type { RuleSetDeclaration } from './rule.ts'
import type { FoundBy } from './foundBy.ts'
import { workedOutColumn } from './workedOut.ts'
import { Format } from './format.ts'

/**
 * One column, as typed. `key` is local and never stored: stable across a rename, and
 * distinct where two columns share a name.
 */
export interface ColumnDraft {
  readonly key: string
  readonly name: string
  readonly type: ColumnType
  /** The format a `link` points at, as picked. Empty for every other type. */
  readonly target: string
  readonly unit: string
  /** The other half of a ratio — this column is `unit` per `per` (D-225). */
  readonly per: string
  readonly required: boolean
  /** Carried through every edit (D-255), so saving an unrelated change keeps the constraint. */
  readonly unique: boolean
  /**
   * The places a `decimal` keeps, as typed (D-257): a column re-typed to decimal on screen
   * takes 2, and a tool's scale is kept through any edit here.
   */
  readonly scale: string
  /** The enum's members, comma-separated, exactly as typed. */
  readonly values: string
  readonly minimum: string
  readonly maximum: string
  readonly note: string
  /** How a `link` is filled while empty (D-350) — set on Connections, carried through every edit here. */
  readonly foundBy?: FoundBy | undefined
}

/**
 * One identity, as typed (D-222). The tolerance is two fields (how far, amount or percent)
 * rather than a `± 2%` box to parse. The expression text is the only storage: every picture
 * of it is read from and written back to it (D-232, D-236).
 */
export interface IdentityDraft {
  readonly key: string
  readonly name: string
  readonly expression: string
  readonly toleranceKind: Tolerance['kind']
  /** As typed: `2`, `2.5`, or empty, which is exact. */
  readonly amount: string
  readonly note: string
}

/**
 * One aggregate, as typed (D-224). `over` is two fields, not the artefact's one
 * `recipe_line.recipe`: pick the format, then which of its links points back here.
 */
interface AggregateDraft {
  readonly key: string
  readonly name: string
  readonly kind: AggregateKind
  readonly overFormat: string
  /** Its link pointing back here — empty for every row of it (D-397). */
  readonly overColumn: string
  readonly expression: string
  readonly unit: string
  readonly note: string
  /** The filter (D-260), carried and not shown: dropping it would widen a figure on the next save. */
  readonly where?: AggregateFilter | undefined
  /** The column a `LATEST` or `EARLIEST` picks by (D-272); empty for every other kind. */
  readonly by: string
}

/** A derived column being written (D-334): a name and what it works out. */
export interface DerivedDraft {
  readonly key: string
  readonly name: string
  readonly expression: string
  readonly note: string
}

/** One format, as typed. */
export interface FormatDraft {
  readonly name: string
  readonly title: string
  readonly notes: string
  readonly columns: readonly ColumnDraft[]
  readonly identities: readonly IdentityDraft[]
  readonly aggregates: readonly AggregateDraft[]
  /** Columns worked out rather than typed (D-334). Optional: most drafts have none. */
  readonly derived?: readonly DerivedDraft[]
  /**
   * The row constraints (D-259), carried and not shown: a rename of a column they name is
   * refused at the format rather than dropping the rule.
   */
  readonly constraints?: readonly RowConstraint[]
  /** The rollups (D-271), rule sets (D-273) and owning pack (D-269) — carried and not shown, likewise. */
  readonly rollups?: readonly RollupDeclaration[]
  readonly ruleSets?: readonly RuleSetDeclaration[]
  readonly owner?: FormatOwner
  /**
   * The format this draft revises, or `undefined` for a new one. Its own name is no
   * duplicate, and is not editable: the reconciler would see a rename as a new format (D-214).
   */
  readonly revising: string | undefined
}

/** A derived column with nothing in it yet. */
export function newDerived(): DerivedDraft {
  return { key: nextKey(), name: '', expression: '', note: '' }
}

/** A column with nothing in it yet. `text` because it is the type that needs no other field. */
export function newColumn(): ColumnDraft {
  return {
    key: nextKey(),
    name: '',
    type: 'text',
    target: '',
    unit: '',
    per: '',
    required: false,
    unique: false,
    scale: '',
    values: '',
    minimum: '',
    maximum: '',
    note: '',
  }
}

/** An identity with nothing in it yet. Absolute and exact is the resting state. */
export function newIdentity(): IdentityDraft {
  return {
    key: nextKey(),
    name: '',
    expression: '',
    toleranceKind: 'ABSOLUTE',
    amount: '',
    note: '',
  }
}

/** An aggregate with nothing in it yet, as a `SUM`. */
export function newAggregate(): AggregateDraft {
  return {
    key: nextKey(),
    name: '',
    kind: 'SUM',
    overFormat: '',
    overColumn: '',
    expression: '',
    unit: '',
    note: '',
    by: '',
  }
}

/**
 * A new format with one empty column (a format with none is refused, and an editor should
 * not open on a refusal) and no identity, which a format may lack.
 */
export function newDraft(): FormatDraft {
  return {
    name: '',
    title: '',
    notes: '',
    columns: [newColumn()],
    identities: [],
    aggregates: [],
    revising: undefined,
  }
}

/** An existing format, opened for editing. */
export function draftOf(format: Format): FormatDraft {
  return {
    name: format.name,
    title: format.declaration.title,
    notes: format.declaration.notes,
    revising: format.name,
    ...(format.declaration.constraints === undefined ? {} : { constraints: format.declaration.constraints }),
    ...(format.declaration.rollups === undefined ? {} : { rollups: format.declaration.rollups }),
    ...(format.declaration.ruleSets === undefined ? {} : { ruleSets: format.declaration.ruleSets }),
    ...(format.declaration.owner === undefined ? {} : { owner: format.declaration.owner }),
    ...(format.declaration.derived === undefined
      ? {}
      : {
          derived: format.declaration.derived.map((each) => ({
            key: nextKey(),
            name: each.name,
            expression: each.expression,
            note: each.note,
          })),
        }),
    identities: format.declaration.identities.map((each) => ({
      key: nextKey(),
      name: each.name,
      expression: each.expression,
      toleranceKind: each.tolerance.kind,
      amount: String(
        each.tolerance.kind === 'ABSOLUTE' ? each.tolerance.amount : each.tolerance.percent,
      ),
      note: each.note,
    })),
    aggregates: format.declaration.aggregates.map((each) => ({
      key: nextKey(),
      name: each.name,
      kind: each.kind,
      overFormat: each.over.format,
      // Empty for every row of the source (D-397).
      overColumn: each.over.column ?? '',
      expression: each.expression,
      unit: each.unit ?? '',
      note: each.note,
      ...(each.where === undefined ? {} : { where: each.where }),
      by: each.by ?? '',
    })),
    columns: format.columns.map((each) => ({
      key: nextKey(),
      name: each.name,
      type: each.type,
      target: each.target ?? '',
      unit: each.unit ?? '',
      per: each.per ?? '',
      required: each.required,
      unique: each.unique,
      scale: each.scale === undefined ? '' : String(each.scale),
      values: each.values.join(', '),
      minimum: each.minimum === undefined ? '' : String(each.minimum),
      maximum: each.maximum === undefined ? '' : String(each.maximum),
      note: each.note,
      ...(each.foundBy === undefined ? {} : { foundBy: each.foundBy }),
    })),
  }
}

/**
 * The declaration a draft describes. Total on purpose: whether it is allowed is
 * `declarationProblems`' question, so `abc` in a minimum becomes `NaN` for it to refuse.
 */
export function declarationOf(draft: FormatDraft): FormatDeclaration {
  return {
    language: DECLARATION_LANGUAGE,
    name: draft.name.trim(),
    title: draft.title.trim(),
    notes: draft.notes,
    columns: draft.columns.map(columnOf),
    identities: draft.identities.map(identityOf),
    aggregates: draft.aggregates.map(aggregateOf),
    ...(draft.constraints === undefined || draft.constraints.length === 0
      ? {}
      : { constraints: draft.constraints }),
    ...(draft.rollups === undefined || draft.rollups.length === 0 ? {} : { rollups: draft.rollups }),
    ...(draft.ruleSets === undefined || draft.ruleSets.length === 0 ? {} : { ruleSets: draft.ruleSets }),
    ...(draft.owner === undefined ? {} : { owner: draft.owner }),
    ...(draft.derived === undefined || draft.derived.length === 0
      ? {}
      : {
          derived: draft.derived.map((each) => ({
            name: each.name.trim(),
            expression: each.expression.trim(),
            note: each.note,
          })),
        }),
    // A draft with no identity says nothing has to add up (D-345, D-411).
    nothingMustHold: draft.identities.length === 0,
  }
}

function aggregateOf(draft: AggregateDraft): AggregateDeclaration {
  const unit = draft.unit.trim()
  return aggregate(
    draft.name.trim(),
    draft.kind,
    // An empty column is every row of the source (D-397).
    draft.overColumn.trim() === ''
      ? { format: draft.overFormat.trim() }
      : { format: draft.overFormat.trim(), column: draft.overColumn.trim() },
    {
      // A `COUNT` keeps neither; the editor also blanks them on the change of kind, so it shows.
      expression: draft.kind === 'COUNT' ? '' : draft.expression.trim(),
      unit: draft.kind === 'COUNT' || unit === '' ? undefined : unit,
      note: draft.note,
      where: draft.where,
      by: isOrdered(draft.kind) && draft.by.trim() !== '' ? draft.by.trim() : undefined,
    },
  )
}

function identityOf(draft: IdentityDraft): IdentityDeclaration {
  const amount = draft.amount.trim() === '' ? 0 : Number(draft.amount.trim())
  return identity(draft.name.trim(), draft.expression.trim(), {
    tolerance:
      draft.toleranceKind === 'RELATIVE'
        ? { kind: 'RELATIVE', percent: amount }
        : { kind: 'ABSOLUTE', amount },
    note: draft.note,
  })
}

function columnOf(draft: ColumnDraft): ColumnDeclaration {
  const unit = draft.unit.trim()
  const per = draft.per.trim()
  const target = draft.target.trim()
  return column(draft.name.trim(), draft.type, {
    target: isLinkType(draft.type) ? target : undefined,
    unit: unit === '' ? undefined : unit,
    per: per === '' ? undefined : per,
    required: draft.required,
    unique: draft.unique,
    scale: draft.type === 'decimal' ? boundOf(draft.scale) : undefined,
    values: membersOf(draft.values),
    minimum: boundOf(draft.minimum),
    maximum: boundOf(draft.maximum),
    note: draft.note,
    foundBy: draft.type === 'link' ? draft.foundBy : undefined,
  })
}

/** `a, b, c` as three members; empty pieces are dropped, since a trailing comma is mid-typing. */
function membersOf(text: string): readonly string[] {
  return text
    .split(',')
    .map((each) => each.trim())
    .filter((each) => each !== '')
}

/** Blank is *no bound*; anything else is a number, even when it is not one. */
function boundOf(text: string): number | undefined {
  const trimmed = text.trim()
  return trimmed === '' ? undefined : Number(trimmed)
}

/**
 * A column re-typed, with everything the new type cannot carry cleared — else a `real`
 * turned `text` is refused for a bound it no longer shows (D-138).
 */
export function retype(draft: ColumnDraft, type: ColumnType): ColumnDraft {
  return {
    ...draft,
    type,
    unit: acceptsUnit(type) ? draft.unit : '',
    per: acceptsRatio(type) ? draft.per : '',
    values: isChoiceType(type) ? draft.values : '',
    minimum: acceptsBounds(type) ? draft.minimum : '',
    maximum: acceptsBounds(type) ? draft.maximum : '',
    target: isLinkType(type) ? draft.target : '',
    // A list cannot be required (D-300, D-398).
    required: isListType(type) ? false : draft.required,
    unique: UNIQUE_TYPES.has(type) ? draft.unique : false,
    scale: type === 'decimal' ? (draft.scale === '' ? DEFAULT_SCALE : draft.scale) : '',
    foundBy: type === 'link' ? draft.foundBy : undefined,
  }
}

/** The places a column re-typed to `decimal` on screen keeps — a price's two. */
const DEFAULT_SCALE = '2'

/** Whether a bound means anything on this type. A minimum on a brand name does not. */
export function acceptsBounds(type: ColumnType): boolean {
  return type === 'integer' || type === 'real' || type === 'decimal' || type === 'percent'
}

/**
 * Whether a unit means anything on this type. Money and quantity carry theirs in every row
 * (D-225), a link holds an id, and a percent is a share (D-333).
 */
export function acceptsUnit(type: ColumnType): boolean {
  return (
    type !== 'money' &&
    !isLinkType(type) &&
    type !== 'quantity' &&
    type !== 'percent' &&
    type !== 'time' &&
    type !== 'enums' &&
    type !== 'elsewhere' &&
    type !== 'file'
  )
}

/** Whether this type can be one unit per another — a density (D-225); only plain numbers can. */
export function acceptsRatio(type: ColumnType): boolean {
  return type === 'integer' || type === 'real' || type === 'decimal'
}

/** Where a problem belongs on the screen. */
type DraftLocation =
  /** The declaration itself, and which part of it (D-237). */
  | { readonly kind: 'FORMAT'; readonly about: FormatAspect | undefined }
  | { readonly kind: 'COLUMN'; readonly key: string }
  | { readonly kind: 'IDENTITY'; readonly key: string }
  | { readonly kind: 'AGGREGATE'; readonly key: string }
  | { readonly kind: 'DERIVED'; readonly key: string }

export interface DraftProblem {
  readonly where: DraftLocation
  readonly message: string
}

/**
 * Everything wrong with a draft, each attached to the field that caused it;
 * `declarationProblems` stays the one authority. `existing` may include the format being revised.
 */
export function draftProblems(
  draft: FormatDraft,
  existing: readonly FormatDeclaration[] = [],
  units: UnitTable = SEEDED_UNITS,
): readonly DraftProblem[] {
  const neighbours = existing.filter((each) => each.name !== draft.revising)
  const declaration = declarationOf(draft)
  // A pack's format takes a person's own column and keeps the pack's (D-269).
  const format = Format.of(declaration)
  const before = existing.find((each) => each.name === draft.revising)
  const owned = before === undefined ? undefined : declarationChangeRefusal(Format.of(before), declaration)
  const problems = [
    ...declarationProblems(format, neighbours.map((each) => Format.of(each)), units),
    ...(owned === undefined ? [] : [{ columnIndex: undefined, about: 'COLUMNS' as const, message: owned }]),
    ...(before === undefined ? [] : neighbourProblems(format, before, neighbours, units)),
  ]
  return problems.map((problem) => {
    const columnKey =
      problem.columnIndex === undefined ? undefined : draft.columns[problem.columnIndex]?.key
    if (columnKey !== undefined) {
      return { where: { kind: 'COLUMN' as const, key: columnKey }, message: problem.message }
    }
    const identityKey =
      problem.identityIndex === undefined ? undefined : draft.identities[problem.identityIndex]?.key
    if (identityKey !== undefined) {
      return { where: { kind: 'IDENTITY' as const, key: identityKey }, message: problem.message }
    }
    const aggregateKey =
      problem.aggregateIndex === undefined
        ? undefined
        : draft.aggregates[problem.aggregateIndex]?.key
    if (aggregateKey !== undefined) {
      return { where: { kind: 'AGGREGATE' as const, key: aggregateKey }, message: problem.message }
    }
    const derivedKey =
      problem.derivedIndex === undefined ? undefined : draft.derived?.[problem.derivedIndex]?.key
    if (derivedKey !== undefined) {
      return { where: { kind: 'DERIVED' as const, key: derivedKey }, message: problem.message }
    }
    return {
      where: { kind: 'FORMAT' as const, about: problem.about },
      message: problem.message,
    }
  })
}

/**
 * What a change to one format breaks in the others: each neighbour judged against the
 * format before and after, keeping only the problems the change causes.
 */
function neighbourProblems(
  format: Format,
  before: FormatDeclaration,
  neighbours: readonly FormatDeclaration[],
  units: UnitTable,
): readonly DeclarationProblem[] {
  const rest = (other: FormatDeclaration): readonly FormatDeclaration[] =>
    neighbours.filter((each) => each.name !== other.name)
  return neighbours.flatMap((other) => {
    const otherFormat = Format.of(other)
    const was = new Set(
      declarationProblems(otherFormat, [...rest(other).map((each) => Format.of(each)), Format.of(before)], units).map(
        (each) => each.message,
      ),
    )
    return declarationProblems(otherFormat, [...rest(other).map((each) => Format.of(each)), format], units)
      .filter((each) => !was.has(each.message))
      .map((each) => ({
        columnIndex: undefined,
        about: 'COLUMNS' as const,
        message: `${other.title} would break: ${each.message}`,
      }))
  })
}

/**
 * The columns a draft renamed, new name to old, so a column keeps its values. Only a key in
 * `origin` whose name changed is a rename — never a guess from names.
 */
export function renamesOf(
  draft: FormatDraft,
  origin: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const renames = new Map<string, string>()
  for (const column of draft.columns) {
    const was = origin.get(column.key)
    const now = column.name.trim()
    if (was !== undefined && now !== '' && now !== was) renames.set(now, was)
  }
  return renames
}

/** The draft with every expression and `found_by` naming a renamed column following the rename. */
export function followingRenames(
  draft: FormatDraft,
  renames: ReadonlyMap<string, string>,
): FormatDraft {
  if (renames.size === 0) return draft
  const follow = (text: string): string =>
    [...renames].reduce((written, [to, from]) => renameInExpression(written, from, to), text)
  const renamed = new Map([...renames].map(([to, from]) => [from, to]))
  return {
    ...draft,
    // A link found by a date names that date by its name (D-350).
    columns: draft.columns.map((each) =>
      each.foundBy === undefined || !renamed.has(each.foundBy.from)
        ? each
        : { ...each, foundBy: { ...each.foundBy, from: renamed.get(each.foundBy.from) ?? each.foundBy.from } },
    ),
    identities: draft.identities.map((each) => ({ ...each, expression: follow(each.expression) })),
    // A derived column reads columns by name too (D-334).
    ...(draft.derived === undefined
      ? {}
      : { derived: draft.derived.map((each) => ({ ...each, expression: follow(each.expression) })) }),
  }
}

/** `followingRenames` for a declaration, so a conversation's rename rewrites the same things (D-412). */
export function declarationFollowingRenames(
  format: Format,
  renames: ReadonlyMap<string, string>,
): FormatDeclaration {
  if (renames.size === 0) return format.declaration
  const follow = (text: string): string =>
    [...renames].reduce((written, [to, from]) => renameInExpression(written, from, to), text)
  const renamed = new Map([...renames].map(([to, from]) => [from, to]))
  return {
    ...format.declaration,
    columns: format.columns.map((each) =>
      each.foundBy === undefined || !renamed.has(each.foundBy.from)
        ? each
        : { ...each, foundBy: { ...each.foundBy, from: renamed.get(each.foundBy.from) ?? each.foundBy.from } },
    ),
    identities: format.declaration.identities.map((each) => ({ ...each, expression: follow(each.expression) })),
    ...(format.declaration.derived === undefined
      ? {}
      : { derived: format.declaration.derived.map((each) => ({ ...each, expression: follow(each.expression) })) }),
  }
}

/**
 * What changing `before` into `declaration` breaks in the other formats, each
 * sentence naming the one it breaks — the screen's check, for a conversation (D-412).
 */
export function neighbourBreaks(
  format: Format,
  before: FormatDeclaration,
  existing: readonly FormatDeclaration[],
  units: UnitTable = SEEDED_UNITS,
): readonly string[] {
  const neighbours = existing.filter((each) => each.name !== before.name)
  return neighbourProblems(format, before, neighbours, units).map((each) => each.message)
}

/** Each column's name by its key — `renamesOf`'s `origin`, taken when a draft opens. */
export function originOf(draft: FormatDraft): ReadonlyMap<string, string> {
  return new Map(draft.columns.map((column) => [column.key, column.name]))
}

/** Whether a column of this type can be made unique (D-255). */
export function acceptsUnique(type: ColumnType): boolean {
  return UNIQUE_TYPES.has(type)
}

/**
 * Whether nothing has been typed into this column yet, so its problems are not drawn red
 * before anyone reaches it. A predicate rather than a `touched` flag: emptied again is blank.
 */
export function columnIsBlank(column: ColumnDraft): boolean {
  return (
    column.name.trim() === '' &&
    column.unit.trim() === '' &&
    column.values.trim() === '' &&
    column.minimum.trim() === '' &&
    column.maximum.trim() === '' &&
    column.note.trim() === '' &&
    !column.required
  )
}

/**
 * The draft without the columns nobody filled in — what Create declares (D-331). Applied on
 * the way to the document, never while typing.
 */
export function pruned(draft: FormatDraft): FormatDraft {
  const kept = draft.columns.filter((each) => !columnIsBlank(each))
  return kept.length === draft.columns.length ? draft : { ...draft, columns: kept }
}

/**
 * A column moved (D-332): `key` lands just before `before`, or last when that names no
 * column. A move that changes nothing returns the same draft. A move can change which column
 * rows are called by (the first `text` one).
 */
export function moveColumn(draft: FormatDraft, key: string, before: string | undefined): FormatDraft {
  const moving = draft.columns.find((each) => each.key === key)
  if (moving === undefined || before === key) return draft
  const rest = draft.columns.filter((each) => each.key !== key)
  const at = before === undefined ? -1 : rest.findIndex((each) => each.key === before)
  const columns = at === -1 ? [...rest, moving] : [...rest.slice(0, at), moving, ...rest.slice(at)]
  return columns.every((each, index) => each.key === draft.columns[index]?.key)
    ? draft
    : { ...draft, columns }
}

/** The same question for the format's own two fields. See `columnIsBlank`. */
export function headIsBlank(draft: FormatDraft): boolean {
  return draft.name.trim() === '' && draft.title.trim() === ''
}

/* ------------------------------------------------------ what has to add up */

/**
 * How close an identity has to come, as the surface asks it (D-236) — derived from the
 * `Tolerance`, never stored; `ABSOLUTE 0` is exact.
 */
export type Closeness = 'EXACT' | 'AMOUNT' | 'PERCENT'

/** Which of the three an identity currently says. */
export function closenessOf(draft: IdentityDraft): Closeness {
  if (draft.toleranceKind === 'RELATIVE') return 'PERCENT'
  const amount = draft.amount.trim()
  return amount === '' || Number(amount) === 0 ? 'EXACT' : 'AMOUNT'
}

/**
 * The same identity, answering the other way. Leaving exact, a blank allowance becomes `1`,
 * since `closenessOf` would read blank straight back as exact.
 */
export function withCloseness(draft: IdentityDraft, closeness: Closeness): IdentityDraft {
  if (closeness === 'EXACT') return { ...draft, toleranceKind: 'ABSOLUTE', amount: '' }
  const kind = closeness === 'PERCENT' ? 'RELATIVE' : 'ABSOLUTE'
  const amount = closenessOf(draft) === 'EXACT' ? '1' : draft.amount
  return { ...draft, toleranceKind: kind, amount }
}

/**
 * Every identity the per-column questions over `answerable` do not show — the text box's
 * list, so no identity goes undrawn.
 */
export function freehandIdentities(
  draft: FormatDraft,
  answerable: readonly string[],
): readonly IdentityDraft[] {
  const answered = new Set<string>()
  return draft.identities.filter((each) => {
    const column = workedOutColumn(each.expression)
    if (column === undefined || !answerable.includes(column) || answered.has(column)) return true
    answered.add(column)
    return false
  })
}

/** Whether nothing has been typed into this identity yet. See `columnIsBlank`. */
export function identityIsBlank(draft: IdentityDraft): boolean {
  return (
    draft.name.trim() === '' &&
    draft.expression.trim() === '' &&
    draft.amount.trim() === '' &&
    draft.note.trim() === ''
  )
}

/** The problems belonging to one identity, in order. */
export function problemsOfIdentity(
  problems: readonly DraftProblem[],
  key: string,
): readonly DraftProblem[] {
  return problems.filter((each) => each.where.kind === 'IDENTITY' && each.where.key === key)
}

/** The problems belonging to one aggregate, in order. */
export function problemsOfAggregate(
  problems: readonly DraftProblem[],
  key: string,
): readonly DraftProblem[] {
  return problems.filter((each) => each.where.kind === 'AGGREGATE' && each.where.key === key)
}

/** The problems belonging to one column, in order. */
export function problemsOfColumn(
  problems: readonly DraftProblem[],
  key: string,
): readonly DraftProblem[] {
  return problems.filter((each) => each.where.kind === 'COLUMN' && each.where.key === key)
}

/**
 * `Sat fat (g)` as `sat_fat_g` — a suggestion for an empty name field, never a correction.
 * Empty when the slug would not start with a letter (`2_percent_milk`).
 */
export function suggestedName(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return /^[a-z]/.test(slug) ? slug.slice(0, 48) : ''
}

/** What to call the identity that works `column` out (D-236) — shown in verdicts, never asked for. */
export function identityNameFor(column: string): string {
  return `${column.trim()}_adds_up`.slice(0, 48)
}

/** Local identity, monotonic within a session; never leaves the screen, and unrelated to a row's id. */
let counter = 0
function nextKey(): string {
  counter += 1
  return `c${counter}`
}
