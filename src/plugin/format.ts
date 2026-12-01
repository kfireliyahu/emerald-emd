/**
 * The app's own shapes as text a conversation reads: prose and markdown tables
 * rather than JSON, since the model does the reasoning.
 *
 * **Nothing here prettifies a user's string** — no bidi marks, no trimming, no
 * case change: the name a model reads here is the name it hands back to
 * `assign_category`, and a cosmetic round trip would silently match nothing
 * (D-094). The app's `Bidi` component is a DOM concern, not this layer's.
 */

import { instantDay } from '@/core/instant.ts'
import { formatMoney, type Money } from '@/core/money.ts'
import { formatPercent } from '@/core/percent.ts'
import { groupThousands, plural as countedNoun } from '@/core/text.ts'
import { toISODate, toYearMonthString, type LocalDate, type YearMonth } from '@/core/time.ts'

export function money(amount: Money | undefined): string {
  return amount === undefined ? '—' : formatMoney(amount)
}

export function date(value: LocalDate | undefined): string {
  return value === undefined ? '—' : toISODate(value)
}

/** A stored instant as the day it fell on. `last_used_at`, `at`, `committed_at`. */
export function instant(value: number | undefined): string {
  return value === undefined ? '—' : instantDay(value)
}

export function period(value: YearMonth): string {
  return toYearMonthString(value)
}

export function percent(basisPoints: number | undefined): string {
  return formatPercent(basisPoints)
}

/** `1,204`. Counts are not money, but they are still easier to read grouped. */
export function count(value: number): string {
  return groupThousands(String(value))
}

/** A count with its noun, agreeing in number. */
export function plural(value: number, noun: string, many?: string): string {
  return countedNoun(value, noun, many, count)
}

/** The verb that has to agree with a `plural` count — `has`/`have`, `is`/`are`. */
export function verb(value: number, singular: string, many: string): string {
  return value === 1 ? singular : many
}

/**
 * One cell of a markdown table: a pipe would end the column and a newline the
 * row, so both are neutralized — the only transforms in this file.
 */
function cell(value: string): string {
  // `'\\|'`, not `'\|'`: in a string literal `'\|'` is an unknown escape for `'|'`
  // and would replace a pipe with itself.
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

export function table(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const head = `| ${headers.join(' | ')} |`
  const rule = `| ${headers.map(() => '---').join(' | ')} |`
  const body = rows.map((row) => `| ${row.map(cell).join(' | ')} |`)
  return [head, rule, ...body].join('\n')
}

/**
 * What a capped list must say about itself, so "the largest charge" never
 * quietly becomes "the largest of the fifty shown". The total comes from an
 * uncapped count. **The noun is singular**, and this agrees it with the count.
 */
export function capNote(shown: number, total: number, noun: string, max: number, many?: string): string {
  if (shown >= total) return `${plural(total, noun, many)}.`
  return (
    `Showing ${count(shown)} of ${plural(total, noun, many)}. ` +
    `Narrow the filter, or raise \`limit\` (maximum ${count(max)}).`
  )
}

/** A heading with a blank line under it, so sections stay legible in a chat. */
export function section(title: string, body: string): string {
  return `## ${title}\n\n${body}`
}

export function paragraphs(...parts: readonly (string | undefined)[]): string {
  return parts.filter((part): part is string => part !== undefined && part !== '').join('\n\n')
}
