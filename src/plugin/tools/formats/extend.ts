/** `extend_format`: columns added, renamed, retyped or dropped on a declared format. Split from tools/formats.ts (M67 U9). */

import { type ReconcileStep } from '@/domain/format/reconcile.ts'
import { declarationFollowingRenames, neighbourBreaks } from '@/domain/format/draft.ts'
import { type IdentityDeclaration } from '@/domain/format/identity.ts'
import { type ColumnDeclaration, DECLARATION_LANGUAGE, type FormatDeclaration, inOrder, orderChange, tableNameFor } from '@/domain/format/declaration.ts'
import { declarationProblems } from '@/domain/format/declarationProblems.ts'
import { typeBriefing } from '@/domain/format/vocabulary.ts'
import { constraintKey, constraintText, type RowConstraint } from '@/domain/format/constraint.ts'
import { type RollupDeclaration } from '@/domain/format/rollup.ts'
import { adoptFormat, listFormats, planFor, rowCountOf, rowsBreaking, rowsHolding } from '@/data/repositories/formatRepository.ts'
import { repeatsIn } from '@/data/repositories/formatRowRepository.ts'
import { type RuleSetDeclaration } from '@/domain/format/rule.ts'
import { listUnits } from '@/data/repositories/unitRepository.ts'
import { overText, word as aggregateWord, type AggregateDeclaration } from '@/domain/format/aggregate.ts'
import type { Database } from 'sql.js'
import { paragraphs, plural, table, verb } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { declarationChangeRefusal } from '@/domain/format/owner.ts'
import { type DerivedDeclaration } from '@/domain/format/derived.ts'
import { commitArg, ToolInputError, booleanProp, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { aggregateOf, columnOf, constraintOf, identityOf, problemText, renamedList, rollupOf, ruleSetOf, type Wrong, wrongText } from './declareParse.ts'
import { COLUMNS_MAX } from './resolve.ts'
import { columnRow, constraintsText, derivedOfOffered, derivedText, identitiesText, rollupsText, ruleSetsText } from './text.ts'
import { Format } from '@/domain/format/format.ts'

// --- extend_format ----------------------------------------------------------

/**
 * **Add to a format that exists** — M24 U3, D-254. The screen's edit has two
 * verbs since D-237, add a column or remove the whole format, and this is the
 * first of them with an identity beside it (`M23 U2 #1`): an identity adds no
 * DDL and refuses no row, so it is the one alteration that loses nothing at all.
 *
 * The same rule as `connect_formats`, and checked the same way: every step of
 * the plan is an `ADD_COLUMN`, and a refusal is the reconciler's own sentence —
 * a required column on a table with rows is `REQUIRED_ON_ROWS`, never worked
 * around with a default nobody chose.
 */
/**
 * **What a conversation changes about what a format has** (M38 U6, D-412). The
 * sheet's alterations, made through the same `adoptFormat` with the same
 * renames and judged by the same reconciler — so a rename keeps its values, a
 * list every row fits is rebuilt, and a change that would lose or re-mean what
 * the rows hold is refused, naming the rows.
 */
interface Alteration {
  /** New name to old, as `adoptFormat` takes them. */
  readonly renames: ReadonlyMap<string, string>
  readonly changes: readonly unknown[]
  readonly removals: readonly string[]
}

const NO_ALTERATION: Alteration = { renames: new Map(), changes: [], removals: [] }

/** The key each field of a column is offered as — what a `change` keeps when it does not name it. */
const CHANGE_FIELDS: readonly (readonly [string, keyof ColumnDeclaration])[] = [
  ['target', 'target'],
  ['unit', 'unit'],
  ['per', 'per'],
  ['required', 'required'],
  ['unique', 'unique'],
  ['scale', 'scale'],
  ['values', 'values'],
  ['minimum', 'minimum'],
  ['maximum', 'maximum'],
  ['note', 'note'],
  ['found_by', 'foundBy'],
]

/** What a column keeps across a change of type: nothing that belonged to the old one. */
const KEPT_ACROSS_TYPES = new Set(['required', 'unique', 'note'])

interface ExtendPlan {
  readonly before: FormatDeclaration | undefined
  /** `before` renamed, changed and with its removals gone — nothing added yet. */
  readonly base: FormatDeclaration | undefined
  readonly after: FormatDeclaration | undefined
  readonly rows: number
  readonly renames: ReadonlyMap<string, string>
  readonly changed: readonly string[]
  readonly removed: readonly string[]
  readonly steps: readonly ReconcileStep[]
  readonly blocked: string | undefined
}

/** `before` with a conversation's renames, changes and removals, and what is wrong with them. */
function alteredOf(
  before: FormatDeclaration,
  alter: Alteration,
): {
  readonly base: FormatDeclaration
  readonly changed: readonly string[]
  readonly removed: readonly string[]
  readonly wrong: readonly Wrong[]
} {
  const wrong: Wrong[] = []
  const had = before.columns.map((column) => column.name)
  const renamed = new Map([...alter.renames].map(([to, from]) => [from, to]))
  // A rollup is renamed by the same `rename` (M53 F3): a name is never both a
  // column and a rollup, and `adoptFormat` takes its dashboard blocks along.
  const rollupNames = (before.rollups ?? []).map((each) => each.name)
  for (const from of renamed.keys()) {
    if (!had.includes(from) && !rollupNames.includes(from)) {
      wrong.push({
        column: from,
        message: `${before.name} has no column or rollup called ${from} to rename. It has ${[...had, ...rollupNames].join(', ')}.`,
      })
    }
  }
  let columns = before.columns.map((column) => ({ ...column, name: renamed.get(column.name) ?? column.name }))

  const changed: string[] = []
  alter.changes.forEach((offered, index) => {
    if (typeof offered !== 'object' || offered === null || Array.isArray(offered)) {
      wrong.push({ column: undefined, message: `Change ${String(index + 1)} is not an object of column properties.` })
      return
    }
    const entry = offered as Record<string, unknown>
    const named = typeof entry['name'] === 'string' ? entry['name'].trim() : ''
    const name = renamed.get(named) ?? named
    const was = columns.find((column) => column.name === name)
    if (was === undefined) {
      wrong.push({
        column: undefined,
        message: `${before.name} has no column called ${named === '' ? '(no name)' : named} to change. It has ${columns.map((column) => column.name).join(', ')}.`,
      })
      return
    }
    const parsed = columnOf({ type: was.type, ...entry, name }, index)
    if (!parsed.ok) {
      wrong.push({ column: name, message: parsed.error })
      return
    }
    const retyped = parsed.value.type !== was.type
    const kept = Object.fromEntries(
      CHANGE_FIELDS.filter(([key]) => !(key in entry) && (!retyped || KEPT_ACROSS_TYPES.has(key))).map(
        ([, field]) => [field, was[field]],
      ),
    )
    columns = columns.map((column) => (column.name === name ? { ...parsed.value, ...kept } : column))
    changed.push(name)
  })

  let identities = before.identities
  let aggregates = before.aggregates
  let derived = before.derived
  let rollups = before.rollups?.map((each) => {
    const to = renamed.get(each.name)
    return to === undefined ? each : { ...each, name: to }
  })
  let ruleSets = before.ruleSets
  const removed: string[] = []
  for (const name of alter.removals) {
    const kinds = [
      columns.some((each) => each.name === name) ? 'column' : undefined,
      identities.some((each) => each.name === name) ? 'claim' : undefined,
      aggregates.some((each) => each.name === name) ? 'total' : undefined,
      (derived ?? []).some((each) => each.name === name) ? 'computed column' : undefined,
      (rollups ?? []).some((each) => each.name === name) ? 'rollup' : undefined,
      (ruleSets ?? []).some((each) => each.name === name) ? 'rule set' : undefined,
    ].filter((kind) => kind !== undefined)
    if (kinds.length !== 1) {
      wrong.push({
        column: undefined,
        message:
          kinds.length === 0
            ? `${before.name} has nothing called ${name} to remove: no column, claim, total, computed column, rollup or rule set.`
            : `${name} is both a ${kinds.join(' and a ')} of ${before.name}; remove it on the format’s own table in the app.`,
      })
      continue
    }
    columns = columns.filter((each) => each.name !== name)
    identities = identities.filter((each) => each.name !== name)
    aggregates = aggregates.filter((each) => each.name !== name)
    derived = derived?.filter((each) => each.name !== name)
    rollups = rollups?.filter((each) => each.name !== name)
    ruleSets = ruleSets?.filter((each) => each.name !== name)
    removed.push(name)
  }

  return {
    base: {
      ...before,
      columns,
      identities,
      aggregates,
      ...(derived === undefined ? {} : { derived }),
      ...(rollups === undefined ? {} : { rollups }),
      ...(ruleSets === undefined ? {} : { ruleSets }),
    },
    changed,
    removed,
    wrong,
  }
}

/**
 * The rows a refusal is about, by id (D-259's rule, M38 U6): what holds a value
 * in a column that would go, or a value a new list leaves out — so they can be
 * changed with `update_format_rows` first.
 */
function refusedRows(
  db: Database,
  before: FormatDeclaration,
  after: FormatDeclaration,
  renames: ReadonlyMap<string, string>,
  refusal: { readonly column: string; readonly reason: string },
): readonly string[] {
  if (refusal.reason === 'DROP_WITH_DATA') return rowsHolding(db, before, [refusal.column])
  if (refusal.reason !== 'TYPE_CHANGED' && refusal.reason !== 'CONSTRAINT_CHANGED') return []
  const now = after.columns.find((column) => column.name === refusal.column)
  if (now?.type !== 'enum') return []
  return rowsHolding(db, before, [renames.get(now.name) ?? now.name], now.values)
}

/** What the reconciler will do to the rows already there, in the sheet's words (`ShapePanel`). */
function stepsText(plan: ExtendPlan): string {
  const some = plural(plan.rows, 'row')
  const rebuilt = new Set(
    plan.steps
      .filter((step) => step.kind === 'ADD_COLUMN')
      .map((step) => step.column)
      .filter((column) => plan.steps.some((step) => step.kind === 'DROP_COLUMN' && step.column === column)),
  )
  return plan.steps
    .flatMap((step): string[] => {
      switch (step.kind) {
        case 'RENAME_COLUMN':
          return [`\`${step.from}\` becomes \`${step.column}\`${plan.rows === 0 ? '.' : `; its ${some} keep their values.`}`]
        case 'REBUILD_TABLE':
          return [`\`${step.column}\` takes its new list; the ${some} keep their values.`]
        case 'LOOSEN_COLUMN':
          return [`\`${step.column}\` may be left empty now; the ${some} keep their values.`]
        case 'ADD_COLUMN':
          return rebuilt.has(step.column) ? [`\`${step.column}\` is made again in its new shape; it holds nothing, so nothing is lost.`] : []
        case 'DROP_COLUMN':
          return rebuilt.has(step.column) ? [] : [`\`${step.column}\` goes; it holds nothing, so nothing is lost.`]
        case 'DROP_INDEX':
          return [`\`${step.column}\` may repeat again.`]
        // Taken down and put back around a rebuild, it is held throughout (M48 U1).
        case 'DROP_CHECK':
          return step.kept === true ? [] : [`No longer held to: ${step.column}.`]
        default:
          return []
      }
    })
    .join('\n')
}

function extendMutation(
  name: string,
  offeredColumns: readonly unknown[],
  offeredIdentities: readonly unknown[],
  madeUnique: readonly string[],
  offeredConstraints: readonly unknown[] = [],
  offeredRollups: readonly unknown[] = [],
  offeredRuleSets: readonly unknown[] = [],
  order: readonly string[] | undefined = undefined,
  offeredDerived: readonly unknown[] = [],
  offeredAggregates: readonly unknown[] = [],
  alter: Alteration = NO_ALTERATION,
): Mutation<ExtendPlan> {
  return {
    refuses: (plan) => plan.blocked !== undefined,

    plan: (document) => {
      const nothing = (blocked: string): ExtendPlan => ({
        before: undefined,
        base: undefined,
        after: undefined,
        rows: 0,
        renames: alter.renames,
        changed: [],
        removed: [],
        steps: [],
        blocked,
      })
      const resolved = document.format(name)
      if ('refusal' in resolved) return nothing(resolved.refusal)
      const before = resolved.format.declaration
      const { base, changed, removed, wrong } = alteredOf(before, alter)

      const columns: ColumnDeclaration[] = []
      const identities: IdentityDeclaration[] = []
      const malformed: Wrong[] = [...wrong]
      offeredColumns.forEach((offered, index) => {
        const parsed = columnOf(offered, index)
        if (parsed.ok) columns.push(parsed.value)
        else malformed.push({ column: undefined, message: parsed.error })
      })
      offeredIdentities.forEach((offered, index) => {
        const parsed = identityOf(offered, index)
        if (parsed.ok) identities.push(parsed.value)
        else malformed.push({ column: undefined, message: parsed.error })
      })
      const constraints: RowConstraint[] = []
      offeredConstraints.forEach((offered, index) => {
        const parsed = constraintOf(offered, index)
        if (!parsed.ok) malformed.push({ column: undefined, message: parsed.error })
        // One the format holds already is said as that, not as *declared twice* (M48 U1).
        else if ((base.constraints ?? []).some((each) => constraintKey(each) === constraintKey(parsed.value))) {
          malformed.push({
            column: undefined,
            message: `${name} already holds "${constraintText(parsed.value)}", so there is nothing to add. \`formats\` with this format lists what it holds.`,
          })
        } else constraints.push(parsed.value)
      })
      const rollups: RollupDeclaration[] = []
      offeredRollups.forEach((offered, index) => {
        const parsed = rollupOf(offered, index)
        if (parsed.ok) rollups.push(parsed.value)
        else malformed.push({ column: undefined, message: parsed.error })
      })
      const ruleSets: RuleSetDeclaration[] = []
      offeredRuleSets.forEach((offered, index) => {
        const parsed = ruleSetOf(offered, index)
        if (parsed.ok) ruleSets.push(parsed.value)
        else malformed.push({ column: undefined, message: parsed.error })
      })
      const derived: DerivedDeclaration[] = []
      offeredDerived.forEach((offered, index) => {
        const parsed = derivedOfOffered(offered, index)
        if (parsed.ok) derived.push(parsed.value)
        else malformed.push({ column: undefined, message: parsed.error })
      })
      // A total adds no column and refuses no row, as an identity does (M34
      // U4, D-397) — `every: true` is how a conversation folds every row of a
      // format nothing links from, which `connect_formats` cannot say.
      const aggregates: AggregateDeclaration[] = []
      offeredAggregates.forEach((offered, index) => {
        const parsed = aggregateOf(offered, index)
        if (parsed.ok) aggregates.push(parsed.value)
        else malformed.push({ column: undefined, message: parsed.error })
      })
      for (const each of madeUnique) {
        if (!base.columns.some((column) => column.name === each)) {
          malformed.push({
            column: each,
            message: `${before.name} has no column called ${each} to make unique. It has ${base.columns.map((column) => column.name).join(', ')}.`,
          })
        }
      }
      if (malformed.length > 0) return nothing(wrongText(malformed))

      const added: FormatDeclaration = {
        ...base,
        // Rewritten by this build, as the screen's edit is (D-255): a unique
        // column needs the language that can say it.
        language: DECLARATION_LANGUAGE,
        columns: [
          ...base.columns.map((column) =>
            madeUnique.includes(column.name) ? { ...column, unique: true } : column,
          ),
          ...columns,
        ],
        identities: [...base.identities, ...identities],
        aggregates: [...base.aggregates, ...aggregates],
        ...(constraints.length === 0 && base.constraints === undefined
          ? {}
          : { constraints: [...(base.constraints ?? []), ...constraints] }),
        ...(rollups.length === 0 && base.rollups === undefined
          ? {}
          : { rollups: [...(base.rollups ?? []), ...rollups] }),
        ...(ruleSets.length === 0 && base.ruleSets === undefined
          ? {}
          : { ruleSets: [...(base.ruleSets ?? []), ...ruleSets] }),
        ...(derived.length === 0 && base.derived === undefined
          ? {}
          : { derived: [...(base.derived ?? []), ...derived] }),
        // A format that said nothing has to hold has now been told something
        // does, and H3's two answers cannot both stand (D-222).
        nothingMustHold: identities.length > 0 ? false : before.nothingMustHold,
      }
      // **A new order, every column named once** (M29 U2, D-332) — the new
      // ones included, so a column can be added where it belongs.
      // What reads a renamed column on this format follows it, as on the sheet.
      const followed = declarationFollowingRenames(Format.of(added), alter.renames)
      const ordered = order === undefined ? { ok: true as const, value: followed } : inOrder(followed, order)
      if (!ordered.ok) return nothing(ordered.error)
      const after = ordered.value

      const afterFormat = Format.of(after)
      const declared = listFormats(document.db)
      const units = listUnits(document.db)
      const problems = declarationProblems(
        afterFormat,
        declared.filter((each) => each.name !== after.name),
        units,
      )
      if (problems.length > 0) return nothing(problemText(after, problems))
      // A pack's format takes a person's own column, and keeps the pack's
      // as it declared them (M25 E5, D-269) — making one unique changes it.
      const owned = declarationChangeRefusal(Format.of(before), after)
      if (owned !== undefined) return nothing(owned)
      // Another format reading what this changes is the sheet's refusal too (D-290).
      const breaks = neighbourBreaks(afterFormat, before, declared.map((each) => each.declaration), units)
      if (breaks.length > 0) {
        return nothing(paragraphs('Nothing was written. This change would break another format:', breaks.map((each) => `- ${each}`).join('\n')))
      }

      const reconcile = planFor(document.db, after, alter.renames)
      if (reconcile.refusals.length > 0) {
        const required = reconcile.refusals.some((each) => each.reason === 'REQUIRED_ON_ROWS')
        return nothing(
          paragraphs(
            `\`${tableNameFor(after)}\` cannot take this as it stands, so **nothing was written**:`,
            reconcile.refusals
              .map((each) => {
                const line = `- \`${each.column}\` — ${each.detail}`
                if (each.reason === 'NOT_HELD') {
                  // The rows, by id, so they can be corrected with
                  // `update_format_rows` before the rule goes on (D-259).
                  const rule = constraints.find((one) => each.detail.includes(`"${constraintText(one)}"`))
                  const ids = rule === undefined ? [] : rowsBreaking(document.db, after, rule)
                  return ids.length === 0 ? line : `${line} Among them: ${ids.map((id) => `\`${id}\``).join(', ')}.`
                }
                const held = refusedRows(document.db, before, after, alter.renames, each)
                if (held.length > 0) return `${line} The rows: ${held.map((id) => `\`${id}\``).join(', ')}.`
                if (each.reason !== 'NOT_UNIQUE') return line
                const repeats = repeatsIn(document.db, after, each.column)
                  .map((one) => `${JSON.stringify(one.value)} (${plural(one.rows, 'row')})`)
                  .join(', ')
                return `${line} The repeated values: ${repeats}.`
              })
              .join('\n'),
            ...(required
              ? [
                  'Add it without `required`, fill it on the rows already there with ' +
                    '`update_format_rows`, then `change` it to `required: true`.',
                ]
              : []),
            ...(reconcile.refusals.some(
              (each) =>
                each.reason === 'UNIT_CHANGED' ||
                each.reason === 'TARGET_CHANGED' ||
                (each.reason === 'TYPE_CHANGED' && refusedRows(document.db, before, after, alter.renames, each).length === 0),
            )
              ? [
                  'What a column holds keeps its type and unit. To move it, add a column in the new shape, ' +
                    'copy the values across with `update_format_rows`, then `remove` this one.',
                ]
              : []),
          ),
        )
      }

      return {
        before,
        base,
        after,
        rows: rowCountOf(document.db, before),
        renames: alter.renames,
        changed,
        removed,
        steps: reconcile.steps,
        blocked: undefined,
      }
    },

    describe: (plan) => plan.blocked ?? describeExtension(plan, false),

    apply: (document, plan) => {
      if (plan.blocked !== undefined) return plan.blocked
      if (plan.after === undefined) return 'No declaration resolved.'
      const applied = adoptFormat(document.db, plan.after, Date.now(), plan.renames)
      if (applied.refusals.length > 0) {
        return paragraphs(
          'Nothing was written. Between the preview and now, this document stopped agreeing:',
          applied.refusals.map((each) => `- \`${each.column}\` — ${each.detail}`).join('\n'),
        )
      }
      return paragraphs(
        describeExtension(plan, true),
        '`format_rows` prints each row with what its claims now say about it — and a row ' +
          'with nothing in a column a claim names is `unchecked`, which is what every row ' +
          'already there is until somebody fills the new columns.',
      )
    },
  }
}

function describeExtension(plan: ExtendPlan, done: boolean): string {
  const { before, base, after } = plan
  if (before === undefined || base === undefined || after === undefined) return 'No declaration resolved.'
  // By name, not by place: an `order` moves the columns it already had (D-332),
  // and a rename, change or removal is said apart from what is added (D-412).
  const had = new Set(base.columns.map((column) => column.name))
  const named = <T extends { readonly name: string }>(was: readonly T[] | undefined, now: readonly T[] | undefined): readonly T[] => {
    const old = new Set((was ?? []).map((each) => each.name))
    return (now ?? []).filter((each) => !old.has(each.name))
  }
  const columns = after.columns.filter((column) => !had.has(column.name))
  const moved = orderChange(before, after, plan.renames)
  const identities = named(base.identities, after.identities)
  const constraints = (after.constraints ?? []).slice((base.constraints ?? []).length)
  const rollups = named(base.rollups, after.rollups)
  const ruleSets = named(base.ruleSets, after.ruleSets)
  const derived = named(base.derived, after.derived)
  const aggregates = named(base.aggregates, after.aggregates)
  const madeUnique = after.columns
    .filter((column) => had.has(column.name))
    .filter(
      (column) =>
        column.unique && Format.of(base).column(column.name)?.unique !== true,
    )
    .map((column) => `\`${column.name}\``)
  const altered = plan.renames.size > 0 || plan.changed.length > 0 || plan.removed.length > 0
  const changed = after.columns.filter((column) => plan.changed.includes(column.name))
  const lead = altered ? (done ? 'Changed' : 'Would change') : done ? 'Added' : 'Would add'
  return paragraphs(
    `${lead} ${altered ? '' : 'to '}**${after.title}** (\`${after.name}\`)` +
      (plan.rows > 0 && columns.length > 0
        ? ` — its ${plural(plan.rows, 'row')} start with the new columns empty, which loses nothing.`
        : '.'),
    changed.length === 0
      ? ''
      : table(['Column', 'Type', 'Unit', 'Constraint', 'Values', 'Bounds', 'What it means'], changed.map(columnRow)),
    stepsText(plan),
    // A rollup renamed (M53 F3): no step of the table's, and its charts follow.
    [...plan.renames]
      .filter(([, from]) => (before.rollups ?? []).some((each) => each.name === from))
      .map(([to, from]) => `The rollup \`${from}\` becomes \`${to}\`, and a dashboard’s chart of it follows.`)
      .join('\n'),
    plan.removed.length === 0
      ? ''
      : `${plan.removed.map((each) => `\`${each}\``).join(', ')} ${verb(plan.removed.length, 'goes', 'go')} from the declaration.`,
    // A rollup's charts go with it (M53 F3), as a deleted saved view's blocks do.
    plan.removed
      .filter((each) => (before.rollups ?? []).some((rollup) => rollup.name === each))
      .map((each) => `A dashboard’s chart of \`${each}\` goes with it.`)
      .join('\n'),
    columns.length === 0
      ? ''
      : table(
          ['Column', 'Type', 'Unit', 'Constraint', 'Values', 'Bounds', 'What it means'],
          columns.map(columnRow),
        ),
    identities.length === 0
      ? ''
      : identitiesText({ ...after, identities }),
    constraintsText({ ...after, constraints }),
    rollupsText({ ...after, rollups }),
    ruleSetsText({ ...after, ruleSets }),
    derivedText({ ...after, derived }, []),
    aggregates.length === 0
      ? ''
      : aggregates
          .map((each) => `Total \`${each.name}\`: the ${aggregateWord(each.kind)}${each.kind === 'COUNT' ? '' : ` of \`${each.expression}\``} over \`${overText(each)}\`${each.unit === undefined ? '' : `, in ${each.unit}`} — computed on every read, never stored.`)
          .join('\n'),
    madeUnique.length === 0
      ? ''
      : `${madeUnique.join(', ')} ${verb(madeUnique.length, 'becomes', 'become')} unique: no two ` +
        'rows may hold the same value, and a write that would is refused naming the row that has it.',
    moved.moved
      ? `The columns are shown in this order, on the table and everywhere else, and no row changes: ` +
        `${after.columns.map((column) => `\`${column.name}\``).join(', ')}.`
      : '',
    moved.naming === undefined
      ? ''
      : moved.naming.now === undefined
        ? `No text column is left to call its rows by, so a link to one shows the row's id.`
        : `Its rows are called by their \`${moved.naming.now}\` from now on` +
          (moved.naming.was === undefined ? '' : `, not their \`${moved.naming.was}\``) +
          ' — the first text column is what a link to one shows, and what heads its row in a text document.',
  )
}

export const extendFormatTool: PluginTool = {
  definition: {
    name: 'extend_format',
    title: 'Change a format',
    description:
      'Change a format this document **already** declares, as its table does: add `columns`, ' +
      '`claims`, `computed` columns, `unique`, `constraints`, `rollups` and `aggregates` as ' +
      '`declare_format` takes them; `rename`, `change` or `remove` what it has; `order` the columns. ' +
      'A rename keeps its values. Refused, naming the rows: a `required` column on rows, removing ' +
      'a column holding values, a list the rows do not fit, a type or unit change over values. ' +
      'Writes nothing until `commit: true`.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The format to change, by name.'),
        columns: {
          type: 'array',
          description: `The new columns, after the ones it has. Up to ${String(COLUMNS_MAX)}. ${typeBriefing()}`,
          items: { type: 'object', additionalProperties: true },
        },
        claims: {
          type: 'array',
          description:
            'New claims, each with a `name`, an `expression` with one `=`, an optional ' +
            '`tolerance` and a `note` — as `declare_format` takes them.',
          items: { type: 'object', additionalProperties: true },
        },
        unique: {
          type: 'array',
          description:
            'Columns it already has that should become unique — refused, naming the repeated ' +
            'values, while two rows share one.',
          items: { type: 'string' },
        },
        constraints: {
          type: 'array',
          description:
            'New row constraints, each `{ rule, note }` as `declare_format` takes them — ' +
            'refused, naming the rows, while any row already breaks one.',
          items: { type: 'object', additionalProperties: true },
        },
        rollups: {
          type: 'array',
          description: 'New rollups, as `declare_format` takes them.',
          items: { type: 'object', additionalProperties: true },
        },
        rule_sets: {
          type: 'array',
          description: 'New rule sets.',
          items: { type: 'object', additionalProperties: true },
        },
        computed: {
          type: 'array',
          description: 'New computed columns, as `declare_format` takes them.',
          items: { type: 'object', additionalProperties: true },
        },
        aggregates: {
          type: 'array',
          description: 'New totals, as `declare_format` takes them. A `count` needs no `works_out`.',
          items: { type: 'object', additionalProperties: true },
        },
        order: {
          type: 'array',
          description: 'Every column, new ones too, once each, in order.',
          items: { type: 'string' },
        },
        rename: {
          type: 'object',
          description: '`{ old: new }`.',
          additionalProperties: { type: 'string' },
        },
        change: {
          type: 'array',
          description: 'Columns it has, named, with what changes: `{ name, type: "enum", values }`.',
          items: { type: 'object', additionalProperties: true },
        },
        remove: {
          type: 'array',
          description: 'Names of columns, claims, totals, computed columns, rollups or rule sets.',
          items: { type: 'string' },
        },
        commit: booleanProp('Write it. Omit or false for the dry run.'),
      },
      required: ['path', 'format'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
  run: async (args) => {
    const columns = args['columns'] ?? []
    const identities = renamedList(args, 'claims', 'identities') ?? []
    const unique = args['unique'] ?? []
    const constraints = args['constraints'] ?? []
    const rollups = args['rollups'] ?? []
    const ruleSets = args['rule_sets'] ?? []
    const derived = renamedList(args, 'computed', 'derived') ?? []
    const aggregates = args['aggregates'] ?? []
    const order = args['order']
    const rename = args['rename'] ?? {}
    const change = args['change'] ?? []
    const remove = args['remove'] ?? []
    if (
      typeof rename !== 'object' ||
      rename === null ||
      Array.isArray(rename) ||
      Object.values(rename).some((each) => typeof each !== 'string' || each.trim() === '')
    ) {
      throw new ToolInputError('`rename` maps each old column or rollup name to its new one: `{ "price": "cost" }`.')
    }
    if (!Array.isArray(change) || !Array.isArray(remove) || remove.some((each) => typeof each !== 'string')) {
      throw new ToolInputError('`change` is a list of column objects and `remove` a list of names.')
    }
    const renames = new Map(
      Object.entries(rename as Record<string, string>).map(([from, to]) => [to.trim(), from.trim()]),
    )
    if (
      order !== undefined &&
      (!Array.isArray(order) || order.some((each) => typeof each !== 'string'))
    ) {
      throw new ToolInputError('`order` is a list of column names, every one the format has.')
    }
    if (
      !Array.isArray(columns) ||
      !Array.isArray(identities) ||
      !Array.isArray(unique) ||
      !Array.isArray(constraints) ||
      !Array.isArray(rollups) ||
      !Array.isArray(ruleSets) ||
      !Array.isArray(derived) ||
      !Array.isArray(aggregates)
    ) {
      throw new ToolInputError(
        '`columns`, `claims`, `unique`, `constraints`, `rollups`, `rule_sets`, `computed` and `aggregates` are lists.',
      )
    }
    if (unique.some((each) => typeof each !== 'string')) {
      throw new ToolInputError('`unique` is a list of column names.')
    }
    if (
      columns.length === 0 &&
      identities.length === 0 &&
      unique.length === 0 &&
      constraints.length === 0 &&
      rollups.length === 0 &&
      ruleSets.length === 0 &&
      derived.length === 0 &&
      aggregates.length === 0 &&
      order === undefined &&
      renames.size === 0 &&
      change.length === 0 &&
      remove.length === 0
    ) {
      throw new ToolInputError('There is nothing to change: give what to add, `rename`, `change`, `remove` or `order`.')
    }
    if (
      columns.length > COLUMNS_MAX ||
      identities.length > COLUMNS_MAX ||
      constraints.length > COLUMNS_MAX ||
      rollups.length > COLUMNS_MAX ||
      ruleSets.length > COLUMNS_MAX ||
      derived.length > COLUMNS_MAX ||
      aggregates.length > COLUMNS_MAX
    ) {
      throw new ToolInputError(`This takes at most ${String(COLUMNS_MAX)} of each in one call.`)
    }
    return mutatingCall(
      requireString(args, 'path'),
      commitArg(args),
      extendMutation(
        requireString(args, 'format'),
        columns,
        identities,
        unique as string[],
        constraints,
        rollups,
        ruleSets,
        order as string[] | undefined,
        derived,
        aggregates,
        { renames, changes: change, removals: (remove as string[]).map((each) => each.trim()) },
      ),
    )
  },
}
