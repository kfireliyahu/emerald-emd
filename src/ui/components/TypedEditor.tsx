import { useEffect, useId, useRef, useState } from 'react'

import { Bidi } from '@/ui/Bidi.tsx'

import type { Suggest, TypedEditorHandle } from './typedEditorView.ts'
import type { TypedMark, TypedProblem } from './typedSpans.ts'

export type { Suggest, TypedSuggestion, TypedSuggestions } from './typedEditorView.ts'
export type { TypedMark, TypedMarkKind, TypedProblem } from './typedSpans.ts'

type EditorModule = typeof import('./typedEditorView.ts')

let loading: Promise<EditorModule> | undefined

/** One empty list, so a caller with no marks or problems does not repaint on every render. */
const NONE: readonly never[] = []

/** The editor component arrives the first time an editor is shown, and once (D-650). */
function loadEditor(): Promise<EditorModule> {
  loading ??= import('./typedEditorView.ts')
  return loading
}

/**
 * **Typing lines, with suggestions at the cursor** (M65 U2, D-648, D-650): the
 * kit's typed editor. It knows nothing of formats. The caller hands it the
 * text and takes each change; a function from the text and the cursor to what
 * may be typed there; the problems, each a line, a span and a sentence; and the
 * spans to colour as a name, a value or a word.
 *
 * - **Quiet colouring**: a name in strong ink, a value in ink, a word in
 *   `ink-secondary`, and `negative` only for a problem, whose sentence sits
 *   under its line, so colour is never the only carrier.
 * - **The keys are `ChoiceField`'s** while the list is open: arrows move, Enter
 *   or Tab takes, Esc closes it. With no list open Tab moves focus on and never
 *   traps, and Esc is left to whatever holds the field.
 * - **Nothing of it is in the first paint**: the editor component is a chunk of
 *   its own (`typedEditorView.ts`), imported the first time one is shown and
 *   served by the app itself, so offline holds and a person who never types
 *   pays nothing. Until it arrives the text is shown as it is, in the same box.
 *
 * `cursor` and `openSuggestions` are the specimen's: where the cursor starts,
 * and the list drawn open there without focus.
 */
export function TypedEditor({
  text,
  onText,
  onCursor,
  label,
  suggest,
  marks = NONE,
  problems = NONE,
  cursor,
  openSuggestions = false,
}: {
  readonly text: string
  readonly onText: (text: string) => void
  /** Where the cursor is as it moves, and nothing once the field is left: a reader holds back the line being typed. */
  readonly onCursor?: ((cursor: number | undefined) => void) | undefined
  /** The field's name, said by a screen reader; the caller draws any visible label. */
  readonly label: string
  readonly suggest?: Suggest | undefined
  readonly marks?: readonly TypedMark[]
  readonly problems?: readonly TypedProblem[]
  readonly cursor?: number | undefined
  readonly openSuggestions?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<TypedEditorHandle | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const describedBy = useId()
  const latest = useRef({ text, onText, onCursor, label, suggest, marks, problems })
  latest.current = { text, onText, onCursor, label, suggest, marks, problems }

  useEffect(() => {
    let gone = false
    void loadEditor().then((module) => {
      if (gone || host.current === null) return
      const now = latest.current
      editor.current = module.createTypedEditor(host.current, {
        ...now,
        onText: (next) => latest.current.onText(next),
        onCursor: (at) => latest.current.onCursor?.(at),
        describedBy,
        cursor,
        openSuggestions,
      })
      setReady(true)
    })
    return () => {
      gone = true
      editor.current?.destroy()
      editor.current = undefined
    }
    // Made once; what changes after is handed over by the effect below.
  }, [])

  useEffect(() => {
    editor.current?.update({ text, label, suggest, marks, problems })
  }, [text, label, suggest, marks, problems, ready])

  return (
    <div className="fc-typed-field">
      <div ref={host} aria-busy={!ready} />
      {!ready && (
        <div className="fc-typed-waiting" dir="ltr" aria-hidden="true">
          {text.split('\n').map((line, index) => (
            <div key={index} className="fc-typed-waiting-line">
              <Bidi>{line}</Bidi>
            </div>
          ))}
        </div>
      )}
      <ul id={describedBy} className="sr-only">
        {problems.map((problem, index) => (
          <li key={`${String(problem.line)}-${String(index)}`}>
            <Bidi>{problem.sentence}</Bidi>
          </li>
        ))}
      </ul>
    </div>
  )
}
