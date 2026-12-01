/**
 * Saving goals, their deposits, the places money sits and what it sits **in** —
 * `SavingGoal`, `SavingDeposit`, `HoldingPlace` and `Holding` in
 * docs/04-data-model.md, migrations 018 and 024.
 *
 * Owns its SQL and its row decoding, like every repository here. What it does
 * **not** own is any arithmetic: every balance, every progress figure and the
 * projection come from `@/domain/savings.ts`, and
 * this file's job is to hand that domain the rows it needs.
 *
 * Three things are worth knowing before reading further:
 *
 * - **No query here sums a balance.** There is no `SELECT SUM(amount_minor)`
 *   anywhere in this file, and that is deliberate rather than incidental: a
 *   total computed in SQL would be a second answer to the one question docs/f07
 *   says the feature cannot afford to be wrong about, and the two would disagree
 *   the first time either changed. The rows go to the domain and the domain adds
 *   them up (D-074).
 * - **A payroll deposit is never stored** (M36 U05, D-381). What the payslips
 *   say is worked out on read by `fedDeposits`, from the one domain function that
 *   knows the rule — so editing a paycheck moves the figure because there is no
 *   second row to leave behind. F07's second acceptance criterion, held by there
 *   being nothing to keep in step.
 * - **Deleting refuses rather than cascading**, the way `deleteCategory` does. A
 *   goal with deposits and a place holding money both have history to lose, and
 *   "you cannot delete this, here is why" is something a user can act on.
 */

import type { Database } from 'sql.js'
import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import { addMonths, compareDates, parseISODate, toYearMonthString, yearMonthOf, type LocalDate } from '@/core/time.ts'
import type { HoldingWorth } from '@/domain/holdingReadings.ts'
import { fixedExpenseBasis } from '@/domain/fixedExpenses.ts'
import { holdingBalances, moneyMap, savingsOverview, unconfirmedHoldings, type FundRow, type HoldingBalance, type PlaceBalance, type MoneyMap, type MonthlyExpenses, type SavingsOverview, type UnconfirmedHolding } from '@/domain/savings.ts'
import { cushionSplit } from '@/domain/cushion.ts'
import { accountBalances } from './accountBalanceRepository.ts'
import { holdingValuations, holdingWorths } from './holdingReadingRepository.ts'
import { listFixedExpenses } from './fixedExpenseRepository.ts'
import { cushionBuckets } from './cushionBucketRepository.ts'
import { listFundsWithLatest } from './fundRepository.ts'
import { findInstitutionById } from './institutionRepository.ts'
import { monthlyTotals } from './transactionRepository.ts'
import { listDeposits } from './depositRepository.ts'
import { goalFigures, goalParts } from './goalDetailRepository.ts'
import { listGoals } from './goalRepository.ts'
import { listHoldingPlaces } from './holdingPlaceRepository.ts'
import { listHoldings } from './holdingRepository.ts'

// --- Reading across everything ----------------------------------------------

/** How many complete months the total-spending figure averages over. */
export const SPENDING_WINDOW_MONTHS = 3

/**
 * The two monthly figures an emergency-fund multiplier can be a multiple of.
 *
 * Assembled here for the reason `fundDepositCheck` is (D-067): the floor comes
 * from `fixedExpenseBasis` — the only function allowed to produce it, because it
 * is the one that refuses to subtract a payroll deduction twice (D-053) — and
 * the comfortable figure comes from the ledger. A screen gathering them itself
 * could pair one month's fixed expenses with another month's spending, and the
 * result would look like an answer.
 *
 * **Both are about complete months.** The fixed-expense figure is taken for the
 * last complete month, and the spending figure is the mean of the last three,
 * divided by **the months that actually carry transactions** rather than by
 * three — a month the app was never shown is not a month of no spending, and
 * dividing by it would quietly halve the target (D-072's rule for the
 * contribution rate). Ending the window at today would report a fraction of a
 * month as a month, which is D-055's argument for the fixed-expense screen.
 */
export function monthlyExpenses(
  db: Database,
  asOf: LocalDate,
  currency: CurrencyCode,
): MonthlyExpenses {
  const lastComplete = addMonths(yearMonthOf(asOf), -1)

  const fixed = fixedExpenseBasis(listFixedExpenses(db), lastComplete, currency)
  // The buckets a person ticked count beside the fixed expenses (M28 F10): Groceries as
  // unavoidable as the rent. Ticked and given nothing this month adds nothing.
  const alongside = cushionBuckets(db, asOf, currency)
    .filter((bucket) => bucket.included)
    .map((bucket) => ({ name: bucket.name, amount: bucket.amount }))
  const extra = alongside.reduce((running, bucket) => running + bucket.amount.minor, 0)
  const fixedExpenses =
    fixed.subtracted.length === 0
      ? alongside.length === 0
        ? undefined
        : money(extra, currency)
      : money(fixed.total.minor + extra, currency)

  const wanted = new Set<string>()
  for (let back = 0; back < SPENDING_WINDOW_MONTHS; back += 1) {
    wanted.add(toYearMonthString(addMonths(lastComplete, -back)))
  }

  const months = monthlyTotals(db).filter(
    (total) => total.currency === currency && wanted.has(total.period) && total.outflowMinor > 0,
  )
  const totalSpending =
    months.length === 0
      ? undefined
      : money(
          Math.round(
            months.reduce((running, month) => running + month.outflowMinor, 0) / months.length,
          ),
          currency,
        )

  return { fixedExpenses, totalSpending, alongside }
}

/**
 * Everything the savings screens read, from one load of the rows.
 *
 * The same call for the goals list, the "where is my money" breakdown and the
 * totals — `savingsOverview` computes them in one pass so no two screens can
 * disagree. The funds are among the holdings (D-389), so they are in the split
 * once, as their rows, and on the locked side of it.
 */
export interface SavingsSummary extends SavingsOverview {
  readonly monthly: MonthlyExpenses
}

export function savingsSummary(
  db: Database,
  asOf: LocalDate,
  currency: CurrencyCode,
  options?: { readonly includeClosed?: boolean },
): SavingsSummary {
  const monthly = monthlyExpenses(db, asOf, currency)

  return {
    ...savingsOverview({
      goals: listGoals(db, { includeClosed: options?.includeClosed === true }),
      deposits: listDeposits(db),
      holdings: listHoldings(db, { includeArchived: true, includeFunds: true }),
      places: listHoldingPlaces(db, { includeArchived: true }),
      asOf,
      currency,
      monthly,
      goalFigures: goalFigures(db, currency),
      // A holding with a reading is worth it, whether or not a goal follows it (M30 F5).
      valuations: holdingValuations(db, currency),
    }),
    monthly,
  }
}

/**
 * Every fund as a row on the money map (D-177) — a fund is a holding in no
 * place (D-389), so it is this row rather than a place's line. The institution is resolved here because
 * `FundAccount` holds an id where the map wants a name, and a fund with no
 * reading yet is still a row — with no balance and no as-of date, which is the
 * honest way to say a fund exists and nobody has transcribed it.
 */
export function fundRows(db: Database, currency: CurrencyCode): readonly FundRow[] {
  return listFundsWithLatest(db).map((entry) => ({
    fundId: entry.fund.id,
    name: entry.fund.name,
    institution:
      entry.fund.institutionId === undefined
        ? undefined
        : findInstitutionById(db, entry.fund.institutionId)?.name,
    balance: entry.latest?.totalBalance ?? money(0, currency),
    asOf: entry.latest?.asOfDate,
  }))
}

/**
 * The money map: places with their holdings underneath, every fund as a row, and
 * the one liquidity split all of it adds up to.
 *
 * `savingsSummary` answers "how are the goals doing"; this answers "where is my
 * money, and how much of it should I believe" (D-176). They share the domain's
 * `liquiditySplit`, so the two screens cannot report a different total.
 */
export interface DocumentMoneyMap extends MoneyMap {
  /** Each holding with a reading: the day, what it printed, and its growth (M30 F5). */
  readonly worths: ReadonlyMap<string, HoldingWorth>
}

export function documentMoneyMap(db: Database, currency: CurrencyCode): DocumentMoneyMap {
  // **A holding with a reading is worth its latest reading** (M30 F5), whether or
  // not a goal follows it: before, a holding was Σ goal deposits, so a broker's
  // positions with their readings in and no goal showed 0.
  const worths = holdingWorths(db, currency)
  const map = moneyMap({
    deposits: listDeposits(db),
    holdings: listHoldings(db, { includeArchived: true, includeFunds: true }),
    places: listHoldingPlaces(db, { includeArchived: true }),
    funds: fundRows(db, currency),
    valuations: worthOf(worths),
    currency,
  })
  return { ...map, places: withStatements(db, map.places, currency), worths }
}

/**
 * **A bank or cash account's own place adds up to its statement** (M30 F7, D-376).
 *
 * Reported on a real document: *"everyday says reachable x and the cash in
 * everyday is 0. aren't they supposed to be the same?"* The place's Cash was the
 * goal deposits made into it, so with no goal it read 0 beside a statement that
 * said otherwise. Now the place's figure is the account's latest statement
 * (D-325), each goal saved there is a row with its part — the cushion split's
 * own parts (D-360), not a second reading of them — and its own Cash is what no
 * goal has taken. Any other holding there (a fixed deposit) is not in the
 * statement and is added to it, so the rows still add up to the place.
 *
 * Read on display only: the liquidity split above and every total still read
 * the deposits, so In the bank, Net worth and the cushion do not move. An
 * account with no statement balance keeps the deposits, which nothing else
 * counts (D-362).
 */
function withStatements(db: Database, places: readonly PlaceBalance[], currency: CurrencyCode): readonly PlaceBalance[] {
  const statements = new Map(
    accountBalances(db, currency).flatMap((one) =>
      one.statementBalance === undefined ? [] : [[one.accountId, { ...one, balance: one.statementBalance }] as const],
    ),
  )
  if (statements.size === 0) return places
  const parts = goalParts(db, currency)
  return places.map((row) => {
    const account = row.place?.accountId === undefined ? undefined : statements.get(row.place.accountId)
    if (account === undefined) return row
    const split = cushionSplit({ accounts: [{ ...account, counts: true }], parts, target: undefined, currency })
    const cash = row.holdings.find((held) => held.holding?.accountId === account.accountId)
    const others = row.holdings.filter((held) => held !== cash)
    const sum = (rows: readonly HoldingBalance[]): number => rows.reduce((total, held) => total + held.balance.minor, 0)
    const liquid = account.balance.minor + sum(others.filter((held) => held.isLiquid))
    const locked = sum(others.filter((held) => !held.isLiquid))
    return {
      ...row,
      balance: money(liquid + locked, currency),
      liquid: money(liquid, currency),
      locked: money(locked, currency),
      // The Cash's own figure is what is left; short, it keeps none and the check says so.
      holdings: row.holdings.map((held) =>
        held === cash && split.left !== undefined ? { ...held, balance: split.left } : held,
      ),
      statement: {
        balance: account.balance,
        cashHoldingId: cash?.holdingId,
        parts: split.parts,
        cash: split.left,
        short: split.check.kind === 'OVER' ? split.check.by : undefined,
      },
    }
  })
}

/**
 * The holdings nobody has confirmed lately, for Home's attention list (D-176).
 *
 * A `RECORDED` holding nobody has counted in five months is the most likely
 * wrong figure in a document — nothing will ever arrive in the post to correct
 * it — so the app has to be the thing that asks.
 */
export function staleHoldings(
  db: Database,
  asOf: LocalDate,
  currency: CurrencyCode,
): readonly UnconfirmedHolding[] {
  // A reading is somebody counting it (M30 F5): its day stands as the last check.
  const worths = holdingWorths(db, currency)
  // A bank account's own Cash is what its statement leaves (M30 F7): the bank counts it, not a person.
  const inStatement = new Set(
    accountBalances(db, currency).flatMap((one) => (one.statementBalance === undefined ? [] : [one.accountId])),
  )
  const holdings = listHoldings(db)
    .filter((holding) => holding.accountId === undefined || !inStatement.has(holding.accountId))
    .map((holding) => {
      const read = worths.get(holding.id)?.asOf
      const day = read === undefined ? undefined : parseISODate(read)
      return day !== undefined && (holding.lastConfirmedAt === undefined || compareDates(day, holding.lastConfirmedAt) > 0)
        ? { ...holding, lastConfirmedAt: day }
        : holding
    })
  return unconfirmedHoldings(holdingBalances(listDeposits(db), holdings, currency, worthOf(worths)), asOf)
}

/** The worths as the valuations a balance takes: a reading replaces the sum (D-186). */
function worthOf(worths: ReadonlyMap<string, HoldingWorth>): ReadonlyMap<string, Money> {
  return new Map([...worths].map(([holdingId, one]) => [holdingId, one.worth]))
}
