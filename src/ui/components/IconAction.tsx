/**
 * An action as an icon (D-288): square, ghost until hovered, named twice —
 * `aria-label` and `title`. `negative`, for the one action that loses
 * something, colours the hover only. Never `accent` at rest, which would spend
 * the accent as decoration.
 */
export function IconAction({
  label,
  tone = 'ink',
  tour,
  onClick,
  children,
}: {
  label: string
  tone?: 'ink' | 'negative'
  /** The demo tour's anchor, a `data-tour` on the button. */
  tour?: string | undefined
  onClick: (event: React.MouseEvent) => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      data-tone={tone}
      data-tour={tour}
      className="fc-icon-action"
    >
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        {children}
      </svg>
    </button>
  )
}

/**
 * **A row a person can take out with the keyboard**. Spread onto a
 * queued file on a batch read (Home's Read files, Paychecks, a format's read):
 * focused, `Delete` or `Backspace` removes it, the same as its ×. Focus moves
 * to the row after it (or before, at the end) first, so a run of Deletes walks
 * down the batch. A key pressed inside one of the row's own controls is that
 * control's.
 */
export function removableRow(onRemove: () => void): {
  readonly tabIndex: 0
  readonly className: string
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
} {
  return {
    tabIndex: 0,
    className: 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
    onKeyDown: (event) => {
      if (event.target !== event.currentTarget) return
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      event.preventDefault()
      const next = event.currentTarget.nextElementSibling ?? event.currentTarget.previousElementSibling
      if (next instanceof HTMLElement && next.tabIndex >= 0) next.focus()
      onRemove()
    },
  }
}
