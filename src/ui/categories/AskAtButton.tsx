import type { ReactNode } from 'react'

import { type ActionGlyphName } from '@/ui/components/ActionGlyph.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { useAnchoredPopover } from '@/ui/components/useDismiss.ts'

/**
 * A question that cannot be undone, asked at the button that asked it (D-617):
 * a popover naming the thing (*Merge Groceries into…*) with the one choice it
 * needs and its verb. `ConfirmAtButton` is the same for a yes or no. Esc or a
 * press outside cancels and focus goes back to the button.
 */
export function AskAtButton({
  label,
  icon,
  startOpen = false,
  question,
  children,
  confirm,
  cancel,
  canConfirm,
  onConfirm,
}: {
  readonly label: string
  readonly icon: ActionGlyphName
  /** Opened from elsewhere — the row's menu — rather than by its button. */
  readonly startOpen?: boolean
  readonly question: ReactNode
  /** The choice the question needs. */
  readonly children?: ReactNode
  readonly confirm: string
  readonly cancel: string
  readonly canConfirm: boolean
  readonly onConfirm: () => void
}) {
  const { open, setOpen, box, close, dismissKey } = useAnchoredPopover(startOpen)

  return (
    <span ref={box} className="relative inline-flex" onKeyDown={dismissKey}>
      <Button variant="secondary" size="sm" icon={icon} onClick={() => setOpen((was) => !was)} aria-expanded={open}>
        {label}
      </Button>
      {open && (
        <span
          role="dialog"
          aria-label={label}
          className="fc-pop-enter absolute start-0 top-full z-40 mt-1 flex w-72 flex-col gap-3 border border-hairline bg-elevated p-3 text-start shadow-pop"
        >
          <span className="font-medium">{question}</span>
          {children}
          <span className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!canConfirm}
              onClick={() => {
                setOpen(false)
                onConfirm()
              }}
            >
              {confirm}
            </Button>
            <Button variant="ghost" size="sm" onClick={close}>
              {cancel}
            </Button>
          </span>
        </span>
      )}
    </span>
  )
}
