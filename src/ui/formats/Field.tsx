/**
 * **One field of an entry, and the control its type gets** — text, figure, date, choice, tick or link — with its show-as menu, what a worked-out column says, and the form that makes a linked row in place (M55 U6, D-550). One file because they draw one another: a field draws its control, a link control opens the form, and the form draws fields.
 *
 * Split from EntryView.tsx (M67 U9, DUP-28).
 */

import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { toDecimalString } from '@/core/money.ts'
import type { RowDerived } from '@/data/repositories/formatDerivedRepository.ts'
import type { RowAggregate } from '@/data/repositories/formatJoinRepository.ts'
import { aggregateFigure, aggregateSentence } from '@/domain/format/aggregate.ts'
import type { ColumnDeclaration } from '@/domain/format/declaration.ts'
import type { DerivedValue } from '@/domain/format/derived.ts'
import { figureText } from '@/domain/format/identity.ts'
import { currencyKeyOf, unitKeyOf } from '@/domain/format/row.ts'
import { draftOfMembers, withField, type RowDraft } from '@/domain/format/rowDraft.ts'
import type { UnitTable } from '@/domain/format/unit.ts'
import { showAsHintKey, showAsKey, wayOf, waysFor, workedOutType, type ShowAs } from '@/domain/format/view/ways.ts'
import { entryLabel, entryWayOf } from '@/domain/format/view/entry.ts'
import { relativeDay } from '@/domain/format/view/days.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { membersOfDraft } from '@/domain/format/rowDraft.ts'
import { AddMember, isPercentFigure, MARKED, PickMenu, Shown, type Part, type ShownColumn } from './EntryValue.tsx'
import { FileField, FileLink } from './FileLink.tsx'
import { useDismiss } from '@/ui/components/useDismiss.ts'
import { MembersField } from './MembersField.tsx'
import { type LinkedRow } from '@/ui/formats/LinkViews.tsx'
import { StateChip } from '@/ui/formats/StateChip.tsx'
import { Button } from '@/ui/components/Button.tsx'
import type { LinkChoice, LinkedRefusal, NewLinked } from '@/ui/formats/linkTargets.ts'
import { ChoiceField } from '@/ui/components/ChoiceField.tsx'
import { IconAction } from '@/ui/components/IconAction.tsx'
import { CurrencyField } from '@/ui/formats/TypedField.tsx'
import { labelOf, linkChoice, memberWords, menuOf } from './cellText.ts'
import { describe, EyeGlyph, type Mover } from './FieldsList.tsx'
import { HUG, NO_LABELS, NO_LINKED, PRESSED_OPEN, SEAMLESS, TYPED } from './fieldStyle.ts'
import { bounds, FigureField, GrowingText, MarkdownField, Slider, TimeField } from './inputs.tsx'

/**
 * **What makes a row a link field names and no row has** (M55 U6, D-550) —
 * the screen's, given to every link field under it: the target's one-word
 * name, the row a typed name would make and what it still asks, and the
 * write, which is `record_format_rows`'s batch. Missing where nothing may be
 * written: a pack's format, a copy nothing is saved from.
 */
export interface LinkMaker {
  readonly one: (target: string) => string
  readonly plan: (target: string, name: string) => NewLinked | undefined
  /** The rows a link of the row being made may name. */
  readonly choices: (target: string) => readonly LinkChoice[]
  readonly make: (made: NewLinked) => { readonly id: string } | { readonly refusals: readonly LinkedRefusal[] }
  readonly units: UnitTable
  readonly today: string
}

export const LinkMakerContext = createContext<LinkMaker | undefined>(undefined)

/** A row being made from a link field: what it holds so far, and why it was refused. */
export interface Making {
  readonly made: NewLinked
  readonly refusals: readonly LinkedRefusal[]
}

/**
 * **A link field's own small form, under it** (M55 U6, D-550): the name
 * typed, and the target's required columns nothing fills — each the entry's
 * own field, with its refusal said at it (M55 U5). Add makes the row and
 * links it; Esc, or Cancel, leaves the link field as typed.
 */
export function NewLinkForm({
  making,
  maker,
  onChange,
  onAdd,
  onCancel,
}: {
  making: Making
  maker: LinkMaker
  onChange: (next: Making) => void
  onAdd: () => void
  onCancel: () => void
}) {
  const t = useT()
  const { made, refusals } = making
  const one = made.format.title.toLowerCase()
  const fields = [...(made.named === undefined ? [] : [made.named]), ...made.asks]
  const atNoField = refusals.filter((each) => each.column === undefined || !fields.some((column) => column.name === each.column))
  return (
    <div
      data-new-link
      role="group"
      aria-label={t('formats.entry.newOne', { one })}
      className="flex min-w-72 flex-col gap-3 border-t border-hairline pt-3"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        onCancel()
      }}
    >
      <p className="fc-label">
        <Phrase text={t('formats.entry.newOne')} parts={{ one: <Bidi>{one}</Bidi> }} />
      </p>
      {fields.map((column, at) => {
        const way = entryWayOf(column, undefined, false)
        return (
          <Field
            key={column.name}
            column={column}
            part="text"
            way={way === 'markdown' ? 'line' : way}
            offered={[way]}
            one={one}
            draft={made.draft}
            units={maker.units}
            top={undefined}
            oneUnit={undefined}
            linked={NO_LINKED}
            today={maker.today}
            choices={column.target === undefined ? [] : maker.choices(column.target)}
            labels={NO_LABELS}
            readOnly={false}
            fresh
            marked={false}
            refused={refusals.find((each) => each.column === column.name)?.reason}
            mover={undefined}
            dimmed={false}
            autoFocus={at === (made.asks.length > 0 ? 1 : 0)}
            onChange={(key, text) => onChange({ made: { ...made, draft: withField(made.draft, key, text) }, refusals })}
            onPick={(key, text) => onChange({ made: { ...made, draft: withField(made.draft, key, text) }, refusals })}
            onFocus={() => undefined}
            onLeave={() => undefined}
            onSubmit={onAdd}
            onRevert={() => undefined}
            onChoose={() => undefined}
            onOpen={() => undefined}
          />
        )
      })}
      {atNoField.map((each) => (
        <p key={each.reason} className="max-w-prose text-caption text-negative">
          {each.reason}
        </p>
      ))}
      <span className="flex gap-2">
        <Button size="sm" onClick={onAdd}>
          {t('formats.rows.add')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t('formats.table.cancel')}
        </Button>
      </span>
    </div>
  )
}

/**
 * **One column on the entry**: its name over its value — or beside it, in the
 * header line — a hairline under it at rest and the box when pointed at (D-294, D-627). The glyph
 * beside the name, on hover, is how the column is shown (M35 U2's pick: on the
 * field, not in Arrange; M35 U3, D-402: Show as).
 */
export function Field({
  column,
  part,
  way,
  offered,
  one,
  draft,
  units,
  top,
  oneUnit,
  linked,
  today,
  choices,
  labels,
  readOnly,
  fresh,
  marked,
  refused,
  mover,
  dimmed,
  autoFocus = false,
  hint: hinted = true,
  onChange,
  onPick,
  onFocus,
  onLeave,
  onSubmit,
  onRevert,
  onChoose,
  onOpen,
}: {
  column: ColumnDeclaration
  part: Part
  way: ShowAs
  offered: readonly ShowAs[]
  /** The format's one, as "For every task" says it. */
  one: string
  draft: RowDraft
  units: UnitTable
  top: number | undefined
  oneUnit: string | undefined
  linked: ReadonlyMap<string, LinkedRow>
  today: string
  choices: readonly LinkChoice[]
  labels: ReadonlyMap<string, string>
  readOnly: boolean
  fresh: boolean
  marked: boolean
  refused: string | undefined
  mover: Mover | undefined
  /** A hidden field drawn because "N hidden" was pressed: dimmed, and tagged so. */
  dimmed: boolean
  /** Focus its control when drawn: the first field a link's inline form asks (M55 U6). */
  autoFocus?: boolean
  /** Whether a focused field says how it writes — an input view's do not: Add writes them all (M55 U3). */
  hint?: boolean
  onChange: (key: string, text: string) => void
  onPick: (key: string, text: string) => void
  /** Focus came into the field: it stays drawn until it is left (M53 U3). */
  onFocus: () => void
  onLeave: () => void
  /** Enter in a new entry's title: Add (M53 U3). */
  onSubmit: (() => void) | undefined
  onRevert: () => void
  onChoose: (way: ShowAs) => void
  onOpen: (format: string, id: string) => void
}) {
  const t = useT()
  const [focused, setFocused] = useState(false)
  // **A refused field is outlined and named there** (M55 U5, D-545): every
  // control in it is `aria-invalid` and described by the sentence under it —
  // set here once for whichever control the column's type draws.
  const box = useRef<HTMLElement>(null)
  const said = useId()
  useLayoutEffect(() => {
    for (const control of box.current?.querySelectorAll('input, textarea') ?? []) {
      // A link's inline form under this field has fields, and refusals, of its own.
      const form = control.closest('[data-new-link]')
      if (form !== null && !form.contains(box.current)) continue
      if (refused === undefined) {
        control.removeAttribute('aria-invalid')
        if (control.getAttribute('aria-describedby') === said) control.removeAttribute('aria-describedby')
      } else {
        control.setAttribute('aria-invalid', 'true')
        control.setAttribute('aria-describedby', said)
      }
    }
  })
  useEffect(() => {
    if (autoFocus) box.current?.querySelector<HTMLElement>('input, textarea')?.focus()
    // Once, as the field is drawn.
  }, [])
  // The label as words (M53 U3): `done_on` reads "done on", `estimate_h` "estimate".
  const label = entryLabel(column)
  const empty = (draft[column.name] ?? '').trim() === '' || draft[column.name] === '[]'
  const [menu, setMenu] = useState(false)
  const showAs = !readOnly && (offered.length > 1 || mover !== undefined) && (
    <ShowAsMenu
      name={column.name}
      way={way}
      offered={offered}
      one={one}
      open={menu}
      setOpen={setMenu}
      onChoose={onChoose}
      mover={mover}
    />
  )
  const drag = mover?.drag
  // **A shown field is dragged by its label** (M53 U2), within its part; the
  // value under it stays typable, since only the label drags.
  const grabbed = (label: ReactNode) =>
    drag === undefined ? (
      label
    ) : (
      <span
        draggable
        className="cursor-grab active:cursor-grabbing"
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', column.name)
          drag.start(column.name)
        }}
        onDragEnd={drag.end}
      >
        {label}
      </span>
    )
  const hiddenTag = dimmed && (
    <span className="border border-dashed border-hairline-strong px-1 text-label text-ink-secondary uppercase">
      {t('formats.entry.hiddenTag')}
    </span>
  )
  const name = (
    <span className="flex min-h-5 items-center gap-1.5">
      {grabbed(
        <span
          className={`fc-label ${part === 'header' ? 'text-ink-secondary' : ''}`}
          title={describe(column, t)}
        >
          <Bidi>{label}</Bidi>
          {column.required && empty && <span className="ms-1 text-ink-secondary normal-case">{t('formats.entry.needed')}</span>}
        </span>,
      )}
      {hiddenTag}
      {showAs}
    </span>
  )
  const control = (
    <Control
      column={column}
      way={way}
      part={part}
      draft={draft}
      units={units}
      top={top}
      oneUnit={oneUnit}
      linked={linked}
      today={today}
      choices={choices}
      labels={labels}
      readOnly={readOnly}
      marked={marked}
      onChange={onChange}
      onPick={onPick}
      onEnter={() => {
        // Enter in a new entry's title adds it (U1's choice d).
        if (onSubmit !== undefined) {
          onSubmit()
          return
        }
        // Enter writes the field, as its hint says, and does not wait for the
        // blur to: a page without focus — the demo's frame — gets none (M33 U6).
        // The blur that follows sets the same field leaving in the same batch.
        if (!readOnly) onLeave()
        const active = document.activeElement
        if (active instanceof HTMLElement) active.blur()
      }}
      onOpen={onOpen}
    />
  )
  const hint =
    hinted && focused && !readOnly && TYPED.has(way) && column.type !== 'boolean' ? (
      <span className="text-label text-ink-secondary">
        {t(fresh ? 'formats.entry.hintFresh' : 'formats.entry.hintWrites')}
      </span>
    ) : null

  return (
    <section
      ref={box}
      className={`group/field relative flex min-w-0 ${refused === undefined ? '' : 'fc-problem'} ${part === 'header' ? 'flex-row items-center gap-2' : 'flex-col gap-1'} border-t-2 ${drag !== undefined && drag.over === column.name && drag.accepts(column.name) ? 'border-accent' : 'border-transparent'} ${drag?.dragging === column.name ? 'opacity-50' : dimmed ? 'opacity-[.55]' : ''}`}
      aria-label={column.name}
      data-field={column.name}
      onFocus={() => {
        setFocused(true)
        onFocus()
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setFocused(false)
        if (!readOnly) onLeave()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !readOnly && !fresh && !menu) {
          event.preventDefault()
          onRevert()
        }
      }}
      onDragOver={
        drag === undefined
          ? undefined
          : (event) => {
              // A field takes a drop only from its own part.
              if (!drag.accepts(column.name)) return
              event.preventDefault()
              drag.hover(column.name)
            }
      }
      onDrop={
        drag === undefined
          ? undefined
          : (event) => {
              event.preventDefault()
              drag.drop(column.name)
            }
      }
    >
      {part !== 'title' && part !== 'links' && name}
      {part === 'links' && (
        <h3 className="flex items-center gap-1.5 pb-1">
          {grabbed(
            <span className="fc-label">
              <Bidi>{label}</Bidi>
            </span>,
          )}
          {hiddenTag}
          {showAs}
        </h3>
      )}
      {control}
      {hint}
      {refused !== undefined && (
        <p id={said} className="max-w-prose text-caption text-negative">
          {refused}
        </p>
      )}
    </section>
  )
}

/**
 * **A field's ⋯** — how a column is shown, picked on the field (M35 U2's pick
 * 3; M35 U3, D-402), and since M53 U2 where Move up, Move down and Hide are
 * too. How it is shown is kept per format beside the declaration, so it holds
 * for every entry; it never reaches the sheet's cells or the board's cards
 * (pick 4). A worked-out column's has Show as alone.
 */
function ShowAsMenu({
  name,
  way,
  offered,
  one,
  open,
  setOpen,
  onChoose,
  mover,
}: {
  name: string
  way: ShowAs
  offered: readonly ShowAs[]
  one: string
  open: boolean
  setOpen: (open: boolean) => void
  onChoose: (way: ShowAs) => void
  mover?: Mover | undefined
}) {
  const t = useT()
  const box = useRef<HTMLSpanElement>(null)
  const dismissKey = useDismiss(open, box, () => setOpen(false))
  const label = mover === undefined ? t('formats.entry.showAs', { name }) : t('formats.entry.more', { name })
  const ways = offered.length > 1
  const act = (then: () => void) => () => {
    setOpen(false)
    then()
  }
  const item =
    'flex w-full items-center gap-2.5 px-3 py-1.5 text-start text-body hover:bg-accent-soft disabled:opacity-35 disabled:hover:bg-transparent'
  return (
    <span ref={box} className="relative inline-flex" onKeyDown={dismissKey}>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        data-more={mover === undefined ? undefined : ''}
        className={`inline-flex h-5 w-5 items-center justify-center text-ink-tertiary hover:text-ink focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${open ? 'opacity-100' : 'opacity-0 group-hover/field:opacity-100 group-hover/worked:opacity-100'}`}
        onClick={() => setOpen(!open)}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden>
          <circle cx="3.5" cy="8" r="1.3" />
          <circle cx="8" cy="8" r="1.3" />
          <circle cx="12.5" cy="8" r="1.3" />
        </svg>
      </button>
      {open && (
        <span
          role="menu"
          className="fc-pop-enter absolute top-6 start-0 z-20 flex min-w-[220px] flex-col border border-hairline-strong bg-elevated py-1 shadow-[var(--shadow-pop)]"
        >
          {ways && (
            <span className="fc-label px-3 pt-1.5 pb-1 text-ink-secondary">
              <Phrase text={t('formats.entry.showAs')} parts={{ name: <Bidi>{name}</Bidi> }} />
            </span>
          )}
          {ways && offered.map((each) => (
            <button
              key={each}
              type="button"
              role="menuitemradio"
              aria-checked={each === way}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-start text-body hover:bg-accent-soft"
              onClick={() => {
                setOpen(false)
                onChoose(each)
              }}
            >
              <span className="w-3.5 text-accent">{each === way ? '✓' : ''}</span>
              {t(showAsKey(each))}
              {showAsHintKey(each) !== undefined && (
                <span className="ms-auto ps-3 text-caption text-ink-secondary">{t(showAsHintKey(each) ?? showAsKey(each))}</span>
              )}
            </button>
          ))}
          {ways && (
            <span className="mt-1 max-w-[260px] border-t border-hairline px-3 pt-2 pb-1 text-caption text-ink-secondary">
              <Phrase text={t('formats.entry.forEvery')} parts={{ one: <Bidi>{one}</Bidi> }} />
            </span>
          )}
          {mover !== undefined && (
            <>
              {ways && <span className="my-1 h-px bg-hairline" role="separator" />}
              <button type="button" role="menuitem" className={item} disabled={mover.first} onClick={act(mover.onUp)}>
                <span className="w-3.5" />
                {t('formats.entry.moveUp')}
              </button>
              <button type="button" role="menuitem" className={item} disabled={mover.last} onClick={act(mover.onDown)}>
                <span className="w-3.5" />
                {t('formats.entry.moveDown')}
              </button>
              {mover.hideable && (
                <button type="button" role="menuitem" className={item} onClick={act(mover.onHide)}>
                  <span className="inline-flex w-3.5 text-accent">{mover.hidden ? <EyeGlyph /> : <EyeGlyph off />}</span>
                  {t(mover.hidden ? 'formats.entry.show' : 'formats.entry.hide')}
                  <span className="ms-auto ps-3 text-caption text-ink-secondary">{t('formats.entry.onThisView')}</span>
                </button>
              )}
            </>
          )}
        </span>
      )}
    </span>
  )
}

/**
 * **A worked-out column** (D-334): a figure nobody types, marked so, with what
 * it is worked out from on hover — shown by the ways of the type it works out
 * to, and never edited (D-402). A worked-out figure made of percents alone is a
 * percent, and says so rather than printing its fraction.
 */
export function WorkedOut({
  each,
  columns,
  chosen,
  largest,
  one,
  today,
  readOnly,
  marked,
  onChoose,
}: {
  each: RowDerived
  columns: readonly ColumnDeclaration[]
  chosen: ShowAs | undefined
  largest: number | undefined
  one: string
  today: string
  readOnly: boolean
  marked: boolean
  onChoose: (way: ShowAs, offered: readonly ShowAs[]) => void
}) {
  const t = useT()
  const [menu, setMenu] = useState(false)
  const { name, expression } = each.compiled.declaration
  const percent = isPercentFigure(each, columns)
  const type = workedOutType(each.compiled.type.kind, percent)
  const offered = waysFor(type)
  const way = wayOf(type, chosen)
  const value = each.value
  const shown = workedOutText(value, percent)
  const column: ShownColumn = {
    name,
    type: type.type,
    values: [],
    unit: value.kind === 'NUMBER' ? value.unit : undefined,
  }
  const figureWay = way === 'figure' || way === 'large'
  return (
    <section className="group/worked flex min-w-0 flex-col gap-1" aria-label={name}>
      <span className="flex min-h-5 items-center gap-1.5">
        <span className="fc-label">
          <Bidi>{name}</Bidi>
        </span>
        {!readOnly && offered.length > 1 && (
          <ShowAsMenu
            name={name}
            way={way}
            offered={offered}
            one={one}
            open={menu}
            setOpen={setMenu}
            onChoose={(next) => onChoose(next, offered)}
          />
        )}
      </span>
      {value.kind === 'EMPTY' ? (
        <span className="flex min-h-8 items-baseline" title={t('formats.sheet.empty', { reason: value.reason })}>
          <span className="text-secondary-number font-medium text-ink-tertiary">—</span>
          <span className="ms-1 text-label text-ink-secondary normal-case">{t('formats.entry.computed')}</span>
        </span>
      ) : (
        <span className={`flex min-w-0 ${figureWay ? 'items-baseline' : 'items-center gap-1'}`} title={`= ${expression}`}>
          <Shown
            column={column}
            way={way}
            value={shown.value}
            beside={shown.beside}
            part="figure"
            top={percent ? Math.max(100, largest ?? 0) : largest}
            today={today}
            marked={marked}
            worked={figureWay ? expression : undefined}
          />
          {!figureWay && <span className="text-label text-ink-secondary normal-case">{t('formats.entry.computed')}</span>}
        </span>
      )}
    </section>
  )
}

/** A worked-out value as the form would keep it, for `Shown`: `55%`, `12.90` beside `EUR`. */
function workedOutText(value: DerivedValue, percent: boolean): { readonly value: string; readonly beside?: string | undefined } {
  if (value.kind === 'EMPTY') return { value: '' }
  if (value.kind === 'MONEY') {
    return value.currency === undefined
      ? { value: figureText(value.minor / 100) }
      : { value: toDecimalString({ minor: value.minor, currency: value.currency }), beside: value.currency }
  }
  if (value.kind === 'DATE') return { value: value.date }
  return { value: percent ? `${figureText(value.value * 100)}%` : figureText(value.value) }
}

/** A total over the rows naming this one (D-397): worked out too, with its sentence on hover. */
export function Folded({ each, marked }: { each: RowAggregate; marked: boolean }) {
  const t = useT()
  const { aggregate, value } = each
  return (
    <section className="flex min-w-0 flex-col gap-1" aria-label={aggregate.name}>
      <span className="fc-label">
        <Bidi>{aggregate.name}</Bidi>
      </span>
      <span className="flex min-h-8 items-baseline" title={aggregateSentence(aggregate, value)}>
        <span className={`text-secondary-number font-medium tabular-nums ${marked ? MARKED : ''}`}>
          {value.kind === 'UNCHECKED' ? <span className="text-ink-tertiary">—</span> : aggregateFigure(value)}
        </span>
        <span className="ms-1 text-label text-ink-secondary normal-case">{t('formats.entry.computed')}</span>
      </span>
    </section>
  )
}

/**
 * **The control a column's way deserves, where it sits** (M35 U3, D-402).
 * Editing follows from the way: a figure is typed where it stands; a bar, a
 * ring, a quantity in one unit and a relative day are drawn until pressed, and
 * then are their field; a slider drags; a chip or a menu opens the members;
 * buttons, steps and a tick are pressed; a link's name opens its row and the
 * pencil beside it names another.
 *
 * The two types that store as two cells get two controls side by side, named by
 * the same two words the tool takes — `price` beside `price_currency` — so the
 * word a person types here and the word a conversation types are one word.
 *
 * A pick — a menu's word, a button, a row found, a chip — writes as it is
 * picked (`onPick`); everything typed writes when its field is left.
 */
function Control({
  column,
  way,
  part,
  draft,
  units,
  top,
  oneUnit,
  linked,
  today,
  choices,
  labels,
  readOnly,
  marked,
  onChange,
  onPick,
  onEnter,
  onOpen,
}: {
  column: ColumnDeclaration
  way: ShowAs
  part: Part
  draft: RowDraft
  units: UnitTable
  top: number | undefined
  oneUnit: string | undefined
  linked: ReadonlyMap<string, LinkedRow>
  today: string
  choices: readonly LinkChoice[]
  labels: ReadonlyMap<string, string>
  readOnly: boolean
  marked: boolean
  onChange: (key: string, text: string) => void
  onPick: (key: string, text: string) => void
  onEnter: () => void
  onOpen: (format: string, id: string) => void
}) {
  const t = useT()
  // A way drawn until it is pressed, open on its field.
  const [open, setOpen] = useState(false)
  const value = draft[column.name] ?? ''
  const set = (text: string): void => onChange(column.name, text)
  const pick = (text: string): void => onPick(column.name, text)
  const figure = part === 'figure'
  const big = figure ? `${way === 'large' ? 'text-title' : 'text-secondary-number'} font-medium ${marked ? MARKED : ''}` : ''
  const named = (id: string): string =>
    choices.find((each) => each.id === id)?.label ?? labels.get(id) ?? id
  const target = column.target
  const openRow = target === undefined ? undefined : (id: string) => onOpen(target, id)
  const beside =
    column.type === 'money'
      ? draft[currencyKeyOf(column)]
      : column.type === 'quantity'
        ? draft[unitKeyOf(column)]
        : undefined
  const enter = (event: React.KeyboardEvent): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      onEnter()
    }
  }
  const shown = (more: { onPick?: (text: string) => void; onTakeOut?: (id: string) => void } = {}) => (
    <Shown
      column={column}
      way={way}
      value={value}
      beside={beside}
      part={part}
      top={top}
      oneUnit={oneUnit}
      units={units}
      today={today}
      named={named}
      linked={(id) => linked.get(id)}
      marked={marked}
      onOpen={openRow}
      {...more}
    />
  )

  if (way === 'markdown') {
    return <MarkdownField value={value} readOnly={readOnly} label={column.name} onChange={set} />
  }

  // **A file is opened from where it stands** (M37 U6), read-only or not.
  if (column.type === 'file') {
    if (readOnly) return value === '' ? shown() : <FileLink value={value} />
    return (
      <FileField
        label={column.name}
        value={value}
        className={`${SEAMLESS} w-full font-mono text-caption`}
        onChange={set}
        onPick={pick}
      />
    )
  }

  // **A pack's entry is read here and not written** (D-269): every way drawn.
  if (readOnly) return shown()

  // The field a value is typed into, by its type — what a figure is, and what
  // a bar, a ring or a relative day opens to when pressed.
  const typed = (auto: boolean): ReactNode => {
    switch (column.type) {
      case 'money':
        return (
          <span className="flex gap-2" onKeyDown={enter}>
            <input
              className={`${SEAMLESS} ${way === 'large' ? 'w-44' : `${HUG} ${figure ? 'max-w-32' : 'max-w-40'}`} text-end tabular-nums ${big}`}
              inputMode="decimal"
              aria-label={column.name}
              autoFocus={auto}
              value={value}
              onChange={(event) => set(event.target.value)}
              placeholder="12.90"
            />
            {/* Searched and picked, with each one's sign (M29 F3, D-344). */}
            <CurrencyField
              className={`${SEAMLESS} w-24`}
              value={draft[currencyKeyOf(column)] ?? ''}
              label={currencyKeyOf(column)}
              onChange={(code) => onChange(currencyKeyOf(column), code)}
            />
          </span>
        )
      case 'quantity':
        return (
          <span className="flex gap-1" onKeyDown={enter}>
            <input
              className={`${SEAMLESS} ${HUG} ${figure ? 'max-w-24' : 'max-w-40'} text-end tabular-nums ${big}`}
              inputMode="decimal"
              aria-label={column.name}
              autoFocus={auto}
              value={value}
              onChange={(event) => set(event.target.value)}
              placeholder="150"
            />
            {/* **The document's units, not the build's** (D-223). Somebody who
                corrected `tbsp` to 20 ml picks their own answer here. */}
            <ChoiceField
              className={`${SEAMLESS} w-20 text-ink-secondary`}
              filter
              spellCheck={false}
              aria-label={unitKeyOf(column)}
              text={draft[unitKeyOf(column)] ?? ''}
              choices={units.map((unit) => ({ value: unit.symbol, label: unit.symbol }))}
              onText={(text) => onChange(unitKeyOf(column), text)}
              onPick={(choice) => onChange(unitKeyOf(column), choice.value)}
            />
          </span>
        )
      case 'time':
        // **Typed, plainly** (M29 U4, D-335): `9`, `9:30`, `21:00`, `9pm` —
        // and shown back as `09:30` once it is saved.
        return (
          <span onKeyDown={enter}>
            <TimeField label={column.name} value={value} onChange={set} />
          </span>
        )
      case 'date':
      case 'month':
        // **Typed as the table writes it** (M55 U5, D-545): `2026-09-03`, or a
        // date as `today`, `yesterday`, `tomorrow` — and the whole field still
        // opens the calendar on a click (M29 F2), empty or filled.
        return (
          <TimeField
            kind={column.type}
            label={column.name}
            value={value}
            onChange={set}
            autoFocus={auto}
            onKeyDown={enter}
          />
        )
      case 'instant':
        return (
          <input
            className={`${SEAMLESS} w-56 tabular-nums`}
            aria-label={column.name}
            autoFocus={auto}
            spellCheck={false}
            value={value}
            onChange={(event) => set(event.target.value)}
            onKeyDown={enter}
            placeholder="2026-09-23T14:05:00Z"
          />
        )
      default:
        return (
          <span className="flex items-baseline gap-1" onKeyDown={enter}>
            <FigureField
              label={column.name}
              type={column.type}
              value={value}
              placeholder={bounds(column, t)}
              autoFocus={auto}
              className={`${HUG} ${figure ? 'max-w-32' : 'max-w-40'} ${big}`}
              onChange={set}
            />
            {column.unit !== undefined && <span className="text-caption text-ink-secondary">{column.unit}</span>}
          </span>
        )
    }
  }

  // **Drawn until pressed** — a bar, a ring, a quantity in one unit, a day said
  // against today — and then its field, until focus leaves it.
  if (PRESSED_OPEN.has(way)) {
    if (!open) {
      return (
        <button
          type="button"
          aria-label={t('formats.entry.change', { name: column.name })}
          data-change=""
          className="-mx-2 flex w-[calc(100%+16px)] min-w-0 border border-transparent px-2 text-start hover:border-hairline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          onClick={() => setOpen(true)}
        >
          {shown()}
        </button>
      )
    }
    return (
      <span
        className="flex"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
        }}
      >
        {typed(true)}
      </span>
    )
  }

  switch (way) {
    case 'line':
    case 'mono':
      // Text, and it wraps: the prose somebody writes about one of these is
      // half the reason the vault this engine came from was worth keeping
      // (D-210). `dir="auto"` because it is as likely to be Hebrew. Mono is
      // the same field in the code face — a reference, a file, a key.
      return (
        <GrowingText
          className={`${SEAMLESS} resize-none ${way === 'mono' ? 'font-mono text-caption' : ''} ${part === 'title' ? 'w-full text-title font-semibold' : part === 'header' ? 'w-48' : 'w-full'}`}
          label={column.name}
          placeholder={part === 'title' ? column.name : ''}
          value={value}
          onChange={set}
          onKeyDown={enter}
        />
      )
    case 'figure':
    case 'large':
    case 'written':
    case 'date':
    case 'month':
    case 'datetime':
    case 'clock':
      return typed(false)
    case 'both':
      return (
        <span className="flex items-baseline gap-2">
          {typed(false)}
          <span className="text-caption text-ink-secondary">{relativeDay(value, today) ?? ''}</span>
        </span>
      )
    case 'slider':
      return <Slider column={column} value={value} onChange={set} />
    case 'menu':
      /* **A handful of words is a menu** (M26 U3) — drawn by the app, not
         the platform's dark one. Nothing is typed into it. */
      return (
        <ChoiceField
          className={`${SEAMLESS} ${part === 'header' ? 'w-36' : 'w-full max-w-sm'}`}
          readOnly
          filter={false}
          aria-label={column.name}
          text={labelOf(menuOf(column, t), value)}
          choices={menuOf(column, t)}
          onText={() => undefined}
          onPick={(choice) => pick(choice.value)}
        />
      )
    case 'chip':
      // **The state as its chip, pressed for the members** — the header
      // line's look, and a pick that writes as it is made.
      return (
        <PickMenu label={column.name} value={value} choices={menuOf(column, t)} tour={`field-${column.name}`} onPick={pick}>
          {value === '' ? <span className="text-ink-secondary">{t('formats.entry.emptyValue')}</span> : <StateChip member={value} />}
        </PickMenu>
      )
    case 'word':
      return (
        <PickMenu label={column.name} value={value} choices={menuOf(column, t)} onPick={pick}>
          {value === '' ? (
            <span className="text-ink-secondary">{t('formats.entry.emptyValue')}</span>
          ) : (
            <span>{t(value === 'true' ? 'formats.entry.yes' : 'formats.entry.no')}</span>
          )}
        </PickMenu>
      )
    case 'buttons':
    case 'steps':
    case 'tick':
      // **Pressed where they stand.** A button pressed again goes back to nothing.
      return shown({ onPick: pick })
    case 'name':
    case 'card':
      return (
        <LinkField
          column={column}
          value={value}
          choices={choices}
          named={named}
          card={way === 'card' ? shown() : undefined}
          onPick={pick}
          onOpen={onOpen}
        />
      )
    case 'chips':
      // **Several rows, each by its name** (M27 U2, D-300) — or several of a
      // list, each a word of it (M34 U5, D-398). Each name opens its row.
      return (
        <MembersField
          value={value}
          label={column.name}
          choices={
            column.type === 'enums'
              ? column.values.map((each) => ({ value: each, label: memberWords(each) }))
              : [
                  ...choices.map(linkChoice),
                  // A member past the list of choices is still called by its name.
                  ...(membersOfDraft(value) ?? [])
                    .filter((id) => !choices.some((each) => each.id === id))
                    .map((id) => ({ value: id, label: named(id) })),
                ]
          }
          onChange={pick}
          onOpen={column.type === 'links' ? openRow : undefined}
        />
      )
    case 'list':
    case 'cards': {
      // **Several rows as a list or as cards**, each with its × and an Add
      // that finds one more by name, the way a link's field does.
      const members = membersOfDraft(value) ?? (value.trim() === '' ? [] : [value])
      return (
        <div className="flex w-full flex-col gap-1.5">
          {members.length > 0 && shown({ onTakeOut: (id) => pick(draftOfMembers(members.filter((each) => each !== id))) })}
          <AddMember
            label={column.name}
            choices={choices.filter((each) => !members.includes(each.id)).map(linkChoice)}
            onAdd={(id) => {
              if (!members.includes(id)) pick(draftOfMembers([...members, id]))
            }}
          />
        </div>
      )
    }
    default:
      return shown()
  }
}

/**
 * **A row of another format, by its name** — which opens that row in this same
 * view — and a pencil beside it to name another (M35 U2). Shown as a card, the
 * name sits on the row's card with its state and line (M35 U3, D-402). A row to
 * point at is typed and narrowed, not scrolled for: the format it names may
 * have two hundred. What is shown is the row's name; what is kept is its id.
 */
function LinkField({
  column,
  value,
  choices,
  named,
  card,
  onPick,
  onOpen,
}: {
  column: ColumnDeclaration
  value: string
  choices: readonly LinkChoice[]
  named: (id: string) => string
  /** The row as its card, when the link is shown as one. */
  card: ReactNode
  onPick: (text: string) => void
  onOpen: (format: string, id: string) => void
}) {
  const t = useT()
  const [changing, setChanging] = useState(false)
  const [typed, setTyped] = useState<string | undefined>(undefined)
  const [making, setMaking] = useState<Making | undefined>(undefined)
  const holder = useRef<HTMLSpanElement>(null)
  const maker = useContext(LinkMakerContext)
  const target = column.target
  // A name typed whole is that row — or its title, typed whole — and anything
  // else is kept as typed, and the write resolves it by name or refuses it, naming it.
  const keep = (text: string): void => {
    const said = text.trim()
    const byName = choices.filter((each) => each.label === said)
    const exact = byName.length > 0 ? byName : choices.filter((each) => each.title === said)
    setTyped(undefined)
    setChanging(false)
    onPick(exact.length === 1 && exact[0] !== undefined ? exact[0].id : said)
  }
  // **What is missing, made in place** (M55 U6, D-550): a target that asks for
  // nothing but its name is made at once; else its form opens under the field.
  const linkIt = (id: string): void => {
    setMaking(undefined)
    setTyped(undefined)
    setChanging(false)
    onPick(id)
  }
  const add = (next: Making): void => {
    if (maker === undefined) return
    const done = maker.make(next.made)
    if ('id' in done) linkIt(done.id)
    else setMaking({ made: next.made, refusals: done.refusals })
  }
  const make =
    maker === undefined || target === undefined || column.type !== 'link'
      ? undefined
      : {
          one: maker.one(target),
          onMake: (name: string) => {
            const made = maker.plan(target, name)
            if (made === undefined) return
            if (made.asks.length === 0) add({ made, refusals: [] })
            else setMaking({ made, refusals: [] })
          },
        }
  // A value no row is called stays a field holding what was typed, with its
  // sentence under it — never a link to a row that is not there (M55 U5).
  const resolved = choices.some((each) => each.id === value) || named(value) !== value
  if (value !== '' && !changing && target !== undefined && resolved) {
    const pencil = (
      <IconAction label={t('formats.entry.changeLink', { name: column.name })} onClick={() => setChanging(true)}>
        <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      </IconAction>
    )
    if (card !== undefined && card !== null) {
      return (
        <span className="flex w-full min-w-0 items-start gap-1">
          {card}
          {pencil}
        </span>
      )
    }
    return (
      <span className="inline-flex min-h-8 items-center gap-1">
        <button
          type="button"
          className="text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          data-tour={`link-${column.name}`}
          onClick={() => onOpen(target, value)}
        >
          <Bidi>{named(value)}</Bidi>
        </button>
        {pencil}
      </span>
    )
  }
  const all = choices.map(linkChoice)
  return (
    <span ref={holder} className="inline-flex min-w-0 flex-col gap-1">
    <ChoiceField
      className={`${SEAMLESS} w-56`}
      filter
      openOnFocus
      make={make}
      dir="auto"
      autoFocus={changing}
      aria-label={column.name}
      data-tour={`field-${column.name}`}
      placeholder={t('formats.entry.typeToFind')}
      text={typed ?? (value === '' ? '' : named(value))}
      choices={all}
      onText={setTyped}
      onPick={(choice) => {
        setTyped(undefined)
        setChanging(false)
        onPick(choice.value)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setTyped(undefined)
          setChanging(false)
        }
        if (event.key === 'Enter' && typed !== undefined) {
          event.preventDefault()
          keep(typed)
        }
      }}
      onBlur={() => {
        // Into the form making it: the name stays typed until that is done.
        if (making !== undefined) return
        // **Leaving keeps what was typed, as Enter does** (M55 U5, D-545): a
        // name typed and left is the draft's, so Add names it — "No milestone
        // is called M9" — rather than calling the field empty.
        if (typed === undefined) setChanging(false)
        else keep(typed)
      }}
    />
    {making !== undefined && maker !== undefined && (
      <NewLinkForm
        making={making}
        maker={maker}
        onChange={setMaking}
        onAdd={() => add(making)}
        onCancel={() => {
          // Esc leaves the field as typed, and back in it.
          setMaking(undefined)
          holder.current?.querySelector<HTMLInputElement>('input[role="combobox"]')?.focus()
        }}
      />
    )}
    </span>
  )
}
