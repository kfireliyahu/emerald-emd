/**
 * Debts — the shapes; the arithmetic is `@/domain/debt.ts`.
 *
 * - A debt has no balance: it is `principalAmount` − Σ the principal of its payments.
 * - A tracking kind never travels without what it points at: one union, not two columns (D-074).
 * - A payment states its interest, not its principal; principal is worked out, never stored (D-083).
 */

import type { Money } from '@/core/money.ts'
import type { LocalDate } from '@/core/time.ts'

/** `CARD_INSTALLMENTS` is what a promoted purchase becomes. */
export const DEBT_KINDS = [
  'MORTGAGE',
  'BANK_LOAN',
  'CARD_INSTALLMENTS',
  'PAYROLL_LOAN',
  'PERSONAL',
  'OTHER',
] as const

export type DebtKind = (typeof DEBT_KINDS)[number]

/**
 * No payroll kind here: the payroll link lives on the deduction type
 * (`deduction_type.linked_debt_id`), never on the debt, so one relationship has
 * one edge (D-083). A payroll-fed debt can still track a merchant pattern too.
 */
export const AUTO_TRACK_KINDS = [
  'NONE',
  'MERCHANT_PATTERN',
  'CATEGORY',
  'CARD_INSTALLMENT_GROUP',
] as const

export type AutoTrackKind = (typeof AUTO_TRACK_KINDS)[number]

/**
 * How this debt's payments are discovered, and from what. Each variant names its
 * ref after what it is, so the wrong mechanism cannot read it. `NONE` is a real
 * answer: money owed to a friend is repaid in cash and entered by hand.
 */
export type AutoTracking =
  | { readonly kind: 'NONE' }
  /** Matched with `CONTAINS` semantics against the normalized merchant. */
  | { readonly kind: 'MERCHANT_PATTERN'; readonly pattern: string }
  | { readonly kind: 'CATEGORY'; readonly categoryId: string }
  | { readonly kind: 'CARD_INSTALLMENT_GROUP'; readonly groupKey: string }

/** What is owed. No interest rate: nothing amortizes, so a rate would be a number nothing reads. */
export interface Debt {
  readonly id: string
  readonly name: string
  readonly kind: DebtKind
  /** The original amount borrowed. What outstanding counts down from. */
  readonly principalAmount: Money
  readonly openedDate: LocalDate
  readonly expectedEndDate: LocalDate | undefined
  /** The expected payment, used for projecting a debt with no history yet. */
  readonly monthlyPaymentAmount: Money | undefined
  /** Where payments come from. Informational; discovery does not read it. */
  readonly linkedAccountId: string | undefined
  readonly tracking: AutoTracking
  /** Paid off or written off. Keeps its history; takes no new payments. */
  readonly isClosed: boolean
  readonly note: string | undefined
}

/** Where a payment came from. `MANUAL` alone has no source ref, so it alone can legitimately repeat. */
export const PAYMENT_SOURCE_KINDS = [
  'MANUAL',
  'TRANSACTION',
  /**
   * Keyed `paycheckId:debtId`, never a line id: `updatePaycheck` rewrites a slip's
   * lines, so a line-keyed payment would be recreated by every correction (D-075).
   */
  'PAYCHECK',
  'INSTALLMENT_SLICE',
  /**
   * A bucket of an accepted split plan — `planId:period:bucketId` (D-190). The
   * bucket, not the debt, since two buckets may point at one debt on purpose.
   */
  'FROM_PLAN',
] as const

export type PaymentSourceKind = (typeof PAYMENT_SOURCE_KINDS)[number]

/**
 * One payment against one debt. `isConfirmed` is not a filter: an unconfirmed
 * payment still counts toward the balance, and is marked beside it.
 */
export interface DebtPayment {
  readonly id: string
  readonly debtId: string
  readonly date: LocalDate
  /** The whole payment. A magnitude — direction is not a question a debt asks. */
  readonly amount: Money
  /** The part that did not reduce what is owed. Zero unless the user says otherwise. */
  readonly interestPortion: Money
  /**
   * The part that reduced what is owed, as the document works it out
   * (`debt_payment.principal_part`). Undefined across currencies (D-003).
   */
  readonly principalPart: Money | undefined
  readonly sourceKind: PaymentSourceKind
  /** The transaction, the `paycheckId:debtId` pair, or the slice behind it. */
  readonly sourceRefId: string | undefined
  /** Auto-detected payments start false and appear in the review queue. */
  readonly isConfirmed: boolean
  readonly note: string | undefined
}

/**
 * One charge, as discovery reads it, with the date basis already resolved
 * (charge date falling back to transaction date, D-006).
 */
export interface PaymentObservation {
  /** The transaction id. Becomes the payment's `sourceRefId`. */
  readonly id: string
  readonly merchantNormalized: string
  readonly merchantRaw: string
  readonly date: LocalDate
  /** Signed as stored: an outflow is negative (D-004). */
  readonly amount: Money
  readonly categoryId: string | undefined
  /** Present on an installment slice, which is what ties it to its purchase. */
  readonly installment: InstallmentSlice | undefined
}

/** The installment fields of one row — "3 of 12", and what the purchase was. */
interface InstallmentSlice {
  readonly sequence: number
  readonly total: number
  readonly groupKey: string
  /** What the file said the whole purchase cost, when it said. */
  readonly originalTotal: Money | undefined
}
