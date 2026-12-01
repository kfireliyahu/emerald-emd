/**
 * Pension and hishtalmut math — expected contributions, deposit reconciliation, fees and returns.
 *
 * - A deposit is never a gain: `periodReturn` demands a `ContributionBasis`, and "nobody knows"
 *   yields no figure rather than a balance delta (D-066).
 * - "Not enough data" is a variant, never an `undefined` or a zero.
 * - A rate is not money: integer basis points, and only `applyBasisPoints` touches an amount (D-003).
 * - The employer pays late: comparisons shift salary months by a lag and compare cumulative totals.
 */

import { add, money, subtract, sum, zero, type CurrencyCode, type Money } from '@/core/money.ts'
import { applyBasisPoints, ratioOfBasisPoints } from '@/core/percent.ts'
import {
  addMonths,
  compareDates,
  compareYearMonths,
  daysInMonth,
  localDate,
  monthsBetween,
  parseYearMonth,
  toISODate,
  toYearMonthString,
  yearMonthOf,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import type {
  ExpectedContribution,
  FeeReference,
  FundAccount,
  FundBalanceSnapshot,
  FundDeposit,
  FundFees,
  FundStatus,
} from '@/domain/model/funds.ts'
import type { DeductionType, PaycheckWithLines } from '@/domain/model/paycheck.ts'
import { projectBalance } from '@/domain/projection.ts'

// --- Integer helpers --------------------------------------------------------

/** Oldest first. The order every window below is read in. */
export function sortSnapshots(
  snapshots: readonly FundBalanceSnapshot[],
): readonly FundBalanceSnapshot[] {
  return [...snapshots].sort((a, b) => compareDates(a.asOfDate, b.asOfDate))
}

/** The same calendar day some years later, clamping 29 February to the 28th. */
function addYears(date: LocalDate, years: number): LocalDate {
  const year = date.year + years
  return localDate(year, date.month, Math.min(date.day, daysInMonth(year, date.month)))
}

// --- Expected contributions -------------------------------------------------

/**
 * What the payslips say should have reached each fund, through `DeductionType.linkedFundId`.
 * Severance is taken from a `SEVERANCE` line whichever column it was typed into (D-066). One
 * record per fund per payslip, so a second job or a 13th salary stays its own fact.
 */
export function expectedContributions(
  entries: readonly PaycheckWithLines[],
  types: readonly DeductionType[],
): readonly ExpectedContribution[] {
  const byId = new Map(types.map((type) => [type.id, type]))
  const contributions: ExpectedContribution[] = []

  for (const entry of entries) {
    const currency = entry.paycheck.gross.currency
    const perFund = new Map<
      string,
      { employee: number; employer: number; severance: number; bases: Set<number> }
    >()

    for (const line of entry.lines) {
      const type = byId.get(line.deductionTypeId)
      const fundId = type?.linkedFundId
      if (type === undefined || fundId === undefined) continue

      const running = perFund.get(fundId) ?? {
        employee: 0,
        employer: 0,
        severance: 0,
        bases: new Set<number>(),
      }
      const employer = line.employerAmount?.minor ?? 0
      // Collected, not summed: pension and severance lines are two shares of one base. If they
      // disagree, no base is picked (D-169).
      if (line.basisAmount !== undefined) running.bases.add(line.basisAmount.minor)

      if (type.kind === 'SEVERANCE') {
        running.severance += line.employeeAmount.minor + employer
      } else {
        running.employee += line.employeeAmount.minor
        running.employer += employer
      }

      perFund.set(fundId, running)
    }

    for (const [fundAccountId, amounts] of perFund) {
      const [base] = [...amounts.bases]
      contributions.push({
        fundAccountId,
        paycheckId: entry.paycheck.id,
        period: entry.paycheck.period,
        employee: money(amounts.employee, currency),
        employer: money(amounts.employer, currency),
        severance: money(amounts.severance, currency),
        total: money(amounts.employee + amounts.employer + amounts.severance, currency),
        salaryBasis:
          amounts.bases.size === 1 && base !== undefined ? money(base, currency) : undefined,
      })
    }
  }

  return contributions.sort(
    (a, b) =>
      compareYearMonths(a.period, b.period) ||
      a.fundAccountId.localeCompare(b.fundAccountId) ||
      a.paycheckId.localeCompare(b.paycheckId),
  )
}

/**
 * The components and total over a range of salary months, inclusive. `paycheckCount` comes back
 * because no payslips (never shown) and zero shekels (nothing deducted) are different answers.
 */
export interface ContributionTotal {
  readonly employee: Money
  readonly employer: Money
  readonly severance: Money
  readonly total: Money
  readonly paycheckCount: number
  readonly periodCount: number
}

export function contributionsBetween(
  contributions: readonly ExpectedContribution[],
  from: YearMonth,
  to: YearMonth,
  currency: CurrencyCode,
): ContributionTotal {
  const inRange = contributions.filter(
    (contribution) =>
      compareYearMonths(contribution.period, from) >= 0 &&
      compareYearMonths(contribution.period, to) <= 0,
  )

  return {
    employee: sum(inRange.map((one) => one.employee), currency),
    employer: sum(inRange.map((one) => one.employer), currency),
    severance: sum(inRange.map((one) => one.severance), currency),
    total: sum(inRange.map((one) => one.total), currency),
    paycheckCount: new Set(inRange.map((one) => one.paycheckId)).size,
    periodCount: new Set(inRange.map((one) => toYearMonthString(one.period))).size,
  }
}

/** How far back the contribution rate looks. A year, so a 13th salary is in it. */
const CONTRIBUTION_RATE_WINDOW_MONTHS = 12

/** What a year of contributions currently comes to, with what it was read off. */
export interface ContributionRate {
  /** Scaled to a year from the months that actually have payslips. */
  readonly annual: Money
  readonly from: YearMonth
  readonly to: YearMonth
  /** Months with at least one payslip. The scaling denominator, so it is shown. */
  readonly monthsCounted: number
  readonly paycheckCount: number
}

/**
 * The recent contribution rate, annualized from the last twelve salary months (so a 13th salary
 * counts). Scaled by months that carry a payslip, not the calendar span: a month with no slip
 * was not shown, not unpaid.
 */
export function recentContributionRate(
  contributions: readonly ExpectedContribution[],
  currency: CurrencyCode,
): ContributionRate | undefined {
  if (contributions.length === 0) return undefined

  const to = contributions.reduce(
    (newest, one) => (compareYearMonths(one.period, newest) > 0 ? one.period : newest),
    contributions[0]?.period ?? yearMonthOf(localDate(1970, 1, 1)),
  )
  const from = addMonths(to, -(CONTRIBUTION_RATE_WINDOW_MONTHS - 1))
  const window = contributionsBetween(contributions, from, to, currency)
  if (window.periodCount === 0) return undefined

  return {
    annual: money(
      Math.round((window.total.minor * 12) / window.periodCount),
      window.total.currency,
    ),
    from,
    to,
    monthsCounted: window.periodCount,
    paycheckCount: window.paycheckCount,
  }
}

// --- The deposit table, month by month (D-153) ------------------------------

/**
 * What identifies one deposit, so the same one restated by a year-to-date quarterly is one
 * (D-152): salary month, payer, arrival date and amount. A correction differs in date or amount,
 * so it survives as the second deposit it is.
 */
export function depositKey(deposit: FundDeposit): string {
  return [
    deposit.salaryMonth === undefined ? '' : toYearMonthString(deposit.salaryMonth),
    deposit.employerName ?? '',
    deposit.depositDate === undefined ? '' : toISODate(deposit.depositDate),
    String(fundDepositTotal(deposit).minor),
  ].join('|')
}

/**
 * One row per distinct deposit, keeping the first statement — the report closest to it in time.
 * "First" is the caller's order, which `listFundDeposits` makes the reports' own dates (D-164).
 */
export function distinctDeposits(deposits: readonly FundDeposit[]): readonly FundDeposit[] {
  const seen = new Set<string>()
  const kept: FundDeposit[] = []
  for (const deposit of deposits) {
    const key = depositKey(deposit)
    if (seen.has(key)) continue
    seen.add(key)
    kept.push(deposit)
  }
  return kept
}

/** What one stored deposit came to: its own total where it has one, else its parts. */
export function fundDepositTotal(deposit: FundDeposit, currency?: CurrencyCode): Money {
  if (deposit.total !== undefined) return deposit.total
  const unit =
    currency ??
    deposit.employee?.currency ??
    deposit.employer?.currency ??
    deposit.severance?.currency ??
    'ILS'
  return [deposit.employee, deposit.employer, deposit.severance].reduce<Money>(
    (total, part) => (part === undefined ? total : add(total, part)),
    zero(unit),
  )
}

/** The three kinds of money in a deposit, which the tax and withdrawal rules tell apart. */
type DepositPart = 'employee' | 'employer' | 'severance'

/**
 * One salary month: what the payslips promised, what the fund says arrived, and how late.
 * `NO_PAYSLIP` (no slip shown) and `NOT_REPORTED` (the gap this exists to find) stay apart.
 */
export interface MonthlyDeposit {
  readonly period: YearMonth
  readonly expected: Money | undefined
  readonly received: Money | undefined
  /** Expected minus received. **Positive means money is missing.** */
  readonly gap: Money | undefined
  readonly status: 'MATCHED' | 'MISSING' | 'EXCEEDS' | 'NO_PAYSLIP' | 'NOT_REPORTED'
  /**
   * Parts the payslips put in that the fund's rows show none of; the month is `MISSING` whatever
   * its total says (D-389). Empty when the rows print no parts at all.
   */
  readonly missingParts: readonly DepositPart[]
  /** The latest date any deposit for this month arrived on. */
  readonly arrivedOn: LocalDate | undefined
  /** Months from the salary month to arrival — measured, where `DEFAULT_DEPOSIT_LAG_MONTHS` guesses. */
  readonly lagMonths: number | undefined
  readonly employerNames: readonly string[]
  /**
   * The base the fund says it computed this month on (D-169); absent unless every contributing
   * row prints one, since a partial sum is a difference nobody claimed.
   */
  readonly fundSalary: Money | undefined
  /** The base the **payslips** print for the same month, on the same rule. */
  readonly slipSalary: Money | undefined
  /** Slip minus fund. **Positive means the fund used a smaller base than the slip printed.** */
  readonly salaryGap: Money | undefined
  /** `UNKNOWN` is the ordinary answer — most reports print no salary — and never `AGREES` (D-138). */
  readonly salaryStatus: 'AGREES' | 'DIFFERS' | 'UNKNOWN'
}

/**
 * The payslips against the fund's own deposit table, month by month: each row names its salary
 * month, so the lag is measured rather than guessed. A fund with no table still has
 * `reconcileDeposits`'s window comparison.
 */
export function depositsByMonth(input: {
  readonly deposits: readonly FundDeposit[]
  readonly contributions: readonly ExpectedContribution[]
  readonly currency: CurrencyCode
  readonly tolerance?: DepositTolerance
}): readonly MonthlyDeposit[] {
  const tolerance = input.tolerance ?? {
    basisPoints: DEFAULT_DEPOSIT_TOLERANCE_BASIS_POINTS,
    floorMinor: DEFAULT_DEPOSIT_TOLERANCE_FLOOR_MINOR,
  }

  const received = new Map<string, FundDeposit[]>()
  for (const deposit of distinctDeposits(input.deposits)) {
    // A deposit with no readable month counts towards the fund and towards no month.
    if (deposit.salaryMonth === undefined) continue
    const key = toYearMonthString(deposit.salaryMonth)
    const found = received.get(key)
    if (found === undefined) received.set(key, [deposit])
    else found.push(deposit)
  }

  const expected = new Map<string, ExpectedContribution[]>()
  for (const contribution of input.contributions) {
    const key = toYearMonthString(contribution.period)
    const found = expected.get(key)
    if (found === undefined) expected.set(key, [contribution])
    else found.push(contribution)
  }

  const months = [...new Set([...received.keys(), ...expected.keys()])].sort()

  const rows: MonthlyDeposit[] = []
  for (const key of months) {
    const period = parseYearMonth(key)
    if (period === undefined) continue

    const slips = expected.get(key) ?? []
    const paid = received.get(key) ?? []

    const promised =
      slips.length === 0 ? undefined : sum(slips.map((one) => one.total), input.currency)
    const arrived =
      paid.length === 0
        ? undefined
        : sum(paid.map((one) => fundDepositTotal(one, input.currency)), input.currency)

    const dates = paid
      .map((one) => one.depositDate)
      .filter((date): date is LocalDate => date !== undefined)
    const arrivedOn = dates.reduce<LocalDate | undefined>(
      (latest, date) => (latest === undefined || compareDates(date, latest) > 0 ? date : latest),
      undefined,
    )

    const fundSalary = totalOf(
      paid.map((one) => one.salary),
      input.currency,
    )
    const slipSalary = totalOf(
      slips.map((one) => one.salaryBasis),
      input.currency,
    )

    const missingParts = partsMissing(slips, paid)
    const status = monthStatus(promised, arrived, tolerance)

    rows.push({
      period,
      expected: promised,
      received: arrived,
      gap: promised === undefined || arrived === undefined ? undefined : subtract(promised, arrived),
      status: missingParts.length > 0 && arrived !== undefined ? 'MISSING' : status,
      missingParts,
      arrivedOn,
      lagMonths:
        arrivedOn === undefined ? undefined : monthsBetween(period, yearMonthOf(arrivedOn)),
      employerNames: [
        ...new Set(
          paid
            .map((one) => one.employerName)
            .filter((name): name is string => name !== undefined && name !== ''),
        ),
      ],
      fundSalary,
      slipSalary,
      salaryGap:
        fundSalary === undefined || slipSalary === undefined
          ? undefined
          : subtract(slipSalary, fundSalary),
      salaryStatus: salaryStatus(slipSalary, fundSalary),
    })
  }

  return rows
}

/**
 * The sum, or nothing if any part is missing. Unlike `fundDepositTotal`, these are bases: a
 * second employer with no salary column would otherwise read as an under-report.
 */
function totalOf(
  parts: readonly (Money | undefined)[],
  currency: CurrencyCode,
): Money | undefined {
  if (parts.length === 0 || parts.some((part) => part === undefined)) return undefined
  return sum(
    parts.filter((part): part is Money => part !== undefined),
    currency,
  )
}

/**
 * How far the two bases may sit apart and be the same figure: one shekel. Rounding, not
 * tolerance — a pension report rounds to the shekel (D-152) and a payslip prints agorot.
 */
const SALARY_ROUNDING_MINOR = 100

function salaryStatus(
  slip: Money | undefined,
  fund: Money | undefined,
): MonthlyDeposit['salaryStatus'] {
  if (slip === undefined || fund === undefined) return 'UNKNOWN'
  return Math.abs(subtract(slip, fund).minor) <= SALARY_ROUNDING_MINOR ? 'AGREES' : 'DIFFERS'
}

/** The parts the slips put in that the fund's rows show none of — only where the rows print parts. */
function partsMissing(slips: readonly ExpectedContribution[], paid: readonly FundDeposit[]): readonly DepositPart[] {
  const printsParts = paid.some((one) => one.employee !== undefined || one.employer !== undefined || one.severance !== undefined)
  if (slips.length === 0 || !printsParts) return []
  const parts: readonly DepositPart[] = ['employee', 'employer', 'severance']
  return parts.filter((part) => {
    const promised = slips.reduce((total, one) => total + one[part].minor, 0)
    const arrived = paid.reduce((total, one) => total + (one[part]?.minor ?? 0), 0)
    return promised > 0 && arrived === 0
  })
}

function monthStatus(
  expected: Money | undefined,
  received: Money | undefined,
  tolerance: DepositTolerance,
): MonthlyDeposit['status'] {
  if (expected === undefined) return 'NO_PAYSLIP'
  if (received === undefined) return 'NOT_REPORTED'

  const gap = subtract(expected, received)
  const band = Math.max(
    applyBasisPoints(Math.abs(expected.minor), tolerance.basisPoints),
    tolerance.floorMinor,
  )
  if (Math.abs(gap.minor) <= band) return 'MATCHED'
  return gap.minor > 0 ? 'MISSING' : 'EXCEEDS'
}

// --- Deposit reconciliation -------------------------------------------------

/** Months from a salary month to its deposit: January's deduction lands in February. Overridable. */
const DEFAULT_DEPOSIT_LAG_MONTHS = 1

/**
 * How far the fund's figure may sit from the payslips' before it is a gap: 2% of what was
 * expected or ₪25, whichever is larger — the floor keeps a small window's rounding quiet.
 */
const DEFAULT_DEPOSIT_TOLERANCE_BASIS_POINTS = 200
const DEFAULT_DEPOSIT_TOLERANCE_FLOOR_MINOR = 2_500

export interface DepositTolerance {
  readonly basisPoints: number
  readonly floorMinor: number
}

/**
 * Which stretch was compared, in both calendars: the deposit months the fund covers and the
 * salary months (shifted back by the lag) they were compared against. Both are shown.
 */
interface ReconciliationWindow {
  readonly openingSnapshotId: string
  readonly closingSnapshotId: string
  readonly from: LocalDate
  readonly to: LocalDate
  readonly depositFrom: YearMonth
  readonly depositTo: YearMonth
  readonly salaryFrom: YearMonth
  readonly salaryTo: YearMonth
  readonly lagMonths: number
  /** How many snapshots the reported total is the sum of. */
  readonly snapshotCount: number
}

export type DepositStatus =
  | 'WITHIN_TOLERANCE'
  | 'DEPOSITS_MISSING'
  | 'DEPOSITS_EXCEED_PAYSLIPS'
  | 'ACKNOWLEDGED'

/** "Did my employer actually deposit?" — the four ways of having no answer are each a variant. */
export type DepositReconciliation =
  | { readonly kind: 'NEEDS_TWO_POINTS'; readonly snapshotCount: number }
  | { readonly kind: 'NO_FUND_REPORT'; readonly snapshotCount: number }
  | { readonly kind: 'WINDOW_TOO_SHORT'; readonly from: LocalDate; readonly to: LocalDate }
  | {
      readonly kind: 'NO_PAYSLIP_DATA'
      readonly window: ReconciliationWindow
      readonly reported: Money
    }
  | {
      readonly kind: 'CHECKED'
      readonly status: DepositStatus
      readonly window: ReconciliationWindow
      readonly expected: ContributionTotal
      /** What the fund says it received over the window. */
      readonly reported: Money
      /** Expected minus reported. **Positive means money is missing.** */
      readonly gap: Money
      /** The band `gap` was judged against, as an amount, so the screen can say it. */
      readonly tolerance: Money
    }

interface DepositReconciliationInput {
  readonly status: FundStatus
  /** Every snapshot of one fund, in any order. */
  readonly snapshots: readonly FundBalanceSnapshot[]
  /** Every expected contribution to that fund, in any order. */
  readonly contributions: readonly ExpectedContribution[]
  readonly currency: CurrencyCode
  readonly lagMonths?: number
  readonly tolerance?: DepositTolerance
}

/**
 * The months a window covers, counted whole: a mid-month snapshot loses the part-month at the
 * start, and the window says which months were counted.
 */
function depositMonths(
  from: LocalDate,
  to: LocalDate,
): { readonly from: YearMonth; readonly to: YearMonth } | undefined {
  const first = addMonths(yearMonthOf(from), 1)
  const last = yearMonthOf(to)
  return compareYearMonths(first, last) > 0 ? undefined : { from: first, to: last }
}

/**
 * What the payslips promised against what the fund says it received, cumulatively over the
 * trailing run of snapshots that state `depositsSincePrevious` — a one-month lag makes every
 * single month look wrong. A dormant or closed fund with nothing reported reconciles.
 */
export function reconcileDeposits(input: DepositReconciliationInput): DepositReconciliation {
  const snapshots = sortSnapshots(input.snapshots)
  if (snapshots.length < 2) {
    return { kind: 'NEEDS_TWO_POINTS', snapshotCount: snapshots.length }
  }

  const closing = snapshots[snapshots.length - 1]
  if (closing === undefined || closing.depositsSincePrevious === undefined) {
    return { kind: 'NO_FUND_REPORT', snapshotCount: snapshots.length }
  }

  // Walk back while each snapshot states what it received; where the chain stops is the opening,
  // and its own figure belongs to the window before.
  let openingIndex = snapshots.length - 2
  while (openingIndex > 0 && snapshots[openingIndex]?.depositsSincePrevious !== undefined) {
    openingIndex -= 1
  }

  const opening = snapshots[openingIndex]
  if (opening === undefined) return { kind: 'NO_FUND_REPORT', snapshotCount: snapshots.length }

  const months = depositMonths(opening.asOfDate, closing.asOfDate)
  if (months === undefined) {
    return { kind: 'WINDOW_TOO_SHORT', from: opening.asOfDate, to: closing.asOfDate }
  }

  const counted = snapshots.slice(openingIndex + 1)
  const reported = sum(
    counted.map((snapshot) => snapshot.depositsSincePrevious ?? money(0, input.currency)),
    input.currency,
  )

  const lagMonths = input.lagMonths ?? DEFAULT_DEPOSIT_LAG_MONTHS
  const window: ReconciliationWindow = {
    openingSnapshotId: opening.id,
    closingSnapshotId: closing.id,
    from: opening.asOfDate,
    to: closing.asOfDate,
    depositFrom: months.from,
    depositTo: months.to,
    salaryFrom: addMonths(months.from, -lagMonths),
    salaryTo: addMonths(months.to, -lagMonths),
    lagMonths,
    snapshotCount: counted.length,
  }

  const expected = contributionsBetween(
    input.contributions,
    window.salaryFrom,
    window.salaryTo,
    input.currency,
  )

  if (expected.paycheckCount === 0) {
    const takesDeposits = input.status === 'ACTIVE'
    if (takesDeposits || reported.minor !== 0) {
      return { kind: 'NO_PAYSLIP_DATA', window, reported }
    }
  }

  const tolerance = input.tolerance ?? {
    basisPoints: DEFAULT_DEPOSIT_TOLERANCE_BASIS_POINTS,
    floorMinor: DEFAULT_DEPOSIT_TOLERANCE_FLOOR_MINOR,
  }
  const band = Math.max(
    tolerance.floorMinor,
    Math.abs(applyBasisPoints(expected.total.minor, tolerance.basisPoints)),
  )

  const gap = subtract(expected.total, reported)
  const status: DepositStatus =
    Math.abs(gap.minor) <= band
      ? 'WITHIN_TOLERANCE'
      : closing.depositGapAcknowledged
        ? 'ACKNOWLEDGED'
        : gap.minor > 0
          ? 'DEPOSITS_MISSING'
          : 'DEPOSITS_EXCEED_PAYSLIPS'

  return {
    kind: 'CHECKED',
    status,
    window,
    expected,
    reported,
    gap,
    tolerance: money(band, input.currency),
  }
}

/**
 * One window between two readings: what the payslips promised and what the fund says arrived —
 * the working behind `reconcileDeposits`. Evidence, not a verdict: any row can be out by a
 * month's contribution with nothing wrong.
 */
export interface DepositPeriod {
  readonly openingSnapshotId: string
  readonly closingSnapshotId: string
  readonly from: LocalDate
  readonly to: LocalDate
  /** The salary months compared, already shifted back by the lag. */
  readonly salaryFrom: YearMonth | undefined
  readonly salaryTo: YearMonth | undefined
  /** What the payslips say. Absent when the window spans no whole month. */
  readonly expected: ContributionTotal | undefined
  /** What the fund says it received. Absent when the report did not state it. */
  readonly reported: Money | undefined
  /** Expected minus reported, when both are known. Positive means missing. */
  readonly gap: Money | undefined
}

export function depositPeriods(input: DepositReconciliationInput): readonly DepositPeriod[] {
  const snapshots = sortSnapshots(input.snapshots)
  const lagMonths = input.lagMonths ?? DEFAULT_DEPOSIT_LAG_MONTHS
  const periods: DepositPeriod[] = []

  for (let index = 1; index < snapshots.length; index += 1) {
    const opening = snapshots[index - 1]
    const closing = snapshots[index]
    if (opening === undefined || closing === undefined) continue

    const months = depositMonths(opening.asOfDate, closing.asOfDate)
    const salaryFrom = months === undefined ? undefined : addMonths(months.from, -lagMonths)
    const salaryTo = months === undefined ? undefined : addMonths(months.to, -lagMonths)
    const expected =
      salaryFrom === undefined || salaryTo === undefined
        ? undefined
        : contributionsBetween(input.contributions, salaryFrom, salaryTo, input.currency)
    const reported = closing.depositsSincePrevious

    periods.push({
      openingSnapshotId: opening.id,
      closingSnapshotId: closing.id,
      from: opening.asOfDate,
      to: closing.asOfDate,
      salaryFrom,
      salaryTo,
      expected,
      reported,
      gap:
        expected === undefined || reported === undefined
          ? undefined
          : subtract(expected.total, reported),
    })
  }

  return periods
}

// --- Returns ----------------------------------------------------------------

/**
 * Where a return's contributions figure came from — required, so a deposit can never read as a gain.
 *
 * - `FUND_REPORTED`: `depositsSincePrevious`, exactly the window; wins when present.
 * - `PAYSLIP_DERIVED`: the lag-shifted estimate of what was deducted, not what arrived.
 * - `NONE_EXPECTED`: a dormant or closed fund; zero is a fact.
 * - `UNKNOWN`: no figure at all — not a zero, not a balance delta.
 */
type ContributionBasis =
  | { readonly kind: 'FUND_REPORTED'; readonly amount: Money }
  | { readonly kind: 'PAYSLIP_DERIVED'; readonly amount: Money }
  | { readonly kind: 'NONE_EXPECTED' }
  | { readonly kind: 'UNKNOWN' }

export type ContributionBasisKind = ContributionBasis['kind']

/** The basis for one window, choosing the fund's own figure over the payslips'. */
function contributionBasisFor(
  reported: Money | undefined,
  fromPayslips: ContributionTotal | undefined,
  status: FundStatus,
): ContributionBasis {
  if (reported !== undefined) return { kind: 'FUND_REPORTED', amount: reported }
  if (fromPayslips !== undefined && fromPayslips.paycheckCount > 0) {
    return { kind: 'PAYSLIP_DERIVED', amount: fromPayslips.total }
  }
  if (status !== 'ACTIVE') return { kind: 'NONE_EXPECTED' }
  return { kind: 'UNKNOWN' }
}

/**
 * One window's return, or that it cannot be computed. `gain` is net of fees, as the balance is;
 * `gainBeforeFees` where the report states the fee. `basisPoints` is Modified Dietz with even
 * contributions — `gain ÷ (opening + half the contributions)` — hence `APPROXIMATE`.
 */
export type PeriodReturn =
  | {
      readonly kind: 'CONTRIBUTIONS_UNKNOWN'
      readonly from: LocalDate
      readonly to: LocalDate
    }
  | {
      readonly kind: 'APPROXIMATE'
      readonly from: LocalDate
      readonly to: LocalDate
      readonly openingBalance: Money
      readonly closingBalance: Money
      readonly contributions: Money
      readonly basis: ContributionBasisKind
      readonly gain: Money
      readonly feesCharged: Money | undefined
      readonly gainBeforeFees: Money | undefined
      readonly basisPoints: number | undefined
    }

/**
 * The return between two snapshots, given what was paid in between. There is deliberately no
 * two-balance overload: that subtraction is wrong by the contributions, flatteringly.
 */
export function periodReturn(
  opening: FundBalanceSnapshot,
  closing: FundBalanceSnapshot,
  basis: ContributionBasis,
): PeriodReturn {
  if (basis.kind === 'UNKNOWN') {
    return { kind: 'CONTRIBUTIONS_UNKNOWN', from: opening.asOfDate, to: closing.asOfDate }
  }

  const currency = closing.totalBalance.currency
  const contributions = basis.kind === 'NONE_EXPECTED' ? money(0, currency) : basis.amount
  const gain = subtract(subtract(closing.totalBalance, opening.totalBalance), contributions)
  const fees = closing.feesChargedSincePrevious

  return {
    kind: 'APPROXIMATE',
    from: opening.asOfDate,
    to: closing.asOfDate,
    openingBalance: opening.totalBalance,
    closingBalance: closing.totalBalance,
    contributions,
    basis: basis.kind,
    gain,
    feesCharged: fees,
    gainBeforeFees: fees === undefined ? undefined : add(gain, fees),
    basisPoints: ratioOfBasisPoints(
      gain.minor,
      opening.totalBalance.minor + Math.trunc(contributions.minor / 2),
    ),
  }
}

interface CumulativeReturn {
  readonly gain: Money
  readonly contributions: Money
  readonly basisPoints: number | undefined
}

/**
 * Every window of a fund's history, and the whole span — `cumulative` is absent the moment one
 * window's contributions are unknown, never a sum over the windows that worked.
 */
export type FundReturns =
  | { readonly kind: 'NEEDS_TWO_POINTS'; readonly snapshotCount: number }
  | {
      readonly kind: 'SERIES'
      readonly periods: readonly PeriodReturn[]
      readonly cumulative: CumulativeReturn | undefined
      readonly unknownPeriods: number
    }

interface FundReturnsInput {
  readonly status: FundStatus
  readonly snapshots: readonly FundBalanceSnapshot[]
  readonly contributions: readonly ExpectedContribution[]
  readonly currency: CurrencyCode
  readonly lagMonths?: number
}

/**
 * The balance-over-time data, contributions and returns apart. The fund's own
 * `depositsSincePrevious` needs no lag; only the payslip fallback is shifted.
 */
export function fundReturns(input: FundReturnsInput): FundReturns {
  const snapshots = sortSnapshots(input.snapshots)
  if (snapshots.length < 2) {
    return { kind: 'NEEDS_TWO_POINTS', snapshotCount: snapshots.length }
  }

  const lagMonths = input.lagMonths ?? DEFAULT_DEPOSIT_LAG_MONTHS
  const periods: PeriodReturn[] = []

  for (let index = 1; index < snapshots.length; index += 1) {
    const opening = snapshots[index - 1]
    const closing = snapshots[index]
    if (opening === undefined || closing === undefined) continue

    const months = depositMonths(opening.asOfDate, closing.asOfDate)
    const fromPayslips =
      months === undefined
        ? undefined
        : contributionsBetween(
            input.contributions,
            addMonths(months.from, -lagMonths),
            addMonths(months.to, -lagMonths),
            input.currency,
          )

    periods.push(
      periodReturn(
        opening,
        closing,
        contributionBasisFor(closing.depositsSincePrevious, fromPayslips, input.status),
      ),
    )
  }

  const unknownPeriods = periods.filter((period) => period.kind === 'CONTRIBUTIONS_UNKNOWN').length
  const first = snapshots[0]

  if (unknownPeriods > 0 || first === undefined) {
    return { kind: 'SERIES', periods, cumulative: undefined, unknownPeriods }
  }

  const known = periods.filter(
    (period): period is Extract<PeriodReturn, { kind: 'APPROXIMATE' }> =>
      period.kind === 'APPROXIMATE',
  )
  const gain = sum(known.map((period) => period.gain), input.currency)
  const contributions = sum(known.map((period) => period.contributions), input.currency)

  return {
    kind: 'SERIES',
    periods,
    cumulative: {
      gain,
      contributions,
      basisPoints: ratioOfBasisPoints(
        gain.minor,
        first.totalBalance.minor + Math.trunc(contributions.minor / 2),
      ),
    },
    unknownPeriods,
  }
}

// --- Fees -------------------------------------------------------------------

/**
 * What the fee actually cost, against what the fund says it charges. `WINDOW_TOO_SHORT` is two
 * readings inside one month, which annualizing would multiply a rounding error by twelve.
 */
export type EffectiveFee =
  | { readonly kind: 'NEEDS_TWO_POINTS'; readonly snapshotCount: number }
  | { readonly kind: 'NOT_REPORTED' }
  | { readonly kind: 'WINDOW_TOO_SHORT' }
  | { readonly kind: 'NO_BALANCE' }
  | {
      readonly kind: 'MEASURED'
      readonly annualBasisPoints: number
      readonly feesCharged: Money
      readonly averageBalance: Money
      readonly months: number
      readonly statedBasisPoints: number | undefined
      /** Measured minus stated. Positive means the fee is higher than claimed. */
      readonly differenceBasisPoints: number | undefined
    }

/**
 * `fees charged ÷ average balance`, annualized over the most recent window — what catches a fee
 * agreement that quietly expired. The average is the mean of the two endpoints.
 */
export function effectiveFee(
  snapshots: readonly FundBalanceSnapshot[],
  statedBasisPoints: number | undefined,
): EffectiveFee {
  const sorted = sortSnapshots(snapshots)
  if (sorted.length < 2) return { kind: 'NEEDS_TWO_POINTS', snapshotCount: sorted.length }

  const opening = sorted[sorted.length - 2]
  const closing = sorted[sorted.length - 1]
  if (opening === undefined || closing === undefined) {
    return { kind: 'NEEDS_TWO_POINTS', snapshotCount: sorted.length }
  }

  const fees = closing.feesChargedSincePrevious
  if (fees === undefined) return { kind: 'NOT_REPORTED' }

  const months = monthsBetween(yearMonthOf(opening.asOfDate), yearMonthOf(closing.asOfDate))
  if (months < 1) return { kind: 'WINDOW_TOO_SHORT' }

  const endpoints = opening.totalBalance.minor + closing.totalBalance.minor
  // × 12 to annualize and × 2 for the endpoints' mean, folded into one integer ratio.
  const annualBasisPoints = ratioOfBasisPoints(fees.minor * 24, endpoints * months)
  if (annualBasisPoints === undefined) return { kind: 'NO_BALANCE' }

  return {
    kind: 'MEASURED',
    annualBasisPoints,
    feesCharged: fees,
    averageBalance: money(Math.round(endpoints / 2), closing.totalBalance.currency),
    months,
    statedBasisPoints,
    differenceBasisPoints:
      statedBasisPoints === undefined ? undefined : annualBasisPoints - statedBasisPoints,
  }
}

/**
 * How far the measured fee may sit from the stated one: 0.1% a year. A quarter annualized carries
 * rounding (₪130 on ₪101,450 reads 0.51% against 0.50%); a lapsed agreement moves it by tenths.
 */
const FEE_DISCREPANCY_BASIS_POINTS = 10

/** Whether a measured fee is far enough from the stated one to be worth saying. */
export function feeDiffersMaterially(fee: EffectiveFee): boolean {
  return (
    fee.kind === 'MEASURED' &&
    fee.differenceBasisPoints !== undefined &&
    fee.differenceBasisPoints >= FEE_DISCREPANCY_BASIS_POINTS
  )
}

type FeeStanding = 'NOT_STATED' | 'ABOVE_CAP' | 'ABOVE_TYPICAL' | 'AT_OR_BELOW_TYPICAL'

export interface FeeComparison {
  readonly basisPoints: number | undefined
  readonly capBasisPoints: number
  readonly typicalBasisPoints: number
  readonly standing: FeeStanding
}

interface FeeBenchmark {
  readonly onAccumulation: FeeComparison | undefined
  readonly onDeposit: FeeComparison | undefined
  /** The reference row used, so the screen can print its date and source. */
  readonly reference: FeeReference | undefined
}

function compareAgainst(
  basisPoints: number | undefined,
  capBasisPoints: number,
  typicalBasisPoints: number,
): FeeComparison {
  const standing: FeeStanding =
    basisPoints === undefined
      ? 'NOT_STATED'
      : basisPoints > capBasisPoints
        ? 'ABOVE_CAP'
        : basisPoints > typicalBasisPoints
          ? 'ABOVE_TYPICAL'
          : 'AT_OR_BELOW_TYPICAL'
  return { basisPoints, capBasisPoints, typicalBasisPoints, standing }
}

/**
 * Where this fund's fees sit against the cap and the typical negotiated fee. The references are
 * given, never looked up, so the document's own numbers win (D-066). `ABOVE_CAP` is a real
 * outcome: an old policy's rate, or a misread figure.
 */
export function feeBenchmark(
  fund: FundAccount,
  references: readonly FeeReference[],
): FeeBenchmark {
  const reference = references.find((one) => one.fundType === fund.fundType)
  if (reference === undefined) {
    return { onAccumulation: undefined, onDeposit: undefined, reference: undefined }
  }

  return {
    onAccumulation: compareAgainst(
      fund.fees.onAccumulationBasisPoints,
      reference.capOnAccumulationBasisPoints,
      reference.typicalOnAccumulationBasisPoints,
    ),
    onDeposit: compareAgainst(
      fund.fees.onDepositBasisPoints,
      reference.capOnDepositBasisPoints,
      reference.typicalOnDepositBasisPoints,
    ),
    reference,
  }
}

/** What a balance costs in management fees over a year at a stated fee — the dormant-fund number. */
export function annualFeeCost(balance: Money, fees: FundFees): Money | undefined {
  const rate = fees.onAccumulationBasisPoints
  if (rate === undefined) return undefined
  return money(applyBasisPoints(balance.minor, rate), balance.currency)
}

/**
 * The assumed gross returns the fee illustration is drawn across, in basis points: 3%, 5%, 7%.
 * A range, because any single assumed rate would be a forecast.
 */
export const DEFAULT_GROSS_RETURN_SCENARIOS: readonly number[] = [300, 500, 700]

/**
 * A fund's two fees in the shape `projectBalance` takes them (D-072) — one translation, so
 * nothing puts the deposit fee in the balance slot.
 */
function asProjectionFees(fees: FundFees): {
  readonly feeOnBalanceBasisPoints: number | undefined
  readonly feeOnContributionBasisPoints: number | undefined
} {
  return {
    feeOnBalanceBasisPoints: fees.onAccumulationBasisPoints,
    feeOnContributionBasisPoints: fees.onDepositBasisPoints,
  }
}

interface FeeDragScenario {
  readonly grossReturnBasisPoints: number
  readonly atCurrentFees: Money
  readonly atTargetFees: Money
  /** What the fee difference costs over the whole projection. Never negative by design. */
  readonly difference: Money
  /**
   * What the balance at today's fees is made of, as an identity:
   * `paidIn + grossGrowth − feesTaken === atCurrentFees` exactly, in minor units (D-082).
   * `feesTaken` is measured against the same projection with zero fees, since a fee compounds away
   * with the money it took.
   */
  readonly paidIn: Money
  /** What the money earned before any fee came off. */
  readonly grossGrowth: Money
  /** The compounded cost of today's fees, not the sum of the fees charged. */
  readonly feesTaken: Money
}

/** The projection, with every input it assumed coming back out so the screen can show them. */
interface FeeDragIllustration {
  readonly years: number
  readonly openingBalance: Money
  readonly annualContribution: Money
  readonly currentFees: FundFees
  readonly targetFees: FundFees
  readonly scenarios: readonly FeeDragScenario[]
}

interface FeeDragInput {
  readonly openingBalance: Money
  readonly annualContribution: Money
  readonly years: number
  readonly currentFees: FundFees
  readonly targetFees: FundFees
  readonly grossReturnBasisPoints?: readonly number[]
}

export function feeDragIllustration(input: FeeDragInput): FeeDragIllustration {
  const returns = input.grossReturnBasisPoints ?? DEFAULT_GROSS_RETURN_SCENARIOS

  return {
    years: input.years,
    openingBalance: input.openingBalance,
    annualContribution: input.annualContribution,
    currentFees: input.currentFees,
    targetFees: input.targetFees,
    scenarios: returns.map((grossReturnBasisPoints) => {
      const shared = {
        openingBalance: input.openingBalance,
        annualContribution: input.annualContribution,
        years: input.years,
        grossReturnBasisPoints,
      }
      const atCurrentFees = projectBalance({ ...shared, ...asProjectionFees(input.currentFees) })
      const atTargetFees = projectBalance({ ...shared, ...asProjectionFees(input.targetFees) })

      // No fees at all: never offered as a scenario, only the measure of what the fee costs.
      const beforeFees = projectBalance(shared)
      const paidIn = money(
        input.openingBalance.minor +
          input.annualContribution.minor * Math.max(0, Math.trunc(input.years)),
        input.openingBalance.currency,
      )

      return {
        grossReturnBasisPoints,
        atCurrentFees,
        atTargetFees,
        difference: subtract(atTargetFees, atCurrentFees),
        paidIn,
        grossGrowth: subtract(beforeFees, paidIn),
        feesTaken: subtract(beforeFees, atCurrentFees),
      }
    }),
  }
}

type FeeAgreementStatus =
  | { readonly kind: 'NONE' }
  | { readonly kind: 'ACTIVE'; readonly until: LocalDate }
  | { readonly kind: 'EXPIRING_SOON'; readonly until: LocalDate }
  | { readonly kind: 'LAPSED'; readonly since: LocalDate }

/** How many months of warning a fee agreement's expiry gets. */
const FEE_EXPIRY_WARNING_MONTHS = 3

/** Whether the negotiated fee is still negotiated: an expired agreement reverts silently. */
export function feeAgreementStatus(fund: FundAccount, asOf: LocalDate): FeeAgreementStatus {
  const until = fund.feeNegotiatedUntil
  if (until === undefined) return { kind: 'NONE' }
  if (compareDates(until, asOf) < 0) return { kind: 'LAPSED', since: until }

  const warnFrom = addMonths(yearMonthOf(asOf), FEE_EXPIRY_WARNING_MONTHS)
  return compareYearMonths(yearMonthOf(until), warnFrom) <= 0
    ? { kind: 'EXPIRING_SOON', until }
    : { kind: 'ACTIVE', until }
}

// --- Components, totals and liquidity ---------------------------------------

/**
 * A balance split into its three kinds of money (D-066); what the stated components do not
 * account for is `unattributed`, never folded into one of them.
 */
interface ComponentSplit {
  readonly total: Money
  readonly employee: Money
  readonly employer: Money
  readonly severance: Money
  readonly unattributed: Money
  /** True when the report broke out all three. Otherwise the split is partial. */
  readonly isComplete: boolean
}

export function componentSplit(snapshot: FundBalanceSnapshot): ComponentSplit {
  const currency = snapshot.totalBalance.currency
  const nothing = money(0, currency)
  const employee = snapshot.employeeComponent ?? nothing
  const employer = snapshot.employerComponent ?? nothing
  const severance = snapshot.severanceComponent ?? nothing

  return {
    total: snapshot.totalBalance,
    employee,
    employer,
    severance,
    unattributed: money(
      snapshot.totalBalance.minor - employee.minor - employer.minor - severance.minor,
      currency,
    ),
    isComplete:
      snapshot.employeeComponent !== undefined &&
      snapshot.employerComponent !== undefined &&
      snapshot.severanceComponent !== undefined,
  }
}

/** One fund and its most recent reading, which is what every total below is of. */
export interface FundWithLatest {
  readonly fund: FundAccount
  readonly latest: FundBalanceSnapshot | undefined
}

interface LongTermSavings {
  readonly total: Money
  readonly employee: Money
  readonly employer: Money
  readonly severance: Money
  readonly unattributed: Money
  readonly funds: number
  readonly dormant: number
  /** Funds with no snapshot at all. Their balance is not in `total` and cannot be. */
  readonly withoutSnapshot: number
  /** What the dormant funds cost in fees a year, where the fee is known. */
  readonly dormantAnnualFees: Money
}

/**
 * Total long-term savings by component — always locked money. `withoutSnapshot` says how many
 * funds the total is missing. Archived funds are the caller's to filter; closed ones still count.
 */
export function longTermSavings(
  entries: readonly FundWithLatest[],
  currency: CurrencyCode,
): LongTermSavings {
  const splits = entries
    .map((entry) => entry.latest)
    .filter((latest): latest is FundBalanceSnapshot => latest !== undefined)
    .map(componentSplit)

  const dormantCosts = entries
    .filter((entry) => entry.fund.status === 'DORMANT' && entry.latest !== undefined)
    .map((entry) =>
      annualFeeCost(
        entry.latest?.totalBalance ?? money(0, currency),
        entry.fund.fees,
      ) ?? money(0, currency),
    )

  return {
    total: sum(splits.map((split) => split.total), currency),
    employee: sum(splits.map((split) => split.employee), currency),
    employer: sum(splits.map((split) => split.employer), currency),
    severance: sum(splits.map((split) => split.severance), currency),
    unattributed: sum(splits.map((split) => split.unattributed), currency),
    funds: entries.length,
    dormant: entries.filter((entry) => entry.fund.status === 'DORMANT').length,
    withoutSnapshot: entries.filter((entry) => entry.latest === undefined).length,
    dormantAnnualFees: sum(dormantCosts, currency),
  }
}

/**
 * How old a reading may be before the screen says so, in months — one threshold for every screen.
 * Six: a quarterly fund has sent two since. Twelve: a whole year of contributions and fees missed.
 */
const SNAPSHOT_STALE_MONTHS = 6
const SNAPSHOT_VERY_STALE_MONTHS = 12

type SnapshotFreshness = 'NONE' | 'FRESH' | 'STALE' | 'VERY_STALE'

/**
 * How much to trust the balance on screen, in whole months. `NONE` (no reading) is not the
 * stalest answer; a reading dated in the future is `FRESH`.
 */
export function snapshotFreshness(
  asOfDate: LocalDate | undefined,
  asOf: LocalDate,
): SnapshotFreshness {
  if (asOfDate === undefined) return 'NONE'
  const months = monthsBetween(yearMonthOf(asOfDate), yearMonthOf(asOf))
  if (months >= SNAPSHOT_VERY_STALE_MONTHS) return 'VERY_STALE'
  if (months >= SNAPSHOT_STALE_MONTHS) return 'STALE'
  return 'FRESH'
}

/** Years from the first deposit before a study fund may be withdrawn. */
const STUDY_FUND_LIQUIDITY_YEARS = 6
/** The shorter wait, which applies at retirement age and for study purposes. */
const STUDY_FUND_EARLY_LIQUIDITY_YEARS = 3

interface StudyFundLiquidity {
  readonly firstDepositDate: LocalDate
  readonly liquidAt: LocalDate
  readonly earlyLiquidAt: LocalDate
}

/**
 * When a study fund becomes withdrawable — six years from the first deposit, three where the law
 * allows. Nothing without a `firstDepositDate`: `openedDate` would be wrong by the first deposit's delay.
 */
export function studyFundLiquidity(fund: FundAccount): StudyFundLiquidity | undefined {
  if (fund.fundType !== 'STUDY_FUND') return undefined
  const first = fund.firstDepositDate
  if (first === undefined) return undefined

  return {
    firstDepositDate: first,
    liquidAt: addYears(first, STUDY_FUND_LIQUIDITY_YEARS),
    earlyLiquidAt: addYears(first, STUDY_FUND_EARLY_LIQUIDITY_YEARS),
  }
}

// --- Validation -------------------------------------------------------------

export type SnapshotProblem =
  | 'NEGATIVE_BALANCE'
  | 'COMPONENTS_DISAGREE'
  | 'MIXED_CURRENCY'
  | 'DUPLICATE_DATE'

/**
 * What makes a snapshot unenterable. A negative `depositsSincePrevious` is allowed — a severance
 * withdrawal. The parts against the total are the engine's `parts` identity on `holding_reading`,
 * which `snapshotProblems` reports as `COMPONENTS_DISAGREE` (D-280).
 */
export function validateSnapshot(
  snapshot: FundBalanceSnapshot,
  existing: readonly FundBalanceSnapshot[],
): readonly SnapshotProblem[] {
  const problems: SnapshotProblem[] = []
  const currency = snapshot.totalBalance.currency

  if (snapshot.totalBalance.minor < 0) problems.push('NEGATIVE_BALANCE')

  const amounts = [
    snapshot.employeeComponent,
    snapshot.employerComponent,
    snapshot.severanceComponent,
    snapshot.depositsSincePrevious,
    snapshot.feesChargedSincePrevious,
    snapshot.returnSincePrevious,
  ].filter((amount): amount is Money => amount !== undefined)

  if (amounts.some((amount) => amount.currency !== currency)) problems.push('MIXED_CURRENCY')

  if (
    existing.some(
      (other) => other.id !== snapshot.id && compareDates(other.asOfDate, snapshot.asOfDate) === 0,
    )
  ) {
    problems.push('DUPLICATE_DATE')
  }

  return [...new Set(problems)]
}
