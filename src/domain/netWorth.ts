/**
 * Net worth — one figure: everything owned, each once, less what is owed; negative is real.
 * - In the bank: bank statements (D-325) plus liquid money outside them, less what is set aside.
 * - Held: liquid money at an account with holdings. Locked: non-liquid holdings outside a statement.
 * - In funds: each pension and study fund, a holding at its latest reading (D-389).
 * - Owed: each debt's `outstanding`, never below zero; an unchecked one is in `gaps` (D-349).
 * A holding is worth its latest reading, else its deposits (D-186).
 */

import { money, type CurrencyCode, type Money } from '@/core/money.ts'
import type { LocalDate } from '@/core/time.ts'
import type { HoldingBalance } from '@/domain/savings.ts'

/** What the figure is missing, said rather than absorbed. */
type NetWorthGapKind =
  /** A deposit naming a holding place this document no longer has. Counted as locked. */
  | 'UNKNOWN_HOLDING'
  /** Deposits denominated in something else. There is no rate here (D-003). */
  | 'OTHER_CURRENCY_DEPOSIT'
  /** Debts denominated in something else, likewise. */
  | 'OTHER_CURRENCY_DEBT'
  /** A debt whose payments are in two currencies: what is owed is not one figure (D-349). */
  | 'UNCHECKED_DEBT'

export interface NetWorthGap {
  readonly kind: NetWorthGapKind
  readonly count: number
}

/** What one debt adds to what is owed. */
export type DebtOwed =
  /** In the document's currency. Negative when overpaid, which owes nothing (D-083). */
  | { readonly kind: 'OWED'; readonly outstanding: Money }
  | { readonly kind: 'OTHER_CURRENCY' }
  | { readonly kind: 'UNCHECKED' }

export interface NetWorthInput {
  readonly asOf: LocalDate
  readonly currency: CurrencyCode
  /** Σ the bank accounts' last statement balances in this currency (D-325). */
  readonly statements: Money
  /** Whether any bank account has a statement balance — what set-aside money is inside. */
  readonly hasStatements: boolean
  /** Every holding's balance, the funds among them — its latest reading, or its deposits up to `asOf`. */
  readonly holdings: readonly HoldingBalance[]
  /** A bank account's own cash while the account has a statement balance: inside `statements`. */
  readonly inStatement: ReadonlySet<string>
  /** Holdings at an account with holdings, or at a place linked to one. */
  readonly held: ReadonlySet<string>
  /** Money only set aside in a holding that is neither held nor inside a statement. */
  readonly setAside: Money
  readonly debts: readonly DebtOwed[]
  /** Deposits in another currency, which no balance above counts. */
  readonly otherCurrencyDeposits: number
}

export interface NetWorth {
  readonly asOf: LocalDate
  readonly currency: CurrencyCode
  /** The statements plus liquid money outside them, less what is only set aside (inside a statement). Never below the statements. */
  readonly inBank: Money
  /** Liquid money in accounts with holdings: reachable, and not in the bank. */
  readonly held: Money
  /** Every holding that is not liquid, not a fund and not inside a statement. */
  readonly locked: Money
  /** The holdings that are funds (D-389), each its latest reading. */
  readonly funds: Money
  /** Outstanding on every debt in this currency. Never negative. */
  readonly liabilities: Money
  /** `inBank + held + locked + funds − liabilities`. **Negative is a real answer.** */
  readonly worth: Money
  /** What this figure does not know. Empty when it knows everything it can. */
  readonly gaps: readonly NetWorthGap[]
  /** True when the document holds no statement balance, no savings, no fund reading and no debt at all. */
  readonly isEmpty: boolean
}

/** The one net worth, from its parts. */
export function netWorthOf(input: NetWorthInput): NetWorth {
  const { currency } = input
  const total = (keep: (row: HoldingBalance) => boolean): number =>
    input.holdings.filter(keep).reduce((sum, row) => sum + row.balance.minor, 0)
  const counted = (row: HoldingBalance): boolean => !input.inStatement.has(row.holdingId)
  const isFund = (row: HoldingBalance): boolean => row.holding?.fundType !== undefined

  const held = total((row) => row.isLiquid && !isFund(row) && input.held.has(row.holdingId))
  const elsewhere = total((row) => row.isLiquid && !isFund(row) && !input.held.has(row.holdingId) && counted(row))
  const locked = total((row) => !row.isLiquid && !isFund(row) && counted(row))
  const funds = total(isFund)
  // Set aside is still inside a statement, so it is not outside it —
  // while there is a statement balance for it to be inside. Without one it is
  // counted nowhere else, and stays, as a bank account's own cash does.
  const inside = input.hasStatements ? Math.max(0, input.setAside.minor) : 0
  const outside = Math.max(0, elsewhere - inside)
  const inBank = input.statements.minor + outside

  const liabilities = input.debts.reduce(
    (sum, one) => (one.kind === 'OWED' ? sum + Math.max(0, one.outstanding.minor) : sum),
    0,
  )

  const gaps: NetWorthGap[] = []
  const push = (kind: NetWorthGapKind, count: number): void => {
    if (count > 0) gaps.push({ kind, count })
  }
  push('UNKNOWN_HOLDING', input.holdings.filter((row) => row.holding === undefined).length)
  push('OTHER_CURRENCY_DEPOSIT', input.otherCurrencyDeposits)
  push('OTHER_CURRENCY_DEBT', input.debts.filter((one) => one.kind === 'OTHER_CURRENCY').length)
  push('UNCHECKED_DEBT', input.debts.filter((one) => one.kind === 'UNCHECKED').length)

  return {
    asOf: input.asOf,
    currency,
    inBank: money(inBank, currency),
    held: money(held, currency),
    locked: money(locked, currency),
    funds: money(funds, currency),
    liabilities: money(liabilities, currency),
    worth: money(inBank + held + locked + funds - liabilities, currency),
    gaps,
    isEmpty:
      input.statements.minor === 0 &&
      input.holdings.every((row) => row.depositCount === 0 && row.valuation === undefined) &&
      input.debts.length === 0 &&
      input.otherCurrencyDeposits === 0,
  }
}

/** One gap, said in a few words: what the figure leaves out. */
export function describeGap(gap: NetWorthGap): string {
  const n = gap.count
  switch (gap.kind) {
    case 'UNKNOWN_HOLDING':
      return `${String(n)} ${n === 1 ? 'deposit names a holding' : 'deposits name holdings'} this document no longer has`
    case 'OTHER_CURRENCY_DEPOSIT':
      return `${String(n)} ${n === 1 ? 'deposit' : 'deposits'} in another currency`
    case 'OTHER_CURRENCY_DEBT':
      return `${String(n)} ${n === 1 ? 'debt' : 'debts'} in another currency`
    case 'UNCHECKED_DEBT':
      return `${String(n)} ${n === 1 ? 'debt has' : 'debts have'} payments in two currencies`
  }
}
