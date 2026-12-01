/** Holding places: listed, found, made, edited and archived, and the account row each one is (M36 U08). Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { type HoldingPlace, type HoldingPlaceKind } from '@/domain/model/savings.ts'
import { inTransaction, query } from '../db/database.ts'
import { findAccountById, ownCashRow, placeKindOf, type AccountKind } from './accountRepository.ts'
import { declared } from '../packs/ledger/tables.ts'
import { insertRows, updateRow } from './formatRowRepository.ts'
import { accountOfWhere, accountWhereId, decodePlaces } from './savingsCodec.ts'

// --- Holding places ---------------------------------------------------------

export interface NewHoldingPlace {
  readonly name: string
  readonly kind: HoldingPlaceKind
  readonly institution?: string | undefined
  readonly note?: string | undefined
}

export type HoldingPlaceEdit = Partial<NewHoldingPlace>

/**
 * **A place is an account's because the account's own cash is in it** (M36
 * U08): the holding names the account, so the place needs no link of its own.
 */
const PLACE_SELECT = `SELECT id, name, kind, institution, note, is_archived,
                             (SELECT h.account FROM fmt_holding h
                               WHERE h.holding_place = fmt_holding_place.id AND h.account IS NOT NULL
                               ORDER BY h.id LIMIT 1) AS account
                        FROM fmt_holding_place
                       WHERE 1 = 1`

/** Each account whose own cash is in no place, as the row that stands for it. */
function accountRows(db: Database, options: { readonly includeArchived?: boolean; readonly accountId?: string }): readonly HoldingPlace[] {
  const clauses = ['h.holding_place IS NULL']
  const params: string[] = []
  if (options.includeArchived !== true) clauses.push('a.is_archived = 0')
  if (options.accountId !== undefined) {
    clauses.push('a.id = ?')
    params.push(options.accountId)
  }
  return query(
    db,
    `SELECT a.id, a.name, a.kind, a.is_archived
       FROM fmt_holding h JOIN fmt_account a ON a.id = h.account
      WHERE ${clauses.join(' AND ')}`,
    params,
  ).map((row) => ({
    id: accountWhereId(String(row['id'])),
    name: String(row['name']),
    kind: placeKindOf(String(row['kind']) as AccountKind),
    institution: undefined,
    note: undefined,
    isArchived: Number(row['is_archived'] ?? 0) === 1,
    accountId: String(row['id']),
  }))
}

/** The sentence a write that changes a place says to an account's own row. */
export function notAPlace(db: Database, placeId: string): string | undefined {
  const accountId = accountOfWhere(placeId)
  if (accountId === undefined) return undefined
  const name = findAccountById(db, accountId)?.name ?? 'That account'
  return `${name} is an account, not a place: its own cash is in no place. Change the account itself on the Accounts screen.`
}

/**
 * **A real place for an account's own row** — made when something other than
 * its cash is put there, a deposit at the bank say: a place named as the
 * account, with the account's cash moved into it, so the account is still one
 * row and its holdings are in it (M36 U08). An account with holdings no
 * statement has been read for yet has no row of its own; the same id names
 * it, and its place is made the same way (M36 U11). A place id is itself.
 */
export function placeIdFor(db: Database, placeId: string): string {
  const accountId = accountOfWhere(placeId)
  if (accountId === undefined) return placeId
  const account = findAccountById(db, accountId)
  if (account === undefined) throw new PlaceAccountError('That account no longer exists.')
  return inTransaction(db, () => {
    const [id = ''] = insertRows(db, declared(db, 'holding_place'), [
      {
        name: account.name,
        kind: placeKindOf(account.kind),
        institution: null,
        note: null,
        is_archived: 0,
      },
    ])
    db.run('UPDATE fmt_holding SET holding_place = ? WHERE account = ? AND holding_place IS NULL', [id, accountId])
    // An account with holdings keeps no cash in no place (`ensureOwnCash`), so
    // its first holding by hand gives it its cash here, as a statement would:
    // that is what makes this place the account's row and not one by hand (M36 U11).
    if (db.getRowsModified() === 0) insertRows(db, declared(db, 'holding'), [ownCashRow(id, accountId)])
    return id
  })
}

/**
 * The places, by name.
 *
 * It used to be liquid first and then locked, because that was the "where is my
 * money" view's two sections. Liquidity belongs to a holding now (D-175), so a
 * place cannot be sorted by it — the sections are assembled from the holdings
 * underneath, by `placeBalances`.
 */
export function listHoldingPlaces(
  db: Database,
  options?: { readonly includeArchived?: boolean },
): readonly HoldingPlace[] {
  const where = options?.includeArchived === true ? '' : ' AND is_archived = 0'
  const places = decodePlaces(query(db, `${PLACE_SELECT}${where} ORDER BY name`))
  const accounts = accountRows(db, { includeArchived: options?.includeArchived === true })
  if (accounts.length === 0) return places
  // By name, as SQL ordered the places: an account's own row among them.
  return [...places, ...accounts].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

export function findHoldingPlace(db: Database, id: string): HoldingPlace | undefined {
  const accountId = accountOfWhere(id)
  if (accountId !== undefined) return accountRows(db, { includeArchived: true, accountId })[0]
  return decodePlaces(query(db, `${PLACE_SELECT} AND id = ?`, [id]))[0]
}

export function createHoldingPlace(
  db: Database,
  input: NewHoldingPlace,
  _now: number,
): HoldingPlace {
  const [id = ''] = insertRows(db, declared(db, 'holding_place'), [
    {
      name: input.name,
      kind: input.kind,
      institution: input.institution ?? null,
      note: input.note ?? null,
      is_archived: 0,
    },
  ])

  const created = findHoldingPlace(db, id)
  if (created === undefined) throw new Error('holding place did not survive insert')
  return created
}

/**
 * Change a place. Fields left out are left alone; fields named and set to
 * `undefined` are cleared.
 */
export function updateHoldingPlace(
  db: Database,
  id: string,
  edit: HoldingPlaceEdit,
  _now: number,
): void {
  const refused = notAPlace(db, id)
  if (refused !== undefined) throw new PlaceAccountError(refused)
  const existing = findHoldingPlace(db, id)
  if (existing === undefined) return

  const pick = <K extends keyof HoldingPlaceEdit>(
    key: K,
    current: HoldingPlaceEdit[K],
  ): HoldingPlaceEdit[K] => (key in edit ? edit[key] : current)

  updateRow(db, declared(db, 'holding_place'), id, {
    name: edit.name ?? existing.name,
    kind: edit.kind ?? existing.kind,
    institution: pick('institution', existing.institution) ?? null,
    note: pick('note', existing.note) ?? null,
  })
}

export function setHoldingPlaceArchived(
  db: Database,
  id: string,
  isArchived: boolean,
  _now: number,
): void {
  const refused = notAPlace(db, id)
  if (refused !== undefined) throw new PlaceAccountError(refused)
  updateRow(db, declared(db, 'holding_place'), id, { is_archived: isArchived ? 1 : 0 })
}

export class HoldingPlaceInUseError extends Error {
  constructor(
    readonly placeName: string,
    readonly depositCount: number,
  ) {
    super(
      `${placeName} still holds ${depositCount} deposit${depositCount === 1 ? '' : 's'}. Archive it instead, or move those deposits somewhere else first.`,
    )
    this.name = 'HoldingPlaceInUseError'
  }
}

export class HoldingInUseError extends Error {
  constructor(
    readonly holdingName: string,
    readonly depositCount: number,
  ) {
    super(
      `${holdingName} still holds ${depositCount} deposit${depositCount === 1 ? '' : 's'}. Archive it instead, or move those deposits somewhere else first.`,
    )
    this.name = 'HoldingInUseError'
  }
}

/**
 * How many live deposits sit in these holdings. The one query both refusals ask.
 */
export function depositsIn(db: Database, holdingIds: readonly string[]): number {
  if (holdingIds.length === 0) return 0
  const marks = holdingIds.map(() => '?').join(', ')
  const rows = query(
    db,
    `SELECT COUNT(*) AS n FROM fmt_saving_deposit WHERE holding IN (${marks})`,
    [...holdingIds],
  )
  return Number(rows[0]?.['n'] ?? 0)
}

// --- A place's account (M30 U1, D-354) ---------------------------------------

export class PlaceAccountError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlaceAccountError'
  }
}
