/**
 * One month's money, followed from the payslip to where it sits today (D-179).
 *
 * - A read over existing rows: nothing written or stored. An arrow that needs a
 *   column means an edge is missing — build the edge, not a table for the picture.
 * - Where the money cannot be followed, the chain stops with the missing link
 *   named (`TraceBreak`).
 */

import { add, money, sum, zero, type CurrencyCode, type Money } from '@/core/money.ts'
import type { YearMonth } from '@/core/time.ts'
import type { Debt } from '@/domain/model/debt.ts'
import type { FundAccount } from '@/domain/model/funds.ts'
import type { DeductionType, PaycheckWithLines } from '@/domain/model/paycheck.ts'
import type { SplitBucket } from '@/domain/model/plan.ts'
import type { Holding, HoldingPlace, SavingGoal } from '@/domain/model/savings.ts'
import type { SplitResult } from '@/domain/splitter.ts'

/** Which half of the month the row belongs to: before the net existed, or after. */
type TraceStage = 'PAYROLL' | 'SPLIT'

/**
 * Why a chain stops. Each is a **link that is missing**, named so the screen can
 * say which one — never a diagnosis of the money.
 */
type TraceBreak =
  /** A saving deduction whose type names no fund, goal or debt (`unlinkedSavingTypes`). */
  | 'DEDUCTION_NAMES_NOTHING'
  /** The goal is named and has no holding, so no deposit could be generated. */
  | 'GOAL_HAS_NO_HOLDING'
  /** A plan proposed this and nobody accepted the suggestion, so nothing was written. */
  | 'NOT_APPLIED'
  /** No plan was applied to this month at all, so the whole net stops here. */
  | 'NO_PLAN_APPLIED'
  /** The plan assigned less than there was, and the rest was never given a destination. */
  | 'NOT_ASSIGNED'
  /** The bucket or deduction points at a goal, debt or fund the document no longer has. */
  | 'TARGET_MISSING'

/** Where a row's money ends up — four arrivals and one stop. */
export type TraceEnd =
  /** It is sitting in a holding, and the app can name where. */
  | {
      readonly kind: 'HOLDING'
      readonly holdingId: string
      readonly holdingName: string
      readonly placeName: string
    }
  /** It reached a fund, and stops: a fund's balance is a transcribed snapshot, not the sum of its deposits. */
  | { readonly kind: 'FUND'; readonly fundId: string; readonly fundName: string }
  /** It reduced what you owe. There is no holding for a repayment to sit in. */
  | { readonly kind: 'DEBT'; readonly debtId: string; readonly debtName: string }
  /** It was spent — a category's budget, the fixed-expense total, free money. */
  | { readonly kind: 'SPENT' }
  | { readonly kind: 'BROKEN'; readonly reason: TraceBreak }

export interface TraceRow {
  /** Stable within one trace, so the screen can key rows and draw one arrow each. */
  readonly id: string
  readonly stage: TraceStage
  /** What sent it: a deduction type's name, or a bucket's. */
  readonly via: string
  readonly amount: Money
  readonly end: TraceEnd
}

export interface MonthTrace {
  readonly period: YearMonth
  /** Undefined when no payslip covers this month, which is itself the finding. */
  readonly gross: Money | undefined
  readonly net: Money | undefined
  /** What payroll sent straight out of the gross, before the net existed. */
  readonly payroll: readonly TraceRow[]
  /** The plan applied to this month, by name. Undefined when none was. */
  readonly planName: string | undefined
  /** What the split did with the net. */
  readonly split: readonly TraceRow[]
  /** The rows that arrive in a holding, a fund or a debt — the same rows `traceLandings` lists. */
  readonly followed: Money
  /** The rows that stop. */
  readonly stopped: Money
}

/**
 * Everything the trace needs, gathered by the caller. Deposits and payments
 * arrive as sets of what was written for this month, resolved by source ref in
 * SQL — a ref's shape belongs to the writer that mints it.
 */
export interface MonthTraceInput {
  readonly period: YearMonth
  readonly currency: CurrencyCode
  readonly entry: PaycheckWithLines | undefined
  readonly types: readonly DeductionType[]
  readonly goals: readonly SavingGoal[]
  readonly debts: readonly Debt[]
  readonly funds: readonly FundAccount[]
  readonly holdings: readonly Holding[]
  readonly places: readonly HoldingPlace[]
  /** Which holding each goal's money from this month actually landed in, by goal id. */
  readonly landedByGoal: ReadonlyMap<string, string>
  /** Goal ids the plan wrote a `FROM_PLAN` deposit for this month. */
  readonly depositedByPlan: ReadonlySet<string>
  /** Debt ids the plan wrote a `FROM_PLAN` payment for this month. */
  readonly paidByPlan: ReadonlySet<string>
  /** The plan applied to this month and what it computes to, or nothing. */
  readonly plan: { readonly name: string; readonly result: SplitResult } | undefined
}

export function traceMonth(input: MonthTraceInput): MonthTrace {
  const nothing = zero(input.currency)

  const payroll = payrollRows(input)
  const split = splitRows(input)
  const rows = [...payroll, ...split]

  const stopped = rows.filter((row) => row.end.kind === 'BROKEN')
  // Neither stopped nor spent: exactly the set `traceLandings` lists.
  const arrived = rows.filter((row) => row.end.kind !== 'BROKEN' && row.end.kind !== 'SPENT')

  return {
    period: input.period,
    gross: input.entry?.paycheck.gross,
    net: input.entry?.paycheck.net,
    payroll,
    planName: input.plan?.name,
    split,
    followed: totalOf(arrived, input.currency, nothing),
    stopped: totalOf(stopped, input.currency, nothing),
  }
}

/**
 * The deductions sent somewhere, one row per type: employee plus employer, as
 * every balance downstream counts them. A saving type with no destination is
 * here too, and stops.
 */
function payrollRows(input: MonthTraceInput): readonly TraceRow[] {
  const entry = input.entry
  if (entry === undefined) return []

  const byType = new Map(input.types.map((type) => [type.id, type]))
  const perType = new Map<string, number>()

  for (const line of entry.lines) {
    const type = byType.get(line.deductionTypeId)
    if (type === undefined) continue
    const routed =
      type.linkedFundId !== undefined ||
      type.linkedSavingGoalId !== undefined ||
      type.linkedDebtId !== undefined
    // An unrouted type earns a row only if it saves: income tax is not a broken link.
    if (!routed && !type.countsAsSaving) continue

    const minor = line.employeeAmount.minor + (line.employerAmount?.minor ?? 0)
    perType.set(type.id, (perType.get(type.id) ?? 0) + minor)
  }

  const rows: TraceRow[] = []
  for (const [typeId, minor] of perType) {
    const type = byType.get(typeId)
    // Lines that cancel out sent nothing.
    if (type === undefined || minor === 0) continue

    rows.push({
      id: `payroll:${typeId}`,
      stage: 'PAYROLL',
      via: type.name,
      amount: money(minor, input.currency),
      end: payrollEnd(type, input),
    })
  }
  return rows
}

function payrollEnd(type: DeductionType, input: MonthTraceInput): TraceEnd {
  if (type.linkedFundId !== undefined) {
    const fund = input.funds.find((one) => one.id === type.linkedFundId)
    return fund === undefined
      ? { kind: 'BROKEN', reason: 'TARGET_MISSING' }
      : { kind: 'FUND', fundId: fund.id, fundName: fund.name }
  }

  if (type.linkedSavingGoalId !== undefined) return goalEnd(type.linkedSavingGoalId, input)

  if (type.linkedDebtId !== undefined) {
    const debt = input.debts.find((one) => one.id === type.linkedDebtId)
    return debt === undefined
      ? { kind: 'BROKEN', reason: 'TARGET_MISSING' }
      : { kind: 'DEBT', debtId: debt.id, debtName: debt.name }
  }

  return { kind: 'BROKEN', reason: 'DEDUCTION_NAMES_NOTHING' }
}

/**
 * Where a goal's money for this month ended up: where it landed first, the
 * default holding second — a written deposit may since have moved.
 */
function goalEnd(goalId: string, input: MonthTraceInput): TraceEnd {
  const goal = input.goals.find((one) => one.id === goalId)
  if (goal === undefined) return { kind: 'BROKEN', reason: 'TARGET_MISSING' }

  const holdingId = input.landedByGoal.get(goalId) ?? goal.defaultHoldingId
  if (holdingId === undefined) return { kind: 'BROKEN', reason: 'GOAL_HAS_NO_HOLDING' }

  const holding = input.holdings.find((one) => one.id === holdingId)
  if (holding === undefined) return { kind: 'BROKEN', reason: 'TARGET_MISSING' }

  const place = input.places.find((one) => one.id === holding.holdingPlaceId)
  return {
    kind: 'HOLDING',
    holdingId: holding.id,
    holdingName: holding.name,
    placeName: place?.name ?? goal.name,
  }
}

/**
 * What the split did with the net — one row per bucket, plus the bills and the
 * unassigned rest. A goal or debt bucket is followed only where the plan's
 * suggestion was accepted and written.
 */
function splitRows(input: MonthTraceInput): readonly TraceRow[] {
  const net = input.entry?.paycheck.net
  const plan = input.plan

  if (plan === undefined) {
    if (net === undefined) return []
    return [
      {
        id: 'split:none',
        stage: 'SPLIT',
        via: 'The net',
        amount: net,
        end: { kind: 'BROKEN', reason: 'NO_PLAN_APPLIED' },
      },
    ]
  }

  const rows: TraceRow[] = []
  const { result } = plan

  // The bills: spent, not a broken link.
  if (result.fixedExpenses.minor !== 0) {
    rows.push({
      id: 'split:fixed',
      stage: 'SPLIT',
      via: 'Bills',
      amount: result.fixedExpenses,
      end: { kind: 'SPENT' },
    })
  }
  if (result.fixedShare !== undefined && result.fixedShare.minor !== 0) {
    rows.push({
      id: 'split:fixed-share',
      stage: 'SPLIT',
      via: 'Bills',
      amount: result.fixedShare,
      end: { kind: 'SPENT' },
    })
  }

  for (const computed of result.allocations) {
    if (computed.amount.minor === 0) continue
    rows.push({
      id: `split:${computed.bucket.id}`,
      stage: 'SPLIT',
      via: computed.bucket.name,
      amount: computed.amount,
      end: bucketEnd(computed.bucket, input),
    })
  }

  // What the plan left over is a missing link; a drawdown's negative balance is left out.
  if (result.balance.minor > 0) {
    rows.push({
      id: 'split:balance',
      stage: 'SPLIT',
      via: 'Not assigned',
      amount: result.balance,
      end: { kind: 'BROKEN', reason: 'NOT_ASSIGNED' },
    })
  }

  return rows
}

function bucketEnd(bucket: SplitBucket, input: MonthTraceInput): TraceEnd {
  switch (bucket.targetKind) {
    case 'SAVING_GOAL': {
      if (bucket.targetId === undefined) return { kind: 'BROKEN', reason: 'TARGET_MISSING' }
      if (!input.depositedByPlan.has(bucket.targetId)) {
        return { kind: 'BROKEN', reason: 'NOT_APPLIED' }
      }
      return goalEnd(bucket.targetId, input)
    }
    case 'DEBT': {
      if (bucket.targetId === undefined) return { kind: 'BROKEN', reason: 'TARGET_MISSING' }
      if (!input.paidByPlan.has(bucket.targetId)) {
        return { kind: 'BROKEN', reason: 'NOT_APPLIED' }
      }
      const debt = input.debts.find((one) => one.id === bucket.targetId)
      return debt === undefined
        ? { kind: 'BROKEN', reason: 'TARGET_MISSING' }
        : { kind: 'DEBT', debtId: debt.id, debtName: debt.name }
    }
    // A category, a fund, an account and free money: money that leaves.
    default:
      return { kind: 'SPENT' }
  }
}

/** The sum, skipping any row denominated in something else rather than throwing. */
function totalOf(rows: readonly TraceRow[], currency: CurrencyCode, fallback: Money): Money {
  const matching = rows.filter((row) => row.amount.currency === currency).map((row) => row.amount)
  return matching.length === 0 ? fallback : sum(matching, currency)
}

/** Everything this month can be followed into, each named once with its total. */
interface TraceLanding {
  readonly kind: 'HOLDING' | 'FUND' | 'DEBT'
  readonly id: string
  readonly name: string
  /** The place, for a holding. Undefined for the other two, which have none. */
  readonly placeName: string | undefined
  readonly amount: Money
}

export function traceLandings(trace: MonthTrace, currency: CurrencyCode): readonly TraceLanding[] {
  const byId = new Map<string, TraceLanding>()

  for (const row of [...trace.payroll, ...trace.split]) {
    const end = row.end
    if (end.kind === 'BROKEN' || end.kind === 'SPENT') continue
    if (row.amount.currency !== currency) continue

    const landing: TraceLanding =
      end.kind === 'HOLDING'
        ? {
            kind: 'HOLDING',
            id: end.holdingId,
            name: end.holdingName,
            placeName: end.placeName,
            amount: row.amount,
          }
        : end.kind === 'FUND'
          ? {
              kind: 'FUND',
              id: end.fundId,
              name: end.fundName,
              placeName: undefined,
              amount: row.amount,
            }
          : {
              kind: 'DEBT',
              id: end.debtId,
              name: end.debtName,
              placeName: undefined,
              amount: row.amount,
            }

    const key = `${landing.kind}:${landing.id}`
    const existing = byId.get(key)
    byId.set(
      key,
      existing === undefined ? landing : { ...existing, amount: add(existing.amount, landing.amount) },
    )
  }

  return [...byId.values()]
}
