import { useCallback, useMemo, useRef, useState } from 'react'

import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { tableNameFor } from '@/domain/format/declaration.ts'
import {
  declarationOf,
  moveColumn,
  newColumn,
  suggestedName,
  type DraftProblem,
  type FormatDraft,
} from '@/domain/format/draft.ts'
import { readTypedFormats, type TypedSuggestion as ReaderSuggestion } from '@/domain/format/typedFormat.ts'
import type { MessageKey } from '@/i18n/catalogue.ts'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { TypedEditor, type Suggest } from '@/ui/components/TypedEditor.tsx'
import { useFormatWay } from '@/ui/formats/entryWay.ts'
import { FormTypedSwitch } from '@/ui/formats/FormTypedSwitch.tsx'
import type { EntryWay } from '@/ui/formats/typedEntries.ts'
import {
  carriedFrom,
  draftOfText,
  formatPaint,
  formatSuggest,
  keptCount,
  readNewFormat,
  textOfDraft,
} from '@/ui/formats/typedFormatScreen.ts'
import { WORDED } from '@/ui/formats/useTypedEntries.ts'
import type { ReconcilePlan } from '@/domain/format/reconcile.ts'
import type { UnitTable } from '@/domain/format/unit.ts'
import { Button } from '@/ui/components/Button.tsx'
import { Chip } from '@/ui/components/Chip.tsx'
import { FIELD } from '@/ui/components/fieldLook.ts'
import { AddsUpPlace } from '@/ui/formats/AddsUpPlace.tsx'
import { RowSheet } from '@/ui/formats/RowSheet.tsx'
import type { DocumentCurrency } from '@/ui/formats/ColumnQuestions.tsx'
import { ShapePanel } from '@/ui/formats/ShapePanel.tsx'
import { Bidi } from '@/ui/Bidi.tsx'
import { openingShape, sheetMark, type Shape } from '@/ui/formats/shape.ts'
import { countKey } from '@/i18n/count.ts'
import { useT } from '@/i18n/current.ts'

const NOTHING = new Map<string, never>()

/**
 * **A new format is the editor on an empty one** — M29 U1, D-331.
 *
 * From a new-user run: *"creating a format is the old view, edit is
 * much better, and can be used instead, i don't think two separate views are
 * needed."* So the walk (T1, D-237) and the blank sheet (M23 U2, D-248) went,
 * and this is the format's own screen before it has a table: its name where
 * the title sits, the sheet's headers with the `+` after the last one, what
 * has to add up as a band of its own, and `ShapePanel` underneath — open the
 * whole time, because there is nothing else here to do yet.
 *
 * **Nothing is written until Create** (D-140), and Create writes through the
 * same `adoptFormat` the editor and the tools use. The entries come after, at
 * the foot of the same sheet, because a row needs a table to be a row of.
 *
 * The title can be Hebrew, and then no table name can be read off it; the
 * name is asked for beside it then and only then, as the walk did.
 *
 * **The name comes first, alone** (M29 F4, D-345). Asked: *"when creating
 * a format, first let the user fill the table name"* — the sheet, the band and
 * the panel all asked at once, and the panel took the cursor from the title.
 * So an unnamed format is one question until it has a name, and the columns
 * come after; a draft that came through a door already named skips it.
 *
 * **Form | Typed** (M65 U5, D-647, D-655): Typed is the same format typed as
 * its name and a column a line, on the one draft — every change of the text
 * is read into the draft this screen judges, so the problems, what Create
 * waits on, the plan and Create itself are the form's, unchanged (D-219). A
 * line's problem is said under it; the panel keeps the rest. One format is
 * made here, so a second name line is refused at its line. The choice is the
 * window's (`useFormatWay`).
 */
export function NewFormat({
  shape,
  others,
  units,
  currency,
  problems,
  waiting,
  plan,
  onShape,
  onCreate,
  onCancel,
  onCopy,
}: {
  shape: Shape
  /** Every format already in the document. */
  others: readonly FormatDeclaration[]
  units: UnitTable
  /** The document's currency, asked beside a money column (M29 F3, D-344). */
  currency?: DocumentCurrency | undefined
  /** The problems worth drawing — `creationOf`'s `shown`. */
  problems: readonly DraftProblem[]
  /** What Create still waits on. */
  waiting: readonly string[]
  plan: ReconcilePlan | undefined
  onShape: (shape: Shape) => void
  onCreate: () => void
  onCancel: () => void
  onCopy: () => void
}) {
  const t = useT()
  const { draft, focus } = shape
  const [naming, setNaming] = useState(() => draft.title.trim() === '')

  // Typed (M65 U5): the text, where the cursor is in it, and what the form
  // added that the lines cannot say, carried as it was (D-652).
  const [way, chooseWay] = useFormatWay()
  const [text, setText] = useState(() => (way === 'typed' ? textOfDraft(draft) : ''))
  const [carried, setCarried] = useState(() => carriedFrom(draft, others))
  const [cursor, setCursor] = useState<number | undefined>(undefined)
  const [refusal, setRefusal] = useState<string | undefined>(undefined)
  // The draft the text was last read into, or Form opened on: while the draft
  // is still that one, going back to Typed keeps the text exactly as typed.
  const fromText = useRef<FormatDraft | undefined>(undefined)
  const options = useMemo(
    () => ({ existing: others, units, revising: carried === undefined ? [] : [carried] }),
    [others, units, carried],
  )
  const sayTwice = useCallback((name: string) => t('formats.typed.format.second', { name }), [t])
  const typed = useMemo(
    () => (way === 'typed' ? readNewFormat(text, cursor === undefined ? options : { ...options, cursor }, sayTwice) : undefined),
    [way, text, options, cursor, sayTwice],
  )
  const painted = useMemo(() => (typed === undefined ? undefined : formatPaint(text, typed.reading, typed.shown)), [text, typed])
  const suggest = useCallback<Suggest>(
    (now, at) =>
      formatSuggest(now, at, options, (suggestion: ReaderSuggestion) => {
        if (suggestion.kind === 'TYPE') {
          if (!WORDED.has(suggestion.key)) return undefined
          const shown = t(`formats.type.${suggestion.key}.shown` as MessageKey)
          // The English word is the one put in; beside it only what the reader's language says otherwise.
          return shown.toLowerCase() === suggestion.insert.toLowerCase() ? undefined : shown
        }
        if (suggestion.kind === 'WORD') {
          return t(`formats.typed.words.${suggestion.key === 'found by' ? 'foundBy' : suggestion.key}` as MessageKey)
        }
        return suggestion.says !== undefined && suggestion.says !== suggestion.insert ? suggestion.says : undefined
      }),
    [options, t],
  )
  // A column removed from under the panel leaves it open on nothing; the
  // format being made has no *removed* to say, so it moves to the last column,
  // or to a fresh one when none is left.
  const settle = (next: Shape): void => {
    const { focus: at, draft: was } = next
    if (at.kind !== 'COLUMN' || was.columns.some((each) => each.key === at.key)) {
      onShape(next)
      return
    }
    const last = was.columns[was.columns.length - 1]
    onShape(
      last === undefined
        ? openingShape(was)
        : { draft: was, focus: { kind: 'COLUMN', key: last.key, chosen: true } },
    )
  }
  const derived = suggestedName(draft.title)
  const askName = derived === '' && draft.title.trim() !== ''
  const named = draft.columns.filter((each) => each.name.trim() !== '')

  // The sheet draws the columns that have a name, once each: a header is
  // pressed by name, and two columns typed the same are a problem the panel
  // is already drawing.
  const declared = declarationOf(draft)
  const seen = new Set<string>()
  const sheet: FormatDeclaration = {
    ...declared,
    columns: declared.columns.filter((each) => {
      if (each.name === '' || seen.has(each.name)) return false
      seen.add(each.name)
      return true
    }),
    derived: (declared.derived ?? []).filter((each) => each.name !== ''),
  }
  // Each column the sheet draws, by key, under the name it draws it by — the
  // first of a name only, as above — so the header marked is the one the
  // panel is open on (D-345).
  const drawn = new Map<string, string>()
  for (const each of draft.columns) {
    const name = each.name.trim()
    if (name !== '' && ![...drawn.values()].includes(name)) drawn.set(each.key, name)
  }
  // And the other way, for the sheet's motion: a header being typed keeps its
  // draft's key, so a keystroke moves nothing (M39 F1).
  const columnKeys = new Map<string, string>([...drawn].map(([key, name]) => [name, key]))
  for (const each of draft.derived ?? []) {
    const name = each.name.trim()
    if (name !== '' && !columnKeys.has(name)) columnKeys.set(name, each.key)
  }

  // What is wrong with the name itself — the only problems the first question can cause.
  const nameProblems = problems.filter(
    (each) => each.where.kind === 'FORMAT' && (each.where.about === 'TITLE' || each.where.about === 'NAME'),
  )
  const ready = draft.title.trim() !== '' && draft.name.trim() !== '' && nameProblems.length === 0

  /** The text changed: read into the one draft, which this screen judges as it judges the form's. */
  const typeText = (next: string): void => {
    setText(next)
    setRefusal(undefined)
    const read = draftOfText(readTypedFormats(next, options))
    fromText.current = read
    onShape({ draft: read, focus })
  }
  const switchWay = (next: EntryWay): void => {
    setRefusal(undefined)
    if (next === 'typed') {
      if (fromText.current !== draft) {
        setText(textOfDraft(draft))
        setCarried(carriedFrom(draft, others))
      }
      setCursor(undefined)
      chooseWay('typed')
      return
    }
    const count = typed?.reading.formats.length ?? 0
    if (count > 1) {
      setRefusal(t('formats.typed.format.oneForm', { count }))
      return
    }
    const opened = openingShape(draft)
    fromText.current = opened.draft
    onShape(opened)
    setNaming(!ready)
    chooseWay('form')
  }
  const wayControl = <FormTypedSwitch way={way} onWay={switchWay} refusal={refusal} />
  const cancel = (
    <Button variant="ghost" size="sm" onClick={onCancel}>
      {t('formats.make.cancel')}
    </Button>
  )

  if (typed !== undefined && painted !== undefined) {
    // What no line says — a problem the reader did not place — stays in the panel.
    const said = new Set([...typed.shown, ...typed.reading.unfinished].map((each) => each.message))
    const unsaid = problems.filter((each) => !said.has(each.message))
    const kept = carried === undefined ? 0 : keptCount(draft)
    return (
      <div key="typed" className="fc-view-enter flex h-full flex-col">
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline px-6 py-2">
          <span className="font-medium">{t('formats.make.title')}</span>
          <span className="text-caption text-ink-tertiary">{t('formats.make.notYet')}</span>
          <span className="ms-auto flex flex-wrap items-center gap-3">
            {wayControl}
            {cancel}
          </span>
        </div>
        <section aria-label={t('formats.typed.format.label')} className="min-h-0 flex-1 overflow-auto px-6 py-4">
          <div className="flex max-w-3xl flex-col gap-1.5" data-typed>
            <TypedEditor
              text={text}
              onText={typeText}
              onCursor={setCursor}
              label={t('formats.typed.format.label')}
              suggest={suggest}
              marks={painted.marks}
              problems={painted.problems}
            />
            <p className="text-caption text-ink-secondary">
              <Phrase
                text={t('formats.typed.format.hint')}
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
          </div>
        </section>
        <ShapePanel
          draft={draft}
          focus={focus}
          origin={NOTHING}
          others={others}
          units={units}
          currency={currency}
          entries={0}
          problems={unsaid}
          plan={plan}
          changed
          followed={[]}
          creating={{ waiting }}
          typed={{ held: typed.held, shown: typed.shown.length }}
          onShape={settle}
          onSave={() => {
            // Read whole, the line being typed too: Create waits on what it would say.
            if (readNewFormat(text, options, sayTwice).held > 0) {
              setCursor(undefined)
              return
            }
            onCreate()
          }}
          onCancel={onCancel}
          onCopy={onCopy}
        />
      </div>
    )
  }

  const titleField = (first: boolean) => (
    <input
      className={`${FIELD} ${first ? 'w-96 max-w-full' : 'w-72'} font-medium`}
      value={draft.title}
      dir="auto"
      autoFocus={first}
      data-tour={first ? 'format-title' : undefined}
      aria-label={t('formats.make.titleLabel')}
      placeholder={t('formats.make.titlePlaceholder')}
      onChange={(event) => {
        const title = event.target.value
        // The name follows the title only while nobody has touched it.
        const name =
          draft.name === suggestedName(draft.title) ? suggestedName(title) : draft.name
        onShape({ draft: { ...draft, title, name }, focus })
      }}
      onKeyDown={
        first
          ? (event) => {
              if (event.key === 'Enter' && ready) {
                event.preventDefault()
                setNaming(false)
              }
            }
          : undefined
      }
    />
  )
  const nameField = askName ? (
    <input
      className={`${FIELD} w-48 font-mono text-caption`}
      value={draft.name}
      spellCheck={false}
      aria-label={t('formats.make.tableLabel')}
      placeholder={t('formats.make.tablePlaceholder')}
      title={t('formats.make.tableHint')}
      onChange={(event) => onShape({ draft: { ...draft, name: event.target.value }, focus })}
    />
  ) : (
    draft.name.trim() !== '' && (
      <code className="text-caption text-ink-tertiary">{tableNameFor({ name: draft.name.trim() })}</code>
    )
  )

  // Each step is keyed, so going on to the columns fades it in rather than
  // swapping the same element's contents (M39 F1).
  if (naming) {
    return (
      <div key="naming" className="fc-view-enter flex h-full flex-col">
        <div className="flex shrink-0 items-center gap-4 border-b border-hairline px-6 py-2">
          <span className="font-medium">{t('formats.make.title')}</span>
          <span className="text-caption text-ink-tertiary">{t('formats.make.notYet')}</span>
          <span className="ms-auto flex flex-wrap items-center gap-3">
            {wayControl}
            {cancel}
          </span>
        </div>
        <section aria-label={t('formats.make.nameSection')} className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-6 py-12">
          <h2 className="font-medium">{t('formats.make.ask')}</h2>
          <p className="text-caption text-ink-tertiary">{t('formats.make.askSay')}</p>
          <div className="flex flex-wrap items-center gap-3">
            {titleField(true)}
            {nameField}
          </div>
          {nameProblems.map((each) => (
            <p key={each.message} className="text-caption text-negative">
              <Bidi>{each.message}</Bidi>
            </p>
          ))}
          <div>
            <Button variant="primary" size="sm" disabled={!ready} data-tour="add-columns" onClick={() => setNaming(false)}>
              {t('formats.make.addColumns')}
            </Button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div key="columns" className="fc-view-enter flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline px-6 py-2">
        {titleField(false)}
        {nameField}
        <Chip>{t(countKey('formats.make.columns', named.length), { count: named.length })}</Chip>
        <span className="text-caption text-ink-tertiary">{t('formats.make.notYet')}</span>
        <span className="ms-auto flex flex-wrap items-center gap-3">
          {wayControl}
          {cancel}
        </span>
      </div>

      <AddsUpPlace
        identities={draft.identities}
        open={focus.kind === 'ADDS_UP'}
        onOpen={() => onShape({ draft, focus: { kind: 'ADDS_UP' } })}
      />

      <RowSheet
        declaration={sheet}
        rows={[]}
        first={1}
        labels={NOTHING}
        links={NOTHING}
        order={undefined}
        widths={NOTHING}
        foot={undefined}
        onSort={() => undefined}
        onWidth={() => undefined}
        onOpen={undefined}
        onDelete={undefined}
        onShape={(column) => {
          const key = draft.columns.find((each) => each.name.trim() === column)?.key
          if (key !== undefined) onShape({ draft, focus: { kind: 'COLUMN', key, chosen: true } })
        }}
        onShapeDerived={(name) => {
          const key = draft.derived?.find((each) => each.name.trim() === name)?.key
          if (key !== undefined) onShape({ draft, focus: { kind: 'DERIVED', key } })
        }}
        // A header moved (M29 U2, D-332): the panel stays on what it was open
        // on, so the arrows keep the grip.
        onMove={(column, before) => {
          const keyOf = (name: string): string | undefined =>
            draft.columns.find((each) => each.name.trim() === name)?.key
          const key = keyOf(column)
          if (key === undefined) return
          onShape({ draft: moveColumn(draft, key, before === undefined ? undefined : keyOf(before)), focus })
        }}
        marked={sheetMark(shape, drawn, sheet)}
        columnKeys={columnKeys}
        onAddColumn={() => {
          const column = newColumn()
          onShape({
            draft: { ...draft, columns: [...draft.columns, column] },
            focus: { kind: 'COLUMN', key: column.key, chosen: false },
          })
        }}
      />

      <ShapePanel
        draft={draft}
        focus={focus}
        origin={NOTHING}
        others={others}
        units={units}
        currency={currency}
        entries={0}
        problems={problems}
        plan={plan}
        changed
        followed={[]}
        creating={{ waiting }}
        onShape={settle}
        onSave={onCreate}
        onCancel={onCancel}
        onCopy={onCopy}
      />
    </div>
  )
}
