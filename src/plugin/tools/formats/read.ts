/** `format_rows`: a format's rows, filtered, searched, joined one hop and cut short (M19 U2). Split from tools/formats.ts (M67 U9). */

import { toISODate } from '@/core/time.ts'
import { today } from '../../today.ts'
import { savedViewArgs, savedViewSaid, shownViewNamed } from '../saved.ts'
import { verdictSentence } from '@/domain/format/identity.ts'
import { isList, readValue, verdictsOf, type StoredRow } from '@/domain/format/row.ts'
import { type ColumnDeclaration, type FormatDeclaration, labelColumn } from '@/domain/format/declaration.ts'
import { listFormats, rowCountOf, listDeclarations } from '@/data/repositories/formatRepository.ts'
import { countRows, linkLabels, listRows, type RowQuery } from '@/data/repositories/formatRowRepository.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { aggregatesOf, foldAggregate, indexOf, inputsWithAggregates, type FormatIndex, type RowAggregate } from '@/data/repositories/formatJoinRepository.ts'
import { aggregateFigure, aggregateSentence } from '@/domain/format/aggregate.ts'
import { SEEDED_UNITS, type UnitTable } from '@/domain/format/unit.ts'
import { elsewhereLabels, elsewhereValues } from '../../elsewhere.ts'
import { fileLabels } from '../../fileCells.ts'
import { readDocument, type Document } from '../../document.ts'
import type { Database } from 'sql.js'
import { count, money, paragraphs, plural, section, table } from '../../format.ts'
import { type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { chosenColumns, filteredQuery, filterRefusalText } from '@/data/export/formatExport.ts'
import { columnValues } from '@/data/repositories/formatValuesRepository.ts'
import { evaluateIdentity, type IdentityInputs } from '@/domain/format/identity.ts'
import { derivedOf, type RowDerived } from '@/data/repositories/formatDerivedRepository.ts'
import { ToolInputError, booleanProp, limitArg, numberProp, optionalBoolean, optionalNumber, optionalString, requireString, stringProp, PATH_PROP, type Args, type PluginTool } from '../tool.ts'
import { nearMatchText, nearValues } from '../../near.ts'
import { ROWS_DEFAULT, ROWS_MAX, withFormat } from './resolve.ts'
import { derivedValueText } from './text.ts'
import { Format } from '@/domain/format/format.ts'

// --- format_rows ------------------------------------------------------------

/**
 * The day a question is asked on, `YYYY-MM-DD` — the plugin's own clock
 * (`../today.ts`, S-064), read here at the edge and handed to the engine, which
 * reads none (M49 U2, D-472).
 */
export function askedOn(): string {
  return toISODate(today())
}

/**
 * **`match` and `search`, as every tool that filters a format's rows takes
 * them** — `format_rows`, and `show_format` since M44 U6 — so the two cannot
 * drift in what they promise. Read by `filterArgs`.
 */
export const MATCH_PROP = {
  type: 'object',
  description:
    'Column name to the value it must equal. Text and enum columns match without ' +
    'regard to case; money or a quantity, a range: `10..50 ILS`. A list is any of them (`[planned, in_progress]`; a list column holding any), ' +
    '`{not: x}` or `{not: [a, b]}` none (empty passes), `null` empty. ' +
    'A date takes `today`, `yesterday`, `tomorrow`, `before|after today`, `within|last 14 days`, `this|last|next week|month|year`.',
  additionalProperties: true,
} as const

export const SEARCH_PROP = stringProp('A substring, in every column as shown but yes/no.')

// `chosenColumns` moved to `data/export/formatExport.ts` (M63 U4), where the app's export reads it too.

/**
 * **A filter, read the one way every reader reads it** (M44 U6): the caller's
 * `match` and `search` as the `RowQuery` `filterQuery` makes of them, which is
 * what `show_format` and the app's format screen hand `listRows` too. Refused
 * in the tool's words, naming the argument.
 */
export function filterArgs(
  db: Database,
  declaration: FormatDeclaration,
  args: Args,
  declarations: readonly Format[] = listFormats(db),
): { readonly filter: RowFilter; readonly query: RowQuery } {
  const raw = args['match']
  if (raw !== undefined && raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) {
    throw new ToolInputError('`match` must be an object of column name to value.')
  }
  const search = optionalString(args, 'search')
  const filter: RowFilter = {
    ...(raw === undefined || raw === null ? {} : { match: raw as Record<string, unknown> }),
    ...(search === undefined ? {} : { search }),
  }
  return { filter, query: filteredQuery(db, declaration, filter, declarations, askedOn()) }
}

/** One value, printed the way the app prints that kind of thing. */
export function cellText(
  column: ColumnDeclaration,
  row: StoredRow,
  labels: ReadonlyMap<string, string> = new Map(),
): string {
  const value = readValue(column, row)
  if (value === undefined) return '-'
  // **A link prints what the row it names is called** (M22 U1). The id is what
  // is stored and what a write has to send; it is not what a reader came for,
  // and `supersedes: 0c0af4de-…` cost a second call every time anybody read
  // one. An id with no label is a row that is gone or a target with no text
  // column, and then the id is the only name it has.
  if (column.type === 'link' && typeof value === 'string') return labels.get(value) ?? value
  // **A row elsewhere prints what it holds now beside it** (M47 U4, D-461):
  // `F:/projects/site/site.emd S1 U5 → unit S1 U5 · built`, or why not.
  if (column.type === 'elsewhere' && typeof value === 'string') {
    const read = labels.get(value)
    return read === undefined ? value : `${value} → ${read}`
  }
  // **A file that has gone says so** (M37 U6): `scans/a.pdf · missing`.
  if (column.type === 'file' && typeof value === 'string') {
    const read = labels.get(value)
    return read === undefined ? value : `${value} · ${read}`
  }
  // Several rows, each by its name (M27 U2, D-300).
  if (isList(value)) return value.map((id) => labels.get(id) ?? id).join(', ')
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value
  // **A quantity prints its unit and is never a bare number** (U4c, D-225).
  // `150` beside `200` where one is grams and the other millilitres is the
  // reading this type exists to prevent, and a caller reads this text.
  if ('amount' in value) return `${String(value.amount)} ${value.unit}`
  return money(value)
}

/**
 * A row as a block rather than a table cell.
 *
 * Thirty-one columns across a markdown table is a row nobody can read, and the
 * format this engine was designed against has thirty-one. So: a table when the
 * caller narrowed the columns, and a block per row when it did not — which is
 * also what the vault note this format came from looks like. An empty column is
 * left out of a block entirely; that a figure is absent is legible from its
 * absence, and printing thirty dashes per row is the sort of output that makes
 * a conversation expensive for nothing.
 */
/**
 * One row with its links resolved and its aggregates folded (U4b, D-224).
 *
 * Carried into `rowBlock` rather than recomputed inside it, because the two
 * things a reader sees — a total, and a verdict about that total — have to have
 * come off the same fold. A block printing `total_kcal: 2140` beside
 * `per_serving: proved` computed from a second, later fold would be a verifier
 * proving something other than what it showed, which is the law this file is
 * built on (D-138).
 */
interface JoinedRow {
  readonly inputs: IdentityInputs
  readonly aggregates: readonly RowAggregate[]
  /** Its derived figures, out of the same SQL the view is (D-334). */
  readonly derived?: readonly RowDerived[]
}

function joinOf(
  document: Document,
  declaration: FormatDeclaration,
  row: StoredRow,
  formats: FormatIndex,
  units: UnitTable,
): JoinedRow {
  return {
    inputs: inputsWithAggregates(document.db, declaration, row, formats, units),
    aggregates: aggregatesOf(document.db, declaration, row, formats, units),
    derived: derivedOf(document.db, declaration, [row], formats, units, askedOn()).get(row.id) ?? [],
  }
}

/**
 * Text longer than `max`, cut there and said to be — on one line, since it is
 * printed inside a list or a table (M38 U1). A dry run echoed a 16 KB note in
 * full, the largest cost of a read after the reading itself; what a person
 * checks there is that the right column landed, which the start shows.
 */
export function cutShort(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max).trimEnd()}… (${text.length.toLocaleString('en-US')} characters, cut short here)`
}

export function rowBlock(
  declaration: FormatDeclaration,
  row: StoredRow,
  units: UnitTable = SEEDED_UNITS,
  joined: JoinedRow | undefined = undefined,
  labels: ReadonlyMap<string, string> = new Map(),
  cutAt: number | undefined = undefined,
): string {
  const lines = declaration.columns
    .map((column) => ({ column, text: cutAt === undefined ? cellText(column, row, labels) : cutShort(cellText(column, row, labels), cutAt) }))
    .filter((one) => one.text !== '-')
    .map((one) => `- ${one.column.name}: ${one.text}${one.column.unit === undefined ? '' : ` ${one.column.unit}`}`)
  // **The totals go above the proofs** (U4b), because an identity may name one:
  // a reader following `per_serving: failed — 452 against 430` needs the figure
  // that went into it to already be on the page.
  const worked = (joined?.derived ?? []).map(
    (each) => `- ${each.compiled.declaration.name}: ${derivedValueText(each.value)} (derived)`,
  )
  const totals = (joined?.aggregates ?? []).map(
    (each) => `- ${aggregateSentence(each.aggregate, each.value)}`,
  )
  // **The verdicts go with the row rather than in a summary underneath.** A
  // proof that is true of something the reader has to go and find is the shape
  // D-138 keeps catching, and this is the surface where a row is actually read.
  const proofs = (
    joined === undefined
      ? verdictsOf(Format.of(declaration), row, units)
      : declaration.identities.map((identity) => ({
          identity,
          verdict: evaluateIdentity(identity, joined.inputs, units),
        }))
  ).map((each) => `- ${verdictSentence(each.identity, each.verdict)}`)
  return [`**${row.id}**`, ...lines, ...worked, ...totals, ...proofs].join('\n')
}

export const formatRowsTool: PluginTool = {
  definition: {
    name: 'format_rows',
    title: 'Rows of a declared format',
    description:
      'The rows this document holds of one declared format. Ask `formats` first for the ' +
      'column names — they belong to the document. `match` filters on exact values (text and ' +
      'enum members case-insensitively; a list column, the rows holding the one named), `search` a substring in every column as shown (a price ' +
      'as 12.90, a link by its row’s name) but yes/no, and `order` sorts by any column, computed too — by default the one a row is named ' +
      'by, which is its first text column. Narrow `columns` to get a table of ' +
      'just those — a computed column (a total, or one worked out from the row) by its name too; leave it out and each row comes back in full with its empty columns left ' +
      'out, **and with what its claims say about it** — proved, failed, or unchecked when ' +
      'the row has nothing in a column one of them names. Every row carries the id the other ' +
      'tools use to correct or remove it. Reads the file; never modifies it.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format, by name. `formats` lists them.'),
        match: MATCH_PROP,
        search: SEARCH_PROP,
        columns: {
          type: 'array',
          description: 'Column names to show, as a table — stored or computed. Omit for every column.',
          items: { type: 'string' },
        },
        order: stringProp('A declared column to sort by. Defaults to the column a row is named by — its first text column — which is what the screen sorts by too. Ordering by the generated id shuffles, since an id is generated rather than counted.'),
        descending: booleanProp('Sort the other way. Defaults to false.'),
        limit: {
          type: 'number',
          description: `Rows to return. Defaults to ${String(ROWS_DEFAULT)}, at most ${String(ROWS_MAX)}.`,
        },
        offset: numberProp('Rows to skip first — the `offset` a cut-short answer hands back for the rest.'),
        values: stringProp('A column: each value it holds and how many rows, under the other filters.'),
        view: stringProp(
          'A saved view’s name: its match, search, order and columns, under any given here.',
        ),
      },
      required: ['path', 'format'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  run: async (given) => {
    const path = requireString(given, 'path')
    const name = requireString(given, 'format')
    const limit = limitArg(given, ROWS_DEFAULT, ROWS_MAX)
    const offset = Math.max(0, Math.floor(optionalNumber(given, 'offset') ?? 0))
    const viewName = optionalString(given, 'view')

    return readDocument(path, (document) =>
      withFormat(document, name, async (declaration) => {
        // **A saved view by its name** (M53 U5, D-520): its filter, order and
        // columns laid under whatever this call gives.
        const saved = viewName === undefined ? undefined : shownViewNamed(document.db, declaration.name, viewName)
        const args = saved === undefined ? given : savedViewArgs(saved, given, { withFolds: false, columnsAsList: true })
        // A worked-out figure may be asked for by name beside the stored ones:
        // a derived column (D-334), and a total folded from the rows that point
        // here (M38 U5) — `recipe has no column total_kcal` was a figure the
        // full block printed and the table refused.
        const derivedNames = new Set((declaration.derived ?? []).map((each) => each.name))
        const totalNames = new Set(declaration.aggregates.map((each) => each.name))
        const asked = Array.isArray(args['columns']) ? (args['columns'] as unknown[]) : undefined
        const wantedDerived = (asked ?? []).filter(
          (each): each is string => typeof each === 'string' && (derivedNames.has(each) || totalNames.has(each)),
        )
        const columns = chosenColumns(
          declaration,
          asked === undefined ? args : { ...args, columns: asked.filter((each) => !wantedDerived.includes(each as string)) },
          [...derivedNames, ...totalNames],
        )
        const narrowed = args['columns'] !== undefined && args['columns'] !== null
        const order = optionalString(args, 'order')
        // A computed column sorts too (M49 U1, D-471), as the screen sorts it.
        if (order !== undefined && !declaration.columns.some((one) => one.name === order) && !derivedNames.has(order)) {
          throw new ToolInputError(
            `\`order\` names ${order}, which ${declaration.name} has not got. It has ` +
              `${[...declaration.columns.map((one) => one.name), ...derivedNames].join(', ')}.`,
          )
        }

        const valuesOf = optionalString(args, 'values')
        if (valuesOf !== undefined) return valuesText(document.db, declaration, valuesOf, filterArgs(document.db, declaration, args).filter)

        const { query: filtered } = filterArgs(document.db, declaration, args)
        // **The default order is the column a row is named by, not its id**
        // (M22 U1). An id is generated rather than counted, so ordering by it
        // shuffles: M20's units came back U5, T4, U3, U1, U6, T1, U4, U0, U7,
        // U2. The screen has defaulted to this column since D-216 and the tool
        // never did, which is a parity gap in the plain sense — the same rows,
        // read two ways, in two orders.
        const sorted = order ?? labelColumn(declaration)?.name
        const request: RowQuery = {
          ...filtered,
          ...(sorted === undefined ? {} : { order: sorted }),
          descending: optionalBoolean(args, 'descending') ?? false,
          limit,
          offset,
        }

        const total = countRows(document.db, declaration, request)
        const rows = listRows(document.db, declaration, request)

        if (rows.length === 0 && offset > 0 && total > 0) {
          return `${plural(total, 'row')} of ${declaration.title} match, and \`offset: ${String(offset)}\` is past the last of them.`
        }
        if (rows.length === 0) {
          const held = rowCountOf(document.db, declaration)
          // A column that alone excludes everything names what it holds near
          // the value asked (M66 U3, D-662) — never a guess across words.
          const asked = args['match']
          const near =
            held === 0 || typeof asked !== 'object' || asked === null || Array.isArray(asked)
              ? []
              : nearValues(document.db, declaration, asked as Record<string, unknown>, listFormats(document.db))
          return paragraphs(
            `No ${declaration.title.toLowerCase()} rows match.`,
            held === 0
              ? `${declaration.name} has no rows at all yet — \`record_format_rows\` is what puts one in.`
              : `${declaration.name} holds ${plural(held, 'row')}; ` +
                'the filters are what excluded them.' +
                (near.length === 0 ? '' : ` ${nearMatchText(near)}`),
          )
        }

        // **What this batch's links are called**, read once like the units and
        // the formats below and for the same reason: it is a query, and it does
        // not change between rows.
        // A row in another document is read there, and what it holds now goes
        // beside it (M47 U4, D-461) — the shown rows only, each file once.
        const labels = new Map([
          ...linkLabels(document.db, rows, declaration, listDeclarations(document.db)),
          ...(await elsewhereLabels(elsewhereValues(declaration, rows), path)),
          ...fileLabels(declaration, rows, path),
        ])

        // **The rest is one call away, and the answer says which** (M38 U5).
        // A trial listing 250 rows read the first 200 and had no way to the
        // other fifty but a filter it had to invent.
        const last = offset + rows.length
        const shown =
          total === rows.length ? '' : `, showing ${count(offset + 1)}–${count(last)}`
        const rest =
          last < total
            ? `Showing ${count(offset + 1)}–${count(last)} of ${plural(total, 'row')}. The rest: the same call with \`offset: ${String(last)}\`` +
              `${rows.length < ROWS_MAX ? ` (and \`limit\` up to ${count(ROWS_MAX)})` : ''}.`
            : undefined

        return paragraphs(
          `${plural(total, 'row')} of ${declaration.title}${shown}${saved === undefined ? '' : ` in the saved view ${saved.name} (${savedViewSaid(saved)})`}.`,
          narrowed
            ? ((): string => {
                const formats = indexOf(listFormats(document.db))
                const units = listUnits(document.db)
                const figures =
                  wantedDerived.some((name) => derivedNames.has(name))
                    ? derivedOf(document.db, declaration, rows, formats, units, askedOn())
                    : new Map<string, readonly RowDerived[]>()
                const totals = declaration.aggregates.filter((each) => wantedDerived.includes(each.name))
                return table(
                  ['Id', ...columns.map((column) => column.name), ...wantedDerived],
                  rows.map((row) => {
                    const folded = new Map(
                      totals.map((each) => [each.name, foldAggregate(document.db, each, row.id, formats, units)]),
                    )
                    return [
                      row.id,
                      ...columns.map((column) => cellText(column, row, labels)),
                      ...wantedDerived.map((name) => {
                        const sum = folded.get(name)
                        if (sum !== undefined) return sum.kind === 'VALUE' ? aggregateFigure(sum) : 'unchecked'
                        const found = figures.get(row.id)?.find((each) => each.compiled.declaration.name === name)
                        return found === undefined || found.value.kind === 'EMPTY' ? '-' : derivedValueText(found.value)
                      }),
                    ]
                  }),
                )
              })()
            : ((): string => {
                // **The document's units and the document's formats** — U4a
                // carried the first of these onto the plan and never spent it
                // here, so a verdict was judged against the table this build
                // ships rather than the one the file holds. Read once for the
                // batch, because both are a query and neither changes between
                // rows.
                const units = listUnits(document.db)
                const formats = indexOf(listFormats(document.db))
                return rows
                  .map((row) =>
                    rowBlock(
                      declaration,
                      row,
                      units,
                      joinOf(document, declaration, row, formats, units),
                      labels,
                    ),
                  )
                  .join('\n\n')
              })(),
          rest,
        )
      }),
    )
  },
}

/**
 * **A column's values, counted** (M37 U4) — the header menu's list, as a
 * conversation reads it: under the other columns held and the search, the
 * column's own hold set aside, so the counts are what is left to narrow by.
 */
function valuesText(db: Database, declaration: FormatDeclaration, name: string, filter: RowFilter): string {
  const read = columnValues(db, declaration, name, filter, listDeclarations(db), askedOn())
  if (!read.ok) throw new ToolInputError(filterRefusalText(read.error.kind === 'NO_COLUMN' ? 'values' : 'match', declaration, read.error))
  const found = read.value
  const lead = `${plural(found.rows, 'row')} of ${declaration.title}${filter.match === undefined && filter.search === undefined ? '' : ' under the other filters'}.`
  if (found.kind === 'PASSAGES') return paragraphs(lead, `${name} holds passages, not values to list — \`search\` finds them.`)
  if (found.kind === 'RANGE') {
    return paragraphs(
      lead,
      table(['In', 'Rows', 'Least', 'Most'], [
        ...found.units.map((each) => [each.unit, count(each.count), each.least, each.most]),
        ...(found.empty === 0 ? [] : [['(empty)', count(found.empty), '-', '-']]),
      ]),
      `Held by a range in one of them: \`match:{${name}: "10..50 ${found.units[0]?.unit ?? 'ILS'}"}\`.`,
    )
  }
  return paragraphs(
    lead,
    // A date's words around today first, as the header menu lists them (M53 F6, D-528).
    found.words === undefined
      ? undefined
      : section(
          'Around today',
          [
            table(['Words', 'Rows'], found.words.map((each) => [each.value, count(each.count)])),
            `Held by the words, not a date, so it is current tomorrow: \`match:{${name}: "this week"}\`.`,
          ].join('\n\n'),
        ),
    table(['Value', 'Rows'], [
      ...found.values.map((each) => [each.value === each.label ? each.value : `${each.label} (${each.value})`, count(each.count)]),
      ['(empty)', count(found.empty)],
    ]),
  )
}
