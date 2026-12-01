/** A place's account (M30 U1, D-354), and deleting a place with what it holds. Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { type Holding } from '@/domain/model/savings.ts'
import { inTransaction, query } from '../db/database.ts'
import { ensureOwnCash, findAccountById, isBarePlace, isUnusedHolding, ownCash, ownCashRow } from './accountRepository.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, updateRow } from './formatRowRepository.ts'
import { depositsIn, findHoldingPlace, HoldingPlaceInUseError, notAPlace, PlaceAccountError } from './holdingPlaceRepository.ts'
import { findHolding, HOLDING_SELECT, listHoldings, removeHolding } from './holdingRepository.ts'
import { accountOfWhere, decodeHoldings } from './savingsCodec.ts'

/**
 * Remove a place, refusing while anything sits in any of its holdings.
 *
 * `deleteCategory`'s shape, and for a sharper reason: a deposit whose holding
 * has gone is counted as **locked** by the domain, so a silent cascade would
 * move money out of the liquid total without saying anything — which is the one
 * number this feature exists to keep honest.
 *
 * An empty place takes its empty holdings with it. That is a cascade, and it is
 * allowed precisely because there is nothing in them: leaving a holding behind
 * whose place no longer exists would be leaving the state the money map has to
 * render as "somewhere this document does not have".
 */
export function deleteHoldingPlace(db: Database, id: string, now: number): void {
  const refused = notAPlace(db, id)
  if (refused !== undefined) throw new PlaceAccountError(refused)
  const place = findHoldingPlace(db, id)
  if (place === undefined) return

  const holdings = listHoldings(db, { placeId: id, includeArchived: true })
  const depositCount = depositsIn(db, holdings.map((holding) => holding.id))
  if (depositCount > 0) throw new HoldingPlaceInUseError(place.name, depositCount)

  inTransaction(db, () => {
    for (const holding of holdings) removeHolding(db, holding.id, now)
    deleteRows(db, declared(db, 'holding_place'), [id], allDeclared(db).map((each) => each))
  })
}

/** What linking a place did: the account it names now, and that account's own cash. */
export interface PlaceAccountLink {
  readonly placeId: string
  readonly accountId: string | undefined
  /** The holding that is the account's own cash; `undefined` once unlinked. */
  readonly cashHolding: Holding | undefined
  /** True when this call made the cash holding rather than reusing one. */
  readonly createdCash: boolean
}

/**
 * **A place names the account whose statements show its money** — or, with
 * `accountId` undefined, stops naming one (M30 U1, D-354).
 *
 * A place *links* to an account and is never merged with one
 * (2026-10-04): a deposit or the cash at home has no statements and stays a
 * place that names nothing. A card holds no money, so it cannot be named, and
 * an account is named by one place at most — the link is unique, and two
 * places over one account would be the same cash counted twice.
 *
 * **The account's own cash is a holding, made with the link.** `cashHoldingId`
 * picks a holding already in the place instead — the "Current account" a
 * goal's deposits already land in, which a second, empty `Cash` beside it would
 * only split. Re-linking the same account keeps the cash holding it has.
 * Unlinking clears the mark and keeps the holding: what was deposited there is
 * still there, and nothing is auto-deleted.
 *
 * Nothing here moves a figure: a new cash holding holds no deposit, and a
 * document that links nothing is a document this never ran on.
 */
export function setPlaceAccount(
  db: Database,
  placeId: string,
  accountId: string | undefined,
  now: number,
  options: { readonly cashHoldingId?: string | undefined } = {},
): PlaceAccountLink {
  const place = findHoldingPlace(db, placeId)
  if (place === undefined) throw new PlaceAccountError('That place no longer exists.')
  // An account's own row is its account's already, and is no place to re-point.
  if (accountOfWhere(placeId) !== undefined) {
    if (accountId === place.accountId) {
      return { placeId, accountId, cashHolding: accountId === undefined ? undefined : cashHoldingOf(db, accountId), createdCash: false }
    }
    throw new PlaceAccountError(notAPlace(db, placeId) ?? 'That is an account, not a place.')
  }
  const holdings = declared(db, 'holding')
  const inPlace = listHoldings(db, { placeId, includeArchived: true })

  // Unlinking clears the mark and keeps the holding where it is, with what is
  // in it (D-354): the place then holds money that is nobody's own cash. A bank
  // account or cash is given its own again, in no place (M36 U08).
  if (accountId === undefined) {
    inTransaction(db, () => {
      for (const held of inPlace) {
        if (held.accountId === undefined) continue
        updateRow(db, holdings, held.id, { account: null })
        ensureOwnCash(db, held.accountId)
      }
    })
    return { placeId, accountId: undefined, cashHolding: undefined, createdCash: false }
  }

  const problem = placeAccountProblem(db, placeId, accountId, options.cashHoldingId)
  if (problem !== undefined) throw new PlaceAccountError(problem)
  const picked =
    options.cashHoldingId === undefined
      ? undefined
      : inPlace.find((held) => held.id === options.cashHoldingId)
  const own = ownCash(db, accountId)

  let created = false
  const cashId = inTransaction(db, () => {
    // A holding picked to be the cash makes the account's own cash, if it had
    // one somewhere else, give way — the problem has already said it is bare.
    if (picked !== undefined) {
      if (own !== undefined && own.id !== picked.id) dropBareCash(db, own, now)
      if (picked.accountId !== accountId) updateRow(db, holdings, picked.id, { account: accountId })
      return picked.id
    }
    if (own !== undefined) {
      if (own.placeId === placeId) return own.id
      // The account's cash moves here, and the bare place an older build made
      // for it, if that is where it was, goes (M30 F2).
      const bare = own.placeId !== undefined && isBarePlace(db, own.placeId) ? own.placeId : undefined
      updateRow(db, holdings, own.id, { holding_place: placeId })
      if (bare !== undefined) deleteRows(db, declared(db, 'holding_place'), [bare], allDeclared(db).map((each) => each))
      return own.id
    }
    created = true
    const [id = ''] = insertRows(db, holdings, [ownCashRow(placeId, accountId)])
    return id
  })
  return { placeId, accountId, cashHolding: findHolding(db, cashId), createdCash: created }
}

/** An account's own cash that gives way to a holding picked instead: with the bare place it was in, if any. */
function dropBareCash(db: Database, cash: { readonly id: string; readonly placeId: string | undefined }, now: number): void {
  if (cash.placeId !== undefined && isBarePlace(db, cash.placeId)) {
    deleteHoldingPlace(db, cash.placeId, now)
    return
  }
  removeHolding(db, cash.id, now)
}

/**
 * Why this place cannot name this account, in a sentence — or `undefined` when
 * it can. The one judgement the screen, the tool's preview and the write share.
 */
export function placeAccountProblem(
  db: Database,
  placeId: string,
  accountId: string,
  cashHoldingId?: string | undefined,
): string | undefined {
  const place = findHoldingPlace(db, placeId)
  if (place === undefined) return 'That place no longer exists.'
  const account = findAccountById(db, accountId)
  if (account === undefined) return 'That account no longer exists.'
  if (account.kind === 'CREDIT_CARD') {
    return `${account.name} is a card, and a card holds no money of its own. A place names a bank account, cash, or an account with holdings.`
  }
  if (accountOfWhere(placeId) !== undefined && place.accountId !== accountId) return notAPlace(db, placeId)
  // **A place is not re-pointed from one account to another in one step** (M30 F2):
  // the account it names would silently lose its place and its cash, and its
  // holdings would be read as the new one's.
  if (place.accountId !== undefined && place.accountId !== accountId) {
    const was = findAccountById(db, place.accountId)
    return `${place.name} names ${was?.name ?? 'another account'}. Set it to name no account first, then name ${account.name}: naming ${account.name} here would take ${place.name} and its cash away from ${was?.name ?? 'that account'} without a word.`
  }
  // The account's own cash is somewhere already. In no place, or in the bare
  // place an older build made for it, it simply moves here; in a place with
  // anything else in it, that place is the account's.
  const own = ownCash(db, accountId)
  if (own?.placeId !== undefined && own.placeId !== placeId && !isBarePlace(db, own.placeId)) {
    const other = findHoldingPlace(db, own.placeId)
    return `${account.name} is already named by ${other?.name ?? 'another place'}. An account is named by one place, or its money would be counted twice.`
  }
  if (cashHoldingId !== undefined) {
    const held = findHolding(db, cashHoldingId)
    if (held === undefined || held.holdingPlaceId !== placeId) {
      return `The holding picked for ${account.name}'s cash is not in ${place.name}.`
    }
    if (held.accountId !== undefined && held.accountId !== accountId) {
      return `${held.name} is already another account's cash.`
    }
    // The account's own cash, wherever it is, would give way to the one picked
    // — only while nothing was ever put in it.
    if (own !== undefined && own.id !== held.id && own.placeId === undefined && !isUnusedHolding(db, own.id)) {
      return `${account.name}'s own cash already holds money. Leave the cash as it is, or move what is in it first.`
    }
  }
  return undefined
}


/** The holding that is this account's own cash — in no place for a bank account, in its place for one that holds things. */
export function cashHoldingOf(db: Database, accountId: string): Holding | undefined {
  return decodeHoldings(query(db, `${HOLDING_SELECT} AND account = ?`, [accountId]))[0]
}
