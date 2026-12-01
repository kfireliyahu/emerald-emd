import type { Database } from 'sql.js'

import { money, type CurrencyCode } from '@/core/money.ts'
import { compareDates, type LocalDate } from '@/core/time.ts'
import { originOf } from '@/domain/goalDeposits.ts'
import { netWorthOf, type DebtOwed, type NetWorth } from '@/domain/netWorth.ts'
import { holdingBalances } from '@/domain/savings.ts'

import { accountBalances } from './accountBalanceRepository.ts'
import { listAccounts } from './accountRepository.ts'
import { debtBalances, listDebts } from './debtRepository.ts'
import { holdingValuations } from './holdingReadingRepository.ts'
import { listDeposits } from './depositRepository.ts'
import { listHoldingPlaces } from './holdingPlaceRepository.ts'
import { listHoldings } from './holdingRepository.ts'

/**
 * The one net worth — for Overview, Home and the tools; the arithmetic is `netWorthOf`. Its parts:
 * each holding's latest `reading`, else its deposits up to `asOf`; funds, which are holdings
 * (D-389); each debt's `outstanding`, named rather than summed when unchecked; and the bank
 * accounts' last statements. `asOf` cuts only the deposits. Closed goals and debts, archived
 * funds, places and holdings are all in: finished is not empty.
 */
export function netWorth(db: Database, asOf: LocalDate, currency: CurrencyCode): NetWorth {
  const holdsThings = new Set(listAccounts(db).filter((one) => one.kind === 'HOLDINGS').map((one) => one.id))
  const placesThere = new Set(
    listHoldingPlaces(db, { includeArchived: true })
      .filter((place) => place.accountId !== undefined && holdsThings.has(place.accountId))
      .map((place) => place.id),
  )
  // **A bank account's own cash is inside its statement** (D-362), as the
  // cushion's split reads it (D-360) — only while the account has a balance to be
  // inside. Without one it is counted nowhere else, and stays outside.
  const statements = accountBalances(db, currency).filter((one) => one.statementBalance !== undefined)
  const withBalance = new Set(statements.map((one) => one.accountId))
  const holdings = listHoldings(db, { includeArchived: true, includeFunds: true })
  const inStatement = new Set(
    holdings
      .filter((one) => one.accountId !== undefined && withBalance.has(one.accountId) && !holdsThings.has(one.accountId))
      .map((one) => one.id),
  )
  const held = new Set(
    holdings
      .filter((one) => (one.accountId !== undefined && holdsThings.has(one.accountId)) || placesThere.has(one.holdingPlaceId))
      .map((one) => one.id),
  )
  const deposits = listDeposits(db).filter((one) => compareDates(one.date, asOf) <= 0)
  const setAside = deposits
    .filter(
      (one) =>
        !held.has(one.holdingId) &&
        !inStatement.has(one.holdingId) &&
        one.amount.currency === currency &&
        originOf(one.sourceKind) === 'SET_ASIDE',
    )
    .reduce((sum, one) => sum + one.amount.minor, 0)

  return netWorthOf({
    asOf,
    currency,
    statements: money(
      statements.reduce((sum, one) => sum + (one.statementBalance?.currency === currency ? one.statementBalance.minor : 0), 0),
      currency,
    ),
    hasStatements: statements.length > 0,
    holdings: holdingBalances(deposits, holdings, currency, holdingValuations(db, currency)),
    inStatement,
    held,
    setAside: money(setAside, currency),
    debts: debtsOwed(db, currency),
    otherCurrencyDeposits: deposits.filter((one) => one.amount.currency !== currency).length,
  })
}

/** Each debt's declared outstanding, or why it is not one figure in this currency. */
function debtsOwed(db: Database, currency: CurrencyCode): readonly DebtOwed[] {
  const debts = listDebts(db, { includeClosed: true })
  const balances = debtBalances(db, debts)
  return debts.map((debt): DebtOwed => {
    if (debt.principalAmount.currency !== currency) return { kind: 'OTHER_CURRENCY' }
    const balance = balances.get(debt.id)
    return balance?.kind === 'KNOWN' ? { kind: 'OWED', outstanding: balance.outstanding } : { kind: 'UNCHECKED' }
  })
}
