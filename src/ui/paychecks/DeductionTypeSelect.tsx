import { useState } from 'react'

import { DEDUCTION_KINDS, type DeductionKind, type DeductionType } from '@/domain/model/paycheck.ts'
import { KIND_LABEL, type TypeGroup } from '@/domain/paycheckEntry.ts'
import { useT } from '@/i18n/current.ts'
import { Button } from '@/ui/components/Button.tsx'
import { ValueChoice, type Choice } from '@/ui/components/ChoiceField.tsx'
import { FIELD, SELECT } from '@/ui/components/fieldLook.ts'

/**
 * The deduction picker — recents first, then grouped by kind, with *+ New "…"*
 * at the end of what is typed (docs/packs/ledger/06, "Paycheck entry").
 *
 * **The kit's `ValueChoice`, not the platform's select** (D-630;
 * *Choices are ChoiceField*): an autocomplete, since the vocabulary is ten to
 * twenty entries picked once per line while typing numbers — typing "pe" lands
 * on Pension, and the slip's own Hebrew word finds its type too. Each kind is a
 * heading over its types, the type's name as the document holds it with the
 * slip's word beside it where they differ.
 *
 * **Inline add, because the alternative is losing the slip.** Discovering
 * halfway down a payslip that the employer has a deduction the app has never
 * heard of must not mean abandoning a half-entered form for a settings screen.
 * The name typed is kept, its kind asked in place, and it comes back chosen;
 * the new type gets its flags from its kind (`defaultFlags`) and Deduction
 * types is where they are corrected — a question about take-home pay is not
 * what someone copying a slip wants to answer right then.
 */
export function DeductionTypeSelect({
  groups,
  value,
  onChange,
  onCreate,
  className = `${SELECT} w-full`,
}: {
  groups: readonly TypeGroup[]
  value: string
  onChange: (deductionTypeId: string) => void
  /** Creates the type and returns its id, or nothing if it could not be written. */
  onCreate: (name: string, kind: DeductionKind) => string | undefined
  className?: string
}) {
  const t = useT()
  const [making, setMaking] = useState<string | undefined>()
  const [kind, setKind] = useState<DeductionKind>('OTHER_DEDUCTION')

  if (making !== undefined) {
    const create = (): void => {
      const trimmed = making.trim()
      if (trimmed === '') return
      const id = onCreate(trimmed, kind)
      setMaking(undefined)
      if (id !== undefined) onChange(id)
    }
    return (
      <span role="group" aria-label={t('paychecks.entry.newType')} className="fc-view-enter flex flex-wrap items-center gap-2">
        <input
          autoFocus
          value={making}
          onChange={(event) => setMaking(event.target.value)}
          placeholder={t('paychecks.entry.newTypeName')}
          aria-label={t('paychecks.entry.newTypeName')}
          // Most payslips are printed in Hebrew.
          dir="auto"
          className={`${FIELD} min-w-0 flex-1`}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              create()
            }
            if (event.key === 'Escape') {
              // Back to the line's choice, never the panel's close.
              event.preventDefault()
              event.stopPropagation()
              setMaking(undefined)
            }
          }}
        />
        <ValueChoice
          value={kind}
          choices={DEDUCTION_KINDS.map((option) => ({ value: option, label: t(`paychecks.types.kinds.${option}`) }))}
          onChange={(next) => setKind(next as DeductionKind)}
          aria-label={t('paychecks.entry.newTypeKind')}
        />
        <Button variant="secondary" size="sm" onClick={create} disabled={making.trim() === ''}>
          {t('paychecks.entry.create')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setMaking(undefined)}>
          {t('paychecks.entry.cancel')}
        </Button>
      </span>
    )
  }

  const choices: Choice[] = groups.flatMap((group) => {
    // A kind's group is headed by the kind, in the language now; the other is the recents.
    const first = group.types[0]
    const heading = first !== undefined && group.label === KIND_LABEL[first.kind] ? t(`paychecks.types.kinds.${first.kind}`) : t('paychecks.entry.recent')
    return group.types.map((type) => typeChoice(type, heading))
  })

  return (
    <ValueChoice
      value={value}
      choices={choices}
      filter
      onChange={onChange}
      make={{ one: t('paychecks.entry.aType'), onMake: (name) => setMaking(name) }}
      // An unchosen line is a visible blank rather than a guess: picking the
      // first type for the user would put a number against a deduction nobody named.
      placeholder={t('paychecks.entry.chooseDeduction')}
      aria-label={t('paychecks.entry.deduction')}
      dir="auto"
      className={className}
    />
  )
}

/**
 * A type as a choice: its name as the document holds it, and the Hebrew the
 * slip prints beside it where they differ — matching a line against a payslip
 * is done by eye, and the word on the paper is `מס הכנסה`, which finds it too.
 */
function typeChoice(type: DeductionType, group: string): Choice {
  const printed = type.hebrewName !== undefined && type.hebrewName !== type.name ? type.hebrewName : undefined
  return { value: type.id, label: type.name, detail: printed, search: printed, group }
}
