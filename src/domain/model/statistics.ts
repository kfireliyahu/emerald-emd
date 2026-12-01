/**
 * Statistics — the shapes (docs/packs/ledger/f10-statistics-and-reports.md, with
 * every definition from docs/packs/ledger/05). The arithmetic is `@/domain/statistics.ts`.
 *
 * - Nothing here sums a ledger: SQL groups per month, these carry the result.
 * - Zero and unknown differ: a year is twelve `MonthSummary | undefined` slots.
 * - `isComplete` travels with every month, and no average takes a partial one.
 * - A comparison that cannot be made is a `NO_BASIS` variant, never a zero delta.
 */

import type { Money } from '@/core/money.ts'
import type { LocalDate, YearMonth } from '@/core/time.ts'
import type { Cadence } from '@/domain/model/fixed.ts'

/**
 * One month as SQL grouped it — the only thing this domain reads spending from.
 *
 * The two halves of "saved" arrive separately: since D-077 a payslip line linked
 * to a goal produces both a payroll saving line and a `FROM_PAYCHECK_DEDUCTION`
 * deposit, so a caller summing them would count it twice.
 */
export interface MonthObservation {
  readonly period: YearMonth
  /**
   * `|Σ outflows|` on the configured date basis, without transfers, rows excluded
   * from statistics, or money `moved`. A magnitude: spending is positive.
   */
  readonly outflow: Money
  /** `Σ inflows` that are not the salary deposit `payrollNet` already counts (D-078). */
  readonly inflow: Money
  /** `Σ paycheck net` for the period. Zero when no slip was entered. */
  readonly payrollNet: Money
  /**
   * Money put aside inside the payslip — pension, study fund, severance. The
   * employee side only: the employer's share never arrived as income (D-048), and
   * adding it would put savings rates above 100%.
   */
  readonly payrollSaved: Money
  /**
   * Money put aside outside it. Excludes `FROM_PAYCHECK_DEDUCTION` deposits
   * (`payrollSaved` counts them), opening balances and market growth (D-081).
   */
  readonly deposited: Money
  /**
   * Money moved to something the person owns, net (D-309): left out of `outflow`
   * and `inflow` and saved instead, whatever the category says. Negative when
   * more came back out than went in.
   */
  readonly moved: Money
  readonly transactionCount: number
  /**
   * False while the month is unfinished: the calendar has not left it, or a card
   * statement covering it has not been read (D-607). Every average excludes it.
   */
  readonly isComplete: boolean
}

/** What a month came to — docs/packs/ledger/05's four definitions. `saved` is beside `balance`, never subtracted from it. */
export interface MonthSummary {
  readonly period: YearMonth
  /** `payrollNet + inflow`. */
  readonly income: Money
  /** `outflow`. A magnitude. */
  readonly expenses: Money
  /** `income − expenses`. Negative is a real answer, never clamped. */
  readonly balance: Money
  /**
   * What was put aside from this month's money (D-607): `moved`, but never more
   * than the month left over — the rest is `fromEarlierSavings`. The slip's
   * saving lines are not in it (`offPaycheck`): they never came in.
   */
  readonly saved: Money
  /** `saved ÷ income`, so never above 100%. Undefined when nothing came in — not a zero rate. */
  readonly savingsRateBasisPoints: number | undefined
  /** The observation's `deposited + moved`, net. Negative when more came back out than went in. */
  readonly moved: Money
  /** The part of `moved` above what the month left over: it came from earlier savings, not this month's money. */
  readonly fromEarlierSavings: Money
  /** The slip's saving lines, the employee's part: a line of its own beside saved, never in it (D-607). */
  readonly offPaycheck: Money
  readonly transactionCount: number
  readonly isComplete: boolean
}

/**
 * One comparison, or the reason there is not one — "0% versus last year" and
 * "there is no last year" are opposite claims.
 *
 * `basisPoints` is the change relative to the basis (+2,500 is a quarter more);
 * undefined when the basis is zero, so the screen says "₪0 → ₪1,240" instead.
 */
export type Comparison =
  | { readonly kind: 'NO_BASIS'; readonly reason: ComparisonGap }
  | {
      readonly kind: 'DELTA'
      readonly basis: Money
      readonly current: Money
      readonly difference: Money
      readonly basisPoints: number | undefined
    }

export type ComparisonGap =
  /** The month it would compare against is not in the document. */
  | 'NO_SUCH_MONTH'
  /** Fewer than `AVERAGE_MONTHS` complete months to average, so no average. */
  | 'NOT_ENOUGH_MONTHS'
  /** The month being compared is still running; it is not comparable yet. */
  | 'MONTH_IN_PROGRESS'

/** One category's month, as SQL grouped it. */
export interface CategoryObservation {
  /** Undefined is the uncategorized bucket, which is always shown (docs/packs/ledger/f10). */
  readonly categoryId: string | undefined
  /** Its parent, for the rollup. Undefined on a top-level category. */
  readonly parentId: string | undefined
  readonly name: string
  /** `|Σ outflows|` in this category this month. A magnitude. */
  readonly outflow: Money
  readonly transactionCount: number
}

/**
 * One line of the category breakdown. `shareBasisPoints` is of the month's whole
 * spending; the lines add to 10,000 only give or take rounding, so the screen
 * never reconstructs an amount from a percentage.
 */
export interface CategoryLine {
  readonly categoryId: string | undefined
  readonly name: string
  readonly outflow: Money
  readonly transactionCount: number
  readonly shareBasisPoints: number | undefined
  /** Against this category's own three-month average. `NO_BASIS` when new. */
  readonly comparison: Comparison
  /** Present only on a rolled-up parent, in the same order. */
  readonly children: readonly CategoryLine[]
}

/** One day of a month's running spend — docs/packs/ledger/f10's cumulative curve. */
export interface CumulativePoint {
  readonly day: number
  /** Spending from the first of the month to the end of this day. */
  readonly runningTotal: Money
}

/**
 * The cumulative curve, its ghost, and where the month is heading. The
 * projection is a neutral figure on this chart only, never a verdict.
 */
export interface CumulativeCurve {
  readonly period: YearMonth
  readonly points: readonly CumulativePoint[]
  /** The previous month's curve, for the ghost. Empty when there is none. */
  readonly previous: readonly CumulativePoint[]
  readonly daysInMonth: number
  /** How far through the month the data goes. Equals `daysInMonth` when done. */
  readonly daysElapsed: number
  /** At this rate, the month's total. Undefined once the month is complete. */
  readonly projectedTotal: Money | undefined
}

/** One day's spending, as SQL grouped it. */
export interface DayObservation {
  readonly date: LocalDate
  /** `|Σ outflows|` that day. A magnitude. */
  readonly outflow: Money
}

/**
 * A year: always twelve slots, January first, a month nobody imported
 * `undefined`. Every total is a sum of the same slots the table prints.
 */
export interface YearOverview {
  readonly year: number
  readonly months: readonly (MonthSummary | undefined)[]
  readonly income: Money
  readonly expenses: Money
  readonly balance: Money
  readonly saved: Money
  readonly savingsRateBasisPoints: number | undefined
  /** The months' `moved`, `fromEarlierSavings` and `offPaycheck`, summed like the rest. */
  readonly moved: Money
  readonly fromEarlierSavings: Money
  readonly offPaycheck: Money
  /** How many of the twelve carry data, and how many of those are finished. */
  readonly monthsWithData: number
  readonly completeMonths: number
  /** Averages over the complete months only. Undefined when there are none. */
  readonly averageIncome: Money | undefined
  readonly averageExpenses: Money | undefined
  /** By balance, among complete months. */
  readonly bestMonth: MonthSummary | undefined
  readonly worstMonth: MonthSummary | undefined
}

// --- Income detail ----------------------------------------------------------

/**
 * Where one line of a month's income came from: an entered slip, or a positive
 * ledger row. The salary is never read from the bank statement — that would be
 * a second definition of `MonthSummary.income` (D-078).
 */
type IncomeSourceKind = 'PAYSLIP' | 'LEDGER'

/**
 * One thing that brought money in, before the shares are worked out. A ledger
 * line is one **merchant**, not one row: four refunds from one landlord are one
 * source of income.
 */
export interface IncomeObservation {
  readonly kind: IncomeSourceKind
  /** The payslip's employer, or the merchant the money came from. */
  readonly name: string
  readonly amount: Money
  /** The payslip's id, or the normalized merchant — what the line drills on. */
  readonly ref: string
  /** What the rows are filed under, when they agree. Absent on a payslip. */
  readonly categoryName: string | undefined
  /** How many rows made it up. One, for a payslip. */
  readonly count: number
  /** The latest date it arrived on. */
  readonly date: LocalDate
  /**
   * What the bank says about this salary (D-317): on a slip, whether the deposit
   * that paid it agrees; on a ledger line, that the deposit has no slip. Absent
   * on any other income.
   */
  readonly salary?: SalaryBank | undefined
}

/**
 * The slip against its deposit: the slip is the figure, the deposit the proof (D-317).
 *
 * - `AGREES` / `DIFFERS` carry the deposit, which may land the month after the slip's.
 * - `NO_DEPOSIT`: paid in a month the statements cover, and nothing arrived.
 * - `UNCHECKED`: paid in a month they do not cover, so nothing was looked for.
 * - `NO_SLIP`: a deposit filed as salary that no slip accounts for.
 */
export type SalaryBank =
  | { readonly kind: 'AGREES'; readonly landed: Money; readonly landedOn: LocalDate; readonly count: number }
  | {
      readonly kind: 'DIFFERS'
      readonly landed: Money
      readonly landedOn: LocalDate
      readonly count: number
      /** Landed minus the slip's net. Positive means more arrived than the slip says. */
      readonly difference: Money
    }
  | { readonly kind: 'NO_DEPOSIT' }
  | { readonly kind: 'UNCHECKED' }
  | { readonly kind: 'NO_SLIP' }

/** One line of the income detail, with its share of what came in. */
export interface IncomeLine extends IncomeObservation {
  readonly shareBasisPoints: number | undefined
}

/**
 * docs/packs/ledger/f10's income detail — paychecks plus non-salary inflows.
 * `total` is `MonthSummary.income` rebuilt from its parts. A salary is one line
 * (D-317): its deposit is said on the slip, never a second line or in `total`.
 */
export interface IncomeDetail {
  readonly period: YearMonth
  /** `Σ payslip net`. */
  readonly payroll: Money
  /** `Σ inflow rows`. */
  readonly other: Money
  /** `payroll + other`. Equals `MonthSummary.income`. */
  readonly total: Money
  /** Biggest first, payslips and ledger rows in one list. */
  readonly lines: readonly IncomeLine[]
  readonly payrollShareBasisPoints: number | undefined
  /** How many salaries disagree with the bank, never arrived, or arrived with no slip. */
  readonly problems: number
}

// --- Fixed versus variable --------------------------------------------------

/**
 * What became of one fixed expense this month. The four non-`CHARGED` answers
 * are all "no figure" for different reasons; collapsing them would let a payroll
 * deduction rejoin a total compared against income (`fixedExpenseBasis`' rule).
 */
export type FixedLineStatus =
  /** Charges in this month's ledger. The only status counted in `fixed`. */
  | 'CHARGED'
  /** Live, ledger-matched, due this month, and nothing matched it. */
  | 'NOT_CHARGED'
  /** Not one of its months — `isChargeMonth` says so; a bimonthly bill is not missing in its off month. */
  | 'NOT_DUE'
  /** A payroll deduction: real money, already out of net, never in `fixed`. */
  | 'OUT_OF_NET'
  /** `MANUAL_ONLY`: nothing in the ledger can answer what it cost. */
  | 'NOT_TRACKED'

/** One month's charges for one fixed expense, as SQL grouped them. */
export interface FixedMatch {
  readonly expenseId: string
  readonly outflow: Money
  readonly transactionCount: number
}

export interface FixedLine {
  readonly expenseId: string
  readonly name: string
  readonly status: FixedLineStatus
  /** What the ledger holds for it. Zero on every status but `CHARGED`. */
  readonly outflow: Money
  readonly transactionCount: number
  /** Its declared monthly share — the figure for the ones the ledger cannot answer. */
  readonly monthlyShare: Money
  /** Which months are its months, for a line that has to say why it is empty. */
  readonly cadence: Cadence
  /** Of the month's whole spending. Undefined when nothing was spent. */
  readonly shareBasisPoints: number | undefined
  /** Fixed and cuttable are different axes (docs/packs/ledger/08 B1). */
  readonly isDiscretionary: boolean
  /**
   * What the ledger is filtered by to show this line's charges, so it drills like
   * every other figure. Absent on the two statuses with no ledger rows behind them.
   */
  readonly on: 'MERCHANT' | 'CATEGORY' | undefined
  readonly matchRef: string | undefined
}

/**
 * docs/packs/ledger/f10's fixed-versus-variable split of what was actually charged,
 * not of what was declared: `fixed + variable` is `MonthSummary.expenses` by
 * construction. A payroll deduction is on neither side — it is an `OUT_OF_NET`
 * line carrying its declared share (docs/packs/ledger/f09).
 */
export interface SpendingSplit {
  readonly period: YearMonth
  /** Charges an active, ledger-matched fixed expense claims. */
  readonly fixed: Money
  /** Everything else that went out. */
  readonly variable: Money
  /** `fixed + variable`. Equals `MonthSummary.expenses`. */
  readonly expenses: Money
  /** The part of `fixed` the user marked cuttable. */
  readonly discretionary: Money
  /** `fixed ÷ expenses`. Undefined when nothing was spent. */
  readonly fixedShareBasisPoints: number | undefined
  /** `variable ÷ expenses`. Its own division, not ten thousand minus the other. */
  readonly variableShareBasisPoints: number | undefined
  /**
   * `fixed ÷ income` — the month's income in the headline above, not take-home,
   * which the fixed expenses screen uses. Undefined when nothing came in.
   */
  readonly fixedShareOfIncomeBasisPoints: number | undefined
  /** Every live fixed expense, charged or not. Biggest charge first. */
  readonly lines: readonly FixedLine[]
}
