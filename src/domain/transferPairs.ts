/**
 * A transfer between two of your own accounts is one pair (D-356): the same
 * amount leaving one account and arriving at another within a few days — a
 * broker's line carries no reference. Only ever a suggestion the person
 * answers; the caller says which rows are eligible.
 */

import { daysBetween, type LocalDate } from '@/core/time.ts'

/**
 * How far apart the two ends may be, in days. A transfer made on a Thursday
 * reaches a broker on the Sunday; four covers that and a bank holiday's lag,
 * and no further — a wider window pairs the rent with somebody's repayment.
 */
const TRANSFER_WINDOW_DAYS = 4

export interface TransferRow {
  readonly id: string
  readonly accountId: string
  readonly date: LocalDate
  /** Signed, in minor units: negative left the account, positive arrived. */
  readonly amountMinor: number
  readonly currency: string
}

interface TransferMatch {
  readonly outId: string
  readonly inId: string
  /** Days between the two ends, never negative. */
  readonly daysApart: number
}

/**
 * Every pair the rows make, each row in one pair at most, closest in date
 * first; ties by date then id, so the same document always pairs the same.
 */
export function matchTransfers(rows: readonly TransferRow[]): readonly TransferMatch[] {
  const arriving = new Map<string, TransferRow[]>()
  for (const row of rows) {
    if (row.amountMinor <= 0) continue
    const key = keyOf(row.currency, row.amountMinor)
    const list = arriving.get(key)
    if (list === undefined) arriving.set(key, [row])
    else list.push(row)
  }

  const candidates: { out: TransferRow; in: TransferRow; daysApart: number }[] = []
  for (const out of rows) {
    if (out.amountMinor >= 0) continue
    for (const into of arriving.get(keyOf(out.currency, -out.amountMinor)) ?? []) {
      if (into.accountId === out.accountId) continue
      const daysApart = Math.abs(daysBetween(out.date, into.date))
      if (daysApart <= TRANSFER_WINDOW_DAYS) candidates.push({ out, in: into, daysApart })
    }
  }

  candidates.sort(
    (a, b) =>
      a.daysApart - b.daysApart ||
      daysBetween(b.out.date, a.out.date) ||
      a.out.id.localeCompare(b.out.id) ||
      a.in.id.localeCompare(b.in.id),
  )

  const used = new Set<string>()
  const matches: TransferMatch[] = []
  for (const candidate of candidates) {
    if (used.has(candidate.out.id) || used.has(candidate.in.id)) continue
    used.add(candidate.out.id)
    used.add(candidate.in.id)
    matches.push({ outId: candidate.out.id, inId: candidate.in.id, daysApart: candidate.daysApart })
  }
  return matches
}

function keyOf(currency: string, minor: number): string {
  return `${currency}|${String(minor)}`
}
