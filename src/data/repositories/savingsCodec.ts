/** The savings tables' rows decoded, the columns written back, and how a place names its account row. Split from savingsRepository.ts by section (M67 U9). */

import { money } from '@/core/money.ts'
import { parseISODate, toISODate, type LocalDate } from '@/core/time.ts'
import { FUND_TYPES, type FundType } from '@/domain/model/funds.ts'
import { DEPOSIT_SOURCE_KINDS, HOLDING_KINDS, HOLDING_PLACE_KINDS, HOLDING_PROVENANCES, RETURN_BASES, SAVING_GOAL_KINDS, type DepositSourceKind, type Holding, type HoldingKind, type HoldingPlace, type HoldingPlaceKind, type HoldingProvenance, type ReturnBasis, type SavingDeposit, type SavingGoal, type SavingGoalKind } from '@/domain/model/savings.ts'
import { textOf as text } from './cells.ts'
import type { NewSavingGoal } from './goalRepository.ts'

// --- An account's own row (M36 U08) -------------------------------------------

const ACCOUNT_WHERE = 'account:'

/**
 * **Where an account's own cash is, when it is in no place** (M36 U08). A bank
 * account's own cash names its account and sits in no place, so the money map,
 * a goal's *Where is the money?* and every list that groups by place group it
 * under the account instead: a row that reads as a place — the account's name,
 * `CHECKING` or `CASH`, `accountId` set — under this id. It is not a row of
 * `holding_place`, and the writes that change a place refuse it.
 */
export function accountWhereId(accountId: string): string {
  return `${ACCOUNT_WHERE}${accountId}`
}

/** The account an account's own row stands for, or `undefined` for a place. */
export function accountOfWhere(placeId: string): string | undefined {
  return placeId.startsWith(ACCOUNT_WHERE) ? placeId.slice(ACCOUNT_WHERE.length) : undefined
}

// --- Encoding and decoding --------------------------------------------------

/**
 * A rate and its basis, written as a pair or not at all.
 *
 * The one place the pairing is enforced. A rate with no basis could not be
 * rendered honestly — the screen would have to guess whether to say "as agreed"
 * or "an assumption" — and a basis with no rate is a claim about nothing.
 */
export function returnColumns(
  basisPoints: number | undefined,
  basis: ReturnBasis | undefined,
): readonly [number | null, string | null] {
  if (basisPoints === undefined) return [null, null]
  return [basisPoints, basis ?? 'ASSUMED']
}

/** A goal's optional cells as the declaration names them. */
export function goalColumns(
  goal: Pick<NewSavingGoal, 'targetAmount' | 'targetDate' | 'defaultHoldingId' | 'note'>,
): Record<string, string | number | null> {
  return {
    target_minor: goal.targetAmount?.minor ?? null,
    target_currency: goal.targetAmount?.currency ?? null,
    target_date: dateOrNull(goal.targetDate),
    default_holding: goal.defaultHoldingId ?? null,
    note: goal.note ?? null,
  }
}

export function dateOrNull(date: LocalDate | undefined): string | null {
  return date === undefined ? null : toISODate(date)
}

const VALID_PLACE_KINDS: ReadonlySet<string> = new Set<string>(HOLDING_PLACE_KINDS)
const VALID_HOLDING_KINDS: ReadonlySet<string> = new Set<string>(HOLDING_KINDS)
const VALID_FUND_TYPES: ReadonlySet<string> = new Set<string>(FUND_TYPES)

/** A holding's fund type, when it is a fund this build knows (D-389). */
function fundTypeOf(value: unknown): FundType | undefined {
  return value != null && VALID_FUND_TYPES.has(String(value)) ? (String(value) as FundType) : undefined
}
const VALID_PROVENANCES: ReadonlySet<string> = new Set<string>(HOLDING_PROVENANCES)
const VALID_GOAL_KINDS: ReadonlySet<string> = new Set<string>(SAVING_GOAL_KINDS)
const VALID_SOURCE_KINDS: ReadonlySet<string> = new Set<string>(DEPOSIT_SOURCE_KINDS)
const VALID_RETURN_BASES: ReadonlySet<string> = new Set<string>(RETURN_BASES)

/**
 * Defensive, as everywhere else here: a `.emd` file is a real SQLite
 * database the user can open in any tool. A place of a kind this build has not
 * heard of is skipped rather than thrown — but note what that costs, and why it
 * is still right: its deposits then name a place the document does not have, and
 * the domain counts those as **locked**, which understates what is reachable
 * rather than overstating it.
 */
export function decodePlaces(rows: readonly Record<string, unknown>[]): readonly HoldingPlace[] {
  const places: HoldingPlace[] = []
  for (const row of rows) {
    const kind = String(row['kind'])
    if (!VALID_PLACE_KINDS.has(kind)) continue

    places.push({
      id: String(row['id']),
      name: String(row['name']),
      kind: kind as HoldingPlaceKind,
      institution: text(row['institution']),
      note: text(row['note']),
      isArchived: Number(row['is_archived'] ?? 0) === 1,
      accountId: text(row['account']),
    })
  }
  return places
}

/**
 * A holding of an unrecognized kind or provenance is skipped, on the same terms
 * as a place: its deposits then name a holding this document does not have, and
 * the domain counts those as **locked**, which understates what is reachable
 * rather than overstating it.
 */
export function decodeHoldings(rows: readonly Record<string, unknown>[]): readonly Holding[] {
  const holdings: Holding[] = []
  for (const row of rows) {
    const kind = String(row['kind'])
    if (!VALID_HOLDING_KINDS.has(kind)) continue
    const provenance = String(row['provenance'])
    if (!VALID_PROVENANCES.has(provenance)) continue

    const basisPoints = integer(row['expected_return_bp'])
    const basis = text(row['expected_return_basis'])

    holdings.push({
      id: String(row['id']),
      // An account's own cash in no place is in its account's own row (M36 U08).
      holdingPlaceId:
        text(row['holding_place_id']) ?? (text(row['account']) === undefined ? '' : accountWhereId(String(row['account']))),
      name: String(row['name']),
      kind: kind as HoldingKind,
      provenance: provenance as HoldingProvenance,
      lastConfirmedAt: date(row['last_confirmed_at']),
      isLiquid: Number(row['is_liquid'] ?? 0) === 1,
      expectedReturn:
        basisPoints === undefined
          ? undefined
          : {
              basisPoints,
              // A rate whose basis the file does not state is read as an
              // assumption. The other way round would put words in a bank's
              // mouth, and this is the direction that only ever understates the
              // app's confidence.
              basis:
                basis !== undefined && VALID_RETURN_BASES.has(basis)
                  ? (basis as ReturnBasis)
                  : 'ASSUMED',
            },
      termEndDate: date(row['term_end_date']),
      feeBasisPoints: integer(row['fee_bp']),
      note: text(row['note']),
      isArchived: Number(row['is_archived'] ?? 0) === 1,
      accountId: text(row['account']),
      ...(fundTypeOf(row['fund_type']) === undefined ? {} : { fundType: fundTypeOf(row['fund_type']) }),
    })
  }
  return holdings
}

export function decodeGoals(rows: readonly Record<string, unknown>[]): readonly SavingGoal[] {
  const goals: SavingGoal[] = []
  for (const row of rows) {
    const kind = String(row['kind'])
    if (!VALID_GOAL_KINDS.has(kind)) continue

    const targetMinor = integer(row['target_amount_minor'])
    const targetCurrency = text(row['target_currency'])

    goals.push({
      id: String(row['id']),
      name: String(row['name']),
      kind: kind as SavingGoalKind,
      targetAmount:
        targetMinor === undefined || targetCurrency === undefined
          ? undefined
          : money(targetMinor, targetCurrency),
      targetDate: date(row['target_date']),
      defaultHoldingId: text(row['default_holding_id']),
      isClosed: Number(row['is_closed'] ?? 0) === 1,
      priority: Number(row['priority'] ?? 0),
      note: text(row['note']),
    })
  }
  return goals
}

/**
 * A deposit with no readable date is skipped: the date is what every ordering,
 * every window and the contribution rate are built on.
 *
 * Its amount is **not** skipped for being odd — a negative one is a withdrawal
 * and that is the whole design.
 */
export function decodeDeposits(rows: readonly Record<string, unknown>[]): readonly SavingDeposit[] {
  const deposits: SavingDeposit[] = []
  for (const row of rows) {
    const when = date(row['date'])
    if (when === undefined) continue

    const sourceKind = String(row['source_kind'])

    deposits.push({
      id: String(row['id']),
      goalId: String(row['goal_id']),
      date: when,
      amount: money(Number(row['amount_minor'] ?? 0), String(row['currency'])),
      holdingId: String(row['holding_id']),
      sourceKind: VALID_SOURCE_KINDS.has(sourceKind)
        ? (sourceKind as DepositSourceKind)
        : 'MANUAL',
      sourceRefId: text(row['source_ref_id']),
      transferGroupKey: text(row['transfer_group_key']),
      note: text(row['note']),
    })
  }
  return deposits
}


function integer(value: unknown): number | undefined {
  return value == null ? undefined : Number(value)
}

function date(value: unknown): LocalDate | undefined {
  return value == null ? undefined : parseISODate(String(value))
}
