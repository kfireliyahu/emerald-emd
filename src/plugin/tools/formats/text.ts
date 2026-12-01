/** How a format is told in a tool's answer: its columns, units, variants, constraints, rule sets, rollups, derived columns and identities, as lines. Split from tools/formats.ts (M67 U9). */

import { toleranceText } from '@/domain/format/identity.ts'
import { companionKeyOf, type StoredValue } from '@/domain/format/row.ts'
import { type ColumnDeclaration, type FormatDeclaration, tableNameFor } from '@/domain/format/declaration.ts'
import { constraintText, type RowConstraint } from '@/domain/format/constraint.ts'
import { rollupText } from '@/domain/format/rollup.ts'
import { instantDay } from '@/core/instant.ts'
import { formatMoney, money as moneyAmount } from '@/core/money.ts'
import { changeMarks, rowCountOf, listDeclarations } from '@/data/repositories/formatRepository.ts'
import { ruleSetText } from '@/domain/format/rule.ts'
import { foundByText } from '@/domain/format/foundBy.ts'
import { DIMENSIONS, unitsOf, word, type UnitTable } from '@/domain/format/unit.ts'
import { ok, type Result } from '@/core/result.ts'
import { type Document } from '../../document.ts'
import { paragraphs, plural, section, table } from '../../format.ts'
import { figureText as numberText } from '@/domain/format/identity.ts'
import { compileDerived, derived as derivedColumn, derivedViewNameFor, type DerivedDeclaration, type DerivedValue } from '@/domain/format/derived.ts'
import { arrangementText } from '../views.ts'
import { Format } from '@/domain/format/format.ts'

// --- formats ----------------------------------------------------------------

/** One declared column, as a row of the column table. */
export function columnRow(column: ColumnDeclaration): readonly string[] {
  const bounds =
    column.minimum === undefined && column.maximum === undefined
      ? '-'
      : `${column.minimum === undefined ? '' : `≥ ${String(column.minimum)}`}${
          column.minimum !== undefined && column.maximum !== undefined ? ' ' : ''
        }${column.maximum === undefined ? '' : `≤ ${String(column.maximum)}`}`

  const companion = companionKeyOf(column)
  return [
    companion === undefined ? column.name : `${column.name} + ${companion}`,
    column.scale === undefined
      ? column.foundBy === undefined
        ? column.type
        : `${column.type}, found by ${foundByText(column.foundBy)}`
      : `${column.type}, ${String(column.scale)} places`,
    column.per === undefined ? (column.unit ?? '-') : `${column.unit ?? '?'} per ${column.per}`,
    // One cell for both constraints a column carries on its own, rather than a
    // column of `-` on every format that has no unique one (D-255).
    [column.required ? 'yes' : '', column.unique ? 'unique' : ''].filter((each) => each !== '').join(', ') ||
      '-',
    column.values.length === 0 ? '-' : column.values.join(' | '),
    bounds,
    column.note === '' ? '-' : column.note,
  ]
}

/**
 * What this document can convert between (M19 U4a, D-223).
 *
 * **On the list rather than on each format**, because it is a property of the
 * document and not of any one kind of thing, and because the reader who needs
 * it is the one about to write an identity with an `in` in it. A conversion is
 * resolved against these rows, so a caller that assumed this build's table
 * would be wrong in exactly the kitchen where `tbsp` is 20 ml.
 *
 * The dimensions are printed as a line each rather than a table: a reader wants
 * to know whether their symbol is in here, and a twenty-eight-row table to
 * answer that is the kind of output that costs more to read than it says.
 */
export function unitsText(units: UnitTable, currency?: string | undefined, weekStart?: string | undefined): string {
  const lines = DIMENSIONS.map((dimension) => {
    const members = unitsOf(units, dimension)
    if (members.length === 0) return undefined
    return `- **${word(dimension)}** — ${members.map((each) => `\`${each.symbol}\``).join(', ')}`
  }).filter((line): line is string => line !== undefined)

  return paragraphs(
    section(
      'Units this document knows',
      [
        ...lines,
        '',
        '**Conversion happens inside a dimension and never across one.** `weight in kg` is ' +
          "arithmetic; `volume in g` needs a density, and a density is a fact about the thing " +
          'being measured rather than about the units, so it belongs in a column of the format. ' +
          'A unit this document has not got — `slice`, `IU`, a 20 ml tablespoon — is added with ' +
          '`record_units`, and a factor that is a convention rather than a definition can be ' +
          'corrected the same way.',
      ].join('\n'),
    ),
    // The document's currency, beside its units (M29 F3, D-344).
    currency === undefined
      ? 'No currency is chosen for this document; `record_units` with `currency` sets one.'
      : `**Currency:** ${currency} — what a new amount on a screen starts in. A row still names its own.`,
    // The day its weeks start on, beside it (M53 F6, D-528).
    weekStart === undefined
      ? '**Weeks start on** monday, ISO’s, since none is chosen; `record_units` with `week_starts_on` sets another — what `this week` names.'
      : `**Weeks start on** ${weekStart} — what \`this week\` and \`last week\` name, here and on a screen.`,
  )
}

/**
 * **When a format last changed** (M47 U5, D-462): the day a row of it was last
 * added, changed or removed, or its declaration changed. A text document
 * written before there were marks has none until its next write.
 */
export function changedDay(mark: number | undefined): string {
  return mark === undefined ? 'not marked yet' : instantDay(mark)
}

/** The same, as a clause: `last changed 2026-10-06`. */
export function lastChanged(mark: number | undefined): string {
  return mark === undefined ? 'no change marked yet' : `last changed ${instantDay(mark)}`
}

export function describeFormat(document: Document, declaration: FormatDeclaration): string {
  const rows = rowCountOf(document.db, declaration)
  const changed = changeMarks(document.db).get(declaration.name)

  return paragraphs(
    `**${declaration.title}** — \`${declaration.name}\`, stored as ` +
      `\`${tableNameFor(declaration)}\`, ${plural(declaration.columns.length, 'column')}, ` +
      `${plural(rows, 'row')}, ${lastChanged(changed)}.`,
    table(
      ['Column', 'Type', 'Unit', 'Constraint', 'Values', 'Bounds', 'What it means'],
      declaration.columns.map(columnRow),
    ),
    identitiesText(declaration),
    constraintsText(declaration),
    variantsText(declaration),
    rollupsText(declaration),
    ruleSetsText(declaration),
    derivedText(declaration, listDeclarations(document.db)),
    declaration.notes.trim() === ''
      ? undefined
      : section('What the declaration says about this format', declaration.notes.trim()),
    // M35 U4 (D-403): read before `arrange_views` changes it.
    arrangementText(document, declaration),
    'A row is written with `record_format_rows`, read with `format_rows`, corrected with ' +
      '`update_format_rows` and removed with `delete_format_rows`. A `money` column takes the ' +
      'amount in major units beside its own currency key, and a `quantity` column takes the ' +
      'figure beside its own unit key — the pair in the Column cell above, and both halves ' +
      'every time, because an amount without what it is in is a number that means nothing.',
  )
}

/**
 * One column as a writer needs it, and nothing it does not: the name, bold when
 * required; its type, left out for text; the members of an enum; what a link
 * points at; the key a money or quantity column takes beside it; and the two
 * things a write is refused over that the type does not say — unique, bounds.
 */
export function compactColumn(column: ColumnDeclaration): string {
  const name = column.required ? `**${column.name}**` : column.name
  const companion = companionKeyOf(column)
  const unit =
    column.unit === undefined ? '' : column.per === undefined ? ` in ${column.unit}` : ` in ${column.unit} per ${column.per}`
  const type = (() => {
    switch (column.type) {
      case 'text':
        return ''
      case 'enum':
        return column.values.join('|')
      case 'enums':
        return `[${column.values.join('|')}]`
      case 'link':
        return `→ ${column.target ?? '?'}`
      case 'links':
        return `→ [${column.target ?? '?'}]`
      case 'elsewhere':
        return '→ "<path>.emd <row name>"'
      case 'money':
        return `money + ${companion ?? '?'}`
      case 'quantity':
        return `quantity + ${companion ?? '?'}`
      case 'decimal':
        return `decimal(${String(column.scale ?? 0)})${unit}`
      default:
        return `${column.type}${unit}`
    }
  })()
  const bounds =
    column.minimum !== undefined && column.maximum !== undefined
      ? `${String(column.minimum)}–${String(column.maximum)}`
      : column.minimum !== undefined
        ? `≥ ${String(column.minimum)}`
        : column.maximum !== undefined
          ? `≤ ${String(column.maximum)}`
          : ''
  const said = [type, bounds, column.unique ? 'unique' : ''].filter((each) => each !== '').join(', ')
  return said === '' ? name : `${name}: ${said}`
}

/**
 * The row constraints (M24 U7, D-259), each as the sentence `declare_format`
 * takes — so what a conversation reads back is what it would write. Nothing at
 * all for a format that has none.
 */
export function constraintsText(declaration: FormatDeclaration): string {
  const constraints = declaration.constraints ?? []
  if (constraints.length === 0) return ''
  return section(
    `${plural(constraints.length, 'row constraint')} — refused at the write, not reported after it`,
    table(
      ['Rule', 'Why'],
      constraints.map((each) => [`\`${constraintText(each)}\``, each.note === '' ? '-' : each.note]),
    ),
  )
}

/**
 * **Variants, named** (M66 U6, D-657): a format whose `x is required when kind
 * is A` claims make each member of an enum a kind of row with its own columns.
 * Per member, the columns it requires and — where a claim says `only` — the
 * ones it must leave empty, so a writer reads the shape of each kind rather
 * than working it out from the sentences above. Nothing without such a claim.
 */
export function variantsText(declaration: FormatDeclaration): string {
  const claims = (declaration.constraints ?? []).filter((each) => each.kind === 'REQUIRED_WHEN' && each.when !== undefined)
  const deciders = [...new Set(claims.map((each) => each.when ?? ''))]
  return deciders
    .map((when) => {
      const members = Format.of(declaration).column(when)?.values ?? []
      const mine = claims.filter((each) => each.when === when)
      const names = (picked: readonly RowConstraint[]): string =>
        picked.length === 0 ? '-' : picked.map((each) => `\`${each.columns[0] ?? ''}\``).join(', ')
      const withEmpty = mine.some((each) => each.only)
      return section(
        `Variants — a row per kind of \`${when}\`, and the columns each kind requires`,
        table(
          [`When ${when} is`, 'Requires', ...(withEmpty ? ['Leaves empty'] : [])],
          members.map((member) => [
            member,
            names(mine.filter((each) => each.is.includes(member))),
            ...(withEmpty ? [names(mine.filter((each) => each.only && !each.is.includes(member)))] : []),
          ]),
        ),
      )
    })
    .join('\n\n')
}

/**
 * The cells a rule set wrote (D-273) — what the rules added to a row beyond
 * what the writer sent, so the dry run can show them beside what was offered.
 */
export function ruledOnly(
  offered: Readonly<Record<string, StoredValue>>,
  before: Readonly<Record<string, StoredValue>>,
  after: Readonly<Record<string, StoredValue>>,
): Readonly<Record<string, StoredValue>> {
  return Object.fromEntries(
    Object.entries(after).filter(([key, value]) => (before[key] ?? null) !== value && !(key in offered && offered[key] === value)),
  )
}

/**
 * The rollups (M25 E2, D-271), each as the sentence `declare_format` takes, and
 * the tool that runs one. Nothing for a format that has none.
 */
export function rollupsText(declaration: FormatDeclaration): string {
  const rollups = declaration.rollups ?? []
  if (rollups.length === 0) return ''
  return section(
    `${plural(rollups.length, 'rollup')} — a figure per month, run with \`format_rollup\``,
    table(
      ['Name', 'Works out', 'Why'],
      rollups.map((each) => [`\`${each.name}\``, `\`${rollupText(each)}\``, each.note === '' ? '-' : each.note]),
    ),
  )
}

/**
 * The derived columns a format declares (D-334): each with what it works out
 * and what it comes out as, and the view anything can read them from.
 */
export function derivedText(declaration: FormatDeclaration, others: readonly FormatDeclaration[]): string {
  const list = declaration.derived ?? []
  if (list.length === 0) return ''
  const { compiled } = compileDerived(
    declaration,
    others.filter((each) => each.name !== declaration.name),
  )
  return section(
    `${plural(list.length, 'computed column')} — worked out on read, never typed, and in SQL as \`${derivedViewNameFor(declaration)}\``,
    table(
      ['Name', 'Works out', 'Comes out as', 'Why'],
      list.map((each) => {
        const type = compiled.find((one) => one.declaration.name === each.name)?.type
        const as =
          type === undefined
            ? '-'
            : type.kind === 'MONEY'
              ? 'money'
              : type.kind === 'DATE'
                ? 'a date'
                : type.unit === undefined
                ? 'a number'
                : `a number in ${type.unit}`
        return [`\`${each.name}\``, `\`${each.expression}\``, as, each.note === '' ? '-' : each.note]
      }),
    ),
  )
}

/** One derived figure as a reader sees it, or the reason its cell is empty. */
export function derivedValueText(value: DerivedValue): string {
  if (value.kind === 'EMPTY') return `empty — ${value.reason}`
  if (value.kind === 'MONEY') {
    return value.currency === undefined
      ? numberText(value.minor / 100)
      : formatMoney(moneyAmount(value.minor, value.currency))
  }
  if (value.kind === 'DATE') return value.date
  return `${numberText(value.value)}${value.unit === undefined ? '' : ` ${value.unit}`}`
}

/** A derived column as `declare_format` takes it: `{ name, works_out, note }`. */
export function derivedOfOffered(offered: unknown, index: number): Result<DerivedDeclaration, string> {
  const where = `Computed column ${String(index + 1)}`
  if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
    return { ok: false, error: `${where} is not an object with a \`name\` and \`works_out\`.` }
  }
  const entry = offered as Record<string, unknown>
  const unknown = Object.keys(entry).filter((key) => !['name', 'works_out', 'note'].includes(key))
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `${where} was given ${unknown.join(', ')}; a computed column has a \`name\`, \`works_out\` and a \`note\`.`,
    }
  }
  const name = typeof entry['name'] === 'string' ? entry['name'].trim() : ''
  const worksOut = entry['works_out']
  if (typeof worksOut !== 'string' || worksOut.trim() === '') {
    return { ok: false, error: `${where}${name === '' ? '' : ` (${name})`} has no \`works_out\`.` }
  }
  return ok(derivedColumn(name, worksOut.trim(), typeof entry['note'] === 'string' ? entry['note'] : ''))
}

export function identitiesText(declaration: FormatDeclaration): string {
  if (declaration.identities.length === 0) {
    return (
      'This format makes no claim, so no row of ' +
      'it is ever proved or failed. If something *should* hold, `extend_format` adds a ' +
      'claim, and so does the format’s own table in the app.'
    )
  }
  return paragraphs(
    section(
      `${plural(declaration.identities.length, 'claim')} — what this format claims`,
      table(
        ['Claim', 'Holds', 'Tolerance', 'Why'],
        declaration.identities.map((each) => [
          each.name,
          `\`${each.expression}\``,
          toleranceText(each.tolerance),
          each.note === '' ? '-' : each.note,
        ]),
      ),
    ),
    'These are judged as a row is read rather than stored with it, and a row a claim fails on ' +
      'is **kept and reported** — a label whose macros come to 61.6 against a printed 62 is a ' +
      'real label. `format_rows` carries the verdict for each row: proved, failed, or unchecked ' +
      'when the row has nothing in a column the claim names. A tolerance on a money column is ' +
      'in minor units.',
  )
}

/** The rule sets a format declares, each as the sentence `declare_format` takes (D-273). */
export function ruleSetsText(declaration: FormatDeclaration): string {
  const sets = declaration.ruleSets ?? []
  if (sets.length === 0) return ''
  return paragraphs(
    `${plural(sets.length, 'rule set')} \u2014 its rows set a link of another format, applied on a write of it and by \`apply_rules\``,
    table(
      ['Rule set', 'Sets', 'Note'],
      sets.map((each) => [`\`${each.name}\``, `\`${ruleSetText(each)}\``, each.note === '' ? '-' : each.note]),
    ),
  )
}
