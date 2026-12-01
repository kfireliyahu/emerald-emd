/** What a row's cash turned into: the holding a transaction bought or sold, and how much (M30 U2). Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { type Holding } from '@/domain/model/savings.ts'
import { findAccountById } from './accountRepository.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { updateRow } from './formatRowRepository.ts'
import { foldAggregate, indexOf } from './formatJoinRepository.ts'
import { findTransactionById, QUANTITY_SCALE } from './transactionRepository.ts'
import { findHoldingPlace, listHoldingPlaces } from './holdingPlaceRepository.ts'
import { findHolding, listHoldings } from './holdingRepository.ts'

// --- What a row's cash turned into (M30 U2) ----------------------------------

export class TransactionHoldingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TransactionHoldingError'
  }
}

/** A holding a row's cash turned into, and how much of it, in millionths. */
export interface TransactionHolding {
  readonly holdingId: string
  /** Bought is positive, sold negative; never zero. */
  readonly quantityMicro: number
}

/**
 * Why this row cannot name this holding, in a sentence — or `undefined` when it
 * can, or when `choice` is undefined (clearing is always allowed). The one
 * judgement the screen, the tool's preview and the write share.
 *
 * **A row turns cash into a holding inside its own account**, so a holding at
 * a place that names another account is refused (M30 U1's link says where the
 * place's money shows), and so is an account's own cash holding — cash turning
 * into cash is no buy. A place that names no account refuses nothing: a
 * deposit with no statements is still somewhere money can go.
 */
export function transactionHoldingProblem(
  db: Database,
  transactionId: string,
  choice: TransactionHolding | undefined,
): string | undefined {
  const row = findTransactionById(db, transactionId)
  if (row === undefined) return 'That transaction no longer exists.'
  if (choice === undefined) return undefined
  return holdingChoiceProblem(db, row.accountId, choice)
}

/**
 * The same judgement for a row not written yet — a statement a conversation
 * read (M30 U6), whose rows name holdings before they exist as transactions.
 */
export function holdingChoiceProblem(
  db: Database,
  accountId: string,
  choice: TransactionHolding,
): string | undefined {
  const holding = findHolding(db, choice.holdingId)
  if (holding === undefined) return 'That holding no longer exists.'
  if (holding.accountId !== undefined) {
    const account = findAccountById(db, holding.accountId)
    return `${holding.name} is ${account?.name ?? 'an account'}'s own cash, and a row cannot turn cash into cash.`
  }
  const place = findHoldingPlace(db, holding.holdingPlaceId)
  if (place?.accountId !== undefined && place.accountId !== accountId) {
    return `${holding.name} is held at ${place.name}, which is another account's. A row turns cash into a holding inside its own account.`
  }
  if (!Number.isSafeInteger(choice.quantityMicro)) return 'That quantity is not a figure this document can keep.'
  if (choice.quantityMicro === 0) return 'A quantity of zero bought or sold nothing. Say how much, or clear the holding.'
  return undefined
}

/**
 * **A row names what its cash turned into** — a holding and how much of it —
 * or, with `choice` undefined, stops naming one (M30 U2).
 *
 * Such a row is cash turning into a holding inside one account: a buy, or a
 * sale back into cash. It counts in neither came in, went out nor moved
 * (`heldCondition`), and the holding's quantity is the sum of its rows'
 * (`holdingQuantity`). Both or neither: a holding with no quantity would make
 * that sum `unchecked`, and a quantity with no holding is a count of nothing.
 */
export function setTransactionHolding(
  db: Database,
  transactionId: string,
  choice: TransactionHolding | undefined,
  _now: number,
): void {
  const problem = transactionHoldingProblem(db, transactionId, choice)
  if (problem !== undefined) throw new TransactionHoldingError(problem)
  updateRow(db, declared(db, 'transaction'), transactionId, {
    holding: choice?.holdingId ?? null,
    quantity: choice?.quantityMicro ?? null,
  })
}

/**
 * The holdings a row could name on the screen: those at the place that names
 * the row's account, never the account's own cash — and the one it names
 * already, wherever that is. Empty for a row whose account no place names,
 * which is how the panel knows to say nothing.
 */
export function holdingsForRow(db: Database, transactionId: string): readonly Holding[] {
  const row = findTransactionById(db, transactionId)
  if (row === undefined) return []
  const place = listHoldingPlaces(db, { includeArchived: true }).find((one) => one.accountId === row.accountId)
  const there = place === undefined ? [] : listHoldings(db, { placeId: place.id }).filter((one) => one.accountId === undefined)
  const named = row.holdingId === undefined ? undefined : findHolding(db, row.holdingId)
  return named === undefined || there.some((one) => one.id === named.id) ? there : [named, ...there]
}

/** What a holding's rows add up to, or why they cannot be added up. */
export type HoldingQuantity =
  | { readonly kind: 'VALUE'; readonly quantityMicro: number; readonly rows: number }
  | { readonly kind: 'UNCHECKED'; readonly reason: string }

/**
 * **A holding's quantity is the sum of its rows' quantities** (M30 U2) — the
 * `quantity` the holding format declares as a sum over `transaction.holding`,
 * folded by the engine rather than re-summed here, so a row that names the
 * holding and has no quantity makes it `unchecked` rather than smaller (D-224).
 * A holding no row names holds zero.
 */
export function holdingQuantity(db: Database, holdingId: string): HoldingQuantity {
  const declaration = declared(db, 'holding')
  const aggregate = declaration.aggregates.find((each) => each.name === 'quantity')
  if (aggregate === undefined) {
    throw new Error('The ledger’s holding declares no quantity to add up.')
  }
  const folded = foldAggregate(db, aggregate, holdingId, indexOf(allDeclared(db).map((each) => each)))
  if (folded.kind === 'UNCHECKED') return folded
  // The engine folds a decimal as a double; six places back is the integer stored.
  return { kind: 'VALUE', quantityMicro: Math.round(folded.value * 10 ** QUANTITY_SCALE), rows: folded.rows }
}
