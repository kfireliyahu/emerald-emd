/**
 * Statistics math — the monthly summary, the comparisons, the category
 * breakdown, the cumulative curve, the yearly overview and the trends
 * (docs/packs/ledger/f10-statistics-and-reports.md, docs/packs/ledger/05's definitions).
 * Nothing here sums a ledger: SQL groups per month or per day, this is the arithmetic on top.
 *
 * - Zero and unknown differ: a month with no data is `undefined`, never a zero.
 * - A partial month is never in an average; no function takes a flag to include one.
 * - Saving is not spending: no path here lets saving reach an expense figure.
 */

import {
  add,
  money,
  subtract,
  sum,
  zero,
  type CurrencyCode,
  type Money,
} from '@/core/money.ts'
import { ratioBasisPoints } from '@/core/percent.ts'
import {
  addMonths,
  compareYearMonths,
  daysInMonth,
  type YearMonth,
} from '@/core/time.ts'
import type { FixedExpense } from '@/domain/model/fixed.ts'
import {
  isActiveIn,
  isChargeMonth,
  isLedgerMatched,
  monthlyShare,
} from '@/domain/fixedExpenses.ts'
import type {
  CategoryLine,
  CategoryObservation,
  Comparison,
  ComparisonGap,
  CumulativeCurve,
  CumulativePoint,
  DayObservation,
  FixedLine,
  FixedLineStatus,
  FixedMatch,
  IncomeDetail,
  IncomeObservation,
  MonthObservation,
  MonthSummary,
  SalaryBank,
  SpendingSplit,
  YearOverview,
} from '@/domain/model/statistics.ts'
import { RECENT } from '@/domain/statementGaps.ts'

/** docs/packs/ledger/f10's comparison window: this month against the last three. */
export const AVERAGE_MONTHS = 3

/** Twelve slots, January first, whatever the document actually holds. */
const MONTHS_IN_YEAR = 12

// --- One month --------------------------------------------------------------

/**
 * docs/packs/ledger/05's four definitions, the one place they are computed.
 *
 * `income` is the payslip net, not the salary deposit (D-078 keeps the two from
 * both counting). The savings rate is against income, not the whole
 * compensation `paycheck.ts` measures: "of what arrived, how much stayed".
 */
export function monthSummary(observation: MonthObservation): MonthSummary {
  const income = add(observation.payrollNet, observation.inflow)
  const expenses = observation.outflow
  const balance = subtract(income, expenses)
  const { saved, fromEarlierSavings, moved } = putAside(
    add(observation.deposited, observation.moved),
    balance,
  )

  return {
    period: observation.period,
    income,
    expenses,
    balance,
    saved,
    savingsRateBasisPoints: ratioBasisPoints(saved, income),
    moved,
    fromEarlierSavings,
    offPaycheck: observation.payrollSaved,
    transactionCount: observation.transactionCount,
    isComplete: observation.isComplete,
  }
}

/**
 * Saved is what moved into savings, but never more than the month left over
 * (D-607): 12,000 moved in a month that left 4,000 is 4,000 saved and 8,000 from
 * earlier savings. A negative left over saves nothing; a negative `moved` stays
 * negative (D-309).
 */
function putAside(
  moved: Money,
  leftOver: Money,
): { readonly saved: Money; readonly fromEarlierSavings: Money; readonly moved: Money } {
  const room = leftOver.minor > 0 ? leftOver : zero(moved.currency)
  if (moved.minor <= room.minor) return { saved: moved, fromEarlierSavings: zero(moved.currency), moved }
  return { saved: room, fromEarlierSavings: subtract(moved, room), moved }
}

/**
 * Whether the card statements covering a month are read (D-607).
 *
 * A card bills a purchase the month after, so a month is finished only once each
 * card's next-month statement is in. `cards` is each card's `billedIn` months. A
 * card quiet longer than `RECENT` months blocks nothing after its last statement
 * — `statementGaps`' rule — so a closed card does not hold every month open.
 */
export function cardStatementsRead(
  period: YearMonth,
  current: YearMonth,
  cards: readonly (readonly YearMonth[])[],
): boolean {
  const next = addMonths(period, 1)
  return cards.every((months) => {
    if (months.some((one) => compareYearMonths(one, next) === 0)) return true
    const sorted = [...months].sort(compareYearMonths)
    const first = sorted[0]
    const last = sorted.at(-1)
    if (first === undefined || last === undefined) return true
    if (compareYearMonths(first, period) > 0) return true
    if (compareYearMonths(next, last) < 0) return false
    return compareYearMonths(last, addMonths(current, -RECENT)) < 0
  })
}

/**
 * The newest finished month (D-607), or the newest month with data when none
 * is finished, so a document read for the first time still opens on something.
 */
export function lastFinishedMonth(summaries: readonly MonthSummary[]): YearMonth | undefined {
  return [...summaries].reverse().find((one) => one.isComplete)?.period ?? summaries.at(-1)?.period
}

/** Every month the document holds, oldest first. */
export function summarizeMonths(
  observations: readonly MonthObservation[],
): readonly MonthSummary[] {
  return [...observations]
    .map(monthSummary)
    .sort((a, b) => compareYearMonths(a.period, b.period))
}

// --- Comparisons ------------------------------------------------------------

/** What a chip measures. Each reads one field off a `MonthSummary`. */
export type ComparisonMetric = 'income' | 'expenses' | 'balance' | 'saved'

function metricOf(summary: MonthSummary, metric: ComparisonMetric): Money {
  switch (metric) {
    case 'income':
      return summary.income
    case 'expenses':
      return summary.expenses
    case 'balance':
      return summary.balance
    case 'saved':
      return summary.saved
  }
}

function delta(basis: Money, current: Money): Comparison {
  const difference = subtract(current, basis)
  return {
    kind: 'DELTA',
    basis,
    current,
    difference,
    basisPoints: ratioBasisPoints(difference, basis),
  }
}

function noBasis(reason: ComparisonGap): Comparison {
  return { kind: 'NO_BASIS', reason }
}

/**
 * This month against the one before it. The month in progress is compared
 * anyway, but the one it is compared against must be finished, or the second of
 * the month would report a 95% fall in spending.
 */
export function versusPreviousMonth(
  summaries: readonly MonthSummary[],
  period: YearMonth,
  metric: ComparisonMetric,
): Comparison {
  const current = findMonth(summaries, period)
  if (current === undefined) return noBasis('NO_SUCH_MONTH')

  const previous = findMonth(summaries, addMonths(period, -1))
  if (previous === undefined) return noBasis('NO_SUCH_MONTH')
  if (!previous.isComplete) return noBasis('MONTH_IN_PROGRESS')

  return delta(metricOf(previous, metric), metricOf(current, metric))
}

/**
 * This month against the average of the three most recent complete months
 * before it — months that exist, not calendar slots, so a missing April reaches
 * further back (D-083).
 */
export function versusRecentAverage(
  summaries: readonly MonthSummary[],
  period: YearMonth,
  metric: ComparisonMetric,
  months: number = AVERAGE_MONTHS,
): Comparison {
  const current = findMonth(summaries, period)
  if (current === undefined) return noBasis('NO_SUCH_MONTH')

  const earlier = summaries
    .filter((one) => one.isComplete && compareYearMonths(one.period, period) < 0)
    .slice(-months)
  if (earlier.length < months) return noBasis('NOT_ENOUGH_MONTHS')

  return delta(
    average(earlier.map((one) => metricOf(one, metric))),
    metricOf(current, metric),
  )
}

/** The same month a year ago — the comparison seasonality does not confound. */
export function versusYearAgo(
  summaries: readonly MonthSummary[],
  period: YearMonth,
  metric: ComparisonMetric,
): Comparison {
  const current = findMonth(summaries, period)
  if (current === undefined) return noBasis('NO_SUCH_MONTH')

  const ago = findMonth(summaries, addMonths(period, -MONTHS_IN_YEAR))
  if (ago === undefined) return noBasis('NO_SUCH_MONTH')
  if (!ago.isComplete) return noBasis('MONTH_IN_PROGRESS')

  return delta(metricOf(ago, metric), metricOf(current, metric))
}

export interface MonthComparisons {
  readonly previousMonth: Comparison
  readonly recentAverage: Comparison
  readonly yearAgo: Comparison
}

/** docs/packs/ledger/f10's three chips, from one call so a screen cannot ask for two of them. */
export function compareMonth(
  summaries: readonly MonthSummary[],
  period: YearMonth,
  metric: ComparisonMetric,
): MonthComparisons {
  return {
    previousMonth: versusPreviousMonth(summaries, period, metric),
    recentAverage: versusRecentAverage(summaries, period, metric),
    yearAgo: versusYearAgo(summaries, period, metric),
  }
}

// --- Category breakdown -----------------------------------------------------

/**
 * The month's spending by category, rolled up, ranked, and each line compared
 * against its own recent average.
 *
 * Uncategorized is a line like any other and the shares' total includes it, so
 * half the spending unlabelled shows as a 50% slice. A parent's own spending
 * appears among its children as itself, so the children add up to the parent.
 */
export function categoryBreakdown(
  observations: readonly CategoryObservation[],
  options?: {
    /** Earlier months, for each line's own comparison. Complete months only. */
    readonly earlierMonths?: readonly (readonly CategoryObservation[])[]
    /** True lists every category on its own instead of rolling into parents. */
    readonly flat?: boolean
    readonly averageMonths?: number
  },
): readonly CategoryLine[] {
  if (observations.length === 0) return []

  const currency = observations[0]?.outflow.currency ?? 'ILS'
  const total = sum(
    observations.map((one) => one.outflow),
    currency,
  )
  const months = options?.averageMonths ?? AVERAGE_MONTHS
  const history = options?.earlierMonths ?? []

  const line = (
    observation: CategoryObservation,
    children: readonly CategoryLine[],
  ): CategoryLine => ({
    categoryId: observation.categoryId,
    name: observation.name,
    outflow: observation.outflow,
    transactionCount: observation.transactionCount,
    shareBasisPoints: ratioBasisPoints(observation.outflow, total),
    comparison: categoryComparison(observation, history, months, currency),
    children,
  })

  if (options?.flat === true) {
    return observations.map((one) => line(one, [])).sort(byOutflowDescending)
  }

  // A row rolls into its parent only when the parent is in the month too;
  // otherwise it stands on its own. At every level of the three (D-348).
  const byId = new Map(
    observations
      .filter((one) => one.categoryId !== undefined)
      .map((one) => [one.categoryId ?? '', one]),
  )
  const childrenOf = new Map<string, CategoryObservation[]>()
  const roots: CategoryObservation[] = []

  for (const observation of observations) {
    const parentId = observation.parentId
    if (parentId !== undefined && parentId !== observation.categoryId && byId.has(parentId)) {
      childrenOf.set(parentId, [...(childrenOf.get(parentId) ?? []), observation])
    } else {
      roots.push(observation)
    }
  }

  const build = (root: CategoryObservation, seen: ReadonlySet<string>): CategoryLine => {
    const id = root.categoryId ?? ''
    const own = (childrenOf.get(id) ?? []).filter((one) => !seen.has(one.categoryId ?? ''))
    if (own.length === 0) return line(root, [])
    const below = new Set([...seen, id])
    const children = own.map((one) => build(one, below))
    const rolled: CategoryObservation = {
      ...root,
      outflow: sum([root.outflow, ...children.map((one) => one.outflow)], currency),
      transactionCount: root.transactionCount + children.reduce((n, one) => n + one.transactionCount, 0),
    }
    const parts = root.outflow.minor === 0 ? children : [line(root, []), ...children]
    return line(rolled, [...parts].sort(byOutflowDescending))
  }

  return roots.map((root) => build(root, new Set())).sort(byOutflowDescending)
}

function byOutflowDescending(a: CategoryLine, b: CategoryLine): number {
  return b.outflow.minor - a.outflow.minor || a.name.localeCompare(b.name)
}

/**
 * One category against its own recent average. A month without the category
 * counts as **zero**, the one place here where absence is a zero: the month was
 * imported, so "nothing at the dentist in June" is a fact, not a hole.
 */
function categoryComparison(
  observation: CategoryObservation,
  history: readonly (readonly CategoryObservation[])[],
  months: number,
  currency: CurrencyCode,
): Comparison {
  if (history.length < months) return noBasis('NOT_ENOUGH_MONTHS')

  const window = history.slice(-months)
  const basis = average(
    window.map((month) => {
      const match = month.find((one) => sameCategory(one, observation))
      return match?.outflow ?? zero(currency)
    }),
  )

  return delta(basis, observation.outflow)
}

function sameCategory(a: CategoryObservation, b: CategoryObservation): boolean {
  return a.categoryId === b.categoryId
}

// --- The cumulative curve ---------------------------------------------------

/**
 * Day-of-month running spend, with the previous month behind it.
 *
 * A day with no spending is a flat step, not a gap — a running total is defined
 * on every day; the unknown rest of the month is handled by stopping the line.
 * `projectedTotal` is absent once the month is done.
 */
export function cumulativeSpend(
  period: YearMonth,
  days: readonly DayObservation[],
  options: {
    /** How far the data goes. The month's length once it is over. */
    readonly daysElapsed: number
    readonly previousMonth?: readonly DayObservation[]
    readonly currency?: CurrencyCode
  },
): CumulativeCurve {
  const currency = options.currency ?? days[0]?.outflow.currency ?? 'ILS'
  const length = daysInMonth(period.year, period.month)
  const elapsed = Math.max(0, Math.min(length, Math.floor(options.daysElapsed)))

  const points = runningTotals(days, elapsed, currency)
  const previousLength = previousMonthLength(period)
  const previous = runningTotals(
    options.previousMonth ?? [],
    options.previousMonth === undefined ? 0 : previousLength,
    currency,
  )

  const spent = points[points.length - 1]?.runningTotal ?? zero(currency)
  const isComplete = elapsed >= length

  return {
    period,
    points,
    previous,
    daysInMonth: length,
    daysElapsed: elapsed,
    // Straight-line, in integers: spent × days ÷ elapsed.
    projectedTotal:
      isComplete || elapsed === 0
        ? undefined
        : money(Math.round((spent.minor * length) / elapsed), currency),
  }
}

function runningTotals(
  days: readonly DayObservation[],
  elapsed: number,
  currency: CurrencyCode,
): readonly CumulativePoint[] {
  if (elapsed <= 0) return []

  const byDay = new Map<number, number>()
  for (const observation of days) {
    byDay.set(
      observation.date.day,
      (byDay.get(observation.date.day) ?? 0) + observation.outflow.minor,
    )
  }

  const points: CumulativePoint[] = []
  let running = 0
  for (let day = 1; day <= elapsed; day += 1) {
    running += byDay.get(day) ?? 0
    points.push({ day, runningTotal: money(running, currency) })
  }
  return points
}

function previousMonthLength(period: YearMonth): number {
  const previous = addMonths(period, -1)
  return daysInMonth(previous.year, previous.month)
}

// --- The year ---------------------------------------------------------------

/**
 * Twelve months with their gaps intact, every total a sum of exactly the
 * `MonthSummary[]` the monthly table prints — so the two cannot disagree.
 * Averages and the best and worst months use complete months only.
 */
export function yearOverview(
  summaries: readonly MonthSummary[],
  year: number,
  currency: CurrencyCode,
): YearOverview {
  const months: (MonthSummary | undefined)[] = []
  for (let month = 1; month <= MONTHS_IN_YEAR; month += 1) {
    months.push(summaries.find((one) => one.period.year === year && one.period.month === month))
  }

  const present = months.filter((one): one is MonthSummary => one !== undefined)
  const complete = present.filter((one) => one.isComplete)

  const income = sum(
    present.map((one) => one.income),
    currency,
  )
  const expenses = sum(
    present.map((one) => one.expenses),
    currency,
  )
  const saved = sum(
    present.map((one) => one.saved),
    currency,
  )
  const total = (pick: (one: MonthSummary) => Money): Money => sum(present.map(pick), currency)

  return {
    year,
    months,
    income,
    expenses,
    // Equals the sum of the months' balances by construction, not by a second addition.
    balance: subtract(income, expenses),
    saved,
    savingsRateBasisPoints: ratioBasisPoints(saved, income),
    moved: total((one) => one.moved),
    fromEarlierSavings: total((one) => one.fromEarlierSavings),
    offPaycheck: total((one) => one.offPaycheck),
    monthsWithData: present.length,
    completeMonths: complete.length,
    averageIncome: complete.length === 0 ? undefined : average(complete.map((one) => one.income)),
    averageExpenses:
      complete.length === 0 ? undefined : average(complete.map((one) => one.expenses)),
    bestMonth: extreme(complete, (a, b) => b.balance.minor - a.balance.minor),
    worstMonth: extreme(complete, (a, b) => a.balance.minor - b.balance.minor),
  }
}

function extreme(
  summaries: readonly MonthSummary[],
  compare: (a: MonthSummary, b: MonthSummary) => number,
): MonthSummary | undefined {
  return [...summaries].sort(compare)[0]
}

// --- Income detail ----------------------------------------------------------

/** A salary the person should look at: anything but a deposit that agrees, or one not looked for. */
export function salaryProblem(salary: SalaryBank | undefined): boolean {
  return salary !== undefined && salary.kind !== 'AGREES' && salary.kind !== 'UNCHECKED'
}

/**
 * docs/packs/ledger/f10's income detail: `MonthSummary.income` reassembled from
 * its lines. Whether a deposit is a slip arriving is decided by the salary
 * match (D-078, D-317), not here.
 */
export function incomeDetail(
  period: YearMonth,
  observations: readonly IncomeObservation[],
  currency: CurrencyCode,
): IncomeDetail {
  const payroll = sum(
    observations.filter((one) => one.kind === 'PAYSLIP').map((one) => one.amount),
    currency,
  )
  const other = sum(
    observations.filter((one) => one.kind === 'LEDGER').map((one) => one.amount),
    currency,
  )
  const total = add(payroll, other)

  const lines = [...observations]
    .sort((a, b) => b.amount.minor - a.amount.minor)
    .map((one) => ({ ...one, shareBasisPoints: ratioBasisPoints(one.amount, total) }))

  return {
    period,
    payroll,
    other,
    total,
    lines,
    payrollShareBasisPoints: ratioBasisPoints(payroll, total),
    problems: observations.filter((one) => salaryProblem(one.salary)).length,
  }
}

// --- Fixed versus variable --------------------------------------------------

/** One fixed expense's claim on the ledger — which rows count as its charges. */
export interface LedgerClaim {
  readonly expenseId: string
  readonly on: 'MERCHANT' | 'CATEGORY'
  readonly matchRef: string
}

/**
 * Which rows each live fixed expense claims, in the order claims are settled.
 *
 * A charge belongs to exactly one commitment: merchant patterns come before
 * categories, as the more specific claim, or one charge would count twice. The
 * query and `spendingSplit` both read this order, so there is one precedence.
 */
export function ledgerClaims(
  expenses: readonly FixedExpense[],
  period: YearMonth,
): readonly LedgerClaim[] {
  const live = expenses.filter((one) => isActiveIn(one, period) && isLedgerMatched(one))
  const claimsOf = (
    kind: 'MERCHANT_PATTERN' | 'CATEGORY',
    on: 'MERCHANT' | 'CATEGORY',
  ): readonly LedgerClaim[] =>
    live
      .filter((one) => one.matchKind === kind && one.matchRef !== undefined && one.matchRef !== '')
      .map((one) => ({ expenseId: one.id, on, matchRef: one.matchRef ?? '' }))

  return [...claimsOf('MERCHANT_PATTERN', 'MERCHANT'), ...claimsOf('CATEGORY', 'CATEGORY')]
}

/** `CHARGED` first, then the kinds of absence, each biggest first. */
const STATUS_ORDER: Readonly<Record<FixedLineStatus, number>> = {
  CHARGED: 0,
  NOT_CHARGED: 1,
  NOT_DUE: 2,
  OUT_OF_NET: 3,
  NOT_TRACKED: 4,
}

/**
 * docs/packs/ledger/f10's fixed-versus-variable split, from one grouping of one month.
 *
 * `variable` is a subtraction, not a second sum, so `fixed + variable = expenses`
 * by construction. A payroll deduction never reaches `fixed`: it is already out
 * of net and the ledger never saw it (`fixedExpenseBasis`' rule, docs/packs/ledger/f09).
 */
export function spendingSplit(
  period: YearMonth,
  totals: { readonly expenses: Money; readonly income: Money },
  expenses: readonly FixedExpense[],
  matches: readonly FixedMatch[],
  currency: CurrencyCode,
): SpendingSplit {
  const charged = new Map(matches.map((one) => [one.expenseId, one]))
  const lines: FixedLine[] = []

  for (const expense of expenses) {
    if (!isActiveIn(expense, period)) continue

    const match = charged.get(expense.id)
    const status: FixedLineStatus =
      expense.matchKind === 'PAYCHECK_DEDUCTION'
        ? 'OUT_OF_NET'
        : !isLedgerMatched(expense)
          ? 'NOT_TRACKED'
          : match !== undefined
            ? 'CHARGED'
            : // A bimonthly bill in its off month did not fail to arrive;
              // `isChargeMonth` is the one place that is decided.
              isChargeMonth(expense, period)
              ? 'NOT_CHARGED'
              : 'NOT_DUE'

    const outflow = status === 'CHARGED' && match !== undefined ? match.outflow : zero(currency)

    lines.push({
      expenseId: expense.id,
      name: expense.name,
      status,
      outflow,
      transactionCount: status === 'CHARGED' ? (match?.transactionCount ?? 0) : 0,
      monthlyShare: monthlyShare(expense),
      cadence: expense.cadence,
      shareBasisPoints: ratioBasisPoints(outflow, totals.expenses),
      isDiscretionary: expense.isDiscretionary,
      on: !isLedgerMatched(expense)
        ? undefined
        : expense.matchKind === 'MERCHANT_PATTERN'
          ? 'MERCHANT'
          : 'CATEGORY',
      matchRef: isLedgerMatched(expense) ? expense.matchRef : undefined,
    })
  }

  lines.sort(
    (a, b) =>
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.status === 'CHARGED'
        ? b.outflow.minor - a.outflow.minor
        : b.monthlyShare.minor - a.monthlyShare.minor),
  )

  const claimed = lines.filter((one) => one.status === 'CHARGED')
  const fixed = sum(
    claimed.map((one) => one.outflow),
    currency,
  )

  const variable = subtract(totals.expenses, fixed)

  return {
    period,
    fixed,
    variable,
    expenses: totals.expenses,
    discretionary: sum(
      claimed.filter((one) => one.isDiscretionary).map((one) => one.outflow),
      currency,
    ),
    fixedShareBasisPoints: ratioBasisPoints(fixed, totals.expenses),
    // Its own division, not the complement: the two round independently.
    variableShareBasisPoints: ratioBasisPoints(variable, totals.expenses),
    fixedShareOfIncomeBasisPoints: ratioBasisPoints(fixed, totals.income),
    lines,
  }
}

// --- Shared -----------------------------------------------------------------

function findMonth(
  summaries: readonly MonthSummary[],
  period: YearMonth,
): MonthSummary | undefined {
  return summaries.find((one) => compareYearMonths(one.period, period) === 0)
}

/**
 * The mean of some amounts, rounded half-up in minor units. Throws on an empty
 * list: the mean of nothing is `undefined`, and every caller checks first.
 */
function average(amounts: readonly Money[]): Money {
  const first = amounts[0]
  if (first === undefined) throw new Error('average of no amounts')

  const total = sum(amounts, first.currency)
  return money(Math.round(total.minor / amounts.length), first.currency)
}
