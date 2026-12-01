/**
 * Long-term funds — the shapes; the arithmetic is `@/domain/funds.ts`.
 *
 * - A fund is a holding (D-389): these are views of `holding`, `holding_reading` and `reading_deposit` rows.
 * - A deposit is never a gain: a return needs a snapshot pair *and* the contributions between (D-066).
 * - A fee is basis points, never a decimal: 0.5% is `50` (D-003, D-056).
 * - The fund-to-deduction link lives on `DeductionType.linkedFundId` only (D-389, D-037).
 * - Contributions are derived; only `FundBalanceSnapshot.depositGapAcknowledged` is stored about them.
 */

import type { Money } from '@/core/money.ts'
import type { LocalDate, YearMonth } from '@/core/time.ts'

export const FUND_TYPES = [
  'PENSION',
  'STUDY_FUND',
  'PROVIDENT',
  'MANAGERS_INSURANCE',
  'PROVIDENT_FOR_INVESTMENT',
] as const

export type FundType = (typeof FUND_TYPES)[number]

/**
 * `DORMANT`: a fund from an old job that takes no deposits but still charges fees; it tells
 * the reconciliation that nothing arriving is correct rather than a missing deposit.
 */
export const FUND_STATUSES = ['ACTIVE', 'DORMANT', 'CLOSED'] as const

export type FundStatus = (typeof FUND_STATUSES)[number]

/**
 * The two management fees, in basis points. Apart from `FundAccount` because the projection
 * compares the fee paid with the fee that could be negotiated, and neither is a fund.
 */
export interface FundFees {
  /** דמי ניהול מהצבירה, annual, in basis points of the balance. 50 is 0.5%. */
  readonly onAccumulationBasisPoints: number | undefined
  /** דמי ניהול מהפקדה, in basis points of each contribution. 600 is 6%. */
  readonly onDepositBasisPoints: number | undefined
}

/** One fund account. `firstDepositDate` is what the study-fund liquidity date counts from. */
export interface FundAccount {
  readonly id: string
  readonly name: string
  readonly fundType: FundType
  readonly institutionId: string | undefined
  readonly policyNumber: string | undefined
  readonly investmentTrack: string | undefined
  readonly status: FundStatus
  /** Which job it belongs to. Dormant funds from old jobs are the common case. */
  readonly employerName: string | undefined
  readonly openedDate: LocalDate | undefined
  readonly firstDepositDate: LocalDate | undefined
  readonly fees: FundFees
  /** Fee agreements expire and silently revert to the default. */
  readonly feeNegotiatedUntil: LocalDate | undefined
  /** A yearly return the provider agreed to, in basis points. Not an assumption: it is shown apart from one. */
  readonly agreedReturnBasisPoints?: number | undefined
  readonly beneficiaries: string | undefined
  readonly notes: string | undefined
  readonly isArchived: boolean
}

/**
 * A point-in-time reading, transcribed from a fund report — the deliberate exception to
 * "balances are always derived", since the app never sees the fund's own ledger.
 *
 * `depositsSincePrevious` is the fund's claim since the snapshot before; on a fund's
 * earliest snapshot it covers no window this document can see, so nothing reads it there.
 */
export interface FundBalanceSnapshot {
  readonly id: string
  readonly fundAccountId: string
  readonly asOfDate: LocalDate
  readonly totalBalance: Money
  /** Different tax and withdrawal rules; reports usually break these out. */
  readonly employeeComponent: Money | undefined
  readonly employerComponent: Money | undefined
  readonly severanceComponent: Money | undefined
  /** What the fund says it received. Compared against the payslips. */
  readonly depositsSincePrevious: Money | undefined
  /** What the fund says it charged. The only way to see the fee actually paid. */
  readonly feesChargedSincePrevious: Money | undefined
  /** What the fund says it earned, as printed. Never what this app computes. */
  readonly returnSincePrevious: Money | undefined
  /**
   * The user chased the deposit gap ending at this snapshot and found it explained. Stored
   * because it is the one reconciliation fact that cannot be re-derived (D-061).
   */
  readonly depositGapAcknowledged: boolean
  readonly note: string | undefined
}

/**
 * One row of a fund report's deposit table: what the fund received per salary month (D-153).
 * `salaryMonth` is the fact no total implies; without it `reconcileDeposits` has to guess a lag.
 *
 * Transcribed, not derived: an absent amount means not printed, not zero, and a row with no
 * amount is never built. Duplicates across readings are kept — a quarterly is year-to-date
 * (D-152) — and `distinctDeposits` dedupes when anything aggregates.
 */
export interface FundDeposit {
  readonly id: string
  readonly fundAccountId: string
  /** The reading this row was transcribed from. A deposit is what a report said. */
  readonly snapshotId: string
  readonly employerName: string | undefined
  /** When the money reached the fund. */
  readonly depositDate: LocalDate | undefined
  /** The salary month it is **for**. The column this table exists for. */
  readonly salaryMonth: YearMonth | undefined
  readonly employee: Money | undefined
  readonly employer: Money | undefined
  readonly severance: Money | undefined
  /** The row's own total column, where it has one. Never a computed sum. */
  readonly total: Money | undefined
  /** The salary the deposit was computed on, where the table prints it. */
  readonly salary: Money | undefined
  readonly note: string | undefined
}

/**
 * What one payslip says should reach one fund — derived from `PaycheckLine` ×
 * `DeductionType.linkedFundId` every time, never stored. Three components because their tax
 * and withdrawal rules differ (D-066).
 */
export interface ExpectedContribution {
  readonly fundAccountId: string
  readonly paycheckId: string
  /** The salary month, which is what the lag is applied to. */
  readonly period: YearMonth
  readonly employee: Money
  readonly employer: Money
  readonly severance: Money
  readonly total: Money
  /**
   * The pensionable base the slip computed these on — `PaycheckLine`'s `basisAmount`, never
   * the gross, which is routinely larger (D-169). Absent when the slip prints none or the lines
   * feeding one fund disagree: a partial answer would be a false gap.
   */
  readonly salaryBasis: Money | undefined
}

/**
 * Regulatory caps and typical negotiated fees for one fund type — shipped in
 * `@/data/reference/fundFeeReference.ts`, overridable in the document (D-046). Functions are
 * given these rather than looking them up. `asOf` travels with the number because a stale cap
 * shown as current is worse than none.
 */
export interface FeeReference {
  readonly fundType: FundType
  readonly capOnAccumulationBasisPoints: number
  readonly capOnDepositBasisPoints: number
  readonly typicalOnAccumulationBasisPoints: number
  readonly typicalOnDepositBasisPoints: number
  readonly asOf: LocalDate
  readonly source: string
}

/**
 * How well a fund report checked itself. `unchecked` is not a soft `failed`: no equation could
 * run because the page lacks the figures — the ordinary case for an annual statement. A
 * verifier proves what it checks and nothing else (D-138, D-153).
 */
export type FundReportProof = 'proved' | 'failed' | 'unchecked'

/**
 * What a fund report says about the account, as read. Absent means the report did not print
 * it, not zero.
 */
export interface FundReportAccountFacts {
  /** דמי ניהול מהפקדה, as basis points. 1.00% is 100. */
  readonly feeOnDepositBasisPoints?: number
  /** דמי ניהול מהצבירה / מחיסכון. */
  readonly feeOnAccumulationBasisPoints?: number
  readonly investmentTrack?: string
  readonly employerName?: string
}

/** A deposit row as read off a report; it becomes a row only when its reading is saved. */
export type ReadDeposit = Omit<FundDeposit, 'id' | 'fundAccountId' | 'snapshotId'>

/**
 * What a fund report says, as read — shown on a confirm surface and turned into a draft by
 * `snapshotFromReport`; nothing here is written. Every figure absent means not printed, not zero.
 */
export interface FundReportReading {
  readonly closingBalance?: Money
  readonly openingBalance?: Money
  readonly deposits?: Money
  readonly fees?: Money
  readonly yield?: Money
  readonly asOfDate?: LocalDate
  /** Where the period begins. A report that is year-to-date says so here. */
  readonly periodStart?: LocalDate
  readonly employeeComponent?: Money
  readonly employerComponent?: Money
  readonly severanceComponent?: Money
  /** The monthly pension the report projects, where it projects one. */
  readonly expectedPension?: Money
  /**
   * Other charges (insurance beside the fee) as magnitudes, and adjustments either way; the
   * equation is off by their sum without them (D-152).
   */
  readonly charges: readonly Money[]
  readonly adjustments: readonly Money[]
  /** The deposit table, where printed (D-153). Empty never means the fund received nothing. */
  readonly depositRows: readonly ReadDeposit[]
  /** About the account rather than the period — written to the fund, not the snapshot. */
  readonly account: FundReportAccountFacts
  /** Which line of the document each field was read off, by field name (D-168). */
  readonly lines: Readonly<Record<string, number>>
  /** Fields the template named that this document could not answer. */
  readonly unresolved: readonly { readonly field: string; readonly reason: string }[]
  /** A figure taken from the line next door — a boxed total (D-143). */
  readonly borrowed: readonly {
    readonly field: string
    readonly named: number
    readonly used: number
  }[]
  /** opening + deposits + yield − fees − closing, when all five are printed. */
  readonly periodDelta?: Money
  /** employee + employer + severance − closing, when all four are printed. */
  readonly componentDelta?: Money
  /**
   * The deposit rows summed minus the deposits figure. Proves the amounts only — the salary
   * month and payer are checked by no arithmetic (D-138, D-153).
   */
  readonly depositTableDelta?: Money
  /**
   * How far out the period equation may be when the report rounds to the shekel (D-152);
   * zero for a report that prints agorot.
   */
  readonly tolerance?: Money
  readonly proof: FundReportProof
}
