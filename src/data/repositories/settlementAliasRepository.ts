/**
 * Which merchant pays which card, as the person said (D-069) — for a bank's card charge in no
 * keyword list, or naming no card and matching no total. `readSettlementPlan` reads it, so one
 * answer fixes the ledger, the queue and every future import (D-060, D-062). One
 * `app_setting` key keyed on the normalized merchant (D-047), not a table; it points at an
 * account, and a deleted card simply stops matching.
 */

import type { Database } from 'sql.js'

import { readJsonSetting, writeSetting } from './settingsRepository.ts'

const ALIAS_KEY = 'settlement.aliases'

interface SettlementAlias {
  readonly merchantNormalized: string
  readonly cardAccountId: string
  /** When the user said so. Shown so an old answer is distinguishable from today's. */
  readonly at: number
}

function read(db: Database): Map<string, SettlementAlias> {
  const stored = readJsonSetting(db, ALIAS_KEY)
  const merchants = (stored as { merchants?: unknown } | undefined)?.merchants
  if (typeof merchants !== 'object' || merchants === null) return new Map()

  const found = new Map<string, SettlementAlias>()
  for (const [merchantNormalized, value] of Object.entries(merchants)) {
    // Defensive, as every decoder here is: a `.emd` file is a real
    // SQLite database the user can open in any tool, and a mangled entry reads
    // as no alias rather than throwing on the ledger's first render.
    if (typeof value !== 'object' || value === null) continue
    const { card, at } = value as { card?: unknown; at?: unknown }
    if (typeof card !== 'string' || card === '') continue
    found.set(merchantNormalized, {
      merchantNormalized,
      cardAccountId: card,
      at: typeof at === 'number' ? at : 0,
    })
  }
  return found
}

/** The shape `planBankImport` takes: merchant → card account id. */
export function settlementAliasMap(db: Database): ReadonlyMap<string, string> {
  return new Map([...read(db).values()].map((alias) => [alias.merchantNormalized, alias.cardAccountId]))
}

export function findSettlementAlias(
  db: Database,
  merchantNormalized: string,
): SettlementAlias | undefined {
  return read(db).get(merchantNormalized)
}

/**
 * Say that this merchant's rows pay this card.
 *
 * Re-stating it with a different card replaces the answer rather than adding a
 * second: a merchant pays one card, and two answers about one merchant would be
 * a coin toss at read time.
 */
export function setSettlementAlias(
  db: Database,
  merchantNormalized: string,
  cardAccountId: string,
  now: number,
): void {
  const merchants = Object.fromEntries(
    [...read(db).values()].map((alias) => [
      alias.merchantNormalized,
      { card: alias.cardAccountId, at: alias.at },
    ]),
  )
  merchants[merchantNormalized] = { card: cardAccountId, at: now }
  writeSetting(db, ALIAS_KEY, JSON.stringify({ merchants }), now)
}

/**
 * Take it back.
 *
 * The rows revert to whatever the app makes of them on its own, and any link
 * the alias produced is dropped by the next rescan — which runs after every
 * commit and is what the screens read (D-062). Nothing about the transactions
 * themselves is rewritten, because nothing about them was ever changed: a
 * settlement is derived, and only the user's answer about *counting* it is
 * stored (D-060).
 */
export function clearSettlementAlias(
  db: Database,
  merchantNormalized: string,
  now: number,
): void {
  const remaining = [...read(db).values()].filter(
    (alias) => alias.merchantNormalized !== merchantNormalized,
  )
  writeSetting(
    db,
    ALIAS_KEY,
    JSON.stringify({
      merchants: Object.fromEntries(
        remaining.map((alias) => [alias.merchantNormalized, { card: alias.cardAccountId, at: alias.at }]),
      ),
    }),
    now,
  )
}
