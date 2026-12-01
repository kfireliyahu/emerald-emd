/**
 * The aggregates every statistics screen reads (docs/packs/ledger/f10). Grouping and summing
 * happen here in SQL — 60,000 rows are not folded in memory — and `@/domain/statistics.ts`
 * does the deltas, averages and shares on top.
 *
 * - One date basis, written once in `monthBasis.ts` and spelled here as `BASIS` (D-607).
 * - Saved is `deposited` plus `moved`, capped at what the month left over (D-607); deposits a
 *   payslip generated are left out, since the slip's `payrollSaved` stands beside saved.
 * - `isComplete` is judged against a date the caller passes, never a clock (D-062).
 */

import type { Database } from 'sql.js'

import { money, sum, zero, type CurrencyCode, type Money } from '@/core/money.ts'
import {
  addMonths,
  compareYearMonths,
  daysInMonth,
  localDate,
  monthsBetween,
  parseISODate,
  parseYearMonth,
  toYearMonthString,
  yearMonthOf,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import { ratioBasisPoints } from '@/core/percent.ts'
import { NON_CONTRIBUTION_SOURCE_KINDS } from '@/domain/model/savings.ts'
import type { FixedExpense } from '@/domain/model/fixed.ts'
import type {
  CategoryObservation,
  DayObservation,
  FixedMatch,
  IncomeObservation,
  MonthObservation,
  MonthSummary,
} from '@/domain/model/statistics.ts'
import { payrollSavingLines, payrollSavings, taxTotal } from '@/domain/paycheck.ts'
import {
  cardStatementsRead,
  categoryBreakdown,
  compareMonth,
  cumulativeSpend,
  incomeDetail,
  ledgerClaims,
  spendingSplit,
  summarizeMonths,
  yearOverview,
  type LedgerClaim,
  type MonthComparisons,
} from '@/domain/statistics.ts'
import type {
  CategoryLine,
  CumulativeCurve,
  IncomeDetail,
  SpendingSplit,
  YearOverview,
} from '@/domain/model/statistics.ts'
import { query } from '../db/database.ts'
import {
  countsCondition,
  movedCondition,
  movedLines,
  pointedAtCondition,
  spendingRuleSql,
  type MovedLine,
} from './movedRepository.ts'
import { listDeductionTypes } from './deductionTypeRepository.ts'
import { listFixedExpenses } from './fixedExpenseRepository.ts'
import { findPaychecksForPeriod, listPaychecksWithLines } from './paycheckRepository.ts'
import { salaryCoveredRefs, salaryWithoutSlipRefs, slipBankStatus } from './salaryRepository.ts'
import { listTransactions, type StoredTransaction } from './transactionRepository.ts'
import { billedIn, spentOn } from './monthBasis.ts'

/** The date basis (D-607): a card purchase in the month bought, an installment one payment a month. */
const BASIS = spentOn()

/**
 * The rows a spending total may see — the ledger's declared `transaction.spending` rule, read
 * where it is declared: not left out, not held (D-358), not filed under Money moved (D-316).
 * Beside it, what only code can say: a row a person's own format links or an answered
 * transfer's end (D-309, D-356), counted as saved by `movedMonths`, and a salary a slip
 * already counts (D-317). Takes the table alias, so a joining query gets the same clause.
 */
const spendable = (db: Database, alias = ''): string => {
  const prefix = alias === '' ? '' : `${alias}.`
  return `${spendingRuleSql(db, alias)} AND NOT ${pointedAtCondition(db, alias)}${coveredBySlip(db, prefix)}`
}

/**
 * A salary deposit matched to a slip is the slip's money arriving, so no income
 * figure counts it (D-317). Inlined as ids because the match is derived, not stored.
 */
function coveredBySlip(db: Database, prefix: string): string {
  const covered = [...salaryCoveredRefs(db)]
  if (covered.length === 0) return ''
  return ` AND ${prefix}id NOT IN (${covered.map((id) => `'${id.replace(/'/g, "''")}'`).join(', ')})`
}

/**
 * The deposit kinds that are not this month's saving: an opening balance, a market gain
 * (D-081), a payslip's deposit (already in `payrollSaved`), and a deposit a goal's feed derived
 * from a row (D-357) — that row is already in `movedMonths` or is the transfer that brought the
 * cash (D-356). Built from the domain's list, so a new kind passes through here.
 */
const NOT_THIS_MONTHS_SAVING: readonly string[] = [
  ...NON_CONTRIBUTION_SOURCE_KINDS,
  'FROM_PAYCHECK_DEDUCTION',
  'FROM_TRANSACTION',
]

// --- Observations -----------------------------------------------------------

/**
 * Every month the document holds anything for — a transaction, a payslip or a deposit. A month
 * with none stays absent rather than a row of zeroes: zero and unknown are different.
 */
export function monthObservations(
  db: Database,
  asOf: LocalDate,
  options?: { readonly currency?: CurrencyCode },
): readonly MonthObservation[] {
  const currency = options?.currency ?? documentCurrency(db)
  const flows = transactionMonths(db, currency)
  const payroll = payrollMonths(db, currency)
  const deposits = depositMonths(db, currency)
  const moved = movedMonths(db, currency)
  const cards = cardStatementMonths(db)

  const periods = new Set<string>([
    ...flows.keys(),
    ...payroll.keys(),
    ...deposits.keys(),
    ...moved.keys(),
  ])
  const current = yearMonthOf(asOf)

  const observations: MonthObservation[] = []
  for (const key of periods) {
    const period = parseYearMonth(key)
    if (period === undefined) continue

    const flow = flows.get(key)
    const slips = payroll.get(key)

    observations.push({
      period,
      outflow: flow?.outflow ?? zero(currency),
      inflow: flow?.inflow ?? zero(currency),
      payrollNet: slips?.net ?? zero(currency),
      payrollSaved: slips?.saved ?? zero(currency),
      deposited: deposits.get(key) ?? zero(currency),
      moved: moved.get(key) ?? zero(currency),
      transactionCount: flow?.count ?? 0,
      // A month is finished when the month the report is being read in has moved
      // past it and its card statements are read (D-607). Not a clock: the same
      // document read on any day of July gives the same answer about June.
      isComplete: compareYearMonths(period, current) < 0 && cardStatementsRead(period, current, cards),
    })
  }

  return observations.sort((a, b) => compareYearMonths(a.period, b.period))
}

/**
 * Each card's statement months, for `cardStatementsRead` (D-607): cards in use,
 * not one put away, read off the rows on the month their statement came on.
 */
function cardStatementMonths(db: Database): readonly (readonly YearMonth[])[] {
  const byCard = new Map<string, YearMonth[]>()
  for (const row of query(
    db,
    `SELECT DISTINCT t.account AS account, ${billedIn('t')} AS period
       FROM fmt_transaction t
       JOIN fmt_account a ON a.id = t.account
      WHERE a.kind = 'CREDIT_CARD' AND a.is_archived = 0`,
  )) {
    const period = parseYearMonth(String(row['period']))
    if (period === undefined) continue
    const id = String(row['account'])
    byCard.set(id, [...(byCard.get(id) ?? []), period])
  }
  return [...byCard.values()]
}

interface FlowMonth {
  readonly outflow: Money
  readonly inflow: Money
  readonly count: number
}

/**
 * Outflows and inflows per month, on the one basis. Rows in another currency are left out,
 * not converted: the document has no rate (D-003).
 */
function transactionMonths(db: Database, currency: CurrencyCode): ReadonlyMap<string, FlowMonth> {
  const rows = query(
    db,
    `SELECT substr(${BASIS}, 1, 7) AS period,
            COUNT(*) AS n,
            SUM(CASE WHEN amount_minor < 0 THEN -amount_minor ELSE 0 END) AS outflow,
            SUM(CASE WHEN amount_minor > 0 THEN amount_minor ELSE 0 END) AS inflow
       FROM fmt_transaction
      WHERE ${spendable(db)} AND amount_currency = ?
      GROUP BY period`,
    [currency],
  )

  return new Map(
    rows.map((row) => [
      String(row['period']),
      {
        outflow: money(Number(row['outflow'] ?? 0), currency),
        inflow: money(Number(row['inflow'] ?? 0), currency),
        count: Number(row['n'] ?? 0),
      },
    ]),
  )
}

interface PayrollMonth {
  readonly net: Money
  readonly saved: Money
}

/**
 * Net and payroll saving per salary month, from the payslips. Not SQL on purpose:
 * `payrollSavings` is the one definition of which lines save, and payslips are few. The
 * employee side only — `net` excludes the employer's share, so a rate counting it would pass 100%.
 */
function payrollMonths(db: Database, currency: CurrencyCode): ReadonlyMap<string, PayrollMonth> {
  const types = listDeductionTypes(db)
  const months = new Map<string, PayrollMonth>()

  for (const entry of listPaychecksWithLines(db)) {
    if (entry.paycheck.net.currency !== currency) continue

    const key = toYearMonthString(entry.paycheck.period)
    const running = months.get(key) ?? { net: zero(currency), saved: zero(currency) }
    months.set(key, {
      net: sum([running.net, entry.paycheck.net], currency),
      saved: sum([running.saved, payrollSavings(entry, types).employee], currency),
    })
  }

  return months
}

/** The deposits saved counts: this currency, not a transfer between places, and this month's own effort. */
const countedDeposit = (prefix = ''): string =>
  `${prefix}amount_currency = ?
        AND ${prefix}transfer_group_key IS NULL
        AND ${prefix}source_kind NOT IN (${NOT_THIS_MONTHS_SAVING.map(() => '?').join(', ')})`

/**
 * Saving deposits per month the payslips did not already count. Transfers between holding
 * places are left out: their legs net to zero and neither is saving.
 */
function depositMonths(db: Database, currency: CurrencyCode): ReadonlyMap<string, Money> {
  const rows = query(
    db,
    `SELECT substr(date, 1, 7) AS period, SUM(amount_minor) AS saved
       FROM fmt_saving_deposit
      WHERE ${countedDeposit()}
      GROUP BY period`,
    [currency, ...NOT_THIS_MONTHS_SAVING],
  )

  return new Map(
    rows.map((row) => [String(row['period']), money(Number(row['saved'] ?? 0), currency)]),
  )
}

/** One saving line off a month's payslips: a pension, a study fund — the employee's part. */
interface SavedFromSlip {
  readonly deductionTypeId: string
  readonly name: string
  readonly amount: Money
}

/** One goal's deposits that saved counts in a month. */
interface SavedIntoGoal {
  readonly goalId: string
  readonly name: string
  readonly amount: Money
  readonly count: number
}

/**
 * Where a month's saved came from besides what moved: the slips' saving lines and the goal
 * deposits nobody else counted. Read through the gates `payrollMonths` and `depositMonths`
 * use, so goals and moved add to `MonthSummary.moved` exactly, and slips to `offPaycheck` —
 * beside saved, never in it (D-607).
 */
interface SavedFrom {
  readonly slips: readonly SavedFromSlip[]
  readonly goals: readonly SavedIntoGoal[]
}

function savedFrom(db: Database, period: YearMonth, currency: CurrencyCode): SavedFrom {
  const types = listDeductionTypes(db)
  const slips = new Map<string, SavedFromSlip>()
  for (const entry of listPaychecksWithLines(db)) {
    // `payrollMonths`'s own gates: the slip's period, and its currency.
    if (entry.paycheck.net.currency !== currency || compareYearMonths(entry.paycheck.period, period) !== 0) continue
    for (const line of payrollSavingLines(entry, types)) {
      const was = slips.get(line.deductionTypeId)
      slips.set(line.deductionTypeId, {
        deductionTypeId: line.deductionTypeId,
        name: line.name,
        amount: sum([was?.amount ?? zero(currency), line.employee], currency),
      })
    }
  }

  const goals = query(
    db,
    `SELECT d.goal AS goal_id, g.name AS name, SUM(d.amount_minor) AS saved, COUNT(*) AS n
       FROM fmt_saving_deposit d
       LEFT JOIN fmt_saving_goal g ON g.id = d.goal
      WHERE ${countedDeposit('d.')}
        AND substr(d.date, 1, 7) = ?
      GROUP BY d.goal
      ORDER BY ABS(saved) DESC`,
    [currency, ...NOT_THIS_MONTHS_SAVING, toYearMonthString(period)],
  ).map((row) => ({
    goalId: String(row['goal_id']),
    name: String(row['name'] ?? 'A goal this document no longer has'),
    amount: money(Number(row['saved'] ?? 0), currency),
    count: Number(row['n'] ?? 0),
  }))

  return { slips: [...slips.values()].filter((one) => one.amount.minor !== 0), goals }
}

/**
 * Money moved to something the person owns, per month, net (D-309): the transactions a declared
 * format links, on the same basis and exclusions as every flow. Net, so possibly negative — a
 * linked sale brings money back out.
 */
function movedMonths(db: Database, currency: CurrencyCode): ReadonlyMap<string, Money> {
  const moved = movedCondition(db)
  const rows = query(
    db,
    `SELECT substr(${BASIS}, 1, 7) AS period, SUM(-amount_minor) AS moved
       FROM fmt_transaction
      WHERE ${countsCondition()} AND amount_currency = ? AND ${moved}
      GROUP BY period`,
    [currency],
  )

  return new Map(
    rows.map((row) => [String(row['period']), money(Number(row['moved'] ?? 0), currency)]),
  )
}

/**
 * One month's spending per category, uncategorized as its own row, with the parent id for the
 * domain's rollup (`categoryRepository`'s `categoryTotals` is the ledger's display version).
 */
export function categoryObservations(
  db: Database,
  period: YearMonth,
  options?: { readonly currency?: CurrencyCode },
): readonly CategoryObservation[] {
  const currency = options?.currency ?? documentCurrency(db)
  return categoryRows(db, toYearMonthString(period), currency)
}

/** Spending per category over a span the ISO prefix names: `2026-06` is a month, `2026` a year — one query. */
function categoryRows(
  db: Database,
  prefix: string,
  currency: CurrencyCode,
): readonly CategoryObservation[] {
  const rows = query(
    db,
    `SELECT t.category AS category_id, c.parent AS parent_id, COALESCE(c.name, 'Uncategorized') AS name,
            COUNT(*) AS n,
            SUM(CASE WHEN t.amount_minor < 0 THEN -t.amount_minor ELSE 0 END) AS outflow
       FROM fmt_transaction t
       LEFT JOIN fmt_category c ON c.id = t.category
      WHERE ${spendable(db, 't')}
        AND t.amount_currency = ?
        AND t.amount_minor < 0
        AND substr(${BASIS}, 1, ?) = ?
      GROUP BY t.category
      ORDER BY outflow DESC`,
    [currency, prefix.length, prefix],
  )

  return rows.map((row) => ({
    categoryId: row['category_id'] == null ? undefined : String(row['category_id']),
    parentId: row['parent_id'] == null ? undefined : String(row['parent_id']),
    name: String(row['name'] ?? 'Uncategorized'),
    outflow: money(Number(row['outflow'] ?? 0), currency),
    transactionCount: Number(row['n'] ?? 0),
  }))
}

/** One month's spending per day, for the cumulative curve. */
export function dayObservations(
  db: Database,
  period: YearMonth,
  options?: { readonly currency?: CurrencyCode },
): readonly DayObservation[] {
  const currency = options?.currency ?? documentCurrency(db)
  const rows = query(
    db,
    `SELECT ${BASIS} AS basis_date,
            SUM(CASE WHEN amount_minor < 0 THEN -amount_minor ELSE 0 END) AS outflow
       FROM fmt_transaction
      WHERE ${spendable(db)}
        AND amount_currency = ?
        AND amount_minor < 0
        AND substr(${BASIS}, 1, 7) = ?
      GROUP BY basis_date
      ORDER BY basis_date`,
    [currency, toYearMonthString(period)],
  )

  const observations: DayObservation[] = []
  for (const row of rows) {
    const date = parseISODate(String(row['basis_date']))
    if (date === undefined) continue
    observations.push({ date, outflow: money(Number(row['outflow'] ?? 0), currency) })
  }
  return observations
}

/**
 * The month's biggest single charges, chosen by `spendable` like every total here — so a bank
 * row that pays a card, money moved, or a buy inside an account with holdings never tops it.
 */
export function largestCharges(
  db: Database,
  period: YearMonth,
  limit: number,
  options?: { readonly currency?: CurrencyCode },
): readonly StoredTransaction[] {
  const currency = options?.currency ?? documentCurrency(db)
  const ids = query(
    db,
    `SELECT id FROM fmt_transaction
      WHERE ${spendable(db)} AND amount_currency = ? AND amount_minor < 0
        AND substr(${BASIS}, 1, 7) = ?
      ORDER BY amount_minor ASC, rowid DESC
      LIMIT ?`,
    [currency, toYearMonthString(period), limit],
  ).map((row) => String(row['id']))
  return listTransactions(db, { ids }, limit, { column: 'AMOUNT', direction: 'ASC' })
}

// --- Reports ----------------------------------------------------------------

/** Every month, summarized. */
export function monthlySummaries(
  db: Database,
  asOf: LocalDate,
  options?: { readonly currency?: CurrencyCode },
): readonly MonthSummary[] {
  return summarizeMonths(monthObservations(db, asOf, options))
}

export interface MonthlyReport {
  readonly period: YearMonth
  readonly summary: MonthSummary | undefined
  /** Every month, so the screen can offer a month picker without a second read. */
  readonly months: readonly MonthSummary[]
  readonly spending: MonthComparisons
  readonly income: MonthComparisons
  readonly categories: readonly CategoryLine[]
  readonly curve: CumulativeCurve
  /** docs/packs/ledger/f10's income detail: the headline's `income` shown as its parts. */
  readonly detail: IncomeDetail
  /** docs/packs/ledger/f10's fixed-versus-variable split of the same month's spending. */
  readonly split: SpendingSplit
  /** What moved this month, net per category (D-316), listed so a wrong filing shows. */
  readonly moved: readonly MovedLine[]
  /** The goal deposits, which with `moved` add to `summary.moved`, and the slips' saving lines, `summary.offPaycheck` (D-607). */
  readonly savedFrom: SavedFrom
}

/**
 * Everything the monthly summary shows, from one read, so the headline, chips, breakdown and
 * curve cannot disagree (D-071).
 */
export function monthlyReport(
  db: Database,
  period: YearMonth,
  asOf: LocalDate,
  options?: { readonly currency?: CurrencyCode; readonly flatCategories?: boolean },
): MonthlyReport {
  const currency = options?.currency ?? documentCurrency(db)
  const months = monthlySummaries(db, asOf, { currency })
  const summary = months.find((one) => compareYearMonths(one.period, period) === 0)

  return {
    period,
    summary,
    months,
    spending: compareMonth(months, period, 'expenses'),
    income: compareMonth(months, period, 'income'),
    categories: categoryBreakdown(categoryObservations(db, period, { currency }), {
      earlierMonths: earlierCategoryMonths(db, period, months, currency),
      ...(options?.flatCategories === true ? { flat: true } : {}),
    }),
    curve: cumulativeSpend(period, dayObservations(db, period, { currency }), {
      // No curve for a month the document has never seen: `cumulativeSpend` cannot tell "spent
      // nothing" from "no data", and `summary` is present exactly when the month is.
      daysElapsed: summary === undefined ? 0 : daysElapsedIn(period, asOf),
      previousMonth: dayObservations(db, previousMonth(period), { currency }),
      currency,
    }),
    detail: incomeDetail(period, incomeObservations(db, period, { currency }), currency),
    split: monthSplit(db, period, summary, currency),
    moved: movedLines(db, toYearMonthString(period), currency),
    savedFrom: savedFrom(db, period, currency),
  }
}

/**
 * One month's fixed-versus-variable split, from the fixed expenses as they stand. A month not
 * in the document gets an empty split, not zero against zero (D-087).
 */
function monthSplit(
  db: Database,
  period: YearMonth,
  summary: MonthSummary | undefined,
  currency: CurrencyCode,
): SpendingSplit {
  const expenses: readonly FixedExpense[] = summary === undefined ? [] : listFixedExpenses(db)
  const claims: readonly LedgerClaim[] = ledgerClaims(expenses, period)

  return spendingSplit(
    period,
    {
      expenses: summary?.expenses ?? zero(currency),
      income: summary?.income ?? zero(currency),
    },
    expenses,
    fixedMatches(db, period, claims, { currency }),
    currency,
  )
}

// --- Income detail and the fixed split --------------------------------------

/**
 * Everything that brought money into one month, from the two places `MonthSummary.income`
 * counts it: payslips from `paycheck`, the rest from the ledger — never the salary deposit
 * instead of the slip (D-078).
 *
 * The ledger half is grouped by merchant, and its predicate is `amount_minor > 0`, not
 * `direction = 'INFLOW'`, because that is what `transactionMonths` sums.
 */
export function incomeObservations(
  db: Database,
  period: YearMonth,
  options?: { readonly currency?: CurrencyCode },
): readonly IncomeObservation[] {
  const currency = options?.currency ?? documentCurrency(db)
  const observations: IncomeObservation[] = []
  const slips = findPaychecksForPeriod(db, period)
  const bank = slips.length === 0 ? new Map() : slipBankStatus(db, currency)

  for (const paycheck of slips) {
    // The same currency gate `payrollMonths` applies, so these lines add up to
    // the `payrollNet` the headline used rather than to a larger figure.
    if (paycheck.net.currency !== currency) continue
    observations.push({
      kind: 'PAYSLIP',
      name: paycheck.employerName ?? 'Salary',
      amount: paycheck.net,
      ref: paycheck.id,
      categoryName: undefined,
      count: 1,
      date: paycheck.paymentDate,
      salary: bank.get(paycheck.id),
    })
  }

  const unslipped = [...salaryWithoutSlipRefs(db, currency)]
  const unslippedTest =
    unslipped.length === 0
      ? '0'
      : `CASE WHEN t.id IN (${placeholders(unslipped.length)}) THEN 1 ELSE 0 END`

  const rows = query(
    db,
    `SELECT t.merchant_normalized,
            MAX(${BASIS}) AS last_date,
            COUNT(*) AS n,
            SUM(t.amount_minor) AS inflow,
            SUM(${unslippedTest}) AS duplicates
       FROM fmt_transaction t
      WHERE ${spendable(db, 't')}
        AND t.amount_currency = ?
        AND t.amount_minor > 0
        AND substr(${BASIS}, 1, 7) = ?
      GROUP BY t.merchant_normalized
      ORDER BY inflow DESC`,
    [...unslipped, currency, toYearMonthString(period)],
  )

  for (const row of rows) {
    const merchant = String(row['merchant_normalized'])
    const date = parseISODate(String(row['last_date'] ?? ''))
    if (date === undefined) continue

    const context = inflowContext(db, merchant, period, currency)
    observations.push({
      kind: 'LEDGER',
      name: context.merchantRaw ?? merchant,
      amount: money(Number(row['inflow'] ?? 0), currency),
      ref: merchant,
      categoryName: context.categoryName,
      count: Number(row['n'] ?? 0),
      date,
      // The whole group: a salary group is every deposit of that month, so a mixed group cannot
      // come from the matcher.
      salary: Number(row['duplicates'] ?? 0) > 0 ? { kind: 'NO_SLIP' } : undefined,
    })
  }

  return observations
}

interface InflowContext {
  /** The most recent raw spelling, for a name the user recognizes. */
  readonly merchantRaw: string | undefined
  /** What its rows are filed under, when any of them are. */
  readonly categoryName: string | undefined
}

function inflowContext(
  db: Database,
  merchant: string,
  period: YearMonth,
  currency: CurrencyCode,
): InflowContext {
  const rows = query(
    db,
    `SELECT t.merchant_raw, c.name AS category_name, ${BASIS} AS basis_date
       FROM fmt_transaction t
       LEFT JOIN fmt_category c ON c.id = t.category
      WHERE ${spendable(db, 't')}
        AND t.amount_currency = ?
        AND t.amount_minor > 0
        AND t.merchant_normalized = ?
        AND substr(${BASIS}, 1, 7) = ?
      ORDER BY basis_date DESC`,
    [currency, merchant, toYearMonthString(period)],
  )

  const raw = rows[0] === undefined ? '' : String(rows[0]['merchant_raw'] ?? '')
  const named = rows.find((row) => row['category_name'] != null)

  return {
    merchantRaw: raw === '' ? undefined : raw,
    categoryName: named === undefined ? undefined : String(named['category_name']),
  }
}

/**
 * This month's spending grouped by which fixed expense claims it. One scan, one bucket per row:
 * the `CASE` follows `ledgerClaims`' order, so a charge two commitments could claim lands in
 * one, and fixed can never exceed the total. The unclaimed bucket is not returned —
 * `spendingSplit` subtracts from the month's own total.
 */
function fixedMatches(
  db: Database,
  period: YearMonth,
  claims: readonly LedgerClaim[],
  options?: { readonly currency?: CurrencyCode },
): readonly FixedMatch[] {
  if (claims.length === 0) return []
  const currency = options?.currency ?? documentCurrency(db)

  const branches = claims
    .map((claim) =>
      claim.on === 'MERCHANT'
        ? 'WHEN t.merchant_normalized = ? THEN ?'
        : 'WHEN t.category = ? THEN ?',
    )
    .join('\n             ')

  const rows = query(
    db,
    `SELECT CASE
             ${branches}
             ELSE '' END AS claimed_by,
            COUNT(*) AS n,
            SUM(-t.amount_minor) AS outflow
       FROM fmt_transaction t
      WHERE ${spendable(db, 't')}
        AND t.amount_currency = ?
        AND t.amount_minor < 0
        AND substr(${BASIS}, 1, 7) = ?
      GROUP BY claimed_by`,
    [
      ...claims.flatMap((claim) => [claim.matchRef, claim.expenseId]),
      currency,
      toYearMonthString(period),
    ],
  )

  const matches: FixedMatch[] = []
  for (const row of rows) {
    const expenseId = String(row['claimed_by'] ?? '')
    if (expenseId === '') continue
    matches.push({
      expenseId,
      outflow: money(Number(row['outflow'] ?? 0), currency),
      transactionCount: Number(row['n'] ?? 0),
    })
  }
  return matches
}

/** An `IN` list of the given length. */
function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

/** docs/packs/ledger/f10's yearly overview, from the same summaries the monthly one reads. */
export function yearlyReport(
  db: Database,
  year: number,
  asOf: LocalDate,
  options?: { readonly currency?: CurrencyCode },
): YearOverview {
  const currency = options?.currency ?? documentCurrency(db)
  return yearOverview(monthlySummaries(db, asOf, { currency }), year, currency)
}

/**
 * What the payslips say about a year: gross, net, tax. Apart from `YearOverview`, since a year
 * with no slips still has spending. `slips` is the count — nine slips is why a gross looks low.
 */
interface PayrollYear {
  readonly gross: Money
  readonly net: Money
  readonly tax: Money
  readonly saved: Money
  /** `tax ÷ gross`. Undefined when no slip was entered — not a zero rate. */
  readonly taxRateBasisPoints: number | undefined
  readonly slips: number
}

export function payrollYear(
  db: Database,
  year: number,
  options?: { readonly currency?: CurrencyCode },
): PayrollYear {
  const currency = options?.currency ?? documentCurrency(db)
  const types = listDeductionTypes(db)
  const entries = listPaychecksWithLines(db).filter(
    (entry) => entry.paycheck.period.year === year && entry.paycheck.gross.currency === currency,
  )

  const gross = sum(entries.map((entry) => entry.paycheck.gross), currency)
  const tax = sum(entries.map((entry) => taxTotal(entry, types)), currency)

  return {
    gross,
    net: sum(entries.map((entry) => entry.paycheck.net), currency),
    tax,
    // The employee side, for the reason `payrollMonths` uses it: the employer's
    // share never arrived, and nothing on this screen is measured against a
    // figure that contains it.
    saved: sum(entries.map((entry) => payrollSavings(entry, types).employee), currency),
    taxRateBasisPoints: ratioBasisPoints(tax, gross),
    slips: entries.length,
  }
}

/** Tax per salary month, off the slips alone: a month with no slip has no figure, not a zero. */
export function monthlyTaxes(
  db: Database,
  options?: { readonly currency?: CurrencyCode },
): ReadonlyMap<string, Money> {
  const currency = options?.currency ?? documentCurrency(db)
  const types = listDeductionTypes(db)
  const months = new Map<string, Money>()
  for (const entry of listPaychecksWithLines(db)) {
    if (entry.paycheck.gross.currency !== currency) continue
    const key = toYearMonthString(entry.paycheck.period)
    months.set(key, sum([months.get(key) ?? zero(currency), taxTotal(entry, types)], currency))
  }
  return months
}

/** A whole year's spending per category: the monthly query over a longer span. */
export function yearCategoryObservations(
  db: Database,
  year: number,
  options?: { readonly currency?: CurrencyCode },
): readonly CategoryObservation[] {
  const currency = options?.currency ?? documentCurrency(db)
  return categoryRows(db, String(year), currency)
}

/**
 * Spending by merchant. Grouped on the normalized name, so `שופרסל דיל 344` and
 * `שופרסל דיל 12` are one shop; the raw spelling shown is the most recent. `months` is how
 * many months the merchant appears in — what separates a habit from a one-off.
 */
interface MerchantTotal {
  readonly merchantNormalized: string
  readonly merchantRaw: string
  readonly outflow: Money
  readonly transactionCount: number
  readonly months: number
  /** The category most of its rows are filed under, for context. */
  readonly categoryName: string | undefined
}

export function merchantTotals(
  db: Database,
  from: YearMonth,
  to: YearMonth,
  options?: { readonly currency?: CurrencyCode; readonly limit?: number },
): readonly MerchantTotal[] {
  const currency = options?.currency ?? documentCurrency(db)
  const rows = query(
    db,
    `SELECT t.merchant_normalized,
            COUNT(*) AS n,
            COUNT(DISTINCT substr(${BASIS}, 1, 7)) AS months,
            SUM(-t.amount_minor) AS outflow,
            (SELECT t2.merchant_raw FROM fmt_transaction t2
              WHERE t2.merchant_normalized = t.merchant_normalized
              ORDER BY ${spentOn('t2')} DESC
              LIMIT 1) AS raw,
            (SELECT COALESCE(c.name, NULL) FROM fmt_transaction t3
               LEFT JOIN fmt_category c ON c.id = t3.category
              WHERE t3.merchant_normalized = t.merchant_normalized
                AND t3.category IS NOT NULL
              GROUP BY t3.category
              ORDER BY COUNT(*) DESC
              LIMIT 1) AS category_name
       FROM fmt_transaction t
      WHERE ${spendable(db, 't')}
        AND t.amount_currency = ?
        AND t.amount_minor < 0
        AND t.merchant_normalized <> ''
        AND substr(${BASIS}, 1, 7) >= ?
        AND substr(${BASIS}, 1, 7) <= ?
      GROUP BY t.merchant_normalized
      ORDER BY outflow DESC
      LIMIT ?`,
    [currency, toYearMonthString(from), toYearMonthString(to), options?.limit ?? 15],
  )

  return rows.map((row) => ({
    merchantNormalized: String(row['merchant_normalized']),
    merchantRaw: String(row['raw'] ?? row['merchant_normalized']),
    outflow: money(Number(row['outflow'] ?? 0), currency),
    transactionCount: Number(row['n'] ?? 0),
    months: Number(row['months'] ?? 0),
    categoryName: row['category_name'] == null ? undefined : String(row['category_name']),
  }))
}

/**
 * Each month's category breakdown across a span, as a map: a present month with nothing is a
 * zero, an absent one is unknown, and the chart draws a gap there (D-087).
 */
export function categoryMonths(
  db: Database,
  from: YearMonth,
  to: YearMonth,
  options?: { readonly currency?: CurrencyCode },
): ReadonlyMap<string, readonly CategoryObservation[]> {
  const currency = options?.currency ?? documentCurrency(db)
  const present = new Set(
    monthObservations(db, monthEndOf(to), { currency }).map((one) =>
      toYearMonthString(one.period),
    ),
  )

  const months = new Map<string, readonly CategoryObservation[]>()
  const span = Math.max(0, monthsBetween(from, to))
  for (let index = 0; index <= span; index += 1) {
    const period = addMonths(from, index)
    const key = toYearMonthString(period)
    if (!present.has(key)) continue
    months.set(key, categoryObservations(db, period, { currency }))
  }
  return months
}

/** The last day of a month, so a span can be read as though standing at its end. */
function monthEndOf(period: YearMonth): LocalDate {
  return localDate(period.year, period.month, daysInMonth(period.year, period.month))
}

/**
 * The complete months before this one, each as its own breakdown, for the comparison chips.
 * Only months the document holds and only complete ones: a month in progress reads as a spike.
 */
function earlierCategoryMonths(
  db: Database,
  period: YearMonth,
  months: readonly MonthSummary[],
  currency: CurrencyCode,
): readonly (readonly CategoryObservation[])[] {
  return months
    .filter((one) => one.isComplete && compareYearMonths(one.period, period) < 0)
    .slice(-3)
    .map((one) => categoryObservations(db, one.period, { currency }))
}

function previousMonth(period: YearMonth): YearMonth {
  return period.month === 1
    ? { year: period.year - 1, month: 12 }
    : { year: period.year, month: period.month - 1 }
}

/**
 * How far through a month the report has got: all of it once passed, none before it starts,
 * the day while it runs — so the curve stops where the data stops.
 */
function daysElapsedIn(period: YearMonth, asOf: LocalDate): number {
  const order = compareYearMonths(period, yearMonthOf(asOf))
  if (order < 0) return daysInMonth(period.year, period.month)
  if (order > 0) return 0
  return asOf.day
}

/**
 * The currency most of the document's rows are in, not a constant: a document in dollars
 * reports in dollars instead of dropping every row (D-071).
 */
export function documentCurrency(db: Database): CurrencyCode {
  const rows = query(
    db,
    `SELECT amount_currency AS currency, COUNT(*) AS n
       FROM fmt_transaction
      GROUP BY amount_currency
      ORDER BY n DESC
      LIMIT 1`,
  )
  return rows[0] === undefined ? 'ILS' : String(rows[0]['currency'])
}
