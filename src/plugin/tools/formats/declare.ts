/** `declare_format`: one format or several in one call (M34 U2, D-395). Split from tools/formats.ts (M67 U9). */

import { type FormatDeclaration, isLinkType, tableNameFor } from '@/domain/format/declaration.ts'
import { typeBriefing, wordsForTypes } from '@/domain/format/vocabulary.ts'
import { adoptFormat } from '@/data/repositories/formatRepository.ts'
import { paragraphs, plural } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { commitArg, ToolInputError, booleanProp, requireString, stringProp, PATH_PROP, type Args, type PluginTool } from '../tool.ts'
import { declareArgsFrom, type DeclarePlan, describeDeclaration, judgeDeclaration, parseDeclare } from './declareParse.ts'
import { COLUMNS_MAX, DERIVED_DESCRIPTION, ROLLUPS_DESCRIPTION, RULE_SETS_DESCRIPTION } from './resolve.ts'

function declareMutation(args: DeclareArgs): Mutation<DeclarePlan> {
  return {
    // Nothing is written unless the declaration stands, so a refused call takes
    // no copy of the document to explain that nothing happened (D-217).
    refuses: (plan) => plan.blocked !== undefined,

    plan: (document) => {
      const nothing = (blocked: string): DeclarePlan => ({
        declaration: undefined,
        blocked,
        reconcile: undefined,
      })

      const parsed = parseDeclare(args)
      if ('blocked' in parsed) return nothing(parsed.blocked)
      return judgeDeclaration(document, parsed.declaration, [])
    },

    describe: (plan) =>
      plan.blocked ??
      (plan.declaration === undefined
        ? 'No declaration resolved.'
        : describeDeclaration(plan.declaration)),

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      const declaration = plan.declaration
      if (declaration === undefined) return 'No declaration resolved.'

      const applied = adoptFormat(document.db, declaration, Date.now())
      if (applied.refusals.length > 0) {
        return paragraphs(
          'Nothing was written. Between the preview and now, this document stopped agreeing:',
          applied.refusals.map((refusal) => `- \`${refusal.column}\` — ${refusal.detail}`).join('\n'),
        )
      }

      return paragraphs(
        `**${declaration.title}** is declared. \`${tableNameFor(declaration)}\` now exists with ` +
          `${plural(declaration.columns.length, 'column')} and no rows.`,
        'Write the first rows with `record_format_rows` — a batch in one call, written on ' +
          'that call, and a key this format has not got refuses the batch rather than being dropped. ' +
          '`formats` prints the columns back at any time, and `extend_format` changes them.',
      )
    },
  }
}

// --- several formats in one call (M34 U2, D-395) ---------------------------

interface DeclareManyPlan {
  /** Each declaration's plan, in the order given. */
  readonly plans: readonly DeclarePlan[]
  /** Positions in the order given, in the order they are declared. */
  readonly order: readonly number[]
  /** The name each was asked for by, for a sentence about one that did not parse. */
  readonly names: readonly string[]
}

/**
 * The order a set of new formats is declared in: a format after every format
 * of the set it links to, and otherwise as given — the order a reading of
 * their files takes, for the same reason.
 */
function declarationOrder(declarations: readonly (FormatDeclaration | undefined)[]): readonly number[] {
  const names = new Set(declarations.flatMap((each) => (each === undefined ? [] : [each.name])))
  const needs = declarations.map(
    (each) =>
      new Set(
        (each?.columns ?? []).flatMap((one) =>
          isLinkType(one.type) && one.target !== undefined && one.target !== each?.name && names.has(one.target)
            ? [one.target]
            : [],
        ),
      ),
  )
  const order: number[] = []
  const done = new Set<string>()
  while (order.length < declarations.length) {
    const free = declarations.findIndex(
      (_, at) => !order.includes(at) && [...(needs[at] ?? [])].every((name) => done.has(name)),
    )
    const at = free === -1 ? declarations.findIndex((_, k) => !order.includes(k)) : free
    order.push(at)
    const name = declarations[at]?.name
    if (name !== undefined) done.add(name)
  }
  return order
}

function describeMany(plan: DeclareManyPlan): string {
  const refused = plan.order.filter((at) => plan.plans[at]?.blocked !== undefined)
  const titles = plan.order.map((at) => `\`${plan.names[at] ?? ''}\``).join(', ')
  return paragraphs(
    refused.length > 0
      ? `**Nothing will be declared.** These are declared all together or not at all, and ` +
          `${refused.map((at) => `\`${plan.names[at] ?? ''}\``).join(', ')} cannot be — each says why below.`
      : `**${plural(plan.plans.length, 'format')}, declared in the order their links need**: ${titles}.`,
    ...plan.order.map((at) => {
      const one = plan.plans[at]
      if (one === undefined) return undefined
      const body =
        one.blocked !== undefined
          ? `\`${plan.names[at] ?? ''}\`: ${one.blocked}`
          : one.declaration === undefined
            ? ''
            : describeDeclaration(one.declaration)
      return `---\n\n${body}`
    }),
  )
}

/**
 * **Several new formats in one call** (M34 U2): each judged against what the
 * document declares and the rest of the set, so a link between two of them is
 * not refused for pointing at a format that does not exist yet; declared in the
 * order their links need; **all of them or none**.
 */
function declareManyMutation(all: readonly DeclareArgs[]): Mutation<DeclareManyPlan> {
  return {
    refuses: (plan) => plan.plans.some((each) => each.blocked !== undefined),

    plan: (document) => {
      const parsed = all.map(parseDeclare)
      const declarations = parsed.map((each) => ('declaration' in each ? each.declaration : undefined))
      const plans = parsed.map((each, at): DeclarePlan => {
        const refused = (blocked: string): DeclarePlan => ({ declaration: undefined, blocked, reconcile: undefined })
        if ('blocked' in each) return refused(each.blocked)
        const name = each.declaration.name
        if (declarations.slice(0, at).some((other) => other?.name === name)) {
          return refused(`\`${name}\` is declared twice in this call; each format is declared once.`)
        }
        const others = declarations.flatMap((other, k) => (other === undefined || k === at ? [] : [other]))
        return judgeDeclaration(document, each.declaration, others)
      })
      return { plans, order: declarationOrder(declarations), names: all.map((each) => each.name) }
    },

    describe: describeMany,

    apply: (document, plan) => {
      if (plan.plans.some((each) => each.blocked !== undefined)) return describeMany(plan)
      const now = Date.now()
      const declared: FormatDeclaration[] = []
      for (const at of plan.order) {
        const declaration = plan.plans[at]?.declaration
        if (declaration === undefined) continue
        const applied = adoptFormat(document.db, declaration, now)
        if (applied.refusals.length > 0) {
          // Thrown, so the transaction takes back the formats declared before it.
          throw new Error(
            `Nothing was declared: between the preview and now \`${declaration.name}\` stopped fitting this document.`,
          )
        }
        declared.push(declaration)
      }
      return paragraphs(
        `**${plural(declared.length, 'format')} declared**, in this order: ` +
          `${declared.map((each) => `${each.title} (\`${tableNameFor(each)}\`)`).join(', ')} — each with no rows.`,
        'Read the files they come from with `read_onto_format` — several in one call with `files`, ' +
          'parents first on their own — or write rows with `record_format_rows`.',
      )
    },
  }
}

export interface DeclareArgs {
  readonly name: string
  readonly title: string
  readonly notes: string | undefined
  readonly columns: readonly unknown[]
  readonly identities: readonly unknown[]
  readonly aggregates: readonly unknown[]
  /** Row constraints, each a `rule` sentence (D-259). */
  readonly constraints: readonly unknown[]
  /** Rollups, each a `works_out` sentence (D-271). */
  readonly rollups: readonly unknown[]
  /** Rule sets, each a `sets` sentence (D-273). */
  readonly ruleSets: readonly unknown[]
  /** Derived columns, each `{ name, works_out, note }` (D-334). */
  readonly derived: readonly unknown[]
  /** True exactly when there are no identities — the default since M38 U5. */
  readonly nothingMustHold: boolean
}

export const declareFormatTool: PluginTool = {
  definition: {
    name: 'declare_format',
    title: 'Declare a new format',
    description:
      'Bring a **new** kind of thing into a document: a format, compiled to a real table with ' +
      'real types and checks. Call `formats` first. Each column has a `snake_case` `name`, a ' +
      `\`type\` — one of ${wordsForTypes()} — and optionally a \`unit\` (\`g\`, \`kcal\`), ` +
      '`required`, `unique` (no two rows share it — a name a row is known by; text, integer, ' +
      'decimal, date, month or link), `values` for an enum or enums, `minimum`/`maximum`, a `scale` for a ' +
      '`decimal` (6 for a rate) and a `note` saying what it means. **A format declares its ' +
      'claims** — `claims`, equations over its numeric columns with a tolerance, like ' +
      '`4*protein_g + 4*carbs_g + 9*fat_g = kcal` within 2%; they make a row provable and never ' +
      'refuse one. **Ask the user whether any figures relate** before answering (a total and its ' +
      'parts, a price and a quantity); a list — books, contacts — makes none, needs no ' +
      'claims, and still gets every refusal. A figure worked out rather than typed is a ' +
      '`computed` column. **`money` is ' +
      'two columns**, minor units beside a currency, so no figure is a float. **`quantity` is two ' +
      'as well**, a figure beside the unit *that row* is in — only when the unit varies by row; ' +
      'otherwise a `real` with a `unit`. Neither takes a `unit`. A **ratio** has a `unit` and a ' +
      '`per` — `density`, `g` per `ml` — the only way a figure crosses dimensions: a claim ' +
      'writes `amount in g via ingredient.density`. No free-text check, no expression. **Across ' +
      'two columns of one row** is a `constraint`, one of four sentences: `isbn is required when ' +
      'kind is BOOK` (`required only when` adds *and empty otherwise*), `at most one of book, ' +
      'article, video`, `score is at most 10 when kind is QUIZ` (or `at least`), and `one row ' +
      'per course, week` (`when status is DONE` limits it) — a row breaking one is ' +
      'refused. `notes` is prose kept word for word: where the figures come from and what was ' +
      'decided. This **creates and never alters**: `extend_format` changes, `connect_formats` joins ' +
      'two. Writes nothing until `commit: true`. **Several ' +
      'at once**: `formats`, a list of these same arguments — links between them resolved in ' +
      'the order they need, all or none.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The name of the format, `snake_case` — `ingredient`. It names the table.'),
        formats: {
          type: 'array',
          description: 'Several new formats, each `{ format, title, columns, … }`.',
          items: { type: 'object', additionalProperties: true },
        },
        title: stringProp('What a person calls one of these — `Ingredient`.'),
        notes: stringProp('Prose about the format. Kept verbatim, never parsed. Optional but wanted.'),
        columns: {
          type: 'array',
          description:
            `The columns, in the order they should read. Up to ${String(COLUMNS_MAX)}. ` +
            // Generated from the same rows the editor draws its tiles from, so the
            // day a tenth type is added a model is told about it by the edit that
            // adds it. The hand-written list this replaced named seven of nine and
            // had never mentioned `link` at all (M20 U3).
            `${typeBriefing()} ` +
            'A `link` or `links` also takes a `target` — the format it points at. A ratio is a number ' +
            'with both a `unit` and a `per`.',
          items: { type: 'object', additionalProperties: true },
        },
        claims: {
          type: 'array',
          description:
            'What is claimed about one of these, proved or failed on every row. Each has a `name` in `snake_case`, an ' +
            '`expression` — one `=` with arithmetic over this format’s own numeric columns on ' +
            'either side — an optional `tolerance` (`exactly`, `2`, or `2%` of the right-hand ' +
            'side) and a `note` saying why it holds. Omit when there is none.',
          items: { type: 'object', additionalProperties: true },
        },
        aggregates: {
          type: 'array',
          description:
            'What this format works out from the rows of another that point at it. Each has a ' +
            '`name` in `snake_case`, an `of` — one of ' +
            'sum, count, average, minimum, maximum, latest, earliest — an `over_format` and an `over_column` ' +
            '(that format\u2019s `link` column pointing back at this one) or `every: true` for every ' +
            'row of it, a `works_out` ' +
            'expression evaluated on each of those rows **in their own vocabulary**, and an ' +
            'optional `unit`. A `count` needs no `works_out`. A `works_out` may reach one hop through the source\u2019s own ' +
            'links: `amount_g / 100 * ingredient.kcal`. An optional `where` folds only the rows ' +
            'that match \u2014 one column of the source, or one hop through its link: ' +
            '`project.active is true`, `kind is not X` (empty passes), `kind is one of X, Y`, ' +
            '`author is not empty`. `latest` and `earliest` read the one row ' +
            'with the greatest (least) `by` — a date, month, instant or integer of the source, ' +
            '`by: as_of`; a tie is unchecked. A claim of this format may then ' +
            'name the aggregate, which is what makes a total something the document proves ' +
            'rather than merely prints.',
          items: { type: 'object', additionalProperties: true },
        },
        constraints: {
          type: 'array',
          description:
            'Rules across the columns of one row, each `{ rule, note }` — `rule` is one of ' +
            '`x is required when kind is A, B`, `x is required only when kind is A, B` (and ' +
            'empty otherwise), `at most one of a, b, c`, `x is at most 0 when kind is A` or ' +
            '`x is at least 0 when kind is A`, or `one row per a, b` — no two rows share all of ' +
            'them; add `when kind is A` to count only those rows. `kind` is an enum of this ' +
            'format and the members are its own; a sign goes on a number or money column. Not ' +
            'a claim: a row that breaks one is refused, not reported.',
          items: { type: 'object', additionalProperties: true },
        },
        rollups: {
          type: 'array',
          description: ROLLUPS_DESCRIPTION,
          items: { type: 'object', additionalProperties: true },
        },
        rule_sets: {
          type: 'array',
          description: RULE_SETS_DESCRIPTION,
          items: { type: 'object', additionalProperties: true },
        },
        computed: {
          type: 'array',
          description: DERIVED_DESCRIPTION,
          items: { type: 'object', additionalProperties: true },
        },
        commit: booleanProp('Write it. Omit or false for the dry run.'),
      },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const many = args['formats']
    if (many !== undefined && many !== null) {
      if (args['format'] !== undefined || args['columns'] !== undefined) {
        throw new ToolInputError('Send `formats`, or one format’s own arguments — not both.')
      }
      if (!Array.isArray(many) || many.length === 0) {
        throw new ToolInputError('`formats` must be a list of declarations, with at least one in it.')
      }
      if (many.length > COLUMNS_MAX) {
        throw new ToolInputError(
          `${String(many.length)} formats is more than the ${String(COLUMNS_MAX)} this takes in one call.`,
        )
      }
      const each = many.map((one: unknown) => {
        if (typeof one !== 'object' || one === null || Array.isArray(one)) {
          throw new ToolInputError('Each entry of `formats` is one declaration: `{ format, title, columns, … }`.')
        }
        return declareArgsFrom(one as Args)
      })
      return withDeclareAsk(await mutatingCall(path, commitArg(args), declareManyMutation(each)))
    }
    return withDeclareAsk(await mutatingCall(path, commitArg(args), declareMutation(declareArgsFrom(args))))
  },
}

/**
 * **What to ask before the yes on a new format** (M58 U1, D-572). The server's
 * instructions said this to every session on every turn, before any call; it
 * is needed once, when a table is proposed, and the dry run is where the
 * proposal is shown. Added to a dry run only — a refusal or a write is left
 * as it is.
 */
export const DECLARE_ASK =
  '**Before the yes, ask — do not answer it for them:** what **one row** is (two answers is two formats ' +
  'and a link between them); what they will want to **ask of it later**, since the columns fall out of ' +
  'the questions; why each column they did not ask for is there, since their answer to *do I need that* ' +
  'is the design; and **whether any of the figures relate** — a total against its parts, a price against ' +
  'a quantity — which is a claim, proved or failed on every row and never refusing one. A list — books, ' +
  'contacts, places — makes no claim, and none is the honest answer rather than a gap.'

function withDeclareAsk(answer: string): string {
  return answer.includes('**Nothing has been written.** This was a dry run') ? `${answer}

${DECLARE_ASK}` : answer
}
