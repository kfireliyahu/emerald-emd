import type { ReactNode } from 'react'

/**
 * The pieces Wealth's four pages share, ported from the approved mockup
 * (`docs/mockups/m28-u8/wealth.html`, M28 F10) rather than reinterpreted: the page
 * header, the hero line, a section head, the time switch, the bordered chips, the
 * table cells and the small line under a figure. Each class string is the mockup's
 * CSS rule in tokens; the comment beside it names the rule.
 */

/**
 * `.vseg`: the time switch. The chosen one is accent-soft with an accent edge and
 * ink text, in both themes; never a dark fill (M28 F10's light-mode fault).
 */
export function Seg<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="flex" role="group" aria-label={label}>
      {options.map(([option, text], index) => {
        const on = option === value
        return (
          <button
            key={String(option)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option)}
            className={`inline-flex h-8 items-center border px-3.5 text-caption transition-colors duration-[var(--duration-micro)] ${
              index === 0 ? '' : '-ms-px'
            } ${
              on
                ? 'relative z-[1] border-accent bg-accent-soft text-ink'
                : 'border-hairline-strong text-ink-secondary hover:text-ink'
            }`}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}

export type TagTone = 'plain' | 'good' | 'bad' | 'warn' | 'derived' | 'setAside' | 'already' | 'dash'

/** The dot each tone draws; the words stay `ink-secondary` but for a problem (*A chip is text and a dot*, M64 F46). */
const TAG_DOT: Readonly<Record<TagTone, string>> = {
  plain: 'bg-ink-tertiary',
  good: 'bg-positive',
  bad: 'bg-negative',
  warn: 'bg-flow-tax',
  derived: 'bg-flow-saved',
  setAside: 'bg-flow-saved',
  already: 'bg-ink-tertiary',
  dash: 'border border-dashed border-ink-tertiary',
}

/** A chip: text with a small dot, no box. The tone says what kind of thing it is. */
export function Tag({ tone = 'plain', children }: { tone?: TagTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-caption whitespace-nowrap ${tone === 'bad' ? 'text-negative' : 'text-ink-secondary'}`}
    >
      <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${TAG_DOT[tone]}`} />
      {children}
    </span>
  )
}

/** `.src`: the quiet line under a name. */
export function Src({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`text-caption text-ink-secondary ${className}`}>{children}</div>
}

/** `.fld.wide`: the amount field in a deciding row. */
export const AMOUNT_FIELD =
  'h-8 w-[120px] border border-hairline-strong bg-background px-2 text-end tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

/** `.legend`: a row of swatches and names. */
export function Legend({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-4 text-caption text-ink-secondary">{children}</div>
}

export function LegendItem({ swatch, children }: { swatch: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className={`inline-block h-2 w-3.5 ${swatch}`} />
      {children}
    </span>
  )
}

/** `.k-d`, `.k-n`, `.k-o`: read from the bank (solid), set aside (hatched), already there (grey). */
export const SWATCH = {
  derived: 'bg-flow-saved',
  setAside:
    'bg-[repeating-linear-gradient(135deg,var(--color-flow-saved)_0_3px,transparent_3px_5px)] outline outline-1 -outline-offset-1 outline-flow-saved',
  already: 'bg-ink-tertiary',
} as const
