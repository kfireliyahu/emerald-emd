/**
 * The entry's fields as a list a person reorders, hides and shows.
 *
 * Split from EntryView.tsx (M67 U9, DUP-28).
 */

import { useEffect, useRef, useState } from 'react'
import type { ColumnDeclaration } from '@/domain/format/declaration.ts'
import { entryLabel, noteWords } from '@/domain/format/view/entry.ts'
import { useT, type Translate } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { useDismiss } from '@/ui/components/useDismiss.ts'

/**
 * **A drag in progress** (M53 U2) — of a field by its label on the page, or of
 * its row in the Fields list. One for the whole entry, so a row dragged in the
 * list and a label dragged on the page are the same move.
 */
export interface Drag {
  readonly dragging: string | undefined
  readonly over: string | undefined
  /** Whether a column takes the one being dragged: another column of its part. */
  readonly accepts: (name: string) => boolean
  readonly start: (name: string) => void
  readonly hover: (name: string) => void
  readonly drop: (name: string) => void
  readonly end: () => void
}

/** What a field needs to be moved and hidden from the page (D-296, M53 U2). Never the title's. */
export interface Mover {
  /** First or last of its part, where a step that way goes nowhere. */
  readonly first: boolean
  readonly last: boolean
  /** Not the title and not required. */
  readonly hideable: boolean
  readonly hidden: boolean
  readonly drag: Drag
  readonly onUp: () => void
  readonly onDown: () => void
  readonly onHide: () => void
}

/** The eye of Shown, or struck through for hidden — the mockup's two glyphs. */
export function EyeGlyph({ off = false }: { off?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden>
      {off ? (
        <path d="M2 2l12 12M6.5 4C7 3.7 7.5 3.5 8 3.5c4 0 6.5 4.5 6.5 4.5a12 12 0 0 1-2 2.5M4 5.2A12 12 0 0 0 1.5 8S4 12.5 8 12.5c1 0 1.8-.2 2.6-.6" />
      ) : (
        <>
          <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
          <circle cx="8" cy="8" r="2" />
        </>
      )}
    </svg>
  )
}

/**
 * **The Fields list** — M53 U2, U1's approved mockup
 * (`docs/mockups/m53-u1/tasks.html`). It replaced *Arrange this view*: every
 * column but the title, in this view's order and sectioned by the part of the
 * page it sits in, each a grip, its name, whether it is needed or holds a
 * value, an eye (Shown) and a *New entry* tick. A row is dragged within its
 * section, or moved a step with Alt+Up and Alt+Down while it has focus — the
 * list is where a field that is not on the page (hidden, or empty) is moved.
 */
export function FieldsList({
  open,
  setOpen,
  sections,
  isHidden,
  hideable,
  asked,
  holds,
  drag,
  arranged,
  onStep,
  onHide,
  onAsk,
  onReset,
}: {
  open: boolean
  setOpen: (open: boolean) => void
  sections: readonly { readonly label: string; readonly columns: readonly ColumnDeclaration[] }[]
  isHidden: (column: ColumnDeclaration) => boolean
  hideable: (column: ColumnDeclaration) => boolean
  asked: ReadonlySet<string>
  holds: (column: ColumnDeclaration) => boolean
  drag: Drag
  /** Whether somebody moved a column, so the declaration's order can be had back. */
  arranged: boolean
  onStep: (name: string, by: -1 | 1) => void
  onHide: (column: ColumnDeclaration) => void
  onAsk: (column: ColumnDeclaration) => void
  onReset: () => void
}) {
  const t = useT()
  const box = useRef<HTMLSpanElement>(null)
  const dismissKey = useDismiss(open, box, () => setOpen(false))
  // The row Alt+Up or Alt+Down just moved, focused again once it is drawn in its new place.
  const [stepped, setStepped] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (stepped === undefined) return
    box.current?.querySelector<HTMLElement>(`[data-field-row="${CSS.escape(stepped)}"]`)?.focus()
    setStepped(undefined)
  })
  const label = t('formats.entry.fieldsLabel')
  const grid = 'grid grid-cols-[20px_minmax(0,1fr)_28px_56px] items-center gap-1.5 px-2.5'
  return (
    <span ref={box} className="relative inline-flex" onKeyDown={dismissKey}>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`fc-icon-action ${open ? 'bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-hairline-strong)]' : ''}`}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden>
          <path d="M2 4h8M2 8h12M2 12h6" />
          <circle cx="12" cy="4" r="1.5" />
          <circle cx="10" cy="12" r="1.5" />
        </svg>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t('formats.entry.fields')}
          className="fc-pop-enter absolute top-full end-0 z-30 mt-1 w-[340px] max-w-[calc(100vw-32px)] border border-hairline-strong bg-elevated pt-1 pb-2 shadow-[var(--shadow-pop)]"
        >
          <div className={`${grid} h-6 text-label text-ink-secondary uppercase`} aria-hidden>
            <span />
            <span>{t('formats.entry.head.field')}</span>
            <span>{t('formats.entry.head.shown')}</span>
            <span className="text-center">{t('formats.entry.head.newEntry')}</span>
          </div>
          {sections
            .filter((section) => section.columns.length > 0)
            .map((section) => (
              <div key={section.label} role="group" aria-label={section.label}>
                <div className="fc-label px-3 pt-2 pb-0.5"><Bidi>{section.label}</Bidi></div>
                {section.columns.map((column) => {
                  const off = isHidden(column)
                  const words = entryLabel(column)
                  const needed = column.required === true
                  return (
                    <div
                      key={column.name}
                      data-field-row={column.name}
                      draggable
                      tabIndex={0}
                      aria-label={t('formats.entry.moveKeys', { name: words })}
                      className={`${grid} relative h-8 text-body hover:bg-surface focus-visible:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${
                        drag.over === column.name && drag.accepts(column.name) ? 'shadow-[inset_0_2px_0_var(--color-accent)]' : ''
                      } ${drag.dragging === column.name ? 'opacity-40' : ''}`}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', column.name)
                        drag.start(column.name)
                      }}
                      onDragEnd={drag.end}
                      onDragOver={(event) => {
                        if (!drag.accepts(column.name)) return
                        event.preventDefault()
                        drag.hover(column.name)
                      }}
                      onDrop={(event) => {
                        event.preventDefault()
                        drag.drop(column.name)
                      }}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return
                        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
                        event.preventDefault()
                        onStep(column.name, event.key === 'ArrowUp' ? -1 : 1)
                        setStepped(column.name)
                      }}
                    >
                      <span className="inline-flex cursor-grab text-ink-tertiary" aria-hidden>
                        <svg width="12" height="14" viewBox="0 0 12 16" fill="currentColor">
                          <circle cx="4" cy="4" r="1.2" />
                          <circle cx="8" cy="4" r="1.2" />
                          <circle cx="4" cy="8" r="1.2" />
                          <circle cx="8" cy="8" r="1.2" />
                          <circle cx="4" cy="12" r="1.2" />
                          <circle cx="8" cy="12" r="1.2" />
                        </svg>
                      </span>
                      <span className={`flex min-w-0 items-baseline ${off ? 'text-ink-secondary' : ''}`}>
                        <Bidi className="min-w-0 truncate">{words}</Bidi>
                        {needed ? (
                          <span className="ms-1.5 shrink-0 text-label text-ink-secondary">{t('formats.entry.needed')}</span>
                        ) : (
                          holds(column) && <span className="ms-1.5 shrink-0 text-label text-ink-secondary">{t('formats.entry.holdsValue')}</span>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={!hideable(column)}
                        aria-label={t(off ? 'formats.entry.showName' : 'formats.entry.hideName', { name: words })}
                        title={
                          t(
                            !hideable(column)
                              ? needed
                                ? 'formats.entry.neededShown'
                                : 'formats.entry.titleShown'
                              : off
                                ? 'formats.entry.hiddenClick'
                                : 'formats.entry.shownClick',
                          )
                        }
                        className="inline-flex h-7 w-7 items-center justify-center text-ink-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-35"
                        onClick={() => onHide(column)}
                      >
                        <EyeGlyph off={off} />
                      </button>
                      <span className="flex justify-center">
                        <input
                          type="checkbox"
                          className="accent-[var(--color-ink)]"
                          checked={needed || asked.has(column.name)}
                          disabled={needed}
                          aria-label={t('formats.entry.askFor', { name: words })}
                          onChange={() => onAsk(column)}
                        />
                      </span>
                    </div>
                  )
                })}
              </div>
            ))}
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-hairline px-3 pt-2 text-label text-ink-secondary">
            <span className="min-w-0 flex-1">
              {t('formats.entry.dragHow')}
            </span>
            {arranged && (
              <button type="button" className="text-accent hover:underline" onClick={onReset}>
                {t('formats.entry.declaredOrder')}
              </button>
            )}
          </div>
        </div>
      )}
    </span>
  )
}

/** What a column is, said when its name is pointed at rather than printed beside every field. */
export function describe(column: ColumnDeclaration, t: Translate): string {
  return [
    column.type,
    column.unit === undefined ? '' : ` · ${column.unit}`,
    column.per === undefined ? '' : ` ${t('formats.entry.per', { per: column.per })}`,
    column.required ? ` · ${t('formats.entry.required')}` : '',
    column.note === '' ? '' : ` — ${noteWords(column.note)}`,
  ].join('')
}
