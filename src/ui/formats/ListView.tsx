import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'

import { parseISODate } from '@/core/time.ts'
import type { ColumnDeclaration, FormatDeclaration } from '@/domain/format/declaration.ts'
import { listGroupable, type DueKey, tickSaid, tickValue, type ListGroup, type ListSetting, type ListShape } from '@/domain/format/view/list.ts'
import { relativeDaySaid, weekdayOf } from '@/domain/format/view/days.ts'
import { withArticle } from '@/domain/format/view/entry.ts'
import { type Said } from '@/domain/format/view/ways.ts'
import { countKey } from '@/i18n/count.ts'
import { useDates, useT, type Translate } from '@/i18n/current.ts'
import type { DateWords } from '@/i18n/dates.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { ActionGlyph } from '@/ui/components/ActionGlyph.tsx'
import { ChoiceField, type Choice } from '@/ui/components/ChoiceField.tsx'
import { useDismiss } from '@/ui/components/useDismiss.ts'
import type { LineCell, ListLine, ListPicture, QuickAdd, QuickField } from '@/ui/formats/listView.ts'
import { toneOf } from '@/ui/formats/tone.ts'

/**
 * **The list** — M53 U4, D-519, ported from U1's approved mockup
 * (`docs/mockups/m53-u1/tasks.html`: its `listView`, `listRow`, `qadd` and
 * `entryList`).
 *
 * One row per line: the tick, the name (which opens the entry), and the
 * line's columns right-aligned — a list of members as dot-chips, a link's name,
 * a date relative to today — late, in negative, only on the column somebody
 * set as the date a row is due by (M54 F2, D-532). Grouped by one column, each group
 * folds, and its ticked rows fold at its foot as *N done*. A quick add line at
 * the top of each group that is one value writes a row with what typed and
 * what the group implies.
 *
 * **One list in two widths**: `wide` is the list view, `narrow` the list
 * beside an open entry (`EntryList`) — the same groups, ticks and quick add,
 * the title with due · link under it. Which groups are folded is kept per
 * format for the session, so it holds in both.
 *
 * A tick is the screen's `updateRow`, judged as `update_format_rows` judges it
 * (the caller's `onTick`), and a row added in place is `record_format_rows`'s
 * batch (`onAdd`).
 *
 * **A tick only where somebody said what done is** (M53 F1, D-524): with no
 * `done` set the list is plain lines, no circle; with one, the circle says
 * what it sets (*Mark done*, *Undo: back to open*), and a tick stays in place
 * a moment with an *Undo* that puts back the member the row held.
 */

/** How long a ticked row stays in place, struck and with its *Undo*, before it sinks into *N done*. */
const SINK_MS = 4000

// ---------------------------------------------------------------- days, in the language now

/** `weekdayOf`'s numbers, Sunday first, as `settings.calendar.short` names them. */
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

/** A date's weekday, short, in the language now: `Fri` · `יום ו׳`. */
function weekdayWord(t: Translate, date: string): string {
  const day = weekdayOf(date)
  const name = day === undefined ? undefined : WEEKDAYS[day]
  return name === undefined ? '' : t(`settings.calendar.short.${name}`)
}

/** A day as the views read it — `Fri 9 Oct 2026` (the engine's `dayText`) — or the text as it came. */
export function dayWords(t: Translate, dates: DateWords, date: string): string {
  const day = parseISODate(date)
  if (day === undefined || weekdayOf(date) === undefined) return date
  return t('views.day', { weekday: weekdayWord(t, date), date: dates.dayMonth(day), year: day.year })
}

/** A date against today in the language now — `in 3 days` (the engine's `relativeDay`) — or nothing. */
export function whenWords(t: Translate, date: string, today: string): string | undefined {
  const said = relativeDaySaid(date, today)
  return said === undefined ? undefined : t(said.key, said.parts)
}

/** A due on a list's line in the language now: `dueSaid`'s key, with the weekday, the date and the year from the day itself. */
function dueWords(t: Translate, dates: DateWords, cell: { readonly said: Said<DueKey>; readonly long: string }): string {
  const day = parseISODate(cell.long)
  if (day === undefined) return cell.long
  return t(cell.said.key, { ...cell.said.parts, weekday: weekdayWord(t, cell.long), date: dates.dayMonth(day), year: day.year })
}

/**
 * **Quick add's placeholder in the language now** (M64 F37): *Add a task ·
 * inbox, due today, Garden shed* — the format's title and the values named are
 * the document's, the rest the catalogue's.
 */
export function quickAddWords(t: Translate, dates: DateWords, title: string, add: Pick<QuickAdd, 'words'>): string {
  const one = t('views.list.quick.one', { article: withArticle(title.toLowerCase()), title })
  const words = add.words.map((word) =>
    word.kind === 'value'
      ? word.text
      : word.kind === 'date'
        ? t('views.list.quick.date', { column: word.column, due: dueWords(t, dates, word) })
        : word.kind === 'yes'
          ? word.column
          : t('views.list.quick.not', { column: word.column }),
  )
  return words.length === 0
    ? t('views.list.quick.add', { one })
    : t('views.list.quick.addWith', { one, words: words.join(t('views.list.quick.joiner')) })
}

/** A group's head: a date's buckets and *No …* are the catalogue's words, a member or a link's row the document's. */
function groupWords(t: Translate, shape: ListShape<ColumnDeclaration>, group: ListGroup<ListLine>): string {
  const column = shape.group
  if (column === undefined) return group.name
  const label = column.name.replace(/_/g, ' ')
  if (group.key === 'link:' || group.key === 'member:') return t('views.list.groups.none', { column: label })
  if (group.key === 'date:none') return t(/date$/i.test(label) ? 'views.list.groups.none' : 'views.list.groups.noDate', { column: label })
  if (group.key === 'date:late') return t(shape.due === column ? 'views.list.groups.late' : 'views.list.groups.beforeToday')
  if (group.key === 'date:today') return t('views.list.groups.today')
  if (group.key === 'date:tomorrow') return t('views.list.groups.tomorrow')
  if (group.key === 'date:week') return t('views.list.groups.week')
  if (group.key === 'date:later') return t('views.list.groups.later')
  return group.name
}

/** What a tick sets and an untick puts back, in the language now (`tickSaid`). */
function tickSentences(
  t: Translate,
  done: NonNullable<ListShape<ColumnDeclaration>['done']>,
  before?: string,
): { readonly header: string; readonly mark: string; readonly undo: string } {
  const said = tickSaid(done, before)
  return { header: t(said.header.key, said.header.parts), mark: t(said.mark.key, said.mark.parts), undo: t(said.undo.key, said.undo.parts) }
}

// ---------------------------------------------------------------- kept for the session

/** Folded groups and opened *N done*s, per format — one list in two widths shares them. */
const folds = new Map<string, { readonly shut: ReadonlySet<string>; readonly open: ReadonlySet<string> }>()
/** What a row held before it was ticked, per format and line — what an untick restores. */
const before = new Map<string, string>()
const listeners = new Set<() => void>()
const NONE = { shut: new Set<string>(), open: new Set<string>() }

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

function useFolds(format: string) {
  const snapshot = (): { readonly shut: ReadonlySet<string>; readonly open: ReadonlySet<string> } => folds.get(format) ?? NONE
  const kept = useSyncExternalStore(subscribe, snapshot, snapshot)
  const change = (part: 'shut' | 'open', key: string): void => {
    const was = folds.get(format) ?? NONE
    folds.set(format, { ...was, [part]: toggled(was[part], key) })
    for (const listener of listeners) listener()
  }
  return { shut: kept.shut, open: kept.open, fold: (key: string) => change('shut', key), show: (key: string) => change('open', key) }
}

// ---------------------------------------------------------------- the list

interface ListLinesProps {
  readonly format: string
  readonly shape: ListShape<ColumnDeclaration>
  readonly groups: readonly ListGroup<ListLine>[]
  readonly width: 'wide' | 'narrow'
  /** The row open beside the list, marked. */
  readonly current?: string | undefined
  /** A new entry being written, as the row it will be, in the group it will land in. */
  readonly draft?: { readonly title: string; readonly group: string | undefined; readonly one: string } | undefined
  /** Nothing is ticked or added — a pack's format, or the conversation's read-only copy. */
  readonly locked: boolean
  /** Write this value into the column that ticks a row. */
  readonly onTick: (line: ListLine, value: string) => void
  readonly onOpen: (line: ListLine) => void
  /**
   * Write a row with this title in this group (`undefined` for the line at the
   * top) — or, where quick add asks the default input view's fields, with
   * these values, column to text; true when it was written.
   */
  readonly onAdd: (group: ListGroup<ListLine> | undefined, title: string, values?: Readonly<Record<string, string>>) => boolean
  /**
   * Whether the narrow list draws its quick add line. An entry's list does not:
   * the list's + is the one way into a new entry there (M64 F10, D-627).
   */
  readonly quickAdd?: boolean | undefined
  /** Quick add's placeholder for a group, or the top's. */
  readonly placeholder: (group: ListGroup<ListLine> | undefined) => string
  /** The default input view's asked fields for a group's quick add (M55 U4), or none: the title alone. */
  readonly quickFields?: ((group: ListGroup<ListLine> | undefined) => readonly QuickChoice[]) | undefined
}

/** A field on quick add's line, with what it offers to choose: a member, a link's row by its name. */
export interface QuickChoice extends QuickField {
  readonly choices?: readonly Choice[] | undefined
}

export function ListLines(props: ListLinesProps) {
  const { format, shape, groups, width, locked } = props
  const t = useT()
  const narrow = width === 'narrow'
  const { shut, open, fold, show } = useFolds(format)
  // Ticked a moment ago, and still drawn in place, struck (the mockup's (d)).
  const [sinking, setSinking] = useState<ReadonlySet<string>>(new Set())
  // The title last added in place, which grows into place once.
  const [fresh, setFresh] = useState<string | undefined>(undefined)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach((each) => window.clearTimeout(each)), [])

  const done = shape.done
  const memoryOf = (line: ListLine): string => `${format}\u0000${line.key}`
  const tick = (line: ListLine): void => {
    if (done === undefined || locked) return
    const memory = memoryOf(line)
    const ticking = !line.ticked
    if (ticking && line.value !== undefined) before.set(memory, line.value)
    const value = tickValue(done, ticking, ticking ? undefined : before.get(memory))
    if (!ticking) before.delete(memory)
    setSinking((was) => {
      const next = new Set(was)
      if (ticking) next.add(line.key)
      else next.delete(line.key)
      return next
    })
    if (ticking) {
      timers.current.push(
        window.setTimeout(() => {
          setSinking((was) => {
            const next = new Set(was)
            next.delete(line.key)
            return next
          })
        }, SINK_MS),
      )
    }
    props.onTick(line, value)
  }

  const add = (group: ListGroup<ListLine> | undefined, title: string, values?: Readonly<Record<string, string>>): boolean => {
    const written = props.onAdd(group, title, values)
    if (written) setFresh(title)
    return written
  }

  const row = (line: ListLine): ReactNode => {
    const struck = line.ticked || sinking.has(line.key)
    const said = done === undefined ? undefined : tickSentences(t, done, before.get(memoryOf(line)))
    const common = {
      line,
      struck,
      fresh: fresh !== undefined && line.title === fresh,
      done: done !== undefined,
      locked,
      words: said,
      // Ticked a moment ago and still in place: the undo, as the untick is.
      undoable: !locked && line.ticked && sinking.has(line.key),
      onTick: () => tick(line),
      onOpen: () => props.onOpen(line),
    }
    return narrow ? (
      <NarrowRow key={line.key} {...common} current={line.id === props.current} />
    ) : (
      <WideRow key={line.key} {...common} />
    )
  }

  const draftRow =
    props.draft === undefined ? null : (
      <div
        aria-current="page"
        className="relative flex w-full items-start gap-2.5 bg-accent-soft px-3 py-1.5 before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-accent"
      >
        {done !== undefined && <span className="mt-0.5 inline-flex size-4 flex-none border-[1.5px] border-ink-secondary" aria-hidden />}
        <Bidi className={`min-w-0 truncate text-body ${props.draft.title === '' ? 'text-ink-secondary italic' : 'text-ink'}`}>
          {props.draft.title === '' ? t('views.list.draft', { one: props.draft.one }) : props.draft.title}
        </Bidi>
      </div>
    )
  const draftKey = props.draft === undefined ? undefined : groups.some((group) => group.key === props.draft?.group) ? props.draft.group : groups[0]?.key

  return (
    <div className="flex flex-col" role="list" aria-label={t('views.list.label')}>
      {narrow && !locked && props.quickAdd !== false && (
        <QuickAddLine
          narrow
          placeholder={props.placeholder(undefined)}
          fields={props.quickFields?.(undefined) ?? []}
          onAdd={(title, values) => add(undefined, title, values)}
        />
      )}
      {groups.map((group) => {
        const bare = shape.group === undefined
        const isShut = shut.has(group.key)
        const opened = group.ticked ? group.rows : group.rows.filter((line) => !line.ticked || sinking.has(line.key))
        const ticked = group.ticked ? [] : group.rows.filter((line) => line.ticked && !sinking.has(line.key))
        const showing = open.has(group.key)
        const count = group.ticked ? group.rows.length : opened.filter((line) => !line.ticked).length
        const head = groupWords(t, shape, group)
        return (
          <section key={group.key} className="flex flex-col" aria-label={bare ? undefined : head}>
            {!bare && (
              <button
                type="button"
                aria-expanded={!isShut}
                onClick={() => fold(group.key)}
                className={
                  narrow
                    ? 'mt-2 flex h-6 w-full items-center gap-1.5 px-3 text-start text-label text-ink-secondary uppercase hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
                    : 'mt-3.5 flex h-8 w-full items-center gap-2 text-start text-body font-medium focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
                }
              >
                <span className="fc-chev text-label" data-open={!isShut} aria-hidden>
                  ▸
                </span>
                {group.member !== undefined && !narrow && <span className="fc-dot" data-tone={toneOf(group.member)} aria-hidden />}
                <Bidi className="min-w-0 truncate">{head}</Bidi>
                <span className="font-normal text-ink-secondary tabular-nums">{String(count)}</span>
              </button>
            )}
            <div className="fc-fold" data-open={!isShut}>
              <div>
                {!narrow && !locked && !group.ticked && group.implies !== undefined && (
                  <QuickAddLine
                    placeholder={props.placeholder(group)}
                    fields={props.quickFields?.(group) ?? []}
                    onAdd={(title, values) => add(group, title, values)}
                  />
                )}
                {draftKey === group.key && draftRow}
                {opened.map(row)}
                {ticked.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={showing}
                    onClick={() => show(group.key)}
                    className={
                      narrow
                        ? 'flex h-6 w-full items-center px-3 text-start text-caption text-ink-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
                        : 'flex h-8 w-full items-center gap-2 border-t border-hairline px-1 text-start text-caption text-ink-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
                    }
                  >
                    {t(countKey(showing ? 'views.list.hideDone' : 'views.list.done', ticked.length), { count: ticked.length })}
                  </button>
                )}
                {showing && ticked.map(row)}
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}

interface RowProps {
  readonly line: ListLine
  readonly struck: boolean
  readonly fresh: boolean
  readonly done: boolean
  readonly locked: boolean
  /** What a tick sets and an untick puts back, said on the circle — or nothing, with no tick. */
  readonly words: { readonly mark: string; readonly undo: string } | undefined
  /** Ticked a moment ago: the *Undo* beside it. */
  readonly undoable: boolean
  readonly onTick: () => void
  readonly onOpen: () => void
}

/** The *Undo* a tick leaves in place for a moment: the untick, said as what it puts back. */
function Undo({ line, words, undoable, onTick }: RowProps) {
  const t = useT()
  if (!undoable || words === undefined) return null
  return (
    <button
      type="button"
      onClick={onTick}
      aria-label={`${words.undo}: ${line.title}`}
      title={words.undo}
      className="fc-pop-enter flex-none px-1 text-caption text-accent underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      {t('views.undo')}
    </button>
  )
}

/** The tick: a 16px square, filled ink when ticked. */
function Tick({ line, struck, done, locked, words, onTick, className = '' }: RowProps & { readonly className?: string }) {
  const t = useT()
  if (!done || words === undefined) return null
  const look = `inline-flex size-4 flex-none items-center justify-center border-[1.5px] ${
    struck ? 'border-ink bg-ink text-background' : 'border-ink-secondary'
  } ${className}`
  if (locked) {
    return (
      <span className={look} aria-label={t(struck ? 'views.list.ticked' : 'views.list.unticked')} role="img">
        {struck && <ActionGlyph name="check" size={12} />}
      </span>
    )
  }
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={struck}
      aria-label={`${struck ? words.undo : words.mark}: ${line.title}`}
      title={struck ? words.undo : words.mark}
      onClick={onTick}
      className={`${look} hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
    >
      {struck && <ActionGlyph name="check" size={12} />}
    </button>
  )
}

function WideRow(props: RowProps) {
  const { line, struck, fresh, onOpen } = props
  return (
    <div
      role="listitem"
      data-line={line.title}
      className={`relative flex h-10 items-center gap-3 border-t border-hairline px-1 hover:bg-surface ${fresh ? 'fc-fresh' : ''}`}
    >
      <Tick {...props} />
      <button
        type="button"
        onClick={onOpen}
        className={`flex min-w-0 flex-1 text-start decoration-hairline-strong underline-offset-[3px] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
          struck ? 'text-ink-tertiary line-through decoration-ink-tertiary' : ''
        }`}
      >
        <Bidi className="min-w-0 truncate">{line.title}</Bidi>
      </button>
      <Undo {...props} />
      <span className="flex flex-none items-center gap-4 text-caption text-ink-secondary">
        {line.cells.map((cell) => (
          <Cell key={cell.column} cell={cell} />
        ))}
      </span>
    </div>
  )
}

function NarrowRow(props: RowProps & { readonly current: boolean }) {
  const { line, struck, fresh, current, onOpen } = props
  // Under the title: the dates and links on the line — due · project.
  const under = line.cells.filter((cell) => cell.kind === 'date' || (cell.kind === 'text' && cell.link))
  return (
    <div
      role="listitem"
      data-line={line.title}
      className={`relative flex w-full items-start gap-2.5 px-3 py-1.5 ${
        current ? 'bg-accent-soft before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-accent' : 'hover:bg-surface'
      } ${fresh ? 'fc-fresh' : ''}`}
    >
      <Tick {...props} className="mt-0.5" />
      <button
        type="button"
        aria-current={current ? 'page' : undefined}
        onClick={onOpen}
        className="flex min-w-0 flex-1 flex-col text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Bidi className={`min-w-0 truncate text-body ${struck ? 'text-ink-tertiary line-through' : 'text-ink'}`}>
          {line.title}
        </Bidi>
        {under.length > 0 && (
          <span className="flex flex-wrap gap-2 text-caption text-ink-secondary">
            {under.map((cell, index) => (
              <span key={cell.column} className="inline-flex items-center gap-1.5">
                {index > 0 && <span className="text-ink-tertiary">·</span>}
                {cell.kind === 'date' ? (
                  <span className={cell.late ? 'text-negative' : ''}>
                    <DueText cell={cell} />
                  </span>
                ) : (
                  cell.kind === 'text' && <Bidi>{cell.text}</Bidi>
                )}
              </span>
            ))}
          </span>
        )}
      </button>
      <Undo {...props} />
    </div>
  )
}

/** One value on the wide line: chips with a dot, a member with its tone, a due right-aligned. */
/** A due on a line, in the language now. */
function DueText({ cell }: { cell: { readonly said: Said<DueKey>; readonly long: string } }) {
  const t = useT()
  const dates = useDates()
  return <>{dueWords(t, dates, cell)}</>
}

export function Cell({ cell }: { cell: LineCell }) {
  switch (cell.kind) {
    case 'chips':
      return (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {cell.members.map((member) => (
            <span key={member} className="inline-flex items-center gap-1 whitespace-nowrap">
              <i className="inline-block size-1.5 rounded-full bg-ink-tertiary" aria-hidden />
              <Bidi>{member.replace(/_/g, ' ')}</Bidi>
            </span>
          ))}
        </span>
      )
    case 'member':
      return (
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className="fc-dot" data-tone={toneOf(cell.member)} aria-hidden />
          {cell.member.replace(/_/g, ' ')}
        </span>
      )
    case 'date':
      return (
        <span className={`min-w-[84px] text-end tabular-nums ${cell.late ? 'text-negative' : ''}`} title={cell.long}>
          <DueText cell={cell} />
        </span>
      )
    case 'text':
      return <Bidi className="max-w-[16rem] truncate">{cell.text}</Bidi>
  }
}

/**
 * **Quick add** (the mockup's (e)): Enter writes the title with what the group
 * implies and keeps the line for the next; Esc clears. Its placeholder names
 * every value the row will take besides its title.
 */
function QuickAddLine({
  placeholder,
  fields,
  onAdd,
  narrow = false,
}: {
  placeholder: string
  /** The default input view's asked fields; none is the title alone. */
  fields: readonly QuickChoice[]
  onAdd: (title: string, values?: Readonly<Record<string, string>>) => boolean
  narrow?: boolean
}) {
  if (fields.length > 0) return <QuickFieldsLine placeholder={placeholder} fields={fields} onAdd={onAdd} narrow={narrow} />
  return <QuickTitleLine placeholder={placeholder} onAdd={onAdd} narrow={narrow} />
}

function QuickTitleLine({
  placeholder,
  onAdd,
  narrow,
}: {
  placeholder: string
  onAdd: (title: string) => boolean
  narrow: boolean
}) {
  const t = useT()
  const [text, setText] = useState('')
  return (
    <label
      className={
        narrow
          ? 'mx-3 flex h-8 items-center border-b border-hairline text-body text-ink-secondary focus-within:shadow-[inset_2px_0_0_var(--color-accent)]'
          : 'group flex h-10 items-center gap-3 border-t border-hairline px-1 text-ink-secondary focus-within:shadow-[inset_2px_0_0_var(--color-accent)]'
      }
    >
      {!narrow && (
        <span className="inline-flex w-4 justify-center" aria-hidden>
          <ActionGlyph name="add" size={14} />
        </span>
      )}
      <input
        value={text}
        data-arrows={narrow ? undefined : ''}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && text !== '') {
            event.stopPropagation()
            setText('')
            return
          }
          if (event.key !== 'Enter' || text.trim() === '') return
          event.preventDefault()
          if (onAdd(text.trim())) setText('')
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-ink outline-none placeholder:text-ink-secondary"
      />
      {!narrow && <span className="text-caption whitespace-nowrap opacity-0 group-focus-within:opacity-100">{t('views.list.keys')}</span>}
    </label>
  )
}

/** The types whose quick field is narrow: a day, a figure, a member. */
const QUICK_NARROW: ReadonlySet<string> = new Set(['date', 'datetime', 'time', 'month', 'number', 'integer', 'money', 'quantity', 'percent', 'duration', 'boolean', 'enum'])

/**
 * **Quick add with the view's fields** (M55 U4, D-533, U1's brief §6): where
 * the format has an input view used for Add, the line is that view's asked
 * fields in its order. The first takes the placeholder, which names what the
 * row takes besides (*Add a card charge · date today*); the others follow,
 * each with its column's name as a small label before it — never a
 * placeholder alone. Tab crosses them, Enter adds with the view's defaults,
 * Esc clears them all, and after Enter the line goes back to where it
 * started. Beside an entry the first field is the line, and the others open
 * under it, a 32px row each, while the line has focus or holds text. Nothing
 * is parsed from what is typed.
 */
function QuickFieldsLine({
  placeholder,
  fields,
  onAdd,
  narrow,
}: {
  placeholder: string
  fields: readonly QuickChoice[]
  onAdd: (title: string, values?: Readonly<Record<string, string>>) => boolean
  narrow: boolean
}) {
  const t = useT()
  const starts: Readonly<Record<string, string>> = Object.fromEntries(fields.map((each) => [each.column.name, each.start]))
  const startKey = JSON.stringify(starts)
  const [values, setValues] = useState<Readonly<Record<string, string>>>(starts)
  const [inside, setInside] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // A group's value, or the view's defaults, changed: the line starts again from them.
  useEffect(() => setValues(starts), [startKey])
  const changed = fields.some((each) => (values[each.column.name] ?? '') !== each.start)
  const [first, ...rest] = fields
  if (first === undefined) return null
  const toFirst = (): void => box.current?.querySelector<HTMLElement>('input')?.focus()

  const keys = (event: KeyboardEvent<HTMLElement>): void => {
    // What an open list took first is its: Enter picks, Escape closes it.
    if (event.defaultPrevented) return
    if (event.key === 'Escape' && changed) {
      event.stopPropagation()
      setValues(starts)
      toFirst()
      return
    }
    if (event.key !== 'Enter' || !changed) return
    event.preventDefault()
    const typed = Object.fromEntries(fields.map((each) => [each.column.name, (values[each.column.name] ?? '').trim()]))
    if (onAdd(typed[first.column.name] ?? '', typed)) {
      setValues(starts)
      toFirst()
    }
  }

  const control = (field: QuickChoice, at: number): ReactNode => {
    const name = field.column.name
    const text = values[name] ?? ''
    const set = (next: string): void => setValues((was) => ({ ...was, [name]: next }))
    const look =
      at === 0
        ? 'h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-ink outline-none placeholder:text-ink-secondary'
        : `h-7 w-full min-w-0 border border-hairline-strong bg-background px-2 text-body text-ink outline-none focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
            QUICK_NARROW.has(field.column.type) ? 'tabular-nums' : ''
          }`
    const said = at === 0 ? placeholder : field.label
    const shown = at === 0 ? { placeholder } : {}
    if (field.choices !== undefined) {
      return <ChoiceField text={text} choices={field.choices} filter onText={set} onPick={(choice) => set(choice.value)} aria-label={said} dir="auto" {...shown} className={look} />
    }
    return (
      <input
        value={text}
        data-arrows={narrow || at > 0 ? undefined : ''}
        onChange={(event) => set(event.target.value)}
        aria-label={said}
        // A Hebrew value reads right to left inside the left-to-right line (the Bidi rule).
        dir="auto"
        {...shown}
        className={look}
      />
    )
  }

  const labelled = (field: QuickChoice, at: number): ReactNode => (
    <label
      key={field.column.name}
      className={
        narrow
          ? 'flex h-8 items-center gap-2 border-b border-hairline'
          : `flex flex-none items-center gap-1.5 ${QUICK_NARROW.has(field.column.type) ? 'w-40' : 'w-52'}`
      }
    >
      <span className={`flex-none text-label text-ink-secondary uppercase ${narrow ? 'flex w-20 min-w-0' : ''}`}>
        <Bidi className={narrow ? 'min-w-0 truncate' : undefined}>{field.label}</Bidi>
      </span>
      {control(field, at)}
    </label>
  )

  return (
    <div
      ref={box}
      onKeyDown={keys}
      onFocus={() => setInside(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInside(false)
      }}
      className={
        narrow
          ? 'mx-3 flex flex-col'
          : 'group flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline px-1 py-1 text-ink-secondary focus-within:shadow-[inset_2px_0_0_var(--color-accent)]'
      }
    >
      {narrow ? (
        <label className="flex h-8 items-center border-b border-hairline text-body text-ink-secondary focus-within:shadow-[inset_2px_0_0_var(--color-accent)]">
          {control(first, 0)}
        </label>
      ) : (
        <label className="flex h-8 min-w-48 flex-1 items-center gap-3">
          <span className="inline-flex w-4 justify-center" aria-hidden>
            <ActionGlyph name="add" size={14} />
          </span>
          {control(first, 0)}
        </label>
      )}
      {/* Beside an entry, the others open under the line while it has focus or holds text. */}
      {(!narrow || inside || changed) && rest.map((field, at) => labelled(field, at + 1))}
      {!narrow && <span className="text-caption whitespace-nowrap opacity-0 group-focus-within:opacity-100">{t('views.list.keys')}</span>}
    </div>
  )
}

// ---------------------------------------------------------------- the settings, in place

/**
 * **The list's settings, in place** (the mockup's (a)): one 32px row of menus
 * above the list — *Group by*, the tick, *Line* — never a settings screen. The
 * tick's says what a tick sets (*Ticking marks state done*) or *No ticks*, and
 * opens *Tick to mark…* — each enum's members and each yes/no — and *No ticks*
 * (M53 F1, D-524): nothing is ticked until somebody says what done is. *Due*
 * is the same for lateness (M54 F2, D-532): a date says *late* only once
 * somebody picks it as the date a row is due by.
 */
function ListSettings({
  shape,
  columns,
  locked,
  onGroup,
  onDone,
  onNoTicks,
  onDue,
  onLine,
}: {
  shape: ListShape<ColumnDeclaration>
  columns: readonly ColumnDeclaration[]
  /** The conversation's read-only copy: the settings are said, not offered. */
  locked: boolean
  onGroup: (column: string | undefined) => void
  onDone: (column: string, member: string) => void
  /** No ticks: the list's `done` cleared. */
  onNoTicks: () => void
  /** The date a row is due by, or none. */
  onDue: (column: string | undefined) => void
  onLine: (columns: readonly string[]) => void
}) {
  const t = useT()
  const nothing = t('views.list.nothing')
  const dated = columns.filter((column) => column.type === 'date')
  const groupable = columns.filter(listGroupable)
  const lineable = columns.filter((column) => column !== shape.name)
  const doneable = columns.flatMap((column) =>
    column.type === 'enum'
      ? (column.values ?? []).map((member) => ({ column: column.name, member }))
      : column.type === 'boolean'
        ? [{ column: column.name, member: 'true' }]
        : [],
  )
  const doneText = (column: string, member: string): string =>
    member === 'true'
      ? t('views.list.doneYes', { column: column.replace(/_/g, ' ') })
      : t('views.list.doneText', { column: column.replace(/_/g, ' '), member: member.replace(/_/g, ' ') })
  const ticking = shape.done === undefined ? t('views.list.noTicks') : tickSentences(t, shape.done).header
  const lines = shape.lines.map((column) => column.name)
  return (
    <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline px-6 py-1 text-caption text-ink-secondary">
      <span className="inline-flex items-center gap-1">
        {t('views.list.groupBy')}
        <Menu label={t('views.list.groupBy')} said={shape.group === undefined ? nothing : shape.group.name.replace(/_/g, ' ')} locked={locked}>
          {(close) => (
            <>
              {groupable.map((column) => (
                <MenuItem
                  key={column.name}
                  on={shape.group === column}
                  hint={
                    t(
                      column.type === 'date'
                        ? shape.due === column
                          ? 'views.list.hintDue'
                          : 'views.list.hintDate'
                        : column.type === 'link'
                          ? 'views.list.hintLink'
                          : 'views.list.hintEnum',
                    )
                  }
                  onPick={() => {
                    onGroup(column.name)
                    close()
                  }}
                >
                  {column.name.replace(/_/g, ' ')}
                </MenuItem>
              ))}
              <MenuItem
                on={shape.group === undefined}
                onPick={() => {
                  onGroup(undefined)
                  close()
                }}
              >
                {t('views.list.nothingItem')}
              </MenuItem>
            </>
          )}
        </Menu>
      </span>
      {(doneable.length > 0 || shape.done !== undefined) && !(locked && shape.done === undefined) && (
        <span className="inline-flex items-center gap-1">
          <Menu label={t('views.list.tickTo')} said={ticking} locked={locked}>
            {(close) => (
              <>
                {doneable.map((each) => (
                  <MenuItem
                    key={`${each.column}:${each.member}`}
                    on={shape.done?.column.name === each.column && shape.done.members[0] === each.member}
                    onPick={() => {
                      onDone(each.column, each.member)
                      close()
                    }}
                  >
                    {doneText(each.column, each.member)}
                  </MenuItem>
                ))}
                <MenuItem
                  on={shape.done === undefined}
                  onPick={() => {
                    onNoTicks()
                    close()
                  }}
                >
                  {t('views.list.noTicks')}
                </MenuItem>
              </>
            )}
          </Menu>
        </span>
      )}
      {dated.length > 0 && !(locked && shape.due === undefined) && (
        <span className="inline-flex items-center gap-1">
          {t('views.list.dueBy')}
          <Menu label={t('views.list.dueBy')} said={shape.due === undefined ? nothing : shape.due.name.replace(/_/g, ' ')} locked={locked}>
            {(close) => (
              <>
                {dated.map((column) => (
                  <MenuItem
                    key={column.name}
                    on={shape.due === column}
                    onPick={() => {
                      onDue(column.name)
                      close()
                    }}
                  >
                    {column.name.replace(/_/g, ' ')}
                  </MenuItem>
                ))}
                <MenuItem
                  on={shape.due === undefined}
                  onPick={() => {
                    onDue(undefined)
                    close()
                  }}
                >
                  {t('views.list.nothingItem')}
                </MenuItem>
              </>
            )}
          </Menu>
        </span>
      )}
      <span className="inline-flex items-center gap-1">
        {t('views.list.line')}
        <Menu label={t('views.list.lineMenu')} said={lines.length === 0 ? nothing : lines.map((name) => name.replace(/_/g, ' ')).join(', ')} locked={locked}>
          {() =>
            lineable.map((column) => {
              const on = lines.includes(column.name)
              return (
                <MenuItem
                  key={column.name}
                  on={on}
                  onPick={() => onLine(on ? lines.filter((name) => name !== column.name) : [...lines, column.name])}
                >
                  {column.name.replace(/_/g, ' ')}
                </MenuItem>
              )
            })
          }
        </Menu>
      </span>
    </div>
  )
}

/** A setting's value that opens its menu. */
function Menu({
  label,
  said,
  locked,
  children,
}: {
  label: string
  said: string
  locked: boolean
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const dismiss = useDismiss(open, box, () => setOpen(false))
  if (locked) return <Bidi className="px-1 text-ink">{said}</Bidi>
  return (
    <span ref={box} className="relative inline-flex" onKeyDown={dismiss}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${said}`}
        onClick={() => setOpen((was) => !was)}
        className="inline-flex h-6 items-center gap-1 px-1 text-ink hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Bidi>{said}</Bidi>
        <span className="text-label text-ink-secondary" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className="fc-pop-enter absolute top-full start-0 z-30 mt-1 flex max-h-[60vh] w-60 flex-col overflow-y-auto rounded-md border border-hairline-strong bg-elevated p-1 text-body text-ink shadow-[var(--shadow-pop)]"
        >
          <div className="px-2 pt-1 pb-2 text-label text-ink-secondary uppercase">{label}</div>
          {children(() => setOpen(false))}
        </div>
      )}
    </span>
  )
}

function MenuItem({ on, hint, onPick, children }: { on: boolean; hint?: string; onPick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      onClick={onPick}
      className="flex h-7 items-center gap-2 rounded px-2 text-start hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="inline-flex w-3.5 justify-center text-ink" aria-hidden>
        {on && <ActionGlyph name="check" size={12} />}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint !== undefined && <span className="text-caption text-ink-secondary">{hint}</span>}
    </button>
  )
}

// ---------------------------------------------------------------- the list view

/**
 * **The list view** — `#/formats/<name>/list`: the settings in place, what the
 * last tick or quick add was refused with, and the list, wide. Clicking a name
 * opens the entry with the same list beside it, narrow.
 */
export function ListPage({
  picture,
  declaration,
  locked,
  refusal,
  onTick,
  onAdd,
  placeholder,
  quickFields,
  onOpen,
  onSetting,
}: {
  picture: ListPicture
  declaration: FormatDeclaration
  locked: boolean
  refusal: string | undefined
  onTick: (picture: ListPicture, line: ListLine, value: string) => void
  onAdd: (picture: ListPicture, group: ListGroup<ListLine> | undefined, title: string, values?: Readonly<Record<string, string>>) => boolean
  placeholder: (picture: ListPicture, group: ListGroup<ListLine> | undefined) => string
  /** The default input view's asked fields on quick add's line (M55 U4), or none. */
  quickFields?: ((picture: ListPicture, group: ListGroup<ListLine> | undefined) => readonly QuickChoice[]) | undefined
  onOpen: (line: ListLine) => void
  /** Change these columns' list settings, each from what it holds — one write. */
  onSetting: (columns: readonly string[], change: (column: string, was: ListSetting) => ListSetting) => void
}) {
  const { shape } = picture
  const names = declaration.columns.map((column) => column.name)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListSettings
        shape={shape}
        columns={declaration.columns}
        locked={locked}
        onGroup={(column) =>
          onSetting(
            [...new Set([...(shape.group === undefined ? [] : [shape.group.name]), ...(column === undefined ? [] : [column])])],
            (name, was) => ({ ...was, group: name === column }),
          )
        }
        onDone={(column, member) => onSetting([column], (_name, was) => ({ ...was, done: [member] }))}
        onNoTicks={() => {
          const column = shape.done?.column.name
          if (column !== undefined) onSetting([column], (_name, was) => ({ group: was.group, line: was.line, due: was.due }))
        }}
        onDue={(column) =>
          onSetting(
            [...new Set([...(shape.due === undefined ? [] : [shape.due.name]), ...(column === undefined ? [] : [column])])],
            (name, was) => ({ ...was, due: name === column }),
          )
        }
        onLine={(chosen) =>
          onSetting(
            names.filter((name) => name !== shape.name?.name),
            (name, was) => ({ ...was, line: chosen.includes(name) }),
          )
        }
      />
      {refusal !== undefined && (
        <p className="fc-pop-enter shrink-0 border-b border-hairline px-6 py-2 text-caption text-negative" role="status">
          <Bidi>{refusal}</Bidi>
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="px-6 pt-2 pb-16">
          <ListLines
            format={declaration.name}
            shape={shape}
            groups={picture.groups}
            width="wide"
            locked={locked}
            onTick={(line, value) => onTick(picture, line, value)}
            onOpen={onOpen}
            onAdd={(group, title, values) => onAdd(picture, group, title, values)}
            placeholder={(group) => placeholder(picture, group)}
            quickFields={quickFields === undefined ? undefined : (group) => quickFields(picture, group)}
          />
        </div>
      </div>
    </div>
  )
}
