import type { ColumnType } from '@/domain/format/declaration.ts'

/**
 * **The type picker's two steps** (D-539): the common types first, in a
 * person's words, and the rest one step away under four headings. `real`
 * stands for a number, because a person typing a number means any number.
 * Computed is drawn by `ColumnQuestions`, not a type here; the words are
 * `TYPE_WORDS[type].shown`, and the type chosen is always the declaration's word.
 */
export const COMMON_TYPES: readonly ColumnType[] = ['text', 'real', 'money', 'date', 'boolean', 'enum', 'link']

/** The rest, one step away: each heading with its types, in the order drawn. */
export const MORE_TYPES: readonly { readonly group: TypeGroup; readonly heading: string; readonly types: readonly ColumnType[] }[] = [
  { group: 'numbers', heading: 'Numbers', types: ['integer', 'decimal', 'percent', 'quantity'] },
  { group: 'dates', heading: 'Dates and times', types: ['month', 'time', 'instant'] },
  { group: 'several', heading: 'Several', types: ['enums', 'links'] },
  { group: 'outside', heading: 'Outside this document', types: ['file', 'elsewhere'] },
]

/** A heading's catalogue word (`formats.typeGroup.*`); `heading` stays the English. */
type TypeGroup = 'numbers' | 'dates' | 'several' | 'outside'

/** Whether a type is on the short list — a rare one opens the picker on the rest. */
export function isCommonType(type: ColumnType): boolean {
  return COMMON_TYPES.includes(type)
}
