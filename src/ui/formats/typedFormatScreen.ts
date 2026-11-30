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
import { declarationChangeRefusal, refusedPackColumn } from '@/domain/format/owner.ts'
import type { ReconcilePlan } from '@/domain/format/reconcile.ts'
import {
  formatText,
  readTypedFormats,
  typedSuggestions,
  type TypedLine,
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

/* ------------------------------------------------- an existing format, typed */

/**
 * **An existing format as text** (M65 U7, D-656): the draft being changed —
 * the stored one, or what Form has changed so far — without its blank columns.
 */
export function existingText(draft: FormatDraft): string {
  return formatText(declarationOf(pruned(draft)))
}

/** The sentences an existing format's text is refused in, the screen's through `t()`. */
export interface ExistingSays {
  /** The name line names another format: `now` in place of its own. */
  readonly name: (now: string) => string
  /** A second name line. */
  readonly second: (name: string) => string
}

/** An existing format read from its text: what is painted, what is said, and the draft it makes. */
export interface ExistingReading {
  /** The text as typed: what is painted. */
  readonly painted: TypedReading
  /** Read under the format's own name, whatever the name line says: the lines' problems and the draft. */
  readonly reading: TypedReading
  /** The draft the text makes, or nothing while it holds no name line. */
  readonly draft: FormatDraft | undefined
  readonly shown: readonly ScreenProblem[]
  /** What holds Save: the problems shown and the line being typed. */
  readonly held: number
}

/**
 * **An existing format, typed** (M65 U7, D-647 (7), D-656). The text is read
 * against the format it revises, so what the short spelling cannot say —
 * claims, totals, rollups, row constraints, rule sets, the prose and the
 * pack's hold — is carried, never dropped (D-652). Three things are refused at
 * their line here, on top of the reader's own:
 *
 * - **The name line** names the format and is not edited (D-219): another
 *   name is refused there, and the draft is read under the format's own name,
 *   so the claims are still carried and the plan is still this format's.
 * - **A second name line**: this screen changes one format.
 * - **A pack's column changed or dropped** (D-269): the reader says it at the
 *   name line, since a format-wide problem has no column; it moves to the
 *   column's line, or for a column gone, to the line that took its place.
 */
export function readExistingFormat(
  text: string,
  before: FormatDeclaration,
  options: TypedOptions,
  says: ExistingSays,
): ExistingReading {
  const revising = { ...options, revising: [before] }
  const painted = readTypedFormats(text, revising)
  const first = painted.formats[0]
  const nameLine = first === undefined ? undefined : painted.lines.find((each) => each.line === first.line)
  const nameWord = nameLine?.words.find((each) => each.role === 'NAME')
  const renamed = first !== undefined && nameWord !== undefined && first.draft.name !== before.name
  const reading =
    renamed && nameWord !== undefined
      ? readTypedFormats(text.slice(0, nameWord.from) + before.name + text.slice(nameWord.to), revising)
      : painted
  const draft = reading.formats[0]?.draft
  const cursor = options.cursor
  const cursorLine =
    cursor === undefined ? undefined : painted.lines.find((each) => each.from <= cursor && cursor <= each.to)?.line

  const own: ScreenProblem[] = []
  if (renamed && nameLine !== undefined && first !== undefined) {
    own.push({ line: nameLine.line, from: nameLine.from, to: nameLine.to, message: says.name(first.draft.name) })
  }
  const second = secondFormats(painted, says.second)

  // A problem on the name line is drawn over the line as typed: the reading
  // under the format's own name has other offsets there.
  const onName = (problem: ScreenProblem): ScreenProblem =>
    nameLine !== undefined && problem.line === nameLine.line ? { ...problem, from: nameLine.from, to: nameLine.to } : problem
  let found: readonly ScreenProblem[] = [...reading.problems, ...reading.unfinished].map(onName)
  if (draft !== undefined) {
    const after = declarationOf(draft)
    const owned = declarationChangeRefusal(before, after)
    const column = refusedPackColumn(before, after)
    if (owned !== undefined && column !== undefined) {
      const line = column.gone ? lineTaking(before, draft, reading, column.name) : columnLine(draft, reading, column.name)
      if (line !== undefined) {
        found = found.map((each) =>
          each.message === owned ? { line: line.line, from: line.from, to: line.to, message: owned } : each,
        )
      }
    }
  }
  const all = [...found, ...own, ...second]
  const shown = all.filter((each) => each.line !== cursorLine).sort((a, b) => a.line - b.line)
  return { painted, reading, draft, shown, held: all.length }
}

/** The line a column of the draft is on, by its name. */
function columnLine(draft: FormatDraft, reading: TypedReading, name: string): TypedLine | undefined {
  const key = draft.columns.find((each) => each.name.trim() === name)?.key
  return key === undefined ? undefined : reading.lines.find((each) => each.key === key)
}

/**
 * **The line that took a column's place**: a column the format did not have,
 * where the gone one was — its line renamed, read as one dropped and one added
 * (D-652) — or nothing, when its line was taken out.
 */
function lineTaking(
  before: FormatDeclaration,
  draft: FormatDraft,
  reading: TypedReading,
  name: string,
): TypedLine | undefined {
  const at = before.columns.findIndex((each) => each.name === name)
  const now = at === -1 ? undefined : draft.columns[at]
  if (now === undefined || before.columns.some((each) => each.name === now.name.trim())) return undefined
  return reading.lines.find((each) => each.key === now.key)
}

/**
 * **The plan's refusals at their lines** (M65 U7, D-656): a refusal of a
 * column the text still has, at that column's line; a column that holds rows
 * and is gone, at the line that took its place with `renamed` after it — a
 * rename is Form's, where it keeps the values — or at the name line when its
 * line was taken out. `said` is every refusal drawn, for the panel to hold
 * Save on without saying it twice.
 */
export function refusalLines(
  plan: ReconcilePlan | undefined,
  before: FormatDeclaration,
  read: ExistingReading,
  renamed: (column: string) => string,
): { readonly shown: readonly ScreenProblem[]; readonly said: ReadonlySet<string> } {
  const draft = read.draft
  const first = read.reading.formats[0]
  const nameLine = first === undefined ? undefined : read.reading.lines.find((each) => each.line === first.line)
  if (plan === undefined || draft === undefined || nameLine === undefined) return { shown: [], said: new Set() }
  const shown: ScreenProblem[] = []
  const said = new Set<string>()
  for (const refusal of plan.refusals) {
    const line = columnLine(draft, read.reading, refusal.column)
    const taking =
      line === undefined && refusal.reason === 'DROP_WITH_DATA'
        ? lineTaking(before, draft, read.reading, refusal.column)
        : undefined
    const at = line ?? taking ?? nameLine
    shown.push({
      line: at.line,
      from: at.from,
      to: at.to,
      message: taking === undefined ? refusal.detail : `${refusal.detail} ${renamed(refusal.column)}`,
    })
    said.add(refusal.detail)
  }
  return { shown, said }
}

/**
 * **The text's draft on the keys the screen already has** (M65 U7): each
 * column and computed column the text names as the draft did keeps that one's
 * key, so a column unchanged is not read as dropped and added, and a rename
 * made in Form before Typed was chosen stays a rename. A name the draft did
 * not have is a new column, on a key of its own.
 */
export function onKeysOf(read: FormatDraft, base: FormatDraft): FormatDraft {
  const columns = new Map(base.columns.map((each) => [each.name.trim(), each.key]))
  const derived = new Map((base.derived ?? []).map((each) => [each.name.trim(), each.key]))
  const take = (keys: Map<string, string>, name: string, key: string): string => {
    const kept = keys.get(name.trim())
    if (kept === undefined) return key
    keys.delete(name.trim())
    return kept
  }
  return {
    ...read,
    columns: read.columns.map((each) => ({ ...each, key: take(columns, each.name, each.key) })),
    ...(read.derived === undefined
      ? {}
      : { derived: read.derived.map((each) => ({ ...each, key: take(derived, each.name, each.key) })) }),
  }
}
