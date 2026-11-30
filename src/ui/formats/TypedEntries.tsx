import { useT } from '@/i18n/current.ts'
import { TypedEditor } from '@/ui/components/TypedEditor.tsx'

import type { useTypedEntries } from './useTypedEntries.ts'

/**
 * **The Typed half of Form | Typed** (M65 U3, D-647): the kit's typed editor
 * fed by the reader — its marks, its problems under their lines and its
 * suggestions at the cursor, from `useTypedEntries` — with the one line that
 * says how to type and that Ctrl+Enter adds, as Enter does from a form's
 * field. Add itself is the caller's, where its form keeps it.
 */
export function TypedEntries({
  text,
  onText,
  typed,
  onSubmit,
  hint = true,
}: {
  readonly text: string
  readonly onText: (text: string) => void
  readonly typed: ReturnType<typeof useTypedEntries>
  readonly onSubmit: (() => void) | undefined
  /** Whether to say how to type under it: a dashboard block has no room for the line. */
  readonly hint?: boolean
}) {
  const t = useT()
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      data-typed
      onKeyDown={(event) => {
        // **Ctrl+Enter adds** (D-533's Enter, where Enter starts a line); what the list took first is its.
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.defaultPrevented || onSubmit === undefined) return
        event.preventDefault()
        onSubmit()
      }}
    >
      <TypedEditor
        text={text}
        onText={onText}
        onCursor={typed.onCursor}
        label={t('formats.typed.label')}
        suggest={typed.suggest}
        marks={typed.marks}
        problems={typed.problems}
      />
      {hint && <p className="text-caption text-ink-secondary">{t('formats.typed.hint')}</p>}
    </div>
  )
}
