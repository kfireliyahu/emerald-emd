import type { ReactNode } from 'react'

/**
 * A field in the holding and place editors: its label above, its hint under,
 * both quiet (M67 U7 — `HoldingEditor` and `PlaceEditor` each wrote it). Not
 * `components/Field`, whose label and hint are a step darker and isolated:
 * these two forms keep their own look until they are redesigned.
 */
export function EditorField({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string | undefined
  children: ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-label text-ink-tertiary uppercase">{label}</span>
      {children}
      {hint !== undefined && hint !== '' && (
        <span className="text-caption text-ink-tertiary">{hint}</span>
      )}
    </label>
  )
}
