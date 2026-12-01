import { useEffect, type ReactNode } from 'react'

import { Button } from '@/ui/components/Button.tsx'
import { useClaimWindow } from '@/ui/hooks/useFullWindow.ts'

/**
 * A flow that takes the whole window — the four that transcribe a document, as
 * onboarding and import already did (D-050) — and its one way out: top, at the end,
 * the same every time, so the forms inside keep only their primary action.
 *
 * Escape leaves, but never from inside a field, where it reverts what was
 * typed. It listens on the window, because clicking a plain area of a form
 * leaves `document.body` focused and a handler in the tree would never hear
 * it; a popover that answered Escape has already called `preventDefault`.
 */
export function FlowFrame({
  title,
  leaveLabel,
  onLeave,
  onSubmit,
  actions,
  footer,
  children,
}: {
  /** What is happening, in the header. Quiet: the content is the point. */
  title: ReactNode
  /**
   * Where leaving goes, named by the caller — "Back to the fund" — never a
   * constant: "Back to the list" is a lie in a step with no list behind it (D-166).
   */
  leaveLabel: string
  onLeave: () => void
  /**
   * Makes the frame a `<form>`.
   *
   * Two of the four flows are forms with a **pinned** primary — the paycheck
   * editor's Save sits under the reconciliation strip, which is the figure
   * being watched while the lines are typed (D-050). A footer outside the form
   * cannot hold a submit button, and threading `form="…"` ids through three
   * call sites to fake one is worse than the frame simply being the form.
   */
  onSubmit?: () => void
  /** Anything that belongs beside the exit — a Stop, a format picker. */
  actions?: ReactNode
  /**
   * Pinned under the body. Supplies its own padding, because what goes here
   * ranges from a row of buttons to a reconciliation strip on its own plane.
   *
   * **Never a second way out.** The primary lives here; Cancel does not.
   */
  footer?: ReactNode
  children: ReactNode
}) {
  useClaimWindow()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (isFieldEvent(event.target)) return
      event.preventDefault()
      onLeave()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onLeave])

  const Root = onSubmit === undefined ? 'div' : 'form'

  return (
    <Root
      className="fc-view-enter flex h-full flex-col"
      {...(onSubmit === undefined
        ? {}
        : {
            onSubmit: (event: React.FormEvent) => {
              event.preventDefault()
              onSubmit()
            },
          })}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline px-6 py-2">
        <span className="text-ink-secondary">{title}</span>

        <span className="ms-auto flex items-center gap-2">
          {actions}
          <Button variant="ghost" size="sm" onClick={onLeave}>
            {leaveLabel}
          </Button>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">{children}</div>

      {footer !== undefined && (
        <div className="shrink-0 border-t border-hairline">{footer}</div>
      )}
    </Root>
  )
}

/**
 * Whether the keystroke came from somewhere Escape already means something.
 *
 * A native `<select>` closes its own popup on Escape and a text field reverts;
 * both are the browser's or the app's, and neither is this frame's to take.
 */
function isFieldEvent(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}
