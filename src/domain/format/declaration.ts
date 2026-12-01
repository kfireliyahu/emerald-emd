/**
 * A **format**: a kind of thing, declared rather than hand-written, compiling
 * to a real table with real types and real `CHECK`s (M19 U1, D-214, D-215).
 *
 * **This is the engine's spine and it touches none of the finance app.** Nothing
 * here imports a repository, a screen or a domain rule of the ledger, and
 * nothing in the ledger imports this. That is D-214's decision said in the
 * import graph: the format model is built clean, beside the app, in the same
 * document, and finance keeps working until the engine is good enough to eat it.
 *
 * ## What a declaration is, and what it deliberately is not
 *
 * The specification is `Ingredients/Pasta.md` — twenty-five typed fields of an
 * ingredient note already kept by hand, in a vault, with nothing
 * enforcing them. **A format that is not money, on purpose** (D-211): building
 * against `holding` first would make retrofitting finance the path of least
 * resistance on day one, and the whole claim of the engine is that it holds a
 * dataset that is not money.
 *
 * A declaration is **columns, identities, links and aggregates**. Not a reading:
 * how a document's columns reach these is `reading.ts` (U5, D-226), and it binds
 * the keys this file defines rather than adding anything to them. The
 * identities arrived in U3 (D-222) once there was an evaluator in front of them; links and the fold across one arrived in U4b (D-224), and
 * between them they are the parts of a declaration that become **no SQL at all**:
 * a `CHECK` says what cannot be stored, an identity says what should add up, and
 * an aggregate says what this row works out from rows that are not in this table.
 * The first refuses a row; the other two are computed on read and report on it.
 * See `identity.ts` and `aggregate.ts`, which is where those arguments are kept.
 *
 * ## Why user-authored schemas keep their correctness
 *
 * The objection is that flexible schemas forfeit the constraints. The app has
 * already disproved it: `deduction_type` (012, D-049) is a real table whose rows
 * the user creates, carrying a foreign key into another entity. **Correctness
 * never came from schemas being fixed. It came from their being real** (D-209).
 * What forfeits D-004's `CHECK` is **untyped storage** — an EAV row, a JSON
 * blob, a `value TEXT` column — not who authored the declaration.
 *
 * So every *column* property below exists to become SQL rather than to be
 * interpreted: a type is a storage class, `required` is `NOT NULL`, an enum's
 * members are an `IN (…)`, a bound is a comparison. **There is still no
 * free-text `CHECK`**, and that is a decision rather than an omission — a
 * declaration that carries SQL is a program, and a string from a model that
 * reaches `db.run` is the injection this file would otherwise invent. An
 * identity is the opposite arrangement and keeps the same rule: it is parsed by
 * the engine's own total parser, evaluated in TypeScript over numbers, and
 * never sees `db.run` in any form.
 *
 * ## Money is not a number here either
 *
 * `money` is the one type that is not one column. It compiles to a minor-units
 * integer beside a currency code, because the app's oldest non-negotiable rule
 * has no exception for a table somebody declared. A declared table that could
 * hold `19.99` as a float would break the rule by construction, in the one place
 * nobody would think to look.
 *
 * **`quantity` is the second** (U4c, D-225), and it is the same argument about
 * a different pair: a figure and the unit it is in, in two columns, because a
 * recipe line is `150 g` on one row and `200 ml` on the next and a unit declared
 * once on the column cannot say that. A `real` with the unit kept in a `text`
 * column beside it would be this type built by hand, one format at a time, with
 * nothing checking that the symbol is a unit the document knows.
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
 * The declaration language's version — **the one number that has to be
 * version-compatible** (D-214).
 *
 * This is the unlock the reconciler bought. The fear was a document carrying
 * tables this build never shipped, and the answer to it was per-document
 * migrations. But if the tables are *described by the document*, the build does
 * not need to have shipped them: the declarations are the source of truth, the
 * app makes the tables match on open, and what must be understood across builds
 * is **the shape of a declaration, which is one integer — not the set of tables,
 * which is unbounded.**
 *
 * A document whose declarations are written in a newer language than this build
 * understands is refused for those formats and left alone, exactly as
 * `SchemaTooNewError` refuses a newer file rather than corrupting it.
 *
 * **5 is a `unique` column** (M24 U4, D-255). A build that could not read it
 * would write duplicates into a column somebody declared could have none, so a
 * declaration that says it is refused there rather than half-understood.
 */
export const DECLARATION_LANGUAGE = 24

/** The first language a `unique` column may be written in. */
export const UNIQUE_LANGUAGE = 5

/**
 * The first language `decimal`, `month` and `instant` may be written in (M24
 * U6, D-257). A build that did not know them would read a `decimal` as nothing
 * at all, and a column it cannot read is a format it cannot reconcile.
 */
export const TIME_AND_SCALE_LANGUAGE = 6

/**
 * The first language a row constraint may be written in (M24 U7, D-259). A
 * build that could not read one would write the rows it forbids, so it refuses
 * the format instead.
 */
export const CONSTRAINT_LANGUAGE = 7

/**
 * The first language an aggregate may say `where` in (M24 U8, D-260). A build
 * that could not read the filter would fold every row — the paycheck's net
 * less the employer's pension too — and print that as the figure, so it
 * refuses the format instead.
 */
export const FILTER_LANGUAGE = 8

/**
 * The first language `one row per` may be written in (M25 E1, D-270). A build
 * that read the constraints table without it would refuse the sentence it
 * cannot parse, which is right — but one that parsed only the other three
 * would write the repeats it forbids, so the number says it.
 */
export const ONE_PER_LANGUAGE = 9

/**
 * The first language a rollup may be written in (M25 E2, D-271). A build that
 * did not know the table would read the format without its rollups, and a
 * view somebody declared would go missing without a word.
 */
export const ROLLUP_LANGUAGE = 10

/**
 * The first language an aggregate may be `latest` or `earliest` (M25 E3,
 * D-272). A build that did not know the kinds would refuse the format, which
 * is right — but one that read `security_price.security by as_of` as a source
 * with a column called `security by as_of` would say something stranger, so
 * the number says it.
 */
export const LATEST_LANGUAGE = 11

/**
 * The first language a rule set may be written in (M25 E4, D-273). A build that
 * did not know the table would read the rule format without its rule set, and
 * rows a person expected sorted would arrive unsorted without a word.
 */
export const RULE_LANGUAGE = 12

/**
 * The first language a format may say which pack owns it (M25 E5, D-269). A
 * build that did not know it would read the pack's format unlocked, and let a
 * generic write past the pack's code — so it refuses the format instead.
 */
export const OWNED_LANGUAGE = 13

/**
 * The first language a column may be `links` — a link to several rows (M27 U2,
 * D-300). A build that did not know it would find no stored column for it and
 * read every row as naming nothing, so it refuses the format instead.
 */
export const LINKS_LANGUAGE = 14

/**
 * The first language a column may be `percent` (M29 U3, D-333). A build that
 * did not know it would read `125000` as a figure rather than 12.5%, so it
 * refuses the format instead.
 */
export const PERCENT_LANGUAGE = 15

/**
 * The first language a format may declare a derived column (M29 U3b, D-334).
 * A build that did not know them would read the format without its worked-out
 * figures, and a column somebody declared would go missing without a word.
 */
export const DERIVED_LANGUAGE = 16

/**
 * The first language a column may be a `time` of day (M29 U4, D-335). A build
 * that did not know it would hold `09:30` as text nobody can take a span of,
 * so it refuses the format instead.
 */
export const TIME_LANGUAGE = 17

/**
 * The first language a link may say how it is found — `found by date in
 * period` (M29 F8, D-350). A build that did not know it would leave the link
 * empty on every write a person expected filled, so it refuses the format
 * instead.
 */
export const FOUND_BY_LANGUAGE = 18

/**
 * The first language a filter may say `is not`, `is one of` or — outside a
 * rule set, which had it from 12 — `is empty` (M36 U04, D-380). A build that
 * read `category.kind is not TRANSFER` as D-260's one member would refuse it,
 * and one that skipped the filter would total every row; so it refuses the
 * format instead.
 */
export const FILTER_TESTS_LANGUAGE = 19

/**
 * The first language a worked-out column may name a `latest` or `earliest`
 * total (M36 U05, D-381) — a holding's worth is its latest reading. A build
 * that did not know it refused the column as something a derived column did not
 * read yet; the language says so before that build tries.
 */
export const LATEST_DERIVED_LANGUAGE = 20

/**
 * The first language a total may fold **every row** of a format — `every
 * course` (M34 U4, D-397). A build that did not know it would read the source
 * as a link with no name and fold nothing, so it refuses the format instead.
 */
export const EVERY_ROW_LANGUAGE = 21

/**
 * The first language a column may hold **several members of its list** —
 * `enums` (M34 U5, D-398): a recipe's tags, a product's allergens. A build that
 * did not know it would read the column as one it cannot store, so it refuses
 * the format instead.
 */
export const ENUMS_LANGUAGE = 22

/**
 * The first language a column may be **a row in another document** —
 * `elsewhere` (M47 U4, D-461): an inbox row's `about`, which names the unit in
 * the sending project's document that it concerns. A build that did not know it
 * would read `F:/site/site.emd S1 U5` as text and never resolve it, so it
 * refuses the format instead.
 */
export const ELSEWHERE_LANGUAGE = 23

/**
 * The first language a column may be **a file on this computer** — `file`
 * (M37 U6): where a scan, a plan or a note is, opened from the cell. A build
 * that did not know it would show `scans/a.pdf` as text with nothing to open,
 * so it refuses the format instead.
 */
export const FILE_LANGUAGE = 24

/**
 * The types a `latest` or `earliest` may pick by: ones whose stored values sort
 * the way they mean — ISO text for a day, a month or a moment in UTC, and a
 * whole number. Not `real`, whose equality is a float's and so whose ties are
 * an accident; not `decimal`, which nobody has needed to order by yet.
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
 * Nine rather than more because the stored integer has to stay a whole number
 * JavaScript holds exactly: at nine places the largest figure is nine million,
 * and at six — the ledger's `_micro` columns — it is nine thousand million.
 * Zero is refused because a decimal with no places is an `integer`.
 */
export const MAX_SCALE = 9

/**
 * The types a column may be `unique` on — a value a person would name a row by.
 *
 * Not `real`, whose equality is a float's; not `boolean` or `enum`, which have
 * two or a handful of values and so a unique one is a format of that many rows;
 * not `money` or `quantity`, which are two columns and a figure beside a unit.
 */
export const UNIQUE_TYPES: ReadonlySet<ColumnType> = new Set<ColumnType>([
  'text',
  'integer',
  'date',
  'link',
  // Language 6 (D-257). A decimal is an integer underneath, so its equality is
  // exact where a real's is not; a month is the period a salary is paid for.
  'decimal',
  'month',
])

/**
 * What a column stores.
 *
 * Eighteen, and each is a storage class plus the checks that follow from it
 * (`links` and `enums` are tables of their own, M27 U2 and M34 U5); what
 * each compiles to, takes, reads back as and exports is its object in
 * `columnType.ts` (D-667). The list is closed: it is handed to a model as an enum the same way a
 * column-role vocabulary is (D-114, D-212), and a model asked to use an app's
 * vocabulary unaided invents members of it. **It moves only with the language
 * integer**, which is what it did at the tenth (M24 U6, D-257).
 *
 * - `text` — a string. A name, a brand, a source, an allergen list.
 * - `integer` — a whole number. `sodium_mg: 4`.
 * - `real` — a number with a fraction. `cooked_yield_factor: 2.0`. **Never
 *   money**, which is the next entry and the reason this one is safe.
 * - `date` — a date-only `YYYY-MM-DD` string, the app's only date shape (D-023).
 *   `verified: 2026-09-13`.
 * - `boolean` — `0` or `1`, checked.
 * - `enum` — one of the members the declaration names. `micros_basis: analogue |
 *   mixed | label`, which is the vault's own third state (D-149 met again in
 *   another domain).
 * - `money` — minor units and a currency, in two columns. See the head of this
 *   file.
 * - `link` — the `id` of a row of another format (M19 U4b, D-224). The eighth,
 *   and the first one whose meaning is outside the row it is in: `ingredient`
 *   on a recipe line is a *pointer*, and everything the engine can do across
 *   one — reach a column of the row it names, sum a column of every row that
 *   names this one — exists because this type does.
 * - `quantity` — a figure and the unit it is in, per row (M19 U4c, D-225).
 *   `150 g` on one recipe line and `200 ml` on the next. Two columns, like
 *   `money`, and the ninth (three more came with language 6): it is `real` for the rows where a unit
 *   declared once on the column would have done, and the only type that can say
 *   what a line of a recipe actually says.
 * - `decimal` — a number with a declared count of places, **stored as a whole
 *   number** (M24 U6, D-257). `rate: 3.5` at scale 6 is the integer `3500000`.
 *   Written and read as a decimal string, so no float ever carries it; the
 *   ledger's `quantity_micro`, `price_micro` and `rate_micro` are this type
 *   built by hand. A figure with more places than the scale is refused, never
 *   rounded.
 * - `month` — `YYYY-MM`, a period rather than a day: a billing period, the
 *   month a salary is for. Not a date on the first, which would be a day
 *   somebody has to know to ignore.
 * - `instant` — a moment, in UTC, as `YYYY-MM-DDTHH:MM:SS.sssZ`. Written with
 *   its offset or not at all: a time with no zone is a question.
 * - `links` — the ids of **several** rows of another format, in order (M27 U2,
 *   D-300). A unit blocked by three others; a decision amended by two. Still
 *   one hop to each (D-224): an aggregate may fold over it, an expression may
 *   not read through it, because `blocks.title` would be three titles. It has
 *   **no column of its own** — its members are rows of a table of their own,
 *   `fmt_<format>__<column>`, so a target that is deleted is a row a query can
 *   find rather than a name inside a delimited cell.
 * - `percent` — a share, entered and shown as `12.5%` (M29 U3, D-333). Stored
 *   as millionths of the whole — `125000` — so it is exact, and so SQL integer
 *   arithmetic can multiply money by it. Four places of a percent, fixed; more
 *   is refused, never rounded. An identity reads it as its fraction, so
 *   `price * (1 + vat)` means what it says.
 * - `enums` — **several** members of the list the declaration names (M34 U5,
 *   D-398). `tags: vegan | quick | freezes`, a row holding two of them. What a
 *   multi-select was in an export and what a trial flattened to `vegan, quick`
 *   in one text cell, which is the untyped storage D-209 says forfeits every
 *   check. Kept the way `links` is — a table of its own, one row per member —
 *   and that table's `CHECK` names the list, so every member is checked and a
 *   member is a row a query finds rather than a word inside a delimited cell.
 * - `time` — a time of day, `HH:MM` in twenty-four hours (M29 U4, D-335).
 *   `start: 09:00`. Stored as that text, so it sorts as it reads. With `date`
 *   and `instant` it is a *point*: the one arithmetic it takes is `end -
 *   start`, which is a span in hours, and two times wrap at midnight
 *   (`span.ts`).
 * - `elsewhere` — **a row in another document**, as that document's path and
 *   the row's name: `F:/projects/site/site.emd S1 U5` (M47 U4, D-461). The
 *   seventeenth, and the one link the document cannot check: the other file
 *   may be closed, moved or on another machine, so a write never refuses one
 *   for being out of reach, and a read resolves it when the file is readable
 *   and says *unresolved* when it is not (`elsewhere.ts`). By name and never by
 *   id, because a text document renews its ids on every write (D-245). Stored
 *   as that text, so a text document writes it as it reads.
 * - `file` — **a file on this computer**: its path, relative to the document's
 *   folder when it is under it, or a local app's own address (M37 U6,
 *   `file.ts`). The eighteenth. Where the file is, never what is in it; a file
 *   that has gone reads *missing* and never stops a write. Opened by the
 *   system's own app from the cell, in the desktop app.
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
   * What the figure is *in* — `g`, `mg`, `kcal`, `µg`, `ml`.
   *
   * **Interpreted since U4a** (D-223), and still free text. A unit the
   * document knows — `unit.ts`, `measurement_unit` — is what an identity's `in`
   * converts through; one it does not know is a label, which is what keeps
   * `per 100g` from having become a refusal in every declaration written before
   * schema 34. What it already bought before that, and still buys, is the
   * refusal: **changing a column's unit is one of the two things the reconciler
   * may not decide by itself** (D-214), and it can only refuse a change it can
   * see.
   */
  readonly unit: string | undefined
  /**
   * The *other* unit, for a column that holds a ratio — **this column is
   * `unit` per `per`** (U4c, D-225).
   *
   * `density`: `unit` is `g`, `per` is `ml`. `egg_weight`: `g` per `each`.
   * Together they are the one thing `unit.ts` refuses to know — a factor that
   * crosses a dimension — written down by the person who knows it, about the
   * thing it is a fact about.
   *
   * **It is only ever read when an identity asks for it**, by name, after a
   * `via`. A ratio column nobody bridges through is a number with two units
   * printed beside it, which is what the vault already wrote by hand
   * in the column's own name — `density_g_per_ml` — and the improvement is that
   * the two halves are now fields rather than spelling.
   */
  readonly per: string | undefined
  /** `NOT NULL`. */
  readonly required: boolean
  /**
   * No two rows hold the same value here — a `UNIQUE` index (M24 U4, D-255).
   * Empty cells do not collide, so an optional unique column is a name that
   * some rows have and no two share.
   */
  readonly unique: boolean
  /**
   * How many digits after the point, for `decimal` and nothing else (M24 U6,
   * D-257). The stored integer is the figure times ten to this.
   */
  readonly scale: number | undefined
  /** The members, for `enum` and `enums` and nothing else. */
  readonly values: readonly string[]
  /**
   * Inclusive bounds, for `integer`, `real` and `decimal` and nothing else. A
   * decimal's is written as the figure and compiled onto the stored integer.
   */
  readonly minimum: number | undefined
  readonly maximum: number | undefined
  /**
   * The format this points at, for `link` and nothing else (U4b, D-224).
   *
   * A format name rather than a table name, because a declaration names
   * declarations: the table is `fmt_` plus this, and a reader who had to know
   * that in order to read a declaration would be reading storage. **It may name
   * this format itself** — a cooked label pointing at the dry one it was made
   * from is the case the roadmap has been carrying since U3, and it is one row
   * of a format pointing at another row of the same format.
   */
  readonly target: string | undefined
  /**
   * How a `link` is filled on a write while it is empty — this row's date
   * falls in a month or on a day of the target (M29 F8, D-350). **Language
   * 18.** Stored as the link a person would have picked; never a search on
   * read. Optional because every column before it carries none.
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
   * came from, what was decided.
   *
   * **Kept verbatim and never parsed**, and it is not decoration. The vault's
   * ingredient notes are half argument: *"these are dry-weight values, which is
   * what recipes measure"* is the sentence that stops the dish being understated
   * by half, and a declaration that threw it away would be a worse artefact than
   * the markdown file it replaced.
   */
  readonly notes: string
  readonly columns: readonly ColumnDeclaration[]
  /**
   * What has to hold about one of these (M19 U3, D-222).
   *
   * **Language 2.** A declaration written before identities existed carries
   * none and reads exactly as it did; one written with them is refused by a
   * build that does not know what they are, rather than read down to a table
   * with its proof quietly missing — which is the whole of what the language
   * integer is for.
   */
  readonly identities: readonly IdentityDeclaration[]
  /**
   * What is worked out from the rows of another format that point here (M19
   * U4b, D-224).
   *
   * **Language 3.** An aggregate is not stored and compiles to no SQL — it is
   * folded on read, like a verdict and for the same reason (D-222, D-210) — but
   * a declaration carrying one is refused by a build that does not know what it
   * is, rather than read down to a format whose totals have quietly gone
   * missing. That is the whole of what the language integer is for, and this is
   * the third time it has earned itself.
   */
  readonly aggregates: readonly AggregateDeclaration[]
  /**
   * What has to be true across the columns of one row (M24 U7, D-259) —
   * required when, at most one of, a sign when. **Language 7.** Compiled to a
   * trigger the reconciler owns, and refused at the write by `row.ts` first.
   *
   * Optional because a declaration written before it carries none, and every
   * reader takes a missing list as an empty one.
   */
  readonly constraints?: readonly RowConstraint[]
  /**
   * Figures keyed by a month and perhaps a link, folded over this format's own
   * rows (M25 E2, D-271). **Language 10.** Compiled to one `GROUP BY` on read
   * and never stored. Optional for the reason `constraints` is.
   */
  readonly rollups?: readonly RollupDeclaration[]
  /**
   * This format's rows as rules that set a link of another format (M25 E4,
   * D-273). **Language 12.** Applied by the engine on a write of the target
   * and on demand. Optional for the reason `constraints` is.
   */
  readonly ruleSets?: readonly RuleSetDeclaration[]
  /**
   * Columns worked out from other columns rather than typed (M29 U3b, D-334).
   * **Language 16.** An expression in the identity grammar, compiled by the
   * engine into the format's view and never stored. Optional for the reason
   * `constraints` is.
   */
  readonly derived?: readonly DerivedDeclaration[]
  /**
   * The pack that owns this format, where its rows are written instead, and
   * which columns are the pack's (M25 E5, D-269). **Language 13.** Absent for a
   * format a person declared, which is every format but a pack's. See
   * `owner.ts` for what it locks.
   */
  readonly owner?: FormatOwner
  /**
   * Whoever declared it said, on purpose, that nothing about this format has to add up
   * — [H3](../../../docs/engine.md)'s *prompted*, answered in 2026-09-07 and
   * built in U3.
   *
   * **Since M38 U5 it is the default and nothing refuses its absence**: a
   * format with no identities is allowed whether or not it said so, and every
   * surface sets this when there are none. It is meaningless once an identity
   * exists — a declaration carrying both is refused rather than resolved.
   */
  readonly nothingMustHold: boolean
}

/**
 * The table a format compiles to.
 *
 * Prefixed, and the prefix is load-bearing: it is what makes *"the reconciler
 * only ever touches tables it can see a declaration for"* checkable rather than
 * promised. No built-in table begins `fmt_`, so no reconciliation can reach one
 * however wrong a declaration is — which is the guard that lets this thing be
 * built beside the finance app rather than on top of it.
 */
export function tableNameFor(format: Pick<FormatDeclaration, 'name'>): string {
  return `${TABLE_PREFIX}${format.name}`
}

export const TABLE_PREFIX = 'fmt_'

/** A link to one row, or to several (M27 U2, D-300) — the two types with a target. */
export function isLinkType(type: ColumnType): type is 'link' | 'links' {
  return type === 'link' || type === 'links'
}

/**
 * **A column whose members are rows of a table of their own** — `links` (M27
 * U2, D-300) and `enums` (M34 U5, D-398). Neither has a cell in the format's
 * table; both are a list in a row as it is read and written.
 */
export function isListType(type: ColumnType): type is 'links' | 'enums' {
  return type === 'links' || type === 'enums'
}

/** One of a list, or several of it (M34 U5, D-398) — the two types with `values`. */
export function isChoiceType(type: ColumnType): type is 'enum' | 'enums' {
  return type === 'enum' || type === 'enums'
}

/**
 * The table a `links` column's members are kept in — `fmt_unit__blocks` (M27
 * U2, D-300): one row per member, naming the row it belongs to, the row it
 * names, and where in the list it sits. Prefixed like every declared table, and
 * spelled like the reconciler's own index names, `<table>__<column>`.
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
 * for `enums` the member itself (M34 U5, D-398) — `member`, since a word of the
 * list is not an id, and a person opening the file in another tool reads it.
 */
export function memberColumnOf(column: Pick<ColumnDeclaration, 'type'>): string {
  return column.type === 'enums' ? 'member' : MEMBER_COLUMNS.member
}

/**
 * The two columns a `money` column becomes.
 *
 * Exported because the reconciler, the DDL and anything that ever reads a row
 * have to agree on the names, and agreeing by convention is how two of them
 * would eventually disagree.
 */
export function moneyColumnNames(column: Pick<ColumnDeclaration, 'name'>): {
  readonly minor: string
  readonly currency: string
} {
  return { minor: `${column.name}_minor`, currency: `${column.name}_currency` }
}

/**
 * The two columns a `quantity` column becomes (U4c, D-225).
 *
 * `amount` is the figure and `amount_unit` is what it is in. Exported for the
 * same reason `moneyColumnNames` is: the reconciler, the DDL and everything
 * that reads a row have to agree on the names, and agreeing by convention is
 * how two of them would eventually disagree.
 *
 * The suffix is the same word the declaration's own field uses, so a person
 * looking at the table in another tool reads `amount` and `amount_unit` and
 * needs nothing explained.
 */
export function quantityColumnNames(column: Pick<ColumnDeclaration, 'name'>): {
  readonly amount: string
  readonly unit: string
} {
  return { amount: column.name, unit: `${column.name}_unit` }
}

/**
 * The SQL columns one declared column occupies — one for every type but `money`
 * and `quantity`.
 *
 * The distinction between a *declared* column and a *stored* column exists only
 * because of those two, and it is cheaper to have it everywhere than to
 * special-case them at each of the four places that compare a declaration
 * against a table.
 */
export function storedColumnsOf(column: ColumnDeclaration): readonly string[] {
  // Its members are rows of a table of their own (M27 U2, D-300; M34 U5, D-398).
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

/**
 * The column every declared table gets, which no declaration may name.
 *
 * A row needs an identity to be referred to, and U4b's links will refer to rows.
 * `TEXT PRIMARY KEY` is the shape every table in this document already uses.
 */
export const ROW_ID_COLUMN = 'id'

/**
 * The column a row of this format is *called* by — its first `text` column.
 *
 * **The rule was already here three times and applied in none of the places a
 * link is read back** (M22 U1 found it against this project's own memory:
 * `supersedes` printed `0c0af4de-6da3-4935-9201-54246964ddca` where a person
 * expects `D-232`). `IntakePanel`'s picker, `FormatRows`' picker and this now
 * share one copy, which is the only way a rule like this stays one rule.
 *
 * **First `text` column, and a declaration still has no display column.** That
 * decision is older than this function and is not reopened by moving it: a
 * guess a person reads is cheap, and a guess stored in a declaration is a field
 * nobody asked for. `undefined` means the format has no text column at all, and
 * every caller falls back to the id — which is not a failure, it is the only
 * name that row has.
 *
 * An `enum` is deliberately not eligible. A column of three repeated words
 * names nothing, and a format whose first column is a status would read as
 * four rows all called `open`.
 */
export function labelColumn(
  declaration: Pick<FormatDeclaration, 'columns'>,
): ColumnDeclaration | undefined {
  return declaration.columns.find((column) => column.type === 'text')
}

/**
 * **The parent a name is a name within** (M48 U1): the link column of a format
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
 * **What a move does** — M29 U2, D-332.
 *
 * The order is the declaration's, so a move changes no table and no entry. It
 * can change one thing a person minds: **the entries are called by their first
 * `text` column**, so moving a text column ahead of the one that named them
 * renames every entry where it is read back — a link, a picker, the heading of
 * a row in a text document. That stays the rule (a declaration still has no
 * display column, see `labelColumn`); it is said before anything is written,
 * on the sheet and in `extend_format`'s dry run, rather than prevented.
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
 * **A declaration with its columns in the order given** — M29 U2, D-332, what
 * `extend_format`'s `order` asks for. Every column the format has, each once:
 * a list that leaves one out is refused rather than read as *the rest after*,
 * because a half-given order is a guess about where the others go.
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
 * `snake_case`, ASCII, starting with a letter.
 *
 * The same rule D-213 put on an added column role, and for the same reason: a
 * name goes into a grammar handed to a model, and into SQL. `Cost`, `עלות` and
 * `two words` are all refused on purpose.
 */
const NAME_PATTERN = /^[a-z][a-z0-9_]*$/

/**
 * The two words a column may not be called. See `identity.ts`.
 *
 * `in` asks for a conversion (U4a) and `via` names the column that bridges one
 * (U4c). Two reserved words is what the whole conversion syntax costs, and the
 * price is paid here rather than by the tokenizer guessing which was meant.
 */
const RESERVED_WORDS = ['in', 'via'] as const

const MAX_NAME_LENGTH = 48

/**
 * What one name in an expression refers to (U4b, D-224).
 *
 * A plain name is a column of `self`. **A dotted name is one hop**:
 * `ingredient.kcal` is the `kcal` of whatever row this row's `ingredient`
 * column points at. Resolving it needs three things to be true at once — the
 * first part is a `link` column here, its target is a format this document
 * declares, and the second part is a column of that — and each of the three
 * gets its own sentence, because a reader who is told only *"that name does not
 * resolve"* has to guess which of the three they got wrong.
 *
 * `self` is passed beside `neighbours` rather than being in it, because a link
 * may name the format being declared: a cooked label pointing at the dry one it
 * was made from is one row of a format pointing at another row of the same
 * format, and it is the case the roadmap has carried since U3.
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
  // an aggregate is what folds over a list (M27 U2, D-300).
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
  // An aggregate is called a total wherever a person reads it (M29 F9): it is
  // printed on the connection dialog where one is authored, beside fields
  // that say *total*.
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
  // `in` is the word an identity uses to ask for a conversion (U4a, D-223) and
  // `via` is the word that names the fact it converts through (U4c, D-225). A
  // column called either would make `amount in g via density` mean two things.
  if ((kind === 'column' || kind === 'derived column') && (RESERVED_WORDS as readonly string[]).includes(name)) {
    return `${name} is a word a claim uses to convert a figure — \`amount in g via ingredient.density\`. Call this column something else.`
  }
  // `today` is the day a question is asked on (M49 U2, D-472).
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
