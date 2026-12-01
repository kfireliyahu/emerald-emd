/**
 * Bank-statement import — the shapes; the matching is `@/domain/bankImport.ts`.
 * docs/packs/ledger/f06-bank-statement-import.md.
 *
 * - A class is derived, never stored: it changes when the next card statement lands (D-060).
 * - A settlement is a group, not a row: a card charged twice in a month is one settlement.
 * - The last-4 lives in `descriptionRaw`: `normalizeMerchant` strips trailing digits.
 */

import type { Money } from '@/core/money.ts'
import type { LocalDate, YearMonth } from '@/core/time.ts'

/**
 * What a bank row turned out to be. The first two matter beyond reporting: a
 * `CARD_SETTLEMENT` double-counts a card statement, a `SALARY` a paycheck.
 */
const ROW_CLASSES = [
  'CARD_SETTLEMENT',
  'SALARY',
  'INTERNAL_TRANSFER',
  'LOAN_PAYMENT',
  'DIRECT_DEBIT',
  'CHEQUE',
  'FEE',
  'INTEREST',
  'OTHER_INFLOW',
  'OTHER_OUTFLOW',
] as const

export type RowClass = (typeof ROW_CLASSES)[number]

/** How sure the app is that a bank row settles a particular card. */
export type MatchConfidence = 'HIGH' | 'MEDIUM' | 'LOW'

/** What the user said about a settlement. `PENDING` is not asked yet, not a third opinion. */
export type SettlementDecision = 'EXCLUDED' | 'KEPT' | 'PENDING'

/**
 * One parsed bank row. The last-4 is read from `descriptionRaw`; `ref` is the
 * draft's `sourceRowRef`, so a report can name the row.
 */
export interface BankRow {
  readonly ref: string
  readonly date: LocalDate
  /** Signed, as everywhere else: negative is money out (D-004). */
  readonly amount: Money
  readonly descriptionRaw: string
  readonly descriptionNormalized: string
  /** The running balance the file states for this row, when it states one. */
  readonly balance?: Money | undefined
}

/** A card, as the matcher needs it. */
export interface CardAccountRef {
  readonly id: string
  readonly name: string
  /** Four digits, or nothing. An account with none can never match a settlement. */
  readonly last4?: string | undefined
  /** The remembered answer. `undefined` means the user has not been asked. */
  readonly excludeSettlementsFromStats?: boolean | undefined
}

/**
 * What one card statement came to for one billing period: a settlement equal to
 * it settles that period. Compared as magnitudes.
 */
export interface CardPeriodTotal {
  readonly accountId: string
  readonly period: YearMonth
  readonly total: Money
}

/** A row with the app's reading of it. The reading is derived; see the header. */
export interface ClassifiedBankRow {
  readonly row: BankRow
  readonly rowClass: RowClass
  /** Present exactly when `rowClass` is `CARD_SETTLEMENT`. */
  readonly settlementGroupKey?: string | undefined
}

/**
 * One card's charge for one month: two July charges are one group, summed; a
 * July and an August charge are two.
 */
export interface SettlementGroup {
  readonly key: string
  readonly cardAccountId: string
  readonly cardAccountName: string
  /** The four digits read out of the rows' description, when that is how it matched. */
  readonly last4?: string | undefined
  readonly rows: readonly BankRow[]
  /** What the bank charged. A magnitude. */
  readonly chargedTotal: Money
  /** Which card statement it settles, when the amount identified one. */
  readonly billingPeriod?: YearMonth | undefined
  /** What that statement came to. Absent when no period agreed. */
  readonly statementTotal?: Money | undefined
  readonly confidence: MatchConfidence
  readonly decision: SettlementDecision
  /**
   * The user said this merchant pays this card. Separate from `confidence`,
   * which is only whether the amount agreed with a statement.
   */
  readonly isUserStated: boolean
}

/**
 * A charge to a card this document does not have: a month of card spending is
 * missing, so it is reported on its own, never folded into `OTHER_OUTFLOW`.
 */
export interface UnmatchedSettlement {
  /** Absent when the bank omitted it and nothing else identified the card either. */
  readonly last4?: string | undefined
  readonly rows: readonly BankRow[]
  readonly chargedTotal: Money
}
