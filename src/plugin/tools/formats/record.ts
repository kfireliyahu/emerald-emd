/** `record_format_rows` and what the three writes share: a batch, a refusal, and a row's children written in the same call. Split from tools/formats.ts (M67 U9). */

import { savedViewNamed } from '../saved.ts'
import { INPUT_KIND, inputDraft } from '@/domain/format/inputView.ts'
import { inputShapeOf } from '@/ui/formats/addressFilter.ts'
import { companionKeyOf, type StoredValue } from '@/domain/format/row.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import type { FormatNamed } from '@/domain/format/named.ts'
import { rowCountOf, listDeclarations } from '@/data/repositories/formatRepository.ts'
import { insertRows } from '@/data/repositories/formatRowRepository.ts'
import { stageFamily, type OfferedChildren } from '@/data/repositories/formatBatchRepository.ts'
import { linksBack, NEST_ONE_LEVEL, parseNest, type NestAsk } from '@/domain/format/export.ts'
import { err, ok, type Result } from '@/core/result.ts'
import { type Document } from '../../document.ts'
import type { Database } from 'sql.js'
import { paragraphs, plural, table } from '../../format.ts'
import { withFilesPlaced } from '@/domain/format/file.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { rowWriteRefusal } from '@/domain/format/owner.ts'
import { ToolInputError, optionalString, requireString, stringProp, PATH_PROP, WRITES_NOW_PROP, writesNow, type Args, type PluginTool } from '../tool.ts'
import { firstTime } from '../../once.ts'
import { errorText } from '@/core/errorText.ts'
import { listed } from '@/core/text.ts'
import { askedOn, cellText } from './read.ts'
import { BATCH_MAX } from './resolve.ts'
import { ruledOnly } from './text.ts'
import { Format } from '@/domain/format/format.ts'

// --- the three writes -------------------------------------------------------

/** A batch argument, read before the document is opened. */
export function batchOf(args: Args, field: string, noun: string): readonly Record<string, unknown>[] {
  const raw = args[field]
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ToolInputError(`\`${field}\` must be a non-empty array of ${noun} objects.`)
  }
  if (raw.length > BATCH_MAX) {
    throw new ToolInputError(
      `That is ${String(raw.length)} ${noun}s; the ceiling is ${String(BATCH_MAX)} in one call.`,
    )
  }
  return raw.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new ToolInputError(`\`${field}[${String(index)}]\` must be an object.`)
    }
    return entry as Record<string, unknown>
  })
}

/**
 * What a batch would do, with the reasons it would not.
 *
 * **A bad value refuses the whole call and writes nothing**, which is the rule
 * `create_category` already set for a malformed entry: a caller that sent
 * `micros_basis: "Label "` will send the corrected batch a second later, and a
 * half-applied one would have to be reconciled by hand first. A *data*
 * condition — an id that is not there — is per entry, because the rest of the
 * batch is still correct and the answer names every outcome.
 */
export interface Refused {
  readonly index: number
  readonly reason: string
}

export function refusalText(refusals: readonly Refused[], noun: string): string {
  return paragraphs(
    `**Nothing was written.** ${plural(refusals.length, `${noun} was`, `${noun}s were`)} refused, ` +
      'and this tool applies a batch whole or not at all.',
    table(
      ['Entry', 'Why'],
      refusals.map((refusal) => [`#${String(refusal.index + 1)}`, refusal.reason]),
    ),
    'Fix them and send the whole batch again.',
  )
}

// --- record_format_rows -----------------------------------------------------

interface RecordPlan {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly existing: number
  readonly cells: readonly Readonly<Record<string, StoredValue>>[]
  /** One per row of `cells`, drawn in the plan so the batch could name itself. */
  readonly ids: readonly string[]
  /**
   * `cells` before a link's name became its id (D-256) — what the dry run
   * prints, so a person confirming `supersedes: D-240` reads D-240 and not the
   * id it resolved to, which is a row this batch may not have written yet.
   */
  readonly shown: readonly Readonly<Record<string, StoredValue>>[]
  readonly refusals: readonly Refused[]
  /** With `view` (M55 U2, D-536): the input view's name, and per row the columns its defaults filled. */
  readonly through?: { readonly view: string; readonly filled: readonly (readonly string[])[] }
  /** With `nest` (M66 U6, D-657): each child format's rows, written after the rows they belong to. */
  readonly children: readonly ChildPlan[]
}

/** One child format's rows in a write, each with the parent it is written under, by place. */
interface ChildPlan {
  readonly declaration: FormatDeclaration
  readonly link: string
  readonly as: string
  readonly cells: readonly Readonly<Record<string, StoredValue>>[]
  readonly ids: readonly string[]
  readonly shown: readonly Readonly<Record<string, StoredValue>>[]
  readonly parents: readonly number[]
}

/**
 * **A child format written with its parents** (M66 U6, D-657): `export_format_rows`'
 * `nest` (D-603) taken back in — the child as `child` or `child.link`, the key
 * each row holds its children under, and those children by the row they came in.
 */
interface WrittenNest {
  readonly format: string
  readonly as: string
  readonly rows: readonly { readonly parent: number; readonly row: Record<string, unknown> }[]
}

/** One of `nest`'s items: `{format, as}`, or the same as `export_format_rows`' one string. */
function writtenNestOf(given: unknown): { readonly format: string; readonly as: string } {
  let ask: NestAsk
  if (typeof given === 'string') {
    const parsed = parseNest(given)
    if (!parsed.ok) throw new ToolInputError(parsed.error)
    ask = parsed.value
  } else if (typeof given === 'object' && given !== null && !Array.isArray(given)) {
    const item = given as Record<string, unknown>
    const format = item['format']
    if (typeof format !== 'string' || format === '') throw new ToolInputError('Each `nest` names the child `format` written under each row.')
    if ('nest' in item) throw new ToolInputError(NEST_ONE_LEVEL(format))
    const unknown = Object.keys(item).find((key) => key !== 'format' && key !== 'as')
    if (unknown !== undefined) throw new ToolInputError(`A nest written takes \`format\` and \`as\`; \`${unknown}\` is for \`export_format_rows\`.`)
    const as = optionalString(item, 'as')
    ask = { format, ...(as === undefined ? {} : { as }) }
  } else {
    throw new ToolInputError('Each `nest` is an object — `{format: "line", as: "lines"}` — or the same as one string.')
  }
  if (ask.order !== undefined || ask.descending === true || ask.columns !== undefined) {
    throw new ToolInputError('A nest written takes its format and `as`; an order and columns are for `export_format_rows`.')
  }
  const [name = '', , deeper] = ask.format.split('.')
  if (deeper !== undefined) throw new ToolInputError(NEST_ONE_LEVEL(name))
  if (ask.as === '') throw new ToolInputError('A nest\'s `as` is the key each row holds its children under; leave it out for the format\'s name.')
  return { format: ask.format, as: ask.as ?? name }
}

/**
 * **Each row's children taken out of it** (M66 U6), under its nest's key, and
 * the batch's ceiling counting them: a call is as long as everything it writes.
 */
function familiesOf(
  args: Args,
  rows: readonly Record<string, unknown>[],
): { readonly rows: readonly Record<string, unknown>[]; readonly nests: readonly WrittenNest[] } {
  const raw = args['nest']
  if (raw === undefined) return { rows, nests: [] }
  if (!Array.isArray(raw)) throw new ToolInputError('`nest` must be an array, one child format each.')
  const asked = raw.map(writtenNestOf)
  const keys = asked.map((each) => each.as)
  const twice = keys.find((key, at) => keys.indexOf(key) !== at)
  if (twice !== undefined) throw new ToolInputError(`Two nests go under \`${twice}\`; give one an \`as\`.`)
  const nests = asked.map((each) => ({ ...each, rows: [] as { parent: number; row: Record<string, unknown> }[] }))
  const stripped = rows.map((row, parent) => {
    const out: Record<string, unknown> = { ...row }
    for (const nest of nests) {
      if (!Object.hasOwn(out, nest.as)) continue
      const children: unknown = out[nest.as]
      delete out[nest.as]
      if (!Array.isArray(children)) {
        throw new ToolInputError(`\`rows[${String(parent)}].${nest.as}\` must be an array of ${nest.format} rows.`)
      }
      children.forEach((child: unknown, at) => {
        if (typeof child !== 'object' || child === null || Array.isArray(child)) {
          throw new ToolInputError(`\`rows[${String(parent)}].${nest.as}[${String(at)}]\` must be an object.`)
        }
        nest.rows.push({ parent, row: child as Record<string, unknown> })
      })
    }
    return out
  })
  const total = rows.length + nests.reduce((sum, nest) => sum + nest.rows.length, 0)
  if (total > BATCH_MAX) {
    throw new ToolInputError(`That is ${String(total)} rows with their children; the ceiling is ${String(BATCH_MAX)} in one call, children counted.`)
  }
  return { rows: stripped, nests }
}

/**
 * Each nest's child format and its link back, read off the graph as
 * `export_format_rows` reads it (D-603) — refused when there is none, or two and
 * the nest did not say which, or a child names the link it is given.
 */
function childrenOf(
  document: Document,
  parent: FormatDeclaration,
  nests: readonly WrittenNest[],
): Result<readonly (OfferedChildren & { readonly as: string })[], string> {
  const listed = listDeclarations(document.db)
  const out: (OfferedChildren & { readonly as: string })[] = []
  for (const nest of nests) {
    const [name = '', named] = nest.format.split('.')
    if (parent.columns.some((column) => column.name === nest.as)) {
      return err(`\`${nest.as}\` is a column of ${parent.name}, so children cannot go under it; give the nest another \`as\`.`)
    }
    const resolved = resolveWritable(document, name)
    if ('refusal' in resolved) return err(resolved.refusal)
    const child = resolved.format.declaration
    const backs = linksBack(listed, child.name, parent.name)
    const listedBacks = backs.map((each) => `${child.name}.${each}`).join(' or ')
    let link: string
    if (named !== undefined) {
      if (!backs.includes(named)) {
        return err(
          `\`nest\` names ${child.name}.${named}, which is not a link to ${parent.name}. ` +
            (backs.length === 0 ? `${child.name} has no link to ${parent.name}.` : `Its links to ${parent.name}: ${listedBacks}.`),
        )
      }
      link = named
    } else if (backs.length === 0) {
      return err(`${child.name} has no link to ${parent.name}, so its rows cannot be written under one. A nest writes the rows of a format that links to the one written.`)
    } else if (backs.length > 1) {
      return err(`${child.name} links to ${parent.name} through ${backs.join(' and ')}; say which its rows are written under: ${listedBacks}.`)
    } else {
      link = backs[0] ?? ''
    }
    const naming = nest.rows.find((each) => Object.hasOwn(each.row, link))
    if (naming !== undefined) {
      return err(
        `Row ${String(naming.parent + 1)}'s ${nest.as} give \`${link}\`, their link back to ${parent.name}; leave it out — ` +
          'the row they are written under is that row.',
      )
    }
    out.push({ declaration: child, link, as: nest.as, rows: nest.rows })
  }
  return ok(out)
}

/**
 * **Rows written through an input view** (M55 U2, D-533, D-536): each row's
 * left-out fields filled from the view's defaults, a date's word worked out on
 * `day` — and the columns each row took, for the dry run to say. A field a row
 * names, even empty, is the row's. Refused for a view that is not an input view.
 */
function throughInputView(
  db: Database,
  declaration: FormatDeclaration,
  name: string,
  rows: readonly Record<string, unknown>[],
  day: string,
): Result<{ readonly rows: readonly Record<string, unknown>[]; readonly filled: readonly (readonly string[])[] }, string> {
  let view
  try {
    view = savedViewNamed(db, declaration.name, name)
  } catch (error) {
    return err(errorText(error))
  }
  if (view.kind !== INPUT_KIND) {
    return err(`${name} is a ${view.kind} view of ${declaration.name}; \`view\` here takes an input view, whose defaults fill what a row leaves out.`)
  }
  const draft = inputDraft(Format.of(declaration), inputShapeOf(view.address, declaration.name).defaults, day)
  const filled: (readonly string[])[] = []
  const written = rows.map((row) => {
    const took: string[] = []
    const out: Record<string, unknown> = { ...row }
    for (const column of declaration.columns) {
      if (draft[column.name] === undefined || Object.hasOwn(row, column.name)) continue
      out[column.name] = draft[column.name]
      const companion = companionKeyOf(column)
      if (companion !== undefined && draft[companion] !== undefined && !Object.hasOwn(row, companion)) out[companion] = draft[companion]
      took.push(column.name)
    }
    filled.push(took)
    return out
  })
  return ok({ rows: written, filled })
}

/**
 * `resolve`, for a tool about to write the format's rows: a format a pack owns
 * is written only through the pack (M25 E5, D-269), and the refusal says where.
 * Asked in the plan, so the dry run says it before anybody commits.
 */
export function resolveWritable(
  document: Document,
  name: string,
): FormatNamed {
  const resolved = document.format(name)
  if ('refusal' in resolved) return resolved
  const locked = rowWriteRefusal(resolved.format)
  return locked === undefined ? resolved : { refusal: locked }
}

export function recordMutation(
  name: string,
  given: readonly Record<string, unknown>[],
  viewName?: string,
  nests: readonly WrittenNest[] = [],
): Mutation<RecordPlan> {
  return {
    // A batch of many rows keeps a named copy first (M34 U6, D-399).
    copyBefore: (plan) => {
      const rows = plan.cells.length + plan.children.reduce((sum, child) => sum + child.cells.length, 0)
      return { what: `adding ${String(rows)} rows to ${name}`, rows }
    },
    // Whole or not at all, so a refused batch takes no copy of the document
    // to explain that nothing happened.
    refuses: (plan) => plan.blocked !== undefined || plan.refusals.length > 0,

    plan: (document) => {
      const blocked = (why: string): RecordPlan => ({
        declaration: undefined,
        blocked: why,
        existing: 0,
        cells: [],
        ids: [],
        shown: [],
        refusals: [],
        children: [],
      })
      const resolved = resolveWritable(document, name)
      if ('refusal' in resolved) return blocked(resolved.refusal)

      // Through an input view (M55 U2, D-536): its defaults fill what each row leaves out.
      let offered = given
      let through: RecordPlan['through']
      if (viewName !== undefined) {
        const laid = throughInputView(document.db, resolved.format.declaration, viewName, given, askedOn())
        if (!laid.ok) return blocked(laid.error)
        offered = laid.value.rows
        through = { view: viewName, filled: laid.value.filled }
      }
      // The plan is the sheet's too (M26 U2): a paste is this batch, judged
      // by the same function, so a screen and a conversation cannot disagree
      // about what a batch of rows may hold (D-227).
      // A file under the document's folder is kept beside it (M37 U6).
      const families = childrenOf(document, resolved.format.declaration, nests)
      if (!families.ok) return blocked(families.error)
      // **A row and its children, judged whole** (M66 U6, D-657): a child that
      // fails refuses its parent, and the batch, like any other refusal.
      const family = stageFamily(
        document.db,
        resolved.format.declaration,
        withFilesPlaced(resolved.format, offered, document.path),
        families.value.map((child) => {
          const placed = withFilesPlaced(Format.of(child.declaration), child.rows.map((each) => each.row), document.path)
          return { ...child, rows: child.rows.map((each, at) => ({ parent: each.parent, row: placed[at] ?? each.row })) }
        }),
      )
      const batch = family.parent
      const childRefusals = family.children.flatMap((child, at) => {
        const as = families.value[at]?.as ?? child.declaration.name
        return child.batch.refusals.map((refused) => {
          const parent = child.parents[refused.index] ?? 0
          const nth = child.parents.slice(0, refused.index).filter((each) => each === parent).length + 1
          return { index: parent, reason: `Its ${as} #${String(nth)}: ${refused.reason}` }
        })
      })
      return {
        ...(through === undefined ? {} : { through }),
        declaration: resolved.format.declaration,
        blocked: undefined,
        existing: rowCountOf(document.db, resolved.format.declaration),
        cells: batch.accepted.map((each) => each.cells),
        ids: batch.accepted.map((each) => each.id),
        shown: batch.accepted.map((each) => ({
          ...each.typed,
          ...ruledOnly(each.typed, each.named, each.cells),
        })),
        refusals: [...batch.refusals.map(({ index, reason }) => ({ index, reason })), ...childRefusals].sort((a, b) => a.index - b.index),
        children: family.children.map((child, at) => ({
          declaration: child.declaration,
          link: child.link,
          as: families.value[at]?.as ?? child.declaration.name,
          cells: child.batch.accepted.map((each) => each.cells),
          ids: child.batch.accepted.map((each) => each.id),
          shown: child.batch.accepted.map((each) => each.typed),
          parents: child.batch.accepted.map((each) => child.parents[each.index] ?? 0),
        })),
      }
    },

    describe: (plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'row')
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      return paragraphs(
        `${plural(plan.cells.length, 'row')} would be added to ${declaration.title} ` +
          `(\`${declaration.name}\`), which already holds ${plural(plan.existing, 'row')}` +
          `${childrenCount(plan.children)}.`,
        plan.shown
          .map((row, index) =>
            [
              `**Row ${String(index + 1)}**${tookText(plan.through, index)}`,
              ...declaration.columns
                .map((column) => ({ column, text: cellText(column, { id: '', cells: row }) }))
                .filter((one) => one.text !== '-')
                .map(
                  (one) =>
                    `- ${one.column.name}: ${one.text}` +
                    `${one.column.unit === undefined ? '' : ` ${one.column.unit}`}`,
                ),
              ...childLines(plan.children, index),
            ].join('\n'),
          )
          .join('\n\n'),
        'Every value above is what will be stored, after the declaration’s own types and bounds ' +
          'were applied to what you sent. Check it against the label, the page or the person ' +
          'who told you — that is the whole point of showing it.',
      )
    },

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.refusals.length > 0) return refusalText(plan.refusals, 'row')
      const declaration = plan.declaration
      if (declaration === undefined) return 'No format resolved.'

      // One transaction already holds the call (`mutatingCall`), so a child that
      // fails at the table takes its parent back with it.
      const ids = insertRows(document.db, declaration, plan.cells, plan.ids)
      const written = plan.children.map((child) => insertRows(document.db, child.declaration, child.cells, child.ids))
      return paragraphs(
        `${plural(ids.length, 'row')} added to ${declaration.title}, which now holds ` +
          `${plural(rowCountOf(document.db, declaration), 'row')}${childrenCount(plan.children)}.`,
        table(
          ['Row', 'Id'],
          ids.map((id, index) => [`#${String(index + 1)}`, id]),
        ),
        ...plan.children.map((child, at) =>
          table(
            [`${child.declaration.title} row`, 'Under', 'Id'],
            (written[at] ?? []).map((id, index) => [`#${String(index + 1)}`, `#${String((child.parents[index] ?? 0) + 1)}`, id]),
          ),
        ),
        // **And a text document's are already stale** (M22 U6, D-247). Its
        // rows have no ids in the file: the ids above are the ones this write
        // used, and reopening derives fresh ones from what each row now says
        // (D-245 is why — the text names a row and never numbers it). Saying so
        // costs a sentence; the alternative is a caller following an
        // instruction that cannot work and reading *no row with that id* as its
        // own mistake. A link no longer needs one (D-256): it may name its row
        // by a unique naming column, which a text document does keep.
        //
        // **Said once per document and encoding in a run** (M66 U2, D-661): it
        // explains the document, not this write, and a long session read it on
        // every one. A document stored the other way since is told again.
        !firstTime(`ids:${document.encoding}`, document.path)
          ? undefined
          : document.encoding === 'text'
          ? 'This document is stored as text, which holds no row ids, so the ids above end with ' +
            'this call. Ask `format_rows` for them again before `update_format_rows` or ' +
            '`delete_format_rows`. A link does not need one: it may name its row by the column ' +
            'that row is called by, where that column is unique.'
          : 'Those ids are what `update_format_rows` and `delete_format_rows` take.',
      )
    },
  }
}

export const recordFormatRowsTool: PluginTool = {
  definition: {
    name: 'record_format_rows',
    title: 'Record rows of a declared format',
    description:
      'Write rows into a declared format — **a list of them in one call**, a row’s children too (`nest`). The columns are ' +
      'the document’s (`formats`), and a key the format has not got refuses the batch rather than being dropped. A `money` column takes the amount in ' +
      'major units beside its own `<column>_currency` key, and a `quantity` column takes the ' +
      'figure beside a `<column>_unit` key naming a unit this document knows — `amount: 200` ' +
      'with `amount_unit: ml`. A `link` takes the row’s id, its name (first text column) when ' +
      'one row has it — `recipe: "Pancakes"` — or columns that find one: `{name: "Salt", ' +
      'brand: "Fine"}`, or one unique column alone: `course: {notion_id: "a1b2"}`; a row may name another of the same batch. ' +
      'Types, bounds and enum members are ' +
      'checked before anything is written and the whole batch applies or none of it does. ' +
      'Writes on this call; a refused batch writes nothing and says why. `commit: false` previews instead.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The declared format, by name.'),
        rows: {
          type: 'array',
          description:
            `One object per row, keyed by declared column name. Up to ${String(BATCH_MAX)} in a call.`,
          items: { type: 'object', additionalProperties: true },
        },
        view: stringProp('An input view: its defaults fill left-out fields.'),
        nest: {
          type: 'array',
          description:
            'Child formats written under each row: its children, an array under `as` (default the child’s name). ' +
            '`format` is `child.link` if it links here twice. One level; a refused child refuses its row; counted in the limit.',
          items: { type: 'object', properties: { format: { type: 'string' }, as: { type: 'string' } }, required: ['format'] },
        },
        commit: WRITES_NOW_PROP,
      },
      required: ['path', 'format', 'rows'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const name = requireString(args, 'format')
    const { rows, nests } = familiesOf(args, batchOf(args, 'rows', 'row'))
    const view = args['view'] === undefined ? undefined : requireString(args, 'view')
    return mutatingCall(path, writesNow(args), recordMutation(name, rows, view, nests))
  },
}

/** `, with 3 rows of Line under them`: what a write's nests add, or nothing. */
function childrenCount(children: readonly ChildPlan[]): string {
  const each = children.filter((child) => child.cells.length > 0).map((child) => `${plural(child.cells.length, 'row')} of ${child.declaration.title}`)
  return each.length === 0 ? '' : `, with ${each.join(' and ')} under them`
}

/** A row's children in a dry run, one line each, their link back left out: the row above is that row. */
function childLines(children: readonly ChildPlan[], parent: number): readonly string[] {
  return children.flatMap((child) => {
    const mine = child.parents.flatMap((each, at) => (each === parent ? [at] : []))
    if (mine.length === 0) return []
    return [
      `- ${child.as}: ${plural(mine.length, 'row')} of ${child.declaration.title}`,
      ...mine.map((at) => {
        const cells = child.shown[at] ?? {}
        const shown = child.declaration.columns
          .filter((column) => column.name !== child.link)
          .map((column) => ({ column, text: cellText(column, { id: '', cells }) }))
          .filter((one) => one.text !== '-')
          .map((one) => `${one.column.name}: ${one.text}`)
        return `  - ${shown.join(' · ')}`
      }),
    ]
  })
}

/** ` — date and account from Card charge`: what a row took from the input view it was written through. */
function tookText(through: RecordPlan['through'], index: number): string {
  const took = through?.filled[index] ?? []
  if (through === undefined || took.length === 0) return ''
  return ` — ${listed(took)} from ${through.view}`
}
