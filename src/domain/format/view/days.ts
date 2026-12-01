/** Days and months in words: today, tomorrow, in three days, last month. Split from format/view.ts by job (M67 U9). */

import { formatDayMonth, formatMonthShort, parseISODate, parseYearMonth } from '@/core/time.ts'
import type { Said } from './ways.ts'

export const DAY_WORDS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** `2026-10-09` as days from the epoch, or nothing when it is not a date. */
export function dayCount(date: string): number | undefined {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  if (parts === null) return undefined
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
  const count = Date.UTC(year, month - 1, day) / 86_400_000
  return Number.isInteger(count) ? count : undefined
}

/** `2026-10` as months from year zero, or nothing when it is not a month. */
function monthCount(month: string): number | undefined {
  const period = parseYearMonth(month)
  return period === undefined ? undefined : period.year * 12 + period.month - 1
}

/** A date as the entry's *Date* reads it — `Fri 9 Oct 2026` — or the text as it came. */
export function dayText(date: string): string {
  const count = dayCount(date)
  const day = parseISODate(date)
  if (count === undefined || day === undefined) return date
  const weekday = DAY_WORDS[(((count + 4) % 7) + 7) % 7] ?? ''
  return `${weekday} ${formatDayMonth(day)} ${String(day.year)}`
}

/** A month as the entry's *Month* reads it — `Oct 2026` — or the text as it came. */
export function monthText(month: string): string {
  const period = parseYearMonth(month)
  return period === undefined ? month : formatMonthShort(period)
}

/**
 * A date against today, as a person says it: `today`, `tomorrow`, `in 3 days`,
 * `2 weeks ago`, `in 4 months`. Nothing when either is not a date. Today is an
 * argument: nothing in `domain/` reads the clock.
 */
export function relativeDay(date: string, today: string): string | undefined {
  const then = dayCount(date)
  const now = dayCount(today)
  if (then === undefined || now === undefined) return undefined
  const days = then - now
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  const span = Math.abs(days)
  const said =
    span < 14
      ? `${String(span)} days`
      : span < 60
        ? `${String(Math.round(span / 7))} weeks`
        : span < 730
          ? `${String(Math.round(span / 30.44))} months`
          : `${String(Math.round(span / 365.25))} years`
  return days > 0 ? `in ${said}` : `${said} ago`
}

/** A date's weekday, Sunday 0 to Saturday 6 — or nothing when it is not a date. A screen says it in its own words. */
export function weekdayOf(date: string): number | undefined {
  const count = dayCount(date)
  return count === undefined ? undefined : (((count + 4) % 7) + 7) % 7
}

/** The keys `relativeDaySaid` says a date against today with. */
type WhenKey = `views.when.${
  | 'today'
  | 'tomorrow'
  | 'yesterday'
  | 'inDays'
  | 'daysAgo'
  | 'inWeeks'
  | 'weeksAgo'
  | 'inMonths'
  | 'monthsAgo'
  | 'inYears'
  | 'yearsAgo'}`

/**
 * `relativeDay` as a screen says it (M64 F18, D-632): the same spans, by key,
 * with the count in `{count}`. `relativeDay` keeps the English a conversation reads.
 */
export function relativeDaySaid(date: string, today: string): Said<WhenKey> | undefined {
  const then = dayCount(date)
  const now = dayCount(today)
  if (then === undefined || now === undefined) return undefined
  const days = then - now
  if (days === 0) return { key: 'views.when.today' }
  if (days === 1) return { key: 'views.when.tomorrow' }
  if (days === -1) return { key: 'views.when.yesterday' }
  const span = Math.abs(days)
  const ahead = days > 0
  if (span < 14) return { key: ahead ? 'views.when.inDays' : 'views.when.daysAgo', parts: { count: span } }
  if (span < 60) return { key: ahead ? 'views.when.inWeeks' : 'views.when.weeksAgo', parts: { count: Math.round(span / 7) } }
  if (span < 730) return { key: ahead ? 'views.when.inMonths' : 'views.when.monthsAgo', parts: { count: Math.round(span / 30.44) } }
  return { key: ahead ? 'views.when.inYears' : 'views.when.yearsAgo', parts: { count: Math.round(span / 365.25) } }
}

/** A month against today's: `this month`, `next month`, `3 months ago`. */
export function relativeMonth(month: string, today: string): string | undefined {
  const then = monthCount(month)
  const now = monthCount(today.slice(0, 7))
  if (then === undefined || now === undefined) return undefined
  const months = then - now
  if (months === 0) return 'this month'
  if (months === 1) return 'next month'
  if (months === -1) return 'last month'
  const span = Math.abs(months)
  const said = span < 24 ? `${String(span)} months` : `${String(Math.round(span / 12))} years`
  return months > 0 ? `in ${said}` : `${said} ago`
}
