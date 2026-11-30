/**
 * **Typed, on a screen** — M65 U3, D-647, D-651. What the Form | Typed switch
 * needs that is neither the reader (`typed.ts`, which knows the text) nor the
 * editor (`TypedEditor`, which knows nothing of formats): the one draft as
 * text and back, which of the reader's problems are drawn yet, and the
 * reader's spans and suggestions as the editor takes them. Pure, and no React.
 *
 * **Both views sit on one draft** (D-647): Form to Typed writes the form's
 * draft as the starting text would be written — its lines in the starting
 * text's order, then whatever else holds a value — and Typed to Form reads
 * the one entry typed back over where the form starts, a column the text
 * leaves out empty, as clearing its field would leave it.
 *
 * **What is missing is said once Add is pressed** (D-651, as the form says
 * it): before that, a column nobody typed and a line left empty are held
 * back, so the starting text's empty lines are not a page of red.
 */

import { companionKeyOf, offeredKeysOf } from '@/domain/format/row.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import type { InputShape } from '@/domain/format/inputView.ts'
import type { RowDraft } from '@/domain/format/rowDraft.ts'
import {
  rowSuggestions,
  suggestionsAt,
  typedText,
  type TypedProblem as ReadProblem,
  type TypedRange,
  type TypedReading,
} from '@/domain/format/typed.ts'
import type { TypedMark, TypedProblem, TypedSuggestions } from '@/ui/components/TypedEditor.tsx'
import { lineStarts } from '@/ui/components/typedSpans.ts'

import type { LinkChoice } from './linkTargets.ts'

/** How an entry is put in: the form's fields, or lines typed (D-647). */
export type EntryWay = 'form' | 'typed'

/** A problem the write found once the reader had none: at an entry's column, or about the entry. */
export interface LaterProblem {
  /** Which entry, from 0. */
  readonly entry: number
  readonly column: string | undefined
  readonly reason: string
}

/** What Typed's Add comes to: every entry written, or what refused one, or why none was. */
export type TypedWritten =
  | { readonly ids: readonly string[] }
  | { readonly problems: readonly LaterProblem[] }
  | { readonly refusal: string }

/**
 * The keys a typed entry may hold: on an input view each column it asks and
 * the currency or unit beside it, else every key the format offers.
 */
export function typedKeys(declaration: FormatDeclaration, view: InputShape | undefined): readonly string[] {
  if (view === undefined) return offeredKeysOf(declaration)
  return view.fields.flatMap((name) => {
    const column = declaration.columns.find((each) => each.name === name)
    if (column === undefined) return []
    const companion = companionKeyOf(column)
    return companion === undefined ? [column.name] : [column.name, companion]
  })
}

/** Whether a field holds anything: a list with nothing in it does not. */
function holds(text: string | undefined): boolean {
  const said = (text ?? '').trim()
  return said !== '' && said !== '[]'
}

/**
 * **Form to Typed**: the form's draft as text — the starting draft's lines in
 * its order with the form's values, then every other column that holds a
 * value, its currency or unit beside it. A link the form picked is written by
 * the name `labels` gives it.
 */
export function formAsText(
  declaration: FormatDeclaration,
  draft: RowDraft,
  start: RowDraft,
  options: { readonly view?: InputShape | undefined; readonly labels?: ReadonlyMap<string, string> | undefined } = {},
): string {
  const keys = new Set(typedKeys(declaration, options.view))
  const ordered: Record<string, string> = {}
  for (const key of Object.keys(start)) if (keys.has(key)) ordered[key] = draft[key] ?? ''
  for (const column of declaration.columns) {
    if (!keys.has(column.name) || Object.hasOwn(ordered, column.name) || !holds(draft[column.name])) continue
    ordered[column.name] = draft[column.name] ?? ''
    const companion = companionKeyOf(column)
    if (companion !== undefined && keys.has(companion)) ordered[companion] = draft[companion] ?? ''
  }
  return typedText(declaration, [ordered], options)
}

/**
 * **Typed to Form**, and an entry as the write is handed it: where the form
 * starts, with every key the text may hold set to what the entry typed — and
 * empty where it typed nothing, as clearing its field would leave it (D-651).
 */
export function entryAsDraft(
  declaration: FormatDeclaration,
  base: RowDraft,
  typed: RowDraft | undefined,
  view: InputShape | undefined,
): RowDraft {
  const next: Record<string, string> = { ...base }
  for (const key of typedKeys(declaration, view)) next[key] = typed?.[key] ?? ''
  return next
}

/**
 * The reader's problems drawn now: every one once Add has been pressed, and
 * before it none about a column nobody typed or a line left empty.
 */
export function shownProblems(problems: readonly ReadProblem[], tried: boolean): readonly ReadProblem[] {
  if (tried) return problems
  return problems.filter((each) => each.kind !== 'missing' && !(each.kind === 'value' && each.at.to === each.at.from))
}

/** A whole-text range as a line and the columns on it, as the editor takes a span. */
function onItsLine(starts: readonly number[], range: TypedRange): { readonly line: number; readonly from: number; readonly to: number } {
  const start = starts[range.line - 1] ?? 0
  return { line: range.line, from: range.from - start, to: range.to - start }
}

/** An empty span at the end of the line a range starts on: where a sentence about the line goes, underlining nothing. */
function atLineEnd(text: string, starts: readonly number[], range: TypedRange): { readonly line: number; readonly from: number; readonly to: number } {
  const start = starts[range.line - 1] ?? 0
  const end = text.indexOf('\n', start)
  const length = (end === -1 ? text.length : end) - start
  return { line: range.line, from: length, to: length }
}

/**
 * **The reader's spans as the editor paints them**: each typed column's name
 * and value, and each problem drawn — at its value, or for one about the
 * entry at its first line's end — with the sentence `say` gives it.
 */
export function editorPaint(
  text: string,
  reading: TypedReading,
  shown: readonly ReadProblem[],
  later: readonly LaterProblem[],
  say: (problem: ReadProblem) => string,
): { readonly marks: readonly TypedMark[]; readonly problems: readonly TypedProblem[] } {
  const starts = lineStarts(text)
  const marks: TypedMark[] = reading.entries.flatMap((entry) =>
    entry.fields.flatMap((field): TypedMark[] => [
      { ...onItsLine(starts, field.name), kind: 'name' },
      { ...onItsLine(starts, field.value), kind: 'value' },
    ]),
  )
  const problems: TypedProblem[] = shown.map((each) => ({
    ...(each.kind === 'missing' || each.at.to === each.at.from ? atLineEnd(text, starts, each.at) : onItsLine(starts, each.at)),
    sentence: say(each),
  }))
  for (const each of later) {
    const entry = reading.entries[each.entry]
    if (entry === undefined) continue
    const field = each.column === undefined ? undefined : entry.fields.find((one) => one.key === each.column)
    const span = field === undefined || field.value.to === field.value.from ? atLineEnd(text, starts, field?.value ?? entry.at) : onItsLine(starts, field.value)
    problems.push({ ...span, sentence: each.reason })
  }
  return { marks, problems }
}

/**
 * **What may come next at the cursor**, as the editor's list takes it: the
 * reader's suggestions narrowed by what is typed since they start (the editor
 * leaves narrowing to its caller), a link's rows by name as the form's
 * ChoiceField reads them, each with a quieter word from `detail`.
 */
export function typedSuggest(
  declaration: FormatDeclaration,
  view: InputShape | undefined,
  text: string,
  cursor: number,
  rowsOf: (target: string) => readonly LinkChoice[],
  detail: (key: string, required: boolean | undefined) => string | undefined,
): TypedSuggestions | null {
  const found = suggestionsAt(declaration, text, cursor, { view })
  if (found.kind === 'none' || found.from > cursor) return null
  // What is typed so far of the word being put in — inside a list, after its last comma.
  const typed = text
    .slice(found.from, cursor)
    .replace(/^.*[[,]\s*/, '')
    .replace(/^[\s"]+/, '')
    .toLowerCase()
  if (found.kind === 'list') {
    const options = found.items
      .filter((each) => typed === '' || each.label.toLowerCase().startsWith(typed))
      .map((each) => ({ label: each.label, insert: each.insert, detail: detail(each.label, each.required) }))
    return options.length === 0 ? null : { from: found.from, options }
  }
  const rows = rowsOf(found.target).filter(
    (each) => typed === '' || each.label.toLowerCase().includes(typed) || (each.title ?? '').toLowerCase().includes(typed),
  )
  const titles = new Map(rows.map((each) => [each.label, each.title]))
  const options = rowSuggestions(
    found,
    rows.map((each) => each.label),
  ).map((each) => ({ label: each.label, insert: each.insert, detail: titles.get(each.label) }))
  return options.length === 0 ? null : { from: found.from, options }
}
