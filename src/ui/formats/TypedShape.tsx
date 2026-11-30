import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import type { FormatDraft } from '@/domain/format/draft.ts'
import type { TypedOptions, TypedSuggestion as ReaderSuggestion } from '@/domain/format/typedFormat.ts'
import type { MessageKey } from '@/i18n/catalogue.ts'
import { countKey } from '@/i18n/count.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { TypedEditor, type Suggest } from '@/ui/components/TypedEditor.tsx'
import { useFormatWay } from '@/ui/formats/entryWay.ts'
import { FormTypedSwitch } from '@/ui/formats/FormTypedSwitch.tsx'
import { ShapePanel } from '@/ui/formats/ShapePanel.tsx'
import type { EntryWay } from '@/ui/formats/typedEntries.ts'
import {
  existingText,
  formatPaint,
  formatSuggest,
  keptCount,
  onKeysOf,
  readExistingFormat,
  refusalLines,
  type ExistingSays,
} from '@/ui/formats/typedFormatScreen.ts'
import { WORDED } from '@/ui/formats/useTypedEntries.ts'

/**
 * **What may come next at the cursor in a format's text** (M65 U5, D-648):
 * the English word put in, and beside it what the reader's language says of
 * it where that differs. New format's Typed and an existing format's share it.
 */
export function useFormatSuggest(options: Omit<TypedOptions, 'cursor'>): Suggest {
  const t = useT()
  return useCallback<Suggest>(
    (now, at) =>
      formatSuggest(now, at, options, (suggestion: ReaderSuggestion) => {
        if (suggestion.kind === 'TYPE') {
          if (!WORDED.has(suggestion.key)) return undefined
          const shown = t(`formats.type.${suggestion.key}.shown` as MessageKey)
          return shown.toLowerCase() === suggestion.insert.toLowerCase() ? undefined : shown
        }
        if (suggestion.kind === 'WORD') {
          return t(`formats.typed.words.${suggestion.key === 'found by' ? 'foundBy' : suggestion.key}` as MessageKey)
        }
        return suggestion.says !== undefined && suggestion.says !== suggestion.insert ? suggestion.says : undefined
      }),
    [options, t],
  )
}

/**
 * **An existing format, Form or Typed** — M65 U7, D-647 (7), D-656.
 *
 * Beside a format's rows, where its shape is changed (M64 U13): Form is the
 * shape panel as it was, and Typed is the format as its name and a column a
 * line, on the same draft. Every change of the text is read against the stored
 * format into the draft the screen already judges, so the plan before Save,
 * the refusals and Save itself are Form's (D-219, D-214). What the lines cannot
 * say is carried from the format and counted beside the text (D-652).
 *
 * A problem is said under its line: the reader's, the name line changed
 * (D-219), a second format, a pack's column changed (D-269), and the plan's
 * refusals — a column dropped that holds rows, an optional one made required,
 * a unit changed. A renamed line reads as one column dropped and one added, so
 * the refusal says a rename is Form's. The choice is the window's
 * (`fc-format-way`), as New format's is.
 */
export function TypedShape({
  stored,
  all,
  panel,
}: {
  /** The format as the document holds it. */
  stored: FormatDeclaration
  /** Every format of the document, this one too. */
  all: readonly FormatDeclaration[]
  /** The shape panel's own props, as Form draws it. */
  panel: ComponentProps<typeof ShapePanel>
}) {
  const t = useT()
  const [way, chooseWay] = useFormatWay()
  const [text, setText] = useState(() => (way === 'typed' ? existingText(panel.draft) : ''))
  const [cursor, setCursor] = useState<number | undefined>(undefined)
  const [refusal, setRefusal] = useState<string | undefined>(undefined)
  // The draft Typed was chosen on, whose keys the text's columns keep by name;
  // and the draft the text last made, so going back to Typed keeps the text.
  const keys = useRef<FormatDraft>(panel.draft)
  const fromText = useRef<FormatDraft | undefined>(undefined)
  const options = useMemo(() => ({ existing: all, units: panel.units }), [all, panel.units])
  const suggest = useFormatSuggest(options)
  const says = useMemo<ExistingSays>(
    () => ({
      name: () => t('formats.typed.existing.name', { name: stored.name }),
      second: (name) => t('formats.typed.existing.second', { name }),
    }),
    [t, stored.name],
  )
  const read = useMemo(
    () =>
      way === 'typed'
        ? readExistingFormat(text, stored, cursor === undefined ? options : { ...options, cursor }, says)
        : undefined,
    [way, text, stored, options, cursor, says],
  )
  const refused = useMemo(
    () =>
      read === undefined
        ? undefined
        : refusalLines(panel.plan, stored, read, (column) => t('formats.typed.existing.renamed', { column })),
    [read, panel.plan, stored, t],
  )

  /** A text read into the one draft, on the keys the screen has. */
  const adopt = (next: string): void => {
    const draft = readExistingFormat(next, stored, options, says).draft
    // No name line yet: the draft stays the last one read, and the line says why.
    if (draft === undefined) return
    const kept = onKeysOf(draft, keys.current)
    fromText.current = kept
    panel.onShape({ draft: kept, focus: panel.focus })
  }
  const typeText = (next: string): void => {
    setText(next)
    setRefusal(undefined)
    adopt(next)
  }
  // Opened Typed, the draft is the text's from the start: a blank column the
  // `+` handed Form is not a line, so it holds nothing back here.
  useEffect(() => {
    if (way === 'typed') adopt(text)
    // Once, as the panel opens.
  }, [])
  const switchWay = (next: EntryWay): void => {
    setRefusal(undefined)
    if (next === 'typed') {
      if (fromText.current !== panel.draft) {
        keys.current = panel.draft
        const written = existingText(panel.draft)
        setText(written)
        adopt(written)
      }
      setCursor(undefined)
      chooseWay('typed')
      return
    }
    const count = read?.painted.formats.length ?? 0
    if (count > 1) {
      setRefusal(t('formats.typed.format.oneForm', { count }))
      return
    }
    fromText.current = panel.draft
    chooseWay('form')
  }
  const wayControl = (
    <div className="mb-3">
      <FormTypedSwitch way={way} onWay={switchWay} refusal={refusal} />
    </div>
  )

  if (read === undefined || refused === undefined) {
    return (
      <>
        {wayControl}
        <ShapePanel {...panel} />
      </>
    )
  }

  const shown = [...read.shown, ...refused.shown].sort((a, b) => a.line - b.line)
  const painted = formatPaint(text, read.painted, shown)
  // What no line says stays in the panel.
  const said = new Set([...read.shown, ...read.reading.unfinished].map((each) => each.message))
  const unsaid = panel.problems.filter((each) => !said.has(each.message))
  const kept = keptCount(panel.draft)
  const label = t('formats.typed.existing.label', { name: stored.title })
  return (
    <div key="typed" className="fc-view-enter">
      {wayControl}
      <section aria-label={label} className="mb-4 flex flex-col gap-1.5" data-typed>
        <TypedEditor
          text={text}
          onText={typeText}
          onCursor={setCursor}
          label={label}
          suggest={suggest}
          marks={painted.marks}
          problems={painted.problems}
        />
        <p className="text-caption text-ink-secondary">
          <Phrase
            text={t('formats.typed.existing.hint')}
            parts={{
              column: (
                <Bidi>
                  <code className="font-mono">name: type</code>
                </Bidi>
              ),
              computed: (
                <Bidi>
                  <code className="font-mono">name = expression</code>
                </Bidi>
              ),
            }}
          />
        </p>
        {kept > 0 && (
          <p className="text-caption text-ink-secondary">{t(countKey('formats.typed.format.kept', kept), { count: kept })}</p>
        )}
      </section>
      <ShapePanel
        {...panel}
        problems={unsaid}
        typed={{ held: read.held, shown: shown.length, said: refused.said }}
        onSave={() => {
          // Read whole, the line being typed too: Save waits on what it would say.
          if (readExistingFormat(text, stored, options, says).held > 0) {
            setCursor(undefined)
            return
          }
          panel.onSave()
        }}
      />
    </div>
  )
}
