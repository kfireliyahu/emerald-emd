/**
 * **A new format, Typed, on a screen** — M65 U5, D-647, D-648, D-655. What the
 * new-format screen's Typed view needs that is neither the reader
 * (`typedFormat.ts`, which knows the text) nor the editor (`TypedEditor`, which
 * knows nothing of formats): the one draft as text and back, the reader's
 * spans as the editor paints them, its suggestions as the editor's list takes
 * them, and the refusal of a second format. Pure, and no React.
 *
 * **The reader counts lines from 0 and the editor from 1** (D-653): every span
 * here goes through `onItsLine`, and nothing else turns one into the other.
 *
 * **This screen makes one format** (D-655): a second name line in the text is
 * refused at that line, and Form refuses to take a text holding two. Several
 * formats in one text are the tool's (`declare_format text:`, M65 U6).
 */

import { declarationOf, newDraft, pruned, type FormatDraft } from '@/domain/format/draft.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import {
  formatText,
  readTypedFormats,
  typedSuggestions,
  type TypedOptions,
  type TypedReading,
  type TypedSuggestion as ReaderSuggestion,
  type TypedWord,
} from '@/domain/format/typedFormat.ts'
import type { TypedMark, TypedMarkKind, TypedProblem, TypedSuggestions } from '@/ui/components/TypedEditor.tsx'
import { lineStarts } from '@/ui/components/typedSpans.ts'

/** What a word of the spelling is painted as (D-648): a name strong, a type or a word quiet, the rest ink. */
const PAINT: Readonly<Record<TypedWord['role'], TypedMarkKind>> = {
  NAME: 'name',
  TYPE: 'word',
  WORD: 'word',
  TITLE: 'value',
  VALUE: 'value',
  NOTE: 'value',
  EXPRESSION: 'value',
}

/** A problem the reader found, or the screen's own, by whole-text offsets on a 0-based line. */
export interface ScreenProblem {
  readonly line: number
  readonly from: number
  readonly to: number
  readonly message: string
}

/** A whole-text span on a 0-based line, as the editor takes it: a 1-based line and columns on it. */
function onItsLine(starts: readonly number[], line: number, from: number, to: number): { readonly line: number; readonly from: number; readonly to: number } {
  const start = starts[line] ?? 0
  return { line: line + 1, from: from - start, to: to - start }
}

/**
 * **One format here**: each name line after the first, refused at that line in
 * the sentence `say` gives it (the screen's, through `t()`).
 */
export function secondFormats(reading: TypedReading, say: (name: string) => string): readonly ScreenProblem[] {
  return reading.formats.slice(1).flatMap((format): ScreenProblem[] => {
    const line = reading.lines.find((each) => each.line === format.line)
    if (line === undefined) return []
    return [{ line: line.line, from: line.from, to: line.to, message: say(format.draft.name) }]
  })
}

/**
 * The reader with the screen's own refusal, and the cursor's line held back
 * as unfinished (D-219, D-648): what is drawn now, and what holds Create.
 */
export function readNewFormat(
  text: string,
  options: TypedOptions,
  sayTwice: (name: string) => string,
): { readonly reading: TypedReading; readonly shown: readonly ScreenProblem[]; readonly held: number } {
  const reading = readTypedFormats(text, options)
  const cursor = options.cursor
  const starts = lineStarts(text)
  const cursorLine = cursor === undefined ? undefined : starts.filter((start) => start <= cursor).length - 1
  const second = secondFormats(reading, sayTwice)
  const shown = [...reading.problems, ...second.filter((each) => each.line !== cursorLine)].sort((a, b) => a.line - b.line)
  const unfinished = reading.unfinished.length + second.filter((each) => each.line === cursorLine).length
  return { reading, shown, held: shown.length + unfinished }
}

/**
 * **The reader's spans as the editor paints them**: each word by its role,
 * quietly (D-648), and each problem on its line with its sentence under it.
 */
export function formatPaint(
  text: string,
  reading: TypedReading,
  shown: readonly ScreenProblem[],
): { readonly marks: readonly TypedMark[]; readonly problems: readonly TypedProblem[] } {
  const starts = lineStarts(text)
  const marks: TypedMark[] = reading.lines.flatMap((line) =>
    line.words.map((word) => ({ ...onItsLine(starts, line.line, word.from, word.to), kind: PAINT[word.role] })),
  )
  const problems: TypedProblem[] = shown.map((each) => ({
    ...onItsLine(starts, each.line, each.from, each.to),
    sentence: each.message,
  }))
  return { marks, problems }
}

/**
 * **What may come next at the cursor**, as the editor's list takes it (D-648):
 * after a name the types, after a type its words, after `to` the formats,
 * in a computed line the columns — the English word put in, and beside it
 * what `detail` says of it in the reader's language.
 */
export function formatSuggest(
  text: string,
  cursor: number,
  options: Omit<TypedOptions, 'cursor'>,
  detail: (suggestion: ReaderSuggestion) => string | undefined,
): TypedSuggestions | null {
  const found = typedSuggestions(text, cursor, options)
  if (found === undefined || found.from > cursor || found.items.length === 0) return null
  return {
    from: found.from,
    options: found.items.map((each) => ({ label: each.insert, insert: each.insert, detail: detail(each) })),
  }
}

/** The draft the text makes: its first format's, with nothing revised, or an empty one when it holds none. */
export function draftOfText(reading: TypedReading): FormatDraft {
  const first = reading.formats[0]
  if (first === undefined) return newDraft()
  // A new format revises nothing: what is carried came from the form's own draft (D-652).
  return { ...first.draft, revising: undefined }
}

/**
 * **Form to Typed**: the form's draft as text — its name line, a column a
 * line, then its computed columns — without the columns still blank. A draft
 * with nothing in it is an empty text; a title no table name can be read off
 * is written as it is, for the reader to say so at its line.
 */
export function textOfDraft(draft: FormatDraft): string {
  const kept = pruned(draft)
  const named = kept.columns.length > 0 || (kept.derived ?? []).some((each) => each.name.trim() !== '')
  if (kept.name.trim() === '' && kept.title.trim() === '' && !named) return ''
  const declaration = declarationOf(kept)
  if (declaration.name !== '') return formatText(declaration)
  return formatText({ ...declaration, name: declaration.title }).replace(/^[^\n]*/, declaration.title)
}

/**
 * What the form adds that the lines cannot say — claims, totals and the rest
 * (D-652) — counted, for one sentence beside the text.
 */
export function keptCount(draft: FormatDraft): number {
  return (
    draft.identities.length +
    draft.aggregates.length +
    (draft.rollups?.length ?? 0) +
    (draft.constraints?.length ?? 0) +
    (draft.ruleSets?.length ?? 0) +
    (draft.notes.trim() === '' ? 0 : 1)
  )
}

/**
 * What the reader carries from the form's draft when the text is read: the
 * draft as a declaration, when it holds something the lines cannot say and no
 * format of the document has its name (a revised name would hide a duplicate).
 */
export function carriedFrom(draft: FormatDraft, others: readonly FormatDeclaration[]): FormatDeclaration | undefined {
  if (keptCount(draft) === 0) return undefined
  const declaration = declarationOf(pruned(draft))
  if (declaration.name === '' || others.some((each) => each.name === declaration.name)) return undefined
  return declaration
}
