import { useEffect, useRef, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Database } from 'sql.js'
import { type RowFilter } from '@/data/repositories/formatFilterRepository.ts'
import { planRuleSet, type RuleSetPlan } from '@/data/repositories/formatRuleRepository.ts'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { Format } from '@/domain/format/format.ts'
import { rowWriteRefusal } from '@/domain/format/owner.ts'
import { useT } from '@/i18n/current.ts'
import { countKey } from '@/i18n/count.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { ActionGlyph } from '@/ui/components/ActionGlyph.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { FIELD } from '@/ui/components/fieldLook.ts'
import { IconAction } from '@/ui/components/IconAction.tsx'
import { ColumnFilter } from '@/ui/formats/FilterBand.tsx'
import { ReadersLine } from '@/ui/formats/ReadersLine.tsx'
import { PAGE, type SheetData } from '@/ui/formats/sheetData.ts'
import { readPath } from '@/ui/nav.ts'

/**
 * **The top of a format's screen** (moved out of screens/FormatRows.tsx, M67
 * U18): its title, the rule sets it can apply, the filter and the search, Read
 * and Add, the answer in words, and the one line under it that keeps its place.
 */
export function FormatRowsHeader({
  db,
  declaration,
  data,
  readOnly,
  locked,
  applying,
  onApplying,
  searching,
  filter,
  onFilter,
  addPath,
  answer,
  deletedNote,
  onAddClaim,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly data: SheetData
  /** Drawn where nothing is written — the MCP App's frame (M41 U2) — or not. */
  readonly readOnly: string | undefined
  /** Why no row of it can be written here, or nothing. */
  readonly locked: string | undefined
  /** The rule set whose dry run is open beside the rows, by name. */
  readonly applying: string | undefined
  readonly onApplying: (plan: RuleSetPlan) => void
  /** Whether the filter and the search are drawn: not on a rollup, nor the dashboard. */
  readonly searching: boolean
  readonly filter: RowFilter
  readonly onFilter: (next: RowFilter, replace?: boolean) => void
  readonly addPath: string
  readonly answer: string
  readonly deletedNote: ReactNode | undefined
  /** With no claim yet, the band that lists them is one action here (M64 U13). */
  readonly onAddClaim: (() => void) | undefined
}) {
  const t = useT()
  const navigate = useNavigate()
  const searchField = useRef<HTMLInputElement>(null)
  const search = filter.search ?? ''

  // **Ctrl+F is this page's search**, not the window's find bar — which the
  // shell does not have, and which would find only the entries drawn.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return
      const field = searchField.current
      if (field === null) return
      event.preventDefault()
      field.focus()
      field.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <header className="flex shrink-0 flex-col gap-1.5 px-6 pt-5 pb-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      {/* **The screen names itself with a heading** (M54 F2, WCAG 2.4.6), as
          Roadmap and Ready to start do; its table's name is machinery, never
          a person's (Words name the rule). */}
      <h1 className="m-0 text-title leading-tight font-medium">
        <Bidi>{declaration.title}</Bidi>
      </h1>
      <span className="flex flex-wrap items-center gap-2">
        {(declaration.ruleSets ?? []).map((each) => {
          const target = data.declarations.find((format) => format.name === each.target)
          // A pack's target is sorted by the pack, on its own write (D-269).
          // What it would change opens beside the rows, before it writes (D-273).
          return target === undefined || rowWriteRefusal(Format.of(target)) !== undefined || readOnly !== undefined ? null : (
            <Button
              key={each.name}
              variant="ghost"
              aria-pressed={applying === each.name}
              onClick={() => onApplying(planRuleSet(db, declaration, each, target))}
            >
              {t('formats.table.applyRules', { name: each.name })}
            </Button>
          )
        })}
        {searching && (
          <ColumnFilter
            db={db}
            declaration={declaration}
            declarations={data.declarations}
            filter={filter}
            onChange={onFilter}
          />
        )}
        {searching && (
        // **The search is the box with the glass** (M64 F10, D-627), as the
        // entry list's is; the filter beside it is not boxed.
        <label className={`${FIELD} flex w-48 items-center gap-2 px-2 text-ink-secondary focus-within:border-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-accent`}>
        <ActionGlyph name="search" size={14} />
        <input
          ref={searchField}
          className="w-full min-w-0 border-0 bg-transparent p-0 text-body text-ink outline-none placeholder:text-ink-secondary"
          type="search"
          value={search}
          onChange={(event) => onFilter({ ...filter, search: event.target.value }, true)}
          placeholder={t('formats.rows.search')}
          aria-label={t('formats.rows.search')}
          title={t('formats.rows.searchHint')}
        />
        </label>
        )}
        {locked === undefined && (
          <IconAction label={t('formats.rows.read')} onClick={() => navigate(readPath(declaration.name))}>
            <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z" />
            <path d="M14 3v5h5" />
            <path d="M12 11v6" />
            <path d="m9 14 3 3 3-3" />
          </IconAction>
        )}
        {locked === undefined && (
        <Button
          variant="primary"
          icon="add"
          onClick={() => navigate(addPath)}
        >
          {t('formats.rows.add')}
        </Button>
        )}
      </span>
      </div>
      <p className="m-0 text-lede tabular-nums" aria-live="polite">
        {answer}
      </p>
      {/* **One line that keeps its place** (M64 U6's, D-618): what the table
          is — its columns, where it is read from — or, just after a delete,
          what went and its Undo. It swaps its words and never pushes the rows
          down under the pointer. */}
      <p className="m-0 flex min-h-6 flex-wrap items-baseline gap-x-4 gap-y-1 text-caption text-ink-secondary tabular-nums">
        {deletedNote ?? (
          <>
            <span>
              {t(countKey('formats.table.columns', declaration.columns.length), { count: declaration.columns.length })}
              {data.total > PAGE ? ` · ${t('formats.table.showing', { count: PAGE })}` : ''}
            </span>
            {locked === undefined && <ReadersLine readers={data.readers} />}
            {locked !== undefined && readOnly === undefined && <span>{locked}</span>}
            {onAddClaim !== undefined && (
              <button
                type="button"
                className="fc-text-action"
                data-tour="claims"
                onClick={onAddClaim}
              >
                {t('formats.table.addClaim')}
              </button>
            )}
          </>
        )}
      </p>
    </header>
  )
}
