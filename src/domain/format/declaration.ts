/**
 * A **format**: a kind of thing, declared rather than hand-written, compiling
 * to a real table with real types and real `CHECK`s (D-214, D-215).
 *
 * - Nothing here imports the ledger, and nothing in the ledger imports this (D-214, D-216).
 * - A declaration is columns, identities, links and aggregates; identities and aggregates compile to no SQL (D-222, D-224).
 * - Every column property becomes SQL, and there is no free-text `CHECK`: SQL in a declaration is a program (D-209).
 * - `money` and `quantity` are each two columns, a figure beside its currency or unit (D-003, D-225).
 */

import { type AggregateDeclaration } from './aggregate.ts'
import { type RollupDeclaration } from './rollup.ts'
import { type RuleSetDeclaration } from './rule.ts'
import { isIdentityType, type IdentityDeclaration } from './identity.ts'
import { type RowConstraint } from './constraint.ts'
import type { DerivedDeclaration } from './derived.ts'
import type { FormatOwner } from './owner.ts'
import { isPointType } from './span.ts'
import { TODAY } from './clock.ts'
import { type FoundBy } from './foundBy.ts'

/**
 * The declaration language's version — the one number that has to be
 * version-compatible across builds (D-214). A document whose declarations are
 * written in a newer language is refused for those formats and left alone.
 *
 * Each `*_LANGUAGE` below is the first language that may say something; a
 * build that could not read it would write what it forbids or drop what it
 * declares, so it refuses the format instead.
 */
export const DECLARATION_LANGUAGE = 24

/** The first language a `unique` column may be written in (D-255). */
export const UNIQUE_LANGUAGE = 5

/** The first language `decimal`, `month` and `instant` may be written in (D-257). */
export const TIME_AND_SCALE_LANGUAGE = 6

/** The first language a row constraint may be written in (D-259). */
export const CONSTRAINT_LANGUAGE = 7

/**
 * The first language an aggregate may say `where` in (D-260). A build that
 * skipped the filter would fold every row and print that as the figure.
 */
export const FILTER_LANGUAGE = 8

/** The first language `one row per` may be written in (D-270). */
export const ONE_PER_LANGUAGE = 9

/** The first language a rollup may be written in (D-271). */
export const ROLLUP_LANGUAGE = 10

/**
 * The first language an aggregate may be `latest` or `earliest` (D-272). An
 * older build would read `security_price.security by as_of` as a column
 * called `security by as_of`.
 */
export const LATEST_LANGUAGE = 11

/** The first language a rule set may be written in (D-273). */
export const RULE_LANGUAGE = 12

/** The first language a format may say which pack owns it (D-269). */
export const OWNED_LANGUAGE = 13

/** The first language a column may be `links` — a link to several rows (D-300). */
export const LINKS_LANGUAGE = 14

/** The first language a column may be `percent` (D-333). */
export const PERCENT_LANGUAGE = 15

/** The first language a format may declare a derived column (D-334). */
export const DERIVED_LANGUAGE = 16

/** The first language a column may be a `time` of day (D-335). */
export const TIME_LANGUAGE = 17

/** The first language a link may say how it is found — `found by date in period` (D-350). */
export const FOUND_BY_LANGUAGE = 18

/**
 * The first language a filter may say `is not`, `is one of` or — outside a
 * rule set, which had it from 12 — `is empty` (D-380).
 */
export const FILTER_TESTS_LANGUAGE = 19

/** The first language a derived column may name a `latest` or `earliest` total (D-381). */
export const LATEST_DERIVED_LANGUAGE = 20

/** The first language a total may fold every row of a format — `every course` (D-397). */
export const EVERY_ROW_LANGUAGE = 21

/** The first language a column may hold several members of its list — `enums` (D-398). */
export const ENUMS_LANGUAGE = 22

/** The first language a column may be a row in another document — `elsewhere` (D-461). */
export const ELSEWHERE_LANGUAGE = 23

/** The first language a column may be a file on this computer — `file`. */
export const FILE_LANGUAGE = 24

/**
 * The types a `latest` or `earliest` may pick by: ones whose stored values sort
 * the way they mean. Not `real`, whose ties are a float's accident.
 */
export const ORDER_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>([
  'date',
  'month',
  'instant',
  'integer',
])

/** The three types language 6 added. */
export const LANGUAGE_6_TYPES: ReadonlySet<string> = new Set(['decimal', 'month', 'instant'])

/**
 * How many digits after the point a `decimal` may keep — one to nine.
 *
 * Nine because the stored integer has to stay one JavaScript holds exactly: at
 * nine places the largest figure is nine million. Zero places is an `integer`.
 */
export const MAX_SCALE = 9

/**
 * The types a column may be `unique` on — a value a person would name a row by.
 * Not `real` (a float's equality), `boolean` or `enum` (a handful of values), or
 * `money` and `quantity` (two columns each).
 */
export const UNIQUE_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>([
  'text',
  'integer',
  'date',
  'link',
  // A decimal is an integer underneath, so its equality is exact (D-257).
  'decimal',
  'month',
])

/**
 * What a column stores. Each is a storage class plus the checks that follow;
 * what each compiles to, takes, reads back as and exports is its object in
 * `columnType.ts` (D-667). The list is closed and handed to a model as an enum
 * (D-114, D-212), so it moves only with the language integer.
 *
 * - `text`, `integer`, `boolean` — as named; a boolean is `0` or `1`, checked.
 * - `real` — a number with a fraction. Never money.
 * - `date` — date-only `YYYY-MM-DD`, the app's only date shape (D-023).
 * - `enum` / `enums` — one, or several, of the members the declaration names (D-398).
 * - `money` — minor units and a currency, in two columns.
 * - `link` / `links` — the id of one row, or several in order, of another format (D-224, D-300).
 * - `quantity` — a figure and the unit it is in, per row, in two columns (D-225).
 * - `decimal` — a figure with a declared scale, stored as a whole number; more places is refused, never rounded (D-257).
 * - `month` — `YYYY-MM`, a period rather than a day.
 * - `instant` — a moment in UTC, `YYYY-MM-DDTHH:MM:SS.sssZ`; a time with no zone is refused.
 * - `percent` — a share, stored as millionths (`12.5%` is `125000`) so SQL integer arithmetic can multiply money by it (D-333).
 * - `time` — `HH:MM`, twenty-four hours; two times wrap at midnight (`span.ts`, D-335).
 * - `elsewhere` — a row in another document, by path and name, never by id since a text document renews ids (D-461, D-245).
 * - `file` — a path on this computer, relative to the document's folder when under it (`file.ts`).
 *
 * `links` and `enums` have no column of their own: their members are rows of a
 * table `fmt_<format>__<column>`.
 */
export const COLUMN_TYPES = [
  'text',
  'integer',
  'real',
  'date',
  'boolean',
  'enum',
  'money',
  'link',
  'quantity',
  'decimal',
  'month',
  'instant',
  'links',
  'percent',
  'time',
  'enums',
  'elsewhere',
  'file',
] as const

export type ColumnType = (typeof COLUMN_TYPES)[number]

/** The types a bound may be written on. A minimum on a brand name means nothing. */
export const NUMERIC_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>(['integer', 'real', 'decimal', 'percent'])

/** One declared column. */
export interface ColumnDeclaration {
  /** `snake_case`, and the name the SQL column takes. */
  readonly name: string
  readonly type: ColumnType
  /**
   * What the figure is *in* — `g`, `kcal`, `ml` (D-223). Free text: a unit the
   * document knows is what an identity's `in` converts through; one it does not
   * know is a label. Changing it is one thing the reconciler will not decide by
   * itself (D-214).
   */
  readonly unit: string | undefined
  /**
   * The other unit of a ratio: this column is `unit` per `per` (D-225) —
   * `density` is `g` per `ml`. Read only when an identity bridges `via` it.
   */
  readonly per: string | undefined
  /** `NOT NULL`. */
  readonly required: boolean
  /**
   * No two rows hold the same value here — a `UNIQUE` index (D-255).
   * Empty cells do not collide.
   */
  readonly unique: boolean
  /**
   * How many digits after the point, for `decimal` only (D-257). The stored
   * integer is the figure times ten to this.
   */
  readonly scale: number | undefined
  /** The members, for `enum` and `enums` and nothing else. */
  readonly values: readonly string[]
  /**
   * Inclusive bounds, for the numeric types only. A decimal's is written as the
   * figure and compiled onto the stored integer.
   */
  readonly minimum: number | undefined
  readonly maximum: number | undefined
  /**
   * The format a link points at (D-224) — a format name, not a table name. It
   * may name this format itself.
   */
  readonly target: string | undefined
  /**
   * How an empty `link` is filled on a write — this row's date falls in a
   * month or on a day of the target (D-350). Stored as the link a person would
   * have picked; never a search on read.
   */
  readonly foundBy?: FoundBy | undefined
  /** What the column means, in the person's words. Prose, stored, never parsed. */
  readonly note: string
}

/** One declared format: a kind of thing. */
export interface FormatDeclaration {
  /** The declaration language this was written in. See `DECLARATION_LANGUAGE`. */
  readonly language: number
  /** `snake_case`, unique in the document, and what the table is named after. */
  readonly name: string
  /** What a person calls it. `Ingredient`. */
  readonly title: string
  /**
   * The prose around the columns — why this format exists, where the figures
   * came from. Kept verbatim and never parsed: it often carries the sentence
   * that says how to read the figures.
   */
  readonly notes: string
  readonly columns: readonly ColumnDeclaration[]
  /** What has to hold about one of these (D-222). */
  readonly identities: readonly IdentityDeclaration[]
  /**
   * What is worked out from the rows of another format that point here (D-224).
   * Folded on read; never stored and never SQL.
   */
  readonly aggregates: readonly AggregateDeclaration[]
  /**
   * What has to be true across the columns of one row (D-259). Compiled to a
   * trigger the reconciler owns, and refused at the write by `row.ts` first.
   * Optional because older declarations carry none; missing reads as empty.
   */
  readonly constraints?: readonly RowConstraint[]
  /**
   * Figures keyed by a month and perhaps a link, folded over this format's own
   * rows (D-271). One `GROUP BY` on read, never stored.
   */
  readonly rollups?: readonly RollupDeclaration[]
  /** This format's rows as rules that set a link of another format (D-273). */
  readonly ruleSets?: readonly RuleSetDeclaration[]
  /**
   * Columns worked out from other columns (D-334): an expression in the
   * identity grammar, compiled into the format's view and never stored.
   */
  readonly derived?: readonly DerivedDeclaration[]
  /**
   * The pack that owns this format, where its rows are written instead, and
   * which columns are the pack's (D-269). See `owner.ts` for what it locks.
   */
  readonly owner?: FormatOwner
  /**
   * The format says nothing about it has to add up. The default; meaningless
   * once an identity exists, and a declaration carrying both is refused.
   */
  readonly nothingMustHold: boolean
}

/**
 * The table a format compiles to. The prefix is load-bearing: no built-in table
 * begins `fmt_`, so the reconciler can never reach one however wrong a
 * declaration is.
 */
export function tableNameFor(format: Pick<FormatDeclaration, 'name'>): string {
  return `${TABLE_PREFIX}${format.name}`
}

export const TABLE_PREFIX = 'fmt_'

/** A link to one row, or to several (D-300) — the two types with a target. */
export function isLinkType(type: ColumnType): type is 'link' | 'links' {
  return type === 'link' || type === 'links'
}

/**
 * A column whose members are rows of a table of their own — `links` (D-300)
 * and `enums` (D-398). Neither has a cell in the format's table.
 */
export function isListType(type: ColumnType): type is 'links' | 'enums' {
  return type === 'links' || type === 'enums'
}

/** One of a list, or several of it (D-398) — the two types with `values`. */
export function isChoiceType(type: ColumnType): type is 'enum' | 'enums' {
  return type === 'enum' || type === 'enums'
}

/**
 * The table a list column's members are kept in — `fmt_unit__blocks` (D-300):
 * one row per member, naming its row, the member, and its position.
 */
export function memberTableNameFor(
  format: Pick<FormatDeclaration, 'name'>,
  column: Pick<ColumnDeclaration, 'name'>,
): string {
  return `${TABLE_PREFIX}${format.name}__${column.name}`
}

/** The three columns of a member table. */
export const MEMBER_COLUMNS = { row: 'row_id', member: 'member_id', position: 'position' } as const

/**
 * The column a member table keeps its member in: a row's id for `links`, and
 * for `enums` the word itself, under `member`, since a word is not an id (D-398).
 */
export function memberColumnOf(column: Pick<ColumnDeclaration, 'type'>): string {
  return column.type === 'enums' ? 'member' : MEMBER_COLUMNS.member
}

/**
 * The two columns a `money` column becomes. Exported so the reconciler, the DDL
 * and every reader agree on the names by code rather than by convention.
 */
export function moneyColumnNames(column: Pick<ColumnDeclaration, 'name'>): {
  readonly minor: string
  readonly currency: string
} {
  return { minor: `${column.name}_minor`, currency: `${column.name}_currency` }
}

/** The two columns a `quantity` column becomes (D-225): `amount` and `amount_unit`. */
export function quantityColumnNames(column: Pick<ColumnDeclaration, 'name'>): {
  readonly amount: string
  readonly unit: string
} {
  return { amount: column.name, unit: `${column.name}_unit` }
}

/**
 * The SQL columns one declared column occupies — one for every type but
 * `money` and `quantity` (two) and the list types (none).
 */
export function storedColumnsOf(column: ColumnDeclaration): readonly string[] {
  // Its members are rows of a table of their own (D-300, D-398).
  if (isListType(column.type)) return []
  if (column.type === 'money') {
    const names = moneyColumnNames(column)
    return [names.minor, names.currency]
  }
  if (column.type === 'quantity') {
    const names = quantityColumnNames(column)
    return [names.amount, names.unit]
  }
  return [column.name]
}

/** The column every declared table gets, which no declaration may name. */
export const ROW_ID_COLUMN = 'id'

/**
 * The column a row of this format is *called* by — its first `text` column.
 *
 * A declaration has no display column on purpose: a guess a person reads is
 * cheap, one stored in a declaration is a field nobody asked for. `undefined`
 * means callers fall back to the id. An `enum` is not eligible: a status column
 * would name four rows `open`.
 */
export function labelColumn(
  declaration: Pick<FormatDeclaration, 'columns'>,
): ColumnDeclaration | undefined {
  return declaration.columns.find((column) => column.type === 'text')
}

/**
 * **The parent a name is a name within**: the link column of a format
 * whose rows are `one row per <link>, <naming column>` — a concept is one row
 * per course and name, so *Recursion* names a concept within one course and
 * not across the document. A link into such a format may be written by name
 * from a row that links to that parent too, and the name is looked for among
 * that parent's rows only.
 */
export function namingScope(
  declaration: Pick<FormatDeclaration, 'columns' | 'constraints'>,
): (ColumnDeclaration & { readonly target: string }) | undefined {
  const naming = labelColumn(declaration)
  if (naming === undefined) return undefined
  for (const each of declaration.constraints ?? []) {
    if (each.kind !== 'ONE_PER' || each.when !== undefined || each.columns.length !== 2) continue
    if (!each.columns.includes(naming.name)) continue
    const other = declaration.columns.find((column) => column.name !== naming.name && each.columns.includes(column.name))
    if (other?.type === 'link' && other.target !== undefined) return { ...other, target: other.target }
  }
  return undefined
}

/** What a change to a declaration does to the order its columns are shown in. */
export interface OrderChange {
  /** Whether any two columns both declarations have swapped places. */
  readonly moved: boolean
  /**
   * The column the entries were called by, and the one they are called by now,
   * when a move or a retype changed it (`labelColumn`). Not set by a rename,
   * which keeps the column and only renames it.
   */
  readonly naming: { readonly was: string | undefined; readonly now: string | undefined } | undefined
}

/**
 * **What a move does** (D-332). It changes no table and no entry, but moving a
 * text column ahead of the one that named the entries renames every entry where
 * it is read back — so that is reported before anything is written, not prevented.
 *
 * `renames` maps a new column name to the one it had (`renamesOf`), so a
 * renamed column is the same column on both sides.
 */
export function orderChange(
  before: Pick<FormatDeclaration, 'columns'>,
  after: Pick<FormatDeclaration, 'columns'>,
  renames: ReadonlyMap<string, string> = new Map(),
): OrderChange {
  const was = (name: string): string => renames.get(name) ?? name
  const kept = new Set(before.columns.map((each) => each.name))
  const then = before.columns.map((each) => each.name).filter((name) =>
    after.columns.some((each) => was(each.name) === name),
  )
  const now = after.columns.map((each) => was(each.name)).filter((name) => kept.has(name))
  const moved = then.some((name, index) => now[index] !== name)
  const named = labelColumn(before)?.name
  const naming = labelColumn(after)?.name
  return {
    moved,
    naming:
      (naming === undefined ? undefined : was(naming)) === named
        ? undefined
        : { was: named, now: naming },
  }
}

/**
 * **A declaration with its columns in the order given** (D-332). Every column
 * the format has, each once: a half-given order is refused rather than guessed at.
 */
export function inOrder<T extends Pick<FormatDeclaration, 'name' | 'columns'>>(
  declaration: T,
  order: readonly string[],
): { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string } {
  const names = declaration.columns.map((each) => each.name)
  const unknown = order.filter((name) => !names.includes(name))
  const twice = order.filter((name, index) => order.indexOf(name) !== index)
  const missing = names.filter((name) => !order.includes(name))
  if (unknown.length > 0 || twice.length > 0 || missing.length > 0) {
    return {
      ok: false,
      error:
        `An order names every column of ${declaration.name} once: ${names.join(', ')}.` +
        (unknown.length > 0 ? ` It has no ${unknown.join(', ')}.` : '') +
        (twice.length > 0 ? ` ${[...new Set(twice)].join(', ')} came more than once.` : '') +
        (missing.length > 0 ? ` ${missing.join(', ')} ${missing.length === 1 ? 'was' : 'were'} left out.` : ''),
    }
  }
  return {
    ok: true,
    value: {
      ...declaration,
      columns: order.flatMap((name) => declaration.columns.filter((each) => each.name === name)),
    },
  }
}

/**
 * `snake_case`, ASCII, starting with a letter (D-213): a name goes into a
 * grammar handed to a model, and into SQL. `עלות` and `two words` are refused.
 */
const NAME_PATTERN = /^[a-z][a-z0-9_]*$/

/**
 * The two words a column may not be called: `in` asks for a conversion and
 * `via` names the column that bridges one (`identity.ts`).
 */
const RESERVED_WORDS = ['in', 'via'] as const

const MAX_NAME_LENGTH = 48

/**
 * What one name in an expression refers to (D-224).
 *
 * A plain name is a column of `self`; a dotted name is one hop —
 * `ingredient.kcal` is the `kcal` of the row `ingredient` points at. Each of
 * the three ways a hop fails gets its own sentence. `self` is passed apart
 * from `neighbours` because a link may name the format being declared.
 */
export function resolveName(
  name: string,
  self: Pick<FormatDeclaration, 'name' | 'columns'>,
  neighbours: readonly FormatDeclaration[],
): { readonly column: ColumnDeclaration } | { readonly problem: string } {
  const parts = name.split('.')
  if (parts.length === 1) {
    const column = self.columns.find((each) => each.name === name)
    return column === undefined
      ? { problem: `names ${name}, and this format has no such column.` }
      : { column }
  }

  const [first, second] = parts
  if (first === undefined || second === undefined) {
    return { problem: `names ${name}, which is not a column or a link to one.` }
  }

  const link = self.columns.find((each) => each.name === first)
  if (link === undefined) {
    return { problem: `reaches through ${first}, and this format has no such column.` }
  }
  // **One hop to one row** (D-224). A `links` column names several, so
  // `blocks.title` would be several titles and an expression reads one figure;
  // an aggregate is what folds over a list (D-300).
  if (link.type === 'links') {
    return {
      problem: `reaches through ${first}, which links several rows, so there is no one row to read. Fold over it with an aggregate instead.`,
    }
  }
  if (link.type !== 'link') {
    return {
      problem: `reaches through ${first}, which is a ${link.type} rather than a link, so there is no other row to read.`,
    }
  }

  const target: Pick<FormatDeclaration, 'name' | 'columns'> | undefined =
    link.target === self.name
      ? self
      : neighbours.find((each) => each.name === link.target)
  if (target === undefined) {
    return {
      problem: `reaches through ${first} into ${link.target ?? 'nothing'}, and this document declares no format called that.`,
    }
  }

  const column = target.columns.find((each) => each.name === second)
  return column === undefined
    ? { problem: `reaches ${name}, and ${link.target ?? 'that format'} has no column called ${second}.` }
    : { column }
}

export function nameRejection(
  name: string,
  kind: 'format' | 'column' | 'identity' | 'aggregate' | 'rollup' | 'rule set' | 'derived column',
): string | undefined {
  // The words a person reads: an aggregate is a total, an identity a claim.
  const said = kind === 'aggregate' ? 'total' : kind === 'identity' ? 'claim' : kind === 'derived column' ? 'computed column' : kind
  if (name.trim() === '') return `${/^[aeiou]/.test(said) ? 'An' : 'A'} ${said} needs a name.`
  if (!NAME_PATTERN.test(name)) {
    const example =
      kind === 'format'
        ? 'ingredient'
        : kind === 'identity'
          ? 'atwater'
          : kind === 'aggregate'
            ? 'total_kcal'
            : kind === 'rollup'
              ? 'spending'
              : kind === 'rule set'
                ? 'categories'
                : kind === 'derived column'
                  ? 'price_with_vat'
                  : 'sat_fat_g'
    return `${name} is not a usable ${said} name. Use lower-case letters, digits and underscores, starting with a letter — ${example}.`
  }
  if (name.length > MAX_NAME_LENGTH) {
    return `The ${said} name ${name} is longer than ${MAX_NAME_LENGTH} characters.`
  }
  if ((kind === 'column' || kind === 'derived column') && name === ROW_ID_COLUMN) {
    return `${ROW_ID_COLUMN} is the column every declared table already has; call this one something else.`
  }
  // `in` asks for a conversion (D-223) and `via` names what it converts
  // through (D-225); a column called either would make `amount in g via density` ambiguous.
  if ((kind === 'column' || kind === 'derived column') && (RESERVED_WORDS as readonly string[]).includes(name)) {
    return `${name} is a word a claim uses to convert a figure — \`amount in g via ingredient.density\`. Call this column something else.`
  }
  // `today` is the day a question is asked on (D-472).
  if ((kind === 'column' || kind === 'derived column') && name === TODAY) {
    return `${TODAY} is the word a question reads the day by — \`days_left = due - today\`. Call this column something else.`
  }
  if ((kind === 'column' || kind === 'derived column') && name.startsWith(TABLE_PREFIX)) {
    return `A column may not start with ${TABLE_PREFIX}; that prefix is what keeps declared tables apart from the app's own.`
  }
  return undefined
}

/** A column with the properties a `text` column has and nothing else. */
export function column(
  name: string,
  type: ColumnType,
  extra: Partial<Omit<ColumnDeclaration, 'name' | 'type'>> = {},
): ColumnDeclaration {
  return {
    name,
    type,
    unit: extra.unit,
    per: extra.per,
    required: extra.required ?? false,
    unique: extra.unique ?? false,
    scale: extra.scale,
    values: extra.values ?? [],
    minimum: extra.minimum,
    maximum: extra.maximum,
    target: extra.target,
    ...(extra.foundBy === undefined ? {} : { foundBy: extra.foundBy }),
    note: extra.note ?? '',
  }
}

/**
 * A name a claim or a total does arithmetic on: refused unless its column holds a
 * number or a point, and a dotted one kept with its unit for the unit check after.
 */
export function numericName(said: string, name: string, resolved: ColumnDeclaration, forUnits: ColumnDeclaration[]): string | undefined {
  if (!isIdentityType(resolved) && !isPointType(resolved.type)) {
    return `${said} does arithmetic on ${name}, which is a ${resolved.type}. Only integer, real, money and quantity columns hold numbers.`
  }
  if (name.includes('.')) forUnits.push(column(name, resolved.type, { unit: resolved.unit, per: resolved.per }))
  return undefined
}
