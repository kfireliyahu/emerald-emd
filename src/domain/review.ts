/**
 * What a person is shown before a read payslip or fund report is written.
 *
 * - The surface separates what the app can check from what only a human can (D-138):
 *   a real run passed both proofs with every employer amount on a two-figure row dropped.
 * - `figures` carry whether the document's arithmetic vouches for them; `rows` are never proved.
 * - `doubts` name everything worth a second look above the one accept (D-092).
 * - Decides nothing and writes nothing.
 */

import {
  add,
  formatMoney,
  money,
  zero,
  type CurrencyCode,
  type Money,
} from '@/core/money.ts'
import { applyBasisPoints, formatPercent } from '@/core/percent.ts'
import { normalizeHeader } from '@/core/text.ts'
import { compareDates, toISODate, type LocalDate, type YearMonth } from '@/core/time.ts'
import type {
  FundBalanceSnapshot,
  FundReportAccountFacts,
  FundReportProof,
  FundReportReading,
  ReadDeposit,
} from '@/domain/model/funds.ts'
import type { DeductionType, PayslipReading } from '@/domain/model/paycheck.ts'

/** One equation the document ran on itself, and what it came to. */
interface ReviewCheck {
  readonly label: string
  /** Absent when the slip does not print what the equation needs. */
  readonly delta: Money | undefined
  readonly passed: boolean
}

/**
 * One headline figure and whether the document's own arithmetic vouches for it.
 * On a payslip `proved` is all or nothing: its equations run over all three
 * figures together, so a failure says nothing about which one moved.
 */
interface ReviewFigure {
  readonly field: string
  readonly label: string
  /** Absent when the document printed nothing there — listed anyway, so the blank takes the answer (D-205). */
  readonly amount: Money | undefined
  readonly proved: boolean
}

/**
 * One line of the deductions table. `label` is read off the page, never copied
 * by a model (D-137); `deductionTypeId` is a person's earlier naming (D-145) or
 * an exact vocabulary match, never a model's answer.
 */
export interface ReviewRow {
  readonly field: string
  readonly line: number
  readonly label: string
  /**
   * False when the font maps its glyphs to the wrong Unicode — a real slip's
   * `ToUnicode` map was Latin boilerplate over Hebrew shapes (D-144). The anchor
   * still keeps the raw text.
   */
  readonly labelIsReadable: boolean
  /**
   * Optional, not `Money | undefined`: a dash in the employee cell is no amount,
   * where a missing employer column is no column (`exactOptionalPropertyTypes`).
   */
  readonly employee?: Money
  readonly employer?: Money
  readonly basis?: Money
  readonly deductionTypeId: string | undefined
}

/** Something worth a second look, named above the accept rather than under it. */
interface Doubt {
  readonly field: string
  readonly message: string
}

export interface PayslipReview {
  readonly reconciles: boolean
  readonly checks: readonly ReviewCheck[]
  /** Gross, what was deducted, and net — always listed, each saying whether it is proved. */
  readonly figures: readonly ReviewFigure[]
  readonly rows: readonly ReviewRow[]
  /** The employer's side. Read, worth knowing, and checked by nothing (D-138). */
  readonly employerTotal: Money
  readonly salaryMonth: YearMonth | undefined
  readonly payDate: LocalDate | undefined
  readonly doubts: readonly Doubt[]
}

/**
 * Latin-1 supplement, IPA, general punctuation, arrows and maths — where a
 * misread encoding lands. Some are letters (µ, ø, æ), so this is asked first.
 */
const SYMBOL_BLOCK = /[\u00a0-\u02ff\u2000-\u23ff]/

/**
 * Is this label a word, or a font's mistake about its glyphs? At least two
 * symbol-block characters, outnumbering everything legible, is a mistake.
 */
export function isReadable(label: string): boolean {
  let legible = 0
  let symbols = 0
  for (const character of label) {
    if (/\s/.test(character)) continue
    if (SYMBOL_BLOCK.test(character)) symbols++
    else if (/[\p{L}0-9]/u.test(character)) legible++
  }
  return !(symbols >= 2 && symbols > legible)
}

/**
 * The deduction type a row's label names exactly — Hebrew name first, then
 * English. Never fuzzy: `פנסיה` and `פנסיה מעסיק` are different lines on one
 * slip, and bridging them reconciles and is wrong.
 */
export function proposeDeductionType(
  label: string,
  types: readonly DeductionType[],
): string | undefined {
  const wanted = normalizeHeader(label)
  if (wanted === '') return undefined

  for (const type of types) {
    if (type.hebrewName !== undefined && normalizeHeader(type.hebrewName) === wanted) return type.id
  }
  for (const type of types) {
    if (normalizeHeader(type.name) === wanted) return type.id
  }
  return undefined
}

/**
 * What a deduction row is: what a person named it on this format (D-145), else
 * an exact name match, else nothing — a question, not a guess. A named type
 * since deleted counts as unnamed.
 */
function resolveDeductionType(
  field: string,
  label: string,
  types: readonly DeductionType[],
  named: ReadonlyMap<string, string> | undefined,
): string | undefined {
  const remembered = named?.get(field)
  if (remembered !== undefined && types.some((type) => type.id === remembered)) return remembered
  return proposeDeductionType(label, types)
}

/**
 * Turn a reading into what a person is shown. `named` is the format's stored
 * deduction names with anything named on the surface laid over them.
 */
export function reviewPayslip(
  reading: PayslipReading,
  types: readonly DeductionType[],
  currency: CurrencyCode = 'ILS',
  named?: ReadonlyMap<string, string>,
): PayslipReview {
  const checks: ReviewCheck[] = [
    {
      label: 'gross − deductions − net',
      delta: reading.delta,
      passed: reading.delta?.minor === 0,
    },
    {
      label: 'deductions against the total the slip prints',
      delta: reading.statedTotalDelta,
      // No printed total means the check did not run — not a pass.
      passed: reading.statedTotalDelta?.minor === 0,
    },
  ]

  const rows: ReviewRow[] = reading.deductions.map((entry) => ({
    field: entry.field,
    line: entry.line,
    label: entry.label,
    labelIsReadable: isReadable(entry.label),
    ...(entry.employee === undefined ? {} : { employee: entry.employee }),
    ...(entry.employer === undefined ? {} : { employer: entry.employer }),
    ...(entry.basis === undefined ? {} : { basis: entry.basis }),
    deductionTypeId: resolveDeductionType(entry.field, entry.label, types, named),
  }))

  const employerTotal = reading.deductions.reduce(
    (total, entry) => (entry.employer === undefined ? total : add(total, entry.employer)),
    zero(currency),
  )

  return {
    reconciles: reading.reconciles,
    checks,
    figures: figuresOf(reading),
    rows,
    employerTotal,
    salaryMonth: reading.salaryMonth,
    payDate: reading.payDate,
    doubts: doubtsIn(reading, rows, employerTotal),
  }
}

/**
 * The three figures, always all three: a failed check changes what is claimed
 * about each, never whether it appears, and a blank is where the correction goes.
 */
function figuresOf(reading: PayslipReading): readonly ReviewFigure[] {
  const proved = reading.reconciles
  return [
    { field: 'grossLine', label: 'Gross', amount: reading.gross, proved: proved && reading.gross !== undefined },
    {
      field: 'employeeDeductionsTotalLine',
      label: 'Deducted from you',
      amount: reading.statedDeductionsTotal,
      proved: proved && reading.statedDeductionsTotal !== undefined,
    },
    { field: 'netLine', label: 'Net', amount: reading.net, proved: proved && reading.net !== undefined },
  ]
}

/**
 * Everything worth saying, most consequential first. The employer column is
 * always said when there is one: nothing checks it, and it looks fine.
 */
function doubtsIn(
  reading: PayslipReading,
  rows: readonly ReviewRow[],
  employerTotal: Money,
): readonly Doubt[] {
  const doubts: Doubt[] = []

  if (reading.gross === undefined) {
    doubts.push({ field: 'grossLine', message: 'Nothing was read as the gross.' })
  }
  if (reading.net === undefined) {
    doubts.push({ field: 'netLine', message: 'Nothing was read as the net.' })
  }

  if (reading.delta !== undefined && reading.delta.minor !== 0) {
    doubts.push({
      field: 'delta',
      message:
        `The slip does not add up: gross minus the deductions minus net leaves ` +
        `${formatMoney(reading.delta)}. A line was read wrongly, or one is missing.`,
    })
  }
  if (reading.statedTotalDelta !== undefined && reading.statedTotalDelta.minor !== 0) {
    doubts.push({
      field: 'statedTotalDelta',
      message:
        `The deduction lines come to ${formatMoney(reading.statedTotalDelta)} more than the ` +
        `total the slip itself prints.`,
    })
  } else if (reading.statedDeductionsTotal === undefined) {
    doubts.push({
      field: 'employeeDeductionsTotalLine',
      message:
        'The slip prints no total for what was deducted, so only one of the two checks ran.',
    })
  }

  for (const entry of reading.unresolved) {
    doubts.push({
      field: entry.field,
      message: `${fieldName(entry.field)}: ${entry.reason}.`,
    })
  }

  for (const entry of reading.borrowed) {
    doubts.push({
      field: `${entry.field}:borrowed`,
      message:
        `${fieldName(entry.field)} was named on line ${entry.named}, which carries only its name — ` +
        `the figure was taken from line ${entry.used} beside it.`,
    })
  }

  const unnamed = rows.filter((row) => row.deductionTypeId === undefined)
  if (unnamed.length > 0) {
    doubts.push({
      field: 'deductionTypes',
      message:
        `${unnamed.length === 1 ? 'One line has' : `${unnamed.length} lines have`} no deduction ` +
        `type in this document by that name. Name them below, and this format will read them ` +
        `the same way every month.`,
    })
  }

  if (reading.salaryMonth === undefined) {
    doubts.push({
      field: 'salaryMonthLine',
      message: 'No salary month was read. Set it before saving — a slip filed under the wrong month is wrong.',
    })
  }
  if (reading.payDate === undefined) {
    doubts.push({ field: 'payDateLine', message: 'No payment date was read.' })
  }

  if (employerTotal.minor !== 0) {
    doubts.push({
      field: 'employerTotal',
      message:
        `${formatMoney(employerTotal)} of employer contributions was read. Nothing on the slip ` +
        `checks that figure — both proofs are equations over your own column — so it is worth ` +
        `comparing against the page.`,
    })
  }

  return doubts
}

/** The label a field is known by on the surface, for a message about it. */
function fieldName(field: string): string {
  const match = /^deduction\[(\d+)\]$/.exec(field)
  if (match?.[1] !== undefined) return `Deduction line ${Number(match[1]) + 1}`
  switch (field) {
    case 'grossLine':
      return 'The gross'
    case 'netLine':
      return 'The net'
    case 'employeeDeductionsTotalLine':
      return 'The deductions total'
    case 'salaryMonthLine':
      return 'The salary month'
    case 'payDateLine':
      return 'The payment date'
    default:
      return field
  }
}


/* --------------------------------------------------------- a fund report */

export interface ReportReview {
  readonly proof: FundReportProof
  /** What the report says about the fund itself and the document does not (D-152). */
  readonly account: FundReportAccountFacts
  /** Both equations, listed whether or not the report printed enough to run them. */
  readonly checks: readonly ReviewCheck[]
  /**
   * Every figure in the order a report prints them. `proved` is per figure
   * here, unlike a payslip: a report's equations cover different figures.
   */
  readonly figures: readonly ReviewFigure[]
  /** The deposit table row by row, as it will be saved (D-153); a late deposit shows only per row. */
  readonly deposits: readonly ReadDeposit[]
  /**
   * Whether the rows' amounts add up to what was paid in — never their months
   * or dates. Undefined without a table or a deposits figure.
   */
  readonly depositsAddUp: boolean | undefined
  readonly asOfDate: LocalDate | undefined
  readonly doubts: readonly Doubt[]
}

const REPORT_LABEL: Readonly<Record<string, string>> = {
  closingBalance: 'Balance',
  openingBalance: 'Opening balance',
  deposits: 'Paid in',
  fees: 'Fees charged',
  yield: 'Earned',
  employeeComponent: 'Your contributions',
  employerComponent: 'Employer contributions',
  severanceComponent: 'Severance',
}

/** The order a report prints them, which is the order the form asks for them. */
const REPORT_ORDER = [
  'closingBalance',
  'openingBalance',
  'deposits',
  'yield',
  'fees',
  'employeeComponent',
  'employerComponent',
  'severanceComponent',
] as const

/**
 * What a person is shown before a read fund report becomes a reading. Most
 * reports are `unchecked`, so the doubts carry most of it; a missing fee is
 * always a doubt.
 */
export function reviewFundReport(
  reading: FundReportReading,
  /** The reading this document would follow, if the fund has one. */
  previousAsOf?: LocalDate | undefined,
): ReportReview {
  // Within the report's own rounding, not exactly zero: seven figures rounded
  // to the shekel cannot add to nothing (D-152).
  const slack = reading.tolerance?.minor ?? 0
  const period: ReviewCheck = {
    label:
      reading.charges.length + reading.adjustments.length > 0
        ? 'opening + paid in + earned − fees − costs = balance'
        : 'opening + paid in + earned − fees = balance',
    delta: reading.periodDelta,
    passed: reading.periodDelta !== undefined && Math.abs(reading.periodDelta.minor) <= slack,
  }
  const components: ReviewCheck = {
    label: 'the three components add up to the balance',
    delta: reading.componentDelta,
    passed: reading.componentDelta?.minor === 0,
  }
  // The third equation (D-153). Listed whether or not it ran.
  const depositTable: ReviewCheck = {
    label: 'the deposit table adds up to what was paid in',
    delta: reading.depositTableDelta,
    passed:
      reading.depositTableDelta !== undefined &&
      Math.abs(reading.depositTableDelta.minor) <= slack,
  }

  const inPeriodProof = new Set(['closingBalance', 'openingBalance', 'deposits', 'yield', 'fees'])
  const inComponentProof = new Set([
    'closingBalance',
    'employeeComponent',
    'employerComponent',
    'severanceComponent',
  ])

  // All eight, always: a figure not drawn cannot be corrected.
  const figures: ReviewFigure[] = []
  for (const field of REPORT_ORDER) {
    const amount = reading[field]
    const proved =
      amount !== undefined &&
      ((period.passed && inPeriodProof.has(field)) ||
        (components.passed && inComponentProof.has(field)) ||
        (depositTable.passed && field === 'deposits'))
    figures.push({ field, label: REPORT_LABEL[field] ?? field, amount, proved })
  }
  // Costs and adjustments, listed rather than folded into the fee: an
  // insurance cost is not a management fee (D-152).
  reading.charges.forEach((amount, index) =>
    figures.push({ field: `charge[${index}]`, label: 'Cost', amount, proved: period.passed }),
  )
  reading.adjustments.forEach((amount, index) =>
    figures.push({
      field: `adjustment[${index}]`,
      label: 'Adjustment',
      amount,
      proved: period.passed,
    }),
  )
  if (reading.expectedPension !== undefined) {
    figures.push({
      field: 'expectedPension',
      label: 'Projected pension, monthly',
      amount: reading.expectedPension,
      proved: false,
    })
  }

  const doubts: Doubt[] = []

  // The rows are checked for money only (D-138): each one's salary month is
  // what later reconciliation keys on and nothing checks it, so it is said even
  // when the table adds up.
  if (reading.depositRows.length > 0) {
    doubts.push({
      field: 'depositRows',
      message:
        `${reading.depositRows.length} deposits were read off the table. ` +
        (depositTable.delta === undefined
          ? 'Nothing on the report checks them. '
          : depositTable.passed
            ? 'Their amounts add up to what the report says was paid in. '
            : `Their amounts are ${formatMoney(depositTable.delta)} away from what the report ` +
              'says was paid in, so a row was misread or one was missed. ') +
        'Which salary month each one is for is checked by nothing at all, and it is what every ' +
        'later deposit check is keyed on — read the months against the page.',
    })
  }
  const monthless = reading.depositRows.filter((row) => row.salaryMonth === undefined).length
  if (monthless > 0) {
    doubts.push({
      field: 'depositMonths',
      message:
        `${monthless} of the deposits carry no salary month, so they count towards the total and ` +
        'towards no month. If the table has a salary-month column, the format is not reading it.',
    })
  }

  if (reading.proof === 'unchecked') {
    doubts.push({
      field: 'proof',
      message:
        'Nothing on this report checks these figures against each other — it does not print ' +
        'enough for any of its equations to run. Read them against the page before you save.',
    })
  }
  if (period.delta !== undefined && !period.passed) {
    doubts.push({
      field: 'periodDelta',
      message:
        'The period does not add up: opening plus what was paid in and earned, less the fees and ' +
        `costs, is ${formatMoney(period.delta)} away from the closing balance.`,
    })
  }
  if (components.delta !== undefined && !components.passed) {
    doubts.push({
      field: 'componentDelta',
      message: `The three components are ${formatMoney(components.delta)} away from the balance.`,
    })
  }
  if (reading.closingBalance === undefined) {
    doubts.push({
      field: 'closingBalance',
      message: 'No balance was read at all, which is the one figure a report exists to state.',
    })
  }
  if (reading.fees === undefined) {
    doubts.push({
      field: 'fees',
      message:
        'No management fee was read. If the report prints one, it is worth adding by hand — the ' +
        'fee is the figure this app exists to keep in front of you.',
    })
  }
  if (reading.deposits === undefined) {
    doubts.push({
      field: 'deposits',
      message:
        'No deposit total was read. Without it this reading cannot be compared against what your ' +
        'payslips say was sent.',
    })
  }

  // An Israeli quarterly statement is year-to-date: "paid in" covers its own
  // period, not the window since the last reading, so two in a year
  // double-count (D-152).
  if (reading.periodStart !== undefined) {
    const covers = `${toISODate(reading.periodStart)} to ${
      reading.asOfDate === undefined ? 'the report’s date' : toISODate(reading.asOfDate)
    }`
    doubts.push({
      field: 'periodStart',
      message:
        `This report covers ${covers}. Everything in the movements above is for that whole ` +
        'period — so if you already have a reading inside it, what was paid in and charged is ' +
        'counted from the report’s start, not from that reading.',
    })
  }

  if (previousAsOf !== undefined && reading.periodStart !== undefined) {
    if (compareDates(reading.periodStart, previousAsOf) <= 0) {
      doubts.push({
        field: 'overlap',
        message:
          `Your last reading is dated ${toISODate(previousAsOf)}, which is inside this report’s ` +
          'period. Saving both leaves the same deposits counted twice — either correct what is ' +
          'paid in below, or delete the earlier reading.',
      })
    }
  }

  // How much of the fee the deposit rate explains: the nearest thing to a
  // check on the fee.
  const depositRate = reading.account.feeOnDepositBasisPoints
  if (depositRate !== undefined && reading.deposits !== undefined && reading.fees !== undefined) {
    const onDeposits = money(
      applyBasisPoints(reading.deposits.minor, depositRate),
      reading.deposits.currency,
    )
    doubts.push({
      field: 'feeRate',
      message:
        `At ${formatPercent(depositRate, { digits: 2 })} of the ${formatMoney(reading.deposits)} paid in, the ` +
        `deposit fee alone accounts for ${formatMoney(onDeposits)} of the ` +
        `${formatMoney(reading.fees)} charged. The rest is the fee on the balance.`,
    })
  }

  for (const entry of reading.borrowed) {
    doubts.push({
      field: entry.field,
      message:
        `${REPORT_LABEL[stripLine(entry.field)] ?? entry.field} was taken from line ${entry.used}, ` +
        `beside the line ${entry.named} the template names — a boxed figure whose name and number ` +
        'are printed apart.',
    })
  }
  for (const entry of reading.unresolved) {
    doubts.push({
      field: entry.field,
      message: `${REPORT_LABEL[stripLine(entry.field)] ?? entry.field}: ${entry.reason}.`,
    })
  }

  return {
    proof: reading.proof,
    account: reading.account,
    checks: [period, components, depositTable],
    figures,
    deposits: reading.depositRows,
    depositsAddUp: depositTable.delta === undefined ? undefined : depositTable.passed,
    asOfDate: reading.asOfDate,
    doubts,
  }
}

/** `closingBalanceLine` is the template's name for what the reading calls `closingBalance`. */
function stripLine(field: string): string {
  return field.endsWith('Line') ? field.slice(0, -'Line'.length) : field
}

/**
 * The reading as a snapshot draft. A figure not printed stays undefined — not
 * stated is not zero. Only the balance falls back, since the form needs one.
 */
export function snapshotFromReport(
  reading: FundReportReading,
  fundAccountId: string,
  fallbackDate: LocalDate,
  currency: CurrencyCode = 'ILS',
): FundBalanceSnapshot {
  return {
    id: 'new',
    fundAccountId,
    asOfDate: reading.asOfDate ?? fallbackDate,
    totalBalance: reading.closingBalance ?? zero(currency),
    employeeComponent: reading.employeeComponent,
    employerComponent: reading.employerComponent,
    severanceComponent: reading.severanceComponent,
    depositsSincePrevious: reading.deposits,
    feesChargedSincePrevious: reading.fees,
    returnSincePrevious: reading.yield,
    depositGapAcknowledged: false,
    // Everything the report stated that has no column of its own (D-152).
    note: reportNote(reading),
  }
}

/**
 * A fact the report states about the fund that differs from the document
 * (D-152) — proposed, never applied here.
 */
export interface AccountChange {
  readonly field: 'feeOnDepositBasisPoints' | 'feeOnAccumulationBasisPoints' | 'investmentTrack' | 'employerName'
  readonly label: string
  /** What the document says today, in words. Absent when it says nothing. */
  readonly from: string | undefined
  readonly to: string
}

/** What a person typed over, keyed by field. Text, because a rate is typed as `1.00%`. */
export type AccountEdits = Partial<Record<AccountChange['field'], string>>

/**
 * The facts as they will be written, what the user typed laid over what was
 * read. `1.00%`, `1.00` and `1%` are all 100 basis points; a cleared field is
 * dropped, never a fee of zero.
 */
export function editedFacts(
  facts: FundReportAccountFacts,
  edits: AccountEdits,
): FundReportAccountFacts {
  const rate = (text: string | undefined): number | undefined => {
    if (text === undefined) return undefined
    const trimmed = text.replace('%', '').trim()
    // `Number('')` is 0: a blank box would write a fee of nothing.
    if (trimmed === '') return undefined
    const value = Number(trimmed)
    return Number.isFinite(value) ? Math.round(value * 100) : undefined
  }

  const deposit = rate(edits.feeOnDepositBasisPoints) ?? facts.feeOnDepositBasisPoints
  const accumulation =
    rate(edits.feeOnAccumulationBasisPoints) ?? facts.feeOnAccumulationBasisPoints
  const track = edits.investmentTrack?.trim() ?? facts.investmentTrack
  const employer = edits.employerName?.trim() ?? facts.employerName

  return {
    ...(deposit === undefined ? {} : { feeOnDepositBasisPoints: deposit }),
    ...(accumulation === undefined ? {} : { feeOnAccumulationBasisPoints: accumulation }),
    ...(track === undefined || track === '' ? {} : { investmentTrack: track }),
    ...(employer === undefined || employer === '' ? {} : { employerName: employer }),
  }
}

const ACCOUNT_LABEL: Readonly<Record<AccountChange['field'], string>> = {
  feeOnDepositBasisPoints: 'Fee on deposits',
  feeOnAccumulationBasisPoints: 'Fee on the balance',
  investmentTrack: 'Investment track',
  employerName: 'Employer',
}

export function accountChanges(
  facts: FundReportAccountFacts,
  fund: {
    readonly fees: { readonly onDepositBasisPoints?: number | undefined; readonly onAccumulationBasisPoints?: number | undefined }
    readonly investmentTrack?: string | undefined
    readonly employerName?: string | undefined
  },
): readonly AccountChange[] {
  const changes: AccountChange[] = []

  const rate = (
    field: 'feeOnDepositBasisPoints' | 'feeOnAccumulationBasisPoints',
    read: number | undefined,
    held: number | undefined,
  ): void => {
    if (read === undefined || read === held) return
    changes.push({
      field,
      label: ACCOUNT_LABEL[field],
      from: held === undefined ? undefined : formatPercent(held, { digits: 2 }),
      to: formatPercent(read, { digits: 2 }),
    })
  }

  const text = (
    field: 'investmentTrack' | 'employerName',
    read: string | undefined,
    held: string | undefined,
  ): void => {
    if (read === undefined || read === '' || read === held) return
    changes.push({
      field,
      label: ACCOUNT_LABEL[field],
      from: held === undefined || held === '' ? undefined : held,
      to: read,
    })
  }

  rate('feeOnDepositBasisPoints', facts.feeOnDepositBasisPoints, fund.fees.onDepositBasisPoints)
  rate(
    'feeOnAccumulationBasisPoints',
    facts.feeOnAccumulationBasisPoints,
    fund.fees.onAccumulationBasisPoints,
  )
  text('investmentTrack', facts.investmentTrack, fund.investmentTrack)
  text('employerName', facts.employerName, fund.employerName)

  return changes
}

/** Everything the report stated that has no column of its own, as one line of note (D-152). */
function reportNote(reading: FundReportReading): string | undefined {
  const parts: string[] = []
  if (reading.periodStart !== undefined && reading.asOfDate !== undefined) {
    parts.push(`Covers ${toISODate(reading.periodStart)} to ${toISODate(reading.asOfDate)}`)
  }
  if (reading.expectedPension !== undefined) {
    parts.push(`Projected pension ${formatMoney(reading.expectedPension)}/mo`)
  }
  if (reading.account.investmentTrack !== undefined) {
    parts.push(`Track: ${reading.account.investmentTrack}`)
  }
  for (const charge of reading.charges) {
    parts.push(`Cost ${formatMoney(charge)}`)
  }
  for (const adjustment of reading.adjustments) {
    parts.push(`Adjustment ${formatMoney(adjustment)}`)
  }
  return parts.length === 0 ? undefined : parts.join(' · ')
}
