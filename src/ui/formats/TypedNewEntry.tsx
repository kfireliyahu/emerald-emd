import { useState } from 'react'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import type { RowDraft } from '@/domain/format/rowDraft.ts'
import type { UnitTable } from '@/domain/format/unit.ts'
import { countKey } from '@/i18n/count.ts'
import { useT } from '@/i18n/current.ts'
import { Button } from '@/ui/components/Button.tsx'

import type { LinkChoice } from './linkTargets.ts'
import { TypedEntries } from './TypedEntries.tsx'
import { entryAsDraft, type TypedWritten } from './typedEntries.ts'
import { useTypedEntries } from './useTypedEntries.ts'

/**
 * **New entry, Typed** (M65 U3, D-647): the page under New entry's bar when
 * Typed is chosen — the lines, then Add and Cancel where the form keeps them.
 * Add is off while a problem stands; pressed, it writes every entry or none
 * through `onAdd`, which judges each as the form's row is and goes where the
 * form's Add goes.
 */
export function TypedNewEntry({
  declaration,
  base,
  today,
  units,
  links,
  text,
  onText,
  onAdd,
  onCancel,
}: {
  readonly declaration: FormatDeclaration
  /** Where the form starts: what each entry is read over. */
  readonly base: RowDraft
  readonly today: string
  readonly units: UnitTable
  readonly links: ReadonlyMap<string, readonly LinkChoice[]>
  readonly text: string
  readonly onText: (text: string) => void
  /** Every entry, judged and written or not; nothing when it has gone on to where it was added. */
  readonly onAdd: (drafts: readonly RowDraft[]) => TypedWritten | undefined
  readonly onCancel: () => void
}) {
  const t = useT()
  const typed = useTypedEntries({ declaration, view: undefined, today, units, links, text })
  const [failure, setFailure] = useState<string | undefined>(undefined)

  const add = (): void => {
    const read = typed.begin()
    if (read.problems.length > 0) return
    if (read.entries.length === 0) {
      setFailure(t('formats.typed.nothing'))
      return
    }
    const done = onAdd(read.entries.map((entry) => entryAsDraft(declaration, base, entry.draft, undefined)))
    if (done === undefined) return
    if ('problems' in done) typed.refuse(done.problems)
    else if ('refusal' in done) setFailure(done.refusal)
  }

  return (
    <div className="flex flex-col gap-7">
      <TypedEntries
        text={text}
        onText={(next) => {
          setFailure(undefined)
          onText(next)
        }}
        typed={typed}
        onSubmit={add}
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="primary" icon="add" onClick={add} disabled={typed.standing > 0}>
          {t('formats.rows.add')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('formats.table.cancel')}
        </Button>
        {(typed.standing > 0 || failure !== undefined) && (
          <span className="text-caption text-negative" role="alert">
            {[
              ...(typed.standing === 0 ? [] : [t(countKey('formats.typed.notAdded', typed.standing), { count: typed.standing })]),
              ...(failure === undefined ? [] : [failure]),
            ].join(' ')}
          </span>
        )}
      </div>
    </div>
  )
}
