/**
 * Splitter math — docs/packs/ledger/05-domain-rules-and-calculations.md and
 * docs/packs/ledger/f05-paycheck-splitter.md.
 *
 * - Percentages are of the splittable amount, never of what the fixed amounts left.
 * - Nothing is auto-corrected: 130% is allowed, a negative splittable amount is shown, overspending is a drawdown.
 * - The parts sum to the whole to the agora: `distribute` is largest-remainder.
 * - A rate is not money: allocations carry integer basis points (D-003).
 */

import { money, sum, type CurrencyCode, type Money } from '@/core/money.ts'
import { distribute, distributeWithBuffer, ratioBasisPoints } from '@/core/percent.ts'
import type {
  Allocation,
  SplitBucket,
  SplitPlan,
} from '@/domain/model/plan.ts'
import type { Paycheck } from '@/domain/model/paycheck.ts'
import type { GoalFeed } from '@/domain/model/savings.ts'
import { averageNet, sortByPeriodDescending } from '@/domain/paycheck.ts'
import type { YearMonth } from '@/core/time.ts'

export interface ResolvedBasis {
  readonly amount: Money
  /** How many slips the figure is of. Zero when it came from a typed number. */
  readonly sampleSize: number
  /** Bonus months an average left out, so the screen can say "excluding 1". */
  readonly excluded: number
  /** The plan asked for a paycheck that is not there — reported, never a silent zero. */
  readonly unavailable: boolean
  /** Set when there is no payslip and the figure is the salary that came in: how many months, and the newest. */
  readonly fromSalary?: { readonly months: number; readonly newest: YearMonth } | undefined
}

/** One month's salary deposits, as the bank shows them. */
export interface LandedSalary {
  readonly period: YearMonth
  readonly amount: Money
}

/**
 * What `basisKind` comes to. Every kind is a net figure, so percentages are of
 * net by construction; `averageNet` answers `AVERAGE_LAST_N`.
 */
export function resolveBasis(
  plan: SplitPlan,
  paychecks: readonly Paycheck[],
  landed: readonly LandedSalary[] = [],
): ResolvedBasis {
  const resolved = resolveFromSlips(plan, paychecks)
  if (!resolved.unavailable || plan.basisKind === 'SPECIFIC_PAYCHECK') return resolved
  return fromLanded(plan, landed) ?? resolved
}

/**
 * No payslip, so the salary that came in: the newest month's deposits, or the
 * last few months' average. Undefined with none.
 */
function fromLanded(plan: SplitPlan, landed: readonly LandedSalary[]): ResolvedBasis | undefined {
  const months = landed
    .filter((one) => one.amount.currency === plan.currency && one.amount.minor > 0)
    .sort((x, y) => y.period.year - x.period.year || y.period.month - x.period.month)
    .slice(0, plan.basisKind === 'AVERAGE_LAST_N' ? Math.max(1, plan.basisMonths ?? 3) : 1)
  const newest = months[0]
  if (newest === undefined) return undefined
  const total = months.reduce((n, one) => n + one.amount.minor, 0)
  return {
    amount: money(Math.round(total / months.length), plan.currency),
    sampleSize: 0,
    excluded: 0,
    unavailable: false,
    fromSalary: { months: months.length, newest: newest.period },
  }
}

function resolveFromSlips(plan: SplitPlan, paychecks: readonly Paycheck[]): ResolvedBasis {
  const none = { sampleSize: 0, excluded: 0 } as const

  if (plan.basisKind === 'CUSTOM_AMOUNT') {
    return {
      amount: plan.customAmount ?? money(0, plan.currency),
      ...none,
      unavailable: false,
    }
  }

  if (plan.basisKind === 'SPECIFIC_PAYCHECK') {
    const chosen = paychecks.find((paycheck) => paycheck.id === plan.basisPaycheckId)
    return chosen === undefined
      ? { amount: money(0, plan.currency), ...none, unavailable: true }
      : { amount: chosen.net, sampleSize: 1, excluded: 0, unavailable: false }
  }

  if (plan.basisKind === 'LAST_PAYCHECK') {
    const newest = sortByPeriodDescending(paychecks)[0]
    return newest === undefined
      ? { amount: money(0, plan.currency), ...none, unavailable: true }
      : { amount: newest.net, sampleSize: 1, excluded: 0, unavailable: false }
  }

  const average = averageNet(paychecks, plan.basisMonths ?? 3)
  return {
    amount: average.amount ?? money(0, plan.currency),
    sampleSize: average.sampleSize,
    excluded: average.excluded,
    unavailable: average.amount === undefined,
  }
}

/**
 * One bucket's share of one plan. Carries the allocation and bucket, not ids,
 * so no caller can pair one bucket's name with another's number.
 */
export interface ComputedAllocation {
  readonly allocation: Allocation
  readonly bucket: SplitBucket
  /** What this bucket gets. Negative is possible; see `PlanStatus`. */
  readonly amount: Money
  /** Its share of the splittable amount, in basis points. Undefined when there is nothing to divide. */
  readonly shareBasisPoints: number | undefined
}

type PlanStatus =
  /** Every agora assigned. What a plan with a remainder bucket always is. */
  | 'EXACT'
  /** Something is left over. Neutral — the user is still thinking. */
  | 'UNALLOCATED'
  /** More assigned than there is: a drawdown, labelled and never corrected. */
  | 'OVER_ALLOCATED'

export interface SplitResult {
  /** The basis before anything is taken off the top. */
  readonly basis: Money
  /** The fixed expenses that come off the top. Zero when they are in the split instead. */
  readonly fixedExpenses: Money
  /**
   * The fixed expenses drawn inside the split, when the plan says so (D-174).
   * Not an entry in `allocations`: it has no bucket, and every reader of those
   * looks one up.
   */
  readonly fixedShare: Money | undefined
  /** `basis − fixedExpenses`. **Negative is possible** and is shown, not clamped. */
  readonly splittable: Money
  readonly allocations: readonly ComputedAllocation[]
  /** `splittable − Σ allocations`. Zero whenever a `REMAINDER` allocation exists. */
  readonly balance: Money
  readonly status: PlanStatus
}

/** What the plan's fixed expenses come to, by what each does to it (D-319). */
interface FixedForSplit {
  /** Comes off the basis before anything is divided. */
  readonly netOff: Money
  /** A share of the split, ahead of the buckets. */
  readonly inSplit: Money
}

/**
 * docs/packs/ledger/05's splitter math, in its order. `basis` and `taken` are
 * passed in so that the fixed-expense total has one source (D-053).
 */
export function splitPlan(
  plan: SplitPlan,
  buckets: readonly SplitBucket[],
  allocations: readonly Allocation[],
  basis: Money,
  taken: FixedForSplit,
): SplitResult {
  const currency = plan.currency
  // Net-off fixed expenses shrink what the percentages divide; in-split ones
  // are a share of it. The plan says which (D-174, D-319).
  const subtracted = taken.netOff
  const inSplit = taken.inSplit.minor !== 0
  const splittable = money(basis.minor - subtracted.minor, currency)

  const byId = new Map(buckets.map((bucket) => [bucket.id, bucket]))
  const resolved = allocations
    .filter((allocation) => byId.has(allocation.bucketId))
    .sort(byBucketOrder(byId))

  const fixed = resolved.filter((allocation) => allocation.mode === 'FIXED_AMOUNT')
  const percentage = resolved.filter((allocation) => allocation.mode === 'PERCENTAGE')
  // At most one, by unique index; a hand-edited file holding two gets the
  // first, rather than refusing to open.
  const remainder = resolved.find((allocation) => allocation.mode === 'REMAINDER')

  const amounts = new Map<string, Money>()

  for (const allocation of fixed) {
    amounts.set(allocation.id, allocation.amount ?? money(0, currency))
  }

  // Step 4: percentages apply to the splittable amount, not to what step 3 left.
  const weights = percentage.map((allocation) => allocation.basisPoints ?? 0)
  const pool = percentageTotal(splittable, weights)
  const bufferIndex = percentage.findIndex(
    (allocation) => byId.get(allocation.bucketId)?.isBuffer === true,
  )
  const shares =
    bufferIndex >= 0
      ? distributeWithBuffer(pool, weights, bufferIndex)
      : distribute(pool, weights)

  percentage.forEach((allocation, index) => {
    amounts.set(allocation.id, money(shares[index] ?? 0, currency))
  })

  const assignedBeforeRemainder = [...amounts.values()].reduce(
    (running, amount) => running + amount.minor,
    0,
  )

  // In-split fixed expenses are spoken for before the remainder (D-319).
  const unassigned =
    splittable.minor - assignedBeforeRemainder - (inSplit ? taken.inSplit.minor : 0)

  if (remainder !== undefined) {
    // Step 5: whatever is left, negative included — clamping would hide an
    // over-committed plan inside a balance of zero.
    amounts.set(remainder.id, money(unassigned, currency))
  }

  const computed: ComputedAllocation[] = []
  for (const allocation of resolved) {
    const bucket = byId.get(allocation.bucketId)
    const amount = amounts.get(allocation.id)
    if (bucket === undefined || amount === undefined) continue
    computed.push({
      allocation,
      bucket,
      amount,
      shareBasisPoints: ratioBasisPoints(amount, splittable),
    })
  }

  const share = inSplit ? taken.inSplit : undefined
  const assigned =
    computed.reduce((running, entry) => running + entry.amount.minor, 0) + (share?.minor ?? 0)
  const balance = money(splittable.minor - assigned, currency)

  return {
    basis,
    fixedExpenses: subtracted,
    fixedShare: share,
    splittable,
    allocations: computed,
    balance,
    status: statusOf(splittable, balance, remainder === undefined ? undefined : unassigned),
  }
}

/**
 * The percentage allocations' total, rounded once here rather than per bucket,
 * so a plan at exactly 100% lands on the splittable amount to the agora.
 */
function percentageTotal(splittable: Money, weights: readonly number[]): number {
  const totalBasisPoints = weights.reduce((running, weight) => running + weight, 0)
  if (totalBasisPoints === 0) return 0

  const scaled = splittable.minor * totalBasisPoints
  const negative = scaled < 0
  const magnitude = Math.floor((Math.abs(scaled) * 2 + 10_000) / 20_000)
  return negative ? -magnitude : magnitude
}

/**
 * What the balance indicator says. A remainder always drives the balance to
 * zero, so with one the remainder is judged by its sign against the splittable
 * amount's: opposed is over-allocated. Not "any negative": the splittable amount
 * is itself negative when fixed expenses exceed the basis, and dividing that
 * exactly is exact.
 */
function statusOf(
  splittable: Money,
  balance: Money,
  remainderAmount: number | undefined,
): PlanStatus {
  if (remainderAmount !== undefined) {
    const opposed =
      (remainderAmount < 0 && splittable.minor >= 0) ||
      (remainderAmount > 0 && splittable.minor < 0)
    return opposed ? 'OVER_ALLOCATED' : 'EXACT'
  }

  if (balance.minor > 0) return 'UNALLOCATED'
  if (balance.minor < 0) return 'OVER_ALLOCATED'
  return 'EXACT'
}

function byBucketOrder(
  byId: ReadonlyMap<string, SplitBucket>,
): (a: Allocation, b: Allocation) => number {
  return (a, b) => {
    const first = byId.get(a.bucketId)
    const second = byId.get(b.bucketId)
    return (
      (first?.sortOrder ?? 0) - (second?.sortOrder ?? 0) ||
      (first?.name ?? '').localeCompare(second?.name ?? '') ||
      a.id.localeCompare(b.id)
    )
  }
}

interface Redistribution {
  readonly allocations: readonly Allocation[]
  /** What the dragged slider actually got. Not always what was asked for. */
  readonly appliedBasisPoints: number
  /** True when the request could not be met in full — the UI says why. */
  readonly clamped: boolean
}

/**
 * Drag one slider: the other unlocked percentages give way proportionally while
 * they have anything left, then the plan over-allocates. Not clamped to the
 * pool, unlike docs/packs/ledger/f05 says — that would make the pool a ceiling
 * nothing could raise; the only clamp is 0 to 100% (D-059). Locked allocations
 * and fixed amounts never move.
 */
export function redistribute(
  allocations: readonly Allocation[],
  allocationId: string,
  requestedBasisPoints: number,
): Redistribution {
  const target = allocations.find((allocation) => allocation.id === allocationId)

  // A locked slider or a fixed amount comes back unchanged rather than
  // throwing: a disabled control somehow used must not corrupt a plan.
  if (target === undefined || target.mode !== 'PERCENTAGE' || target.isLocked) {
    return {
      allocations,
      appliedBasisPoints: target?.basisPoints ?? 0,
      clamped: target !== undefined,
    }
  }

  const movable = allocations.filter(
    (allocation) =>
      allocation.id !== allocationId &&
      allocation.mode === 'PERCENTAGE' &&
      !allocation.isLocked,
  )

  const current = target.basisPoints ?? 0
  const pool = movable.reduce(
    (running, allocation) => running + (allocation.basisPoints ?? 0),
    current,
  )

  const applied = Math.max(0, Math.min(Math.round(requestedBasisPoints), BASIS_POINTS_PER_WHOLE))
  // The others give way down to zero; past that the plan over-allocates.
  const shares = distribute(
    Math.max(0, pool - applied),
    movable.map((allocation) => allocation.basisPoints ?? 0),
  )
  const next = new Map(movable.map((allocation, index) => [allocation.id, shares[index] ?? 0]))

  return {
    allocations: allocations.map((allocation) => {
      if (allocation.id === allocationId) return { ...allocation, basisPoints: applied }
      const share = next.get(allocation.id)
      return share === undefined ? allocation : { ...allocation, basisPoints: share }
    }),
    appliedBasisPoints: applied,
    clamped: applied !== Math.round(requestedBasisPoints),
  }
}

/** A slider's ceiling. Past a whole paycheck in one bucket, use a fixed amount. */
const BASIS_POINTS_PER_WHOLE = 10_000

/**
 * Buckets whose target is gone. They become `FREE` in effect only: the stored
 * row is left alone, so restoring the deleted category restores the bucket.
 */
export function orphanedBuckets(
  buckets: readonly SplitBucket[],
  knownTargetIds: ReadonlySet<string>,
): readonly SplitBucket[] {
  return buckets.filter(
    (bucket) =>
      (bucket.targetKind === 'CATEGORY' ||
        bucket.targetKind === 'SAVING_GOAL' ||
        bucket.targetKind === 'DEBT' ||
        bucket.targetKind === 'FUND' ||
        bucket.targetKind === 'ACCOUNT') &&
      (bucket.targetId === undefined || !knownTargetIds.has(bucket.targetId)),
  )
}

/** What a bucket effectively is once its target has gone missing. */
export function effectiveTargetKind(
  bucket: SplitBucket,
  knownTargetIds: ReadonlySet<string>,
): SplitBucket['targetKind'] {
  return orphanedBuckets([bucket], knownTargetIds).length > 0 ? 'FREE' : bucket.targetKind
}

type SuggestionKind =
  /** Create a deposit toward a saving goal. */
  | 'SAVING_DEPOSIT'
  /** Record a payment against a debt (D-190). */
  | 'DEBT_PAYMENT'

export interface Suggestion {
  readonly kind: SuggestionKind
  readonly bucket: SplitBucket
  /** Which category, goal or debt this would touch. */
  readonly targetId: string
  /** The period the suggestion is for. A deposit needs a date; a target does not. */
  readonly period: YearMonth
  /** What the plan says it should become. */
  readonly amount: Money
  /** What it is now, when it is already something. */
  readonly current: Money | undefined
  /**
   * The target already holds exactly this amount. Reported rather than filtered,
   * so the screen can say how many already match.
   */
  readonly unchanged: boolean
  /**
   * `DEBT_PAYMENT` only: this debt already gains payments without the plan.
   * A warning, never a block — an extra payment can be right (D-190).
   */
  readonly alsoDiscovered: boolean
  /**
   * `SAVING_DEPOSIT` only: real money already feeds this goal, so a planned
   * deposit would count the month twice. Never in `changes`.
   */
  readonly fedBy: GoalFeed | undefined
}

export interface ApplyPlan {
  readonly period: YearMonth
  readonly suggestions: readonly Suggestion[]
  /** The ones that would actually change something. What "Apply all" applies. */
  readonly changes: readonly Suggestion[]
}

/**
 * What applying this plan to a month would do: suggestions, never records — the
 * user confirms them. `currentTargets` is what each target already holds for
 * this period, keyed by target id, so a second apply comes back `unchanged`.
 */
export function applyPlan(
  result: SplitResult,
  period: YearMonth,
  currentTargets: ReadonlyMap<string, Money>,
  knownTargetIds: ReadonlySet<string>,
  /** Debts the document already discovers payments for. Empty is a fine answer. */
  selfDiscovering: ReadonlySet<string> = new Set(),
  /** Goals real money already feeds — `goalFeeds`. Empty is a fine answer. */
  feeds: ReadonlyMap<string, GoalFeed> = new Map(),
): ApplyPlan {
  const suggestions: Suggestion[] = []

  for (const entry of result.allocations) {
    const { bucket } = entry
    const kind = effectiveTargetKind(bucket, knownTargetIds)

    // FREE, a fund and an account are pure plan (D-319); a category's target is
    // the bucket itself (D-327). Applying writes nothing for any of them.
    if (
      (kind !== 'SAVING_GOAL' && kind !== 'DEBT') ||
      bucket.targetId === undefined
    ) {
      continue
    }

    const current = currentTargets.get(bucket.targetId)
    suggestions.push({
      kind: SUGGESTION_OF_TARGET[kind],
      bucket,
      targetId: bucket.targetId,
      period,
      amount: entry.amount,
      current,
      unchanged:
        current !== undefined &&
        current.minor === entry.amount.minor &&
        current.currency === entry.amount.currency,
      alsoDiscovered: kind === 'DEBT' && selfDiscovering.has(bucket.targetId),
      fedBy: kind === 'SAVING_GOAL' ? feeds.get(bucket.targetId) : undefined,
    })
  }

  return {
    period,
    suggestions,
    changes: suggestions.filter((suggestion) => !suggestion.unchanged && suggestion.fedBy === undefined),
  }
}

/** The target kinds that write something, and what each writes. */
const SUGGESTION_OF_TARGET: Readonly<Record<'SAVING_GOAL' | 'DEBT', SuggestionKind>> =
  {
    SAVING_GOAL: 'SAVING_DEPOSIT',
    DEBT: 'DEBT_PAYMENT',
  }

// --- Plan versus actual ---

/** Where a bucket's actual figure came from — named, because each is a different kind of claim (D-088). */
type ActualBasis =
  /** Outflow filed to the category, its subcategories rolled in. */
  | 'CATEGORY_SPEND'
  /** Contributions to the goal that month — `isContribution`, and only that (D-081). */
  | 'GOAL_DEPOSITS'
  /** Payments recorded against the debt that month. */
  | 'DEBT_PAYMENTS'

/** One bucket's actual, as the caller measured it. */
export interface BucketActual {
  readonly amount: Money
  readonly basis: ActualBasis
  /** How many rows the figure is of. Zero is a real answer: nothing happened. */
  readonly rowCount: number
}

export type VarianceVerdict =
  /** Spent, saved or paid less than the plan said. */
  | 'UNDER'
  /** More. */
  | 'OVER'
  /** To the agora. */
  | 'ON_PLAN'
  /** Nothing to compare against — a `FREE` bucket, or a gone target. Not zero (D-087). */
  | 'NO_BASIS'

export interface VarianceLine {
  readonly bucket: SplitBucket
  readonly planned: Money
  /** Undefined only when the verdict is `NO_BASIS`. Zero otherwise is a real zero. */
  readonly actual: Money | undefined
  readonly basis: ActualBasis | undefined
  readonly rowCount: number
  /** `actual − planned`. Positive means more happened than was planned. */
  readonly variance: Money | undefined
  /** The variance as a share of the plan. Undefined when the plan said nothing. */
  readonly varianceBasisPoints: number | undefined
  readonly verdict: VarianceVerdict
}

export interface PlanVersusActual {
  readonly period: YearMonth
  /** Every bucket the plan allocates to, in the plan's order. */
  readonly lines: readonly VarianceLine[]
  /** Σ planned **over the comparable lines only**, so it matches `actual`. */
  readonly planned: Money
  readonly actual: Money
  readonly variance: Money
  /** How many lines had a basis, and how many did not. The screen says both. */
  readonly comparable: number
  readonly withoutBasis: number
}

/**
 * Planned versus actual, per bucket; the actuals come in keyed by bucket id.
 * A missing entry is `NO_BASIS` and stays out of both totals, so the totals are
 * over the same lines; a measured zero is kept. `ON_PLAN` is equal to the
 * agora, with no tolerance band. `OVER` is not bad news on its own — it depends
 * on the bucket.
 */
export function planVersusActual(
  result: SplitResult,
  period: YearMonth,
  actuals: ReadonlyMap<string, BucketActual>,
  currency: CurrencyCode,
): PlanVersusActual {
  const lines = result.allocations.map((entry): VarianceLine => {
    const measured = actuals.get(entry.bucket.id)
    if (measured === undefined) {
      return {
        bucket: entry.bucket,
        planned: entry.amount,
        actual: undefined,
        basis: undefined,
        rowCount: 0,
        variance: undefined,
        varianceBasisPoints: undefined,
        verdict: 'NO_BASIS',
      }
    }

    const variance = money(measured.amount.minor - entry.amount.minor, currency)
    return {
      bucket: entry.bucket,
      planned: entry.amount,
      actual: measured.amount,
      basis: measured.basis,
      rowCount: measured.rowCount,
      variance,
      varianceBasisPoints: ratioBasisPoints(variance, entry.amount),
      verdict: variance.minor === 0 ? 'ON_PLAN' : variance.minor > 0 ? 'OVER' : 'UNDER',
    }
  })

  const comparable = lines.filter((line) => line.verdict !== 'NO_BASIS')
  const planned = sum(
    comparable.map((line) => line.planned),
    currency,
  )
  const actual = sum(
    comparable.map((line) => line.actual ?? money(0, currency)),
    currency,
  )

  return {
    period,
    lines,
    planned,
    actual,
    variance: money(actual.minor - planned.minor, currency),
    comparable: comparable.length,
    withoutBasis: lines.length - comparable.length,
  }
}

/**
 * Which basis a bucket's actual would come from, or undefined for none. A
 * bucket whose target was deleted has none.
 */
export function actualBasisFor(
  bucket: SplitBucket,
  knownTargetIds: ReadonlySet<string>,
): ActualBasis | undefined {
  switch (effectiveTargetKind(bucket, knownTargetIds)) {
    case 'CATEGORY':
      return 'CATEGORY_SPEND'
    case 'SAVING_GOAL':
      return 'GOAL_DEPOSITS'
    case 'DEBT':
      return 'DEBT_PAYMENTS'
    // A fund and an account are pointed at, not measured (D-319).
    case 'FUND':
    case 'ACCOUNT':
    case 'FREE':
      return undefined
  }
}

/**
 * One allocation moved to an amount in minor units, converted into the unit the
 * allocation is written in (D-174). A `REMAINDER` never moves; percentages go
 * through `redistribute`, so a locked row cannot move either.
 */
export function draggedTo(
  allocations: readonly Allocation[],
  id: string,
  minor: number,
  splittable: Money,
): readonly Allocation[] {
  const moved = allocations.find((allocation) => allocation.id === id)
  if (moved === undefined || moved.mode === 'REMAINDER') return allocations

  if (moved.mode === 'FIXED_AMOUNT') {
    return allocations.map((allocation) =>
      allocation.id === id
        ? { ...allocation, amount: money(minor, splittable.currency) }
        : allocation,
    )
  }

  // With nothing to split, a distance means no percentage: refused.
  if (splittable.minor === 0) return allocations
  const basisPoints = Math.max(0, Math.round((minor / splittable.minor) * 10_000))
  return redistribute(allocations, id, basisPoints).allocations
}

/**
 * A change flows only to the right (D-319): resizing a bucket takes from the
 * buckets after it, next first, or gives to the next one; nothing to its left moves.
 *
 * - A `REMAINDER` after it absorbs the rest and the walk stops.
 * - Locked buckets are skipped; a locked bucket or a remainder cannot be changed.
 * - Past the last bucket the free money gives, up to `room`; a typed figure
 *   (`overflow`) may go further (D-059).
 * - `value` is in the bucket's own unit (minor units or basis points) and is not
 *   snapped; `tradedAt` snaps a drag first.
 *
 * Two percentages trade basis points exactly. `order` is the on-screen order.
 */
export function changedTo(
  allocations: readonly Allocation[],
  id: string,
  value: number,
  splittable: Money,
  options: { readonly room?: number; readonly overflow?: boolean; readonly order?: readonly string[] } = {},
): readonly Allocation[] {
  const left = allocations.find((each) => each.id === id)
  if (left === undefined || left.mode === 'REMAINDER' || left.isLocked) return allocations

  const currency = splittable.currency
  const percent = left.mode === 'PERCENTAGE'
  const sizeOf = (each: Allocation): number =>
    each.mode === 'FIXED_AMOUNT'
      ? (each.amount?.minor ?? 0)
      : Math.round(((each.basisPoints ?? 0) * splittable.minor) / 10_000)
  const bpOf = (minor: number): number =>
    splittable.minor === 0 ? 0 : Math.round((minor * 10_000) / splittable.minor)

  const unitBefore = percent ? (left.basisPoints ?? 0) : (left.amount?.minor ?? 0)
  const wantedUnit = Math.max(0, Math.min(Math.round(value), percent ? BASIS_POINTS_PER_WHOLE : Number.MAX_SAFE_INTEGER))
  const write = (each: Allocation, unit: number): Allocation =>
    percent ? { ...each, basisPoints: unit } : { ...each, amount: money(unit, currency) }
  if (wantedUnit === unitBefore) return allocations
  // A share of nothing has no size to trade: set it and leave the rest alone.
  if (percent && splittable.minor === 0) {
    return allocations.map((each) => (each.id === id ? write(each, wantedUnit) : each))
  }

  const beforeMinor = sizeOf(left)
  const delta = (percent ? Math.round((wantedUnit * splittable.minor) / 10_000) : wantedUnit) - beforeMinor
  const unitOfMinor = (minor: number): number => (percent ? bpOf(minor) : minor)

  const ids = options.order ?? allocations.map((each) => each.id)
  const from = ids.indexOf(id)
  const right = ids
    .slice(from + 1)
    .map((rightId) => allocations.find((each) => each.id === rightId))
    .filter((each): each is Allocation => each !== undefined && !each.isLocked)

  const changed = new Map<string, Allocation>()
  // How much of the move one neighbour carries, in its own unit; two
  // percentages carry the move itself so the pair adds up exactly.
  const shiftOf = (other: Allocation, minor: number): number =>
    other.mode === 'PERCENTAGE' && percent && Math.abs(minor) === Math.abs(delta)
      ? Math.abs(wantedUnit - unitBefore)
      : other.mode === 'PERCENTAGE'
        ? bpOf(minor)
        : minor

  let applied = delta
  if (delta > 0) {
    let need = delta
    for (const other of right) {
      if (other.mode === 'REMAINDER') {
        need = 0
        break
      }
      const take = Math.min(need, sizeOf(other))
      if (take <= 0) continue
      const kept =
        take === sizeOf(other)
          ? 0
          : other.mode === 'PERCENTAGE'
            ? Math.max(0, (other.basisPoints ?? 0) - shiftOf(other, take))
            : (other.amount?.minor ?? 0) - take
      changed.set(
        other.id,
        other.mode === 'PERCENTAGE' ? { ...other, basisPoints: kept } : { ...other, amount: money(kept, currency) },
      )
      need -= take
      if (need === 0) break
    }
    if (need > 0 && options.overflow !== true) applied = delta - Math.max(0, need - (options.room ?? 0))
  } else {
    const receiver = right[0]
    if (receiver !== undefined && receiver.mode !== 'REMAINDER') {
      const gain = -delta
      changed.set(
        receiver.id,
        receiver.mode === 'PERCENTAGE'
          ? { ...receiver, basisPoints: (receiver.basisPoints ?? 0) + shiftOf(receiver, gain) }
          : { ...receiver, amount: money((receiver.amount?.minor ?? 0) + gain, currency) },
      )
    }
  }

  const next = applied === delta ? wantedUnit : unitBefore + unitOfMinor(applied)
  if (changed.size === 0 && next === unitBefore) return allocations
  return allocations.map((each) => (each.id === id ? write(each, next) : (changed.get(each.id) ?? each)))
}

/**
 * A bucket leaves the plan and its share goes to the bucket on its right, by
 * `changedTo`'s rule (D-322); with none to take it, it falls to the unassigned
 * money. A locked bucket can still be removed.
 */
export function withoutAllocation(
  allocations: readonly Allocation[],
  id: string,
  splittable: Money,
  options: { readonly order?: readonly string[] } = {},
): readonly Allocation[] {
  const leaving = allocations.find((each) => each.id === id)
  if (leaving === undefined) return allocations
  const handed =
    leaving.mode === 'REMAINDER'
      ? allocations
      : changedTo(
          allocations.map((each) => (each.id === id ? { ...each, isLocked: false } : each)),
          id,
          0,
          splittable,
          { overflow: true, ...(options.order === undefined ? {} : { order: options.order }) },
        )
  return handed.filter((each) => each.id !== id)
}

/**
 * A divider dragged to `leftMinor` (D-319): snapped to the bucket's unit — a
 * fixed amount to `snap`, a percentage to a whole percent — then `changedTo`.
 * A locked bucket or a `REMAINDER` refuses.
 */
export function tradedAt(
  allocations: readonly Allocation[],
  leftId: string,
  leftMinor: number,
  splittable: Money,
  options: { readonly snap?: number; readonly room: number; readonly order?: readonly string[] },
): readonly Allocation[] {
  const left = allocations.find((each) => each.id === leftId)
  if (left === undefined) return allocations
  if (left.mode === 'PERCENTAGE') {
    if (splittable.minor <= 0) return allocations
    const percent = Math.round((Math.max(0, leftMinor) / splittable.minor) * 100)
    return changedTo(allocations, leftId, percent * 100, splittable, options)
  }
  const snap = options.snap ?? 1
  return changedTo(allocations, leftId, Math.round(Math.max(0, leftMinor) / snap) * snap, splittable, options)
}

/**
 * One allocation halved, the other half given to a new bucket (D-174); the
 * plan's total does not move. A `REMAINDER` is left alone. The odd agora or
 * basis point goes to the new bucket — arbitrarily.
 */
export function splitAllocation(
  allocations: readonly Allocation[],
  id: string,
  newAllocation: { readonly id: string; readonly bucketId: string },
): readonly Allocation[] {
  const source = allocations.find((allocation) => allocation.id === id)
  if (source === undefined || source.mode === 'REMAINDER') return allocations

  const half =
    source.mode === 'FIXED_AMOUNT'
      ? Math.floor((source.amount?.minor ?? 0) / 2)
      : Math.floor((source.basisPoints ?? 0) / 2)
  const whole =
    source.mode === 'FIXED_AMOUNT' ? (source.amount?.minor ?? 0) : (source.basisPoints ?? 0)

  const kept: Allocation =
    source.mode === 'FIXED_AMOUNT'
      ? { ...source, amount: money(half, source.amount?.currency ?? 'ILS') }
      : { ...source, basisPoints: half }

  const made: Allocation = {
    ...source,
    id: newAllocation.id,
    bucketId: newAllocation.bucketId,
    isLocked: false,
    ...(source.mode === 'FIXED_AMOUNT'
      ? { amount: money(whole - half, source.amount?.currency ?? 'ILS') }
      : { basisPoints: whole - half }),
  }

  const out: Allocation[] = []
  for (const allocation of allocations) {
    if (allocation.id !== id) {
      out.push(allocation)
      continue
    }
    out.push(kept, made)
  }
  return out
}

/**
 * How many whole months a goal needs at the rate a bucket gives it: `reached`
 * when nothing is left, undefined when the bucket gives it nothing.
 */
export function monthsToReach(remaining: Money, monthly: Money): number | 'reached' | undefined {
  if (remaining.minor <= 0) return 'reached'
  if (monthly.minor <= 0) return undefined
  return Math.ceil(remaining.minor / monthly.minor)
}
