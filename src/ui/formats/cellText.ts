/**
 * A cell as the words a person reads — a link's choice, a list's members, a menu's labels — shared by the entry, the board and the sheet.
 *
 * Split from EntryView.tsx (M67 U9, DUP-28).
 */

import { formatMoney } from '@/core/money.ts'
import type { ColumnDeclaration } from '@/domain/format/declaration.ts'
import { isList, type ReadValue } from '@/domain/format/row.ts'
import { type Translate } from '@/i18n/current.ts'
import { translate } from '@/i18n/catalogue.ts'
import type { LinkChoice } from '@/ui/formats/linkTargets.ts'
import { type Choice } from '@/ui/components/ChoiceField.tsx'

/** A link's row as a choice: by its name, with its title beside it (M55 U6). */
export function linkChoice(each: LinkChoice): Choice {
  return { value: each.id, label: each.label, detail: each.title, search: each.title }
}

/** An enum's member as a person reads it, here as on the board's lane: `in_progress` is *in progress*. */
export function memberWords(member: string): string {
  return member.replace(/_/g, ' ')
}

/**
 * One stored value as the table prints it.
 *
 * Money keeps its symbol and **a quantity keeps its unit** (D-225): 150 beside
 * 200 where one is grams and the other millilitres is the reading that type
 * exists to prevent, and a column of bare figures is exactly where it would
 * happen.
 */
export function cellText(value: ReadValue, t: Translate = (key, parts) => translate('en', key, parts)): string {
  if (value === undefined) return ''
  if (typeof value === 'boolean') return t(value ? 'formats.cell.yes' : 'formats.cell.no')
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') return value
  // A list's ids; a surface that has the names prints those instead (M27 U2).
  if (isList(value)) return value.join(', ')
  if ('minor' in value) return formatMoney(value)
  return `${String(value.amount)} ${value.unit}`
}

/** An enum's members or yes/no, with a way back to nothing. */
export function menuOf(column: ColumnDeclaration, t: Translate): readonly Choice[] {
  const none = { value: '', label: '—' }
  if (column.type === 'boolean') {
    return [none, { value: 'true', label: t('formats.entry.yes') }, { value: 'false', label: t('formats.entry.no') }]
  }
  return [none, ...column.values.map((each) => ({ value: each, label: memberWords(each) }))]
}

/** What a stored value reads as among its choices — itself, if it is none of them. */
export function labelOf(choices: readonly Choice[], value: string): string {
  if (value === '') return ''
  return choices.find((each) => each.value === value)?.label ?? value
}
