/**
 * The artefact: **a format declaration as a `.format.md` a model can emit and a
 * person can read and diff** (D-215): frontmatter, a pipe table per part, and every
 * other line kept verbatim as the format's notes — the prose is half of a real note.
 * - Nothing is padded to align, so renaming one column is a one-line diff.
 * - Not a general markdown or YAML parser: it accepts only what `write` could have
 *   produced, since round-tripping is what makes "read and diff" mean anything.
 * - Older headers still read; a new header is written only when a format needs it.
 */

import { err, ok, type Result } from '@/core/result.ts'
import { DECLARATION_LANGUAGE, type ColumnDeclaration, type ColumnType, type FormatDeclaration, COLUMN_TYPES } from './declaration.ts'
import { declarationRejection } from './declarationProblems.ts'
import {
  aggregate,
  AGGREGATE_KINDS,
  overText,
  parseFilter,
  type AggregateDeclaration,
  type AggregateFilter,
} from './aggregate.ts'
import { derived, type DerivedDeclaration } from './derived.ts'
import { constraintText, parseConstraint, type RowConstraint } from './constraint.ts'
import { parseRollup, rollupText, type RollupDeclaration } from './rollup.ts'
import { parseRuleSet, ruleSetText, type RuleSetDeclaration } from './rule.ts'
import { foundByText, parseFoundBy, type FoundBy } from './foundBy.ts'
import { identity, readTolerance, toleranceText, type IdentityDeclaration } from './identity.ts'
import { SEEDED_UNITS, type UnitTable } from './unit.ts'
import { Format } from './format.ts'

/** What the file is called, by convention — `ingredient.format.md`. */
export const ARTEFACT_EXTENSION = '.format.md'

/**
 * The columns table's header, and the order the cells are written in. Read by
 * position and checked exactly, so a reordered table is refused, never misread.
 */
const TABLE_HEADER = [
  'column',
  'type',
  'points at',
  'unit',
  'per',
  'required',
  'values',
  'min',
  'max',
  'note',
] as const

/**
 * The columns table with `unique` beside `required` (D-255). Written only by a
 * declaration with a unique column, so a text document (D-246) does not get a
 * diff on every format over a fact none of them has.
 */
const TABLE_HEADER_V5 = [
  'column',
  'type',
  'points at',
  'unit',
  'per',
  'required',
  'unique',
  'values',
  'min',
  'max',
  'note',
] as const

/**
 * The columns table with a `scale` beside `per` (D-257) — the places a `decimal`
 * keeps. Written only by a declaration with a decimal, as `TABLE_HEADER_V5` is; it
 * carries `unique` too.
 */
const TABLE_HEADER_V6 = [
  'column',
  'type',
  'points at',
  'unit',
  'per',
  'scale',
  'required',
  'unique',
  'values',
  'min',
  'max',
  'note',
] as const

/** The columns table as language 3 wrote it, before `per` (D-225). Read, never written. */
const TABLE_HEADER_V3 = [
  'column',
  'type',
  'points at',
  'unit',
  'required',
  'values',
  'min',
  'max',
  'note',
] as const

/** The columns table as languages 1 and 2 wrote it, before a link (D-224). Read, never written. */
const TABLE_HEADER_V2 = ['column', 'type', 'unit', 'required', 'values', 'min', 'max', 'note'] as const

/** Between a link's target and how it is found: `paycheck, found by date in period`. */
const FOUND_BY_SEPARATOR = ', found by '

/** Which header the columns table was written in. */
type TableShape = 'V2' | 'V3' | 'V4' | 'V5' | 'V6'

/**
 * The identities table (D-222), read by position like the columns. `holds` keeps the
 * equation exactly as typed, never rewritten into a canonical form, so it diffs.
 */
const IDENTITY_HEADER = ['claim', 'holds', 'tolerance', 'note'] as const

/** The same table under its older word, `identity`. Read, never written. */
const IDENTITY_HEADER_BEFORE = ['identity', 'holds', 'tolerance', 'note'] as const

/**
 * The aggregates table (D-224). `over` is one cell because *which rows* is one fact:
 * `format.column`, with any order and filter after it (D-260) —
 * `paycheck_line.paycheck where deduction_type.reduces_net is true`.
 */
const AGGREGATE_HEADER = ['aggregate', 'of', 'over', 'works out', 'unit', 'note'] as const

/** The constraints table (D-259): the rule as one sentence, and why. Like every table after the columns, written only when non-empty. */
const CONSTRAINT_HEADER = ['constraint', 'note'] as const

/** The rollups table (D-271): a name, the sentence as one cell, and why. */
const ROLLUP_HEADER = ['rollup', 'works out', 'note'] as const

/** The rule sets table (D-273), on the format whose rows are the rules. */
const RULE_SET_HEADER = ['rule set', 'sets', 'note'] as const

/** The derived columns table (D-334): a name, the expression exactly as typed, and why. */
const DERIVED_HEADER = ['derived', 'works out', 'note'] as const

/** What the frontmatter says when a format was declared to make no claim. */
const NO_CHECKS = 'none'

/** The frontmatter key that says it: `claims: none`, and the older `checks: none` still read. */
const NO_CHECKS_KEY = 'claims'
const NO_CHECKS_KEY_BEFORE = 'checks'

/** A declaration as text — deterministic, so two versions of a format diff as two files. */
export function write(format: Format): string {
  const withScale = format.columns.some((column) => column.scale !== undefined)
  const withUnique = withScale || format.columns.some((column) => column.unique)
  const header = withScale ? TABLE_HEADER_V6 : withUnique ? TABLE_HEADER_V5 : TABLE_HEADER
  const rows = format.columns.map((column) =>
    row([
      column.name,
      column.type,
      // A link found by a date says so in the cell that names what it points
      // at (D-350) — one fact about the link, and no new header on every format.
      column.foundBy === undefined
        ? (column.target ?? '')
        : `${column.target ?? ''}${FOUND_BY_SEPARATOR}${foundByText(column.foundBy)}`,
      column.unit ?? '',
      column.per ?? '',
      ...(withScale ? [column.scale === undefined ? '' : String(column.scale)] : []),
      column.required ? 'yes' : 'no',
      ...(withUnique ? [column.unique ? 'yes' : 'no'] : []),
      column.values.join(', '),
      column.minimum === undefined ? '' : String(column.minimum),
      column.maximum === undefined ? '' : String(column.maximum),
      column.note,
    ]),
  )

  const identities = format.declaration.identities.map((each) =>
    row([each.name, each.expression, toleranceText(each.tolerance), each.note]),
  )

  const aggregates = format.declaration.aggregates.map((each) =>
    row([
      each.name,
      each.kind.toLowerCase(),
      overText(each),
      each.expression,
      each.unit ?? '',
      each.note,
    ]),
  )

  const constraints = (format.declaration.constraints ?? []).map((each) =>
    row([constraintText(each), each.note]),
  )

  const rollups = (format.declaration.rollups ?? []).map((each) =>
    row([each.name, rollupText(each), each.note]),
  )

  const ruleSets = (format.declaration.ruleSets ?? []).map((each) =>
    row([each.name, ruleSetText(each), each.note]),
  )

  const derivedRows = (format.declaration.derived ?? []).map((each) =>
    row([each.name, each.expression, each.note]),
  )

  const notes = format.declaration.notes.trim()
  return [
    '---',
    `format: ${format.name}`,
    `title: ${format.declaration.title}`,
    `language: ${format.declaration.language}`,
    // Written only when true: the person said *nothing about one of these has to add up*.
    ...(format.declaration.nothingMustHold ? [`${NO_CHECKS_KEY}: ${NO_CHECKS}`] : []),
    // Which pack owns it (D-269), and which columns are the pack's rather than a person's.
    ...(format.declaration.owner === undefined
      ? []
      : [
          `pack: ${format.declaration.owner.pack}`,
          `written: ${format.declaration.owner.written}`,
          `pack columns: ${format.declaration.owner.columns.join(', ')}`,
        ]),
    '---',
    '',
    ...(notes === '' ? [] : [notes, '']),
    row(header),
    row(header.map(() => '---')),
    ...rows,
    ...(identities.length === 0
      ? []
      : ['', row(IDENTITY_HEADER), row(IDENTITY_HEADER.map(() => '---')), ...identities]),
    ...(aggregates.length === 0
      ? []
      : ['', row(AGGREGATE_HEADER), row(AGGREGATE_HEADER.map(() => '---')), ...aggregates]),
    ...(constraints.length === 0
      ? []
      : ['', row(CONSTRAINT_HEADER), row(CONSTRAINT_HEADER.map(() => '---')), ...constraints]),
    ...(rollups.length === 0
      ? []
      : ['', row(ROLLUP_HEADER), row(ROLLUP_HEADER.map(() => '---')), ...rollups]),
    ...(ruleSets.length === 0
      ? []
      : ['', row(RULE_SET_HEADER), row(RULE_SET_HEADER.map(() => '---')), ...ruleSets]),
    ...(derivedRows.length === 0
      ? []
      : ['', row(DERIVED_HEADER), row(DERIVED_HEADER.map(() => '---')), ...derivedRows]),
    '',
  ].join('\n')
}

/**
 * Text back into a declaration, or one sentence naming the line that is wrong.
 * `neighbours` is every format the document has, this one included — a file declaring
 * one the document has is a revision, so it is filtered here — and links are judged
 * against them, as in a conversation (D-234).
 */
export function read(
  text: string,
  units: UnitTable = SEEDED_UNITS,
  neighbours: readonly FormatDeclaration[] = [],
): Result<FormatDeclaration, string> {
  const parsed = parse(text)
  if (!parsed.ok) return parsed
  const rejection = declarationRejection(
    Format.of(parsed.value),
    neighbours.filter((each) => each.name !== parsed.value.name),
    units,
  )
  return rejection === undefined ? parsed : err(rejection)
}

/**
 * The text's shape only, not yet held to its own rules or its neighbours' (D-336): a
 * whole document needs every declaration in hand first, since links and aggregates
 * point opposite ways. Nothing may use the result until `declarationRejection` passes it.
 */
export function parse(text: string): Result<FormatDeclaration, string> {
  const lines = text.replace(/\r\n/g, '\n').split('\n')

  const front = readFrontmatter(lines)
  if (!front.ok) return front

  const found = findTables(lines, front.value.endsAt)
  if (!found.ok) return found

  // An older file is read as what it is, not refused for a column it predates.
  const table =
    found.value.find((each) => each.header === TABLE_HEADER_V6) ??
    found.value.find((each) => each.header === TABLE_HEADER_V5) ??
    found.value.find((each) => each.header === TABLE_HEADER) ??
    found.value.find((each) => each.header === TABLE_HEADER_V3) ??
    found.value.find((each) => each.header === TABLE_HEADER_V2)
  if (table === undefined) {
    return err(
      `No columns table found. A declaration has a table headed ${TABLE_HEADER.join(' | ')}.`,
    )
  }
  const shape: TableShape =
    table.header === TABLE_HEADER_V6
      ? 'V6'
      : table.header === TABLE_HEADER_V5
      ? 'V5'
      : table.header === TABLE_HEADER
        ? 'V4'
        : table.header === TABLE_HEADER_V3
          ? 'V3'
          : 'V2'

  const columns: ColumnDeclaration[] = []
  for (const parsed of table.rows) {
    const column = readColumn(parsed.cells, parsed.line, shape)
    if (!column.ok) return column
    columns.push(column.value)
  }

  const identities: IdentityDeclaration[] = []
  for (const parsed of found.value.find((each) => each.header === IDENTITY_HEADER || each.header === IDENTITY_HEADER_BEFORE)
    ?.rows ?? []) {
    const read = readIdentity(parsed.cells, parsed.line)
    if (!read.ok) return read
    identities.push(read.value)
  }

  const aggregates: AggregateDeclaration[] = []
  for (const parsed of found.value.find((each) => each.header === AGGREGATE_HEADER)?.rows ?? []) {
    const read = readAggregate(parsed.cells, parsed.line)
    if (!read.ok) return read
    aggregates.push(read.value)
  }

  const constraints: RowConstraint[] = []
  for (const parsed of found.value.find((each) => each.header === CONSTRAINT_HEADER)?.rows ?? []) {
    if (parsed.cells.length !== CONSTRAINT_HEADER.length) {
      return err(
        `Line ${parsed.line} has ${parsed.cells.length} cells; every row of the constraints table needs ${CONSTRAINT_HEADER.length} — ${CONSTRAINT_HEADER.join(' | ')}.`,
      )
    }
    const read = parseConstraint(parsed.cells[0] ?? '', parsed.cells[1] ?? '')
    if (!read.ok) return err(`Line ${parsed.line}: ${read.error}`)
    constraints.push(read.value)
  }

  const rollups: RollupDeclaration[] = []
  for (const parsed of found.value.find((each) => each.header === ROLLUP_HEADER)?.rows ?? []) {
    if (parsed.cells.length !== ROLLUP_HEADER.length) {
      return err(
        `Line ${parsed.line} has ${parsed.cells.length} cells; every row of the rollups table needs ${ROLLUP_HEADER.length} — ${ROLLUP_HEADER.join(' | ')}.`,
      )
    }
    const read = parseRollup(parsed.cells[0] ?? '', parsed.cells[1] ?? '', parsed.cells[2] ?? '')
    if (!read.ok) return err(`Line ${parsed.line}: ${read.error}`)
    rollups.push(read.value)
  }

  const ruleSets: RuleSetDeclaration[] = []
  for (const parsed of found.value.find((each) => each.header === RULE_SET_HEADER)?.rows ?? []) {
    if (parsed.cells.length !== RULE_SET_HEADER.length) {
      return err(
        `Line ${parsed.line} has ${parsed.cells.length} cells; every row of the rule sets table needs ${RULE_SET_HEADER.length} — ${RULE_SET_HEADER.join(' | ')}.`,
      )
    }
    const read = parseRuleSet(parsed.cells[0] ?? '', parsed.cells[1] ?? '', parsed.cells[2] ?? '')
    if (!read.ok) return err(`Line ${parsed.line}: ${read.error}`)
    ruleSets.push(read.value)
  }

  const derivedList: DerivedDeclaration[] = []
  for (const parsed of found.value.find((each) => each.header === DERIVED_HEADER)?.rows ?? []) {
    if (parsed.cells.length !== DERIVED_HEADER.length) {
      return err(
        `Line ${parsed.line} has ${parsed.cells.length} cells; every row of the computed columns table needs ${DERIVED_HEADER.length} — ${DERIVED_HEADER.join(' | ')}.`,
      )
    }
    derivedList.push(derived(parsed.cells[0] ?? '', parsed.cells[1] ?? '', parsed.cells[2] ?? ''))
  }

  const notes = lines
    .slice(front.value.endsAt, table.startsAt)
    .join('\n')
    .trim()

  const declaration: FormatDeclaration = {
    language: front.value.language,
    name: front.value.name,
    title: front.value.title,
    notes,
    columns,
    identities,
    aggregates,
    ...(constraints.length === 0 ? {} : { constraints }),
    ...(rollups.length === 0 ? {} : { rollups }),
    ...(ruleSets.length === 0 ? {} : { ruleSets }),
    ...(derivedList.length === 0 ? {} : { derived: derivedList }),
    ...(front.value.pack === undefined
      ? {}
      : {
          owner: {
            pack: front.value.pack.name,
            written: front.value.pack.written,
            // A pack's own file names none: every column it declares is its own.
            columns: front.value.pack.columns ?? columns.map((each) => each.name),
          },
        }),
    nothingMustHold: front.value.nothingMustHold,
  }

  return ok(declaration)
}

interface Frontmatter {
  readonly name: string
  readonly title: string
  readonly language: number
  /** `claims: none` — no claim, said on purpose. */
  readonly nothingMustHold: boolean
  /** `pack:`, `written:` and `pack columns:` — which pack owns it (D-269). */
  readonly pack:
    | { readonly name: string; readonly written: string; readonly columns: readonly string[] | undefined }
    | undefined
  /** The line after the closing `---`. */
  readonly endsAt: number
}

function readFrontmatter(lines: readonly string[]): Result<Frontmatter, string> {
  if (lines[0]?.trim() !== '---') {
    return err('A declaration starts with a --- line. See the head of any .format.md file.')
  }
  const close = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (close === -1) return err('The --- block at the top of the file is never closed.')

  const values = new Map<string, string>()
  for (let index = 1; index < close; index += 1) {
    const line = lines[index] ?? ''
    if (line.trim() === '') continue
    const colon = line.indexOf(':')
    if (colon === -1) return err(`Line ${index + 1} of the --- block is not a key: value pair.`)
    values.set(line.slice(0, colon).trim(), unquote(line.slice(colon + 1).trim()))
  }

  const name = values.get('format')
  if (name === undefined) return err('The --- block needs a `format:` naming the format.')
  const title = values.get('title') ?? name
  const languageText = values.get('language')
  if (languageText === undefined) {
    return err(`The --- block needs a \`language:\`. This build writes ${DECLARATION_LANGUAGE}.`)
  }
  const language = Number(languageText)
  if (!Number.isInteger(language)) {
    return err(`\`language: ${languageText}\` is not a whole number.`)
  }

  const checksKey = values.has(NO_CHECKS_KEY) ? NO_CHECKS_KEY : NO_CHECKS_KEY_BEFORE
  const checks = values.get(checksKey)
  if (checks !== undefined && checks.trim().toLowerCase() !== NO_CHECKS) {
    return err(
      `\`${checksKey}: ${checks}\` is not a value this build knows. The only one is \`${NO_CHECKS}\`, which says this format makes no claim; a claim belongs in the ${IDENTITY_HEADER.join(' | ')} table.`,
    )
  }

  const pack = values.get('pack')
  const written = values.get('written')
  const packColumns = values.get('pack columns')
  if (pack === undefined && (written !== undefined || packColumns !== undefined)) {
    return err('`written:` and `pack columns:` say where a pack writes its format, and the --- block names no `pack:`.')
  }
  if (pack !== undefined && (written === undefined || written.trim() === '')) {
    return err(`\`pack: ${pack}\` needs a \`written:\` saying where its rows are written instead.`)
  }

  return ok({
    name,
    title,
    language,
    nothingMustHold: checks !== undefined,
    pack:
      pack === undefined || written === undefined
        ? undefined
        : {
            name: pack,
            written,
            columns:
              packColumns === undefined
                ? undefined
                : packColumns.split(',').map((each) => each.trim()).filter((each) => each !== ''),
          },
    endsAt: close + 1,
  })
}

interface TableRow {
  readonly cells: readonly string[]
  /** 1-based, for the message. */
  readonly line: number
}

interface ParsedTable {
  /** Which of the known headers this one is, so a caller matches rather than guesses. */
  readonly header: readonly string[]
  readonly rows: readonly TableRow[]
  /** The index of the header line, so everything above it is prose. */
  readonly startsAt: number
  /** The line after the last row, so a second table can be looked for below. */
  readonly endsAt: number
}

/**
 * Every table in the file, each matched to the header it is (D-224), in any order.
 * A header matching none of the known ones is an error naming the line: that is
 * what catches a reordered columns table.
 */
function findTables(
  lines: readonly string[],
  from: number,
): Result<readonly ParsedTable[], string> {
  const known = [
    TABLE_HEADER_V6,
    TABLE_HEADER_V5,
    TABLE_HEADER,
    TABLE_HEADER_V3,
    TABLE_HEADER_V2,
    IDENTITY_HEADER,
    IDENTITY_HEADER_BEFORE,
    AGGREGATE_HEADER,
    CONSTRAINT_HEADER,
    ROLLUP_HEADER,
    RULE_SET_HEADER,
    DERIVED_HEADER,
  ]
  const tables: ParsedTable[] = []

  let index = from
  while (index < lines.length) {
    const cells = splitRow(lines[index] ?? '')
    if (cells === undefined) {
      index += 1
      continue
    }
    const header = known.find((each) => sameHeader(cells, each))
    if (header === undefined) {
      return err(
        `The table at line ${index + 1} has the columns ${cells.join(', ')}; a declaration's tables are headed ${TABLE_HEADER.join(' | ')}, ${IDENTITY_HEADER.join(' | ')}, ${AGGREGATE_HEADER.join(' | ')}, ${CONSTRAINT_HEADER.join(' | ')}, ${ROLLUP_HEADER.join(' | ')}, ${RULE_SET_HEADER.join(' | ')}, or ${DERIVED_HEADER.join(' | ')}.`,
      )
    }

    const rows: TableRow[] = []
    let last = index
    for (let row = index + 1; row < lines.length; row += 1) {
      const line = lines[row] ?? ''
      const parsed = splitRow(line)
      // A blank line ends the table, as in every markdown renderer; skipping it
      // would swallow the next table's header as a row.
      if (parsed === undefined) break
      last = row
      if (parsed.every((cell) => /^:?-{3,}:?$/.test(cell) || cell === '')) continue
      rows.push({ cells: parsed, line: row + 1 })
    }
    if (rows.length === 0) return err(`The table at line ${index + 1} has a header and no rows.`)
    tables.push({ rows, startsAt: index, endsAt: last + 1, header })
    index = last + 1
  }

  return ok(tables)
}

/** One identity's row; the tolerance is `exactly`, `± 2` or `± 2%`, as `toleranceText` writes it. */
function readIdentity(
  cells: readonly string[],
  line: number,
): Result<IdentityDeclaration, string> {
  if (cells.length !== IDENTITY_HEADER.length) {
    return err(
      `Line ${line} has ${cells.length} cells; every row of the claims table needs ${IDENTITY_HEADER.length} — ${IDENTITY_HEADER.join(' | ')}.`,
    )
  }
  const [name = '', expression = '', tolerance = '', note = ''] = cells
  const read = readTolerance(tolerance)
  if (read === undefined) {
    return err(
      `Line ${line} has a tolerance of \`${tolerance}\`. It is \`exactly\`, \`± 2\` or \`± 2%\`.`,
    )
  }
  return ok(identity(name, expression, { tolerance: read, note }))
}

function readColumn(
  cells: readonly string[],
  line: number,
  shape: TableShape,
): Result<ColumnDeclaration, string> {
  const header =
    shape === 'V6'
      ? TABLE_HEADER_V6
      : shape === 'V5'
      ? TABLE_HEADER_V5
      : shape === 'V4'
        ? TABLE_HEADER
        : shape === 'V3'
          ? TABLE_HEADER_V3
          : TABLE_HEADER_V2
  if (cells.length !== header.length) {
    return err(
      `Line ${line} has ${cells.length} cells; every row of the table needs ${header.length} — ${header.join(' | ')}.`,
    )
  }
  const [name = '', type = ''] = cells
  // Positional: `points at`, `per`, `scale` and `unique` exist only in some
  // shapes, so each is read by where that shape puts it.
  const pointsAt = shape === 'V2' ? '' : (cells[2] ?? '')
  const split = pointsAt.indexOf(FOUND_BY_SEPARATOR)
  const target = split === -1 ? pointsAt : pointsAt.slice(0, split).trim()
  let foundBy: FoundBy | undefined
  if (split !== -1) {
    const parsed = parseFoundBy(pointsAt.slice(split + FOUND_BY_SEPARATOR.length))
    if (!parsed.ok) return err(`Line ${line}: ${parsed.error}`)
    foundBy = parsed.value
  }
  const rest = cells.slice(shape === 'V2' ? 2 : 3)
  const unit = rest[0] ?? ''
  const withPer = shape === 'V4' || shape === 'V5' || shape === 'V6'
  const per = withPer ? (rest[1] ?? '') : ''
  const withScale = shape === 'V6'
  const scaleCell = withScale ? (rest[2] ?? '') : ''
  const [required = '', ...after] = rest.slice(withScale ? 3 : withPer ? 2 : 1)
  const withUnique = shape === 'V5' || shape === 'V6'
  const unique = withUnique ? (after[0] ?? '') : 'no'
  const [values = '', min = '', max = '', note = ''] = withUnique ? after.slice(1) : after

  if (!(COLUMN_TYPES as readonly string[]).includes(type)) {
    return err(
      `Line ${line} gives ${name || 'a column'} the type "${type}", which is not one of ${COLUMN_TYPES.join(', ')}.`,
    )
  }

  const requiredFlag = readFlag(required)
  if (requiredFlag === undefined) {
    return err(`Line ${line} has required "${required}"; write yes or no.`)
  }

  const uniqueFlag = readFlag(unique)
  if (uniqueFlag === undefined) {
    return err(`Line ${line} has unique "${unique}"; write yes or no.`)
  }

  const scale = readNumber(scaleCell)
  if (scale === null) {
    return err(`Line ${line} has a scale of "${scaleCell}", which is not a number of places.`)
  }

  const minimum = readNumber(min)
  if (minimum === null) return err(`Line ${line} has a min of "${min}", which is not a number.`)
  const maximum = readNumber(max)
  if (maximum === null) return err(`Line ${line} has a max of "${max}", which is not a number.`)

  return ok({
    name,
    type: type as ColumnType,
    unit: unit === '' ? undefined : unit,
    per: per === '' ? undefined : per,
    required: requiredFlag,
    unique: uniqueFlag,
    scale,
    values: values === '' ? [] : values.split(',').map((value) => value.trim()),
    minimum,
    maximum,
    target: target === '' ? undefined : target,
    ...(foundBy === undefined ? {} : { foundBy }),
    note,
  })
}

/** `every course` — the word, then one format's name (D-397). */
const EVERY_SOURCE = /^every\s+(\S+)$/

/**
 * One aggregate row. `over` is split here, so `recipe_line` with no dot is refused as
 * a missing column rather than read as a column called "".
 */
function readAggregate(
  cells: readonly string[],
  line: number,
): Result<AggregateDeclaration, string> {
  if (cells.length !== AGGREGATE_HEADER.length) {
    return err(
      `Line ${line} has ${cells.length} cells; every row of the aggregates table needs ${AGGREGATE_HEADER.length} — ${AGGREGATE_HEADER.join(' | ')}.`,
    )
  }
  const [name = '', kind = '', over = '', expression = '', unit = '', note = ''] = cells

  const folded = AGGREGATE_KINDS.find((each) => each.toLowerCase() === kind.trim().toLowerCase())
  if (folded === undefined) {
    return err(
      `Line ${line} says ${name || 'an aggregate'} is a "${kind}", which is not one of ${AGGREGATE_KINDS.map((each) => each.toLowerCase()).join(', ')}.`,
    )
  }

  // `security_price.security by as_of where source is FETCHED` — the order first,
  // then the filter (D-272); whether this kind takes an order is the declaration's check.
  const [picked = '', ...filtered] = over.split(' where ')
  const [source = '', ...ordered] = picked.split(' by ')
  const by = ordered.length === 0 ? undefined : ordered.join(' by ').trim()
  // `every course` — every row of the format, in a word (D-397).
  const every = EVERY_SOURCE.exec(source.trim())
  const parts = every === null ? source.split('.') : [every[1] ?? '']
  if (
    every === null &&
    (parts.length !== 2 || parts[0]?.trim() === '' || parts[1]?.trim() === '')
  ) {
    return err(
      `Line ${line} says ${name || 'an aggregate'} runs over "${over}". Write it as the format and the column that points back here — recipe_line.recipe — or, for every row of a format, every course.`,
    )
  }
  let where: AggregateFilter | undefined
  if (filtered.length > 0) {
    const parsed = parseFilter(filtered.join(' where '))
    if ('problem' in parsed) return err(`Line ${line}: ${parsed.problem}`)
    where = parsed
  }

  return ok(
    aggregate(
      name,
      folded,
      every === null
        ? { format: parts[0]?.trim() ?? '', column: parts[1]?.trim() ?? '' }
        : { format: parts[0] ?? '' },
      { expression: expression.trim(), unit: unit === '' ? undefined : unit, note, where, by },
    ),
  )
}

function readFlag(cell: string): boolean | undefined {
  const lowered = cell.toLowerCase()
  if (lowered === 'yes' || lowered === 'y' || lowered === 'true') return true
  if (lowered === 'no' || lowered === 'n' || lowered === 'false' || lowered === '') return false
  return undefined
}

/** `undefined` for an empty cell, `null` for one that is not a number. */
function readNumber(cell: string): number | undefined | null {
  if (cell === '') return undefined
  const value = Number(cell)
  return Number.isFinite(value) ? value : null
}

/** A markdown pipe row's cells, or nothing if the line is not one. */
function splitRow(line: string): readonly string[] | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|') || trimmed.length < 2) return undefined
  return trimmed
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim())
}

function sameHeader(cells: readonly string[], header: readonly string[]): boolean {
  return (
    cells.length === header.length &&
    header.every((expected, index) => cells[index]?.toLowerCase() === expected)
  )
}

/** One row, unpadded. A pipe in a cell is escaped; a newline would end the row, so it is flattened. */
function row(cells: readonly string[]): string {
  return `| ${cells.map((cell) => cell.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')).join(' | ')} |`
}

function unquote(value: string): string {
  const quoted = /^"(.*)"$/.exec(value) ?? /^'(.*)'$/.exec(value)
  return quoted?.[1] ?? value
}
