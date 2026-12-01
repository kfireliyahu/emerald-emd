import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { RowDerived } from '@/data/repositories/formatDerivedRepository.ts'
import type { RowAggregate } from '@/data/repositories/formatJoinRepository.ts'
import type { EntryLinks } from '@/data/repositories/formatLinkViewRepository.ts'
import type { Finding } from '@/domain/format/audit.ts'
import type { ColumnDeclaration, FormatDeclaration } from '@/domain/format/declaration.ts'
import { columnsNamedBy, parseIdentity, type IdentityInputs } from '@/domain/format/identity.ts'
import { type RowVerdict } from '@/domain/format/row.ts'
import { withField, type RowDraft } from '@/domain/format/rowDraft.ts'
import type { UnitTable } from '@/domain/format/unit.ts'
import { waysFor, type ShowAs } from '@/domain/format/view/ways.ts'
import { entryLabel, entryLayout, entryOrder, entryShown, entryWayOf, movedWithin } from '@/domain/format/view/entry.ts'
import { useT } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { type Part } from './EntryValue.tsx'
import { NamedBy, type LinkedRow } from '@/ui/formats/LinkViews.tsx'
import { Button } from '@/ui/components/Button.tsx'
import type { LinkChoice } from '@/ui/formats/linkTargets.ts'
import { DeleteAtOnce, type DeleteRefusal } from '@/ui/formats/DeleteAtOnce.tsx'
import { Field, Folded, WorkedOut } from './Field.tsx'
import { describe, type Drag, FieldsList, type Mover } from './FieldsList.tsx'
import { FIRST_PROBLEM, IN_LINE } from './fieldStyle.ts'
import { Concerns, Verdicts } from './Verdicts.tsx'
import { Format } from '@/domain/format/format.ts'

/** Where this entry is in the list it was opened from — the sheet's order and search. */
interface EntryPager {
  readonly at: number
  readonly of: number
  readonly previous: string | undefined
  readonly next: string | undefined
}

/**
 * **One entry, the one view of a row** — M35 U2, D-401, direction A of the
 * approved mockup (`docs/mockups/m35/entry.html`). It was `RowEditor` (M20 U1,
 * D-227), then a page of headings over inputs (M26 U6, D-294) beside a
 * read-only page of links (M27 U4, D-302); those were two views of one row,
 * each with half of it, and this is both.
 *
 * **The page's shape is the format's** (`entryLayout`): the title, then the
 * header line — every word, day, yes-or-no and single link — then the figures
 * as a grid with what they have to add up to under them, then the long texts,
 * and on the right the columns naming several rows above what names this one.
 * Nothing is on it a column did not put there (D-294); what a person arranges
 * is each column's place (D-296) and how it is drawn, chosen on the field
 * itself from the glyph beside its name.
 *
 * **A field writes when it is left** — the sheet's way — and a pick writes when
 * it is picked. No draft, no Save: a value the format refuses stays in its field
 * with the sentence, and nothing is written. Esc puts a field back. **A new
 * entry is a draft until Add**, because a row with a required column empty
 * cannot be written.
 *
 * **The page checks nothing of its own.** Every field collects a string, the
 * draft goes through `coerceRow` — the same function `record_format_rows`
 * calls (D-217) — and what is drawn is whatever sentence came back.
 *
 * **A pack's entry is read here and not written** (D-269): the same view, every
 * value as its text, and the sentence saying where it is written in the bar.
 *
 * `accent` marks what can be acted on and colours no figure (D-125).
 */
export function EntryView({
  declaration,
  draft,
  units,
  links,
  labels,
  chosen,
  places,
  headers,
  hidden,
  asked,
  long,
  largest,
  oneUnit,
  linked,
  today,
  problems,
  refused,
  inputs,
  verdicts,
  aggregates,
  derived,
  named,
  findings,
  existing,
  locked,
  pager,
  list,
  written,
  deleted,
  deleteLabel,
  onChange,
  onCommit,
  onRevert,
  onChoose,
  onOrder,
  onHide,
  onAsk,
  onBack,
  backLabel,
  onAdd,
  onDelete,
  onOpen,
}: {
  declaration: FormatDeclaration
  draft: RowDraft
  units: UnitTable
  /** The rows each `link` column may point at, by the format it targets. */
  links: ReadonlyMap<string, readonly LinkChoice[]>
  /** What every id this row's links hold is called, past the lists above. */
  labels: ReadonlyMap<string, string>
  /** How each column — a worked-out one too — was given to be shown on this format's entry, if it was. */
  chosen: ReadonlyMap<string, ShowAs>
  /** Where each column was put on this format's entry, if it was (D-296). */
  places: ReadonlyMap<string, number>
  /** The columns the view puts in the header line beyond their type's. */
  headers: ReadonlySet<string>
  /** The columns this entry view keeps off the page (M53 U2) — never the title or a required one. */
  hidden: ReadonlySet<string>
  /** The columns a new entry asks for beside the required ones (M53 U2; U3 reads it). */
  asked: ReadonlySet<string>
  /** The text columns that read as markdown by default (`readsAsMarkdown`). */
  long: ReadonlySet<string>
  /** The largest figure of each number column on the page, which a bar is measured against. */
  largest: ReadonlyMap<string, number>
  /** The unit each quantity column is shown in, *in one unit*. */
  oneUnit: ReadonlyMap<string, string>
  /** The rows this row's links name, as a card or a list draws them. */
  linked: ReadonlyMap<string, LinkedRow>
  /** Today, `YYYY-MM-DD`, for a day said against it. */
  today: string
  /**
   * Why the draft is not yet a row (M55 U5, D-545): every problem at once,
   * each at its field — or about the row, when it names none — said on a new
   * entry once Add is pressed.
   */
  problems: readonly { readonly column: string | undefined; readonly reason: string }[]
  /** The fields left with a value the format refused: which, and the sentence, each at its own. */
  refused: readonly { readonly column: string; readonly text: string }[] | undefined
  /** The row as numbers, for the picture beside each verdict. */
  inputs: IdentityInputs | undefined
  /** What the row proves. */
  verdicts: readonly RowVerdict[]
  /** What folds across a link for this row. Only ever for a row that exists. */
  aggregates: readonly RowAggregate[]
  /** The row's worked-out columns (D-334). */
  derived: readonly RowDerived[]
  /** What names this row, one hop. Nothing for a row being added. */
  named: EntryLinks | undefined
  /** What looks wrong about this row, without being asked (D-396). */
  findings: readonly Finding[]
  /** The id being shown, or nothing for a row being added. */
  existing: string | undefined
  /** Why this entry cannot be written here — a pack's (D-269) — or nothing. */
  locked: string | undefined
  pager: EntryPager | undefined
  /**
   * The format's list beside the entry (M37 U2b, D-475): whether the viewer
   * hid it, and the bar's button that does. Shown, it holds the count, and the
   * pager goes from the bar — unless the window is too narrow to show it.
   */
  list?: { readonly hidden: boolean; readonly onToggle: () => void } | undefined
  /** When this visit last wrote, as `09:41`. */
  written: string | undefined
  /** *Deleted · Undo* for the entry just deleted from here (M64 U13, D-625), or nothing. */
  deleted?: ReactNode
  /** Delete, naming the entry: `Delete Book Nook`. */
  deleteLabel?: string | undefined
  /** Typing: the draft as it stands, written by nothing yet. */
  onChange: (next: RowDraft) => void
  /** A field left or a pick made: the draft to write, if it is a row that exists. */
  onCommit: (column: string, next?: RowDraft) => void
  /** Esc: the field as it is stored. */
  onRevert: (column: ColumnDeclaration) => void
  /** Show a column another way, or its type's default back. */
  onChoose: (column: string, way: ShowAs | undefined) => void
  /** Put the view's columns in this order, or — given nothing — the declaration's back. */
  onOrder: (columns: readonly string[] | undefined) => void
  /** Keep a column off this entry view, or show it again. */
  onHide: (column: string, hidden: boolean) => void
  /** Have a new entry ask for a column, or not. */
  onAsk: (column: string, asked: boolean) => void
  onBack: () => void
  /** What the back link says: the view the entry was opened from — `List`, `Board` — or the format's title for its table (M53 U5). */
  backLabel?: string | undefined
  onAdd: () => void
  /**
   * Delete this entry at once (M64 U13, D-625, after D-617) — the next one opens
   * and the bar says *Deleted · Undo* — or the refusal, said at the button.
   */
  onDelete: (() => DeleteRefusal | undefined) | undefined
  /** Open a row of a format in this same view. */
  onOpen: (format: string, id: string) => void
}) {
  const t = useT()
  // The Fields list (M53 U2): this view's order, what it shows, and what a new
  // entry asks for — where the Arrange mode was.
  const [fieldsOpen, setFieldsOpen] = useState(false)
  // "N hidden" pressed: the hidden fields drawn in place, dimmed, until the
  // entry is left — the view is keyed per entry, so leaving it forgets this.
  const [revealed, setRevealed] = useState(false)
  const ordered = entryOrder(declaration.columns, places)
  const names = ordered.map((column) => column.name)
  const wayOfColumn = (column: ColumnDeclaration): ShowAs =>
    entryWayOf(column, chosen.get(column.name), long.has(column.name))
  const layout = entryLayout(ordered, wayOfColumn, headers)
  // **The title and a required column are drawn whatever the view says** —
  // a hand-edited `hidden` on one is read as nothing.
  const hideable = (column: ColumnDeclaration): boolean => column.required !== true && column !== layout.title
  const isHidden = (column: ColumnDeclaration): boolean => hidden.has(column.name) && hideable(column)
  // **The fields opened from the Empty line, or being typed in** (M53 U3): drawn
  // until they are left empty, when they fold back into the line.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set())
  // The field just opened from the Empty line — or a new entry's title — focused once it is drawn.
  const [focusing, setFocusing] = useState<string | undefined>(() =>
    existing === undefined && locked === undefined ? layout.title?.name : undefined,
  )
  const page = useRef<HTMLDivElement>(null)
  const open = (name: string, focus: boolean): void => {
    setOpened((now) => (now.has(name) ? now : new Set([...now, name])))
    if (focus) setFocusing(name)
  }
  useLayoutEffect(() => {
    if (focusing === undefined) return
    setFocusing(undefined)
    // The first field a problem is said at, in the page's order (M55 U5).
    const at = page.current?.querySelector(focusing === FIRST_PROBLEM ? '.fc-problem' : `[data-field="${CSS.escape(focusing)}"]`)
    const control = at?.querySelector<HTMLElement>('input, textarea, select, button:not([data-more]), [tabindex="0"]')
    if (control === null || control === undefined) return
    control.focus()
    // A menu, or a way drawn until pressed, opens as the mockup's field does.
    if (control instanceof HTMLButtonElement && (control.getAttribute('aria-haspopup') === 'menu' || control.hasAttribute('data-change'))) {
      control.click()
    }
  }, [focusing])
  // "Add" pressed on a new entry: only then is what is missing said (U1's choice d).
  const [tried, setTried] = useState(false)
  // A field moves within its part, as the order always worked (D-296): the
  // part comes from the column's type, so a move across parts would change
  // nothing a person could see.
  const parts = [layout.header, layout.figures, layout.texts, layout.links]
  const partOf = (name: string): readonly string[] =>
    (parts.find((part) => part.some((column) => column.name === name)) ?? []).map((column) => column.name)
  const reorder = (next: readonly string[]): void => {
    if (next === names) return
    // The declaration's own order is kept as nothing, so a view put back by
    // hand is a view nobody arranged.
    const declared = declaration.columns.every((column, at) => next[at] === column.name)
    onOrder(declared ? undefined : next)
  }
  const step = (name: string, by: -1 | 1): void => {
    const part = partOf(name)
    const at = part.indexOf(name)
    reorder(movedWithin(names, part, at, at + by))
  }
  const dropOn = (name: string, target: string): void => {
    const part = partOf(name)
    if (!part.includes(target)) return
    reorder(movedWithin(names, part, part.indexOf(name), part.indexOf(target)))
  }
  // What a bar is measured against: the bound declared, or the largest on the
  // page — and for a percent never less than the whole.
  const topOf = (column: ColumnDeclaration): number | undefined =>
    column.maximum ?? (column.type === 'percent' ? Math.max(100, largest.get(column.name) ?? 0) : largest.get(column.name))
  // "For every task": the format's one, as the Show as list says it.
  const one = declaration.title.toLowerCase()
  const fresh = existing === undefined
  const readOnly = locked !== undefined
  // The column being dragged — by its label on the page or its row in Fields —
  // and the one it would land on.
  const [dragging, setDragging] = useState<string | undefined>(undefined)
  const [over, setOver] = useState<string | undefined>(undefined)
  const settle = (): void => {
    setDragging(undefined)
    setOver(undefined)
  }
  const drag: Drag = {
    dragging,
    over,
    accepts: (name) => dragging !== undefined && dragging !== name && partOf(dragging).includes(name),
    start: setDragging,
    hover: setOver,
    drop: (name) => {
      if (dragging !== undefined) dropOn(dragging, name)
      settle()
    },
    end: settle,
  }
  const mover = (column: ColumnDeclaration): Mover | undefined => {
    if (readOnly || column === layout.title) return undefined
    const part = partOf(column.name)
    const at = part.indexOf(column.name)
    return {
      first: at <= 0,
      last: at === part.length - 1,
      hideable: hideable(column),
      hidden: isHidden(column),
      drag,
      onUp: () => step(column.name, -1),
      onDown: () => step(column.name, 1),
      onHide: () => onHide(column.name, !isHidden(column)),
    }
  }

  // **A field is written once it is left**, after the render its last
  // keystroke — or a figure settling to `14:30` on blur — made, so what is
  // written is what the field shows.
  const [leaving, setLeaving] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (leaving === undefined) return
    setLeaving(undefined)
    onCommit(leaving)
    // Left empty, a field opened from the Empty line folds back into it.
    const column = Format.of(declaration).column(leaving)
    if (column !== undefined && !holds(column)) {
      setOpened((now) => (now.has(leaving) ? new Set([...now].filter((name) => name !== leaving)) : now))
    }
  }, [leaving])

  // A failed check underlines, in red, every figure it names (S4).
  const failing = new Set(
    verdicts
      .filter((each) => each.verdict.kind === 'FAILED')
      .flatMap((each) => {
        const equation = parseIdentity(each.identity.expression)
        return 'problem' in equation ? [] : columnsNamedBy(equation)
      }),
  )

  // **What is wrong, at its field** (M55 U5, D-545): what a field left was
  // refused for, and — once Add is pressed on a new entry — every problem the
  // draft has, so a person puts them all right in one round.
  const shownProblems = fresh && tried ? problems : []
  const problemAt = (name: string): string | undefined =>
    refused?.find((each) => each.column === name)?.text ?? shownProblems.find((each) => each.column === name)?.reason
  const atFields = [
    ...(refused ?? []).map((each) => each.column),
    ...shownProblems.flatMap((each) => (each.column === undefined ? [] : [each.column])),
  ]
  const fieldProblems = new Set(shownProblems.flatMap((each) => (each.column === undefined ? [] : [each.column]))).size

  const field = (column: ColumnDeclaration, part: Part) => (
    <Field
      key={column.name}
      column={column}
      part={part}
      way={wayOfColumn(column)}
      offered={waysFor(column)}
      one={one}
      draft={draft}
      units={units}
      top={topOf(column)}
      oneUnit={oneUnit.get(column.name)}
      linked={linked}
      today={today}
      choices={column.target === undefined ? [] : (links.get(column.target) ?? [])}
      labels={labels}
      readOnly={readOnly}
      fresh={fresh}
      marked={failing.has(column.name)}
      refused={problemAt(column.name)}
      mover={mover(column)}
      dimmed={isHidden(column)}
      onChange={(key, text) => onChange(withField(draft, key, text))}
      onPick={(key, text) => onCommit(column.name, withField(draft, key, text))}
      onFocus={() => open(column.name, false)}
      onLeave={() => setLeaving(column.name)}
      onSubmit={fresh && part === 'title' ? add : undefined}
      onRevert={() => onRevert(column)}
      onChoose={(next) => onChoose(column.name, next === waysFor(column)[0] ? undefined : next)}
      onOpen={onOpen}
    />
  )

  // "holds a value": what the entry draws, and what the Fields list says.
  const holds = (column: ColumnDeclaration): boolean => {
    const text = (draft[column.name] ?? '').trim()
    return text !== '' && text !== '[]'
  }
  // **A worked-out figure is drawn when it has a value**, as a typed one is
  // (M53 U3); a check always is, since "unchecked" is its verdict, not nothing.
  const workedOut = derived.filter((each) => each.value.kind !== 'EMPTY')
  const folded = aggregates.filter((each) => each.value.kind !== 'UNCHECKED')
  // What is drawn, and what the Empty line offers instead (`entryShown`).
  const shown = entryShown(ordered, layout, {
    holds,
    hidden: isHidden,
    opened: atFields.length === 0 ? opened : new Set([...opened, ...atFields]),
    asked: fresh ? asked : undefined,
    revealed,
    grid: (drawnFigures) =>
      verdicts.length > 0 ||
      workedOut.length > 0 ||
      folded.length > 0 ||
      drawnFigures.some((column) => !IN_LINE.has(wayOfColumn(column))),
  })
  const header = shown.header
  const figures = shown.figures
  const texts = shown.texts
  const linkColumns = shown.links
  const hasFigures = figures.length > 0 || workedOut.length > 0 || folded.length > 0 || verdicts.length > 0
  // **Add says what is missing only once it is pressed**, and Enter in a new
  // entry's title presses it — every problem at once, each at its field, and
  // the first of them focused (M55 U5, D-545).
  const add = (): void => {
    setTried(true)
    if (problems.length === 0) onAdd()
    else if (problems.some((each) => each.column !== undefined)) setFocusing(FIRST_PROBLEM)
  }
  // The foot's line (U1's choice a): the names to fill, and "N hidden" at its end.
  const emptyLine = (!readOnly && shown.empty.length > 0) || shown.hidden > 0
  // The column on the right: the links drawn, and what names a row that exists.
  const aside = !fresh || linkColumns.length > 0

  return (
    <div className="fc-view-enter flex h-full flex-col">
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b border-hairline px-6 py-1.5">
        {list !== undefined && (
          <button
            type="button"
            onClick={list.onToggle}
            aria-pressed={!list.hidden}
            aria-label={t(list.hidden ? 'formats.entry.showList' : 'formats.entry.hideList')}
            title={t(list.hidden ? 'formats.entry.showList' : 'formats.entry.hideList')}
            className={`-ms-2 hidden h-7 w-7 items-center justify-center text-ink-secondary hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent lg:inline-flex ${
              list.hidden ? '' : 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]'
            }`}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <rect x="3" y="5" width="18" height="14" />
              <path d="M9 5v14" />
            </svg>
          </button>
        )}
        <button
          type="button"
          className="text-caption text-ink-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          onClick={onBack}
        >
          ← <Bidi>{backLabel ?? declaration.title}</Bidi>
        </button>
        {fresh ? (
          <h1 className="m-0 text-body font-medium">
            <Phrase text={t('formats.entry.newTitle')} parts={{ one: <Bidi>{one}</Bidi> }} />
          </h1>
        ) : (
          pager !== undefined && (
            <span
              className={`inline-flex items-center gap-0.5 text-caption text-ink-secondary ${
                list !== undefined && !list.hidden ? 'lg:hidden' : ''
              }`}
            >
              <PagerStep label={t('formats.entry.previous')} to={pager.previous} onOpen={(id) => onOpen(declaration.name, id)}>
                <path d="m15 18-6-6 6-6" />
              </PagerStep>
              <span className="tabular-nums">
                {t('formats.entry.of', { at: pager.at, count: pager.of })}
              </span>
              <PagerStep label={t('formats.entry.next')} to={pager.next} onOpen={(id) => onOpen(declaration.name, id)}>
                <path d="m9 18 6-6-6-6" />
              </PagerStep>
            </span>
          )
        )}
        {locked !== undefined && (
          <span className="max-w-prose text-caption text-ink-secondary">{locked}</span>
        )}
        <span className="ms-auto flex items-center gap-1.5">
          {deleted ?? (written !== undefined && <span className="text-caption text-ink-secondary">{t('formats.entry.written', { time: written })}</span>)}
          {!readOnly && ordered.some((column) => column !== layout.title) && (
            <FieldsList
              open={fieldsOpen}
              setOpen={setFieldsOpen}
              sections={[
                { label: t('formats.entry.sections.header'), columns: layout.header },
                { label: t('formats.entry.sections.figures'), columns: layout.figures },
                { label: t('formats.entry.sections.text'), columns: layout.texts },
                { label: t('formats.entry.sections.links'), columns: layout.links },
              ]}
              isHidden={isHidden}
              hideable={hideable}
              asked={asked}
              holds={holds}
              drag={drag}
              arranged={places.size > 0}
              onStep={step}
              onHide={(column) => onHide(column.name, !isHidden(column))}
              onAsk={(column) => onAsk(column.name, !asked.has(column.name))}
              onReset={() => onOrder(undefined)}
            />
          )}
          {onDelete !== undefined && <DeleteAtOnce label={deleteLabel ?? t('formats.deleteFormat.confirm')} onDelete={onDelete} />}
        </span>
      </div>

      <div ref={page} className="@container min-h-0 flex-1 overflow-auto">
        <div className="flex flex-col gap-7 px-6 pt-7 pb-16">
          <header className="flex flex-col gap-2.5 border-b border-hairline pb-5">
            {/* No label naming the format: the bar's way back and the list beside already do (M64 U13). */}
            {layout.title !== undefined && field(layout.title, 'title')}
            {header.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {header.map((column) => field(column, 'header'))}
              </div>
            )}
          </header>

          <div className={`grid items-start gap-11 ${aside ? '@3xl:grid-cols-[minmax(0,1fr)_280px]' : ''}`}>
            <div className="flex min-w-0 flex-col gap-7">
              {findings.length > 0 && existing !== undefined && (
                <Concerns findings={findings} id={existing} onOpen={(id) => onOpen(declaration.name, id)} />
              )}
              {hasFigures && (
                <section className="flex flex-col gap-3.5" aria-label={t('formats.entry.sections.figures')}>
                  {(figures.length > 0 || workedOut.length > 0 || folded.length > 0) && (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-4">
                      {figures.map((column) => field(column, 'figure'))}
                      {workedOut.map((each) => (
                        <WorkedOut
                          key={each.compiled.declaration.name}
                          each={each}
                          columns={declaration.columns}
                          chosen={chosen.get(each.compiled.declaration.name)}
                          largest={largest.get(each.compiled.declaration.name)}
                          one={one}
                          today={today}
                          readOnly={readOnly}
                          marked={failing.has(each.compiled.declaration.name)}
                          onChoose={(way, offered) =>
                            onChoose(each.compiled.declaration.name, way === offered[0] ? undefined : way)
                          }
                        />
                      ))}
                      {folded.map((each) => (
                        <Folded key={each.aggregate.name} each={each} marked={failing.has(each.aggregate.name)} />
                      ))}
                    </div>
                  )}
                  {verdicts.length > 0 && (
                    <Verdicts verdicts={verdicts} inputs={inputs} units={units} columns={declaration.columns} />
                  )}
                </section>
              )}
              {texts.map((column) => field(column, 'text'))}
              {emptyLine && (
                // **The Empty line** (M53 U3, U1's choice a): one line of names at
                // the foot, after a hairline — each opens its field where it
                // belongs, focused — and "N hidden" at its end (U2).
                <div className="flex flex-wrap items-center gap-1 border-t border-hairline pt-3.5" aria-label={t('formats.entry.emptyLine')}>
                  {!readOnly && shown.empty.length > 0 && (
                    <>
                      <span className="fc-label me-2 text-ink-secondary">{t('formats.entry.emptyLine')}</span>
                      {shown.empty.map((column) => (
                        <button
                          key={column.name}
                          type="button"
                          data-tour={`empty-${column.name}`}
                          aria-label={t('formats.entry.fill', { name: entryLabel(column) })}
                          title={describe(column, t)}
                          className="inline-flex h-6 items-center gap-1 px-2 text-caption text-ink-secondary hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                          onClick={() => open(column.name, true)}
                        >
                          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth={1.5} className="text-ink-tertiary" aria-hidden>
                            <path d="M8 3v10M3 8h10" />
                          </svg>
                          <Bidi>{entryLabel(column)}</Bidi>
                        </button>
                      ))}
                    </>
                  )}
                  {shown.hidden > 0 && (
                    <button
                      type="button"
                      className="ms-auto h-6 px-2 text-caption text-ink-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                      aria-pressed={revealed}
                      onClick={() => setRevealed(!revealed)}
                    >
                      {revealed ? t('formats.entry.hideAgain') : t(countKey('formats.entry.hidden', shown.hidden), { count: shown.hidden })}
                    </button>
                  )}
                </div>
              )}
              {/* **Add under the fields** (M64 F10, D-627): where the eye already is,
                  never a band at the foot of the window. */}
              {fresh && !readOnly && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Button variant="primary" icon="add" onClick={add}>
                    {t('formats.rows.add')}
                  </Button>
                  <Button variant="ghost" onClick={onBack}>
                    {t('formats.table.cancel')}
                  </Button>
                  {tried && problems.length > 0 && (
                    // The fields say their own; the foot counts them and says what is
                    // about the row as a whole (M55 U5, D-545).
                    <span className="text-caption text-negative" role="alert" data-tour="refusal">
                      {[
                        ...(fieldProblems === 0
                          ? []
                          : [t(countKey('formats.entry.notAdded', fieldProblems), { count: fieldProblems })]),
                        ...problems.filter((each) => each.column === undefined).map((each) => each.reason),
                      ].join(' ')}
                    </span>
                  )}
                </div>
              )}
            </div>

            {aside && (
              <aside className="flex flex-col gap-6" aria-label={t('formats.entry.sections.links')}>
                {linkColumns.map((column) => field(column, 'links'))}
                {/* A new entry has no "Links here": nothing names it yet (U1's choice d). */}
                {!fresh && (
                  <>
                    <NamedBy
                      groups={named?.namedBy ?? []}
                      title={declaration.title}
                      fresh={fresh}
                      labels={named?.labels ?? labels}
                    />
                    <p className="border-t border-hairline pt-2.5 text-caption text-ink-secondary" role="note">
                      {t('formats.entry.oneHop')}
                    </p>
                  </>
                )}
              </aside>
            )}
          </div>
        </div>
      </div>

    </div>
  )
}

/** One step of the pager, there and quiet when there is nowhere to go. */
function PagerStep({
  label,
  to,
  onOpen,
  children,
}: {
  label: string
  to: string | undefined
  onOpen: (id: string) => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={to === undefined}
      className="inline-flex h-6 w-6 items-center justify-center text-ink-secondary hover:bg-surface hover:text-ink disabled:opacity-35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      onClick={() => {
        if (to !== undefined) onOpen(to)
      }}
    >
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  )
}
