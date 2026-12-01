/** Holdings: what is held at a place, kept, confirmed, archived and removed. Split from savingsRepository.ts by section (M67 U9). */

import type { Database } from 'sql.js'
import { toISODate, type LocalDate } from '@/core/time.ts'
import { type Holding, type HoldingKind, type HoldingProvenance, type ReturnBasis } from '@/domain/model/savings.ts'
import { inTransaction, query } from '../db/database.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, updateRow } from './formatRowRepository.ts'
import { depositsIn, HoldingInUseError, placeIdFor } from './holdingPlaceRepository.ts'
import { accountOfWhere, dateOrNull, decodeHoldings, returnColumns } from './savingsCodec.ts'

// --- Holdings ---------------------------------------------------------------

/**
 * What form the money takes — a `Holding` (D-175).
 *
 * The rate, the liquidity and the term used to be columns on the place, because
 * the place was the only record there was to put them on. They are here now, on
 * the thing that actually earns the return and the thing that actually is or is
 * not reachable, and `provenance` (D-176) joins them: how the balance is known.
 */
export interface NewHolding {
  readonly holdingPlaceId: string
  readonly name: string
  readonly kind: HoldingKind
  readonly provenance: HoldingProvenance
  readonly isLiquid: boolean
  readonly lastConfirmedAt?: LocalDate | undefined
  readonly expectedReturnBasisPoints?: number | undefined
  readonly expectedReturnBasis?: ReturnBasis | undefined
  readonly termEndDate?: LocalDate | undefined
  readonly feeBasisPoints?: number | undefined
  readonly note?: string | undefined
}

export type HoldingEdit = Partial<NewHolding>

export const HOLDING_SELECT = `SELECT id, holding_place AS holding_place_id, name, kind, provenance,
                               last_confirmed AS last_confirmed_at, is_liquid,
                               expected_return AS expected_return_bp, expected_return_basis,
                               term_end AS term_end_date, fee AS fee_bp, note, is_archived, account,
                               fund_type
                          FROM fmt_holding
                         WHERE 1 = 1`

/**
 * Reachable first, then locked, then by name — the map's two sections.
 *
 * **The funds are left out unless asked for** (M36 U12, D-389): a fund is a
 * holding, but its page, its fees and its deposit check are the Funds screen's,
 * so a list of the places' holdings never offers one. A total asks for them —
 * `includeFunds` — and counts each once, as its row.
 */
export function listHoldings(
  db: Database,
  options?: {
    readonly includeArchived?: boolean
    readonly placeId?: string | undefined
    readonly includeFunds?: boolean
  },
): readonly Holding[] {
  const clauses: string[] = []
  const params: (string | number)[] = []
  if (options?.includeArchived !== true) clauses.push('is_archived = 0')
  if (options?.includeFunds !== true) clauses.push('fund_type IS NULL')
  if (options?.placeId !== undefined) {
    // An account's own row holds its own cash, which is in no place (M36 U08).
    const accountId = accountOfWhere(options.placeId)
    clauses.push(accountId === undefined ? 'holding_place = ?' : 'holding_place IS NULL AND account = ?')
    params.push(accountId ?? options.placeId)
  }
  const where = clauses.length === 0 ? '' : ` AND ${clauses.join(' AND ')}`
  return decodeHoldings(
    query(db, `${HOLDING_SELECT}${where} ORDER BY is_liquid DESC, name`, params),
  )
}

export function findHolding(db: Database, id: string): Holding | undefined {
  return decodeHoldings(query(db, `${HOLDING_SELECT} AND id = ?`, [id]))[0]
}

export function createHolding(db: Database, input: NewHolding, _now: number): Holding {
  const [expectedReturn, expectedReturnBasis] = returnColumns(
    input.expectedReturnBasisPoints,
    input.expectedReturnBasis,
  )
  const [id = ''] = insertRows(db, declared(db, 'holding'), [
    {
      holding_place: placeIdFor(db, input.holdingPlaceId),
      name: input.name,
      kind: input.kind,
      provenance: input.provenance,
      last_confirmed: dateOrNull(input.lastConfirmedAt),
      is_liquid: input.isLiquid ? 1 : 0,
      expected_return: expectedReturn,
      expected_return_basis: expectedReturnBasis,
      term_end: dateOrNull(input.termEndDate),
      fee: input.feeBasisPoints ?? null,
      note: input.note ?? null,
      is_archived: 0,
    },
  ])

  const created = findHolding(db, id)
  if (created === undefined) throw new Error('holding did not survive insert')
  return created
}

/**
 * Change a holding. Fields left out are left alone; fields named and set to
 * `undefined` are cleared.
 *
 * The rate and its basis move **together**, always: a rate with no basis would
 * be a number with no provenance, and a basis with no rate would be a claim
 * about nothing. `returnColumns` is the one place that pairing is enforced.
 */
export function updateHolding(db: Database, id: string, edit: HoldingEdit, _now: number): void {
  const existing = findHolding(db, id)
  if (existing === undefined) return

  const pick = <K extends keyof HoldingEdit>(key: K, current: HoldingEdit[K]): HoldingEdit[K] =>
    key in edit ? edit[key] : current

  const [expectedReturn, expectedReturnBasis] = returnColumns(
    pick('expectedReturnBasisPoints', existing.expectedReturn?.basisPoints),
    pick('expectedReturnBasis', existing.expectedReturn?.basis),
  )
  // An account's own cash stays in no place while it is put back in its own row.
  const placeColumn =
    edit.holdingPlaceId === undefined || edit.holdingPlaceId === existing.holdingPlaceId
      ? {}
      : { holding_place: placeIdFor(db, edit.holdingPlaceId) }
  updateRow(db, declared(db, 'holding'), id, {
    ...placeColumn,
    name: edit.name ?? existing.name,
    kind: edit.kind ?? existing.kind,
    provenance: edit.provenance ?? existing.provenance,
    last_confirmed: dateOrNull(pick('lastConfirmedAt', existing.lastConfirmedAt)),
    is_liquid: (edit.isLiquid ?? existing.isLiquid) ? 1 : 0,
    expected_return: expectedReturn,
    expected_return_basis: expectedReturnBasis,
    term_end: dateOrNull(pick('termEndDate', existing.termEndDate)),
    fee: pick('feeBasisPoints', existing.feeBasisPoints) ?? null,
    note: pick('note', existing.note) ?? null,
  })
}

/**
 * Say the balance was checked today, and nothing else.
 *
 * Its own function rather than a field on the editor, because confirming a
 * figure is a thing the user *does* — on the money map, in one click — and
 * routing it through the form would make "I counted the envelope" cost a save
 * of every other field beside it (D-176).
 */
export function confirmHolding(db: Database, id: string, asOf: LocalDate, _now: number): void {
  updateRow(db, declared(db, 'holding'), id, { last_confirmed: toISODate(asOf) })
}

export function setHoldingArchived(
  db: Database,
  id: string,
  isArchived: boolean,
  _now: number,
): void {
  updateRow(db, declared(db, 'holding'), id, { is_archived: isArchived ? 1 : 0 })
}

/**
 * Remove one holding and unpick every goal default naming it: a goal's default
 * is only ever optional, and a link names a row that is there (D-275). A row of
 * any other format still naming the holding refuses the whole removal (D-263).
 */
export function removeHolding(db: Database, id: string, _now: number): void {
  inTransaction(db, () => {
    const goals = declared(db, 'saving_goal')
    for (const row of query(db, 'SELECT id FROM fmt_saving_goal WHERE default_holding = ?', [id])) {
      updateRow(db, goals, String(row['id']), { default_holding: null })
    }
    deleteRows(db, declared(db, 'holding'), [id], allDeclared(db).map((each) => each))
  })
}

/** Remove a holding, refusing while anything sits in it. `deleteHoldingPlace`'s rule. */
export function deleteHolding(db: Database, id: string, now: number): void {
  const holding = findHolding(db, id)
  if (holding === undefined) return

  const depositCount = depositsIn(db, [id])
  if (depositCount > 0) throw new HoldingInUseError(holding.name, depositCount)

  removeHolding(db, id, now)
}
