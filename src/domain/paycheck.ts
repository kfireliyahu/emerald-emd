/**
 * Paycheck math — docs/packs/ledger/05-domain-rules-and-calculations.md, "Paycheck math".
 *
 * - `net` is entered, never derived; the reconciliation delta is a warning, never a blocker.
 * - Line amounts are magnitudes (`@/domain/model/paycheck.ts`); a deduction's sign is its type's `reducesNet`.
 * - A rate is integer basis points, never a float on money (D-003). 2350 is 23.5%.
 * - Every figure takes the deduction types it needs: the flags decide the arithmetic.
 */

import { abs, add, money, sum, type CurrencyCode, type Money } from '@/core/money.ts'
import { ratioBasisPoints, shareBasisPoints } from '@/core/percent.ts'
import { addMonths, compareYearMonths, type YearMonth } from '@/core/time.ts'
import {
  TAX_KINDS,
  type DeductionType,
  type Paycheck,
  type PaycheckLine,
  type PaycheckWithLines,
} from '@/domain/model/paycheck.ts'

function index(types: readonly DeductionType[]): ReadonlyMap<string, DeductionType> {
  return new Map(types.map((type) => [type.id, type]))
}

/**
 * Lines whose deduction type is not in the set given. Sums skip them rather
 * than guess a side, and a screen shows them: money on the slip the totals do
 * not account for.
 */
export function unresolvedLineIds(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): readonly string[] {
  const byId = index(types)
  return entry.lines.filter((line) => !byId.has(line.deductionTypeId)).map((line) => line.id)
}

function totalWhere(
  lines: readonly PaycheckLine[],
  types: readonly DeductionType[],
  currency: CurrencyCode,
  predicate: (type: DeductionType) => boolean,
  pick: (line: PaycheckLine) => Money | undefined = (line) => line.employeeAmount,
): Money {
  const byId = index(types)
  const amounts: Money[] = []
  for (const line of lines) {
    const type = byId.get(line.deductionTypeId)
    if (type === undefined || !predicate(type)) continue
    const amount = pick(line)
    if (amount !== undefined) amounts.push(amount)
  }
  return sum(amounts, currency)
}

/** Σ of the employee amounts on lines whose type actually comes out of take-home pay. */
export function netReducingTotal(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): Money {
  return totalWhere(entry.lines, types, entry.paycheck.gross.currency, (type) => type.reducesNet)
}

/**
 * `gross − Σ(net-reducing lines) − net`. Positive: something taken that was not
 * entered. Negative: more itemized than the difference allows, usually an
 * employer share in the employee column. Never enforced; the slip is authoritative.
 */
export function reconciliationDelta(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): Money {
  // A stored slip's is the document's own `paycheck.unexplained`; the sum is a
  // draft's, or a stored slip's whose line type is gone.
  const declared = entry.figures?.unexplained
  if (declared !== undefined) return declared
  const { gross, net } = entry.paycheck
  return money(gross.minor - netReducingTotal(entry, types).minor - net.minor, gross.currency)
}

/**
 * Σ of the employer side of every line that has one. A stored slip's is the
 * document's `employer_paid`; the sum is a draft's.
 */
export function employerTotal(entry: PaycheckWithLines): Money {
  const declared = entry.figures?.employerPaid
  if (declared !== undefined) return declared
  const currency = entry.paycheck.gross.currency
  const amounts: Money[] = []
  for (const line of entry.lines) {
    if (line.employerAmount !== undefined) amounts.push(line.employerAmount)
  }
  return sum(amounts, currency)
}

/** `gross + Σ employer amounts` — what the job actually pays, employer pension and severance included. */
export function totalCompensation(entry: PaycheckWithLines): Money {
  return entry.figures?.compensation ?? add(entry.paycheck.gross, employerTotal(entry))
}

interface PayrollSavings {
  readonly employee: Money
  readonly employer: Money
  readonly total: Money
}

/**
 * What this slip put away: both sides of every line whose type `countsAsSaving`.
 * Split because "how much of my pay did I save" is the employee side and "how
 * much wealth did this month add" is the total.
 */
export function payrollSavings(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): PayrollSavings {
  const currency = entry.paycheck.gross.currency
  const saving = (type: DeductionType): boolean => type.countsAsSaving
  // A stored slip's employee side is the document's `saved_employee`; the sum is a draft's.
  const employee = entry.figures?.savedEmployee ?? totalWhere(entry.lines, types, currency, saving)
  const employer = totalWhere(entry.lines, types, currency, saving, (line) => line.employerAmount)
  return { employee, employer, total: add(employee, employer) }
}

/** One line of a slip that put money away: its type and the employee's amount. */
interface PayrollSavingLine {
  readonly deductionTypeId: string
  readonly name: string
  readonly employee: Money
}

/**
 * The lines `payrollSavings.employee` adds up, one per line, so a figure can
 * say which fund the money went to. They sum to that figure.
 */
export function payrollSavingLines(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): readonly PayrollSavingLine[] {
  const byId = index(types)
  const lines: PayrollSavingLine[] = []
  for (const line of entry.lines) {
    const type = byId.get(line.deductionTypeId)
    if (type === undefined || !type.countsAsSaving) continue
    lines.push({ deductionTypeId: type.id, name: type.name, employee: line.employeeAmount })
  }
  return lines
}

/**
 * Σ of income tax, national insurance and health tax (docs/packs/ledger/05). A
 * stored slip's is the document's `tax`; the sum is a draft's.
 */
export function taxTotal(entry: PaycheckWithLines, types: readonly DeductionType[]): Money {
  const declared = entry.figures?.tax
  if (declared !== undefined) return declared
  return totalWhere(entry.lines, types, entry.paycheck.gross.currency, (type) =>
    TAX_KINDS.includes(type.kind),
  )
}

/** `Σ(tax + national insurance + health) ÷ gross`, in basis points. */
export function effectiveTaxRateBasisPoints(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): number | undefined {
  // The document's `tax_rate` when it has one; a gross of zero has none.
  const declared = entry.figures?.taxRate
  if (declared !== undefined) return shareBasisPoints(declared)
  return ratioBasisPoints(taxTotal(entry, types), entry.paycheck.gross)
}

/**
 * `(payroll savings + savings deposited in the period) ÷ total compensation`,
 * in basis points — docs/packs/ledger/05's effective savings rate.
 * `additionalSavings` is the deposits half.
 */
export function savingsRateBasisPoints(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
  additionalSavings?: Money,
): number | undefined {
  const saved = payrollSavings(entry, types).total
  const total = additionalSavings === undefined ? saved : add(saved, additionalSavings)
  return ratioBasisPoints(total, totalCompensation(entry))
}

export type PaycheckProblem =
  | 'NEGATIVE_NET'
  | 'NEGATIVE_GROSS'
  | 'NET_ABOVE_GROSS'
  | 'NEGATIVE_LINE'
  | 'MIXED_CURRENCY'

/**
 * What makes a slip unenterable — what no payslip can be. A non-zero
 * reconciliation delta is not here: it is information, not an error. Mixed
 * currencies are, since every sum would throw.
 */
export function validatePaycheck(
  entry: PaycheckWithLines,
): readonly PaycheckProblem[] {
  const problems: PaycheckProblem[] = []
  const { gross, net } = entry.paycheck

  if (net.minor < 0) problems.push('NEGATIVE_NET')
  if (gross.minor < 0) problems.push('NEGATIVE_GROSS')
  if (gross.currency !== net.currency) problems.push('MIXED_CURRENCY')
  else if (net.minor > gross.minor) problems.push('NET_ABOVE_GROSS')

  const amounts = entry.lines.flatMap((line) =>
    [line.employeeAmount, line.employerAmount, line.basisAmount].filter(
      (amount): amount is Money => amount !== undefined,
    ),
  )
  if (amounts.some((amount) => amount.currency !== gross.currency)) problems.push('MIXED_CURRENCY')
  if (amounts.some((amount) => amount.minor < 0)) problems.push('NEGATIVE_LINE')

  return [...new Set(problems)]
}

/** Newest salary month first. The order every list and every average reads in. */
export function sortByPeriodDescending(
  paychecks: readonly Paycheck[],
): readonly Paycheck[] {
  return [...paychecks].sort(
    (a, b) => compareYearMonths(b.period, a.period) || (a.employerName ?? '').localeCompare(b.employerName ?? ''),
  )
}

/**
 * The median net of a set of slips, or nothing if there are none. Median so one
 * bonus month cannot drag the figure; an even count takes the lower middle, an
 * amount that actually occurred rather than a halved agora.
 */
export function medianNet(paychecks: readonly Paycheck[]): Money | undefined {
  if (paychecks.length === 0) return undefined
  const sorted = [...paychecks].sort((a, b) => a.net.minor - b.net.minor)
  return sorted[Math.floor((sorted.length - 1) / 2)]?.net
}

interface AverageNet {
  readonly amount: Money | undefined
  /** How many slips the average is of. Shown with it: an average of two is not an average. */
  readonly sampleSize: number
  /** Months left out for being irregular. Named so the UI can say "excluding 1 bonus month". */
  readonly excluded: number
}

/**
 * The mean net of the most recent `months` slips, rounded half-up to the agora.
 * Bonus months are excluded only by the flag the user confirmed, never by
 * suspicion; the sample size comes back because a missing month is information.
 */
export function averageNet(
  paychecks: readonly Paycheck[],
  months: number,
  options?: { readonly includeIrregular?: boolean },
): AverageNet {
  const recent = sortByPeriodDescending(paychecks).slice(0, Math.max(0, months))
  const included = options?.includeIrregular === true
    ? recent
    : recent.filter((paycheck) => !paycheck.isIrregular)

  const first = included[0]
  if (first === undefined) {
    return { amount: undefined, sampleSize: 0, excluded: recent.length }
  }

  const total = sum(
    included.map((paycheck) => paycheck.net),
    first.net.currency,
  )
  const n = included.length
  const magnitude = Math.floor((Math.abs(total.minor) * 2 + n) / (n * 2))

  return {
    amount: money(total.minor < 0 ? -magnitude : magnitude, total.currency),
    sampleSize: n,
    excluded: recent.length - n,
  }
}

interface YearToDate {
  readonly gross: Money
  readonly net: Money
  readonly tax: Money
  readonly savings: Money
  readonly totalCompensation: Money
  /** How many slips are in it. A year with four slips is a partial year and says so. */
  readonly paychecks: number
}

/**
 * Gross, net, tax and payroll savings for one calendar year, by salary
 * **period** rather than payment date: a December salary paid in January is
 * December's everywhere in the app.
 */
export function yearToDate(
  entries: readonly PaycheckWithLines[],
  year: number,
  types: readonly DeductionType[],
  currency: CurrencyCode,
): YearToDate {
  const inYear = entries.filter((entry) => entry.paycheck.period.year === year)

  return {
    gross: sum(inYear.map((entry) => entry.paycheck.gross), currency),
    net: sum(inYear.map((entry) => entry.paycheck.net), currency),
    tax: sum(inYear.map((entry) => taxTotal(entry, types)), currency),
    savings: sum(inYear.map((entry) => payrollSavings(entry, types).total), currency),
    totalCompensation: sum(inYear.map((entry) => totalCompensation(entry)), currency),
    paychecks: inYear.length,
  }
}

type WaterfallStepKind = 'GROSS' | 'DEDUCTION' | 'UNEXPLAINED' | 'NET'

/**
 * One step of the gross→net waterfall. `amount` is always a **magnitude**; the
 * direction is the kind, plus `isAddBack` for the one step that can go either way.
 */
export interface WaterfallStep {
  readonly kind: WaterfallStepKind
  /** The line this step is. Absent on the two ends and on the unexplained step. */
  readonly lineId: string | undefined
  readonly deductionTypeId: string | undefined
  readonly amount: Money
  /** True when the unexplained step puts money back rather than taking it out. */
  readonly isAddBack: boolean
  /** What is left after this step. The last one is the net, exactly. */
  readonly runningTotal: Money
}

/**
 * Gross to net as the steps between them (docs/packs/ledger/f04).
 *
 * The steps always sum to net: what the itemization does not account for is an
 * explicit `UNEXPLAINED` step, `isAddBack` when negative. Only net-reducing,
 * non-zero lines with a known type are steps; the employer's side never touched net.
 */
export function grossToNetSteps(
  entry: PaycheckWithLines,
  types: readonly DeductionType[],
): readonly WaterfallStep[] {
  const { gross, net } = entry.paycheck
  const currency = gross.currency
  const byId = new Map(types.map((type) => [type.id, type]))

  const steps: WaterfallStep[] = [
    {
      kind: 'GROSS',
      lineId: undefined,
      deductionTypeId: undefined,
      amount: gross,
      isAddBack: false,
      runningTotal: gross,
    },
  ]

  let running = gross.minor
  for (const line of entry.lines) {
    const type = byId.get(line.deductionTypeId)
    if (type === undefined || !type.reducesNet || line.employeeAmount.minor === 0) continue

    running -= line.employeeAmount.minor
    steps.push({
      kind: 'DEDUCTION',
      lineId: line.id,
      deductionTypeId: line.deductionTypeId,
      amount: line.employeeAmount,
      isAddBack: false,
      runningTotal: money(running, currency),
    })
  }

  const delta = reconciliationDelta(entry, types)
  if (delta.minor !== 0) {
    running -= delta.minor
    steps.push({
      kind: 'UNEXPLAINED',
      lineId: undefined,
      deductionTypeId: undefined,
      amount: abs(delta),
      isAddBack: delta.minor < 0,
      runningTotal: money(running, currency),
    })
  }

  steps.push({
    kind: 'NET',
    lineId: undefined,
    deductionTypeId: undefined,
    amount: net,
    isAddBack: false,
    runningTotal: net,
  })

  return steps
}

interface NetPoint {
  readonly period: YearMonth
  /** Nothing recorded for this month. A gap is information (docs/packs/ledger/f04). */
  readonly net: Money | undefined
}

/**
 * Net by salary month over a window, gaps included and drawn as breaks.
 *
 * Two slips in one month are summed (a second job, a bonus); irregular months
 * are kept — only the averages leave bonuses out. `months` is a maximum: empty
 * months before the first slip are dropped, so the gaps left mean something.
 */
export function netTrend(
  paychecks: readonly Paycheck[],
  months: number,
  endingAt: YearMonth,
): readonly NetPoint[] {
  const points: NetPoint[] = []

  for (let step = Math.max(0, months) - 1; step >= 0; step -= 1) {
    const period = addMonths(endingAt, -step)
    const inMonth = paychecks.filter(
      (paycheck) =>
        paycheck.period.year === period.year && paycheck.period.month === period.month,
    )
    const first = inMonth[0]

    points.push({
      period,
      net:
        first === undefined
          ? undefined
          : sum(
              inMonth.map((paycheck) => paycheck.net),
              first.net.currency,
            ),
    })
  }

  const first = points.findIndex((point) => point.net !== undefined)
  return first <= 0 ? points : points.slice(first)
}

/** Which salary months in a range have no slip at all — docs/packs/ledger/f04's "a gap is information". */
export function missingPeriods(
  paychecks: readonly Paycheck[],
  from: YearMonth,
  to: YearMonth,
): readonly YearMonth[] {
  if (compareYearMonths(from, to) > 0) return []

  const present = new Set(
    paychecks.map((paycheck) => `${paycheck.period.year}-${paycheck.period.month}`),
  )
  const gaps: YearMonth[] = []

  for (
    let period: YearMonth = from;
    compareYearMonths(period, to) <= 0;
    period = addMonths(period, 1)
  ) {
    if (!present.has(`${period.year}-${period.month}`)) gaps.push(period)
  }

  return gaps
}

/**
 * Saving deduction types on a slip that say nothing about what they pay into
 * (D-170). Unlinked, a pension line produces no expected contribution, and
 * every fund surface reads as a missing document rather than a missing link.
 * Only types some slip carries; a goal or a debt behind one answers it too.
 */
export function unlinkedSavingTypes(
  types: readonly DeductionType[],
  entries: readonly PaycheckWithLines[],
): readonly DeductionType[] {
  const used = new Set(entries.flatMap((entry) => entry.lines.map((line) => line.deductionTypeId)))
  return types.filter(
    (type) =>
      type.countsAsSaving &&
      used.has(type.id) &&
      type.linkedFundId === undefined &&
      type.linkedSavingGoalId === undefined &&
      type.linkedDebtId === undefined,
  )
}

/**
 * A slip in four parts (D-620): taxes (`taxTotal`), funds (the employee side of
 * `payrollSavings`), *other*, and the net. *Other* is the remainder, so the parts
 * always come back to the gross exactly, and it may be negative.
 */
interface SlipParts {
  readonly gross: Money
  readonly tax: Money
  readonly saved: Money
  readonly other: Money
  readonly net: Money
}

export function slipParts(entry: PaycheckWithLines, types: readonly DeductionType[]): SlipParts {
  const { gross, net } = entry.paycheck
  const tax = taxTotal(entry, types)
  const saved = payrollSavings(entry, types).employee
  const other = money(gross.minor - net.minor - tax.minor - saved.minor, gross.currency)
  return { gross, tax, saved, other, net }
}

/** One deduction type's total over some slips: the employee's side, and the employer's beside it. */
interface TypeTotal {
  readonly deductionTypeId: string
  readonly employee: Money
  readonly employer: Money
}

/** Which lines are taxes: income tax, national insurance and health (docs/packs/ledger/05). */
export function isTaxType(type: Pick<DeductionType, 'kind'>): boolean {
  return TAX_KINDS.includes(type.kind)
}

/**
 * Each deduction type's total over the slips given (D-620), in the types'
 * order, for the types `pick` keeps. A type no slip carries is left out; a line
 * whose type is gone is not counted.
 */
export function totalsByType(
  entries: readonly PaycheckWithLines[],
  types: readonly DeductionType[],
  pick: (type: DeductionType) => boolean,
  currency: CurrencyCode,
): readonly TypeTotal[] {
  const totals: TypeTotal[] = []
  for (const type of types) {
    if (!pick(type)) continue
    const lines = entries
      .filter((entry) => entry.paycheck.gross.currency === currency)
      .flatMap((entry) => entry.lines.filter((line) => line.deductionTypeId === type.id))
    if (lines.length === 0) continue
    totals.push({
      deductionTypeId: type.id,
      employee: sum(lines.map((line) => line.employeeAmount), currency),
      employer: sum(lines.flatMap((line) => (line.employerAmount === undefined ? [] : [line.employerAmount])), currency),
    })
  }
  return totals
}
