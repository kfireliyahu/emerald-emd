import { useEffect, useMemo, useState } from 'react'

import { onDerivationProgress } from '@/data/runtime/derive.ts'
import { readChosenProvider } from '@/data/runtime/provider.ts'
import {
  clearRead,
  countTokens,
  finishRead,
  noteRead,
  readingNow,
  replaceRead,
  startRead,
  useDocumentRead,
} from '@/state/reading.ts'
import {
  openDocumentText,
  readStageText,
  type DocumentSource,
} from '@/ui/documents/openDocumentText.ts'

/** What a ladder answers when it read the document: the shape `ReportRead` and `SlipRead` share. */
interface Read<Reading> {
  readonly kind: 'read'
  readonly stored: { readonly id: string; readonly name: string } | undefined
  readonly reading: Reading
  readonly attempts: readonly string[]
}

/** What a ladder answers: a reading, or what was tried and why it was not enough. */
type Outcome<Done> = Done | { readonly kind: 'unread'; readonly attempts: readonly string[] }

/**
 * One document, read — the whole of what survives leaving the screen (D-171).
 * The text is kept so a finished read can still be read with another format.
 */
interface ReadValue<Done> {
  readonly text: string
  readonly notice: string | undefined
  readonly source: DocumentSource | undefined
  readonly attempts: readonly string[]
  readonly outcome: Done | undefined
}

type Provider = ReturnType<typeof readChosenProvider>

/**
 * The one read-then-review flow of a fund report and a payslip: run the ladder
 * over the text, keep the read in the store that outlives the screen (D-171),
 * and let the confirm surface name a format, type over a figure or discard. The
 * ladder: a stored template that verifies, else the local model only if one is
 * on (so `ladder` is handed the provider), else the form by hand — not a failure.
 */
export function useReadFlow<Reading, Done extends Read<Reading>, Template extends { readonly id: string; readonly name: string }>({
  kind,
  templates,
  pasted,
  working: workingNote,
  unread,
  ladder,
  withTemplate,
  restate,
}: {
  /** Which read in the store is this flow's. */
  readonly kind: 'report' | 'payslip'
  readonly templates: readonly Template[]
  /** What a pasted text is called while it is read: `the report`. */
  readonly pasted: string
  /** The foot bar's line while the ladder runs. */
  readonly working: string
  /** The problem when nothing could read the file. */
  readonly unread: string
  readonly ladder: (text: string, provider: Provider) => Promise<Outcome<Done>>
  /** The user naming the format instead of letting the match choose one (D-148). */
  readonly withTemplate: (text: string, template: Template, attempts: readonly string[]) => Done
  /** The document's own equations re-run over edited figures. */
  readonly restate: (reading: Reading) => Reading
}) {
  /** The read waiting to be collected, if it is this flow's. */
  const currentValue = (): ReadValue<Done> | undefined => {
    const active = readingNow()
    return active?.kind === kind ? (active.value as ReadValue<Done> | undefined) : undefined
  }

  const active = useDocumentRead()
  const mine = active?.kind === kind ? active : undefined
  const value = mine?.value as ReadValue<Done> | undefined
  const working = mine?.working ?? false
  const outcome = value?.outcome

  /**
   * The textarea, which is the one thing here a person types into.
   *
   * Seeded from the store on mount so that coming back to a landed read finds
   * the document it read, and set from a read as it lands. Local afterwards,
   * because what somebody is halfway through typing is not a read.
   */
  const [text, setText] = useState(() => currentValue()?.text ?? '')
  const [name, setName] = useState(() => currentValue()?.outcome?.stored?.name ?? '')
  /**
   * Which reading the confirm surface's fields were initialised from. Its fields
   * keep their own text (`ReadField.tsx`), so a replacement — another format, a
   * fresh read, the next in a batch — bumps this to remount them.
   */
  const [generation, setGeneration] = useState(0)
  const restart = (): void => setGeneration((count) => count + 1)

  const provider = useMemo(() => readChosenProvider(), [])

  // Only while something is running: a subscription that outlives the work is a
  // listener nobody unsubscribed, and this one is on the bridge.
  useEffect(() => {
    if (!working) return undefined
    const id = readingNow()?.id
    if (id === undefined) return undefined
    return onDerivationProgress((tokens) => countTokens(id, tokens))
  }, [working])

  /**
   * Read a document, from wherever it came — a file, or the box.
   *
   * **The whole read is one entry in the store**: opening the PDF, the OCR
   * rung, the ladder and the model pass are one thing a person is waiting for,
   * and splitting them would put a gap in the middle of the sentence the foot
   * bar is saying.
   */
  const readFrom = (input: { readonly file: File } | { readonly text: string }, label: string): void => {
    const id = startRead({ kind, label })
    restart()
    let opened: ReadValue<Done> = {
      text: 'text' in input ? input.text : '',
      notice: undefined,
      source: undefined,
      attempts: [],
      outcome: undefined,
    }

    const gather = async (): Promise<void> => {
      if ('file' in input) {
        const document = await openDocumentText(input.file, (stage) => noteRead(id, readStageText(stage)))
        if (document.kind === 'problem') {
          finishRead(id, { value: opened, problem: document.problem })
          return
        }
        opened = { ...opened, text: document.text, notice: document.notice, source: document.source }
        setText(document.text)
      }

      noteRead(id, workingNote)
      const result = await ladder(opened.text, provider)
      const read = { ...opened, attempts: result.attempts }
      if (result.kind === 'read') {
        finishRead(id, { value: { ...read, outcome: result } })
        setName(result.stored?.name ?? '')
        return
      }
      finishRead(id, { value: read, problem: result.attempts.join(' ') || unread })
    }

    void gather().catch((error: unknown) => {
      finishRead(id, { value: opened, problem: String(error) })
    })
  }

  /**
   * The user naming the format instead of letting the match choose one.
   *
   * No model and no ladder — the anchors run as given, and the confirm surface
   * judges the choice exactly as it judges a match nobody made. The text is
   * whatever is already on screen, so changing one's mind costs a pick and not
   * a re-open.
   */
  const useFormat = (id: string): void => {
    const template = templates.find((one) => one.id === id)
    const held = currentValue()
    if (template === undefined || held === undefined) return
    restart()
    replaceRead({ ...held, outcome: withTemplate(held.text, template, held.attempts) })
    setName(template.name)
  }

  /**
   * A figure typed over goes into the reading, not an overlay beside it (D-205,
   * D-138), so it survives leaving mid-read (D-171). `restate` re-runs the
   * document's own equations over the edited figures.
   */
  const editReading = (next: Reading): void => {
    const held = currentValue()
    if (held?.outcome === undefined) return
    replaceRead({ ...held, outcome: { ...held.outcome, reading: restate(next) } })
  }

  /**
   * Discard drops the *reading*, not the text: what was read is the only
   * evidence of why it read that way, and clearing it makes a document that
   * came out wrong impossible to look at without opening the file again.
   */
  const decline = (): void => {
    const held = currentValue()
    if (held !== undefined) replaceRead({ ...held, outcome: undefined })
  }

  return {
    mine,
    value,
    working,
    outcome,
    problem: mine?.problem,
    text,
    setText,
    name,
    setName,
    generation,
    provider,
    templates,
    readFrom,
    read: (pastedText: string) => readFrom({ text: pastedText }, pasted),
    useFormat,
    editReading,
    decline,
    /** Collected, so the foot bar has nothing left to offer a way back to (D-171). */
    collect: clearRead,
  }
}
