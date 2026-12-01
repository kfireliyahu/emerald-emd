/**
 * The plain inputs the controls are made of: a time, a figure, a slider, growing text and Markdown.
 *
 * Split from EntryView.tsx (M67 U9, DUP-28).
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ColumnDeclaration } from '@/domain/format/declaration.ts'
import { PERCENT_PLACES, readPercent } from '@/domain/format/percent.ts'
import { useT, type Translate } from '@/i18n/current.ts'
import { Markdown } from './EntryValue.tsx'
import { NativePicker, type PickerHandle } from '@/ui/components/NativePicker.tsx'
import { TypedHint, useTyped } from '@/ui/formats/TypedField.tsx'
import { parseMarkdown } from '@/ui/formats/markdown.ts'
import { SEAMLESS } from './fieldStyle.ts'

/**
 * A time of day, **typed, plainly** (M29 U4, D-335): `9`, `9:30`, `21:00`,
 * `9pm` — and shown back as `09:30` once it is saved. A click opens the
 * platform's clock as well (M29 F2), which writes `HH:MM` into the field.
 */
export function TimeField({
  label,
  value,
  onChange,
  kind = 'time',
  autoFocus,
  onKeyDown,
}: {
  label: string
  value: string
  onChange: (text: string) => void
  /**
   * **A date or a month is typed the same way** (M55 U5, D-545): as the table
   * writes it, `2026-09-03` — a date as `today`, `yesterday` or `tomorrow`
   * too — never the platform's mm/dd/yyyy field; a click still opens its
   * calendar.
   */
  kind?: 'time' | 'date' | 'month'
  autoFocus?: boolean
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void
}) {
  const t = useT()
  const picker = useRef<PickerHandle>(null)
  // `1430`, `2:30pm` — shown as `14:30` while typed, and that once left (D-344);
  // `tomorrow` shown as the day it names, and that once left.
  const typed = useTyped(kind, value)
  return (
    <span className="relative inline-flex">
      <input
        className={`${SEAMLESS} ${kind === 'time' ? 'w-32' : 'w-56'} tabular-nums`}
        autoFocus={autoFocus}
        onKeyDown={onKeyDown}
        style={typed.style}
        aria-label={label}
        // The demo tour's anchor (M33 U7): `field-end`, as a text field's is.
        data-tour={`field-${label}`}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => {
          const settled = typed.settle(event.target.value)
          if (settled !== event.target.value) onChange(settled)
        }}
        onClick={() => picker.current?.open()}
        placeholder={kind === 'time' ? '09:00' : t(kind === 'date' ? 'formats.entry.datePlaceholder' : 'formats.entry.monthPlaceholder')}
      />
      <TypedHint completion={typed.completion} />
      <NativePicker ref={picker} kind={kind} value={value} label={label} onPick={onChange} />
    </span>
  )
}

/**
 * A figure typed into its field — and for a percent, what it will be kept as
 * beside it while it is typed (`87` shows its `%`, `0.87` shows `→ 87%`), and
 * that once the field is left (M29 F3, D-344).
 */
export function FigureField({
  label,
  type,
  value,
  placeholder,
  className = 'w-40',
  autoFocus = false,
  onChange,
}: {
  label: string
  type: ColumnDeclaration['type']
  value: string
  placeholder: string
  className?: string
  autoFocus?: boolean
  onChange: (text: string) => void
}) {
  const typed = useTyped(type, value)
  return (
    <span className="relative inline-flex">
      <input
        className={`${SEAMLESS} ${className} text-end tabular-nums`}
        style={typed.style}
        inputMode="decimal"
        aria-label={label}
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => {
          const settled = typed.settle(event.target.value)
          if (settled !== event.target.value) onChange(settled)
        }}
        placeholder={placeholder}
      />
      <TypedHint completion={typed.completion} />
    </span>
  )
}

/**
 * A figure between its two declared bounds, dragged — with the figure itself
 * beside it, typed, since a slider is a poor way to say exactly 37.
 */
export function Slider({
  column,
  value,
  onChange,
}: {
  column: ColumnDeclaration
  value: string
  onChange: (text: string) => void
}) {
  const t = useT()
  const minimum = column.minimum ?? 0
  const maximum = column.maximum ?? 100
  const step =
    column.type === 'integer'
      ? 1
      : column.type === 'decimal' && column.scale !== undefined
        ? 10 ** -column.scale
        : column.type === 'percent'
          ? 10 ** -PERCENT_PLACES
          : 'any'
  // A percent's field reads `12.5%` or `0.125`, and the slider wants the
  // figure the engine would keep (D-333, D-344).
  const read = column.type === 'percent' ? readPercent(value) : undefined
  const number = read === undefined ? Number(value) : read.ok ? read.value / 10 ** PERCENT_PLACES : Number.NaN
  return (
    <span className="flex items-center gap-3 py-1">
      <input
        type="range"
        className="w-64 accent-[var(--color-ink)]"
        aria-label={column.name}
        min={minimum}
        max={maximum}
        step={step}
        value={value === '' || !Number.isFinite(number) ? minimum : number}
        // A percent's slider writes its sign: a bare `0.5` is read as a
        // fraction, 50% (D-344), and the slider meant half a percent.
        onChange={(event) => onChange(column.type === 'percent' ? `${event.target.value}%` : event.target.value)}
      />
      <FigureField
        label={t('formats.entry.typed', { name: column.name })}
        type={column.type}
        value={value}
        placeholder="—"
        className="w-28"
        onChange={onChange}
      />
    </span>
  )
}

/** A textarea as tall as what is in it, so a page of prose is not a page of scrolling boxes. */
export function GrowingText({
  className,
  label,
  placeholder,
  value,
  autoFocus = false,
  onChange,
  onBlur,
  onKeyDown,
}: {
  className: string
  label: string
  placeholder: string
  value: string
  autoFocus?: boolean
  onChange: (text: string) => void
  onBlur?: () => void
  onKeyDown?: (event: React.KeyboardEvent) => void
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const element = area.current
    if (element === null) return
    element.style.height = 'auto'
    element.style.height = `${String(element.scrollHeight + 2)}px`
  }, [value])
  return (
    <textarea
      ref={area}
      className={className}
      rows={1}
      dir="auto"
      aria-label={label}
      // The demo tour's anchor (M33 U6): `field-taken_by`, as a link's is.
      data-tour={`field-${label}`}
      placeholder={placeholder}
      autoFocus={autoFocus}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  )
}

/**
 * A text read as markdown, and written as it.
 *
 * Read until it is pressed, then the text itself until focus leaves — the
 * shape of an `.md` note, which is read far more than it is written.
 */
export function MarkdownField({
  value,
  readOnly,
  label,
  onChange,
}: {
  value: string
  readOnly: boolean
  label: string
  onChange: (text: string) => void
}) {
  const t = useT()
  const [writing, setWriting] = useState(false)
  const blocks = parseMarkdown(value)
  // A pack's entry, or a field put back to nothing by an undo elsewhere.
  useEffect(() => {
    if (readOnly) setWriting(false)
  }, [readOnly])

  if (writing && !readOnly) {
    return (
      <GrowingText
        className={`${SEAMLESS} w-full resize-none font-mono text-caption leading-relaxed`}
        label={label}
        placeholder={t('formats.entry.markdownPlaceholder')}
        value={value}
        autoFocus
        onChange={onChange}
        onBlur={() => setWriting(false)}
      />
    )
  }

  return (
    <div
      role={readOnly ? undefined : 'button'}
      tabIndex={readOnly ? undefined : 0}
      aria-label={readOnly ? undefined : t('formats.entry.write', { name: label })}
      className={`rounded-md border border-transparent px-2 py-1 ${readOnly ? '' : 'cursor-text hover:border-hairline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent'}`}
      onClick={() => setWriting(true)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          setWriting(true)
        }
      }}
    >
      {blocks.length === 0 ? (
        <p className="text-ink-secondary">{readOnly ? '—' : t('formats.entry.nothingWritten')}</p>
      ) : (
        <Markdown blocks={blocks} />
      )}
    </div>
  )
}

/** What a bounded number may be, as the placeholder rather than as a warning. */
export function bounds(column: ColumnDeclaration, t: Translate): string {
  if (column.minimum !== undefined && column.maximum !== undefined) {
    return t('formats.filter.range', { least: column.minimum, most: column.maximum })
  }
  if (column.minimum !== undefined) return t('formats.entry.orMore', { bound: column.minimum })
  if (column.maximum !== undefined) return t('formats.entry.orLess', { bound: column.maximum })
  return '—'
}
