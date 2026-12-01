/** `connect_formats`: a link between two formats declared after both exist. Split from tools/formats.ts (M67 U9). */

import { declarationProblems } from '@/domain/format/declarationProblems.ts'
import { type FormatDeclaration, tableNameFor } from '@/domain/format/declaration.ts'
import { adoptFormat, listFormats, planFor, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { filterText, type AggregateDeclaration } from '@/domain/format/aggregate.ts'
import { connect, freeColumnName, type ConnectionRequest } from '@/domain/format/connections.ts'
import { foundByText, parseFoundBy, type FoundBy } from '@/domain/format/foundBy.ts'
import { paragraphs, plural, verb } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { declarationChangeRefusal } from '@/domain/format/owner.ts'
import { commitArg, booleanProp, optionalBoolean, optionalString, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { aggregateOf, problemText, wrongText } from './declareParse.ts'
import { Format } from '@/domain/format/format.ts'

// --- connect_formats --------------------------------------------------------

/**
 * **Parity gap #11, closed** — M24 U2, D-253. `#/connections` joins two formats
 * that are both already there: a `link` on one and, if wanted, the figure folded
 * back across it. `declare_format` creates and never alters, so a conversation
 * could make the first side of a connection only while making the format — and
 * the kitchen's `recipe` could never fold `recipe_line`, because each had to
 * exist before the other.
 *
 * **The same writes the screen makes, in the same order, through the same
 * function**: `connect` builds the revised declarations and `adoptFormat` adopts
 * each, the link before the figure. The panel builds its own from `FormatDraft`s
 * (`buildDrafts`), because it also edits and removes — which this does not. What the screen judges before it offers its
 * button — `declarationProblems` against the merged set, then the plan against
 * the rows — is what this judges before it offers a commit.
 *
 * **Additive only, and checked rather than assumed** (D-138): a plan with any
 * step but `ADD_COLUMN` is refused. A link may be empty, so adding one to a table
 * with rows loses nothing; a *required* one is the reconciler's
 * `REQUIRED_ON_ROWS`, reported in its own words and never worked around.
 */
interface ConnectPlan {
  readonly revised: readonly FormatDeclaration[]
  readonly request: ConnectionRequest | undefined
  /** Whether the link column is new, or already there and only folded over. */
  readonly newLink: boolean
  /** The rows the link's format already holds, which start with it empty. */
  readonly rows: number
  readonly blocked: string | undefined
}

interface ConnectArgs {
  readonly from: string
  readonly column: string | undefined
  readonly target: string
  readonly required: boolean
  readonly note: string
  readonly aggregate: unknown
  /** `date in period` (D-350), as offered. */
  readonly foundBy: string | undefined
}

const CONNECT_AGGREGATE_KEYS = ['name', 'of', 'works_out', 'unit', 'where', 'by', 'note']

function connectMutation(args: ConnectArgs): Mutation<ConnectPlan> {
  return {
    refuses: (plan) => plan.blocked !== undefined,

    plan: (document) => {
      const nothing = (blocked: string): ConnectPlan => ({
        revised: [],
        request: undefined,
        newLink: false,
        rows: 0,
        blocked,
      })

      // Both ends through `resolve`, so a table that has not caught up with its
      // declaration is refused here exactly as a row written to it would be.
      const from = document.format(args.from)
      if ('refusal' in from) return nothing(from.refusal)
      const target = document.format(args.target)
      if ('refusal' in target) return nothing(target.refusal)

      const column = args.column ?? freeColumnName(from.format.declaration, target.format.name)

      let figure: AggregateDeclaration | undefined
      if (args.aggregate !== undefined) {
        const offered = args.aggregate
        if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
          return nothing('`aggregate` is one object — the figure folded back along this link.')
        }
        const extra = Object.keys(offered).filter((key) => !CONNECT_AGGREGATE_KEYS.includes(key))
        if (extra.length > 0) {
          return nothing(
            `The aggregate was given ${extra.join(', ')}, which ${verb(extra.length, 'is', 'are')} ` +
              `not part of one here. It has ${CONNECT_AGGREGATE_KEYS.join(', ')} — and no ` +
              '`over_format` or `over_column`, because the link this call names is what it folds over.',
          )
        }
        // The parser `declare_format` uses, handed the over this call implies,
        // so a figure reads the same whichever tool it arrives through.
        const parsed = aggregateOf(
          { ...offered, over_format: from.format.name, over_column: column },
          0,
        )
        if (!parsed.ok) return nothing(wrongText([{ column: undefined, message: parsed.error }]))
        figure = parsed.value
      }

      let foundBy: FoundBy | undefined
      if (args.foundBy !== undefined) {
        const parsed = parseFoundBy(args.foundBy)
        if (!parsed.ok) return nothing(parsed.error)
        foundBy = parsed.value
      }

      const request: ConnectionRequest = {
        from: from.format.name,
        column,
        target: target.format.name,
        required: args.required,
        note: args.note,
        figure,
        foundBy,
      }
      const declared = listFormats(document.db)
      const connected = connect(declared.map((each) => each.declaration), request)
      if (!connected.ok) return nothing(connected.error)
      const revised = connected.value
      // Adding a link or a figure to a pack's format is a person's own column
      // (D-269), and the check says so rather than assuming it.
      for (const each of revised) {
        const was = declared.find((one) => one.name === each.name)
        const owned = was === undefined ? undefined : declarationChangeRefusal(was, each)
        if (owned !== undefined) return nothing(owned)
      }

      const merged = declared.map((each) => Format.of(revised.find((one) => one.name === each.name) ?? each.declaration))
      const units = listUnits(document.db)
      for (const declaration of revised) {
        const problems = declarationProblems(
          Format.of(declaration),
          merged.filter((each) => each.name !== declaration.name),
          units,
        )
        if (problems.length > 0) return nothing(problemText(declaration, problems))
      }

      for (const declaration of revised) {
        const reconcile = planFor(document.db, declaration)
        if (reconcile.refusals.length > 0) {
          const required = reconcile.refusals.some((each) => each.reason === 'REQUIRED_ON_ROWS')
          return nothing(
            paragraphs(
              `\`${tableNameFor(declaration)}\` cannot take this as it stands, so **nothing was written**:`,
              reconcile.refusals
                .map((refusal) => `- \`${refusal.column}\` — ${refusal.detail}`)
                .join('\n'),
              ...(required
                ? [
                    'Make the link without `required` — a link may be empty — fill it on the ' +
                      'rows already there with `update_format_rows`, and ask the user afterwards ' +
                      'whether it should be required.',
                  ]
                : []),
            ),
          )
        }
        if (reconcile.steps.some((step) => step.kind !== 'ADD_COLUMN')) {
          return nothing(
            `Connecting would change \`${tableNameFor(declaration)}\` by more than adding a ` +
              'column, and this tool only ever adds. Nothing was written. Open `#/connections` ' +
              'in the app, where the plan is drawn in full before anything is saved.',
          )
        }
      }

      return {
        revised,
        request,
        newLink: !from.format.columns.some((each) => each.name === column),
        rows: rowCountOf(document.db, from.format.declaration),
        blocked: undefined,
      }
    },

    describe: (plan) => plan.blocked ?? describeConnection(plan, 'Would connect'),

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const now = Date.now()
      for (const declaration of plan.revised) {
        const applied = adoptFormat(document.db, declaration, now)
        // Thrown, not returned: the link may already be adopted inside this
        // transaction, and a throw is what rolls it back and skips the save. The
        // plan was judged clean a moment ago in the same transaction, so this is
        // the document disagreeing with itself rather than a caller's mistake.
        if (applied.refusals.length > 0) {
          throw new Error(
            `Nothing was written: ${declaration.name} refused ` +
              applied.refusals.map((each) => `${each.column} (${each.detail})`).join('; '),
          )
        }
      }
      return paragraphs(
        describeConnection(plan, 'Connected'),
        (plan.newLink && plan.request?.foundBy === undefined
          ? 'Fill the link with `update_format_rows` — it takes the id of the row it names, ' +
            'which `format_rows` prints beside each one. '
          : '') +
          '`formats` prints both declarations back, and the connection is on the graph at ' +
          '`#/connections` in the app.',
      )
    },
  }
}

/** The connection a plan makes, in the words the tool answers with. */
function describeConnection(plan: ConnectPlan, lead: string): string {
  const request = plan.request
  if (request === undefined) return 'No connection resolved.'
  const link = `\`${request.from}.${request.column}\``
  const figure = request.figure
  return paragraphs(
    `${lead} **${request.from}** to **${request.target}**.`,
    [
      plan.newLink
        ? `- ${link} — a new \`link\` column: each ${request.from} belongs to one ` +
          `${request.target}${request.required ? ', and must have one' : ', or to none'}.` +
          (plan.rows > 0
            ? ` The ${plural(plan.rows, 'row')} already there start with it empty, which loses nothing.`
            : '')
        : request.foundBy === undefined
          ? `- ${link} — already a link to ${request.target}, and left exactly as it is.`
          : `- ${link} — already a link to ${request.target}.`,
      request.foundBy === undefined
        ? ''
        : `- ${link} is **found by ${foundByText(request.foundBy)}**: a row written with it empty ` +
          `gets the ${request.target} its ${request.foundBy.from} falls ` +
          `${request.foundBy.grain === 'DAY' ? 'on' : 'in the month of'}, stored as if picked. ` +
          `No ${request.target} or two is a refusal naming them, never a guess, and a link a ` +
          'person set is never moved. Rows already there are left as they are until ' +
          `\`apply_rules\` with \`format: ${request.from}\` and \`link: ${request.column}\` fills their empty ones.`,
      figure === undefined
        ? ''
        : `- \`${request.target}.${figure.name}\` — the ${figure.kind.toLowerCase()}` +
          (figure.expression === '' ? '' : ` of \`${figure.expression}\``) +
          `${figure.unit === undefined ? '' : ` in ${figure.unit}`} over the ${request.from} ` +
          `rows that belong to it through ${request.column}` +
          (figure.where === undefined ? '' : ` and where ${filterText(figure.where)}`) +
          '. Computed on every read and never stored, so ' +
          'nothing already written changes.',
    ]
      .filter((line) => line !== '')
      .join('\n'),
  )
}

export const connectFormatsTool: PluginTool = {
  definition: {
    name: 'connect_formats',
    title: 'Connect two formats',
    description:
      'Join two formats this document **already** declares: a `link` column on `format`, so ' +
      'each of its rows belongs to one row of `target` — each `recipe_line` belongs to one `recipe` — and, ' +
      'optionally, a total on `target` along it (an `aggregate`): `recipe.total_kcal`, the ' +
      'sum of `amount_g / 100 * ingredient.kcal` over the lines that name it. This is how a ' +
      'format gets a total of another declared after it, which `declare_format` ' +
      'cannot do. Name an existing link as `column` to add only the total. **It only ' +
      'adds**: a link may be empty, so rows already there lose nothing; `required: true` on a ' +
      'format that has rows is refused. A connection is removed with `extend_format` `remove` ' +
      '(the link column once its cells are emptied, or the total); re-pointing one is done at ' +
      '`#/connections` in the app. Returns what it would add and writes nothing until ' +
      '`commit: true`.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The format that gets the link — the many side, `recipe_line`.'),
        target: stringProp('The format each row belongs to one of — `recipe`, the one side.'),
        column: stringProp(
          'The link column’s name, `snake_case`. Defaults to the target’s name, suffixed if ' +
            'taken. Name an existing link to it to add only the total.',
        ),
        required: booleanProp('Every row must name one. Refused on a format that already has rows.'),
        note: stringProp('What the link means. Kept with the declaration, word for word.'),
        found_by: stringProp(
          'How the link fills itself while empty: `date in period` (this date’s month) or `date on ' +
            'paid_on` (the same day). No row or two is refused by name; a link a person set stays.',
        ),
        aggregate: {
          type: 'object',
          description:
            'The total `target` keeps of the rows that name it: a `name` in ' +
            '`snake_case`, an `of` — one of sum, count, average, minimum, maximum — a ' +
            '`works_out` expression over each of those rows in their own vocabulary (their ' +
            'computed columns too, and one hop, `ingredient.kcal`). A `count` needs no `works_out`. It takes a ' +
            '`unit` (none for money: it keeps its currency), `where` (only the rows that match: `status is DONE`, ' +
            '`kind is not X`, `kind is one of X, Y`, `author is empty`) and `note`. No `over_*`: this link is what it ' +
            'folds over.',
          additionalProperties: true,
        },
        commit: booleanProp('Write it. Omit or false for the dry run.'),
      },
      required: ['path', 'format', 'target'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) =>
    mutatingCall(
      requireString(args, 'path'),
      commitArg(args),
      connectMutation({
        from: requireString(args, 'format'),
        target: requireString(args, 'target'),
        column: optionalString(args, 'column')?.trim() || undefined,
        required: optionalBoolean(args, 'required') ?? false,
        note: optionalString(args, 'note') ?? '',
        aggregate: args['aggregate'],
        foundBy: optionalString(args, 'found_by')?.trim() || undefined,
      }),
    ),
}
