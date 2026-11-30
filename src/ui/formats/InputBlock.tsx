import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Database } from 'sql.js'

import { inTransaction } from '@/data/db/database.ts'
import { indexOf } from '@/data/repositories/formatJoinRepository.ts'
import { describeTableError, deleteRows, readRow } from '@/data/repositories/formatRowRepository.ts'
import { saveView } from '@/data/repositories/formatViewRepository.ts'
import { documentCurrency, listUnits } from '@/data/repositories/unitRepository.ts'
import { labelColumn, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { dayOfDefault } from '@/domain/format/inputView.ts'
import { withField, type RowDraft } from '@/domain/format/rowDraft.ts'
import { readTyped, startingText } from '@/domain/format/typed.ts'
import { entryLabel, entryWayOf, type SavedView } from '@/domain/format/view.ts'
import { countKey } from '@/i18n/count.ts'
import { useT } from '@/i18n/current.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { IconAction } from '@/ui/components/IconAction.tsx'
import { Flip } from '@/ui/motion/Flip.tsx'
import { dashboardEntry } from '@/ui/nav.ts'

import { inputAddress, inputShapeOf } from './addressFilter.ts'
import { valueText } from './entryList.ts'
import { Field, NO_LINKED } from './EntryView.tsx'
import { FormTypedSwitch } from './FormTypedSwitch.tsx'
import { inputStart, stageInput, undoRefusal, writeInput, type BlockProblem } from './inputBlock.ts'
import { dayWordOf, fieldWidthOf, inputFormOf, withTyped, withWidth } from './inputForm.ts'
import { FOCUSABLE, NARROW } from './InputView.tsx'
import { linkChoices } from './linkTargets.ts'
import { ResizeHandle } from './ResizeHandle.tsx'
import { TypedEntries } from './TypedEntries.tsx'
import { entryAsDraft, formAsText, typedKeys, type EntryWay, type LaterProblem } from './typedEntries.ts'
import { useTypedEntries } from './useTypedEntries.ts'

/** A row of *Just added*, as a block's list draws a line. */
const LINE = 32

/** At a block's own height — no height given — the rows just added it shows. */
const FEW = 3

/** A field nobody has sized, in a block: a narrow type's and every other's (D-596). */
export const BLOCK_FIELD = { narrow: 160, wide: 240 } as const

/** One column wide, each field is a 40px row with its label at the left (U1 §6). */
const STACKED =
  '[&>section]:min-h-10 [&>section]:flex-row [&>section]:flex-wrap [&>section]:items-center [&>section]:gap-x-3 [&>section>span:first-child]:w-20 [&>section>span:first-child]:shrink-0 [&>section>*:nth-child(2)]:min-w-0 [&>section>*:nth-child(2)]:flex-1 [&>section>p]:basis-full [&>section>*:nth-child(2)_input]:min-w-0 [&>section>*:nth-child(2)_input:first-child]:w-0 [&>section>*:nth-child(2)_input:first-child]:flex-1 [&>section>*:nth-child(2)_input:not(:first-child)]:w-12'

/**
 * **An input view as a dashboard block** — M55 U4, D-533, D-535, U1's brief
 * (`docs/mockups/m55-u1/brief.md` §6, *On a dashboard*). The block is the
 * form, live: its fields laid out for its size (D-527) — one column wide,
 * stacked one per row with the label at the left; two to four, wrapping in
 * one row as on the page — then *Add*, a secondary button (one primary per
 * screen, and a dashboard is one screen), Enter adding as on the page. Under
 * it the rows just added, newest first with Undo, filling the height left;
 * those that do not fit are not drawn — they are in the format. A block
 * shorter than its fields scrolls inside itself with Add held at its foot.
 *
 * The block's title (the view's name) opens the full form, and the sentence
 * under it — *Adds a card charge as account Visa · date today* — is the
 * block's line (`blockWhat`). Read-only, its fields are drawn and nothing is
 * added.
 *
 * **A field is as wide as the view says** (Later U-input-widths, D-596): its
 * trailing edge is dragged, as a table's column is, and the width is written
 * to the input view — the form's own, so its page draws it too and the
 * format's tables keep theirs. One column wide the fields stack, and fill it.
 */
export function InputBlock({
  db,
  declaration,
  declarations,
  view,
  dashboard,
  day,
  locked,
  fill,
  width,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly view: SavedView
  readonly dashboard: string | undefined
  readonly day: string
  /** Nothing is added: the frame, a locked copy, or a format a pack writes. */
  readonly locked: boolean
  /** Given a height: the rows just added fill what is left, and the fields scroll inside it. */
  readonly fill: boolean
  readonly width: number
}) {
  const t = useT()
  const mutate = useDocumentStore((state) => state.mutate)
  const revision = useDocumentStore((state) => state.revision)
  const shape = useMemo(() => inputShapeOf(view.address, declaration.name), [view.address, declaration.name])
  const form = inputFormOf(declaration, shape)
  const drawn = [...form.asked, ...form.lacking]
  // What a row starts at is what the view asks and sets: a width dragged never starts it again.
  const asks = JSON.stringify([shape.fields, shape.defaults])
  const startsAt = useMemo(
    () => inputStart(declaration, shape, day, undefined, documentCurrency(db)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, declaration, asks, day],
  )
  const { units, links } = useMemo(
    () => ({ units: listUnits(db), links: linkChoices(db, declaration, indexOf(declarations)) }),
    // `revision` is the dependency that matters: a row added elsewhere is a link's choice here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, declaration, declarations, revision],
  )
  const [draft, setDraft] = useState<RowDraft>(startsAt)
  const [problems, setProblems] = useState<readonly BlockProblem[]>([])
  const [added, setAdded] = useState<readonly string[]>([])
  const [kept, setKept] = useState<Readonly<Record<string, string>>>({})
  // Focus goes back to the first field after an Add — never on a dashboard's first paint.
  const [round, setRound] = useState(0)
  const fields = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(FEW)
  // Drawn live under a drag and written once, on release, as a table's column is.
  const [sizing, setSizing] = useState<{ readonly column: string; readonly width: number } | undefined>(undefined)
  // **Form | Typed** (M65 U3, D-647): the view's own choice, read from its address.
  const way: EntryWay = shape.typed === true && !locked ? 'typed' : 'form'
  const typedStart = startingText(declaration, { view: shape, carried: startsAt })
  const [text, setText] = useState(() => (way === 'typed' ? typedStart : ''))
  const [wayRefusal, setWayRefusal] = useState<string | undefined>(undefined)
  const typed = useTypedEntries({ declaration, view: shape, today: day, units, links, text })
  const labels = useMemo(() => new Map([...links.values()].flat().map((each) => [each.id, each.label] as const)), [links])
  // Typed chosen from elsewhere — its page, a conversation — starts from the view's text.
  useEffect(() => {
    if (way === 'typed' && text === '') setText(typedStart)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [way])

  // What the view asks or sets changed elsewhere — its page, a conversation: start again.
  useEffect(() => {
    setDraft(startsAt)
    setProblems([])
    setText(typedStart)
    typed.reset()
    // By what it holds, not by identity: a write elsewhere — a width dragged here — reads the declaration afresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(startsAt)])
  useEffect(() => {
    if (round === 0) return
    fields.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
  }, [round])
  // **The rows just added fill the height left** (U1 §6): as many whole lines as it holds.
  useEffect(() => {
    const box = room.current
    if (!fill || box === null) {
      setFits(FEW)
      return
    }
    const measure = (): void => setFits(Math.max(0, Math.floor(box.clientHeight / LINE)))
    measure()
    const watching = new ResizeObserver(measure)
    watching.observe(box)
    return () => watching.disconnect()
  }, [fill])

  const at = (column: string): string | undefined => problems.find((each) => each.column === column)?.reason
  const aboutRow = problems.filter((each) => each.column === undefined || !drawn.some((column) => column.name === each.column))
  const atFields = problems.length - aboutRow.length

  const add = (): void => {
    if (locked) return
    const staged = stageInput(db, declaration, draft, startsAt, day, declarations, t)
    if ('problems' in staged) {
      setProblems(staged.problems)
      // Focus goes to the first refused field, once it is drawn as refused.
      window.requestAnimationFrame(() => fields.current?.querySelector('.fc-problem')?.querySelector<HTMLElement>(FOCUSABLE)?.focus())
      return
    }
    try {
      mutate((database) => writeInput(database, declaration, staged.row))
    } catch (error) {
      setProblems([{ column: undefined, reason: describeTableError(declaration, error).reason }])
      return
    }
    setAdded((ids) => [staged.row.id, ...ids])
    setDraft(startsAt)
    setProblems([])
    setRound((was) => was + 1)
  }

  /**
   * **Typed's Add, every entry or none** (D-647): what the reader finds is said
   * at its line; then each entry is staged as the form's row is, and what that
   * refuses is said at its line; then all are written in one transaction, and
   * the text starts again.
   */
  const addTyped = (): void => {
    if (locked) return
    const read = typed.begin()
    if (read.problems.length > 0) return
    if (read.entries.length === 0) {
      setProblems([{ column: undefined, reason: t('formats.typed.nothing') }])
      return
    }
    const staged = read.entries.map((entry) =>
      stageInput(db, declaration, entryAsDraft(declaration, startsAt, entry.draft, shape), startsAt, day, declarations, t),
    )
    const refused: LaterProblem[] = staged.flatMap((each, entry) =>
      'problems' in each ? each.problems.map((problem) => ({ entry, column: problem.column, reason: problem.reason })) : [],
    )
    if (refused.length > 0) {
      typed.refuse(refused)
      return
    }
    const rows = staged.flatMap((each) => ('row' in each ? [each.row] : []))
    try {
      mutate((database) => inTransaction(database, () => rows.forEach((row) => writeInput(database, declaration, row))))
    } catch (error) {
      setProblems([{ column: undefined, reason: describeTableError(declaration, error).reason }])
      return
    }
    setAdded((ids) => [...rows.map((row) => row.id).reverse(), ...ids])
    setText(typedStart)
    typed.reset()
    setProblems([])
  }

  /** **Switching keeps what was typed** (D-647), and the view keeps the choice; Form holds one entry. */
  const switchTo = (next: EntryWay): void => {
    setWayRefusal(undefined)
    setProblems([])
    if (next === 'typed') {
      const order = Object.fromEntries(typedKeys(declaration, shape).map((key) => [key, ''])) as RowDraft
      setText(formAsText(declaration, draft, order, { view: shape, labels }))
    } else {
      const entries = readTyped(declaration, text, { today: day, view: shape, units }).entries
      if (entries.length > 1) {
        setWayRefusal(t(countKey('formats.typed.oneAtATime', entries.length), { count: entries.length }))
        return
      }
      setDraft(entryAsDraft(declaration, startsAt, entries[0]?.draft, shape))
    }
    typed.reset()
    mutate((database) => saveView(database, { ...view, address: inputAddress(declaration.name, withTyped(shape, next === 'typed')) }))
  }

  const resize = (column: string, width: number | undefined): void => {
    setSizing(undefined)
    mutate((database) =>
      saveView(database, { ...view, address: inputAddress(declaration.name, withWidth(shape, column, width)) }),
    )
  }

  const undo = (id: string): void => {
    const refused = undoRefusal(db, declaration, id, declarations, t)
    if (refused !== undefined) {
      setKept((was) => ({ ...was, [id]: refused }))
      return
    }
    try {
      mutate((database) => deleteRows(database, declaration, [id], declarations))
    } catch (error) {
      setKept((was) => ({ ...was, [id]: describeTableError(declaration, error).reason }))
      return
    }
    setAdded((ids) => ids.filter((each) => each !== id))
  }

  const one = declaration.title.toLowerCase()
  const label = labelColumn(declaration)
  const shown = added
    .slice(0, fits)
    .flatMap((id) => {
      const row = readRow(db, declaration, id)
      return row === undefined ? [] : [{ id, title: (label === undefined ? '' : valueText(label, row, new Map())) || declaration.title }]
    })
    // Keyed by what a row is called, never its id (the rule), made unique.
    .map((each, index, all) => ({ ...each, key: `${each.title}#${String(all.slice(index + 1).filter((other) => other.title === each.title).length)}` }))

  const stacked = width === 1
  const body = (
    <>
      {way === 'typed' ? (
        <TypedEntries
          text={text}
          onText={(next) => {
            setText(next)
            setWayRefusal(undefined)
          }}
          typed={typed}
          onSubmit={addTyped}
          hint={false}
        />
      ) : (
      <div
        ref={fields}
        role="group"
        aria-label={one === '' ? t('dashboards.input.addRow') : t('dashboards.input.addOne', { one, title: declaration.title })}
        className={stacked ? 'flex shrink-0 flex-col' : 'flex shrink-0 flex-wrap items-start gap-x-4 gap-y-3 pt-1'}
        onKeyDown={(event) => {
          // **Enter adds** from a one-line field, Ctrl+Enter from any (U1 §6): what a list took first is its.
          if (event.key !== 'Enter' || event.defaultPrevented || event.shiftKey || event.altKey || locked) return
          const target = event.target
          if (target instanceof HTMLElement && target.closest('[data-new-link]') !== null) return
          const oneLine = target instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(target.type)
          if (!oneLine && !(event.ctrlKey || event.metaKey)) return
          event.preventDefault()
          add()
        }}
      >
        {drawn.length === 0 ? (
          <p className="text-caption text-ink-secondary">{t('dashboards.input.asksNothing')}</p>
        ) : (
          drawn.map((column) => {
            const way = entryWayOf(column, undefined, false)
            const word = dayWordOf(column, shape.defaults[column.name])
            const showsWord = word !== undefined && draft[column.name] === dayOfDefault(word, day)
            const wide = sizing?.column === column.name ? sizing.width : fieldWidthOf(column, shape, NARROW.has(column.type), BLOCK_FIELD)
            return (
              <div
                key={column.name}
                data-field={column.name}
                className={stacked ? 'flex items-center' : 'relative flex max-w-full items-end gap-2'}
                style={stacked ? undefined : { width: wide }}
              >
                <div className={stacked ? `min-w-0 flex-1 ${STACKED}` : 'min-w-0 flex-1'}>
                  <Field
                    column={column}
                    part="text"
                    way={way === 'markdown' ? 'line' : way}
                    offered={[way]}
                    one={one}
                    draft={draft}
                    units={units}
                    top={undefined}
                    oneUnit={undefined}
                    linked={NO_LINKED}
                    today={day}
                    choices={column.target === undefined ? [] : (links.get(column.target) ?? [])}
                    labels={new Map()}
                    readOnly={locked}
                    fresh
                    hint={false}
                    marked={false}
                    refused={at(column.name)}
                    mover={undefined}
                    dimmed={false}
                    onChange={(key, text) => setDraft((was) => withField(was, key, text))}
                    onPick={(key, text) => setDraft((was) => withField(was, key, text))}
                    onFocus={() => undefined}
                    onLeave={() => undefined}
                    onSubmit={add}
                    onRevert={() => undefined}
                    onChoose={() => undefined}
                    onOpen={() => undefined}
                  />
                </div>
                {showsWord && !stacked && <span className="pb-1.5 text-caption whitespace-nowrap text-ink-secondary">· {word}</span>}
                {!stacked && !locked && (
                  <ResizeHandle
                    column={entryLabel(column)}
                    width={wide}
                    onDrag={(width) => setSizing({ column: column.name, width })}
                    onDone={(width) => resize(column.name, width)}
                  />
                )}
              </div>
            )
          })
        )}
      </div>
      )}
      {!locked && (
        <section
          ref={room}
          aria-label={t('formats.input.justAdded')}
          className={fill ? 'mt-3 min-h-0 flex-1 overflow-hidden' : shown.length > 0 ? 'mt-3' : ''}
        >
          {shown.length > 0 && (
            <Flip as="div" role="list" flipKey={shown.map((each) => each.key).join('|')}>
              {shown.map(({ id, title, key }) => {
                const to = dashboardEntry(declaration.name, id, '', dashboard)
                return (
                  <div key={key} data-motion-key={key} role="listitem" className="flex h-8 items-center gap-2 border-t border-hairline text-body">
                    <Link
                      to={to.to}
                      state={to.state}
                      draggable={false}
                      className="flex min-w-0 flex-1 decoration-hairline-strong underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                    >
                      <Bidi className="min-w-0 truncate">{title}</Bidi>
                    </Link>
                    {kept[id] !== undefined && (
                      <span className="truncate text-caption text-negative" role="alert" title={kept[id]}>
                        {kept[id]}
                      </span>
                    )}
                    <IconAction label={t('formats.input.undoAdding', { title })} onClick={() => undo(id)}>
                      <path d="M7.5 4.5 3.75 8.25 7.5 12" />
                      <path d="M3.75 8.25h10.5a5.25 5.25 0 0 1 0 10.5H9" />
                    </IconAction>
                  </div>
                )
              })}
            </Flip>
          )}
        </section>
      )}
    </>
  )

  return (
    <div className={fill ? 'flex min-h-0 flex-1 flex-col' : 'flex flex-col'}>
      <div className={fill ? '-mx-2 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-2' : 'flex flex-col'}>{body}</div>
      {!locked && (
        <div className="mt-3 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-hairline pt-2.5">
          <Button
            variant="secondary"
            size="sm"
            icon="add"
            onClick={way === 'typed' ? addTyped : add}
            disabled={way === 'typed' && typed.standing > 0}
          >
            {t('dashboards.make.add')}
          </Button>
          {way === 'typed' && typed.standing > 0 && (
            <span className="text-caption text-negative" role="alert">
              {t(countKey('formats.typed.notAdded', typed.standing), { count: typed.standing })}
            </span>
          )}
          {problems.length > 0 && (
            <span className="text-caption text-negative" role="alert">
              {[
                ...(atFields === 0 ? [] : [t(countKey('formats.input.notAdded', atFields), { count: atFields })]),
                ...aboutRow.map((each) => each.reason),
              ].join(' ')}
            </span>
          )}
          <span className="ms-auto">
            <FormTypedSwitch way={way} onWay={switchTo} refusal={wayRefusal} />
          </span>
        </div>
      )}
    </div>
  )
}
