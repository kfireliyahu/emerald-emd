/**
 * The categorization engine: rules and one transaction's facts to the rule that
 * categorizes it.
 *
 * - Deterministic: the same rules and subject give the same answer forever.
 * - `firstMatch` (an import) and `explain` (the test box, provenance) share one
 *   comparator and one predicate, so the test box cannot disagree with an import.
 */

import { abs, type Money } from '@/core/money.ts'
import type { Result } from '@/core/result.ts'
import { cleanText, foldText, normalizeMerchant } from '@/core/text.ts'
import { compilePattern, MAX_PATTERN_LENGTH, patternMatches } from '@/domain/format/rule.ts'
import type { CategoryRule, RuleConditions, RuleKind, RuleSubject } from '@/domain/model/rules.ts'

/**
 * How narrow a kind's claim is, lower being narrower. `AMOUNT_RANGE` sits above
 * `ACCOUNT`: a band picks out some of an account's charges.
 */
const SPECIFICITY: Readonly<Record<RuleKind, number>> = {
  EXACT_MERCHANT: 0,
  REGEX: 1,
  CONTAINS: 2,
  PROVIDER_CATEGORY: 3,
  AMOUNT_RANGE: 4,
  ACCOUNT: 5,
}

const ORIGIN_TIER: Readonly<Record<CategoryRule['origin'], number>> = {
  USER: 0,
  LEARNED_FROM_CORRECTION: 1,
  AI_SUGGESTED: 2,
  BUILT_IN: 3,
}

/** The engine's bound on a pattern (D-273), re-exported for the rules screen. */
export { MAX_PATTERN_LENGTH }

interface Explanation {
  /** The rule that assigns the category, or undefined for uncategorized. */
  readonly winner: CategoryRule | undefined
  /** Rules that also matched and lost, in evaluation order: the first would win if the winner went. */
  readonly shadowed: readonly CategoryRule[]
}

/**
 * Rule order: origin tier, the user's priority, specificity, age — then id, so
 * two rules made in the same millisecond do not resolve by input order.
 */
export function compareRules(a: CategoryRule, b: CategoryRule): number {
  const tier = ORIGIN_TIER[a.origin] - ORIGIN_TIER[b.origin]
  if (tier !== 0) return tier

  if (a.priority !== b.priority) return a.priority - b.priority

  const specificity = SPECIFICITY[a.kind] - SPECIFICITY[b.kind]
  if (specificity !== 0) return specificity

  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** The rules in evaluation order. Never mutates the input. */
export function sortRules(rules: readonly CategoryRule[]): readonly CategoryRule[] {
  return [...rules].sort(compareRules)
}

/**
 * The rule that categorizes this transaction, or undefined. A transaction the
 * user categorized by hand must never reach here (D-009) — the caller's job.
 */
export function firstMatch(
  rules: readonly CategoryRule[],
  subject: RuleSubject,
): CategoryRule | undefined {
  const cache = new Map<string, RegExp | undefined>()
  for (const rule of sortRules(rules)) {
    if (matches(rule, subject, cache)) return rule
  }
  return undefined
}

/** The winner and everything it shadows: `firstMatch` without the early exit. */
export function explain(rules: readonly CategoryRule[], subject: RuleSubject): Explanation {
  const cache = new Map<string, RegExp | undefined>()
  const matched: CategoryRule[] = []

  for (const rule of sortRules(rules)) {
    if (matches(rule, subject, cache)) matched.push(rule)
  }

  const [winner, ...shadowed] = matched
  return { winner, shadowed }
}

/**
 * Does this one rule match? `cache` memoizes compiled regexes per call, so a
 * 400-row statement does not recompile every pattern 400 times.
 */
export function matches(
  rule: CategoryRule,
  subject: RuleSubject,
  cache: Map<string, RegExp | undefined> = new Map(),
): boolean {
  if (!rule.isEnabled) return false
  if (!conditionsHold(rule.conditions, subject)) return false

  // The three text kinds are the engine's predicate (D-273); the pack's part is
  // normalizing a pattern as a merchant name (D-083) first.
  switch (rule.kind) {
    case 'EXACT_MERCHANT':
      return patternMatches('EQUALS', normalizeMerchant(rule.pattern), subject.merchantNormalized, cache)
    case 'CONTAINS':
      return containsMerchant(subject.merchantNormalized, rule.pattern)
    case 'REGEX':
      // A pattern that does not compile matches nothing — a hand-edited
      // document can hold one `validateRule` would refuse.
      return patternMatches('REGEX', rule.pattern, subject.merchantNormalized, cache)
    case 'PROVIDER_CATEGORY': {
      if (subject.providerCategory === undefined) return false
      const pattern = foldText(rule.pattern)
      return pattern !== '' && foldText(subject.providerCategory) === pattern
    }
    // Condition-only kinds: refuse one that states no condition, or it would
    // match every transaction.
    case 'AMOUNT_RANGE':
      return hasBound(rule.conditions)
    case 'ACCOUNT':
      return rule.conditions.scopeAccountId !== undefined
  }
}

/**
 * The `CONTAINS` predicate, shared with debts' merchant patterns. The pattern
 * goes through `normalizeMerchant` (D-083). An empty pattern matches nothing,
 * unlike `.includes`.
 */
export function containsMerchant(merchantNormalized: string, pattern: string): boolean {
  return patternMatches('CONTAINS', normalizeMerchant(pattern), merchantNormalized)
}

/** Does this kind match on a pattern, or only on its conditions? The editor asks too. */
export function takesPattern(kind: RuleKind): boolean {
  return kind !== 'AMOUNT_RANGE' && kind !== 'ACCOUNT'
}

function conditionsHold(conditions: RuleConditions, subject: RuleSubject): boolean {
  if (conditions.scopeAccountId !== undefined && conditions.scopeAccountId !== subject.accountId) {
    return false
  }

  const magnitude = abs(subject.amount)
  const { amountMin, amountMax } = conditions

  // A bound in another currency never matches: there is no rate (D-003).
  if (amountMin !== undefined) {
    if (amountMin.currency !== magnitude.currency) return false
    if (magnitude.minor < abs(amountMin).minor) return false
  }
  if (amountMax !== undefined) {
    if (amountMax.currency !== magnitude.currency) return false
    if (magnitude.minor > abs(amountMax).minor) return false
  }

  return true
}

function hasBound(conditions: RuleConditions): boolean {
  return conditions.amountMin !== undefined || conditions.amountMax !== undefined
}

/**
 * Compile a user-supplied regex, or say why not. Case-insensitive: the subject's
 * Latin text is uppercased, so `paypal` must still fire (D-037).
 */
function compileRegex(pattern: string): Result<RegExp, string> {
  return compilePattern(pattern)
}

export interface RuleProblem {
  readonly field: 'pattern' | 'conditions' | 'targetCategoryId'
  readonly message: string
}

/**
 * What is wrong with a rule before it is saved; empty means it can be. Stops a
 * regex that does not compile and a rule that would match everything.
 */
export function validateRule(rule: CategoryRule): readonly RuleProblem[] {
  const problems: RuleProblem[] = []

  if (rule.targetCategoryId === '') {
    problems.push({ field: 'targetCategoryId', message: 'Pick a category to assign' })
  }

  if (takesPattern(rule.kind)) {
    if (cleanText(rule.pattern) === '') {
      problems.push({ field: 'pattern', message: 'This kind of rule needs something to match on' })
    } else if (rule.pattern.length > MAX_PATTERN_LENGTH) {
      problems.push({
        field: 'pattern',
        message: `Pattern is longer than ${MAX_PATTERN_LENGTH} characters`,
      })
    } else if (rule.kind === 'REGEX') {
      const compiled = compileRegex(rule.pattern)
      if (!compiled.ok) problems.push({ field: 'pattern', message: compiled.error })
    }
  }

  if (rule.kind === 'AMOUNT_RANGE' && !hasBound(rule.conditions)) {
    problems.push({ field: 'conditions', message: 'An amount rule needs a minimum or a maximum' })
  }
  if (rule.kind === 'ACCOUNT' && rule.conditions.scopeAccountId === undefined) {
    problems.push({ field: 'conditions', message: 'An account rule needs an account' })
  }

  problems.push(...boundProblems(rule.conditions.amountMin, rule.conditions.amountMax))

  return problems
}

function boundProblems(min: Money | undefined, max: Money | undefined): readonly RuleProblem[] {
  if (min === undefined || max === undefined) return []
  if (min.currency !== max.currency) {
    return [{ field: 'conditions', message: 'The two bounds are in different currencies' }]
  }
  if (abs(min).minor > abs(max).minor) {
    return [{ field: 'conditions', message: 'The minimum is above the maximum' }]
  }
  return []
}
