/**
 * Debt math — outstanding balances, payoff projections, the four discovery
 * mechanisms, and the one total the splitter is allowed to subtract.
 * - An outstanding balance is never handed in, only computed from principal and payments.
 * - A payment reduces a debt by its principal part, never by its amount (D-083).
 * - Nothing discovered can be discovered twice: `paymentSourceKey` defines "the same payment".
 * - A row two debts both claim is an ambiguity for the user, never two payments.
 */

import {
  abs,
  add,
  compare,
  money,
  subtract,
  sum,
  zero,
  type CurrencyCode,
  type Money,
} from '@/core/money.ts'
import { shareBasisPoints } from '@/core/percent.ts'
import { normalizeMerchant } from '@/core/text.ts'
import {
  addMonths,
  compareDates,
  compareYearMonths,
  monthsBetween,
  toYearMonthString,
  yearMonthOf,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import { MAX_PATTERN_LENGTH, containsMerchant } from '@/domain/categorization.ts'
import { isActiveIn } from '@/domain/fixedExpenses.ts'
import type { FixedExpense } from '@/domain/model/fixed.ts'
import type { DeductionType, PaycheckWithLines } from '@/domain/model/paycheck.ts'
import type {
  AutoTracking,
  Debt,
  DebtPayment,
  PaymentObservation,
  PaymentSourceKind,
} from '@/domain/model/debt.ts'

/** A debt with the payments that belong to it. The shape `PaycheckWithLines` takes. */
export interface DebtWithPayments {
  readonly debt: Debt
  readonly payments: readonly DebtPayment[]
}

// --- Payments and balances --------------------------------------------------

/** Oldest first, then by id so a same-day pair always reads the same way. */
export function sortPayments(payments: readonly DebtPayment[]): readonly DebtPayment[] {
  return [...payments].sort(
    (a, b) => compareDates(a.date, b.date) || a.id.localeCompare(b.id),
  )
}

/** A draft payment's principal part (`amount - interest`); a stored one carries the document's `principalPart`. */
export function draftPrincipalPart(amount: Money, interest: Money): Money | undefined {
  return interest.currency === amount.currency ? subtract(amount, interest) : undefined
}

/**
 * What the document works out about one debt — the pack's totals and worked-out
 * columns on `debt`. A payment in another currency makes them unchecked rather
 * than quietly left out (D-349); `undefined` is a figure the engine would not give.
 */
export interface DebtFigures {
  /** `principal_paid`: Σ each payment's `principal_part`, confirmed or not. */
  readonly principalPaid: Money | undefined
  /** `total_paid`: Σ `amount`, interest included. */
  readonly totalPaid: Money | undefined
  /** `interest_paid`: `total_paid - principal_paid`. */
  readonly interestPaid: Money | undefined
  /** `outstanding`: `principal - principal_paid`. */
  readonly outstanding: Money | undefined
  /** `unconfirmed`: Σ `principal_part` of the payments not yet confirmed. */
  readonly unconfirmed: Money | undefined
  /** `unconfirmed_count`. */
  readonly unconfirmedCount: number | undefined
  /** `progress`: `principal_paid / principal`, a share. */
  readonly progress: number | undefined
}

/**
 * What a debt has come down to, or why that cannot be said. The unconfirmed share
 * is marked beside the total, never withheld: the money has left the account.
 * `UNCHECKED` is a variant, never a smaller number (D-349): there is no rate (D-003).
 */
export type DebtBalance =
  | {
      readonly kind: 'KNOWN'
      readonly principal: Money
      /** Σ principal part, confirmed and not. What outstanding counts down by. */
      readonly principalPaid: Money
      readonly interestPaid: Money
      /** Σ `amount`. What actually left the account, interest included. */
      readonly totalPaid: Money
      /** `principal − principalPaid`. Negative when overpaid; see `overpaidBy`. */
      readonly outstanding: Money
      /** How much of `principalPaid` is still awaiting an answer. */
      readonly unconfirmedPrincipal: Money
      readonly unconfirmedCount: number
      /** Paid ÷ principal, capped at 100%. Undefined when the principal is zero. */
      readonly progressBasisPoints: number | undefined
      /** The "overpaid by X" that offers to close the debt. */
      readonly overpaidBy: Money | undefined
      readonly isSettled: boolean
    }
  | {
      readonly kind: 'UNCHECKED'
      readonly principal: Money
      /** Why the payments do not add up to one figure, in a sentence. */
      readonly reason: string
      readonly unconfirmedCount: number
    }

/** The sentence an unchecked balance carries. */
export const MIXED_CURRENCY_REASON =
  'A payment here is in another currency than the debt, or its interest in another than the payment, and ' +
  'nothing in this document knows a rate between them — so what is owed is not one figure.'

/** A debt's balance from what the document works out about it. */
export function debtBalance(debt: Debt, figures: DebtFigures): DebtBalance {
  const principal = debt.principalAmount
  const currency = principal.currency
  const unconfirmedCount = figures.unconfirmedCount ?? 0
  const known = (one: Money | undefined): one is Money => one !== undefined && one.currency === currency
  const { principalPaid, totalPaid, interestPaid, outstanding, unconfirmed } = figures
  if (!known(principalPaid) || !known(totalPaid) || !known(interestPaid) || !known(outstanding) || !known(unconfirmed)) {
    return { kind: 'UNCHECKED', principal, reason: MIXED_CURRENCY_REASON, unconfirmedCount }
  }
  return {
    kind: 'KNOWN',
    principal,
    principalPaid,
    interestPaid,
    totalPaid,
    outstanding,
    unconfirmedPrincipal: unconfirmed,
    unconfirmedCount,
    progressBasisPoints: progressOf(figures.progress),
    overpaidBy: outstanding.minor < 0 ? abs(outstanding) : undefined,
    isSettled: outstanding.minor <= 0,
  }
}

/** One step of a debt coming down: what was outstanding, and from when. */
export interface BalancePoint {
  readonly date: LocalDate
  /** What was still owed immediately after this point. */
  readonly outstanding: Money
  /** The payment that produced it. Absent on the opening point. */
  readonly payment: DebtPayment | undefined
}

/**
 * What was owed over time: a step per payment, since a debt sits still between
 * payments. It steps by principal, so a mostly-interest payment barely moves it;
 * a payment with no `principalPart`, or in another currency, is not a step (D-003).
 */
export function balanceOverTime(
  debt: Debt,
  payments: readonly DebtPayment[],
): readonly BalancePoint[] {
  const currency = debt.principalAmount.currency
  const points: BalancePoint[] = [
    { date: debt.openedDate, outstanding: debt.principalAmount, payment: undefined },
  ]

  let running = debt.principalAmount
  for (const payment of sortPayments(payments)) {
    const part = payment.principalPart
    if (part === undefined || part.currency !== currency) continue
    running = subtract(running, part)
    points.push({ date: payment.date, outstanding: running, payment })
  }

  return points
}

/** Paid ÷ principal for the progress ring, capped at full (overpayment is its own figure); no principal, no ratio. */
function progressOf(share: number | undefined): number | undefined {
  if (share === undefined) return undefined
  return Math.max(0, Math.min(10_000, shareBasisPoints(share)))
}

// --- When it will be paid off -----------------------------------------------

/** The payoff window: the average monthly payment over the last three paid months. */
const RECENT_PAYMENT_MONTHS = 3

/** Fifty years. Past it, a projection is arithmetic rather than information. */
const PAYOFF_HORIZON_MONTHS = 600

/**
 * How many monthly payments of `each` clear `left`: 0 when nothing is left,
 * `undefined` when nothing goes in or it would take past the horizon.
 *
 * Ceiling division on minor units — a last, smaller payment is still a month.
 */
export function paymentsToClear(left: Money, each: Money): number | undefined {
  if (left.minor <= 0) return 0
  if (each.minor <= 0) return undefined
  const months = Math.ceil(left.minor / each.minor)
  return months > PAYOFF_HORIZON_MONTHS ? undefined : months
}

/** The newest month a payment in `currency` landed in, if any did. */
export function lastPaymentMonth(
  payments: readonly DebtPayment[],
  currency: CurrencyCode,
): YearMonth | undefined {
  let newest: YearMonth | undefined
  for (const payment of payments) {
    if (payment.amount.currency !== currency) continue
    const month = yearMonthOf(payment.date)
    if (newest === undefined || compareYearMonths(month, newest) > 0) newest = month
  }
  return newest
}

/**
 * The month the last of `payments` monthly payments lands in — one figure for both
 * the debt's "Clear by" and the list's "Paid off" (D-640). What is left is after
 * every recorded payment, so counting starts this month while its payment has not
 * landed, else the month after the newest payment. `from` is passed in, not read
 * off a clock (D-062); `payments` is at least 1.
 */
export function payoffMonth(
  from: YearMonth,
  payments: number,
  lastPaid: YearMonth | undefined,
): YearMonth {
  const first =
    lastPaid !== undefined && compareYearMonths(lastPaid, from) >= 0 ? addMonths(lastPaid, 1) : from
  return addMonths(first, Math.max(1, payments) - 1)
}

/**
 * Where a projection's monthly figure came from: `OBSERVED` from what was paid
 * (wins when there is enough), `EXPECTED` from the figure entered on the debt.
 */
const PAYOFF_BASES = ['OBSERVED', 'EXPECTED'] as const

type PayoffBasis = (typeof PAYOFF_BASES)[number]

/** When this debt runs out, or why that cannot be said — a variant, never a zero; one payment is not a rate. */
export type PayoffProjection =
  | { readonly kind: 'SETTLED' }
  /** The balance itself is unchecked — a payment in another currency — so nothing is counted down from. */
  | { readonly kind: 'UNCHECKED' }
  /** Nothing paid yet and no expected payment on the debt: nothing to divide by. */
  | { readonly kind: 'NO_BASIS' }
  /** One payment, and no expected figure to fall back to. */
  | { readonly kind: 'NEEDS_TWO_PAYMENTS' }
  /** All interest, or nothing at all, going in. The balance is not moving. */
  | { readonly kind: 'NOT_REDUCING'; readonly basis: PayoffBasis }
  | {
      readonly kind: 'BEYOND_HORIZON'
      readonly basis: PayoffBasis
      readonly monthlyPrincipal: Money
    }
  | {
      readonly kind: 'PROJECTED'
      readonly basis: PayoffBasis
      readonly monthlyPrincipal: Money
      readonly months: number
      readonly period: YearMonth
    }

/**
 * The monthly rate this debt is coming down at. Per month, not per payment: three
 * payments in one month are one month's repayment. The divisor is the whole span
 * of the last `RECENT_PAYMENT_MONTHS` paid months, so a quarterly debt is measured
 * across its gaps. Undefined below two months of history.
 */
function observedMonthlyPrincipal(
  payments: readonly DebtPayment[],
  currency: CurrencyCode,
): Money | undefined {
  const inCurrency = sortPayments(payments).filter(
    (payment) => payment.principalPart?.currency === currency,
  )
  if (inCurrency.length === 0) return undefined

  const byMonth = new Map<string, Money>()
  for (const payment of inCurrency) {
    const key = toYearMonthString(yearMonthOf(payment.date))
    byMonth.set(key, add(byMonth.get(key) ?? zero(currency), payment.principalPart ?? zero(currency)))
  }

  const months = [...byMonth.keys()].sort()
  const window = months.slice(-RECENT_PAYMENT_MONTHS)
  const first = window[0]
  const last = window[window.length - 1]
  if (first === undefined || last === undefined || window.length < 2) return undefined

  const total = sum(
    window.map((key) => byMonth.get(key) ?? zero(currency)),
    currency,
  )
  const span = monthsBetween(parseMonthKey(first), parseMonthKey(last)) + 1

  return money(Math.round(total.minor / span), currency)
}

/** The keys are built by `toYearMonthString`, so this parse cannot fail. */
function parseMonthKey(key: string): YearMonth {
  return { year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) }
}

/** Projected payoff: outstanding ÷ the monthly repayment rate, counted from `from`, never a clock (D-062). */
export function projectPayoff(
  debt: Debt,
  payments: readonly DebtPayment[],
  balance: DebtBalance,
  from: YearMonth,
): PayoffProjection {
  if (balance.kind === 'UNCHECKED') return { kind: 'UNCHECKED' }
  if (balance.isSettled) return { kind: 'SETTLED' }

  const currency = debt.principalAmount.currency
  const observed = observedMonthlyPrincipal(payments, currency)
  const expected =
    debt.monthlyPaymentAmount?.currency === currency ? debt.monthlyPaymentAmount : undefined

  const basis: PayoffBasis = observed !== undefined ? 'OBSERVED' : 'EXPECTED'
  const monthlyPrincipal = observed ?? expected

  if (monthlyPrincipal === undefined) {
    // One payment says a payment happened, not a rate — unlike nothing paid at all.
    const hasPayments = payments.some((payment) => payment.amount.currency === currency)
    return hasPayments ? { kind: 'NEEDS_TWO_PAYMENTS' } : { kind: 'NO_BASIS' }
  }

  if (monthlyPrincipal.minor <= 0) return { kind: 'NOT_REDUCING', basis }

  const months = paymentsToClear(balance.outstanding, monthlyPrincipal)
  if (months === undefined) return { kind: 'BEYOND_HORIZON', basis, monthlyPrincipal }
  if (months === 0) return { kind: 'SETTLED' }

  return {
    kind: 'PROJECTED',
    basis,
    monthlyPrincipal,
    months,
    period: payoffMonth(from, months, lastPaymentMonth(payments, currency)),
  }
}

// --- What the splitter may subtract -----------------------------------------

/**
 * The debts this document finds payments for on its own — asked before a plan
 * writes one, since a plan payment and a discovered one would take the balance
 * down twice. A warning, not a refusal (D-190): extra off a tracked mortgage is
 * legitimate. The payroll link lives on the deduction type, never the debt (D-083).
 */
export function selfDiscoveringDebts(
  debts: readonly Debt[],
  types: readonly DeductionType[],
): ReadonlySet<string> {
  const found = new Set<string>()
  for (const debt of debts) {
    if (!debt.isClosed && debt.tracking.kind !== 'NONE') found.add(debt.id)
  }
  const open = new Set(debts.filter((debt) => !debt.isClosed).map((debt) => debt.id))
  for (const type of types) {
    if (type.linkedDebtId !== undefined && open.has(type.linkedDebtId)) found.add(type.linkedDebtId)
  }
  return found
}

/**
 * The monthly debt obligation, and every debt whose payment must not be in it
 * because the plan already counts it elsewhere:
 * - a payroll-deducted loan is out of net already (D-053's rule);
 * - a card installment is already in the card's spending;
 * - a standing order also kept as a fixed expense is subtracted by `fixedExpenseBasis`.
 * Every group comes back, since a debt silently dropped from a total looks forgotten.
 */
interface DebtObligationBasis {
  /** The monthly total that comes off the top, in `currency`. */
  readonly total: Money
  readonly subtracted: readonly Debt[]
  /** Fed by a payroll line. Real money, already out of net, never in `total`. */
  readonly alreadyOutOfNet: readonly Debt[]
  /** Paid by card slices, already inside the spending the plan is built on. */
  readonly alreadyInSpending: readonly Debt[]
  /** Already subtracted by `fixedExpenseBasis`, which names the same ref. */
  readonly alreadyAFixedExpense: readonly Debt[]
  /** Open debts with no monthly figure. Shown, not guessed at. */
  readonly noStatedPayment: readonly Debt[]
  readonly otherCurrency: readonly Debt[]
}

export function debtObligationBasis(
  debts: readonly DebtWithPayments[],
  balances: ReadonlyMap<string, DebtBalance>,
  types: readonly DeductionType[],
  expenses: readonly FixedExpense[],
  period: YearMonth,
  currency: CurrencyCode,
): DebtObligationBasis {
  const payrollFed = new Set(
    types.map((type) => type.linkedDebtId).filter((id): id is string => id !== undefined),
  )
  const liveExpenses = expenses.filter((expense) => isActiveIn(expense, period))

  const subtracted: Debt[] = []
  const alreadyOutOfNet: Debt[] = []
  const alreadyInSpending: Debt[] = []
  const alreadyAFixedExpense: Debt[] = []
  const noStatedPayment: Debt[] = []
  const otherCurrency: Debt[] = []

  for (const { debt } of debts) {
    if (debt.isClosed) continue
    // A settled debt still open in the document is not a monthly obligation. The
    // screen prompts to close it; the plan must not wait for the user to agree.
    const balance = balances.get(debt.id)
    if (balance?.kind === 'KNOWN' && balance.isSettled) continue

    // The three exclusions run before the currency check, so a debt counted
    // elsewhere never lands in a group a caller might sum.
    if (payrollFed.has(debt.id)) {
      alreadyOutOfNet.push(debt)
      continue
    }
    if (debt.tracking.kind === 'CARD_INSTALLMENT_GROUP') {
      alreadyInSpending.push(debt)
      continue
    }
    if (liveExpenses.some((expense) => sharesTrackingRef(debt, expense))) {
      alreadyAFixedExpense.push(debt)
      continue
    }

    const payment = debt.monthlyPaymentAmount
    if (payment === undefined) {
      noStatedPayment.push(debt)
      continue
    }
    if (payment.currency !== currency) {
      otherCurrency.push(debt)
      continue
    }

    subtracted.push(debt)
  }

  return {
    total: sum(
      subtracted.map((debt) => debt.monthlyPaymentAmount ?? zero(currency)),
      currency,
    ),
    subtracted,
    alreadyOutOfNet,
    alreadyInSpending,
    alreadyAFixedExpense,
    noStatedPayment,
    otherCurrency,
  }
}

function trackingRef(debt: Debt): string | undefined {
  switch (debt.tracking.kind) {
    case 'MERCHANT_PATTERN':
      return debt.tracking.pattern
    case 'CATEGORY':
      return debt.tracking.categoryId
    case 'CARD_INSTALLMENT_GROUP':
      return debt.tracking.groupKey
    case 'NONE':
      return undefined
  }
}

/**
 * Are these two watching the same thing? Patterns are compared normalized, as the
 * engine matches them, so a trailing space cannot subtract the same money twice.
 */
function sharesTrackingRef(debt: Debt, expense: FixedExpense): boolean {
  const ref = expense.matchRef
  if (ref === undefined) return false

  switch (debt.tracking.kind) {
    case 'MERCHANT_PATTERN':
      return (
        expense.matchKind === 'MERCHANT_PATTERN' &&
        normalizeMerchant(debt.tracking.pattern) === normalizeMerchant(ref) &&
        normalizeMerchant(ref) !== ''
      )
    case 'CATEGORY':
      return expense.matchKind === 'CATEGORY' && debt.tracking.categoryId === ref
    case 'CARD_INSTALLMENT_GROUP':
    case 'NONE':
      return false
  }
}

// --- Discovery --------------------------------------------------------------

/**
 * Where a discovered payment came from, carried with it so a screen can say so
 * even after the row is recategorized or the slip edited.
 */
export type PaymentProvenance =
  | {
      readonly kind: 'TRANSACTION'
      readonly transactionId: string
      readonly merchantRaw: string
      readonly date: LocalDate
    }
  | {
      readonly kind: 'PAYCHECK'
      readonly paycheckId: string
      readonly period: YearMonth
      /** Which line types made it up, for "from your July payslip, Loan repayment". */
      readonly deductionTypeIds: readonly string[]
    }
  | {
      readonly kind: 'INSTALLMENT_SLICE'
      readonly transactionId: string
      readonly merchantRaw: string
      readonly date: LocalDate
      /** The "3" and the "12" of "3 of 12". */
      readonly sequence: number
      readonly total: number
    }

function sourceKindOf(provenance: PaymentProvenance): PaymentSourceKind {
  return provenance.kind
}

/**
 * A payment the app believes happened, before anyone has agreed. No id, and a
 * required `sourceRefId`, so none can be built that cannot be matched against one recorded.
 */
export interface DiscoveredPayment {
  readonly debtId: string
  readonly sourceKind: PaymentSourceKind
  readonly sourceRefId: string
  readonly date: LocalDate
  /** A magnitude. What left the account towards this debt. */
  readonly amount: Money
  readonly provenance: PaymentProvenance
}

/**
 * One row that more than one debt claims — a question for the user, never two
 * unconfirmed payments that together would double the money that moved.
 */
export interface AmbiguousMatch {
  readonly sourceRefId: string
  readonly amount: Money
  readonly provenance: PaymentProvenance
  /** The debts that all matched, in the order they were given. */
  readonly debtIds: readonly string[]
}

interface PaymentDiscovery {
  readonly payments: readonly DiscoveredPayment[]
  readonly ambiguous: readonly AmbiguousMatch[]
  /** Claims dropped because the user has already said no to them. */
  readonly dismissed: number
}

interface DiscoveryInput {
  readonly debts: readonly Debt[]
  /** The ledger rows to read. Already resolved to one date basis (D-006). */
  readonly transactions: readonly PaymentObservation[]
  readonly paychecks: readonly PaycheckWithLines[]
  /** Payroll links live here, not on the debt. See `AUTO_TRACK_KINDS`. */
  readonly deductionTypes: readonly DeductionType[]
  /**
   * The `paymentSourceKey`s the user has rejected. A dismissal removes the debt from
   * the claim, not the row from the result, so a row two debts matched and one was
   * ruled out becomes an ordinary payment for the other, not a repeated ambiguity.
   */
  readonly dismissedKeys?: ReadonlySet<string> | undefined
}

/** The ref a payroll payment is unique per. `paycheckId:debtId`, never a line id (D-075). */
export function payrollPaymentRef(paycheckId: string, debtId: string): string {
  return `${paycheckId}:${debtId}`
}

/**
 * The key a payment is unique per — the review queue, the upsert and the unique
 * index all read this one. The debt is in the key, so one row can pay two debts
 * when the user says so. `MANUAL` has none: two identical ones are two payments (D-075).
 */
export function paymentSourceKey(
  debtId: string,
  sourceKind: PaymentSourceKind,
  sourceRefId: string | undefined,
): string | undefined {
  if (sourceKind === 'MANUAL' || sourceRefId === undefined) return undefined
  return `${debtId}:${sourceKind}:${sourceRefId}`
}

/**
 * Every payment the document implies, from all four mechanisms in one pass, since
 * ambiguity is a fact about the set. Payroll payments are summed per slip per debt
 * first, so two lines feeding one debt are one payment, not an ambiguity.
 */
export function discoverPayments(input: DiscoveryInput): PaymentDiscovery {
  const open = input.debts.filter((debt) => !debt.isClosed)
  const dismissed = input.dismissedKeys ?? new Set<string>()
  const payroll = payrollPayments(open, input, dismissed)
  const payments: DiscoveredPayment[] = [...payroll.payments]
  const ambiguous: AmbiguousMatch[] = []
  let dropped = payroll.dismissed

  for (const observation of input.transactions) {
    // Only outflows: a refund at the merchant a mortgage matches is money arriving (D-004).
    if (observation.amount.minor >= 0) continue

    const matched = open.filter((debt) => tracks(debt, observation))
    const claimants = matched.filter(
      (debt) => !dismissed.has(observationKey(debt, observation)),
    )
    dropped += matched.length - claimants.length

    const first = claimants[0]
    if (first === undefined) continue

    const provenance = observationProvenance(observation, first)
    const amount = abs(observation.amount)

    if (claimants.length > 1) {
      ambiguous.push({
        sourceRefId: observation.id,
        amount,
        provenance,
        debtIds: claimants.map((debt) => debt.id),
      })
      continue
    }

    payments.push({
      debtId: first.id,
      sourceKind: sourceKindOf(provenance),
      sourceRefId: observation.id,
      date: observation.date,
      amount,
      provenance,
    })
  }

  return { payments, ambiguous, dismissed: dropped }
}

/** The key a claim on this row by this debt would be dismissed under. */
function observationKey(debt: Debt, observation: PaymentObservation): string {
  const kind = sourceKindOf(observationProvenance(observation, debt))
  return `${debt.id}:${kind}:${observation.id}`
}

/**
 * A slice is an `INSTALLMENT_SLICE` only for the debt that was promoted from its
 * own group. The same row reaching a debt by a merchant pattern is an ordinary
 * transaction, and calling it a slice would put "3 of 12" on a payment that has
 * nothing to do with the purchase.
 */
function observationProvenance(
  observation: PaymentObservation,
  debt: Debt,
): PaymentProvenance {
  const slice = observation.installment
  if (slice !== undefined && debt.tracking.kind === 'CARD_INSTALLMENT_GROUP') {
    return {
      kind: 'INSTALLMENT_SLICE',
      transactionId: observation.id,
      merchantRaw: observation.merchantRaw,
      date: observation.date,
      sequence: slice.sequence,
      total: slice.total,
    }
  }
  return {
    kind: 'TRANSACTION',
    transactionId: observation.id,
    merchantRaw: observation.merchantRaw,
    date: observation.date,
  }
}

function tracks(debt: Debt, observation: PaymentObservation): boolean {
  switch (debt.tracking.kind) {
    case 'NONE':
      return false
    case 'MERCHANT_PATTERN':
      return containsMerchant(observation.merchantNormalized, debt.tracking.pattern)
    case 'CATEGORY':
      return observation.categoryId === debt.tracking.categoryId
    case 'CARD_INSTALLMENT_GROUP':
      return observation.installment?.groupKey === debt.tracking.groupKey
  }
}

/**
 * What the payslips say was repaid: one payment per slip per debt, never per line,
 * since `updatePaycheck` rewrites a slip's lines and a line-keyed payment would be
 * recreated by every correction (D-075). Employee side only: nobody else repays the loan.
 */
function payrollPayments(
  debts: readonly Debt[],
  input: DiscoveryInput,
  dismissed: ReadonlySet<string>,
): { readonly payments: readonly DiscoveredPayment[]; readonly dismissed: number } {
  const byDebt = new Map(debts.map((debt) => [debt.id, debt]))
  const debtOfType = new Map<string, string>()
  for (const type of input.deductionTypes) {
    if (type.linkedDebtId !== undefined && byDebt.has(type.linkedDebtId)) {
      debtOfType.set(type.id, type.linkedDebtId)
    }
  }
  if (debtOfType.size === 0) return { payments: [], dismissed: 0 }

  const payments: DiscoveredPayment[] = []
  let dropped = 0

  for (const entry of input.paychecks) {
    const perDebt = new Map<string, { minor: number; typeIds: string[] }>()

    for (const line of entry.lines) {
      const debtId = debtOfType.get(line.deductionTypeId)
      if (debtId === undefined) continue
      const running = perDebt.get(debtId) ?? { minor: 0, typeIds: [] }
      running.minor += line.employeeAmount.minor
      running.typeIds.push(line.deductionTypeId)
      perDebt.set(debtId, running)
    }

    for (const [debtId, { minor, typeIds }] of perDebt) {
      // A slip whose lines cancel out repaid nothing, and a payment of zero is a
      // row that says something happened.
      if (minor === 0) continue

      const sourceRefId = payrollPaymentRef(entry.paycheck.id, debtId)
      if (dismissed.has(`${debtId}:PAYCHECK:${sourceRefId}`)) {
        dropped += 1
        continue
      }

      payments.push({
        debtId,
        sourceKind: 'PAYCHECK',
        sourceRefId,
        date: entry.paycheck.paymentDate,
        amount: money(Math.abs(minor), entry.paycheck.net.currency),
        provenance: {
          kind: 'PAYCHECK',
          paycheckId: entry.paycheck.id,
          period: entry.paycheck.period,
          deductionTypeIds: typeIds,
        },
      })
    }
  }

  return { payments, dismissed: dropped }
}

/**
 * The discovered payments not already recorded — where idempotency happens: a
 * re-import or rescan reaches the same keys and produces nothing.
 */
export function newPayments(
  discovered: readonly DiscoveredPayment[],
  existing: readonly DebtPayment[],
): readonly DiscoveredPayment[] {
  const keys = new Set(
    existing
      .map((payment) => paymentSourceKey(payment.debtId, payment.sourceKind, payment.sourceRefId))
      .filter((key): key is string => key !== undefined),
  )

  return discovered.filter(
    (payment) => !keys.has(`${payment.debtId}:${payment.sourceKind}:${payment.sourceRefId}`),
  )
}

/**
 * The ambiguities nobody has answered. `discoverPayments` reports one every scan,
 * since the answer lives in the payment table; it is answered once any claimant
 * has a payment against that row.
 */
export function unresolvedAmbiguities(
  ambiguous: readonly AmbiguousMatch[],
  existing: readonly DebtPayment[],
): readonly AmbiguousMatch[] {
  const answered = new Set(
    existing
      .filter((payment) => payment.sourceRefId !== undefined && payment.sourceKind !== 'MANUAL')
      .map((payment) => payment.sourceRefId),
  )

  return ambiguous.filter((match) => !answered.has(match.sourceRefId))
}

/**
 * The kinds `discoverPayments` produces, the only ones whose source row can be
 * looked for. A list of what is checked, never "not MANUAL" (D-190): a `FROM_PLAN`
 * payment's ref names a plan bucket and would read as orphaned.
 */
const DISCOVERED_SOURCE_KINDS: ReadonlySet<PaymentSourceKind> = new Set([
  'TRANSACTION',
  'PAYCHECK',
  'INSTALLMENT_SLICE',
])

/**
 * Payments whose source row is gone from the document — surfaced, never deleted.
 * The test is whether the row exists, not whether it would still be discovered:
 * narrowing a pattern does not unmake past payments.
 */
export function orphanedPayments(
  payments: readonly DebtPayment[],
  liveSourceRefIds: ReadonlySet<string>,
): readonly DebtPayment[] {
  return payments.filter(
    (payment) =>
      DISCOVERED_SOURCE_KINDS.has(payment.sourceKind) &&
      payment.sourceRefId !== undefined &&
      !liveSourceRefIds.has(payment.sourceRefId),
  )
}

/**
 * What pointing a debt's tracking at a merchant would do, as the sentence the
 * labeling queue prints. It writes no payment; discovery finds the charges. An
 * installment-group debt is refused, since replacing its tracking orphans its slices.
 */
export type TrackingOffer =
  /** Tracks nothing. Pointing it here takes nothing away. */
  | { readonly kind: 'FREE' }
  /** Already claims these charges — the pattern it has matches this name. */
  | { readonly kind: 'ALREADY'; readonly pattern: string }
  /** Would take a live mechanism away, named so the screen can print it. */
  | { readonly kind: 'REPLACES'; readonly current: AutoTracking }
  | { readonly kind: 'REFUSED'; readonly reason: 'CLOSED' | 'INSTALLMENT_GROUP' }

export function trackingOffer(debt: Debt, merchantNormalized: string): TrackingOffer {
  // A closed debt is skipped by discovery entirely, so pointing it at a name
  // would write a pattern that finds nothing and say it had done something.
  if (debt.isClosed) return { kind: 'REFUSED', reason: 'CLOSED' }

  switch (debt.tracking.kind) {
    case 'NONE':
      return { kind: 'FREE' }
    case 'CARD_INSTALLMENT_GROUP':
      return { kind: 'REFUSED', reason: 'INSTALLMENT_GROUP' }
    case 'MERCHANT_PATTERN':
      return containsMerchant(merchantNormalized, debt.tracking.pattern)
        ? { kind: 'ALREADY', pattern: debt.tracking.pattern }
        : { kind: 'REPLACES', current: debt.tracking }
    case 'CATEGORY':
      return { kind: 'REPLACES', current: debt.tracking }
  }
}

/**
 * The debts whose tracking already claims this merchant — for the warning that a
 * second debt pointed here turns every such row into an ambiguity.
 */
export function debtsClaiming(
  debts: readonly Debt[],
  merchantNormalized: string,
): readonly Debt[] {
  return debts.filter((debt) => trackingOffer(debt, merchantNormalized).kind === 'ALREADY')
}

// --- Card installments ------------------------------------------------------

/** A purchase split more ways than this is worth offering as a debt. */
export const DEFAULT_INSTALLMENT_PROMOTION_THRESHOLD = 3

/**
 * A purchase the user could promote to a debt: every slice is owed at purchase,
 * though one appears per statement. Derived, never stored.
 */
export interface InstallmentDebtCandidate {
  readonly groupKey: string
  readonly merchantNormalized: string
  /** The spelling most of its slices use, so the offer names something recognizable. */
  readonly merchantRaw: string
  /** The "12" of "3 of 12". */
  readonly paymentCount: number
  readonly slicesSeen: number
  /** `paymentCount − the highest sequence seen`. What is still to be charged. */
  readonly remainingSlices: number
  /** Σ the slices already charged. */
  readonly chargedSoFar: Money
  /** The most recent slice's amount, which is what the remaining ones will be. */
  readonly sliceAmount: Money
  /**
   * What promoting would set as the principal, and on whose word: `STATED` is the
   * total the file printed; `ESTIMATED` is slice × count, a number no file said,
   * allowed only because the user confirms it first.
   */
  readonly principal: { readonly amount: Money; readonly basis: 'STATED' | 'ESTIMATED' }
  readonly firstChargeDate: LocalDate
  readonly lastChargeDate: LocalDate
}

interface InstallmentCandidateOptions {
  /** Purchases split into more than this many payments. Default 3. */
  readonly threshold?: number
  /** Groups already promoted, which must not be offered twice. */
  readonly promotedGroupKeys?: ReadonlySet<string>
}

export function installmentDebtCandidates(
  observations: readonly PaymentObservation[],
  options?: InstallmentCandidateOptions,
): readonly InstallmentDebtCandidate[] {
  const threshold = options?.threshold ?? DEFAULT_INSTALLMENT_PROMOTION_THRESHOLD
  const promoted = options?.promotedGroupKeys ?? new Set<string>()

  const candidates: InstallmentDebtCandidate[] = []

  for (const group of groupSlices(observations)) {
    if (promoted.has(group.groupKey)) continue
    if (group.paymentCount <= threshold) continue
    candidates.push(toCandidate(group))
  }

  return candidates.sort((a, b) => a.groupKey.localeCompare(b.groupKey))
}

/**
 * What is still owed on card installments across every group, promoted or not.
 * Future slices only: charged ones are already in spending, not owed too.
 */
export function outstandingInstallmentTotal(
  observations: readonly PaymentObservation[],
  currency: CurrencyCode,
): Money {
  let minor = 0

  for (const group of groupSlices(observations)) {
    if (group.sliceAmount.currency !== currency) continue
    const remaining = Math.max(0, group.paymentCount - group.highestSequence)
    minor += remaining * Math.abs(group.sliceAmount.minor)
  }

  return money(minor, currency)
}

interface SliceGroup {
  readonly groupKey: string
  readonly merchantNormalized: string
  readonly merchantRaw: string
  readonly paymentCount: number
  readonly highestSequence: number
  readonly slices: readonly PaymentObservation[]
  readonly sliceAmount: Money
  readonly originalTotal: Money | undefined
  readonly firstDate: LocalDate
  readonly lastDate: LocalDate
}

function groupSlices(observations: readonly PaymentObservation[]): readonly SliceGroup[] {
  const groups = new Map<string, PaymentObservation[]>()

  for (const observation of observations) {
    const slice = observation.installment
    // A one-payment "installment" is an ordinary charge, and a group with no
    // count cannot say what is left to pay.
    if (slice === undefined || slice.total <= 1) continue
    const bucket = groups.get(slice.groupKey)
    if (bucket === undefined) groups.set(slice.groupKey, [observation])
    else bucket.push(observation)
  }

  const result: SliceGroup[] = []

  for (const [groupKey, slices] of groups) {
    const ordered = [...slices].sort(
      (a, b) =>
        (a.installment?.sequence ?? 0) - (b.installment?.sequence ?? 0) ||
        compareDates(a.date, b.date),
    )
    const newest = ordered[ordered.length - 1]
    const first = ordered[0]
    if (newest === undefined || first === undefined) continue

    // Sequence order and date order usually agree, and a statement that lists a
    // slice out of order must not be able to make the first charge later than
    // the last.
    const dates = ordered.map((slice) => slice.date).sort(compareDates)

    result.push({
      groupKey,
      merchantNormalized: first.merchantNormalized,
      merchantRaw: commonestRaw(ordered),
      paymentCount: Math.max(...ordered.map((slice) => slice.installment?.total ?? 0)),
      highestSequence: Math.max(...ordered.map((slice) => slice.installment?.sequence ?? 0)),
      slices: ordered,
      sliceAmount: abs(newest.amount),
      originalTotal: ordered
        .map((slice) => slice.installment?.originalTotal)
        .find((total): total is Money => total !== undefined),
      firstDate: dates[0] ?? first.date,
      lastDate: dates[dates.length - 1] ?? first.date,
    })
  }

  return result
}

function toCandidate(group: SliceGroup): InstallmentDebtCandidate {
  const currency = group.sliceAmount.currency
  const stated = group.originalTotal

  return {
    groupKey: group.groupKey,
    merchantNormalized: group.merchantNormalized,
    merchantRaw: group.merchantRaw,
    paymentCount: group.paymentCount,
    slicesSeen: group.slices.length,
    remainingSlices: Math.max(0, group.paymentCount - group.highestSequence),
    chargedSoFar: sum(
      group.slices.map((slice) => abs(slice.amount)),
      currency,
    ),
    sliceAmount: group.sliceAmount,
    principal:
      stated !== undefined && stated.currency === currency
        ? { amount: abs(stated), basis: 'STATED' }
        : {
            amount: money(Math.abs(group.sliceAmount.minor) * group.paymentCount, currency),
            basis: 'ESTIMATED',
          },
    firstChargeDate: group.firstDate,
    lastChargeDate: group.lastDate,
  }
}

/** The spelling most slices use, so a stray variant does not name the offer. */
function commonestRaw(slices: readonly PaymentObservation[]): string {
  const counts = new Map<string, number>()
  for (const slice of slices) {
    counts.set(slice.merchantRaw, (counts.get(slice.merchantRaw) ?? 0) + 1)
  }
  let best = slices[0]?.merchantRaw ?? ''
  let bestCount = 0
  for (const [raw, count] of counts) {
    if (count > bestCount) {
      best = raw
      bestCount = count
    }
  }
  return best
}

// --- The overview -----------------------------------------------------------

/**
 * The debts screen's headline figures, and net worth's half of the subtraction.
 * `totalOutstanding` sums only the document's currency; the rest are listed (D-003).
 */
export interface DebtsOverview {
  readonly totalPrincipal: Money
  readonly totalOutstanding: Money
  readonly totalPaid: Money
  readonly unconfirmedCount: number
  readonly openCount: number
  readonly settledButOpenCount: number
  readonly closedCount: number
  readonly otherCurrency: readonly Debt[]
  /** Open debts whose balance is unchecked — a payment in another currency — and so in no total. */
  readonly unchecked: readonly Debt[]
}

export function debtsOverview(
  debts: readonly DebtWithPayments[],
  balances: ReadonlyMap<string, DebtBalance>,
  currency: CurrencyCode,
): DebtsOverview {
  let totalPrincipal = zero(currency)
  let totalOutstanding = zero(currency)
  let totalPaid = zero(currency)
  let unconfirmedCount = 0
  let openCount = 0
  let settledButOpenCount = 0
  let closedCount = 0
  const otherCurrency: Debt[] = []
  const unchecked: Debt[] = []

  for (const { debt } of debts) {
    if (debt.isClosed) {
      closedCount += 1
      continue
    }
    if (debt.principalAmount.currency !== currency) {
      otherCurrency.push(debt)
      continue
    }

    const balance = balances.get(debt.id)
    if (balance === undefined) continue
    if (balance.kind === 'UNCHECKED') {
      // Counted as open and named, never added as a smaller figure (D-349).
      openCount += 1
      unconfirmedCount += balance.unconfirmedCount
      unchecked.push(debt)
      continue
    }
    openCount += 1
    if (balance.isSettled) settledButOpenCount += 1
    unconfirmedCount += balance.unconfirmedCount
    totalPrincipal = add(totalPrincipal, balance.principal)
    totalPaid = add(totalPaid, balance.totalPaid)
    // An overpaid debt does not reduce the total owed on the others: it is money
    // that has already left, not credit against a mortgage.
    totalOutstanding = add(
      totalOutstanding,
      balance.outstanding.minor > 0 ? balance.outstanding : zero(currency),
    )
  }

  return {
    totalPrincipal,
    totalOutstanding,
    totalPaid,
    unconfirmedCount,
    openCount,
    settledButOpenCount,
    closedCount,
    otherCurrency,
    unchecked,
  }
}

// --- Validation -------------------------------------------------------------

export type DebtProblem =
  | 'NO_NAME'
  | 'NON_POSITIVE_PRINCIPAL'
  | 'NEGATIVE_MONTHLY_PAYMENT'
  /** A tracking kind whose ref is blank: it would match everything or nothing. */
  | 'EMPTY_TRACKING_REF'
  | 'PATTERN_TOO_LONG'
  | 'ENDS_BEFORE_IT_STARTS'
  | 'MIXED_CURRENCY'

/**
 * What makes a debt unenterable, and nothing else. No end date and no monthly
 * payment is valid — money owed to a friend has neither; `projectPayoff` says `NO_BASIS`.
 */
export function validateDebt(debt: Debt): readonly DebtProblem[] {
  const problems: DebtProblem[] = []

  if (debt.name.trim() === '') problems.push('NO_NAME')
  if (debt.principalAmount.minor <= 0) problems.push('NON_POSITIVE_PRINCIPAL')

  const monthly = debt.monthlyPaymentAmount
  if (monthly !== undefined) {
    if (monthly.minor < 0) problems.push('NEGATIVE_MONTHLY_PAYMENT')
    if (monthly.currency !== debt.principalAmount.currency) problems.push('MIXED_CURRENCY')
  }

  const ref = trackingRef(debt)
  if (debt.tracking.kind !== 'NONE') {
    if (ref === undefined || ref.trim() === '') problems.push('EMPTY_TRACKING_REF')
    else if (
      debt.tracking.kind === 'MERCHANT_PATTERN' &&
      debt.tracking.pattern.length > MAX_PATTERN_LENGTH
    ) {
      problems.push('PATTERN_TOO_LONG')
    }
  }

  if (
    debt.expectedEndDate !== undefined &&
    compareDates(debt.expectedEndDate, debt.openedDate) < 0
  ) {
    problems.push('ENDS_BEFORE_IT_STARTS')
  }

  return [...new Set(problems)]
}

export type DebtWarning =
  /** Two debts watching one pattern: warned at save time, not refused. */
  | 'TRACKING_SHARED_WITH_ANOTHER_DEBT'
  /** A fixed expense watching the same ref. */
  | 'TRACKING_SHARED_WITH_FIXED_EXPENSE'

/**
 * What is worth saying about a debt that can still be saved. Both describe an
 * allowed document; discovery and the obligation basis stay correct meanwhile.
 */
export function debtWarnings(
  debt: Debt,
  others: readonly Debt[],
  expenses: readonly FixedExpense[],
): readonly DebtWarning[] {
  const warnings: DebtWarning[] = []
  const ref = trackingRef(debt)
  if (debt.tracking.kind === 'NONE' || ref === undefined) return warnings

  const rival = others.some(
    (other) =>
      other.id !== debt.id &&
      !other.isClosed &&
      other.tracking.kind === debt.tracking.kind &&
      sameRef(trackingRef(other), ref, debt.tracking.kind),
  )
  if (rival) warnings.push('TRACKING_SHARED_WITH_ANOTHER_DEBT')

  if (expenses.some((expense) => expense.isActive && sharesTrackingRef(debt, expense))) {
    warnings.push('TRACKING_SHARED_WITH_FIXED_EXPENSE')
  }

  return warnings
}

function sameRef(a: string | undefined, b: string, kind: Debt['tracking']['kind']): boolean {
  if (a === undefined) return false
  return kind === 'MERCHANT_PATTERN' ? normalizeMerchant(a) === normalizeMerchant(b) : a === b
}

export type PaymentProblem =
  | 'UNKNOWN_DEBT'
  /** Blocked; the screen offers to reopen the debt. */
  | 'CLOSED_DEBT'
  | 'ZERO_AMOUNT'
  | 'NEGATIVE_AMOUNT'
  | 'NEGATIVE_INTEREST'
  /** Interest larger than the payment: the debt would go up by paying it. */
  | 'INTEREST_EXCEEDS_PAYMENT'
  | 'MIXED_CURRENCY'

interface PaymentContext {
  readonly debt: Debt | undefined
}

/**
 * What makes a payment unenterable. Paying more than the balance is allowed and
 * only warned about (`paymentWarnings`): the bank transfer has already cleared.
 */
export function validatePayment(
  payment: DebtPayment,
  context: PaymentContext,
): readonly PaymentProblem[] {
  const problems: PaymentProblem[] = []
  const debt = context.debt

  if (debt === undefined) problems.push('UNKNOWN_DEBT')
  else if (debt.isClosed) problems.push('CLOSED_DEBT')

  if (payment.amount.minor === 0) problems.push('ZERO_AMOUNT')
  if (payment.amount.minor < 0) problems.push('NEGATIVE_AMOUNT')
  if (payment.interestPortion.minor < 0) problems.push('NEGATIVE_INTEREST')

  if (payment.interestPortion.currency !== payment.amount.currency) {
    problems.push('MIXED_CURRENCY')
  } else if (payment.interestPortion.minor > payment.amount.minor) {
    problems.push('INTEREST_EXCEEDS_PAYMENT')
  }

  if (debt !== undefined && payment.amount.currency !== debt.principalAmount.currency) {
    problems.push('MIXED_CURRENCY')
  }

  return [...new Set(problems)]
}

export type PaymentWarning = 'EXCEEDS_OUTSTANDING'

/**
 * What is worth saying about a payment that is still allowed. Judged against the
 * other payments only, so editing one does not warn about itself.
 */
export function paymentWarnings(
  payment: DebtPayment,
  debt: Debt,
  existing: readonly DebtPayment[],
): readonly PaymentWarning[] {
  if (payment.amount.currency !== debt.principalAmount.currency) return []

  const others = existing.filter(
    (other) => other.id !== payment.id && other.debtId === payment.debtId,
  )
  // What the other payments left owing: the chart's last step, by their parts.
  const steps = balanceOverTime(debt, others)
  const outstanding = steps[steps.length - 1]?.outstanding ?? debt.principalAmount
  const part = payment.principalPart
  if (part === undefined) return []

  return compare(part, outstanding) > 0 ? ['EXCEEDS_OUTSTANDING'] : []
}
