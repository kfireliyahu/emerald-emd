import type { ReactNode } from 'react'

/**
 * Something read off a document, pointing at its line (D-168): hovering or
 * tabbing onto it marks the line, leaving unmarks it, so there is no selected
 * state to drift. A click opens the document, which is why it is a real button.
 * A figure with no line renders as plain content.
 */
export function Look({
  line,
  onLook,
  onShow,
  className,
  children,
}: {
  /** 1-based, the way a template numbers lines. Undefined means nothing to point at. */
  readonly line: number | undefined
  readonly onLook: (line: number | undefined) => void
  /** Open the document, for a click. Omitted where it is already open or absent. */
  readonly onShow?: (() => void) | undefined
  readonly className?: string | undefined
  readonly children: ReactNode
}) {
  if (line === undefined) {
    return <div className={className}>{children}</div>
  }

  return (
    <button
      type="button"
      className={`block text-start ${className ?? ''}`}
      onMouseEnter={() => onLook(line)}
      onMouseLeave={() => onLook(undefined)}
      onFocus={() => onLook(line)}
      onBlur={() => onLook(undefined)}
      onClick={onShow}
      title={`Read off line ${line} of the document`}
    >
      {children}
    </button>
  )
}

/**
 * The line a reading took a field off, under any of three spellings: the
 * template field (`grossLine`), the reading key (`closingBalance`, whose line is
 * `closingBalanceLine`), or with a doubt's suffix (`grossLine:borrowed`).
 */
export function lineOf(
  lines: Readonly<Record<string, number>>,
  field: string,
): number | undefined {
  const base = field.split(':')[0] ?? field
  return lines[base] ?? lines[`${base}Line`]
}
