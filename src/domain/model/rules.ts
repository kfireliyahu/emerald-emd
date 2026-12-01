/**
 * A categorization rule, and what it is evaluated against. Shapes only — the
 * engine is `@/domain/categorization.ts`.
 */

import type { Money } from '@/core/money.ts'

/**
 * What a rule matches on. The first three test the normalized merchant,
 * `PROVIDER_CATEGORY` the provider's category, the last two only their
 * conditions. No composite kind: every rule ANDs its conditions (D-037).
 */
export const RULE_KINDS = [
  'EXACT_MERCHANT',
  'CONTAINS',
  'REGEX',
  'PROVIDER_CATEGORY',
  'AMOUNT_RANGE',
  'ACCOUNT',
] as const

export type RuleKind = (typeof RULE_KINDS)[number]

/**
 * Where a rule came from, and its tier in the resolution order. `AI_SUGGESTED`
 * is inert until confirmed, which makes it `USER`; its tier makes one that
 * somehow reaches the engine lose to everything approved.
 */
export const RULE_ORIGINS = ['USER', 'LEARNED_FROM_CORRECTION', 'AI_SUGGESTED', 'BUILT_IN'] as const

export type RuleOrigin = (typeof RULE_ORIGINS)[number]

/**
 * Extra tests any rule may carry, ANDed with its kind's own. Bounds are
 * magnitudes: charges are negative (D-004).
 */
export interface RuleConditions {
  readonly scopeAccountId?: string | undefined
  readonly amountMin?: Money | undefined
  readonly amountMax?: Money | undefined
}

export interface CategoryRule {
  readonly id: string
  readonly name: string
  readonly kind: RuleKind
  /** Meaning depends on `kind`; empty for the two condition-only kinds. */
  readonly pattern: string
  readonly targetCategoryId: string
  /** Lower wins, within an origin tier. Drag-order in the UI; see D-037. */
  readonly priority: number
  readonly origin: RuleOrigin
  readonly isEnabled: boolean
  readonly conditions: RuleConditions
  /** Breaks a tie between two rules that agree on everything else. */
  readonly createdAt: number
  readonly hitCount: number
  readonly lastMatchedAt: number | undefined
}

/**
 * What a rule is tested against: one transaction's four deciding facts. The
 * merchant is normalized, so a branch number cannot vary.
 */
export interface RuleSubject {
  readonly merchantNormalized: string
  readonly providerCategory: string | undefined
  readonly amount: Money
  readonly accountId: string
}
