import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  moveCompletionSelection,
  startCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import { history, historyKeymap, standardKeymap } from '@codemirror/commands'
import { Annotation, Compartment, EditorState, Prec, StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view'

import { placeMarks, placeProblems, type TypedMark, type TypedProblem } from './typedSpans.ts'

/**
 * **The typed editor's insides** (M65 U2, D-650): the open-source editor
 * component the kit's `TypedEditor` draws with, set up the way D-648 asks. This
 * file is the only one that imports it, and `TypedEditor.tsx` reaches it
 * through a dynamic `import()`, so it is a chunk of its own that nobody who
 * never types fetches, served by the app like every other chunk (D-124).
 *
 * - **Suggestions at the cursor** are the component's own list, asked of the
 *   caller's function on every keystroke and never filtered here: the caller
 *   knows what fits. Its keys are `ChoiceField`'s — arrows move, Enter or Tab
 *   takes, Esc closes — and with no list open Tab is the browser's, so focus
 *   moves on and is never trapped, and Esc goes to whatever holds the field.
 * - **Quiet colouring**: the caller's spans become classes (`tokens.css`), and
 *   a problem's sentence is a line of its own under the line it is about.
 * - **A name or a value takes its direction from its first strong letter**
 *   (an isolate the component's cursor understands), so a Hebrew value sits
 *   whole inside a left-to-right line.
 * - **Its own undo and redo**, the system's input method, and no animation of
 *   its own: the caret is the browser's, not a drawn one that blinks.
 */

export interface TypedSuggestion {
  /** What the list shows, and what is typed when it is taken, unless `insert` says otherwise. */
  readonly label: string
  /** A quieter word beside it: what the suggestion is, in the reader's language. */
  readonly detail?: string | undefined
  readonly insert?: string | undefined
}

export interface TypedSuggestions {
  /** Where the text a suggestion replaces starts; it runs to the cursor. */
  readonly from: number
  readonly options: readonly TypedSuggestion[]
}

export type Suggest = (text: string, cursor: number) => TypedSuggestions | null | undefined

export interface TypedEditorOptions {
  readonly text: string
  readonly onText: (text: string) => void
  /** Where the cursor is after each change or move, and nothing once the field is left (M65 U3). */
  readonly onCursor?: ((cursor: number | undefined) => void) | undefined
  readonly label: string
  readonly suggest?: Suggest | undefined
  readonly marks: readonly TypedMark[]
  readonly problems: readonly TypedProblem[]
  /** The id of what says the problems to a screen reader. */
  readonly describedBy: string
  readonly cursor?: number | undefined
  readonly openSuggestions?: boolean | undefined
}

export interface TypedEditorHandle {
  update(next: Pick<TypedEditorOptions, 'text' | 'label' | 'suggest' | 'marks' | 'problems'>): void
  focus(): void
  destroy(): void
}

/** A transaction that carries the caller's text in, which is not the person typing. */
const fromCaller = Annotation.define<boolean>()

const paint = StateEffect.define<{ readonly marks: readonly TypedMark[]; readonly problems: readonly TypedProblem[] }>()

class Sentence extends WidgetType {
  constructor(readonly sentence: string) {
    super()
  }

  override eq(other: Sentence): boolean {
    return other.sentence === this.sentence
  }

  toDOM(): HTMLElement {
    const line = document.createElement('div')
    line.className = 'fc-typed-sentence'
    // The sentence may quote a Hebrew value; its direction is its own.
    line.dir = 'auto'
    // Said once, by the list the field is described by, not again as the
    // reader walks the lines.
    line.setAttribute('aria-hidden', 'true')
    line.textContent = this.sentence
    return line
  }

  override ignoreEvent(): boolean {
    return true
  }
}

// `dir="auto"` isolates the span in the page; `bidiIsolate: null` tells the
// component's cursor it is an isolate whose direction is its first strong letter.
const MARK = {
  name: Decoration.mark({ class: 'fc-typed-name', attributes: { dir: 'auto' }, bidiIsolate: null }),
  value: Decoration.mark({ class: 'fc-typed-value', attributes: { dir: 'auto' }, bidiIsolate: null }),
  word: Decoration.mark({ class: 'fc-typed-word', attributes: { dir: 'auto' }, bidiIsolate: null }),
} as const
const PROBLEM = Decoration.mark({ class: 'fc-typed-problem' })

interface Painted {
  readonly decorations: DecorationSet
  readonly isolates: DecorationSet
}

function painted(text: string, marks: readonly TypedMark[], problems: readonly TypedProblem[]): Painted {
  const isolates = placeMarks(text, marks).map((each) => MARK[each.kind].range(each.from, each.to))
  const flagged = placeProblems(text, problems).flatMap((each) => [
    ...(each.to > each.from ? [PROBLEM.range(each.from, each.to)] : []),
    Decoration.widget({ widget: new Sentence(each.sentence), block: true, side: 1 }).range(each.lineEnd),
  ])
  return { decorations: Decoration.set([...isolates, ...flagged], true), isolates: Decoration.set(isolates, true) }
}

const paintField = StateField.define<Painted>({
  create: () => ({ decorations: Decoration.none, isolates: Decoration.none }),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(paint)) return painted(transaction.state.doc.toString(), effect.value.marks, effect.value.problems)
    }
    // Between a keystroke and the caller's next spans, what was painted moves with the text.
    if (!transaction.docChanged) return value
    return { decorations: value.decorations.map(transaction.changes), isolates: value.isolates.map(transaction.changes) }
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.bidiIsolatedRanges.from(field, (value) => value.isolates),
  ],
})

/** `ChoiceField`'s keys, over every other binding while the list is open; each passes when it is not. */
const listKeys = Prec.highest(
  keymap.of([
    { key: 'ArrowDown', run: moveCompletionSelection(true) },
    { key: 'ArrowUp', run: moveCompletionSelection(false) },
    { key: 'PageDown', run: moveCompletionSelection(true, 'page') },
    { key: 'PageUp', run: moveCompletionSelection(false, 'page') },
    { key: 'Enter', run: acceptCompletion },
    { key: 'Tab', run: acceptCompletion },
    // Closing the list is the field's Esc, and not the panel's that holds it.
    { key: 'Escape', run: closeCompletion, stopPropagation: true },
    { key: 'Ctrl-Space', run: startCompletion },
  ]),
)

const normal = (text: string): string => text.replace(/\r\n?/g, '\n')

export function createTypedEditor(parent: HTMLElement, options: TypedEditorOptions): TypedEditorHandle {
  let current = options
  const attributes = new Compartment()
  const contentAttributes = (label: string) =>
    EditorView.contentAttributes.of({
      'aria-label': label,
      'aria-describedby': options.describedBy,
      spellcheck: 'false',
      autocorrect: 'off',
      autocapitalize: 'off',
    })

  const source = (context: CompletionContext): CompletionResult | null => {
    const found = current.suggest?.(context.state.doc.toString(), context.pos)
    if (found === null || found === undefined || found.options.length === 0) return null
    return {
      from: Math.min(Math.max(found.from, 0), context.pos),
      to: context.pos,
      filter: false,
      options: found.options.map((each) => ({
        label: each.label,
        ...(each.detail === undefined ? {} : { detail: each.detail }),
        apply: each.insert ?? each.label,
      })),
    }
  }

  const text = normal(options.text)
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      selection: { anchor: Math.min(Math.max(options.cursor ?? text.length, 0), text.length) },
      extensions: [
        history(),
        listKeys,
        keymap.of([...standardKeymap, ...historyKeymap]),
        autocompletion({
          override: [source],
          defaultKeymap: false,
          icons: false,
          // The specimen draws the list open beside other open lists, with no focus.
          closeOnBlur: options.openSuggestions !== true,
          // What opens enters by a class (`tokens.css`), which reduced motion stills.
          tooltipClass: () => 'fc-pop-enter fc-typed-list',
        }),
        EditorView.lineWrapping,
        // The spelling's words are English in every language (D-647), so the
        // line runs left to right even in a Hebrew window.
        EditorView.editorAttributes.of({ class: 'fc-typed', dir: 'ltr' }),
        attributes.of(contentAttributes(options.label)),
        paintField,
        EditorView.updateListener.of((update) => {
          // The cursor first, so a caller that holds back the line being typed
          // reads the new text with the cursor that belongs to it.
          if (update.focusChanged && !update.view.hasFocus) current.onCursor?.(undefined)
          else if (update.view.hasFocus && (update.selectionSet || update.docChanged || update.focusChanged)) {
            current.onCursor?.(update.state.selection.main.head)
          }
          if (!update.docChanged) return
          if (update.transactions.some((each) => each.annotation(fromCaller) === true)) return
          current.onText(update.state.doc.toString())
        }),
      ],
    }),
  })
  view.dispatch({ effects: paint.of({ marks: options.marks, problems: options.problems }) })
  if (options.openSuggestions === true) startCompletion(view)

  return {
    update(next) {
      const label = current.label
      current = { ...current, ...next }
      const incoming = normal(next.text)
      const effects: StateEffect<unknown>[] = [paint.of({ marks: next.marks, problems: next.problems })]
      if (next.label !== label) effects.push(attributes.reconfigure(contentAttributes(next.label)))
      if (incoming !== view.state.doc.toString()) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: incoming },
          annotations: [fromCaller.of(true), Transaction.addToHistory.of(false)],
        })
      }
      view.dispatch({ effects })
    },
    focus() {
      view.focus()
    },
    destroy() {
      view.destroy()
    },
  }
}
