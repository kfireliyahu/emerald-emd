/**
 * What the home screen puts in front of you — the ranking, not the counting;
 * the repository gathers the counts.
 *
 * The rule: **first the thing that makes everything else wrong**, never the
 * biggest count. What makes a *total* wrong comes before what makes a breakdown
 * wrong: an undecided card settlement counts the month roughly twice (D-160),
 * and unfiled rows skew every category figure on every screen.
 */

import type { YearMonth } from '@/core/time.ts'

export type AttentionKind =
  /**
   * Card charges found in a bank statement that nobody has said yes or no to.
   * Until they are answered the month is counted twice (docs/packs/ledger/f06, D-160).
   */
  | 'PENDING_SETTLEMENTS'
  /** Two rows that look like one transfer between the person's own accounts (D-356). */
  | 'PENDING_TRANSFERS'
  /** A card charge in the bank for a card with no statement: its spending is missing (docs/packs/ledger/f06). */
  | 'UNMATCHED_CHARGES'
  /** An account with no statement for the newest month the document holds. */
  | 'MISSING_STATEMENT'
  /** Rows with no category. Everything downstream is wrong until these are filed. */
  | 'UNCATEGORIZED'
  /** Payments the app found and nobody has agreed with yet (docs/packs/ledger/f08). */
  | 'UNCONFIRMED_PAYMENTS'
  /** Charges that look like a commitment, waiting to be confirmed or dismissed (docs/packs/ledger/f09). */
  | 'FIXED_EXPENSE_CANDIDATES'
  /** A month with payslips before it and none in it. */
  | 'MISSING_PAYSLIP'
  /** A fund whose balance nobody has ever entered, so it is in no total. */
  | 'FUND_WITHOUT_BALANCE'
  /**
   * A holding with money in it that nobody has confirmed in months (D-176):
   * nothing arrives to correct a `RECORDED` balance, so the app asks.
   */
  | 'UNCONFIRMED_HOLDING'

export interface AttentionItem {
  readonly kind: AttentionKind
  /** How many. Always at least 1 — a zero is not an item. Merchants, for UNCATEGORIZED. */
  readonly count: number
  /** The rows behind the count, where they differ from it: an uncategorized merchant's transactions. */
  readonly rows?: number
  /** The month this is about, where it is about one. */
  readonly period: YearMonth | undefined
  /** Where the fix is. A route, so the card is a link rather than an instruction. */
  readonly to: string
}

export interface AttentionInput {
  /** Links in `PENDING`, counted by *rows*, not groups — the number the queue itself says. */
  readonly pendingSettlements: number
  readonly pendingTransfers: number
  /** Card charges with no statement to match, by card. */
  readonly unmatchedCharges: number
  /** Accounts with no statement for the newest month. */
  readonly missingStatements: number
  /** Rows with no category, and the merchants they are at — what is answered, one per merchant. */
  readonly uncategorized: number
  readonly uncategorizedMerchants: number
  readonly unconfirmedPayments: number
  readonly fixedExpenseCandidates: number
  readonly fundsWithoutBalance: number
  /** Holdings holding money that nobody has checked lately (D-176). */
  readonly unconfirmedHoldings: number
  /**
   * The last complete month, when payslips exist for earlier months and not for
   * it. Undefined with no payslips at all: a document that does not do paychecks.
   */
  readonly missingPayslipFor: YearMonth | undefined
}

/**
 * Everything worth doing, most consequential first. The order is a fixed
 * judgement, not computed; items with a count of zero are absent.
 */
export function attention(input: AttentionInput): readonly AttentionItem[] {
  const items: AttentionItem[] = []
  const add = (kind: AttentionKind, count: number, to: string, period?: YearMonth): void => {
    if (count > 0) items.push({ kind, count, to, period })
  }

  // First, everything that makes a *total* wrong rather than a breakdown:
  // 1. Undecided settlements — the month counted twice, so wrong by double.
  add('PENDING_SETTLEMENTS', input.pendingSettlements, '/settings/accounts')
  // 2. A transfer between two accounts, counted as money in and money out.
  add('PENDING_TRANSFERS', input.pendingTransfers, '/settings/accounts')
  // 3. A card's charge with no statement behind it: its spending is missing.
  add('UNMATCHED_CHARGES', input.unmatchedCharges, '/settings/accounts')
  // 4. A statement not read: Went out is short.
  add('MISSING_STATEMENT', input.missingStatements, '/')
  // 5. Unfiled rows, because every figure on every other screen depends on them.
  //    Counted by merchant, because a merchant is what gets one answer.
  if (input.uncategorized > 0 && input.uncategorizedMerchants > 0) {
    items.push({ kind: 'UNCATEGORIZED', count: input.uncategorizedMerchants, rows: input.uncategorized, to: '/transactions/merchants', period: undefined })
  }
  // 6. Payments the app inferred and counted against a debt; the queue lets the
  //    user disagree (D-084).
  add('UNCONFIRMED_PAYMENTS', input.unconfirmedPayments, '/wealth/debts')
  // 7. Detected commitments: they change a plan rather than a record, so below a payment.
  add('FIXED_EXPENSE_CANDIDATES', input.fixedExpenseCandidates, '/plan')
  // 8. A month with no payslip — the number the splitter's basis is built on.
  if (input.missingPayslipFor !== undefined) {
    add('MISSING_PAYSLIP', 1, '/paychecks', input.missingPayslipFor)
  }
  // 9. A fund nobody has read: missing from net worth and from nothing else.
  add('FUND_WITHOUT_BALANCE', input.fundsWithoutBalance, '/wealth/funds')
  // 10. A balance nobody has checked. Last: nothing is missing, it may only have drifted.
  add('UNCONFIRMED_HOLDING', input.unconfirmedHoldings, '/wealth')

  return items
}

/** The kinds that make this month's *totals* wrong until answered, not only a breakdown. */
function changesTotals(kind: AttentionKind): boolean {
  return kind === 'PENDING_SETTLEMENTS' || kind === 'PENDING_TRANSFERS' || kind === 'UNMATCHED_CHARGES' || kind === 'MISSING_STATEMENT'
}

/** What the notice bar says: every answer waiting, and how many change a total. */
export function waitingCounts(items: readonly AttentionItem[]): { readonly all: number; readonly totals: number } {
  let all = 0
  let totals = 0
  for (const item of items) {
    all += item.count
    if (changesTotals(item.kind)) totals += item.count
  }
  return { all, totals }
}
