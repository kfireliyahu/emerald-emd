/**
 * Executing a fund-report template — pension, hishtalmut, provident, savings. A model said
 * where each figure is (`modelTasks.ts`); this reads what is there, with no model reachable.
 *
 * A report carries up to three proofs, often none: the period (opening + deposits + yield −
 * fees = closing), the components (employee + employer + severance = closing) and the deposit
 * table (rows sum to deposits, D-153). So a reading is `proved`, `failed` or `unchecked`, and
 * the person is the check where nothing else is (D-138). A line whose only figure carries `%`
 * is no figure: a return rate read as money passes a report with no other proof.
 */

import {
  abs,
  add,
  fromMajorUnits,
  money,
  subtract,
  zero,
  type CurrencyCode,
  type Money,
} from '@/core/money.ts'
import type { LocalDate } from '@/core/time.ts'
import {
  resolveFundReportLines,
  type FundReportLines,
  type ResolvedField,
  type ResolvedTemplate,
} from '@/domain/modelTasks.ts'
import type {
  FundReportAccountFacts,
  FundReportProof,
  FundReportReading,
  ReadDeposit,
} from '@/domain/model/funds.ts'
import {
  anchorsOf,
  type DepositTableAnchor,
  type FundReportTemplate,
} from '@/domain/model/templates.ts'

import { readDepositRows } from './depositTable.ts'
import { anchorFields, resolveAnchorLine, resolveAnchors } from './labelTemplate.ts'
import { readSingleAmount } from './payslipTemplate.ts'
import { parseAmountText, parseDateText } from './normalize.ts'

/** Read one report through a **stored** template — the rung with no model on it. */
export function readAnchoredFundReport(
  template: FundReportTemplate,
  text: string,
  currency: CurrencyCode = 'ILS',
): FundReportReading {
  return readResolvedReport(
    resolveAnchors(anchorsOf(template), text),
    currency,
    depositsFromAnchor(template.depositTable, text, currency),
  )
}

/** And through a derivation that is still line numbers. */
export function readFundReport(
  template: FundReportLines,
  text: string,
  currency: CurrencyCode = 'ILS',
): FundReportReading {
  const header = template.depositTableHeaderLine
  const columns = template.depositColumns ?? []
  const rows =
    header === undefined || columns.length === 0
      ? []
      : readDepositRows(text, header, columns, currency).rows
  return readResolvedReport(resolveFundReportLines(template, text), currency, rows)
}

/**
 * The deposit rows a stored template finds. The heading is located by label alone
 * (`resolveAnchorLine`), skipping the no-digit guard every figure field passes, since here the
 * headings are what is wanted (D-153).
 */
function depositsFromAnchor(
  table: DepositTableAnchor | undefined,
  text: string,
  currency: CurrencyCode,
): readonly ReadDeposit[] {
  if (table === undefined || table.columns.length === 0) return []
  const header = resolveAnchorLine(table.header, text)
  if (header === undefined) return []
  return readDepositRows(text, header, table.columns, currency).rows
}

/**
 * The figures from a template already pointed at this document's lines. Both routes meet here:
 * a template's worth is what its reading proves, not where it came from.
 */
function readResolvedReport(
  resolved: ResolvedTemplate,
  currency: CurrencyCode = 'ILS',
  depositRows: readonly ReadDeposit[] = [],
): FundReportReading {
  const at = (field: string): ResolvedField | undefined =>
    resolved.fields.find((entry) => entry.field === field)

  const amount = (field: string): Money | undefined => {
    const found = at(field)
    if (found === undefined) return undefined
    const value = readReportAmount(found.text)
    return value === undefined ? undefined : fromMajorUnits(value, currency)
  }

  /**
   * A charge is a magnitude, whatever the sign: one real report prints `-295` where another
   * prints `226.77`, and reading the sign put a correct report ₪921 out (D-152).
   */
  const charge = (field: string): Money | undefined => {
    const value = amount(field)
    return value === undefined ? undefined : abs(value)
  }

  const closingBalance = amount('closingBalanceLine')
  const openingBalance = amount('openingBalanceLine')
  const deposits = amount('depositsLine')
  const fees = charge('feesLine')
  const earned = amount('yieldLine')
  const employeeComponent = amount('employeeComponentLine')
  const employerComponent = amount('employerComponentLine')
  const severanceComponent = amount('severanceComponentLine')
  const expectedPension = amount('expectedPensionLine')

  const dateLine = at('asOfDateLine')?.text
  const asOfDate = dateLine === undefined ? undefined : readReportDate(dateLine)
  const startLine = at('periodStartLine')?.text
  // The **earliest** date on the line, where the as-of date is the latest: a
  // period line prints both ends, and this is the other one.
  const periodStart = startLine === undefined ? undefined : readReportDate(startLine, 'earliest')

  /**
   * Every other line that moves the balance (D-152, D-165). A charge anchored to a line an
   * equation term already reads is that term restated, not a second charge — a real report
   * came out ₪20 wrong counting its fee and loss twice. The duplicate still shows once.
   */
  const named = new Set(
    ['closingBalanceLine', 'openingBalanceLine', 'depositsLine', 'feesLine', 'yieldLine']
      .map((field) => at(field)?.line)
      .filter((line): line is number => line !== undefined),
  )

  // Charges are magnitudes taken away; an adjustment is signed as printed,
  // because it genuinely goes both ways.
  const charges = collect(resolved, 'charge', (text) => {
    const value = readReportAmount(text)
    return value === undefined ? undefined : Math.abs(value)
  }, currency, named)
  const adjustments = collect(resolved, 'adjustment', readReportAmount, currency, named)

  const borrowed = resolved.fields
    .filter((entry) => entry.borrowedFrom !== undefined)
    .map((entry) => ({ field: entry.field, named: entry.borrowedFrom ?? 0, used: entry.line }))

  const account: FundReportAccountFacts = {
    ...rate(at('feeRateOnDepositLine')?.text, 'feeOnDepositBasisPoints'),
    ...rate(at('feeRateOnAccumulationLine')?.text, 'feeOnAccumulationBasisPoints'),
    ...phrase(at('investmentTrackLine')?.text, 'investmentTrack'),
    ...phrase(at('employerNameLine')?.text, 'employerName'),
  }

  return restateReport(
    {
      ...(closingBalance === undefined ? {} : { closingBalance }),
      ...(openingBalance === undefined ? {} : { openingBalance }),
      ...(deposits === undefined ? {} : { deposits }),
      ...(fees === undefined ? {} : { fees }),
      ...(earned === undefined ? {} : { yield: earned }),
      ...(asOfDate === undefined ? {} : { asOfDate }),
      ...(periodStart === undefined ? {} : { periodStart }),
      ...(employeeComponent === undefined ? {} : { employeeComponent }),
      ...(employerComponent === undefined ? {} : { employerComponent }),
      ...(severanceComponent === undefined ? {} : { severanceComponent }),
      ...(expectedPension === undefined ? {} : { expectedPension }),
      charges,
      adjustments,
      depositRows,
      account,
      lines: Object.fromEntries(resolved.fields.map((entry) => [entry.field, entry.line])),
      unresolved: resolved.unresolved,
      borrowed,
      // Restated below. A reading is never assembled without its arithmetic,
      // which is why `proof` is not optional on the type and why this is the
      // only place in the app that writes a placeholder for it.
      proof: 'unchecked',
    },
    currency,
  )
}

/**
 * A reading's three equations worked out again from the figures it now holds (`restateSlip`
 * is the payslip's): every figure on the confirm surface is editable, and a typed-in fee turns
 * the period equation from absent to running. `borrowed` and `unresolved` carry through — a
 * corrected figure still came off a line nobody pointed at.
 */
export function restateReport(
  reading: FundReportReading,
  currency: CurrencyCode = 'ILS',
): FundReportReading {
  const {
    closingBalance,
    openingBalance,
    deposits,
    fees,
    yield: earned,
    employeeComponent,
    employerComponent,
    severanceComponent,
    charges,
    adjustments,
    depositRows,
  } = reading

  // --- The three proofs, each run only where the report printed its terms ----
  let periodDelta: Money | undefined
  let tolerance: Money | undefined
  if (
    closingBalance !== undefined &&
    openingBalance !== undefined &&
    deposits !== undefined &&
    fees !== undefined &&
    earned !== undefined
  ) {
    const terms = [openingBalance, deposits, earned, fees, ...charges, ...adjustments, closingBalance]
    let expected = subtract(add(add(openingBalance, deposits), earned), fees)
    for (const entry of charges) expected = subtract(expected, entry)
    for (const entry of adjustments) expected = add(expected, entry)
    periodDelta = subtract(expected, closingBalance)
    tolerance = roundingTolerance(terms, currency)
  }

  /**
   * The third equation: the deposit rows against the deposits figure, runnable on most reports
   * with a table. It proves the amounts only — never which salary month a row is for, which
   * the reconciliation turns on (D-138).
   */
  let depositTableDelta: Money | undefined
  if (deposits !== undefined && depositRows.length > 0) {
    const summed = depositRows.reduce<Money>(
      (total, row) => add(total, depositTotal(row, currency)),
      zero(currency),
    )
    depositTableDelta = subtract(summed, deposits)
  }

  let componentDelta: Money | undefined
  if (
    closingBalance !== undefined &&
    employeeComponent !== undefined &&
    employerComponent !== undefined &&
    severanceComponent !== undefined
  ) {
    const parts = add(add(employeeComponent, employerComponent), severanceComponent)
    componentDelta = subtract(parts, closingBalance)
  }

  const restated = { ...reading }
  // Deleted, not spread over: `exactOptionalPropertyTypes` keeps "nothing to run" apart from
  // "came out to nothing", and a carried delta would answer for a cleared term.
  delete (restated as { periodDelta?: Money }).periodDelta
  delete (restated as { tolerance?: Money }).tolerance
  delete (restated as { componentDelta?: Money }).componentDelta
  delete (restated as { depositTableDelta?: Money }).depositTableDelta

  return {
    ...restated,
    ...(periodDelta === undefined ? {} : { periodDelta }),
    ...(tolerance === undefined ? {} : { tolerance }),
    proof: proofOf(closingBalance, periodDelta, componentDelta, depositTableDelta, tolerance),
    ...(componentDelta === undefined ? {} : { componentDelta }),
    ...(depositTableDelta === undefined ? {} : { depositTableDelta }),
  }
}

/**
 * What one deposit row came to: its printed total, else its components summed. The printed
 * total is preferred, not checked — a report rounding each figure to the shekel misses its
 * own sum; the whole table is checked against the deposits figure instead.
 */
export function depositTotal(row: ReadDeposit, currency: CurrencyCode = 'ILS'): Money {
  if (row.total !== undefined) return row.total
  return [row.employee, row.employer, row.severance].reduce<Money>(
    (total, part) => (part === undefined ? total : add(total, part)),
    zero(currency),
  )
}

/** Every `charge[0]`, `adjustment[1]` … the template found, in order. */
function collect(
  resolved: ResolvedTemplate,
  prefix: string,
  read: (text: string) => number | undefined,
  currency: CurrencyCode,
  /** Lines an equation term already reads. A charge on one is that term again. */
  exclude: ReadonlySet<number> = new Set(),
): readonly Money[] {
  const pattern = new RegExp(`^${prefix}\\[(\\d+)\\]$`)
  const found: { index: number; amount: Money }[] = []

  for (const entry of resolved.fields) {
    const match = pattern.exec(entry.field)
    if (match === null) continue
    if (exclude.has(entry.line)) continue
    const value = read(entry.text)
    if (value === undefined) continue
    found.push({ index: Number(match[1]), amount: fromMajorUnits(value, currency) })
  }

  return found.sort((a, b) => a.index - b.index).map((entry) => entry.amount)
}

/**
 * How far out an equation may be because the report rounds. Triggered by the figures, not the
 * footer: when every term is whole shekels, half a unit per term rounded up — the largest
 * error rounding can make. A report with agorot gets no slack.
 */
function roundingTolerance(terms: readonly Money[], currency: CurrencyCode): Money {
  const rounded = terms.every((term) => term.minor % 100 === 0)
  if (!rounded || terms.length === 0) return zero(currency)
  return money(Math.ceil(terms.length * 50), currency)
}

/** A percentage on a line, as basis points. `1.05%` is 105. */
export function readRateBasisPoints(line: string): number | undefined {
  for (const token of line.split(/\s+/)) {
    if (!token.includes('%')) continue
    const value = parseAmountText(token.replace('%', ''))
    if (value === undefined) continue
    return Math.round(value * 100)
  }
  return undefined
}

function rate(line: string | undefined, field: 'feeOnDepositBasisPoints' | 'feeOnAccumulationBasisPoints') {
  if (line === undefined) return {}
  const basisPoints = readRateBasisPoints(line)
  return basisPoints === undefined ? {} : { [field]: basisPoints }
}

/**
 * The value on a labelled line — a track name, an employer — read off the document by code;
 * a model gave the line, never the words (D-137).
 */
function phrase(line: string | undefined, field: 'investmentTrack' | 'employerName') {
  if (line === undefined) return {}
  const text = valueOnLine(line)
  return text === '' ? {} : { [field]: text }
}

/**
 * What follows the last colon on a line, figures dropped. A real report prints three facts on
 * one line (`שם העמית/ה: … מספר ת"ז: … שם המעסיק: אקמי`); the first segment returned the
 * member's name as the employer (D-152). A heuristic, allowed because nothing downstream
 * trusts it: a wrong word is visible.
 */
export function valueOnLine(line: string): string {
  const colon = line.lastIndexOf(':')
  const tail = colon === -1 ? line : line.slice(colon + 1)

  // With no label, the first column, not every word: a deposit row reads
  // `אקמי  04/01/2026  11/2025  17,500 …`, and joining its words gives a sentence.
  const columns = tail
    .split(/\s{2,}|	/)
    .map((part) => part.trim())
    .filter((part) => part !== '')
  const chosen = colon === -1 ? (columns[0] ?? '') : columns.join(' ')

  return chosen
    .split(/\s+/)
    .filter((token) => token !== '' && !/^[-+(]?[\d,.%)]+$/.test(token))
    .join(' ')
    .trim()
}

/**
 * A report with no closing balance was not read: that is the figure it exists to state.
 * Otherwise every proof that ran must come to zero, and one where none ran is `unchecked`.
 */
function proofOf(
  closingBalance: Money | undefined,
  periodDelta: Money | undefined,
  componentDelta: Money | undefined,
  depositTableDelta: Money | undefined,
  tolerance: Money | undefined,
): FundReportProof {
  if (closingBalance === undefined) return 'failed'
  const slack = tolerance?.minor ?? 0
  const ran: { delta: Money; slack: number }[] = []
  // Only the period equation gets the rounding slack: the components are three
  // figures against one, where the period is seven, and a report that rounds
  // its components rounds them into the same total.
  if (periodDelta !== undefined) ran.push({ delta: periodDelta, slack })
  if (componentDelta !== undefined) ran.push({ delta: componentDelta, slack: 0 })
  // The deposit table gets the period equation's slack: rounded rows against a rounded total.
  if (depositTableDelta !== undefined) ran.push({ delta: depositTableDelta, slack })
  if (ran.length === 0) return 'unchecked'
  return ran.every((entry) => Math.abs(entry.delta.minor) <= entry.slack) ? 'proved' : 'failed'
}

/**
 * The date a reading is as of: the latest date on the line (`לתקופה: 01/01/2026 — 31/03/2026`
 * dates the end). Latest, not last: a right-to-left line's extracted order is not reliable.
 */
export function readReportDate(
  line: string,
  which: 'latest' | 'earliest' = 'latest',
): LocalDate | undefined {
  let best: LocalDate | undefined
  for (const token of line.split(/\s+/)) {
    const date = parseDateText(token, 'DMY')
    if (date === undefined) continue
    if (best === undefined) {
      best = date
      continue
    }
    const order = compareDates(date, best)
    if (which === 'latest' ? order > 0 : order < 0) best = date
  }
  return best
}

function compareDates(one: LocalDate, other: LocalDate): number {
  if (one.year !== other.year) return one.year - other.year
  if (one.month !== other.month) return one.month - other.month
  return one.day - other.day
}

/**
 * The amount on a line, ignoring a percentage: `תשואה 4.2%   רווח 3,140.55` prints a rate and
 * a sum in either order, so a `%` token is dropped before the line is read.
 */
export function readReportAmount(line: string): number | undefined {
  const cleaned = line
    .split(/\s+/)
    .filter((token) => !token.includes('%'))
    .join(' ')
  return readSingleAmount(cleaned)
}

/**
 * Move a field's anchor to the line carrying the value a person typed — a value correction
 * made a location correction (D-152). The fee rate and the employer are what no equation
 * checks, and a report prints both twice. Correcting `1.05%` to `1.00%` anchors the field to
 * the line saying `1.00%`, so the next report reads it with no model (as D-145 does for a
 * deduction row). A value the page does not show moves nothing.
 */
export function retargetToValue(
  anchors: FundReportTemplate,
  field: string,
  text: string,
  matches: (line: string) => boolean,
): FundReportTemplate {
  const lines = text.split(/\r?\n/)
  const found = lines.findIndex((line) => matches(line))
  if (found === -1) return anchors

  const { anchors: replacement } = anchorFields([{ field, line: found + 1 }], text)
  const anchor = replacement[0]
  if (anchor === undefined) return anchors

  const fields = anchors.fields.some((one) => one.field === field)
    ? anchors.fields.map((one) => (one.field === field ? anchor : one))
    : [...anchors.fields, anchor]

  return { shape: 'fundReport', fields }
}
