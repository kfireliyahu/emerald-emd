import { createContext, Fragment, useContext, useState, type ReactNode } from 'react'

import {
  closenessOf,
  freehandIdentities,
  identityIsBlank,
  identityNameFor,
  newIdentity,
  problemsOfIdentity,
  withCloseness,
  type Closeness,
  type DraftProblem,
  type FormatDraft,
  type IdentityDraft,
} from '@/domain/format/draft.ts'
import { formulaPieces, type FormulaName } from '@/domain/format/formula.ts'
import { figureText } from '@/domain/format/identity.ts'
import {
  partOf,
  textOfWorkedOut,
  workedOutColumn,
  workedOutOfText,
  type Part,
  type WorkedOut,
} from '@/domain/format/workedOut.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { MENU_MOST, ValueChoice } from '@/ui/components/ChoiceField.tsx'
import { FIELD, SELECT } from '@/ui/components/fieldLook.ts'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { FormulaField } from '@/ui/formats/FormulaField.tsx'

/**
 * **What has to add up, asked one column at a time** (D-236): whether a column
 * is worked out from the others, its parts, and how close it has to come — a
 * question about one column, not algebra to assemble. The expression stays the
 * only storage (`textOfWorkedOut`, D-232); `freehandIdentities` draws what the
 * questions leave over, so one naming a renamed column stays visible. *Claims*
 * here are verdicts and *Computed* in `AddsUp` values (D-346); `identity` is
 * the code's word for a claim.
 */
/** This format's totals by name, each said as the format its rows come from. */
const Totals = createContext<ReadonlyMap<string, string>>(new Map())

export function WhatAddsUp({
  draft,
  numbers,
  answerable,
  points,
  names,
  totals = new Map(),
  problems,
  onChange,
}: {
  draft: FormatDraft
  /** Every number a part may name: this format's, its times, one hop out, and its folds. */
  numbers: readonly string[]
  /** This format's own numeric columns — the ones the question is asked about. */
  answerable: readonly string[]
  /** The dates, times and instants among `numbers`, by name, as their type. */
  points: ReadonlyMap<string, string>
  /** Every name a written-out check may use (`formulaNames`). */
  names: readonly FormulaName[]
  /** This format's totals, by name, as the title of the format whose rows they add up. */
  totals?: ReadonlyMap<string, string> | undefined
  problems: readonly DraftProblem[]
  onChange: (draft: FormatDraft) => void
}) {
  const t = useT()
  const subject = draft.title.trim() || draft.name.trim() || t('formats.workedOut.subject')
  // **A check being written stays where it is being written.** Typing
  // `hours = end - start` would otherwise jump, mid-word, into hours'
  // question card the moment it read as one.
  const [writing, setWriting] = useState<ReadonlySet<string>>(new Set())
  const settled = { ...draft, identities: draft.identities.filter((each) => !writing.has(each.key)) }
  const leftOver = freehandIdentities(settled, answerable)
  const freehand = draft.identities.filter((each) => writing.has(each.key) || leftOver.includes(each))
  const answering = (column: string): IdentityDraft | undefined =>
    settled.identities.find((each) => workedOutColumn(each.expression) === column)

  const setIdentity = (key: string, next: IdentityDraft): void =>
    onChange({
      ...draft,
      identities: draft.identities.map((each) => (each.key === key ? next : each)),
    })

  const removeIdentity = (key: string): void =>
    onChange({ ...draft, identities: draft.identities.filter((each) => each.key !== key) })

  const addIdentity = (identity: IdentityDraft): void =>
    onChange({ ...draft, identities: [...draft.identities, identity] })

  return (
    // No heading of its own (D-237): whatever opens it asks the question.
    <Totals.Provider value={totals}>
    {/* Claims under their own heading: a claim produces a verdict, a
        computed column — `AddsUp`'s second section — a value. */}
    <section data-claims>
      <h2 className="mb-1 font-medium">{t('formats.workedOut.title')}</h2>
      <div className="mb-5 flex flex-wrap items-start gap-x-6 gap-y-2">
        <p className="max-w-prose text-caption text-ink-secondary">
          <Phrase
            text={t('formats.workedOut.intro')}
            parts={{ example: <code className="text-ink">hours = end − start</code> }}
          />
        </p>
        <Button
          size="sm"
          data-tour="add-claim"
          onClick={() => {
            const fresh = newIdentity()
            setWriting(new Set([...writing, fresh.key]))
            addIdentity(fresh)
          }}
        >
          {t('formats.workedOut.add')}
        </Button>
      </div>

      {answerable.length > 0 && numbers.length >= 2 && (
        <>
          <h3 className="mb-1 text-caption font-medium">{t('formats.workedOut.byColumn')}</h3>
          <ul className="space-y-2">
            {answerable.map((column) => (
              <ColumnQuestion
                key={column}
                column={column}
                subject={subject}
                numbers={numbers}
                points={points}
                identity={answering(column)}
                problems={problems}
                onStart={() => addIdentity(startWorkingOut(column, numbers, points, totals))}
                onChange={setIdentity}
                onStop={removeIdentity}
              />
            ))}
          </ul>
        </>
      )}

      {freehand.length > 0 && (
        <div className="fc-pop-enter mt-6">
          <h3 className="mb-1 text-caption font-medium">{t('formats.workedOut.writtenOut')}</h3>
          <p className="mb-2 max-w-prose text-caption text-ink-secondary">
            <Phrase
              text={t('formats.workedOut.writtenWhy')}
              parts={{ equals: <span className="font-mono">=</span> }}
            />
          </p>
          <ul className="space-y-2">
            {freehand.map((each) => (
              <FreehandIdentity
                key={each.key}
                identity={each}
                names={names}
                problems={identityIsBlank(each) ? [] : problemsOfIdentity(problems, each.key)}
                onChange={(next) => setIdentity(each.key, next)}
                onRemove={() => removeIdentity(each.key)}
              />
            ))}
          </ul>
        </div>
      )}

      {draft.identities.length === 0 && (
        <p className="mt-4 text-caption text-ink-tertiary">
          <Phrase text={t('formats.workedOut.optional')} parts={{ subject: <Bidi>{subject}</Bidi> }} />
        </p>
      )}
    </section>
    </Totals.Provider>
  )
}

/**
 * The first part of a new answer: the first number that is not this column,
 * since an equation needs one and a column cannot work itself out — a guess,
 * one click from right. A total of other rows comes first: a receipt's total
 * means its lines, not the card charge one hop away.
 */
function startWorkingOut(
  column: string,
  numbers: readonly string[],
  points: ReadonlyMap<string, string>,
  totals: ReadonlyMap<string, string> = new Map(),
): IdentityDraft {
  // A figure if there is one; otherwise the span of the first two points of
  // one kind — `hours = end - start` — since a time alone is not a figure.
  const figure = (each: string): boolean => each !== column && !points.has(each)
  const first = numbers.find((each) => figure(each) && totals.has(each)) ?? numbers.find(figure)
  const part = first !== undefined ? partOf(first) : spanPart(numbers, points)
  return {
    ...newIdentity(),
    name: identityNameFor(column),
    expression: textOfWorkedOut({ column, parts: [part ?? partOf(numbers.find((each) => each !== column) ?? '')] }),
  }
}

/** `later - earlier` of the first two points of one kind, as declared. */
function spanPart(numbers: readonly string[], points: ReadonlyMap<string, string>): Part | undefined {
  for (const [at, earlier] of numbers.entries()) {
    const kind = points.get(earlier)
    if (kind === undefined) continue
    const later = numbers.slice(at + 1).find((each) => points.get(each) === kind)
    if (later !== undefined) return { multiplier: 1, columns: [later], less: earlier }
  }
  return undefined
}

/* ------------------------------------------------------ one column's answer */

function ColumnQuestion({
  column,
  subject,
  numbers,
  points,
  identity,
  problems,
  onStart,
  onChange,
  onStop,
}: {
  column: string
  subject: string
  numbers: readonly string[]
  points: ReadonlyMap<string, string>
  identity: IdentityDraft | undefined
  problems: readonly DraftProblem[]
  onStart: () => void
  onChange: (key: string, identity: IdentityDraft) => void
  onStop: (key: string) => void
}) {
  const worked = identity === undefined ? undefined : workedOutOfText(identity.expression)
  const totals = useContext(Totals)
  // The totals this answer names, each as the rows it adds up.
  const named = [
    ...new Set((worked?.parts ?? []).flatMap((each) => [...each.columns, each.less ?? ''])),
  ].filter((each) => totals.has(each))
  const t = useT()
  const from = t(totals.size === 0 ? 'formats.workedOut.from' : 'formats.workedOut.fromOrTotal')

  const write = (next: WorkedOut): void => {
    if (identity === undefined) return
    // The last part going means the answer is no. Half an equation is not
    // something an identity can hold, and leaving one behind would be a row
    // nothing on the screen could explain.
    if (next.parts.length === 0) {
      onStop(identity.key)
      return
    }
    onChange(identity.key, { ...identity, expression: textOfWorkedOut(next) })
  }

  return (
    <li
      className={`rounded-lg border bg-elevated p-3 ${
        identity !== undefined && problemsOfIdentity(problems, identity.key).length > 0
          ? 'border-negative'
          : 'border-hairline-strong'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <code className="text-ink">{column}</code>
        <span className="text-caption text-ink-secondary">{t('formats.workedOut.addsUp', { from })}</span>
        <span className="ms-auto">
          <YesNo
            label={t('formats.workedOut.claimThat', { column, from, subject })}
            tour={`claim-${column}`}
            yes={worked !== undefined}
            onYes={onStart}
            onNo={() => identity !== undefined && onStop(identity.key)}
          />
        </span>
      </div>

      {identity !== undefined && worked !== undefined && (
        <div className="fc-pop-enter mt-3 space-y-2 border-t border-hairline pt-3">
          <Parts
            worked={worked}
            numbers={numbers.filter((each) => each !== column)}
            points={points}
            onChange={write}
          />

          {named.map((each) => (
            <p key={each} className="text-caption text-ink-secondary" data-total-part={each}>
              <Phrase
                text={t('formats.workedOut.totalPart')}
                parts={{
                  column: <code className="text-ink">{each}</code>,
                  format: <Bidi>{totals.get(each) ?? ''}</Bidi>,
                }}
              />
            </p>
          ))}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <HowClose identity={identity} onChange={(next) => onChange(identity.key, next)} />
            <span className="text-caption text-ink-tertiary">
              <Phrase text={t('formats.workedOut.reportedAs')} parts={{ name: <code>{identity.name}</code> }} />
            </span>
          </div>

          {problemsOfIdentity(problems, identity.key).map((problem) => (
            <p key={problem.message} className="text-caption text-negative">
              {problem.message}
            </p>
          ))}
        </div>
      )}
    </li>
  )
}

/** The parts, one at a time, added together. */
function Parts({
  worked,
  numbers,
  points,
  onChange,
}: {
  worked: WorkedOut
  numbers: readonly string[]
  points: ReadonlyMap<string, string>
  onChange: (worked: WorkedOut) => void
}) {
  const t = useT()
  const replace = (at: number, part: Part): void =>
    onChange({ ...worked, parts: worked.parts.map((each, index) => (index === at ? part : each)) })

  // A new part starts on a number the answer does not already name, because
  // `a + a` is a guess nobody would have made on purpose.
  const named = worked.parts.flatMap((each) => [...each.columns, each.less ?? ''])
  const next =
    numbers.find((each) => !named.includes(each) && !points.has(each)) ??
    numbers.find((each) => !named.includes(each)) ??
    numbers[0] ??
    ''

  return (
    <div className="flex flex-col items-start gap-2">
      {worked.parts.map((part, at) => (
        <PartRow
          key={at}
          part={part}
          first={at === 0}
          numbers={numbers}
          points={points}
          onChange={(next) => replace(at, next)}
          onRemove={() =>
            onChange({ ...worked, parts: worked.parts.filter((_each, index) => index !== at) })
          }
        />
      ))}

      <Button
        variant="ghost"
        size="sm"
        onClick={() => onChange({ ...worked, parts: [...worked.parts, partOf(next)] })}
      >
        {t('formats.workedOut.anotherPart')}
      </Button>
    </div>
  )
}

/**
 * One part: a multiplier and a column, or `× another column`
 * (`unit_price * quantity`), or `− a column` (Atwater's
 * `4 * (carbs_g - fiber_g)`). The two exclude each other because
 * `m * (a * b - c)` is not `m * a * b - m * c`; anything this shape cannot say
 * belongs in the text box.
 */
function PartRow({
  part,
  first,
  numbers,
  points,
  onChange,
  onRemove,
}: {
  part: Part
  first: boolean
  numbers: readonly string[]
  points: ReadonlyMap<string, string>
  onChange: (part: Part) => void
  onRemove: () => void
}) {
  const t = useT()
  const single = part.columns.length === 1
  // **A time is one side of `end − start` and nothing else** (D-335): what is
  // taken off it is another point of its kind, and it is never multiplied.
  const point = single ? points.get(part.columns[0] ?? '') : undefined
  // A different column from the ones already on this part: seeding with one it
  // names writes `a - a` (nothing, and back as two parts) or `a * a`.
  // `undefined` means there is nothing left to offer.
  const another = numbers.find(
    (each) =>
      !part.columns.includes(each) &&
      each !== part.less &&
      (point === undefined ? !points.has(each) : points.get(each) === point),
  )
  const setColumn = (at: number, column: string): void => {
    // `nothing` is only offered past the first column, so clearing one drops
    // that factor rather than leaving a product with a hole in it.
    if (column === '') {
      onChange({ ...part, columns: part.columns.filter((_each, index) => index !== at) })
      return
    }
    onChange({
      ...part,
      columns: part.columns.map((each, index) => (index === at ? column : each)),
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <span aria-hidden className={`w-3 text-ink-tertiary ${first ? 'opacity-0' : ''}`}>
        +
      </span>

      <Multiplier
        value={part.multiplier}
        onChange={(multiplier) => onChange({ ...part, multiplier })}
      />

      {part.columns.map((column, at) => (
        <Fragment key={at}>
          <span aria-hidden className="text-ink-tertiary">
            ×
          </span>
          <ColumnSelect
            value={column}
            columns={numbers}
            label={t('formats.workedOut.aColumn')}
            clearable={at > 0}
            onChange={(next) => setColumn(at, next)}
          />
        </Fragment>
      ))}

      {part.less !== undefined && (
        <>
          <span aria-hidden className="text-ink-tertiary">
            −
          </span>
          <ColumnSelect
            value={part.less}
            columns={numbers}
            label={t('formats.workedOut.takenOff')}
            clearable
            onChange={(next) => onChange({ ...part, less: next === '' ? undefined : next })}
          />
        </>
      )}

      <span className="ms-2 flex flex-wrap items-center gap-2">
        {part.less === undefined && point === undefined && another !== undefined && (
          <Small onClick={() => onChange({ ...part, columns: [...part.columns, another] })}>
            {t('formats.workedOut.timesAnother')}
          </Small>
        )}
        {single && part.less === undefined && another !== undefined && (
          <Small onClick={() => onChange({ ...part, less: another })}>
            {t('formats.workedOut.lessAColumn')}
          </Small>
        )}
        <Small onClick={onRemove}>{t('formats.workedOut.remove')}</Small>
      </span>
    </div>
  )
}

/** How close it has to come: exactly, an amount, or a percent. */
function HowClose({
  identity,
  onChange,
}: {
  identity: IdentityDraft
  onChange: (identity: IdentityDraft) => void
}) {
  const t = useT()
  const closeness = closenessOf(identity)

  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="text-caption text-ink-secondary">{t('formats.workedOut.howClose')}</span>
      <ValueChoice
        className={`${SELECT} h-7 text-caption`}
        value={closeness}
        choices={[
          { value: 'EXACT', label: t('formats.workedOut.exact') },
          { value: 'AMOUNT', label: t('formats.workedOut.amount') },
          { value: 'PERCENT', label: t('formats.workedOut.percent') },
        ]}
        aria-label={t('formats.workedOut.howCloseLabel')}
        onChange={(next) => onChange(withCloseness(identity, next as Closeness))}
      />
      {closeness !== 'EXACT' && (
        <>
          <input
            className={`${FIELD} h-7 w-16 text-center tabular-nums`}
            value={identity.amount}
            inputMode="decimal"
            aria-label={t('formats.workedOut.howFar')}
            onChange={(event) => onChange({ ...identity, amount: event.target.value })}
          />
          {closeness === 'PERCENT' && (
            <span aria-hidden className="text-caption text-ink-tertiary">
              %
            </span>
          )}
        </>
      )}
    </span>
  )
}

/* --------------------------------------------------------- the escape hatch */

/**
 * An identity said as a line: a divisor with a sum in it, a product of two
 * sums — algebra that deserves algebra, checked identically, and the reason
 * the questions above may refuse so much. Not a fallback that apologises.
 */
function FreehandIdentity({
  identity,
  names,
  problems,
  onChange,
  onRemove,
}: {
  identity: IdentityDraft
  names: readonly FormulaName[]
  problems: readonly DraftProblem[]
  onChange: (identity: IdentityDraft) => void
  onRemove: () => void
}) {
  const t = useT()
  return (
    <li
      className={`fc-pop-enter rounded-lg border bg-elevated p-3 ${
        problems.length > 0 ? 'border-negative' : 'border-hairline-strong'
      }`}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('formats.workedOut.called')}>
          <input
            className={`${FIELD} w-40`}
            value={identity.name}
            onChange={(event) => onChange({ ...identity, name: event.target.value })}
            data-tour="claim-name"
            placeholder="what_adds_up"
          />
        </Field>

        <label className="flex w-[28rem] max-w-full flex-col gap-1">
          <span className="text-label uppercase text-ink-tertiary">{t('formats.workedOut.holds')}</span>
          <FormulaField
            value={identity.expression}
            names={names}
            label={t('formats.workedOut.holds')}
            tour="claim-holds"
            autoFocus={identityIsBlank(identity)}
            placeholder="hours = end - start"
            onChange={(expression) => {
              // Named after what it is about until somebody names it.
              const was = nameOf(identity.expression)
              const name = identity.name === '' || identity.name === was ? nameOf(expression) : identity.name
              onChange({ ...identity, expression, name })
            }}
          />
        </label>

        <HowClose identity={identity} onChange={onChange} />

        <Button variant="ghost" size="sm" className="ms-auto" onClick={onRemove}>
          {t('formats.workedOut.removeClaim')}
        </Button>
      </div>

      <div className="mt-3">
        <Field label={t('formats.workedOut.why')}>
          <input
            className={`${FIELD} w-[28rem] max-w-full`}
            value={identity.note}
            dir="auto"
            onChange={(event) => onChange({ ...identity, note: event.target.value })}
            placeholder={t('formats.workedOut.whyPlaceholder')}
          />
        </Field>
      </div>


      {problems.map((problem) => (
        <p key={problem.message} className="mt-1 text-caption text-negative">
          {problem.message}
        </p>
      ))}
    </li>
  )
}

/** `hours_adds_up` for `hours = end - start`: the first name a line uses, or nothing. */
function nameOf(expression: string): string {
  const first = formulaPieces(expression).find((each) => each.kind === 'NAME')
  return first === undefined ? '' : identityNameFor(first.text.replace('.', '_'))
}

/* -------------------------------------------------------------- the pieces */

function YesNo({
  label,
  tour,
  yes,
  onYes,
  onNo,
}: {
  label: string
  /** The demo tour's anchor, on Yes. */
  tour?: string | undefined
  yes: boolean
  onYes: () => void
  onNo: () => void
}) {
  const t = useT()
  const look = (on: boolean): string =>
    `h-7 px-3 text-caption transition-colors duration-[var(--duration-micro)] ` +
    `focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ` +
    (on ? 'bg-surface font-medium text-ink' : 'text-ink-tertiary hover:text-ink')

  return (
    <span
      role="group"
      aria-label={label}
      className="inline-flex overflow-hidden rounded-md border border-hairline-strong"
    >
      <button type="button" aria-pressed={!yes} className={look(!yes)} onClick={onNo}>
        {t('formats.workedOut.no')}
      </button>
      <button
        type="button"
        aria-pressed={yes}
        className={`${look(yes)} border-s border-hairline-strong`}
        data-tour={tour}
        onClick={onYes}
      >
        {t('formats.workedOut.yes')}
      </button>
    </span>
  )
}

/**
 * The multiplier, being typed: the prop until somebody is in the box, then what
 * they typed — so `4.` and a lone `-` survive a keystroke, and removing the
 * part above leaves no stale number. A blank or a zero is not written back: a
 * part weighed by nothing is removed with *remove*.
 */
function Multiplier({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const t = useT()
  const [typing, setTyping] = useState<string | undefined>(undefined)

  return (
    <input
      className={`${FIELD} h-7 w-14 text-center tabular-nums`}
      value={typing ?? figureText(value)}
      inputMode="decimal"
      aria-label={t('formats.workedOut.howMuch')}
      onChange={(event) => {
        setTyping(event.target.value)
        const size = Number(event.target.value)
        if (event.target.value.trim() !== '' && Number.isFinite(size) && size !== 0) onChange(size)
      }}
      onBlur={() => setTyping(undefined)}
    />
  )
}

function ColumnSelect({
  value,
  columns,
  label,
  clearable,
  onChange,
}: {
  value: string
  columns: readonly string[]
  label: string
  clearable: boolean
  onChange: (column: string) => void
}) {
  // A column the declaration has since lost still has to be shown, or the
  // select would silently re-point the identity at whatever is first.
  const offered = columns.includes(value) || value === '' ? columns : [value, ...columns]
  const totals = useContext(Totals)
  const t = useT()

  return (
    <ValueChoice
      className={`${SELECT} h-7 max-w-52 font-mono text-caption`}
      value={value}
      placeholder={`${label}…`}
      choices={[
        ...(clearable && value !== '' ? [{ value: '', label: t('formats.workedOut.nothing') }] : []),
        ...offered.map((each) => ({
          value: each,
          label: totals.has(each)
            ? t('formats.workedOut.totalOf', { column: each, format: totals.get(each) ?? '' })
            : each,
        })),
      ]}
      filter={offered.length > MENU_MOST}
      aria-label={label}
      onChange={onChange}
    />
  )
}

function Small({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      className="rounded text-caption text-ink-tertiary underline-offset-2 hover:text-ink hover:underline"
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-label uppercase text-ink-tertiary">{label}</span>
      {children}
    </label>
  )
}
