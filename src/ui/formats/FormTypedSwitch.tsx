import { useId } from 'react'

import { useT } from '@/i18n/current.ts'

import type { EntryWay } from './typedEntries.ts'

const WAYS: readonly EntryWay[] = ['form', 'typed']

/**
 * **Form | Typed** (M65 U3, D-647): the screen's own control for two views of
 * one draft, in the form's bar — never a second strip of tabs. A choice, not
 * an action, so it is the platform's radio pair drawn as two square words, the
 * chosen one on the `surface` plane in ink: one stop for Tab, the arrows move
 * between them. A switch refused (Form holds one entry) is said beside it in
 * one sentence, and nothing changes.
 *
 * The word is Typed, never Text, which is a column type's name on the same
 * screens.
 */
export function FormTypedSwitch({
  way,
  onWay,
  refusal,
}: {
  readonly way: EntryWay
  readonly onWay: (next: EntryWay) => void
  /** Why the last switch did not happen, or nothing. */
  readonly refusal?: string | undefined
}) {
  const t = useT()
  const group = useId()
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      <span role="radiogroup" aria-label={t('formats.typed.way')} className="inline-flex shrink-0 items-center rounded-control border border-hairline">
        {WAYS.map((each) => (
          <label key={each} className="relative inline-flex">
            <input
              type="radio"
              name={group}
              value={each}
              checked={each === way}
              data-way={each}
              onChange={() => {
                if (each !== way) onWay(each)
              }}
              className="peer sr-only"
            />
            <span
              className={`inline-flex h-7 cursor-pointer items-center rounded-control px-2.5 text-caption peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-accent ${
                each === way ? 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]' : 'text-ink-secondary hover:bg-surface hover:text-ink'
              }`}
            >
              {t(each === 'form' ? 'formats.typed.form' : 'formats.typed.typed')}
            </span>
          </label>
        ))}
      </span>
      {refusal !== undefined && (
        <span className="text-caption text-negative" role="alert">
          {refusal}
        </span>
      )}
    </span>
  )
}
