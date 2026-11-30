import { useCallback, useMemo, useState } from 'react'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import type { InputShape } from '@/domain/format/inputView.ts'
import { readTyped, type TypedProblem as ReadProblem, type TypedReading } from '@/domain/format/typed.ts'
import type { UnitTable } from '@/domain/format/unit.ts'
import { entryLabel } from '@/domain/format/view.ts'
import { useT, type Translate } from '@/i18n/current.ts'
import type { MessageKey } from '@/i18n/catalogue.ts'
import { companionKeyOf } from '@/domain/format/row.ts'
import type { Suggest, TypedMark, TypedProblem } from '@/ui/components/TypedEditor.tsx'

import type { LinkChoice } from './linkTargets.ts'
import { editorPaint, shownProblems, typedSuggest, type LaterProblem } from './typedEntries.ts'

/** The types the catalogue has a screen word for (`formats.type.*.shown`). */
export const WORDED: ReadonlySet<string> = new Set([
  'text', 'integer', 'real', 'date', 'boolean', 'enum', 'money', 'link', 'links', 'enums',
  'quantity', 'decimal', 'percent', 'month', 'time', 'elsewhere', 'file', 'instant',
])

/** No problems found by a write: one list, so nothing repaints for it. */
const NONE: readonly LaterProblem[] = []

/** A sentence only the text gets wrong, in the screen's language; the engine's own as it said it. */
function problemWords(declaration: FormatDeclaration, view: InputShape | undefined, problem: ReadProblem, t: Translate): string {
  const column = problem.column === undefined ? undefined : declaration.columns.find((each) => each.name === problem.column)
  if (column === undefined) return problem.reason
  if (problem.kind === 'twice') return t('formats.typed.twice', { column: column.name })
  if (problem.kind === 'view' && view !== undefined) {
    return t(Object.hasOwn(view.defaults, column.name) ? 'formats.typed.sets' : 'formats.typed.leavesOut', { column: column.name })
  }
  return problem.reason
}

/** What a suggestion is, in the reader's language (D-647): a column's type and whether it is required, a currency or a unit. */
function detailOf(declaration: FormatDeclaration, key: string, required: boolean | undefined, t: Translate): string | undefined {
  const column = declaration.columns.find((each) => each.name === key)
  if (column !== undefined) {
    const type = WORDED.has(column.type) ? t(`formats.type.${column.type}.shown` as MessageKey) : column.type
    return required === true ? `${type} · ${t('formats.typed.required')}` : type
  }
  const owner = declaration.columns.find((each) => companionKeyOf(each) === key)
  if (owner === undefined) return undefined
  return t(owner.type === 'money' ? 'formats.sheet.currency' : 'formats.sheet.unitOf', { name: entryLabel(owner) })
}

/**
 * **Typed's state on a screen** (M65 U3, D-647, D-651): the text read as the
 * person types — the line under the cursor held back as unfinished — what is
 * drawn of its problems, the editor's marks and suggestions, and the problems
 * the write found once the reader had none, kept only while the text they were
 * found in stands. The text itself is the caller's, so switching to Form and
 * back keeps it on the one draft.
 */
export function useTypedEntries({
  declaration,
  view,
  today,
  units,
  links,
  text,
}: {
  readonly declaration: FormatDeclaration
  readonly view: InputShape | undefined
  readonly today: string
  readonly units: UnitTable
  readonly links: ReadonlyMap<string, readonly LinkChoice[]>
  readonly text: string
}): {
  readonly reading: TypedReading
  readonly suggest: Suggest
  readonly marks: readonly TypedMark[]
  readonly problems: readonly TypedProblem[]
  readonly onCursor: (cursor: number | undefined) => void
  /** Problems drawn now: Add stays off while there is one. */
  readonly standing: number
  /** Add pressed: everything said from now on, and the text read whole, no line held back. */
  readonly begin: () => TypedReading
  /** What the write refused, said at its lines until the text changes. */
  readonly refuse: (later: readonly LaterProblem[]) => void
  /** Added: back to saying nothing until Add is pressed again. */
  readonly reset: () => void
} {
  const t = useT()
  const [cursor, setCursor] = useState<number | undefined>(undefined)
  const [tried, setTried] = useState(false)
  const [later, setLater] = useState<{ readonly text: string; readonly problems: readonly LaterProblem[] } | undefined>(undefined)
  const viewKey = JSON.stringify(view ?? null)

  const reading = useMemo(
    () => readTyped(declaration, text, { today, view, cursor, units }),
    // The view by what it holds: a width dragged makes a new object and changes nothing typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [declaration, text, today, viewKey, cursor, units],
  )
  const shown = useMemo(() => shownProblems(reading.problems, tried), [reading, tried])
  const found = later !== undefined && later.text === text ? later.problems : NONE
  const { marks, problems } = useMemo(
    () => editorPaint(text, reading, shown, found, (problem) => problemWords(declaration, view, problem, t)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, reading, shown, found, t],
  )
  const suggest = useCallback<Suggest>(
    (now, at) => typedSuggest(declaration, view, now, at, (target) => links.get(target) ?? [], (key, required) => detailOf(declaration, key, required, t)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [declaration, viewKey, links, t],
  )

  return {
    reading,
    suggest,
    marks,
    problems,
    onCursor: setCursor,
    standing: problems.length,
    begin: () => {
      setTried(true)
      // Nothing is held back once Add is pressed, Ctrl+Enter from the line being typed too.
      setCursor(undefined)
      return readTyped(declaration, text, { today, view, units })
    },
    refuse: (problems) => setLater({ text, problems }),
    reset: () => {
      setTried(false)
      setLater(undefined)
    },
  }
}
