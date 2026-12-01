/**
 * The splitter — `SplitPlan`, `SplitBucket` and `Allocation` in
 * docs/04-data-model.md, and docs/packs/ledger/f05-paycheck-splitter.md. The math
 * is `@/domain/splitter.ts`.
 *
 * - What the user intends, never derived from a transaction and never changing a ledger.
 * - No subtract-fixed-expenses flag: it is `fixedExpenseMode !== 'NONE'` (as D-037).
 * - Rates are integer basis points, never a decimal: 2350 is 23.5%.
 */

import type { CurrencyCode, Money } from '@/core/money.ts'

/** Where the amount being split comes from (docs/packs/ledger/f05). */
export const BASIS_KINDS = [
  'LAST_PAYCHECK',
  'AVERAGE_LAST_N',
  'SPECIFIC_PAYCHECK',
  /** "What if I earned X" — and the fallback when no paycheck exists yet. */
  'CUSTOM_AMOUNT',
] as const

export type BasisKind = (typeof BASIS_KINDS)[number]

/**
 * What a bucket points at, and therefore what applying the plan would do. The
 * schema's `CHECK` holds every kind, since SQLite cannot alter one (D-020); which
 * the screen offers is the screen's question (D-056).
 */
export const TARGET_KINDS = [
  /** Its budget is this bucket, read and written as one figure (D-327). */
  'CATEGORY',
  /** Suggests a deposit. */
  'SAVING_GOAL',
  /** Suggests a payment. */
  'DEBT',
  /** A fund, or an account: where the money is meant to end up, compared with nothing and applied as nothing (D-319). */
  'FUND',
  'ACCOUNT',
  /** A plan and nothing else. "Fun money." */
  'FREE',
] as const

export type TargetKind = (typeof TARGET_KINDS)[number]

export const ALLOCATION_MODES = ['PERCENTAGE', 'FIXED_AMOUNT', 'REMAINDER'] as const

export type AllocationMode = (typeof ALLOCATION_MODES)[number]

/** A saved plan: its basis and its allocations. The buckets are shared, not owned — see `SplitBucket`. */
export interface SplitPlan {
  readonly id: string
  readonly name: string
  readonly basisKind: BasisKind
  /** Whichever the basis needs; the other two are undefined. */
  readonly basisPaycheckId: string | undefined
  readonly basisMonths: number | undefined
  readonly customAmount: Money | undefined
  /** The currency every amount in this plan is denominated in. */
  readonly currency: CurrencyCode
  readonly isDefault: boolean
}

/** Which of 50 / 30 / 20 a bucket was made for: the heading it is under on Plan. */
export const BUCKET_SHARES = ['NEEDS', 'WANTS', 'SAVING'] as const

export type BucketShare = (typeof BUCKET_SHARES)[number]

/**
 * A destination, **shared across plans**, so "Default" and "Bonus month" are the
 * same buckets with different percentages. `isBuffer` is therefore the bucket's,
 * not a plan's.
 */
export interface SplitBucket {
  readonly id: string
  readonly name: string
  readonly targetKind: TargetKind
  /** Which category, goal or debt. Never a foreign key — it points at four tables. */
  readonly targetId: string | undefined
  readonly color: string | undefined
  readonly sortOrder: number
  /**
   * Absorbs the **rounding** leftover — the agorot floor division threw away,
   * never more than one per other bucket. Not a `REMAINDER` allocation, which
   * absorbs the **balance** the plan did not assign.
   */
  readonly isBuffer: boolean
  /**
   * Counted among the months of expenses the cushion holds, beside the fixed expenses: the
   * person's own say that Groceries is as unavoidable as the rent. Absent is no.
   */
  readonly inCushion?: boolean
  /** The 50 / 30 / 20 share it counts as; undefined for a bucket that is none of them. */
  readonly share?: BucketShare | undefined
}

/** How much of the splittable amount one bucket gets, in one plan. */
export interface Allocation {
  readonly id: string
  readonly planId: string
  readonly bucketId: string
  readonly mode: AllocationMode
  /** Integer basis points of the splittable amount. 2350 is 23.5%. */
  readonly basisPoints: number | undefined
  readonly amount: Money | undefined
  /** A locked allocation never moves when another slider is dragged. */
  readonly isLocked: boolean
}
