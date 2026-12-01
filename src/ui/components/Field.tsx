import type { ReactNode } from 'react'

import { Bidi } from '@/ui/Bidi.tsx'

/**
 * A labelled input: the label above, the field, and a hint under it. Label and
 * hint are always isolated with `Bidi`, since either can carry a name that came
 * out of a document (a merchant's, in the fixed-expense editor).
 */
export function Field({
  label,
  hint,
  className = '',
  children,
}: {
  label: string
  hint?: ReactNode
  /** More of the label's classes: `PanelForm`'s `FormField` adds its grid placement. */
  className?: string
  children: ReactNode
}) {
  return (
    <label className={`flex flex-col gap-1 ${className}`}>
      <span className="text-label text-ink-secondary uppercase">
        <Bidi>{label}</Bidi>
      </span>
      {children}
      {hint !== undefined && hint !== null && hint !== '' && (
        <span className="text-caption text-ink-secondary">
          <Bidi>{hint}</Bidi>
        </span>
      )}
    </label>
  )
}
