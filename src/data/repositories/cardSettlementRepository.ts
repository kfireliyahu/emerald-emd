/**
 * Card settlement links — the bank row that pays a card statement, and the person's answer
 * about it (migration 015, D-061).
 *
 * - Excluding writes both rows: an `EXCLUDED` link's bank row is `counted_on_card` — never the
 *   person's `is_excluded_from_stats` — and only `setSettlementDecision` writes the pair, in
 *   one transaction, since no SQL constraint spans two tables.
 * - A sync re-derives card, period and confidence, and never touches `userDecision` (D-009).
 */

import type { Database } from 'sql.js'

import { newId } from '@/core/id.ts'
import { abs, add, money, type Money } from '@/core/money.ts'
import { toYearMonthString, type YearMonth } from '@/core/time.ts'
import type { MatchConfidence, SettlementDecision, SettlementGroup } from '@/domain/model/banking.ts'
import { inTransaction, query } from '../db/database.ts'
import { allDeclared, declared } from '../packs/ledger/tables.ts'
import { deleteRows, insertRows, updateRow } from './formatRowRepository.ts'
import { readJsonSetting, writeSetting } from './settingsRepository.ts'
import { setCountedOnCard } from './transactionRepository.ts'

interface SettlementLink {
  readonly id: string
  readonly bankTransactionId: string
  readonly cardAccountId: string
  /** `YYYY-MM`, or nothing when no statement total agreed. */
  readonly billingPeriod: string | undefined
  readonly matchConfidence: MatchConfidence
  readonly userDecision: SettlementDecision
}

const SELECT = `SELECT id, bank_transaction AS bank_transaction_id, card_account AS card_account_id,
                       billing_period, match_confidence, user_decision
                  FROM fmt_card_settlement_link
                 WHERE 1 = 1`

export function listSettlementLinks(
  db: Database,
  options: { readonly cardAccountId?: string; readonly decision?: SettlementDecision } = {},
): readonly SettlementLink[] {
  return query(
    db,
    `${SELECT}
       AND (? IS NULL OR card_account = ?)
       AND (? IS NULL OR user_decision = ?)
     ORDER BY billing_period DESC, id`,
    [
      options.cardAccountId ?? null,
      options.cardAccountId ?? null,
      options.decision ?? null,
      options.decision ?? null,
    ],
  ).map(decode)
}

export function findSettlementForTransaction(
  db: Database,
  bankTransactionId: string,
): SettlementLink | undefined {
  return query(db, `${SELECT} AND bank_transaction = ?`, [bankTransactionId]).map(decode)[0]
}

/**
 * One card's charge for one period, with the corroboration the prompt shows: what the bank
 * charged, what that card's statement came to, and how many rows made it up.
 */
export interface SettlementSummary {
  readonly cardAccountId: string
  readonly cardAccountName: string
  readonly last4: string | undefined
  readonly billingPeriod: string | undefined
  readonly matchConfidence: MatchConfidence
  readonly decision: SettlementDecision
  readonly rows: readonly SettlementRow[]
  /** What the bank took. A magnitude. */
  readonly chargedTotal: Money
  /** What the card statement for `billingPeriod` came to, and out of how many rows. */
  readonly statementTotal: Money | undefined
  readonly statementRowCount: number
}

interface SettlementRow {
  readonly linkId: string
  readonly transactionId: string
  readonly date: string
  readonly amount: Money
  readonly descriptionRaw: string
}

/**
 * The settlements grouped as decided — one card, one month. A split charge reconciles as a
 * group or not at all, so the grouping is here, not in a screen.
 */
export function listSettlementSummaries(
  db: Database,
  options: { readonly decision?: SettlementDecision; readonly cardAccountId?: string } = {},
): readonly SettlementSummary[] {
  const rows = query(
    db,
    `SELECT l.id AS link_id, l.card_account AS card_account_id, l.billing_period, l.match_confidence,
            l.user_decision, a.name AS card_name, a.last4,
            t.id AS tx_id, t.transaction_date, t.amount_minor, t.amount_currency AS currency, t.merchant_raw
       FROM fmt_card_settlement_link l
       JOIN fmt_account a ON a.id = l.card_account
       JOIN fmt_transaction t ON t.id = l.bank_transaction
      WHERE 1 = 1
        AND (? IS NULL OR l.user_decision = ?)
        AND (? IS NULL OR l.card_account = ?)
      ORDER BY a.name, l.billing_period DESC, t.transaction_date`,
    [
      options.decision ?? null,
      options.decision ?? null,
      options.cardAccountId ?? null,
      options.cardAccountId ?? null,
    ],
  )

  const groups = new Map<string, SettlementSummary>()
  for (const row of rows) {
    const cardAccountId = String(row['card_account_id'])
    const billingPeriod = row['billing_period'] == null ? undefined : String(row['billing_period'])
    const key = `${cardAccountId}|${billingPeriod ?? ''}`
    const amount = money(Number(row['amount_minor']), String(row['currency']))

    const entry: SettlementRow = {
      linkId: String(row['link_id']),
      transactionId: String(row['tx_id']),
      date: String(row['transaction_date']),
      amount,
      descriptionRaw: String(row['merchant_raw']),
    }

    const existing = groups.get(key)
    if (existing !== undefined) {
      groups.set(key, {
        ...existing,
        rows: [...existing.rows, entry],
        chargedTotal: add(existing.chargedTotal, abs(amount)),
      })
      continue
    }

    const statement = statementTotalFor(db, cardAccountId, billingPeriod)
    groups.set(key, {
      cardAccountId,
      cardAccountName: String(row['card_name']),
      last4: row['last4'] == null ? undefined : String(row['last4']),
      billingPeriod,
      matchConfidence: String(row['match_confidence']) as MatchConfidence,
      decision: String(row['user_decision']) as SettlementDecision,
      rows: [entry],
      chargedTotal: abs(amount),
      statementTotal: statement?.total,
      statementRowCount: statement?.rowCount ?? 0,
    })
  }

  return [...groups.values()]
}

/** What that card's statement for that period came to, and out of how many rows. */
function statementTotalFor(
  db: Database,
  cardAccountId: string,
  billingPeriod: string | undefined,
): { readonly total: Money; readonly rowCount: number } | undefined {
  if (billingPeriod === undefined) return undefined

  const row = query(
    db,
    `SELECT SUM(amount_minor) AS total, COUNT(*) AS n, amount_currency AS currency
       FROM fmt_transaction
      WHERE account = ? AND billing_period = ?
      GROUP BY amount_currency`,
    [cardAccountId, billingPeriod],
  )[0]
  if (row === undefined) return undefined

  return {
    total: abs(money(Number(row['total']), String(row['currency']))),
    rowCount: Number(row['n'] ?? 0),
  }
}

/**
 * One settlement group's rows to write. A group may hold several bank rows (a split charge), so
 * each gets its own link carrying the group's period and confidence.
 */
export interface SettlementLinkInput {
  readonly bankTransactionId: string
  readonly cardAccountId: string
  readonly billingPeriod: YearMonth | undefined
  readonly matchConfidence: MatchConfidence
  /** The remembered per-card answer, applied to a link the app is creating. */
  readonly decision: SettlementDecision
}

/** A plan's settlement groups as link inputs; rows whose transaction is not in the ledger are dropped. */
export function linkInputsFor(
  groups: readonly SettlementGroup[],
  transactionIdForRow: (ref: string) => string | undefined,
): readonly SettlementLinkInput[] {
  const inputs: SettlementLinkInput[] = []
  for (const group of groups) {
    for (const row of group.rows) {
      const bankTransactionId = transactionIdForRow(row.ref)
      if (bankTransactionId === undefined) continue
      inputs.push({
        bankTransactionId,
        cardAccountId: group.cardAccountId,
        billingPeriod: group.billingPeriod,
        matchConfidence: group.confidence,
        decision: group.decision,
      })
    }
  }
  return inputs
}

export interface SyncResult {
  readonly created: number
  /** Links whose card, period or confidence changed because the ledger did. */
  readonly updated: number
  /** Links whose `userDecision` was left alone. Always all of the answered ones. */
  readonly answersKept: number
  /**
   * Links whose row stopped being a settlement, dropped. Zero unless the caller named the rows
   * it scanned — a link cannot go stale against a reading that never looked at it.
   */
  readonly dropped: number
}

/**
 * Reconcile the stored links with a fresh reading, so import order does not matter: a `MEDIUM`
 * match becomes `HIGH` when the card statement lands. `userDecision` is never written here;
 * only `setSettlementDecision` changes an answer.
 */
export function syncSettlementLinks(
  db: Database,
  inputs: readonly SettlementLinkInput[],
  _now: number,
  scope?: { readonly scannedBankTransactionIds: readonly string[] },
): SyncResult {
  let created = 0
  let updated = 0
  let answersKept = 0
  let dropped = 0

  inTransaction(db, () => {
    const links = declared(db, 'card_settlement_link')
    for (const input of inputs) {
      const existing = findSettlementForTransaction(db, input.bankTransactionId)
      const period = input.billingPeriod === undefined ? null : toYearMonthString(input.billingPeriod)

      if (existing === undefined) {
        insertRows(
          db,
          links,
          [
            {
              bank_transaction: input.bankTransactionId,
              card_account: input.cardAccountId,
              billing_period: period,
              match_confidence: input.matchConfidence,
              user_decision: input.decision,
            },
          ],
          [newId()],
        )
        created += 1
        // A link created carrying the remembered answer still has to make the
        // ledger agree with it, or an auto-excluded settlement counts as
        // spending until someone opens the screen.
        if (input.decision === 'EXCLUDED') setCountedOnCard(db, input.bankTransactionId, true)
        continue
      }

      if (existing.userDecision !== 'PENDING') answersKept += 1

      const unchanged =
        existing.cardAccountId === input.cardAccountId &&
        (existing.billingPeriod ?? null) === period &&
        existing.matchConfidence === input.matchConfidence
      if (unchanged) continue

      updateRow(db, links, existing.id, {
        card_account: input.cardAccountId,
        billing_period: period,
        match_confidence: input.matchConfidence,
      })
      updated += 1
    }

    // A row no longer a settlement loses its link — only among rows this scan read, since one
    // outside the window was not considered. A stale link would hide a row from every total.
    const kept = new Set(inputs.map((input) => input.bankTransactionId))
    for (const id of scope?.scannedBankTransactionIds ?? []) {
      if (kept.has(id)) continue
      const existing = findSettlementForTransaction(db, id)
      if (existing === undefined) continue

    // The settlement's answer (`counted_on_card`) goes with it; the person's never does.
      setCountedOnCard(db, id, false)
      deleteRows(db, links, [existing.id], allDeclared(db).map((each) => each))
      dropped += 1
    }
  })

  return { created, updated, answersKept, dropped }
}

/**
 * Answer the prompt for one settlement — the only writer of a decision. Excluding sets
 * `counted_on_card` and keeping clears it, in the link's transaction. The link survives either
 * answer, so the row still drills through to the statement. `PENDING` un-excludes.
 */
export function setSettlementDecision(
  db: Database,
  linkId: string,
  decision: SettlementDecision,
  now: number,
): void {
  inTransaction(db, () => applyDecision(db, linkId, decision, now))
}

/**
 * Answer every unanswered settlement of one card — the prompt's group buttons — in one
 * transaction: `inTransaction` issues a real `BEGIN`, which SQLite will not nest.
 */
export function decideAllForCard(
  db: Database,
  cardAccountId: string,
  decision: SettlementDecision,
  now: number,
): number {
  return decide(db, listSettlementLinks(db, { cardAccountId, decision: 'PENDING' }), decision, now)
}

/**
 * Answer every settlement of one card, answered or not — the account screen's per-card control,
 * which is the answer, where the prompt must not overwrite one given elsewhere. `PENDING` puts
 * them back in the prompt.
 */
export function decideForCard(
  db: Database,
  cardAccountId: string,
  decision: SettlementDecision,
  now: number,
): number {
  return decide(db, listSettlementLinks(db, { cardAccountId }), decision, now)
}

function decide(
  db: Database,
  links: readonly SettlementLink[],
  decision: SettlementDecision,
  now: number,
): number {
  inTransaction(db, () => {
    for (const link of links) applyDecision(db, link.id, decision, now)
  })
  return links.length
}

/** The two writes docs/04's invariant binds together. Always inside a transaction. */
function applyDecision(
  db: Database,
  linkId: string,
  decision: SettlementDecision,
  _now: number,
): void {
  const link = query(db, `${SELECT} AND id = ?`, [linkId]).map(decode)[0]
  if (link === undefined) return

  updateRow(db, declared(db, 'card_settlement_link'), linkId, { user_decision: decision })
  setCountedOnCard(db, link.bankTransactionId, decision === 'EXCLUDED')
}

function decode(row: Record<string, unknown>): SettlementLink {
  return {
    id: String(row['id']),
    bankTransactionId: String(row['bank_transaction_id']),
    cardAccountId: String(row['card_account_id']),
    billingPeriod: row['billing_period'] == null ? undefined : String(row['billing_period']),
    matchConfidence: String(row['match_confidence']) as MatchConfidence,
    userDecision: String(row['user_decision']) as SettlementDecision,
  }
}

/** Where "count the charge as spending" lives: bank row ids, as a map to true. */
const COUNTED_CHARGES_KEY = 'settlements.counted_charges'

/** The bank rows somebody said to count as spending although no card statement matches them. */
export function countedCardCharges(db: Database): ReadonlySet<string> {
  const stored = readJsonSetting(db, COUNTED_CHARGES_KEY) ?? {}
  return new Set(Object.entries(stored).filter(([, value]) => value === true).map(([id]) => id))
}

/**
 * A card charge in the bank for a card with no statement here, counted as the spending it
 * stands for: stores the answer, moves no figure, stops the question. A statement read later
 * still makes it a settlement. `counted: false` takes it back.
 */
export function countCardCharges(
  db: Database,
  bankTransactionIds: readonly string[],
  counted: boolean,
  now: number,
): void {
  const stored = { ...(readJsonSetting(db, COUNTED_CHARGES_KEY) ?? {}) }
  for (const id of bankTransactionIds) {
    if (counted) stored[id] = true
    else delete stored[id]
  }
  writeSetting(db, COUNTED_CHARGES_KEY, JSON.stringify(stored), now)
}
