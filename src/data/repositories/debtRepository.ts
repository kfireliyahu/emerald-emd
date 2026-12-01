/**
 * Debts and their payments (docs/packs/ledger/f08-debts.md). The arithmetic — balances,
 * projections, discovery — is `@/domain/debt.ts`'s; this file hands it rows and writes back.
 *
 * - No query sums a balance (D-074): a SQL total would be a second answer to disagree with.
 * - Discovery is one pass over every debt, because ambiguity is a fact about the set.
 * - Payroll payments are upserted (the slip is still the truth); discovered ones are appended
 *   and then stand on their own. A dismissal is one `app_setting`, or the next scan asks again.
 */

import type { Database } from 'sql.js'

import { abs, money, type CurrencyCode, type Money } from '@/core/money.ts'
import {
  monthStart,
  parseISODate,
  toISODate,
  toYearMonthString,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import {
  debtBalance,
  debtsOverview,
  MIXED_CURRENCY_REASON,
  debtWarnings,
  discoverPayments,
  DEFAULT_INSTALLMENT_PROMOTION_THRESHOLD,
  installmentDebtCandidates,
  newPayments,
  orphanedPayments,
  outstandingInstallmentTotal,
  paymentSourceKey,
  projectPayoff,
  sortPayments,
  unresolvedAmbiguities,
  type AmbiguousMatch,
  type DebtBalance,
  type DebtsOverview,
  type DebtWarning,
  type DebtWithPayments,
  type DiscoveredPayment,
  type InstallmentDebtCandidate,
  type PayoffProjection,
  type PaymentProvenance,
} from '@/domain/debt.ts'
import {
  AUTO_TRACK_KINDS,
  DEBT_KINDS,
  PAYMENT_SOURCE_KINDS,
  type AutoTracking,
  type AutoTrackKind,
  type Debt,
  type DebtKind,
  type DebtPayment,
  type PaymentObservation,
  type PaymentSourceKind,
} from '@/domain/model/debt.ts'
import { inTransaction, query } from '../db/database.ts'
import { declaredFigures, workedOutSql } from '../packs/ledger/figures.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, updateRow } from './formatRowRepository.ts'
import { listDeductionTypes, unlinkDeductionTypes } from './deductionTypeRepository.ts'
import { listFixedExpenses } from './fixedExpenseRepository.ts'
import { unaimBuckets } from './relinkRepository.ts'
import { listPaychecksWithLines } from './paycheckRepository.ts'
import { readSetting, writeSetting } from './settingsRepository.ts'
import { chargedOn } from './monthBasis.ts'

// --- Debts ------------------------------------------------------------------

export interface NewDebt {
  readonly name: string
  readonly kind: DebtKind
  readonly principalAmount: Money
  readonly openedDate: LocalDate
  readonly expectedEndDate?: LocalDate | undefined
  /** Must be in the principal's currency; migration 020 stores one for both. */
  readonly monthlyPaymentAmount?: Money | undefined
  readonly linkedAccountId?: string | undefined
  readonly tracking?: AutoTracking | undefined
  readonly note?: string | undefined
}

type DebtEdit = Partial<NewDebt>

const DEBT_SELECT = `SELECT id, name, kind, principal_currency AS currency, principal_minor,
                            opened AS opened_date, expected_end AS expected_end_date,
                            monthly_payment_minor, linked_account AS linked_account_id,
                            auto_track_kind, auto_track_pattern, auto_track_category,
                            is_closed, note
                       FROM fmt_debt
                      WHERE 1 = 1`

/** Open first, then by name — the debts screen's two sections in one order. */
export function listDebts(
  db: Database,
  options?: { readonly includeClosed?: boolean },
): readonly Debt[] {
  const where = options?.includeClosed === true ? '' : ' AND is_closed = 0'
  return decodeDebts(query(db, `${DEBT_SELECT}${where} ORDER BY is_closed, name`))
}

export function findDebt(db: Database, id: string): Debt | undefined {
  return decodeDebts(query(db, `${DEBT_SELECT} AND id = ?`, [id]))[0]
}

/**
 * Every debt with its payments attached. Two queries rather than an inner join, which would
 * drop a debt nobody has paid yet.
 */
function listDebtsWithPayments(
  db: Database,
  options?: { readonly includeClosed?: boolean },
): readonly DebtWithPayments[] {
  const debts = listDebts(db, options)
  if (debts.length === 0) return []

  const byDebt = new Map<string, DebtPayment[]>()
  for (const payment of listPayments(db)) {
    const list = byDebt.get(payment.debtId)
    if (list === undefined) byDebt.set(payment.debtId, [payment])
    else list.push(payment)
  }

  return debts.map((debt) => ({ debt, payments: byDebt.get(debt.id) ?? [] }))
}

export function createDebt(db: Database, input: NewDebt, _now: number): Debt {
  const [id = ''] = insertRows(db, declared(db, 'debt'), [
    {
      ...debtColumns(input),
      is_closed: 0,
    },
  ])

  const created = findDebt(db, id)
  if (created === undefined) throw new Error('debt did not survive insert')
  // A debt made after its payments were imported finds them now, not at the next import.
  if (created.tracking.kind !== 'NONE') syncDiscoveredPayments(db, _now)
  return created
}

/**
 * Change a debt. Fields left out are kept; fields present and `undefined` are cleared. The
 * tracking pair is written from one union (`debtColumns`), so no edit can leave `CATEGORY`
 * beside a merchant pattern — the state migration 020's CHECK refuses.
 */
export function updateDebt(db: Database, id: string, edit: DebtEdit, _now: number): void {
  const existing = findDebt(db, id)
  if (existing === undefined) return

  const principal = edit.principalAmount ?? existing.principalAmount
  const monthly =
    'monthlyPaymentAmount' in edit ? edit.monthlyPaymentAmount : existing.monthlyPaymentAmount
  const endDate = 'expectedEndDate' in edit ? edit.expectedEndDate : existing.expectedEndDate
  const account = 'linkedAccountId' in edit ? edit.linkedAccountId : existing.linkedAccountId
  const note = 'note' in edit ? edit.note : existing.note

  updateRow(
    db,
    declared(db, 'debt'),
    id,
    debtColumns({
      name: edit.name ?? existing.name,
      kind: edit.kind ?? existing.kind,
      principalAmount: principal,
      openedDate: edit.openedDate ?? existing.openedDate,
      expectedEndDate: endDate,
      monthlyPaymentAmount: monthly,
      linkedAccountId: account,
      tracking: edit.tracking ?? existing.tracking,
      note,
    }),
  )
  // A new way of finding payments looks through what is already imported.
  if (edit.tracking !== undefined && edit.tracking.kind !== 'NONE') syncDiscoveredPayments(db, _now)
}

/**
 * Close a debt, or reopen it. Closing keeps every payment and only skips the debt in
 * discovery, so reopening finds its history intact.
 */
export function setDebtClosed(db: Database, id: string, isClosed: boolean, _now: number): void {
  updateRow(db, declared(db, 'debt'), id, { is_closed: isClosed ? 1 : 0 })
}

export class DebtHasPaymentsError extends Error {
  constructor(
    readonly debtName: string,
    readonly paymentCount: number,
  ) {
    super(
      `${debtName} has ${paymentCount} payment${paymentCount === 1 ? '' : 's'} recorded against it. Close it to keep the history, or remove the payments first.`,
    )
    this.name = 'DebtHasPaymentsError'
  }
}

/**
 * Remove a debt, refusing while it has payments. Never touches the transactions or paycheck
 * lines; clears `deduction_type.linked_debt_id` (D-067), or the link would go on discovering
 * payroll payments for a debt nobody can see.
 */
export function deleteDebt(db: Database, id: string, _now: number): void {
  const debt = findDebt(db, id)
  if (debt === undefined) return

  const rows = query(db, 'SELECT COUNT(*) AS n FROM fmt_debt_payment WHERE debt = ?', [id])
  const paymentCount = Number(rows[0]?.['n'] ?? 0)
  if (paymentCount > 0) throw new DebtHasPaymentsError(debt.name, paymentCount)

  inTransaction(db, () => {
    unlinkDeductionTypes(db, 'linked_debt', id)
    unaimBuckets(db, 'target_debt', id)
    deleteRows(db, declared(db, 'debt'), [id], allDeclared(db).map((each) => each))
  })
}

/** The debts a deduction type could be pointed at, for the **Pays into** select. */
export function deductionTypesForDebt(db: Database, debtId: string) {
  return listDeductionTypes(db).filter((type) => type.linkedDebtId === debtId)
}

// --- Payments ---------------------------------------------------------------

interface NewPayment {
  readonly debtId: string
  readonly date: LocalDate
  /** A magnitude. The column refuses a direction and so does this. */
  readonly amount: Money
  readonly interestPortion?: Money | undefined
  readonly sourceKind?: PaymentSourceKind | undefined
  readonly sourceRefId?: string | undefined
  readonly isConfirmed?: boolean | undefined
  readonly note?: string | undefined
}

type PaymentEdit = Partial<Omit<NewPayment, 'debtId'>> & { readonly debtId?: string }

/**
 * A payment from a transaction names it with a link; one from a payslip or a plan with a key,
 * since neither is one row (D-279). The domain reads either as its `sourceRefId`.
 */
/** The stored payment and its declared `principal_part`. */
function paymentSelect(db: Database): string {
  return `SELECT p.id AS id, debt AS debt_id, date, amount_currency AS currency, amount_minor,
                 interest_minor, source_kind,
                 COALESCE("transaction", source_key) AS source_ref_id,
                 is_confirmed, note, w.principal_part_minor, w.principal_part_currency
            FROM fmt_debt_payment AS p
            LEFT JOIN (${workedOutSql(db, 'debt_payment')}) AS w ON w.id = p.id
           WHERE 1 = 1`
}

export function listPayments(db: Database, debtId?: string): readonly DebtPayment[] {
  const rows =
    debtId === undefined
      ? query(db, `${paymentSelect(db)} ORDER BY date, id`)
      : query(db, `${paymentSelect(db)} AND debt = ? ORDER BY date, id`, [debtId])
  return decodePayments(rows)
}

function findPayment(db: Database, id: string): DebtPayment | undefined {
  return decodePayments(query(db, `${paymentSelect(db)} AND p.id = ?`, [id]))[0]
}

/**
 * Record a payment a person typed, so confirmed. Discovery goes through `insertPayments`
 * unconfirmed: the review queue is for the app's answers, not the user's.
 */
export function addPayment(db: Database, input: NewPayment, _now: number): DebtPayment {
  const [id = ''] = insertPayments(db, [input])

  const created = findPayment(db, id)
  if (created === undefined) throw new Error('payment did not survive insert')
  return created
}

export function updatePayment(db: Database, id: string, edit: PaymentEdit, _now: number): void {
  const existing = findPayment(db, id)
  if (existing === undefined) return

  const amount = edit.amount ?? existing.amount
  const interest = edit.interestPortion ?? existing.interestPortion
  const note = 'note' in edit ? edit.note : existing.note

  updateRow(db, declared(db, 'debt_payment'), id, {
    debt: edit.debtId ?? existing.debtId,
    date: toISODate(edit.date ?? existing.date),
    amount_minor: amount.minor,
    amount_currency: amount.currency,
    // Stored in the payment's currency: a portion in another currency is taken at face value,
    // never converted (D-003); `validatePayment` keeps that out of the database.
    interest_minor: interest.minor,
    interest_currency: amount.currency,
    is_confirmed: (edit.isConfirmed ?? existing.isConfirmed) ? 1 : 0,
    note: note ?? null,
  })
}

/** Agree with what the app found. The balance does not move — it already counted. */
export function confirmPayment(db: Database, id: string, _now: number): void {
  updateRow(db, declared(db, 'debt_payment'), id, { is_confirmed: 1 })
}

export function deletePayment(db: Database, id: string, _now: number): void {
  deletePayments(db, [id])
}

function deletePayments(db: Database, ids: readonly string[]): void {
  if (ids.length === 0) return
  deleteRows(db, declared(db, 'debt_payment'), ids, allDeclared(db).map((each) => each))
}

// --- The ledger as discovery reads it ---------------------------------------

/**
 * Every outflow that could be a repayment, dated by charge date falling back to transaction
 * date (D-006), as `listExpenseObservations` dates them.
 *
 * Rows excluded from statistics are still read, unlike the detector: an excluded loan
 * repayment is still a repayment. `debtObligationBasis` stops the double count, not a filter.
 */
export function listPaymentObservations(
  db: Database,
  options?: { readonly installmentSlicesOnly?: boolean },
): readonly PaymentObservation[] {
  const rows = query(
    db,
    `SELECT id, ${chargedOn()} AS basis_date,
            merchant_normalized, merchant_raw, amount_minor, amount_currency AS currency,
            category AS category_id, installment_sequence, installment_total, installment_group_key,
            original_total_minor
       FROM fmt_transaction
      WHERE amount_minor < 0
        ${options?.installmentSlicesOnly === true ? 'AND installment_group_key IS NOT NULL' : ''}
      ORDER BY basis_date, id`,
  )

  const observations: PaymentObservation[] = []
  for (const row of rows) {
    const date = parseISODate(String(row['basis_date']))
    if (date === undefined) continue

    const currency = String(row['currency'])
    const groupKey = row['installment_group_key']
    const sequence = row['installment_sequence']
    const total = row['installment_total']
    const originalTotal = row['original_total_minor']

    observations.push({
      id: String(row['id']),
      merchantNormalized: String(row['merchant_normalized'] ?? ''),
      merchantRaw: String(row['merchant_raw'] ?? ''),
      date,
      amount: money(Number(row['amount_minor'] ?? 0), currency),
      categoryId: row['category_id'] == null ? undefined : String(row['category_id']),
      installment:
        groupKey == null || sequence == null || total == null
          ? undefined
          : {
              sequence: Number(sequence),
              total: Number(total),
              groupKey: String(groupKey),
              // The transaction's own currency: migration 007 stores minor units alone.
              originalTotal:
                originalTotal == null ? undefined : money(Number(originalTotal), currency),
            },
    })
  }
  return observations
}

// --- Discovery --------------------------------------------------------------

interface DiscoverySyncResult {
  /** Unconfirmed payments written. What the review queue's badge counts. */
  readonly created: number
  /** Payroll payments an edited payslip moved rather than duplicated. */
  readonly updated: number
  /** Payroll payments whose line no longer feeds a debt. */
  readonly removed: number
  /** Rows more than one debt claims, still unanswered. */
  readonly ambiguous: number
  /** Discovered payments the user has already said no to. */
  readonly dismissed: number
}

/**
 * Run all four mechanisms and write what they found. Called after every import commit and
 * paycheck save; re-running changes nothing, because `newPayments` and migration 020's unique
 * index both key on `paymentSourceKey`. Payroll alone also updates and removes (see the head
 * of this file).
 */
export function syncDiscoveredPayments(db: Database, _now: number): DiscoverySyncResult {
  const debts = listDebts(db, { includeClosed: true })
  if (debts.length === 0) return EMPTY_SYNC

  const existing = listPayments(db)
  const dismissals = readDismissals(db)
  const discovery = discoverPayments({
    debts,
    transactions: listPaymentObservations(db),
    paychecks: listPaychecksWithLines(db),
    deductionTypes: listDeductionTypes(db),
    dismissedKeys: dismissals,
  })

  const payroll = syncPayrollPayments(db, discovery.payments, existing)

  let created = 0
  for (const payment of newPayments(discovery.payments, existing)) {
    if (payment.sourceKind === 'PAYCHECK') continue

    insertPayments(db, [
      {
        debtId: payment.debtId,
        date: payment.date,
        amount: payment.amount,
        sourceKind: payment.sourceKind,
        sourceRefId: payment.sourceRefId,
        isConfirmed: false,
        note: provenanceNote(payment.provenance),
      },
    ])
    created += 1
  }

  const ambiguous = unresolvedAmbiguities(discovery.ambiguous, existing).filter(
    (match) => !dismissals.has(ambiguityKey(match.sourceRefId)),
  )

  return {
    created: created + payroll.created,
    updated: payroll.updated,
    removed: payroll.removed,
    ambiguous: ambiguous.length,
    dismissed: discovery.dismissed,
  }
}

const EMPTY_SYNC: DiscoverySyncResult = {
  created: 0,
  updated: 0,
  removed: 0,
  ambiguous: 0,
  dismissed: 0,
}

/**
 * Bring payroll payments in line with the payslips: an upsert per `paycheckId:debtId`, so an
 * edited slip moves the figure and an unlinked type takes its payments with it.
 *
 * A confirmed payment keeps its confirmation. An interest portion larger than the new amount
 * is clamped, since it would push the balance up — the only figure here the app changes on
 * the user's behalf.
 */
function syncPayrollPayments(
  db: Database,
  discovered: readonly DiscoveredPayment[],
  existing: readonly DebtPayment[],
): { created: number; updated: number; removed: number } {
  const fromPayroll = discovered.filter((payment) => payment.sourceKind === 'PAYCHECK')
  const stored = new Map(
    existing
      .filter((payment) => payment.sourceKind === 'PAYCHECK' && payment.sourceRefId !== undefined)
      .map((payment) => [payment.sourceRefId ?? payment.id, payment]),
  )

  let created = 0
  let updated = 0

  for (const payment of fromPayroll) {
    const current = stored.get(payment.sourceRefId)
    if (current === undefined) {
      insertPayments(db, [
        {
          debtId: payment.debtId,
          date: payment.date,
          amount: payment.amount,
          sourceKind: 'PAYCHECK',
          sourceRefId: payment.sourceRefId,
          isConfirmed: false,
          note: provenanceNote(payment.provenance),
        },
      ])
      created += 1
      continue
    }

    stored.delete(payment.sourceRefId)
    const unchanged =
      current.amount.minor === payment.amount.minor &&
      current.amount.currency === payment.amount.currency &&
      toISODate(current.date) === toISODate(payment.date)
    if (unchanged) continue

    const interest =
      current.interestPortion.currency === payment.amount.currency
        ? Math.min(current.interestPortion.minor, payment.amount.minor)
        : 0

    updateRow(db, declared(db, 'debt_payment'), current.id, {
      date: toISODate(payment.date),
      amount_minor: payment.amount.minor,
      amount_currency: payment.amount.currency,
      interest_minor: interest,
      interest_currency: payment.amount.currency,
    })
    updated += 1
  }

  // Whatever is left named a slip that no longer feeds this debt.
  deletePayments(db, [...stored.values()].map((stale) => stale.id))

  return { created, updated, removed: stored.size }
}

// --- Payments a plan proposes -----------------------------------------------

/**
 * The ref a plan's payment is unique per: plan, month and bucket — not debt, since two buckets
 * may point at one debt on purpose ("the mortgage", "the mortgage, extra").
 */
export function planPaymentRef(planId: string, period: YearMonth, bucketId: string): string {
  return `${planId}:${toYearMonthString(period)}:${bucketId}`
}

/**
 * Record or correct the payment a split plan proposes for one bucket, upserted on
 * `planPaymentRef` like `applyPlanDeposit` on the savings side.
 *
 * - Confirmed: a person pressed a button on a printed figure, the same act as typing it.
 * - All principal: a plan says what leaves the account, not how the lender splits it.
 * - Dated the first of the planned month, not today, or a plan applied early lands in the
 *   wrong month's total.
 */
export function applyPlanPayment(
  db: Database,
  input: {
    readonly planId: string
    readonly period: YearMonth
    readonly bucketId: string
    readonly debtId: string
    readonly amount: Money
  },
  _now: number,
): void {
  const ref = planPaymentRef(input.planId, input.period, input.bucketId)
  const existing = decodePayments(
    query(db, `${paymentSelect(db)} AND debt = ? AND source_kind = 'FROM_PLAN' AND source_key = ?`, [
      input.debtId,
      ref,
    ]),
  )[0]

  const amount = abs(input.amount)

  if (existing !== undefined) {
    // `syncPayrollPayments`' clamp: interest above the payment would push the balance up.
    const interest =
      existing.interestPortion.currency === amount.currency
        ? Math.min(existing.interestPortion.minor, amount.minor)
        : 0
    updateRow(db, declared(db, 'debt_payment'), existing.id, {
      date: toISODate(monthStart(input.period)),
      amount_minor: amount.minor,
      amount_currency: amount.currency,
      interest_minor: interest,
      interest_currency: amount.currency,
    })
    return
  }

  insertPayments(db, [
    {
      debtId: input.debtId,
      date: monthStart(input.period),
      amount,
      sourceKind: 'FROM_PLAN',
      sourceRefId: ref,
      isConfirmed: true,
      note: `Planned for ${toYearMonthString(input.period)}`,
    },
  ])
}

/**
 * What a plan has already paid towards each debt for one month, keyed by debt id — what a
 * suggestion names, so two buckets on one debt read as one figure. `planDeposits` is the
 * savings side; one screen merges both.
 */
export function planPayments(
  db: Database,
  planId: string,
  period: YearMonth,
  currency: CurrencyCode,
): ReadonlyMap<string, Money> {
  const prefix = `${planId}:${toYearMonthString(period)}:`
  const rows = decodePayments(
    query(db, `${paymentSelect(db)} AND source_kind = 'FROM_PLAN' AND source_key LIKE ?`, [
      `${prefix}%`,
    ]),
  )

  const byDebt = new Map<string, Money>()
  for (const row of rows) {
    if (row.amount.currency !== currency) continue
    const running = byDebt.get(row.debtId)
    byDebt.set(row.debtId, money((running?.minor ?? 0) + row.amount.minor, currency))
  }
  return byDebt
}

// --- The review queue -------------------------------------------------------

/** One discovered payment awaiting an answer, with what it can say for itself. */
export interface ReviewItem {
  readonly payment: DebtPayment
  readonly debt: Debt
  /**
   * Regenerated by each scan, never stored: the merchant, slip period or "3 of 12" may since
   * be recategorized, edited or gone. Undefined when the row no longer produces this payment.
   */
  readonly provenance: PaymentProvenance | undefined
  /** The source row is no longer in the document. Surfaced, never auto-deleted. */
  readonly orphaned: boolean
}

/** A row two debts claim, and the debts to choose between. */
interface ReviewAmbiguity extends AmbiguousMatch {
  readonly debts: readonly Debt[]
}

export interface PaymentReview {
  readonly items: readonly ReviewItem[]
  readonly ambiguities: readonly ReviewAmbiguity[]
  /** Confirmed payments whose source row has since left the document. */
  readonly orphaned: readonly ReviewItem[]
}

/**
 * What is waiting to be answered — derived on every read, never stored: only the answers are,
 * and a stored question would fall out of step with the document.
 */
export function paymentReview(db: Database): PaymentReview {
  const debts = listDebts(db, { includeClosed: true })
  if (debts.length === 0) return { items: [], ambiguities: [], orphaned: [] }

  const byId = new Map(debts.map((debt) => [debt.id, debt]))
  const payments = listPayments(db)
  const observations = listPaymentObservations(db)
  const paychecks = listPaychecksWithLines(db)

  const dismissals = readDismissals(db)
  const discovery = discoverPayments({
    debts,
    transactions: observations,
    paychecks,
    deductionTypes: listDeductionTypes(db),
    dismissedKeys: dismissals,
  })

  const provenanceByKey = new Map(
    discovery.payments.map((payment) => [
      `${payment.debtId}:${payment.sourceKind}:${payment.sourceRefId}`,
      payment.provenance,
    ]),
  )

  // Live if the document still holds the row — not if it would still be discovered: narrowing a
  // pattern changes future rows, it does not unmake a payment (`orphanedPayments`).
  const liveRefs = new Set<string>(observations.map((observation) => observation.id))
  for (const paycheck of paychecks) {
    for (const debt of debts) liveRefs.add(`${paycheck.paycheck.id}:${debt.id}`)
  }
  const orphans = new Set(orphanedPayments(payments, liveRefs).map((payment) => payment.id))

  const items: ReviewItem[] = []
  const orphaned: ReviewItem[] = []
  for (const payment of sortPayments(payments)) {
    const debt = byId.get(payment.debtId)
    if (debt === undefined) continue

    const item: ReviewItem = {
      payment,
      debt,
      provenance: provenanceByKey.get(
        `${payment.debtId}:${payment.sourceKind}:${payment.sourceRefId}`,
      ),
      orphaned: orphans.has(payment.id),
    }

    if (!payment.isConfirmed) items.push(item)
    else if (item.orphaned) orphaned.push(item)
  }

  const ambiguities = unresolvedAmbiguities(discovery.ambiguous, payments)
    .filter((match) => !dismissals.has(ambiguityKey(match.sourceRefId)))
    .map((match) => ({
      ...match,
      debts: match.debtIds
        .map((id) => byId.get(id))
        .filter((debt): debt is Debt => debt !== undefined),
    }))

  return { items, ambiguities, orphaned }
}

/**
 * Answer an ambiguity by naming the debt that was paid: one payment, confirmed. The question
 * stops because the payment exists, not because the answer is stored twice.
 */
export function resolveAmbiguity(
  db: Database,
  match: AmbiguousMatch,
  debtId: string,
  now: number,
): DebtPayment | undefined {
  if (!match.debtIds.includes(debtId)) return undefined

  // Payroll matches cannot be ambiguous (keyed per slip per debt); the branch keeps the switch total.
  const date =
    match.provenance.kind === 'PAYCHECK'
      ? monthStart(match.provenance.period)
      : match.provenance.date

  return addPayment(
    db,
    {
      debtId,
      date,
      amount: match.amount,
      sourceKind: match.provenance.kind,
      sourceRefId: match.sourceRefId,
      isConfirmed: true,
      note: provenanceNote(match.provenance),
    },
    now,
  )
}

/**
 * "This is not a payment on that debt": remove it and remember the answer against
 * `paymentSourceKey`, or the next import creates it again. Specific to this row and this debt.
 */
export function dismissPayment(db: Database, paymentId: string, now: number): void {
  const payment = findPayment(db, paymentId)
  if (payment === undefined) return

  deletePayment(db, paymentId, now)

  const key = paymentSourceKey(payment.debtId, payment.sourceKind, payment.sourceRefId)
  if (key === undefined) return
  rememberDismissal(db, key, now)
}

/** Dismiss a question rather than an answer: no debt was paid by this row. */
export function dismissAmbiguity(db: Database, sourceRefId: string, now: number): void {
  rememberDismissal(db, ambiguityKey(sourceRefId), now)
}

const DISMISSAL_KEY = 'debt.dismissedPayments'

function rememberDismissal(db: Database, key: string, now: number): void {
  const dismissals = Object.fromEntries(readDismissalEntries(db))
  dismissals[key] = now
  writeSetting(db, DISMISSAL_KEY, JSON.stringify({ keys: dismissals }), now)
}

function readDismissals(db: Database): ReadonlySet<string> {
  return new Set(readDismissalEntries(db).map(([key]) => key))
}

function readDismissalEntries(db: Database): readonly [string, number][] {
  const raw = readSetting(db, DISMISSAL_KEY)
  if (raw === undefined) return []

  try {
    const parsed: unknown = JSON.parse(raw)
    const keys = (parsed as { keys?: Record<string, unknown> } | null)?.keys
    if (keys === undefined || keys === null) return []
    return Object.entries(keys).map(([key, at]) => [key, Number(at)])
  } catch {
    // A corrupted setting reads as no dismissals: that asks a question again rather than hiding one.
    return []
  }
}

/** An ambiguity is dismissed per row, not per debt: none of them was paid. */
function ambiguityKey(sourceRefId: string): string {
  return `AMBIGUOUS:${sourceRefId}`
}

// --- Reading across everything ----------------------------------------------

/** The totals and worked-out columns the pack declares on `debt`. */
const DEBT_FIGURES = [
  'principal_paid',
  'total_paid',
  'interest_paid',
  'outstanding',
  'unconfirmed',
  'unconfirmed_count',
  'progress',
] as const

/**
 * What each debt has come down to, as the document works it out — never re-added here. A
 * payment in another currency makes the balance `UNCHECKED`, not smaller (D-349).
 */
export function debtBalances(db: Database, debts: readonly Debt[]): ReadonlyMap<string, DebtBalance> {
  const out = new Map<string, DebtBalance>()
  if (debts.length === 0) return out
  const figures = declaredFigures(db, 'debt', DEBT_FIGURES)
  for (const debt of debts) {
    const read = figures.get(debt.id)
    const currency = debt.principalAmount.currency
    const sum = (name: string): Money | undefined => read?.money(name, currency)
    out.set(
      debt.id,
      debtBalance(debt, {
        principalPaid: sum('principal_paid'),
        totalPaid: sum('total_paid'),
        interestPaid: sum('interest_paid'),
        outstanding: sum('outstanding'),
        unconfirmed: sum('unconfirmed'),
        unconfirmedCount: read?.number('unconfirmed_count'),
        progress: read?.number('progress'),
      }),
    )
  }
  return out
}

/** One debt's balance out of `debtBalances`; a debt it was not asked about is unchecked. */
function balanceIn(balances: ReadonlyMap<string, DebtBalance>, debt: Debt): DebtBalance {
  return (
    balances.get(debt.id) ?? { kind: 'UNCHECKED', principal: debt.principalAmount, reason: MIXED_CURRENCY_REASON, unconfirmedCount: 0 }
  )
}

/** One debt with every figure its row prints, computed once. */
export interface DebtRow extends DebtWithPayments {
  readonly balance: DebtBalance
  readonly projection: PayoffProjection
}

interface DebtsSummary extends DebtsOverview {
  readonly rows: readonly DebtRow[]
  /**
   * Still to be charged on card installments, promoted to a debt or not. Future slices only:
   * charged ones are already in spending, and counting them would report money spent and owed.
   */
  readonly installmentCommitment: Money
}

/**
 * The debts screen's figures from one read, so a card's ring, outstanding figure and
 * projection cannot disagree with the totals (D-071). The currency defaults to what the debts
 * are in, not a constant; `from` is passed in, never read off a clock (D-062).
 */
export function debtsSummary(
  db: Database,
  from: YearMonth,
  options?: { readonly currency?: CurrencyCode },
): DebtsSummary {
  const debts = listDebtsWithPayments(db, { includeClosed: true })
  const currency = options?.currency ?? debts[0]?.debt.principalAmount.currency ?? 'ILS'
  const balances = debtBalances(db, debts.map((entry) => entry.debt))

  return {
    ...debtsOverview(debts, balances, currency),
    rows: debts.map((entry) => {
      const balance = balanceIn(balances, entry.debt)
      return { ...entry, balance, projection: projectPayoff(entry.debt, entry.payments, balance, from) }
    }),
    installmentCommitment: installmentCommitment(db, currency),
  }
}

/** What the installments already charged still commit the user to, read off the ledger each time. */
function installmentCommitment(db: Database, currency: CurrencyCode): Money {
  // Slices only: the wider read built an object per outflow to discard nearly all of them —
  // 613ms of the home dashboard at 60k rows (`data/scale.test.ts`).
  return outstandingInstallmentTotal(
    listPaymentObservations(db, { installmentSlicesOnly: true }),
    currency,
  )
}

// --- Promoting a split purchase ---------------------------------------------

/**
 * The installment offer's threshold, switch and declines, in one `app_setting`: none of them
 * is about a row that exists.
 */
interface InstallmentPromotionSettings {
  /** Purchases split into **more** than this many payments are offered. */
  readonly threshold: number
  /** Off means the offer is not made at all. Nothing already promoted changes. */
  readonly isOffered: boolean
  readonly declinedGroupKeys: ReadonlySet<string>
}

const PROMOTION_KEY = 'debt.installmentPromotion'

export function readInstallmentPromotion(db: Database): InstallmentPromotionSettings {
  const raw = readSetting(db, PROMOTION_KEY)
  const fallback: InstallmentPromotionSettings = {
    threshold: DEFAULT_INSTALLMENT_PROMOTION_THRESHOLD,
    isOffered: true,
    declinedGroupKeys: new Set(),
  }
  if (raw === undefined) return fallback

  try {
    const parsed = JSON.parse(raw) as {
      threshold?: unknown
      isOffered?: unknown
      declined?: Record<string, unknown>
    } | null
    const threshold = Number(parsed?.threshold)
    return {
      // Read back through the control's floor: a threshold of one would offer every two-payment
      // split, and a negative one rows that are not installments.
      threshold:
        Number.isFinite(threshold) && threshold >= MIN_PROMOTION_THRESHOLD
          ? Math.floor(threshold)
          : DEFAULT_INSTALLMENT_PROMOTION_THRESHOLD,
      isOffered: parsed?.isOffered !== false,
      declinedGroupKeys: new Set(Object.keys(parsed?.declined ?? {})),
    }
  } catch {
    // A setting this app wrote and something else corrupted is not worth taking
    // the screen down for. The default asks a question rather than hiding one.
    return fallback
  }
}

/** Two payments is not a purchase split over time; it is a purchase. */
export const MIN_PROMOTION_THRESHOLD = 2

function writeInstallmentPromotion(
  db: Database,
  settings: InstallmentPromotionSettings,
  now: number,
): void {
  writeSetting(
    db,
    PROMOTION_KEY,
    JSON.stringify({
      threshold: settings.threshold,
      isOffered: settings.isOffered,
      declined: Object.fromEntries([...settings.declinedGroupKeys].map((key) => [key, now])),
    }),
    now,
  )
}

export function setInstallmentThreshold(db: Database, threshold: number, now: number): void {
  const current = readInstallmentPromotion(db)
  writeInstallmentPromotion(
    db,
    { ...current, threshold: Math.max(MIN_PROMOTION_THRESHOLD, Math.floor(threshold)) },
    now,
  )
}

export function setInstallmentOffers(db: Database, isOffered: boolean, now: number): void {
  writeInstallmentPromotion(db, { ...readInstallmentPromotion(db), isOffered }, now)
}

/** "This purchase is not a debt." Remembered, or the next import asks again. */
export function declineInstallmentGroup(db: Database, groupKey: string, now: number): void {
  const current = readInstallmentPromotion(db)
  writeInstallmentPromotion(
    db,
    { ...current, declinedGroupKeys: new Set([...current.declinedGroupKeys, groupKey]) },
    now,
  )
}

export function clearInstallmentDecline(db: Database, groupKey: string, now: number): void {
  const current = readInstallmentPromotion(db)
  const remaining = new Set(current.declinedGroupKeys)
  if (!remaining.delete(groupKey)) return
  writeInstallmentPromotion(db, { ...current, declinedGroupKeys: remaining }, now)
}

/**
 * The split purchases worth offering as debts, derived each time (D-053). Only the answers are
 * stored — promoted (a debt tracks the group) or declined (the setting) — and the domain gets
 * both as one "do not offer" set.
 */
export function installmentCandidates(
  db: Database,
  options?: { readonly includeDeclined?: boolean },
): readonly InstallmentDebtCandidate[] {
  const settings = readInstallmentPromotion(db)
  if (!settings.isOffered && options?.includeDeclined !== true) return []

  const answered = new Set<string>(
    options?.includeDeclined === true ? [] : settings.declinedGroupKeys,
  )
  for (const debt of listDebts(db, { includeClosed: true })) {
    if (debt.tracking.kind === 'CARD_INSTALLMENT_GROUP') answered.add(debt.tracking.groupKey)
  }

  return installmentDebtCandidates(listPaymentObservations(db), {
    threshold: settings.threshold,
    promotedGroupKeys: answered,
  })
}

/**
 * Turn one split purchase into a debt, with the slices already charged recorded against it.
 * The principal is the whole purchase: the printed total, else slice × count
 * (`candidate.principal.basis`).
 *
 * - Charged slices are confirmed: promoting the group is the confirmation.
 * - No expected end date: the projection reads the rate slices arrive at, and a computed date
 *   would disagree whenever a month was skipped.
 */
export function promoteInstallmentGroup(
  db: Database,
  candidate: InstallmentDebtCandidate,
  now: number,
): Debt {
  const debt = createDebt(
    db,
    {
      name: candidate.merchantRaw,
      kind: 'CARD_INSTALLMENTS',
      principalAmount: candidate.principal.amount,
      openedDate: candidate.firstChargeDate,
      // Stated by the file, not inferred: it is what the last slice was charged.
      monthlyPaymentAmount: abs(candidate.sliceAmount),
      tracking: { kind: 'CARD_INSTALLMENT_GROUP', groupKey: candidate.groupKey },
      note: `Promoted from a purchase split into ${candidate.paymentCount} payments`,
    },
    now,
  )

  syncDiscoveredPayments(db, now)
  const payments = declared(db, 'debt_payment')
  for (const payment of listPayments(db, debt.id)) {
    if (!payment.isConfirmed) updateRow(db, payments, payment.id, { is_confirmed: 1 })
  }

  // Promoting replaces an earlier decline, or it would suppress the offer if the debt is deleted.
  clearInstallmentDecline(db, candidate.groupKey, now)

  return debt
}

interface DebtDetail {
  readonly debt: Debt
  readonly payments: readonly DebtPayment[]
  readonly balance: DebtBalance
  readonly projection: PayoffProjection
  readonly warnings: readonly DebtWarning[]
}

/**
 * One debt and every figure a screen prints about it from one set of inputs, so they cannot
 * disagree (D-071). `from` is passed in, never read off a clock (D-062).
 */
export function debtDetail(db: Database, id: string, from: YearMonth): DebtDetail | undefined {
  const debt = findDebt(db, id)
  if (debt === undefined) return undefined

  const payments = listPayments(db, id)
  const balance = balanceIn(debtBalances(db, [debt]), debt)
  return {
    debt,
    payments: sortPayments(payments),
    balance,
    projection: projectPayoff(debt, payments, balance, from),
    warnings: debtWarnings(
      debt,
      listDebts(db, { includeClosed: true }),
      listFixedExpenses(db),
    ),
  }
}

// --- Encoding and decoding --------------------------------------------------

/** The kinds whose source is one transaction, and so a link (D-279). */
const TRANSACTION_SOURCES: ReadonlySet<PaymentSourceKind> = new Set(['TRANSACTION', 'INSTALLMENT_SLICE'])

/** Write payments through the engine, returning their ids in order. */
function insertPayments(db: Database, inputs: readonly NewPayment[]): readonly string[] {
  return insertRows(
    db,
    declared(db, 'debt_payment'),
    inputs.map((input) => {
      const amount = abs(input.amount)
      const interest = input.interestPortion
      const kind = input.sourceKind ?? 'MANUAL'
      const ref = input.sourceRefId ?? null
      return {
        debt: input.debtId,
        date: toISODate(input.date),
        amount_minor: amount.minor,
        amount_currency: amount.currency,
        interest_minor:
          interest === undefined || interest.currency !== amount.currency ? 0 : interest.minor,
        interest_currency: amount.currency,
        source_kind: kind,
        transaction: TRANSACTION_SOURCES.has(kind) ? ref : null,
        source_key: TRANSACTION_SOURCES.has(kind) ? null : ref,
        is_confirmed: (input.isConfirmed ?? true) ? 1 : 0,
        note: input.note ?? null,
      }
    }),
  )
}

/**
 * A debt's cells, the tracking from one union: pattern and category are two columns and the
 * kind says which is set (D-259). The monthly payment is in the principal's currency.
 */
function debtColumns(debt: NewDebt): Record<string, string | number | null> {
  const tracking = debt.tracking ?? { kind: 'NONE' }
  const currency = debt.principalAmount.currency
  return {
    name: debt.name,
    kind: debt.kind,
    principal_minor: debt.principalAmount.minor,
    principal_currency: currency,
    opened: toISODate(debt.openedDate),
    expected_end: debt.expectedEndDate === undefined ? null : toISODate(debt.expectedEndDate),
    monthly_payment_minor: debt.monthlyPaymentAmount?.minor ?? null,
    monthly_payment_currency: debt.monthlyPaymentAmount === undefined ? null : currency,
    linked_account: debt.linkedAccountId ?? null,
    auto_track_kind: tracking.kind,
    auto_track_pattern:
      tracking.kind === 'MERCHANT_PATTERN'
        ? tracking.pattern
        : tracking.kind === 'CARD_INSTALLMENT_GROUP'
          ? tracking.groupKey
          : null,
    auto_track_category: tracking.kind === 'CATEGORY' ? tracking.categoryId : null,
    note: debt.note ?? null,
  }
}

/**
 * The tracking union back from the columns. An unknown kind, or one whose ref is missing,
 * decodes as `NONE`: discovery is the one place a wrong reading writes money figures.
 */
function decodeTracking(
  kind: string,
  pattern: string | undefined,
  category: string | undefined,
): AutoTracking {
  if (!isTrackKind(kind)) return { kind: 'NONE' }

  switch (kind) {
    case 'MERCHANT_PATTERN':
      return pattern === undefined ? { kind: 'NONE' } : { kind, pattern }
    case 'CATEGORY':
      return category === undefined ? { kind: 'NONE' } : { kind, categoryId: category }
    case 'CARD_INSTALLMENT_GROUP':
      return pattern === undefined ? { kind: 'NONE' } : { kind, groupKey: pattern }
    case 'NONE':
      return { kind: 'NONE' }
  }
}

function isTrackKind(value: string): value is AutoTrackKind {
  return (AUTO_TRACK_KINDS as readonly string[]).includes(value)
}

function isDebtKind(value: string): value is DebtKind {
  return (DEBT_KINDS as readonly string[]).includes(value)
}

function isSourceKind(value: string): value is PaymentSourceKind {
  return (PAYMENT_SOURCE_KINDS as readonly string[]).includes(value)
}

function decodeDebts(rows: readonly Record<string, unknown>[]): readonly Debt[] {
  const debts: Debt[] = []
  for (const row of rows) {
    const openedDate = parseISODate(String(row['opened_date']))
    if (openedDate === undefined) continue

    const kind = String(row['kind'])
    const currency = String(row['currency'])
    const monthly = row['monthly_payment_minor']
    const endDate = row['expected_end_date']
    const pattern = row['auto_track_pattern']
    const category = row['auto_track_category']

    debts.push({
      id: String(row['id']),
      name: String(row['name'] ?? ''),
      kind: isDebtKind(kind) ? kind : 'OTHER',
      principalAmount: money(Number(row['principal_minor'] ?? 0), currency),
      openedDate,
      expectedEndDate: endDate == null ? undefined : parseISODate(String(endDate)),
      monthlyPaymentAmount: monthly == null ? undefined : money(Number(monthly), currency),
      linkedAccountId: row['linked_account_id'] == null ? undefined : String(row['linked_account_id']),
      tracking: decodeTracking(
        String(row['auto_track_kind']),
        pattern == null ? undefined : String(pattern),
        category == null ? undefined : String(category),
      ),
      isClosed: Number(row['is_closed'] ?? 0) === 1,
      note: row['note'] == null ? undefined : String(row['note']),
    })
  }
  return debts
}

function decodePayments(rows: readonly Record<string, unknown>[]): readonly DebtPayment[] {
  const payments: DebtPayment[] = []
  for (const row of rows) {
    const date = parseISODate(String(row['date']))
    if (date === undefined) continue

    const currency = String(row['currency'])
    const sourceKind = String(row['source_kind'])

    payments.push({
      id: String(row['id']),
      debtId: String(row['debt_id']),
      date,
      amount: money(Number(row['amount_minor'] ?? 0), currency),
      interestPortion: money(Number(row['interest_minor'] ?? 0), currency),
      principalPart:
        typeof row['principal_part_minor'] === 'number' && typeof row['principal_part_currency'] === 'string'
          ? money(row['principal_part_minor'], row['principal_part_currency'])
          : undefined,
      sourceKind: isSourceKind(sourceKind) ? sourceKind : 'MANUAL',
      sourceRefId: row['source_ref_id'] == null ? undefined : String(row['source_ref_id']),
      isConfirmed: Number(row['is_confirmed'] ?? 0) === 1,
      note: row['note'] == null ? undefined : String(row['note']),
    })
  }
  return payments
}

/**
 * The sentence a discovered payment arrives with, written once at discovery so it survives
 * recategorizing or editing the source. No date: the payment's own sits beside it. A payslip's
 * period stays, since it is a different date from the day the money moved.
 */
function provenanceNote(provenance: PaymentProvenance): string {
  switch (provenance.kind) {
    case 'TRANSACTION':
      return `From ${provenance.merchantRaw}`
    case 'INSTALLMENT_SLICE':
      return `Payment ${provenance.sequence} of ${provenance.total} — ${provenance.merchantRaw}`
    case 'PAYCHECK':
      return `From the ${toYearMonthString(provenance.period)} payslip`
  }
}
