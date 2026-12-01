/**
 * Savings math — balances, progress and liquidity.
 *
 * - A balance is never handed in, only summed from the deposits given, so no signature can carry
 *   a stale one (D-053, D-060, D-066).
 * - Liquid is a property of the holding (D-175); a rainy-day figure is the cushion's (D-360).
 * - "Cannot say" is a variant, never a zero: no quotient here can divide by zero.
 */

import { add, money, subtract, sum, type CurrencyCode, type Money } from '@/core/money.ts'
import { ratioBasisPoints, shareBasisPoints } from '@/core/percent.ts'
import type { GoalPartInput } from '@/domain/cushion.ts'
import {
  addMonths,
  compareDates,
  monthsBetween,
  toYearMonthString,
  yearMonthOf,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import { NON_CONTRIBUTION_SOURCE_KINDS } from '@/domain/model/savings.ts'
import type {
  DepositSourceKind,
  Holding,
  HoldingKind,
  HoldingPlace,
  HoldingProvenance,
  SavingDeposit,
  SavingGoal,
} from '@/domain/model/savings.ts'
import type { DeductionType, PaycheckWithLines } from '@/domain/model/paycheck.ts'

// --- Deposits and balances --------------------------------------------------

/**
 * Whether this row is money the user set aside: an opening balance or a gain is in the balance
 * but is not effort (D-081). A withdrawal is a contribution row with a negative sign.
 */
export function isContribution(deposit: SavingDeposit): boolean {
  return !NON_CONTRIBUTION_SOURCE_KINDS.includes(deposit.sourceKind)
}

/** The one summation every balance here goes through; private, so no caller has a second Σ. */
function balanceOf(deposits: readonly SavingDeposit[], currency: CurrencyCode): Money {
  return sum(
    deposits.map((deposit) => deposit.amount),
    currency,
  )
}

/**
 * Deposits in this document's currency, and the ones that are not — listed, never converted or
 * dropped, since there is no rate (D-003).
 */
function partitionByCurrency(
  deposits: readonly SavingDeposit[],
  currency: CurrencyCode,
): {
  readonly inCurrency: readonly SavingDeposit[]
  readonly otherCurrency: readonly SavingDeposit[]
} {
  const inCurrency: SavingDeposit[] = []
  const otherCurrency: SavingDeposit[] = []
  for (const deposit of deposits) {
    if (deposit.amount.currency === currency) inCurrency.push(deposit)
    else otherCurrency.push(deposit)
  }
  return { inCurrency, otherCurrency }
}

/**
 * What one holding holds, and whether the user can reach it. `holding` is absent when a deposit
 * names one this document lacks; it is kept so totals still match the deposits.
 */
export interface HoldingBalance {
  readonly holdingId: string
  readonly holding: Holding | undefined
  readonly balance: Money
  readonly depositCount: number
  /** An unknown holding is not liquid: understating what is reachable is the safe direction. */
  readonly isLiquid: boolean
  /** Set when the balance is units times a price rather than Σ its deposits (D-186). */
  readonly valuation: Money | undefined
}

/**
 * Every holding with what it holds — the grain every total here is assembled at (D-175). Empty
 * holdings are included, or an emptied פק"מ would look deleted.
 */
export function holdingBalances(
  deposits: readonly SavingDeposit[],
  holdings: readonly Holding[],
  currency: CurrencyCode,
  valuations?: ReadonlyMap<string, Money> | undefined,
): readonly HoldingBalance[] {
  const { inCurrency } = partitionByCurrency(deposits, currency)

  const running = new Map<string, { minor: number; count: number }>()
  for (const deposit of inCurrency) {
    const entry = running.get(deposit.holdingId) ?? { minor: 0, count: 0 }
    entry.minor += deposit.amount.minor
    entry.count += 1
    running.set(deposit.holdingId, entry)
  }

  const rows: HoldingBalance[] = holdings.map((holding) => {
    const entry = running.get(holding.id)
    const valued = valuations?.get(holding.id)
    return {
      holdingId: holding.id,
      holding,
      // A valuation replaces the sum rather than joining it, or a purchase counts twice (D-186).
      balance: valued ?? money(entry?.minor ?? 0, currency),
      depositCount: entry?.count ?? 0,
      isLiquid: holding.isLiquid,
      valuation: valued,
    }
  })

  const known = new Set(holdings.map((holding) => holding.id))
  for (const [holdingId, entry] of running) {
    if (known.has(holdingId)) continue
    rows.push({
      holdingId,
      holding: undefined,
      balance: money(entry.minor, currency),
      depositCount: entry.count,
      isLiquid: false,
      valuation: undefined,
    })
  }

  return rows
}

/**
 * The same money rolled up to where it sits, holdings underneath (D-176, D-177). A place has no
 * liquidity of its own, only its holdings' liquid and locked parts (D-175). Unknown holdings
 * gather into one row with `place` absent.
 */
export interface PlaceBalance {
  readonly holdingPlaceId: string
  readonly place: HoldingPlace | undefined
  readonly balance: Money
  readonly liquid: Money
  readonly locked: Money
  readonly depositCount: number
  readonly holdings: readonly HoldingBalance[]
  /**
   * Set on a bank or cash account's own place while it has a statement balance (D-376): each
   * goal saved in its Cash is a part, and the Cash is what no goal has taken.
   */
  readonly statement?: StatementPlace | undefined
}

export interface StatementPlace {
  /** The account's latest statement balance (D-325). */
  readonly balance: Money
  readonly cashHoldingId: string | undefined
  /** Each goal's part, largest first: its deposits into this account's Cash (D-360). */
  readonly parts: readonly GoalPartInput[]
  /** The balance less the parts. Undefined when the parts are more: a failed check, never a clamp. */
  readonly cash: Money | undefined
  /** How much more the parts are than the balance; undefined while they fit. */
  readonly short: Money | undefined
}

export function placeBalances(
  balances: readonly HoldingBalance[],
  places: readonly HoldingPlace[],
  currency: CurrencyCode,
): readonly PlaceBalance[] {
  const byPlace = new Map<string, HoldingBalance[]>()
  const orphans: HoldingBalance[] = []
  const known = new Set(places.map((place) => place.id))

  for (const row of balances) {
    // A fund is a holding in no place: it is a row of its own (D-389), not an orphan.
    if (row.holding?.fundType !== undefined) continue
    const placeId = row.holding?.holdingPlaceId
    if (placeId === undefined || !known.has(placeId)) {
      orphans.push(row)
      continue
    }
    const bucket = byPlace.get(placeId) ?? []
    bucket.push(row)
    byPlace.set(placeId, bucket)
  }

  const rowFor = (
    holdingPlaceId: string,
    place: HoldingPlace | undefined,
    rows: readonly HoldingBalance[],
  ): PlaceBalance => ({
    holdingPlaceId,
    place,
    balance: balanceAmounts(rows, currency),
    liquid: balanceAmounts(
      rows.filter((row) => row.isLiquid),
      currency,
    ),
    locked: balanceAmounts(
      rows.filter((row) => !row.isLiquid),
      currency,
    ),
    depositCount: rows.reduce((running, row) => running + row.depositCount, 0),
    holdings: rows,
  })

  const out = places.map((place) => rowFor(place.id, place, byPlace.get(place.id) ?? []))
  if (orphans.length > 0) out.push(rowFor('', undefined, orphans))
  return out
}

/**
 * Total savings, reachable and not. `liquid + locked === total` by construction: every holding
 * falls in one, an unknown one in `locked`. A fund is one of the holdings, counted once (D-389).
 */
interface LiquiditySplit {
  readonly total: Money
  readonly liquid: Money
  readonly locked: Money
  /** Holdings a deposit named and this document does not have. Counted as locked. */
  readonly unknownHoldingIds: readonly string[]
}

export function liquiditySplit(balances: readonly HoldingBalance[], currency: CurrencyCode): LiquiditySplit {
  const liquid = balanceAmounts(balances.filter((row) => row.isLiquid), currency)
  const locked = balanceAmounts(balances.filter((row) => !row.isLiquid), currency)

  return {
    total: add(liquid, locked),
    liquid,
    locked,
    unknownHoldingIds: balances
      .filter((row) => row.holding === undefined)
      .map((row) => row.holdingId),
  }
}

function balanceAmounts(
  balances: readonly { readonly balance: Money }[],
  currency: CurrencyCode,
): Money {
  return sum(
    balances.map((row) => row.balance),
    currency,
  )
}

// --- What a goal is aiming at -----------------------------------------------

/**
 * A month's expenses, two ways — what the cushion's months are of (D-360). Passed in from the one
 * function allowed to produce each: `fixedExpenseBasis` (D-053) and `bankSpendingBasis` (D-060).
 * Absent is a sentence, not a zero.
 */
export interface MonthlyExpenses {
  readonly fixedExpenses: Money | undefined
  readonly totalSpending: Money | undefined
  /**
   * Plan's buckets counted inside `fixedExpenses`, beside the bills: the cushion's
   * months are of these too. Empty or absent when none is ticked.
   */
  readonly alongside?: readonly { readonly name: string; readonly amount: Money }[]
}

/** What a goal is aiming at: the amount it stores, or nothing — an Emergency goal too (D-360). */
type EffectiveTarget = { readonly kind: 'NONE' } | { readonly kind: 'AMOUNT'; readonly amount: Money }

/** The target of a goal — one function, so the progress ring and required-monthly figure agree. */
export function effectiveTarget(goal: SavingGoal): EffectiveTarget {
  const stored = goal.targetAmount
  return stored === undefined ? { kind: 'NONE' } : { kind: 'AMOUNT', amount: stored }
}

/** The amount, when there is one. `undefined` covers both ways of not having one. */
export function targetAmountOf(target: EffectiveTarget): Money | undefined {
  return target.kind === 'AMOUNT' ? target.amount : undefined
}

// --- Progress ---------------------------------------------------------------

/**
 * How much a month, to get there on time. A passed date is `OVERDUE`, never a negative or infinite
 * figure. The months remaining include this one, so a goal due now asks for it all; the amount is
 * rounded up, since N payments of a rounded-down figure land short.
 */
type RequiredMonthly =
  | { readonly kind: 'NO_TARGET' }
  | { readonly kind: 'NO_TARGET_DATE'; readonly shortfall: Money }
  | { readonly kind: 'REACHED'; readonly surplus: Money }
  | {
      readonly kind: 'OVERDUE'
      readonly shortfall: Money
      readonly targetDate: LocalDate
      readonly monthsPast: number
    }
  | {
      readonly kind: 'REQUIRED'
      readonly amount: Money
      readonly shortfall: Money
      readonly monthsRemaining: number
    }

function requiredMonthly(
  goal: SavingGoal,
  target: EffectiveTarget,
  balance: Money,
  asOf: LocalDate,
): RequiredMonthly {
  const amount = targetAmountOf(target)
  if (amount === undefined) return { kind: 'NO_TARGET' }

  const shortfall = subtract(amount, balance)
  if (shortfall.minor <= 0) return { kind: 'REACHED', surplus: money(-shortfall.minor, balance.currency) }

  const targetDate = goal.targetDate
  if (targetDate === undefined) return { kind: 'NO_TARGET_DATE', shortfall }

  const monthsRemaining = monthsBetween(yearMonthOf(asOf), yearMonthOf(targetDate)) + 1
  if (monthsRemaining <= 0) {
    return {
      kind: 'OVERDUE',
      shortfall,
      targetDate,
      monthsPast: monthsBetween(yearMonthOf(targetDate), yearMonthOf(asOf)),
    }
  }

  return {
    kind: 'REQUIRED',
    amount: money(Math.ceil(shortfall.minor / monthsRemaining), shortfall.currency),
    shortfall,
    monthsRemaining,
  }
}

/** How many months of contributions the completion estimate averages over. */
const RECENT_CONTRIBUTION_WINDOW_MONTHS = 3

/** How far ahead a completion date is worth printing: fifty years. */
const PROJECTION_HORIZON_MONTHS = 600

/**
 * When the goal gets there at the net rate of the last three months; a rate of zero or less is
 * its own variant carrying the rate. The window ends at the current month (unlike D-055), so a
 * deposit made this morning moves the estimate.
 */
type ProjectedCompletion =
  | { readonly kind: 'NO_TARGET' }
  | { readonly kind: 'REACHED' }
  | {
      readonly kind: 'NOT_AT_THIS_RATE'
      readonly monthlyRate: Money
      readonly from: YearMonth
      readonly to: YearMonth
    }
  | {
      readonly kind: 'BEYOND_HORIZON'
      readonly monthlyRate: Money
      readonly months: number
      readonly from: YearMonth
      readonly to: YearMonth
    }
  | {
      readonly kind: 'PROJECTED'
      readonly monthlyRate: Money
      readonly months: number
      readonly period: YearMonth
      readonly from: YearMonth
      readonly to: YearMonth
    }

function projectedCompletion(
  deposits: readonly SavingDeposit[],
  target: EffectiveTarget,
  balance: Money,
  asOf: LocalDate,
): ProjectedCompletion {
  const amount = targetAmountOf(target)
  if (amount === undefined) return { kind: 'NO_TARGET' }

  const shortfall = subtract(amount, balance)
  if (shortfall.minor <= 0) return { kind: 'REACHED' }

  const to = yearMonthOf(asOf)
  const from = addMonths(to, -(RECENT_CONTRIBUTION_WINDOW_MONTHS - 1))
  // Contributions only: a market gain must not bring the completion date forward (D-081).
  const inWindow = deposits.filter((deposit) => {
    if (!isContribution(deposit)) return false
    const period = yearMonthOf(deposit.date)
    return monthsBetween(from, period) >= 0 && monthsBetween(period, to) >= 0
  })

  const netMinor = inWindow.reduce((running, deposit) => running + deposit.amount.minor, 0)
  const monthlyRate = money(
    Math.trunc(netMinor / RECENT_CONTRIBUTION_WINDOW_MONTHS),
    balance.currency,
  )
  if (monthlyRate.minor <= 0) return { kind: 'NOT_AT_THIS_RATE', monthlyRate, from, to }

  const months = Math.ceil(shortfall.minor / monthlyRate.minor)
  if (months > PROJECTION_HORIZON_MONTHS) {
    return { kind: 'BEYOND_HORIZON', monthlyRate, months, from, to }
  }

  return { kind: 'PROJECTED', monthlyRate, months, period: addMonths(to, months), from, to }
}

/** How far back the activity figures look. */
const ACTIVITY_WINDOW_MONTHS = 12

/**
 * Whether the user is actually feeding this goal. Only a positive contribution counts; the streak
 * may end at last month, since a partial month is not a verdict (D-055).
 */
interface ContributionActivity {
  readonly lastDepositDate: LocalDate | undefined
  readonly monthsSinceLastDeposit: number | undefined
  /** Consecutive months with a contribution, counting back from now. */
  readonly streakMonths: number
  /** Months with a contribution in the last `windowMonths`. */
  readonly monthsWithContribution: number
  readonly windowMonths: number
}

function contributionActivity(
  deposits: readonly SavingDeposit[],
  asOf: LocalDate,
): ContributionActivity {
  const contributions = deposits.filter(
    (deposit) => deposit.amount.minor > 0 && isContribution(deposit),
  )
  const months = new Set(contributions.map((deposit) => toYearMonthString(yearMonthOf(deposit.date))))

  const latest = contributions.reduce<LocalDate | undefined>(
    (newest, deposit) =>
      newest === undefined || compareDates(deposit.date, newest) > 0 ? deposit.date : newest,
    undefined,
  )

  const thisMonth = yearMonthOf(asOf)
  let cursor = months.has(toYearMonthString(thisMonth))
    ? thisMonth
    : addMonths(thisMonth, -1)
  let streakMonths = 0
  while (months.has(toYearMonthString(cursor))) {
    streakMonths += 1
    cursor = addMonths(cursor, -1)
  }

  let monthsWithContribution = 0
  for (let back = 0; back < ACTIVITY_WINDOW_MONTHS; back += 1) {
    if (months.has(toYearMonthString(addMonths(thisMonth, -back)))) monthsWithContribution += 1
  }

  return {
    lastDepositDate: latest,
    monthsSinceLastDeposit:
      latest === undefined ? undefined : monthsBetween(yearMonthOf(latest), thisMonth),
    streakMonths,
    monthsWithContribution,
    windowMonths: ACTIVITY_WINDOW_MONTHS,
  }
}

/** One goal, with its balance computed from the deposits it was given and every figure beside it. */
export interface GoalProgress {
  readonly goal: SavingGoal
  /** Σ every deposit, withdrawals included as negatives. Never stored. */
  readonly balance: Money
  /** What the target is measured against: the balance, for every kind of goal. */
  readonly progressBalance: Money
  /**
   * The four ways money got here: `openingBalance + contributed + withdrawn + growth === balance`,
   * `withdrawn` negative and `growth` negative in a bad year (D-081).
   */
  readonly openingBalance: Money
  /** Σ the positive contributions. Excludes the opening balance and growth. */
  readonly contributed: Money
  /** Σ the withdrawals, as the negative figure they are stored as. */
  readonly withdrawn: Money
  /** Σ the `GROWTH` rows. Negative in a year the market took some back. */
  readonly growth: Money
  readonly depositCount: number
  readonly holdings: readonly HoldingBalance[]
  readonly liquid: Money
  readonly locked: Money
  readonly target: EffectiveTarget
  /** `progressBalance ÷ target`. Absent when there is no target to be a share of. */
  readonly progressBasisPoints: number | undefined
  readonly required: RequiredMonthly
  readonly completion: ProjectedCompletion
  readonly activity: ContributionActivity
  /** Deposits in another currency. Listed, never converted (D-003). */
  readonly otherCurrency: readonly SavingDeposit[]
  /**
   * Why the goal's totals are not one figure: deposits in two currencies fold to nothing (D-349),
   * and a screen shows this sentence instead of the zeroed figures.
   */
  readonly unchecked: string | undefined
}

/**
 * The totals the pack declares on `saving_goal`, read by the repository. `undefined` is a figure
 * the engine would not give: deposits in two currencies.
 */
export interface GoalFigures {
  /** `balance`: Σ every deposit. */
  readonly balance: Money | undefined
  /** `opening`: Σ the `OPENING_BALANCE` deposits. */
  readonly opening: Money | undefined
  /** `growth`: Σ the `GROWTH` deposits. */
  readonly growth: Money | undefined
  /** `liquid`: Σ the deposits in a holding that is liquid. */
  readonly liquid: Money | undefined
  /** `put_in`: `balance - growth`. */
  readonly putIn: Money | undefined
  /** `progress`: `balance / target`, a share; empty with no target. */
  readonly progress: number | undefined
}

/** A goal the repository was not asked about: nothing worked out, so nothing claimed. */
const NO_FIGURES: GoalFigures = {
  balance: undefined,
  opening: undefined,
  growth: undefined,
  liquid: undefined,
  putIn: undefined,
  progress: undefined,
}

/** The sentence a goal whose deposits are in two currencies carries. */
const GOAL_MIXED_CURRENCY =
  'Its deposits are in more than one currency, and nothing in this document knows a rate between them — ' +
  'so its balance is not one figure.'

export interface GoalProgressInput {
  readonly goal: SavingGoal
  /** Every deposit, or this goal's. Filtered by `goalId` either way. */
  readonly deposits: readonly SavingDeposit[]
  readonly holdings: readonly Holding[]
  /** The domain has no clock. */
  readonly asOf: LocalDate
  readonly currency: CurrencyCode
  /** What the document works out about this goal — its declared totals. */
  readonly figures: GoalFigures
}

export function goalProgress(input: GoalProgressInput): GoalProgress {
  const mine = input.deposits.filter((deposit) => deposit.goalId === input.goal.id)
  const { inCurrency, otherCurrency } = partitionByCurrency(mine, input.currency)

  const holdings = holdingBalances(inCurrency, input.holdings, input.currency)

  // The totals are the document's, folded by the engine; nothing here adds the deposits again.
  // A goal wholly in another currency reads zero here (D-003); one in two currencies has no
  // figure at all (D-349).
  const zero = money(0, input.currency)
  const read = input.figures
  const here = (one: Money | undefined): Money | undefined => (one?.currency === input.currency ? one : undefined)
  const elsewhere = read.balance !== undefined && read.balance.currency !== input.currency
  const unchecked = read.balance === undefined ? GOAL_MIXED_CURRENCY : undefined
  const figure = (one: Money | undefined): Money => here(one) ?? zero
  const balance = figure(read.balance)
  const liquid = figure(read.liquid)
  const openingBalance = figure(read.opening)
  const growth = figure(read.growth)

  const progressBalance = balance

  const target = effectiveTarget(input.goal)
  const amount = targetAmountOf(target)
  const progressBasisPoints =
    unchecked !== undefined || elsewhere || amount === undefined
      ? undefined
      : read.progress === undefined
        ? ratioBasisPoints(progressBalance, amount)
        : shareBasisPoints(read.progress)

  return {
    goal: input.goal,
    balance,
    progressBalance,
    openingBalance,
    contributed: balanceOf(
      inCurrency.filter((deposit) => deposit.amount.minor > 0 && isContribution(deposit)),
      input.currency,
    ),
    withdrawn: balanceOf(
      inCurrency.filter((deposit) => deposit.amount.minor < 0 && isContribution(deposit)),
      input.currency,
    ),
    growth,
    depositCount: inCurrency.length,
    holdings: holdings.filter((row) => row.depositCount > 0),
    liquid,
    locked: subtract(balance, liquid),
    target,
    progressBasisPoints,
    required: requiredMonthly(input.goal, target, progressBalance, input.asOf),
    completion: projectedCompletion(inCurrency, target, progressBalance, input.asOf),
    activity: contributionActivity(inCurrency, input.asOf),
    otherCurrency,
    unchecked,
  }
}

// --- The overview -----------------------------------------------------------

/**
 * One cell of the goal × place matrix, a goal's holdings at one place summed. Zero cells are
 * omitted; an empty `holdingPlaceId` is money in a holding this document no longer has.
 */
interface GoalPlaceAmount {
  readonly goalId: string
  readonly holdingPlaceId: string
  readonly balance: Money
}

/**
 * Everything the savings screens need in one pass, so no two disagree. `orphaned` holds deposits
 * naming a goal this document lacks, so a total stays checkable against the deposit list.
 */
export interface SavingsOverview {
  readonly goals: readonly GoalProgress[]
  /** Every holding with what it holds. The grain the totals are built at. */
  readonly holdings: readonly HoldingBalance[]
  /** The same money rolled up to where it sits, holdings underneath. */
  readonly places: readonly PlaceBalance[]
  readonly cells: readonly GoalPlaceAmount[]
  readonly liquidity: LiquiditySplit
  /**
   * Σ the goals' balances. `liquidity.total` deliberately differs: it carries the funds, and a
   * position at what it is worth where this carries what was paid in (D-186).
   */
  readonly inGoals: Money
  readonly orphaned: readonly SavingDeposit[]
  readonly otherCurrency: readonly SavingDeposit[]
}

export interface SavingsOverviewInput {
  readonly goals: readonly SavingGoal[]
  readonly deposits: readonly SavingDeposit[]
  readonly holdings: readonly Holding[]
  readonly places: readonly HoldingPlace[]
  readonly asOf: LocalDate
  readonly currency: CurrencyCode
  readonly monthly?: MonthlyExpenses
  /** What the document works out about each goal, by id. */
  readonly goalFigures: ReadonlyMap<string, GoalFigures>
  /**
   * What each valued holding is worth (D-186). It reaches the places and the liquidity split, never
   * the goals: a goal owns only the deposits that bought a position (D-074).
   */
  readonly valuations?: ReadonlyMap<string, Money> | undefined
}

export function savingsOverview(input: SavingsOverviewInput): SavingsOverview {
  const known = new Set(input.goals.map((goal) => goal.id))
  const owned = input.deposits.filter((deposit) => known.has(deposit.goalId))
  const orphaned = input.deposits.filter((deposit) => !known.has(deposit.goalId))
  const { inCurrency, otherCurrency } = partitionByCurrency(owned, input.currency)

  const goals = input.goals.map((goal) =>
    goalProgress({
      goal,
      figures: input.goalFigures.get(goal.id) ?? NO_FIGURES,
      deposits: inCurrency,
      holdings: input.holdings,
      asOf: input.asOf,
      currency: input.currency,
      ...(input.monthly === undefined ? {} : { monthly: input.monthly }),
    }),
  )

  // The matrix is goal × place, not goal × holding (D-176), so a goal's holdings fold up to
  // their places here.
  const placeOf = new Map(input.holdings.map((holding) => [holding.id, holding.holdingPlaceId]))
  const cells: GoalPlaceAmount[] = []
  for (const progress of goals) {
    const running = new Map<string, number>()
    for (const row of progress.holdings) {
      const placeId = placeOf.get(row.holdingId) ?? ''
      running.set(placeId, (running.get(placeId) ?? 0) + row.balance.minor)
    }
    for (const [holdingPlaceId, minor] of running) {
      if (minor === 0) continue
      cells.push({ goalId: progress.goal.id, holdingPlaceId, balance: money(minor, input.currency) })
    }
  }

  const holdings = holdingBalances(
    inCurrency,
    input.holdings,
    input.currency,
    input.valuations,
  )

  return {
    goals,
    holdings,
    places: placeBalances(holdings, input.places, input.currency),
    cells,
    liquidity: liquiditySplit(holdings, input.currency),
    inGoals: sum(
      goals.map((progress) => progress.balance),
      input.currency,
    ),
    orphaned,
    otherCurrency,
  }
}

// --- The money map ----------------------------------------------------------

/**
 * One fund as the map sees it, read and never written here. A fund is a holding in no place
 * (D-389), so it is a row of its own whose figure is its holding's (D-177). Assembled by the
 * repository from `FundAccount` and its latest reading.
 */
export interface FundRow {
  readonly fundId: string
  readonly name: string
  readonly institution: string | undefined
  readonly balance: Money
  /** The snapshot's as-of date. Absent when the fund has no reading yet. */
  readonly asOf: LocalDate | undefined
}

/** A fund's row on the map: always `TRANSCRIBED` and never liquid (D-074). */
export interface MoneyMapFund extends FundRow {
  readonly provenance: HoldingProvenance
  readonly isLiquid: boolean
}

/**
 * Where the money is, how much, and how much to believe it — assembled in one function (D-177)
 * so `liquid + locked === total` is the domain's, not a screen's.
 */
export interface MoneyMap {
  readonly places: readonly PlaceBalance[]
  readonly funds: readonly MoneyMapFund[]
  readonly liquidity: LiquiditySplit
  /** Money in a holding this document does not have. Locked, and named. */
  readonly unknownHoldingIds: readonly string[]
}

interface MoneyMapInput {
  readonly deposits: readonly SavingDeposit[]
  readonly holdings: readonly Holding[]
  readonly places: readonly HoldingPlace[]
  readonly funds?: readonly FundRow[]
  /** What each valued holding is worth (D-186); a holding not named here is Σ its deposits. */
  readonly valuations?: ReadonlyMap<string, Money> | undefined
  readonly currency: CurrencyCode
}

export function moneyMap(input: MoneyMapInput): MoneyMap {
  const funds = input.funds ?? []
  const balances = holdingBalances(
    input.deposits,
    input.holdings,
    input.currency,
    input.valuations,
  )
  // A fund is one of the holdings (D-389): counted once, and its map line carries that row's figure.
  const liquidity = liquiditySplit(balances, input.currency)
  const held = new Map(balances.map((row) => [row.holdingId, row.balance]))

  return {
    places: placeBalances(balances, input.places, input.currency),
    funds: funds.map((fund) => ({
      ...fund,
      balance: held.get(fund.fundId) ?? fund.balance,
      provenance: 'TRANSCRIBED',
      isLiquid: false,
    })),
    liquidity,
    unknownHoldingIds: liquidity.unknownHoldingIds,
  }
}

/**
 * How long a holding may go unconfirmed before the app says so: five months, a month sooner than
 * a fund's stale reading, since nothing sends a statement for the envelope in a drawer.
 */
const UNCONFIRMED_HOLDING_MONTHS = 5

/** One holding nobody has counted lately, with how long it has been. */
export interface UnconfirmedHolding {
  readonly holdingId: string
  readonly holding: Holding
  readonly balance: Money
  /** Absent when it has never been confirmed at all, which is not zero months. */
  readonly monthsSince: number | undefined
}

/**
 * The holdings with money in them whose balance nobody has checked lately (D-091, D-176).
 * Never-confirmed is `undefined` months, not a large number.
 */
export function unconfirmedHoldings(
  balances: readonly HoldingBalance[],
  asOf: LocalDate,
  months: number = UNCONFIRMED_HOLDING_MONTHS,
): readonly UnconfirmedHolding[] {
  const out: UnconfirmedHolding[] = []

  for (const row of balances) {
    const holding = row.holding
    if (holding === undefined || holding.isArchived) continue
    if (row.balance.minor === 0) continue

    const confirmed = holding.lastConfirmedAt
    if (confirmed === undefined) {
      out.push({ holdingId: row.holdingId, holding, balance: row.balance, monthsSince: undefined })
      continue
    }

    const since = monthsBetween(confirmed, asOf)
    if (since >= months) {
      out.push({ holdingId: row.holdingId, holding, balance: row.balance, monthsSince: since })
    }
  }

  return out
}

// --- Payroll savings --------------------------------------------------------

/**
 * What a payslip says should have reached a saving goal — derived from `PaycheckLine` ×
 * `DeductionType.linkedSavingGoalId` every time, never stored (D-066).
 *
 * One per goal per payslip, not per line: `updatePaycheck` rewrites a slip's lines, so a line id
 * does not survive an edit, and a deposit keyed on one would be recreated by every correction.
 * Employee and employer sides both count.
 */
interface PayrollSavingDeposit {
  readonly goalId: string
  readonly paycheckId: string
  /** `paycheckId:goalId` — stable across an edit, unlike a line id. */
  readonly sourceRefId: string
  readonly period: YearMonth
  readonly date: LocalDate
  readonly amount: Money
  /** The goal's default holding, when it has one. */
  readonly holdingId: string | undefined
}

/** The one definition of "which generated deposit is this", shared by every caller. */
export function payrollDepositRef(paycheckId: string, goalId: string): string {
  return `${paycheckId}:${goalId}`
}

export function payrollSavingDeposits(
  entries: readonly PaycheckWithLines[],
  types: readonly DeductionType[],
  goals: readonly SavingGoal[],
): readonly PayrollSavingDeposit[] {
  const byType = new Map(types.map((type) => [type.id, type]))
  const byGoal = new Map(goals.map((goal) => [goal.id, goal]))
  const deposits: PayrollSavingDeposit[] = []

  for (const entry of entries) {
    const perGoal = new Map<string, number>()

    for (const line of entry.lines) {
      const type = byType.get(line.deductionTypeId)
      const goalId = type?.linkedSavingGoalId
      if (goalId === undefined || !byGoal.has(goalId)) continue

      const minor = line.employeeAmount.minor + (line.employerAmount?.minor ?? 0)
      perGoal.set(goalId, (perGoal.get(goalId) ?? 0) + minor)
    }

    for (const [goalId, minor] of perGoal) {
      // Lines that cancel out contributed nothing, and a deposit is never zero.
      if (minor === 0) continue

      deposits.push({
        goalId,
        paycheckId: entry.paycheck.id,
        sourceRefId: payrollDepositRef(entry.paycheck.id, goalId),
        period: entry.paycheck.period,
        date: entry.paycheck.paymentDate,
        amount: money(minor, entry.paycheck.gross.currency),
        holdingId: byGoal.get(goalId)?.defaultHoldingId,
      })
    }
  }

  return deposits
}

/**
 * The key a generated deposit is unique per, so the repository's upsert and the unique index agree.
 * A `MANUAL` deposit has none: two identical ones on one day are two deposits.
 */
export function depositSourceKey(
  sourceKind: DepositSourceKind,
  sourceRefId: string | undefined,
): string | undefined {
  if (sourceKind === 'MANUAL' || sourceRefId === undefined) return undefined
  return `${sourceKind}:${sourceRefId}`
}

// --- Validation -------------------------------------------------------------

/** The band a rate is held inside: ±20% a year — a guard against typos, not a view of markets (D-072). */
const MAX_EXPECTED_RETURN_BASIS_POINTS = 2_000

export type GoalProblem =
  | 'NO_NAME'
  | 'NEGATIVE_TARGET'

/** What makes a goal unenterable. A goal with no target and no date is valid. */
export function validateGoal(goal: SavingGoal): readonly GoalProblem[] {
  const problems: GoalProblem[] = []

  if (goal.name.trim() === '') problems.push('NO_NAME')
  if (goal.targetAmount !== undefined && goal.targetAmount.minor < 0) {
    problems.push('NEGATIVE_TARGET')
  }

  return [...new Set(problems)]
}

type HoldingPlaceProblem = 'NO_NAME'

/** A place is a name and a kind, so this is a name check; rates are checked on the holding (D-175). */
export function validateHoldingPlace(place: HoldingPlace): readonly HoldingPlaceProblem[] {
  return place.name.trim() === '' ? ['NO_NAME'] : []
}

type HoldingProblem = 'NO_NAME' | 'RETURN_OUT_OF_RANGE' | 'FEE_OUT_OF_RANGE'

/**
 * Whether a holding's money is reachable, worked out rather than asked: a term not yet ended
 * locks it; otherwise cash, a fund and a security are reachable, and a termless deposit or a
 * track is not.
 */
export function reachableOf(kind: HoldingKind, termEndDate: LocalDate | undefined, asOf: LocalDate): boolean {
  if (termEndDate !== undefined) return compareDates(termEndDate, asOf) <= 0
  return kind === 'CASH' || kind === 'FUND' || kind === 'SECURITY'
}

/**
 * Where a holding's figure comes from, read off what the document has: a reading with a quantity
 * is `VALUED`, one without is `TRANSCRIBED`, none is `RECORDED`.
 */
export function provenanceOf(readings: readonly { readonly quantityMicro: number | undefined }[]): HoldingProvenance {
  if (readings.some((reading) => reading.quantityMicro !== undefined)) return 'VALUED'
  return readings.length > 0 ? 'TRANSCRIBED' : 'RECORDED'
}

/** What makes a holding unenterable. Provenance is not checked: any of the three is legitimate (D-176). */
export function validateHolding(holding: Holding): readonly HoldingProblem[] {
  const problems: HoldingProblem[] = []

  if (holding.name.trim() === '') problems.push('NO_NAME')

  const expected = holding.expectedReturn
  if (
    expected !== undefined &&
    Math.abs(expected.basisPoints) > MAX_EXPECTED_RETURN_BASIS_POINTS
  ) {
    problems.push('RETURN_OUT_OF_RANGE')
  }

  // A fee takes the return's bound without the negative half: a fee that pays you is not a fee.
  if (
    holding.feeBasisPoints !== undefined &&
    (holding.feeBasisPoints < 0 || holding.feeBasisPoints > MAX_EXPECTED_RETURN_BASIS_POINTS)
  ) {
    problems.push('FEE_OUT_OF_RANGE')
  }

  return problems
}

export type DepositProblem =
  | 'UNKNOWN_GOAL'
  | 'ZERO_AMOUNT'
  /** Blocked; the screen offers to reopen the goal. */
  | 'CLOSED_GOAL'
  | 'UNKNOWN_HOLDING'
  /** A withdrawal must say why. The price of modelling it as a negative deposit. */
  | 'WITHDRAWAL_WITHOUT_REASON'
  | 'MIXED_CURRENCY'

interface DepositContext {
  readonly goal: SavingGoal | undefined
  readonly holdings: readonly Holding[]
}

/**
 * What makes a deposit unenterable. A withdrawal larger than the balance is only a
 * `depositWarnings` case: the records may be incomplete, and it already happened.
 */
export function validateDeposit(
  deposit: SavingDeposit,
  context: DepositContext,
): readonly DepositProblem[] {
  const problems: DepositProblem[] = []
  const goal = context.goal

  if (goal === undefined) problems.push('UNKNOWN_GOAL')
  else if (goal.isClosed) problems.push('CLOSED_GOAL')

  if (deposit.amount.minor === 0) problems.push('ZERO_AMOUNT')
  // A fall must say why — except a `GROWTH` row, whose kind is the why; asking would push a loss
  // into being recorded as a withdrawal (D-081).
  if (
    deposit.amount.minor < 0 &&
    deposit.sourceKind !== 'GROWTH' &&
    (deposit.note ?? '').trim() === ''
  ) {
    problems.push('WITHDRAWAL_WITHOUT_REASON')
  }
  if (!context.holdings.some((holding) => holding.id === deposit.holdingId)) {
    problems.push('UNKNOWN_HOLDING')
  }
  if (
    goal?.targetAmount !== undefined &&
    goal.targetAmount.currency !== deposit.amount.currency
  ) {
    problems.push('MIXED_CURRENCY')
  }

  return [...new Set(problems)]
}

export type DepositWarning = 'WITHDRAWAL_EXCEEDS_BALANCE'

/**
 * What is worth saying about a deposit that is still allowed. This deposit is taken out of
 * `existing` by id, so editing a withdrawal does not warn about itself.
 */
export function depositWarnings(
  deposit: SavingDeposit,
  existing: readonly SavingDeposit[],
): readonly DepositWarning[] {
  if (deposit.amount.minor >= 0) return []

  const others = existing.filter(
    (other) =>
      other.id !== deposit.id &&
      other.goalId === deposit.goalId &&
      other.amount.currency === deposit.amount.currency,
  )
  const balance = balanceOf(others, deposit.amount.currency)

  return balance.minor + deposit.amount.minor < 0 ? ['WITHDRAWAL_EXCEEDS_BALANCE'] : []
}

type TransferProblem =
  | 'NOT_TWO_LEGS'
  | 'DOES_NOT_NET_TO_ZERO'
  | 'SAME_HOLDING'
  | 'MIXED_CURRENCY'

/** A move between holdings: two deposits that must net to zero, or the goal's balance moves. */
export function validateTransfer(legs: readonly SavingDeposit[]): readonly TransferProblem[] {
  const problems: TransferProblem[] = []
  if (legs.length !== 2) problems.push('NOT_TWO_LEGS')

  const first = legs[0]
  if (first === undefined) return problems

  if (legs.some((leg) => leg.amount.currency !== first.amount.currency)) {
    problems.push('MIXED_CURRENCY')
  } else if (
    // A single leg is already `NOT_TWO_LEGS`; only a group can fail to net.
    legs.length > 1 &&
    legs.reduce((running, leg) => running + leg.amount.minor, 0) !== 0
  ) {
    problems.push('DOES_NOT_NET_TO_ZERO')
  }

  if (new Set(legs.map((leg) => leg.holdingId)).size < legs.length) {
    problems.push('SAME_HOLDING')
  }

  return [...new Set(problems)]
}
