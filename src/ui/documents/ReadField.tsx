import { useState } from 'react'

import { fromMajorUnits, formatMoney, type CurrencyCode, type Money } from '@/core/money.ts'
import {
  parseISODate,
  parseYearMonth,
  toISODate,
  toYearMonthString,
  type LocalDate,
  type YearMonth,
} from '@/core/time.ts'
import { FIELD } from '@/ui/components/fieldLook.ts'

/**
 * A figure a reader proposed, as a field the person confirming it types over:
 * what is edited is what is written. A blank field is "printed nothing", not
 * zero — `undefined` keeps `unchecked` reachable. A keystroke that would make the
 * text unreadable is refused, so no figure is held that cannot be written
 * (D-138). The text is local so `1.` survives, the parsed value goes up on every
 * keystroke, and a caller replacing the reading remounts instead of resyncing.
 */

/** Digits, one decimal separator, an optional sign. Empty is allowed. */
const NUMERIC_DRAFT = /^-?\d*(?:[.,]\d*)?$/

/**
 * Whether a field may hold this text at all.
 *
 * The guard is on the *keystroke*, so what it has to allow is every half-typed
 * state on the way to a figure — `-`, `1.`, `` — and not only the finished ones.
 * A single decimal separator, because `1.2.3` is the text a person meant to
 * delete rather than a figure anybody meant.
 */
export function acceptsFigureText(text: string): boolean {
  return NUMERIC_DRAFT.test(text.trim())
}

/**
 * A figure as text to type over: exact (digits cut from the integer, D-003),
 * and without grouping commas — so a typed comma can only be a decimal
 * separator, and `1,5` is unambiguous.
 */
export function figureText(formatted: string): string {
  return formatted.replace(/,/g, '')
}

/**
 * What a field's text is worth, or nothing.
 *
 * **Blank is `undefined` and not zero** — the document printed nothing there,
 * which is the state every three-valued check in the app rests on. So is a
 * half-typed `-`: it is not yet a figure, and treating it as one would make a
 * row fail its own arithmetic between two keystrokes.
 */
export function figureFromText(text: string): number | undefined {
  const trimmed = text.trim()
  if (trimmed === '' || !NUMERIC_DRAFT.test(trimmed)) return undefined
  const parsed = Number(trimmed.replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : undefined
}

function NumericInput({
  initial,
  label,
  onText,
  className,
}: {
  initial: string
  label: string
  onText: (text: string) => void
  className: string
}) {
  const [text, setText] = useState(initial)

  return (
    <input
      className={className}
      aria-label={label}
      inputMode="decimal"
      value={text}
      onChange={(event) => {
        const next = event.target.value
        // The refusal, and the whole of it: a keystroke that would leave the
        // field holding something no parser can turn into a figure never lands.
        if (!acceptsFigureText(next)) return
        setText(next)
        onText(next)
      }}
    />
  )
}

/** The look of a figure in a table cell: right-aligned, its own width. */
export const FIGURE_FIELD = `${FIELD} w-28 text-end tabular-nums`

/** The look of a word in a table cell. */
const WORD_FIELD = `${FIELD} w-full`

export function AmountField({
  value,
  currency,
  label,
  onCommit,
  className = FIGURE_FIELD,
}: {
  value: Money | undefined
  currency: CurrencyCode
  label: string
  onCommit: (value: Money | undefined) => void
  className?: string
}) {
  return (
    <NumericInput
      initial={value === undefined ? '' : figureText(formatMoney(value, { symbol: false }))}
      label={label}
      className={className}
      onText={(text) => {
        const parsed = figureFromText(text)
        onCommit(
          parsed === undefined ? undefined : fromMajorUnits(parsed, value?.currency ?? currency),
        )
      }}
    />
  )
}

/**
 * A date a reader read off the page.
 *
 * The one field here whose absence is silent rather than visible: a report or a
 * slip whose date did not read has nothing to file its figures under — so the
 * field exists as much to *say* the date is missing as to correct it.
 */
export function DateField({
  value,
  label,
  onCommit,
  className = FIELD,
}: {
  value: LocalDate | undefined
  label: string
  onCommit: (value: LocalDate | undefined) => void
  className?: string
}) {
  const [text, setText] = useState(value === undefined ? '' : toISODate(value))

  return (
    <input
      type="date"
      className={className}
      aria-label={label}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onCommit(parseISODate(event.target.value))
      }}
    />
  )
}

/**
 * A word a reader read — a security's name, the number printed beside it.
 *
 * Trimmed on the way up and blank means absent, so a key typed over with spaces
 * does not become a key that matches nothing. The untrimmed text stays in the
 * field, because a person mid-word has not finished typing.
 */
export function WordField({
  value,
  label,
  placeholder,
  onCommit,
  className = WORD_FIELD,
}: {
  value: string | undefined
  label: string
  placeholder?: string | undefined
  onCommit: (value: string | undefined) => void
  className?: string
}) {
  const [text, setText] = useState(value ?? '')

  return (
    <input
      className={className}
      aria-label={label}
      dir="auto"
      placeholder={placeholder}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        const trimmed = event.target.value.trim()
        onCommit(trimmed === '' ? undefined : trimmed)
      }}
    />
  )
}

/**
 * The salary month a slip is for, a `YearMonth` and not a day — a day picker
 * would ask what the document never says. `toYearMonthString` is both storage
 * and what `<input type="month">` reads and writes.
 */
export function MonthField({
  value,
  label,
  onCommit,
  className = FIELD,
}: {
  value: YearMonth | undefined
  label: string
  onCommit: (value: YearMonth | undefined) => void
  className?: string
}) {
  const [text, setText] = useState(value === undefined ? '' : toYearMonthString(value))

  return (
    <input
      type="month"
      className={className}
      aria-label={label}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        onCommit(parseYearMonth(event.target.value))
      }}
    />
  )
}
