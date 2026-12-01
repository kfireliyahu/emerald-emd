/**
 * Fixed monthly expenses — the shapes; the math is `@/domain/fixedExpenses.ts`.
 *
 * - A candidate is not a fixed expense: regenerated on demand, never stored, so it has no `id`.
 * - `matchKind` decides whether an amount is subtracted at all: a `PAYCHECK_DEDUCTION`
 *   is already out of net (D-053).
 */

import type { CurrencyCode, Money } from '@/core/money.ts'
import type { LocalDate, YearMonth } from '@/core/time.ts'

/**
 * How future occurrences of a fixed expense are recognized.
 *
 * `MANUAL_ONLY` is a real answer, not a fallback: an annual insurance premium
 * the app has never seen a charge for is still a number the user plans against.
 */
export const FIXED_EXPENSE_MATCH_KINDS = [
  'MERCHANT_PATTERN',
  'CATEGORY',
  /** Already removed from net by the payslip. Never subtracted from net again. */
  'PAYCHECK_DEDUCTION',
  'MANUAL_ONLY',
] as const

export type FixedExpenseMatchKind = (typeof FIXED_EXPENSE_MATCH_KINDS)[number]

export const CADENCES = ['MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'YEARLY', 'IRREGULAR'] as const

export type Cadence = (typeof CADENCES)[number]

/**
 * How many months one cycle spans — what amortization divides by. `IRREGULAR` is 1:
 * planned at its last figure every month, the one assumption that cannot under-provide.
 */
export const CYCLE_MONTHS: Readonly<Record<Cadence, number>> = {
  MONTHLY: 1,
  BIMONTHLY: 2,
  QUARTERLY: 3,
  YEARLY: 12,
  IRREGULAR: 1,
}

/** Rent does not move; electricity does. Drives whether a change is an alert. */
export const AMOUNT_VARIABILITIES = ['FIXED', 'VARIABLE'] as const

export type AmountVariability = (typeof AMOUNT_VARIABILITIES)[number]

export const FIXED_EXPENSE_SOURCES = [
  'USER_DEFINED',
  /** Found in the statements and confirmed; one not yet answered is worked out on read (`billCandidates`). */
  'DETECTED_CONFIRMED',
] as const

export type FixedExpenseSource = (typeof FIXED_EXPENSE_SOURCES)[number]

const CONFIDENCE_LEVELS = ['HIGH', 'MEDIUM', 'LOW'] as const

export type Confidence = (typeof CONFIDENCE_LEVELS)[number]

/**
 * A recurring bill the user has committed to. `startedAt` is also the cadence
 * anchor: a non-monthly charge's months are counted in whole cycles from it.
 */
export interface FixedExpense {
  readonly id: string
  readonly name: string
  readonly categoryId: string | undefined
  readonly matchKind: FixedExpenseMatchKind
  /** The merchant pattern, category id or deduction type id `matchKind` names. */
  readonly matchRef: string | undefined
  /** The whole charge, not the monthly share. A yearly premium holds the year's figure. */
  readonly expectedAmount: Money
  readonly amountVariability: AmountVariability
  readonly cadence: Cadence
  readonly dayOfMonthHint: number | undefined
  /** Fixed and necessary are different axes: a gym is fixed and cuttable; rent is neither. */
  readonly isDiscretionary: boolean
  readonly source: FixedExpenseSource
  readonly isActive: boolean
  /** Also the cadence anchor. See above. */
  readonly startedAt: LocalDate | undefined
  /** A cancelled subscription stops appearing in projections from here. */
  readonly endedAt: LocalDate | undefined
}

/** One month of a candidate's history — a month, not a charge — what the sparkline draws. */
export interface CandidateMonth {
  readonly period: YearMonth
  /** A magnitude. Outflows are stored signed and compared unsigned here. */
  readonly amount: Money
  /** How many charges made it up. More than one is not disqualifying. */
  readonly charges: number
}

/** Detector output awaiting an answer. Never stored — regenerated on every ask, so no id. */
export interface FixedExpenseCandidate {
  readonly merchantNormalized: string
  /** The spelling most of its rows use, for showing a name the user recognizes. */
  readonly merchantRaw: string
  readonly currency: CurrencyCode
  /** Oldest first. `occurrences` is its length: distinct months, not charges. */
  readonly months: readonly CandidateMonth[]
  readonly occurrences: number
  /** The median monthly figure — what confirming this would propose. */
  readonly medianAmount: Money
  readonly amountVariability: AmountVariability
  /** Coefficient of variation of the monthly figures, in basis points. */
  readonly amountSpreadBasisPoints: number
  /** Widest gap between days-of-month, wraparound handled. Lower is more regular. */
  readonly dayOfMonthSpread: number
  readonly dayOfMonthHint: number
  readonly suggestedCadence: Cadence
  readonly confidence: Confidence
  readonly lastSeen: LocalDate
  /** The category most of its rows are already in, when they are in one. */
  readonly categoryId: string | undefined
}

/**
 * One charge, as `detectFixedExpenses` reads it, with the date basis already
 * resolved (charge date falling back to transaction date, D-006).
 */
export interface ExpenseObservation {
  readonly merchantNormalized: string
  readonly merchantRaw: string
  readonly date: LocalDate
  /**
   * The day the shop charged it, when that is not `date` — a card line, whose
   * `date` is the statement's charge date. A card charges every line
   * on one day, so the day of the month a bill keeps is read from here; the
   * month it counts in is still `date`'s.
   */
  readonly transactionDate?: LocalDate | undefined
  /** Signed as stored: outflow negative (D-004). Inflows are not candidates. */
  readonly amount: Money
  readonly categoryId: string | undefined
}

/**
 * What one fixed expense does to one plan (D-319): off net before the split, one
 * share of the split, or left out — chosen per plan and per expense. A bill taken
 * from the payslip is outside the choice (D-053).
 */
export const FIXED_ROLES = ['NET', 'SPLIT', 'IGNORE'] as const

export type FixedRole = (typeof FIXED_ROLES)[number]
