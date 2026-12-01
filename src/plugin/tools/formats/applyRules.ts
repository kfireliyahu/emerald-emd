/** `apply_rules`: a format's rules run over its rows, and links found by a key. Split from tools/formats.ts (M67 U9). */

import { listDeclarations } from '@/data/repositories/formatRepository.ts'
import { applyFoundLink, applyRuleSet, findRuleSet, planFoundLink, planRuleSet, type RuleSetPlan } from '@/data/repositories/formatRuleRepository.ts'
import { ruleSetText } from '@/domain/format/rule.ts'
import { foundByText, matchedOn, type FindPlan, type Unplaced } from '@/domain/format/foundBy.ts'
import { paragraphs, plural, table } from '../../format.ts'
import { mutatingCall, type Mutation } from '../../write.ts'
import { rowWriteRefusal } from '@/domain/format/owner.ts'
import { commitArg, booleanProp, optionalString, requireString, stringProp, PATH_PROP, type PluginTool } from '../tool.ts'
import { resolveWritable } from './record.ts'
import { ROWS_DEFAULT } from './resolve.ts'
import { Format } from '@/domain/format/format.ts'

// --- apply_rules ------------------------------------------------------------

interface RulePlan {
  readonly blocked: string | undefined
  readonly plan: RuleSetPlan | undefined
}

/** The dry run and the result say one thing, so they are one sentence (D-273). */
function rulePlanText(plan: RuleSetPlan, done: boolean): string {
  const { set, target } = plan
  const lead =
    `**${set.name}** — \`${ruleSetText(set)}\`. Over ${plural(plan.rows, 'row')} of ${target.name}: ` +
    `${plural(plan.changes.length, 'row')} ${done ? 'set' : 'would be set'}, ` +
    `${plural(plan.unmatched, 'row')} no rule matches, and ${plural(plan.kept, 'row')} a person ` +
    `or something other than these rules set, which ${plan.kept === 1 ? 'is' : 'are'} left as ${plan.kept === 1 ? 'it is' : 'they are'}.`
  return paragraphs(
    lead,
    plan.changes.length === 0
      ? ''
      : table(
          ['Row', set.sets, 'Becomes', 'Rule'],
          plan.changes.slice(0, ROWS_DEFAULT).map((each) => [each.id, each.from ?? '-', each.to, each.rule]),
        ),
    plan.changes.length > ROWS_DEFAULT ? `…and ${plural(plan.changes.length - ROWS_DEFAULT, 'more row')}.` : '',
    plan.ties.length === 0
      ? ''
      : `**${plural(plan.ties.length, 'row')} left as ${plan.ties.length === 1 ? 'it is' : 'they are'}**: ` +
        'rules tied at the top of the order name different rows, and the engine does not pick one. ' +
        plan.ties
          .slice(0, 5)
          .map((each) => `${each.id} (rules ${each.rules.join(', ')})`)
          .join('; ') +
        '. Give one of them a place ahead of the other.',
  )
}

function applyRulesMutation(name: string, setName: string | undefined): Mutation<RulePlan> {
  return {
    refuses: (plan) => plan.blocked !== undefined,
    plan: (document) => {
      const resolved = document.format(name)
      if ('refusal' in resolved) return { blocked: resolved.refusal, plan: undefined }
      const found = findRuleSet(listDeclarations(document.db), resolved.format.declaration, setName)
      if (typeof found === 'string') return { blocked: found, plan: undefined }
      // What a rule set writes is the target's rows, so a pack's target is
      // the pack's to sort (D-269) — on its write, where the rules run by
      // themselves, and never from here.
      const locked = rowWriteRefusal(Format.of(found.target))
      if (locked !== undefined) return { blocked: locked, plan: undefined }
      return {
        blocked: undefined,
        plan: planRuleSet(document.db, resolved.format.declaration, found.set, found.target),
      }
    },
    describe: (plan) => plan.blocked ?? (plan.plan === undefined ? 'Nothing planned.' : rulePlanText(plan.plan, false)),
    apply: (document, plan) => {
      if (plan.blocked !== undefined || plan.plan === undefined) return plan.blocked ?? 'Nothing planned.'
      const resolved = document.format(name)
      if ('refusal' in resolved) return resolved.refusal
      const done = applyRuleSet(document.db, resolved.format.declaration, plan.plan.set, plan.plan.target)
      return rulePlanText(done, true)
    },
  }
}

// A found link, on the rows already there (M29 F11, D-353).

interface FoundLinkPlan {
  readonly blocked: string | undefined
  readonly plan: FindPlan | undefined
}

/** One row the rule cannot place, and why — the screen's reasons, in the tool's words. */
function unplacedText(plan: FindPlan, each: Unplaced): string {
  const who = each.name === undefined ? each.id : `"${each.name}" (${each.id})`
  if (each.kind === 'NO_DATE') return `- ${who}: no ${plan.foundBy.from}, so nothing to find it by.`
  const at = matchedOn(plan.foundBy, each.date)
  const where = plan.foundBy.grain === 'DAY' ? `${plan.foundBy.in} ${at}` : `${plan.foundBy.in} in ${at}`
  return each.kind === 'NONE'
    ? `- ${who}, ${plan.foundBy.from} ${each.date}: no ${plan.target.title} has ${where}.`
    : `- ${who}, ${plan.foundBy.from} ${each.date}: ${each.names.length} ${plan.target.title} rows have ${where} — ` +
        `${each.names.map((name) => `"${name}"`).join(', ')} — and the engine does not pick one.`
}

/** The dry run and the result say one thing (D-273's shape). */
function foundPlanText(format: string, plan: FindPlan, done: boolean): string {
  const link = `**${format}.${plan.column}**`
  const kept = plan.rows - plan.empty
  const lead =
    `${link} — found by \`${foundByText(plan.foundBy)}\`. Of ${plural(plan.rows, 'row')}, ` +
    `${plural(plan.empty, 'row')} ${plan.empty === 1 ? 'has' : 'have'} it empty: ` +
    `${plural(plan.placements.length, 'row')} ${done ? 'got' : 'would get'} a ${plan.target.name}` +
    (plan.unplaced.length === 0 ? '' : `, and ${plural(plan.unplaced.length, 'row')} cannot be placed and stay empty`) +
    `. ${plural(kept, 'row')} already name${kept === 1 ? 's' : ''} one and ${kept === 1 ? 'is' : 'are'} not touched, ` +
    'whoever set it.'
  return paragraphs(
    lead,
    plan.placements.length === 0
      ? ''
      : table(
          ['Row', plan.foundBy.from, plan.column],
          plan.placements
            .slice(0, ROWS_DEFAULT)
            .map((each) => [each.name ?? each.id, each.date, each.toName ?? each.to]),
        ),
    plan.placements.length > ROWS_DEFAULT ? `…and ${plural(plan.placements.length - ROWS_DEFAULT, 'more row')}.` : '',
    plan.unplaced.length === 0
      ? ''
      : [
          '**Left empty**:',
          ...plan.unplaced.slice(0, ROWS_DEFAULT).map((each) => unplacedText(plan, each)),
          ...(plan.unplaced.length > ROWS_DEFAULT
            ? [`…and ${plural(plan.unplaced.length - ROWS_DEFAULT, 'more row')}.`]
            : []),
        ].join('\n'),
  )
}

function applyFoundMutation(name: string, link: string): Mutation<FoundLinkPlan> {
  return {
    refuses: (plan) => plan.blocked !== undefined || plan.plan?.placements.length === 0,
    plan: (document) => {
      // A link is a write of this format's rows, so a pack's is the pack's (D-269).
      const resolved = resolveWritable(document, name)
      if ('refusal' in resolved) return { blocked: resolved.refusal, plan: undefined }
      const plan = planFoundLink(document.db, resolved.format.declaration, link)
      return typeof plan === 'string' ? { blocked: plan, plan: undefined } : { blocked: undefined, plan }
    },
    describe: (plan) =>
      plan.blocked ??
      (plan.plan === undefined
        ? 'Nothing planned.'
        : plan.plan.placements.length === 0
          ? paragraphs(foundPlanText(name, plan.plan, false), 'Nothing to write.')
          : foundPlanText(name, plan.plan, false)),
    apply: (document, plan) => {
      if (plan.blocked !== undefined || plan.plan === undefined) return plan.blocked ?? 'Nothing planned.'
      const resolved = resolveWritable(document, name)
      if ('refusal' in resolved) return resolved.refusal
      const done = applyFoundLink(document.db, resolved.format.declaration, link)
      return typeof done === 'string' ? done : foundPlanText(name, done, true)
    },
  }
}

/**
 * **Apply a rule set** (M25 E4, D-273) to every row of the format it sets — or,
 * with `link`, **a link's `found by`** to the rows already there (M29 F11,
 * D-353). The screen's halves are the rule format's own page, whose *Apply*
 * shows the same count before it writes, and the connection window's *Apply*
 * beside *Match by date*.
 */
export const applyRulesTool: PluginTool = {
  definition: {
    name: 'apply_rules',
    title: 'Apply a rule set',
    description:
      'Run a rule set over every row it sets — a write applies it by itself. A person’s ' +
      'value is never touched; a tie is named. With `link`, fill that link’s empty cells by its ' +
      '`found_by` instead; a set link is never moved, and a row with no match or two is named. ' +
      'Dry run until `commit: true`.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH_PROP,
        format: stringProp('The format whose rows are the rules — or, with `link`, the one the link is on.'),
        rule_set: stringProp('By name; optional when there is one.'),
        link: stringProp('A link column found by a date (`found_by`): fill the rows where it is empty.'),
        commit: booleanProp('Write it. Omit or false for the dry run.'),
      },
      required: ['path', 'format'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  run: async (args) => {
    const path = requireString(args, 'path')
    const name = requireString(args, 'format')
    const link = optionalString(args, 'link')
    const setName = optionalString(args, 'rule_set')
    const commit = commitArg(args)
    if (link !== undefined) {
      if (setName !== undefined) {
        return 'Name a `rule_set` or a `link`, not both — a rule set sets another format’s rows, and a link is filled on its own.'
      }
      return mutatingCall(path, commit, applyFoundMutation(name, link))
    }
    return mutatingCall(path, commit, applyRulesMutation(name, setName))
  },
}
