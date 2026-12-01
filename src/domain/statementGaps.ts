import { addMonths, compareYearMonths, toYearMonthString, type YearMonth } from '@/core/time.ts'

/**
 * A month an account has no statement for, read off the rows: a month with no
 * transaction at all is a month nobody read its statement for (a file's own
 * period is not stored).
 *
 * - Inside an account's run: a month between its first and last with nothing in it.
 * - At the end, briefly: up to the document's newest month, when the account went
 *   quiet no more than `RECENT` months ago. Longer is a card put away.
 */
export interface AccountMonths {
  readonly accountId: string
  readonly name: string
  readonly last4: string | undefined
  /** Every month the account has a row in. Any order, repeats allowed. */
  readonly months: readonly YearMonth[]
}

export interface StatementGap {
  readonly accountId: string
  readonly name: string
  readonly last4: string | undefined
  readonly period: YearMonth
}

/** How long an account may be quiet at the end before it is a card put away. */
export const RECENT = 2

export function statementGaps(
  accounts: readonly AccountMonths[],
  newest: YearMonth | undefined,
): readonly StatementGap[] {
  const gaps: StatementGap[] = []
  for (const account of accounts) {
    const months = [...account.months].sort(compareYearMonths)
    const first = months[0]
    const last = months.at(-1)
    if (first === undefined || last === undefined) continue
    const has = new Set(months.map(toYearMonthString))

    let end = last
    if (newest !== undefined && compareYearMonths(newest, last) > 0) {
      if (compareYearMonths(addMonths(last, RECENT), newest) >= 0) end = newest
    }

    for (let at = addMonths(first, 1); compareYearMonths(at, end) <= 0; at = addMonths(at, 1)) {
      if (!has.has(toYearMonthString(at))) {
        gaps.push({ accountId: account.accountId, name: account.name, last4: account.last4, period: at })
      }
    }
  }
  return gaps.sort((a, b) => compareYearMonths(b.period, a.period) || a.name.localeCompare(b.name))
}
