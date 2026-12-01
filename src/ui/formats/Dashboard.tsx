import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Database } from 'sql.js'

import { toISODate } from '@/core/time.ts'
import { filterQuery } from '@/data/repositories/formatFilterRepository.ts'
import { danglingLinks, indexOf } from '@/data/repositories/formatJoinRepository.ts'
import { readyData } from '@/data/repositories/formatLinkViewRepository.ts'
import { listDeclarations } from '@/data/repositories/formatRepository.ts'
import { runRollup } from '@/data/repositories/formatRollupRepository.ts'
import {
  countRows,
  linkLabels,
  listRows,
  readRow,
  repeatedValues,
  updateRow,
  type RowQuery,
} from '@/data/repositories/formatRowRepository.ts'
import { withRules } from '@/data/repositories/formatRuleRepository.ts'
import {
  boardSettings,
  columnWidths,
  dashboardBlocks,
  savedView,
  setColumnWidth,
  setDashboardBlocks,
  viewSettings,
} from '@/data/repositories/formatViewRepository.ts'
import { nounOf, pluralOf } from '@/domain/format/connections.ts'
import { labelColumn, type ColumnDeclaration, type FormatDeclaration } from '@/domain/format/declaration.ts'
import { rowWriteRefusal, rowWriteRefusalOnScreen } from '@/domain/format/owner.ts'
import { INPUT_KIND } from '@/domain/format/inputView.ts'
import { brokenConstraints, type StoredRow } from '@/domain/format/row.ts'
import { BLOCK_COLUMNS, BLOCK_GAP, BLOCK_HEIGHT_MAX, blockDropped, blockMoved, blockPixels, defaultBlockWidth, sameBlock, totalNameRefusal, type DashboardBlock } from '@/domain/format/view/dashboard.ts'
import { boardOf } from '@/domain/format/view/board.ts'
import { entryLabel } from '@/domain/format/view/entry.ts'
import { tickSaid, tickValue } from '@/domain/format/view/list.ts'
import { type SavedView } from '@/domain/format/view/saved.ts'
import { useDocumentStore } from '@/state/documentStore.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { Phrase } from '@/ui/components/Phrase.tsx'
import { countKey } from '@/i18n/count.ts'
import { useT, type Translate } from '@/i18n/current.ts'
import { ActionGlyph } from '@/ui/components/ActionGlyph.tsx'
import { Button } from '@/ui/components/Button.tsx'
import { useDismiss } from '@/ui/components/useDismiss.ts'
import { Chart } from '@/ui/charts/Chart.tsx'
import { drawnValue } from '@/ui/charts/chart.ts'
import { addressView } from '@/ui/formats/addressFilter.ts'
import {
  blockGone,
  blockResized,
  blockTitle,
  blockWhat,
  conditionsAddress,
  conditionsOf,
  headline,
  offeredOf,
  ofText,
  rollupSentence,
  rollupWords,
  savedWords,
  snappedSize,
  steppedSize,
  summableColumns,
  type BlockSize,
  type Condition,
  type Edge,
  type GridMeasure,
} from '@/ui/formats/dashboard.ts'
import { valueText } from '@/ui/formats/entryList.ts'
import { listPicture, type ListLine } from '@/ui/formats/listView.ts'
import { InputBlock } from '@/ui/formats/InputBlock.tsx'
import { ReadOnly } from '@/ui/formats/readOnly.ts'
import { defaultWidth, ResizeHandle } from '@/ui/formats/ResizeHandle.tsx'
import {
  ChartForm,
  InputViewForm,
  kindWord,
  newChart,
  newInput,
  newView,
  ViewForm,
  type ChartMaking,
  type InputMaking,
  type Placing,
  type ViewMaking,
} from '@/ui/formats/MakeBlock.tsx'
import { rollupChart } from '@/ui/formats/rollupChart.ts'
import { dashboardEntry, dashboardState, formatPath, listPath, savedViewPath } from '@/ui/nav.ts'
import { today } from '@/ui/today.ts'
import { errorText } from '@/core/errorText.ts'
import { useGuardedWrite } from '@/ui/hooks/useDocumentWrite.ts'
import { Format } from '@/domain/format/format.ts'

/**
 * **A dashboard** — M53 U7, D-514, D-521, ported from the approved mockup
 * (`docs/mockups/m53-u7/dashboard.html`).
 *
 * An ordered set of blocks in a four-column grid — a headline total takes one
 * column, every other block two, until it is given a size — and nothing else:
 * a saved view drawn compact in its kind, a rollup's chart, a headline total.
 * **Arranged in place, never in a mode**: *Add a block* at the end of the grid,
 * a block dragged by its grip, resized by its right edge, its bottom edge or
 * its corner and snapped to the grid's columns and rows (M53 F4, D-527), and
 * its ⋯ holding *Move earlier*, *Move later* and *Remove from this dashboard*.
 * A block's title opens it in full, and *← Dashboard* comes back; a row of a
 * list or a table, or a board's card, opens its entry, with the block's rows
 * beside it and *← Dashboard* back (M53 F5). A chart and a total open nothing.
 *
 * One component for both: a format's (`dashboard` its name — its blocks read
 * it alone) and the document's (`dashboard` absent — any format's, each saying
 * which under its title).
 */
export function DashboardView({
  dashboard,
  answered = false,
}: {
  readonly dashboard: string | undefined
  /** The screen already said there is nothing on it, as its answer: the empty state is the *Add a block* tile alone (M64 U14). */
  readonly answered?: boolean
}) {
  const t = useT()
  const db = useDocumentStore((state) => state.db)
  const revision = useDocumentStore((state) => state.revision)
  const mutate = useDocumentStore((state) => state.mutate)
  const readOnly = useContext(ReadOnly)
  const navigate = useNavigate()
  const [menu, setMenu] = useState<string | undefined>(undefined)
  const [adding, setAdding] = useState<Making | undefined>(undefined)
  const [fresh, setFresh] = useState<string | undefined>(undefined)
  const [dragging, setDragging] = useState<string | undefined>(undefined)
  const [over, setOver] = useState<string | undefined>(undefined)
  const [refusal, setRefusal] = useState<string | undefined>(undefined)
  const guarded = useGuardedWrite(setRefusal)
  /**
   * **A block removed at once, with an Undo** (M64 U14, D-626, after D-617): the
   * blocks as they were, and what the one that went is called. Removing a block
   * loses nothing stored — the view or chart it drew stays — so it never asks.
   */
  const [removed, setRemoved] = useState<{ readonly before: readonly DashboardBlock[]; readonly name: string } | undefined>(undefined)
  const grid = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)

  const data = useMemo(() => {
    if (db === undefined) return undefined
    const declarations = listDeclarations(db)
    return { declarations, blocks: dashboardBlocks(db, dashboard) }
    // `revision` is the dependency that matters: every write bumps it.
  }, [db, dashboard, revision])
  if (db === undefined || data === undefined) return null
  const { declarations, blocks } = data
  const document = dashboard === undefined
  const formats = document ? declarations : declarations.filter((each) => each.name === dashboard)
  const day = toISODate(today())
  const back = dashboardState(dashboard)

  const write = (next: readonly DashboardBlock[]): boolean => guarded((database) => setDashboardBlocks(database, dashboard, next))
  const close = (): void => {
    setMenu(undefined)
    setAdding(undefined)
  }

  const open = (block: DashboardBlock): void => {
    close()
    if (block.kind === 'saved') {
      const view = savedView(db, block.format, block.name)
      if (view !== undefined) navigate(savedViewPath(block.format, view.kind, view.address, view.name), { state: back })
    } else if (block.kind === 'rollup') {
      navigate(formatPath(block.format), { state: { ...back, rollup: block.name } })
    } else navigate(listPath(block.format) + block.address, { state: back })
  }

  const add = (block: DashboardBlock): void => {
    if (write([...blocks, block])) {
      setFresh(keyOf(block))
      close()
    }
  }
  // A view or a chart made in place (M53 F2): its own write and its block, together.
  const place: Placing = (work, block) => {
    try {
      mutate(work)
    } catch (error) {
      return errorText(error)
    }
    setRefusal(undefined)
    setFresh(keyOf(block))
    close()
    return undefined
  }

  const undoRemove = (): void => {
    if (removed === undefined) return
    if (write(removed.before)) setRemoved(undefined)
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      {/* One line that keeps its place (M64 U6's, D-618): *Removed X · Undo*, near the blocks. */}
      {removed !== undefined && (
        <p className="m-0 flex items-baseline gap-3 px-6 pt-3 text-caption" role="status">
          <span className="text-ink">
            <Phrase text={t('views.dashboard.removed')} parts={{ name: <Bidi>{removed.name}</Bidi> }} />
          </span>
          <button type="button" className="fc-text-action" onClick={undoRemove} title={t('views.undoHint')}>
            {t('views.undo')}
          </button>
        </p>
      )}
      <div ref={grid} className="grid grid-cols-4 items-start gap-4 px-6 pt-5 pb-16 max-[720px]:grid-cols-2">
        {/* *An empty state is one sentence* and one text action (M54 F3). */}
        {blocks.length === 0 && !answered && (
          <p className="col-span-full pt-6 pb-2 text-ink-secondary">
            {t('views.dashboard.none')}
            {readOnly === undefined && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={() => {
                    setAdding(undefined)
                    setMenu(ADD)
                  }}
                  className="text-accent hover:underline hover:underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {t('dashboards.addBlock')}
                </button>
              </>
            )}
          </p>
        )}
        {blocks.map((block, at) => {
          const key = keyOf(block)
          return (
            <Block
              key={key}
              db={db}
              block={block}
              dashboard={dashboard}
              declarations={declarations}
              withFormat={document}
              day={day}
              fresh={fresh === key}
              dragging={dragging === key}
              over={over === key}
              locked={readOnly !== undefined}
              menu={menu === key ? { at, count: blocks.length } : undefined}
              onMenu={() => setMenu(menu === key ? undefined : key)}
              onClose={close}
              onOpen={() => open(block)}
              onMove={(by) => {
                write(blockMoved(blocks, at, at + by))
                close()
              }}
              onRemove={() => {
                if (write(blocks.filter((each) => !sameBlock(each, block)))) setRemoved({ before: blocks, name: blockTitle(block) })
                close()
              }}
              grid={grid}
              onResize={(size) => {
                const next = blockResized(blocks, block, size)
                if (next !== blocks) write(next)
              }}
              onTick={(declaration, row, column, value) => {
                const refused = tick(db, declarations, declaration, row, column, value, mutate)
                setRefusal(refused)
              }}
              drag={
                readOnly !== undefined
                  ? undefined
                  : {
                      start: () => setDragging(key),
                      over: () => setOver(key),
                      drop: () => {
                        const moving = blocks.find((each) => keyOf(each) === dragging)
                        if (moving !== undefined) write(blockDropped(blocks, moving, block))
                        setDragging(undefined)
                        setOver(undefined)
                      },
                      end: () => {
                        setDragging(undefined)
                        setOver(undefined)
                      },
                    }
              }
            />
          )
        })}
        {readOnly === undefined && (
          <div
            className={`relative col-span-1 ${over === ADD ? DROP_HERE : ''}`}
            onDragOver={(event) => {
              if (dragging === undefined) return
              event.preventDefault()
              setOver(ADD)
            }}
            onDrop={(event) => {
              event.preventDefault()
              const moving = blocks.find((each) => keyOf(each) === dragging)
              if (moving !== undefined) write(blockDropped(blocks, moving, undefined))
              setDragging(undefined)
              setOver(undefined)
            }}
          >
            <button
              ref={addButton}
              type="button"
              aria-expanded={menu === ADD}
              aria-haspopup="menu"
              onClick={() => {
                setAdding(undefined)
                setMenu(menu === ADD ? undefined : ADD)
              }}
              className="flex min-h-24 w-full items-center justify-center gap-2 border border-dashed border-hairline-strong text-body text-ink-secondary hover:border-ink-tertiary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            >
              <ActionGlyph name="plus" size={14} />
              {t('dashboards.addBlock')}
            </button>
            {menu === ADD && (
              <AddMenu
                db={db}
                formats={formats}
                declarations={declarations}
                blocks={blocks}
                document={document}
                day={day}
                adding={adding}
                onAdding={setAdding}
                onAdd={add}
                onPlace={place}
                onClose={close}
                opener={addButton}
              />
            )}
          </div>
        )}
      </div>
      {refusal !== undefined && (
        <p role="alert" className="px-6 pb-6 text-caption text-negative">
          {refusal}
        </p>
      )}
    </div>
  )
}

/** The *Add a block* tile's key, among the blocks' own. */
const ADD = '\u0000add'

/**
 * **Where a dragged block would land**: a 2px `accent` rule in the gap before
 * it, drawn by a pseudo-element — never a shadow (*No gradients, no shadows*,
 * M54 F3).
 */
const DROP_HERE = "before:pointer-events-none before:absolute before:inset-y-0 before:-start-2.5 before:w-0.5 before:bg-accent before:content-['']"

/**
 * **A menu's keys** (M54 F3, *Keyboard first*; the WAI-ARIA menu pattern): the
 * arrows move through its items, Home and End to the first and the last, and
 * a disabled item is passed. Escape and Tab are the menu's caller's.
 */
function menuKeys(event: KeyboardEvent<HTMLElement>): void {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')]
  if (items.length === 0) return
  event.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next =
    event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
  items[next]?.focus()
}

/** A menu just opened takes the keyboard to its first item. */
function firstItem(box: HTMLElement | null): void {
  box?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus()
}

/** What a block is known by on its dashboard: its format and its name. */
function keyOf(block: Pick<DashboardBlock, 'format' | 'name'>): string {
  return `${block.format}/${block.name}`
}

/**
 * A tick on a dashboard's list: the column that ticks a row set to what
 * `tickValue` says, judged as the list's own tick is — the rules, the links,
 * the row's constraints and its unique columns — and written by `updateRow`.
 */
function tick(
  db: Database,
  declarations: readonly FormatDeclaration[],
  declaration: FormatDeclaration,
  row: StoredRow,
  column: ColumnDeclaration,
  value: string,
  mutate: (work: (db: Database) => void) => void,
): string | undefined {
  const format = Format.of(declaration)
  if (rowWriteRefusal(format) !== undefined) return rowWriteRefusal(format)
  const before = readRow(db, declaration, row.id)
  if (before === undefined) return undefined
  const asked = { [column.name]: column.type === 'boolean' ? (value === 'true' ? 1 : 0) : value }
  const ruled = withRules(db, declaration, asked, before.cells)
  const standing = { ...before.cells, ...ruled.cells }
  const refused = [
    ...ruled.refusals.map((each) => each.reason),
    ...danglingLinks(db, declaration, ruled.cells, indexOf(declarations.map((each) => Format.of(each)))),
    ...brokenConstraints(format, standing),
    ...repeatedValues(db, declaration, [standing], [row.id]).map((each) => each.message),
  ]
  if (refused.length > 0) return refused.join(' ')
  mutate((database) => {
    updateRow(database, declaration, row.id, ruled.cells)
  })
  return undefined
}

type Ticking = (declaration: FormatDeclaration, row: StoredRow, column: ColumnDeclaration, value: string) => void

/** A width's span: on a narrow window the grid has two columns, and a wider block takes both. */
const SPANS: Readonly<Record<number, string>> = {
  1: 'col-span-1',
  2: 'col-span-2',
  3: 'col-span-3 max-[720px]:col-span-2',
  4: 'col-span-4 max-[720px]:col-span-2',
}

/** A tall block's chart: its block's height less its title, its padding and the labels under the bars, and never shorter than this. */
const CHART_CHROME = 88
const CHART_MIN = 72

/** How many rows a block given a height draws before *N more* — it scrolls inside past what fits. */
const TALL = 200

/** The columns a saved table shows beside its name, by its width: a wider one shows more. */
function tableColumns(width: number): number {
  return width <= 1 ? 1 : width === 2 ? 2 : width === 3 ? 4 : 6
}

/**
 * **A block's edges** (M53 F4, D-527): its right edge sets its width, its
 * bottom edge its height, its corner both, each snapped to the grid's columns
 * and rows while it is dragged, and written once when it is let go. Each is
 * also a handle the keyboard moves a column or a row at a time.
 */
/** A block's size in words: its width in columns, its height in rows, or none. */
function sizeWords(t: Translate, width: number, height: number | undefined): { readonly wide: string; readonly tall: string } {
  return {
    wide: t(countKey('dashboards.size.columns', width), { count: width }),
    tall: height === undefined ? t('dashboards.size.tall') : t(countKey('dashboards.size.rows', height), { count: height }),
  }
}

function Edges({
  box,
  grid,
  width,
  height,
  resizing,
  onSizing,
  onSized,
}: {
  readonly box: RefObject<HTMLDivElement | null>
  readonly grid: RefObject<HTMLDivElement | null>
  readonly width: number
  readonly height: number | undefined
  readonly resizing: { current: boolean }
  readonly onSizing: (size: BlockSize | undefined) => void
  readonly onSized: (size: BlockSize) => void
}) {
  const t = useT()
  /** The grid's columns now and one column's width, and the block as it is drawn. */
  const measure = (): (GridMeasure & { readonly rect: DOMRect }) | undefined => {
    const block = box.current
    const area = grid.current
    if (block === null || area === null) return undefined
    const style = getComputedStyle(area)
    const columns = Math.max(1, Math.min(BLOCK_COLUMNS, style.gridTemplateColumns.split(' ').filter(Boolean).length))
    const inner = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    return { columns, column: (inner - BLOCK_GAP * (columns - 1)) / columns, rect: block.getBoundingClientRect() }
  }

  const down = (edge: Edge) => (event: PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return
    const at = measure()
    if (at === undefined) return
    event.preventDefault()
    event.stopPropagation()
    resizing.current = true
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const x = event.clientX
    const y = event.clientY
    let last = snappedSize(edge, at.rect, { x: 0, y: 0 }, at)
    const move = (moved: globalThis.PointerEvent): void => {
      last = snappedSize(edge, at.rect, { x: moved.clientX - x, y: moved.clientY - y }, at)
      onSizing(last)
    }
    const up = (): void => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
      resizing.current = false
      onSized(last)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
    onSizing(last)
  }

  const key = (edge: Edge) => (event: KeyboardEvent<HTMLSpanElement>) => {
    const at = measure()
    if (at === undefined) return
    const stepped = steppedSize(edge, event.key, { width, height }, at.rect.height, at.columns)
    if (stepped === undefined) return
    event.preventDefault()
    event.stopPropagation()
    onSized(stepped)
  }

  const { wide, tall } = sizeWords(t, width, height)
  const line = 'bg-accent opacity-0 transition-opacity duration-[var(--micro)] group-hover/edge:opacity-100 group-focus-visible/edge:opacity-100'
  // **A focusable separator says its value** (WAI-ARIA, M54 F3): a width in
  // columns, a height in rows — none, as tall as it holds, is 0 and said so.
  const across = { 'aria-valuenow': width, 'aria-valuemin': 1, 'aria-valuemax': BLOCK_COLUMNS, 'aria-valuetext': wide }
  const along = { 'aria-valuenow': height ?? 0, 'aria-valuemin': 0, 'aria-valuemax': BLOCK_HEIGHT_MAX, 'aria-valuetext': tall }
  return (
    <>
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label={t('dashboards.size.width')}
        {...across}
        tabIndex={0}
        onPointerDown={down('right')}
        onKeyDown={key('right')}
        className="group/edge absolute top-0 -end-1 z-10 flex h-full w-2 cursor-ew-resize justify-center focus-visible:outline-none"
      >
        <span className={`h-full w-0.5 ${line}`} />
      </span>
      <span
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('dashboards.size.height')}
        {...along}
        tabIndex={0}
        onPointerDown={down('bottom')}
        onKeyDown={key('bottom')}
        className="group/edge absolute -bottom-1 start-0 z-10 flex h-2 w-full cursor-ns-resize items-center focus-visible:outline-none"
      >
        <span className={`h-0.5 w-full ${line}`} />
      </span>
      {/* The corner is both: its value is the width, its words say both, and
          on focus it draws the ring every other stop does. */}
      <span
        role="separator"
        aria-label={t('dashboards.size.both')}
        {...across}
        aria-valuetext={`${wide}, ${tall}`}
        tabIndex={0}
        onPointerDown={down('corner')}
        onKeyDown={key('corner')}
        title={t('dashboards.size.resize')}
        className="absolute -end-1.5 -bottom-1.5 z-20 flex size-4 cursor-nwse-resize items-end justify-end p-0.5 text-ink-secondary opacity-0 transition-opacity duration-[var(--micro)] group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <svg width="8" height="8" viewBox="0 0 8 8" stroke="currentColor" strokeWidth="1.2" aria-hidden>
          <path d="M7 1 1 7M7 4.5 4.5 7" />
        </svg>
      </span>
    </>
  )
}

function Block({
  db,
  block,
  dashboard,
  declarations,
  withFormat,
  day,
  fresh,
  dragging,
  over,
  locked,
  menu,
  onMenu,
  onClose,
  onOpen,
  onMove,
  onRemove,
  onTick,
  grid,
  onResize,
  drag,
}: {
  readonly db: Database
  readonly block: DashboardBlock
  readonly dashboard: string | undefined
  readonly declarations: readonly FormatDeclaration[]
  readonly withFormat: boolean
  readonly day: string
  readonly fresh: boolean
  readonly dragging: boolean
  readonly over: boolean
  readonly locked: boolean
  readonly menu: { readonly at: number; readonly count: number } | undefined
  readonly onMenu: () => void
  readonly onClose: () => void
  readonly onOpen: () => void
  readonly onMove: (by: number) => void
  readonly onRemove: () => void
  readonly onTick: Ticking
  readonly grid: RefObject<HTMLDivElement | null>
  readonly onResize: (size: BlockSize) => void
  readonly drag:
    | { readonly start: () => void; readonly over: () => void; readonly drop: () => void; readonly end: () => void }
    | undefined
}) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const more = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const dismiss = useDismiss(menu !== undefined, box, onClose)
  const opened = menu !== undefined
  useEffect(() => {
    if (opened) firstItem(list.current)
  }, [opened])
  const declaration = declarations.find((each) => each.name === block.format)
  // An input view's block is its form (M55 U4, D-535): a saved view, so no migration.
  const input = block.kind === 'saved' ? savedView(db, block.format, block.name) : undefined
  const form = input?.kind === INPUT_KIND ? input : undefined
  const gone = blockGone(db, block, declarations, t)
  const what = blockWhat(db, block, declarations, withFormat, t)
  const title = blockTitle(block)
  // While an edge is dragged, the size it snaps to; written when it is let go.
  const [sizing, setSizing] = useState<BlockSize | undefined>(undefined)
  const resizing = useRef(false)
  const width = sizing?.width ?? block.width ?? defaultBlockWidth(block)
  const height = sizing === undefined ? block.height : (sizing.height ?? block.height)
  const fill = height !== undefined
  return (
    <div
      ref={box}
      onKeyDown={dismiss}
      data-block={block.name}
      data-size={`${String(width)}x${height === undefined ? 'auto' : String(height)}`}
      draggable={drag !== undefined && sizing === undefined}
      // A column's width handle inside the block (M55 F1) is a resize too:
      // the press that starts on one never moves the block.
      onPointerDownCapture={(event) => {
        resizing.current = event.target instanceof Element && event.target.closest('[role="separator"]') !== null
      }}
      onDragStart={(event) => {
        // An edge being dragged resizes; it never moves the block.
        if (resizing.current) {
          event.preventDefault()
          return
        }
        if (drag === undefined) return
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', block.name)
        drag.start()
      }}
      onDragOver={(event) => {
        if (drag === undefined) return
        event.preventDefault()
        drag.over()
      }}
      onDrop={(event) => {
        if (drag === undefined) return
        event.preventDefault()
        drag.drop()
      }}
      onDragEnd={drag?.end}
      className={[
        'group relative flex min-w-0 flex-col border border-hairline bg-background',
        SPANS[width] ?? 'col-span-2',
        dragging ? 'opacity-40' : '',
        over ? DROP_HERE : '',
        fresh ? 'fc-pop-enter' : '',
      ].join(' ')}
      style={height === undefined ? undefined : { height: blockPixels(height) }}
    >
      <div className="flex min-h-11 items-start gap-2 pt-2 pe-2 pb-2 ps-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <button
            type="button"
            onClick={onOpen}
            disabled={gone !== undefined}
            title={t('dashboards.block.open', { title })}
            className="flex min-w-0 text-start text-body font-semibold decoration-hairline-strong underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:no-underline"
          >
            <Bidi className="min-w-0 truncate">{title}</Bidi>
          </button>
          {/* Which format it reads and how: a reader needs it (D-531), so ink-secondary. */}
          <span className="truncate text-caption text-ink-secondary" title={what}>
            {what}
          </span>
        </div>
        {!locked && (
          <span
            className={`flex transition-opacity duration-[var(--micro)] ${
              menu !== undefined ? 'opacity-100' : 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100'
            }`}
          >
            <span className="fc-icon-action cursor-grab" title={t('dashboards.block.dragMove')} aria-hidden>
              <Grip />
            </span>
            {/* *An icon is an action*: a square 28px target, a 16px icon (M54 F3). */}
            <button
              ref={more}
              type="button"
              aria-label={t('dashboards.block.moreOf', { title })}
              title={t('dashboards.block.more')}
              aria-haspopup="menu"
              aria-expanded={menu !== undefined}
              onClick={onMenu}
              className="fc-icon-action focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
            >
              <ActionGlyph name="more" size={16} />
            </button>
          </span>
        )}
      </div>
      <div className={`min-w-0 px-4 pb-3 ${fill ? (form !== undefined ? 'flex min-h-0 flex-1 flex-col' : 'min-h-0 flex-1 overflow-y-auto') : ''}`}>
        {gone !== undefined || declaration === undefined ? (
          <Nothing>{gone}</Nothing>
        ) : form !== undefined ? (
          <InputBlock
            db={db}
            declaration={declaration}
            declarations={declarations}
            view={form}
            dashboard={dashboard}
            day={day}
            // A pack's format is written only through the pack (D-269), here as on its screen.
            locked={locked || rowWriteRefusalOnScreen(Format.of(declaration)) !== undefined}
            fill={fill}
            width={width}
          />
        ) : block.kind === 'total' ? (
          <TotalBody db={db} block={block} declaration={declaration} declarations={declarations} day={day} />
        ) : block.kind === 'rollup' ? (
          <RollupBody
            db={db}
            declaration={declaration}
            declarations={declarations}
            name={block.name}
            height={height === undefined ? undefined : Math.max(CHART_MIN, blockPixels(height) - CHART_CHROME)}
          />
        ) : (
          <SavedBody
            db={db}
            declaration={declaration}
            declarations={declarations}
            name={block.name}
            dashboard={dashboard}
            day={day}
            locked={locked}
            onTick={onTick}
            onMore={onOpen}
            fill={fill}
            width={width}
          />
        )}
      </div>
      {!locked && (
        <Edges
          box={box}
          grid={grid}
          width={width}
          height={height}
          resizing={resizing}
          onSizing={setSizing}
          onSized={(size) => {
            setSizing(undefined)
            onResize(size)
          }}
        />
      )}
      {sizing !== undefined && (
        <span className="pointer-events-none absolute end-3 bottom-2 z-10 border border-hairline-strong bg-elevated px-2 py-0.5 text-caption text-ink-secondary tabular-nums">
          {sizeWords(t, width, height).wide} · {sizeWords(t, width, height).tall}
        </span>
      )}
      {menu !== undefined && (
        <div
          ref={list}
          role="menu"
          aria-label={t('dashboards.block.moreOf', { title })}
          onKeyDown={(event) => {
            // Escape closes it and gives the keyboard back to ⋯; Tab closes it and goes on.
            if (event.key === 'Escape') {
              event.stopPropagation()
              onClose()
              more.current?.focus()
              return
            }
            if (event.key === 'Tab') {
              onClose()
              return
            }
            menuKeys(event)
          }}
          className="fc-pop-enter absolute top-10 end-2 z-20 min-w-60 border border-hairline-strong bg-elevated py-1 shadow-pop"
        >
          <MenuItem onClick={onOpen} disabled={gone !== undefined}>
            {t('dashboards.block.openInFull')}
          </MenuItem>
          <Sep />
          <MenuItem onClick={() => onMove(-1)} disabled={menu.at === 0}>
            {t('dashboards.block.moveEarlier')}
          </MenuItem>
          <MenuItem onClick={() => onMove(1)} disabled={menu.at === menu.count - 1}>
            {t('dashboards.block.moveLater')}
          </MenuItem>
          <Sep />
          <MenuItem onClick={onRemove}>{t('dashboards.block.remove')}</MenuItem>
          <p className="mt-1 max-w-[300px] border-t border-hairline px-3 pt-2 pb-1 text-caption text-ink-secondary">
            {block.kind === 'total' ? (
              t('dashboards.block.totalGoes')
            ) : block.kind === 'saved' ? (
              t('dashboards.block.savedStays')
            ) : (
              // M53 F3: and where it is deleted, since it stays.
              <Phrase text={t('dashboards.block.chartStays')} parts={{ format: <Bidi>{declaration?.title ?? block.format}</Bidi> }} />
            )}
          </p>
        </div>
      )}
    </div>
  )
}

function MenuItem({
  children,
  onClick,
  disabled = false,
  check,
  aside,
}: {
  readonly children: ReactNode
  readonly onClick: () => void
  readonly disabled?: boolean
  readonly check?: ReactNode
  readonly aside?: string
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-start text-body enabled:hover:bg-accent-soft disabled:cursor-default disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <span className="inline-flex w-3.5 text-accent">{check}</span>
      <span className="min-w-0 truncate">{children}</span>
      {aside !== undefined && <span className="ms-auto ps-3 text-caption whitespace-nowrap text-ink-secondary">{aside}</span>}
    </button>
  )
}

function Sep() {
  return <div className="my-1 h-px bg-hairline" />
}

/** A popover's heading: a label a reader needs, so ink-secondary — a format's own, ink (D-531). */
function Heading({ children, strong = false }: { readonly children: ReactNode; readonly strong?: boolean }) {
  return <div className={`px-3 pt-2 pb-1 text-label uppercase ${strong ? 'text-ink' : 'text-ink-secondary'}`}>{children}</div>
}

function Nothing({ children }: { readonly children: ReactNode }) {
  return <p className="py-2 text-caption text-ink-secondary">{children}</p>
}

function Grip() {
  return (
    <svg width="12" height="14" viewBox="0 0 12 16" fill="currentColor" aria-hidden>
      <circle cx="4" cy="4" r="1.2" />
      <circle cx="8" cy="4" r="1.2" />
      <circle cx="4" cy="8" r="1.2" />
      <circle cx="8" cy="8" r="1.2" />
      <circle cx="4" cy="12" r="1.2" />
      <circle cx="8" cy="12" r="1.2" />
    </svg>
  )
}

/** A headline total: its figure, large, and what it is of. */
function TotalBody({
  db,
  block,
  declaration,
  declarations,
  day,
}: {
  readonly db: Database
  readonly block: DashboardBlock
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly day: string
}) {
  const t = useT()
  const read = headline(db, block, declarations, day, t)
  if (!read.ok) return <Nothing>{read.error}</Nothing>
  return (
    <>
      <Figure figure={read.value.figure} unit={read.value.unit} />
      <div className="text-caption text-ink-secondary">{ofText(declaration, read.value.of, t)}</div>
    </>
  )
}

/**
 * **The magnitude leads** (M54 F3): a figure's currency symbol and its
 * decimals are smaller and ink-secondary, its whole part on a step of the
 * ramp — `title` on the block, `secondary-number` in the preview. Money in two
 * currencies is two figures, each led by its own magnitude.
 */
function Figure({ figure, unit, small = false }: { readonly figure: string; readonly unit?: string | undefined; readonly small?: boolean }) {
  const quiet = `${small ? 'text-body' : 'text-heading'} font-normal text-ink-secondary`
  return (
    <div className={`${small ? 'text-secondary-number' : 'text-title'} font-medium tabular-nums`}>
      {figure.split(' + ').map((part, at) => {
        const parts = /^(-?)([^\d-]*)([\d,]+)(\.\d+)?(.*)$/.exec(part)
        return (
          <span key={at}>
            {at > 0 && <span className={quiet}> + </span>}
            {parts === null ? (
              part
            ) : (
              <>
                {parts[1]}
                {parts[2] !== '' && <span className={quiet}>{parts[2]}</span>}
                {parts[3]}
                {parts[4] !== undefined && <span className={quiet}>{parts[4]}</span>}
                {parts[5] !== '' && <span className={quiet}>{parts[5]}</span>}
              </>
            )}
          </span>
        )
      })}
      {unit !== undefined && unit !== '' && <span className={`ms-1 ${quiet}`}>{unit}</span>}
    </div>
  )
}

/** A rollup's chart, as its own tab draws it (U6), shorter. */
function RollupBody({
  db,
  declaration,
  declarations,
  name,
  height,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly name: string
  /** A block given a height draws its chart to it; one with none, as before. */
  readonly height: number | undefined
}) {
  const t = useT()
  const result = runRollup(db, declaration, name, declarations.map((each) => Format.of(each)), { today: toISODate(today()) })
  if (result === undefined) {
    return (
      <Nothing>
        <Phrase text={t('dashboards.body.noChart')} parts={{ format: <Bidi>{declaration.title}</Bidi>, name: <Bidi>{rollupWords(name)}</Bidi> }} />
      </Nothing>
    )
  }
  const chart = rollupChart(result.groups, {
    names: result.labels,
    by: result.rollup.by !== undefined,
    name: rollupWords(result.rollup.name),
    // A count in the format's own word: `1 unit`, `2 units` (M54 F3).
    count: result.rollup.kind === 'COUNT' ? { one: nounOf(declaration.title), many: pluralOf(declaration.title) } : undefined,
  })
  const drawable = chart.series.some((each) => each.points.some((one) => drawnValue(one, chart.axis) !== undefined))
  if (!drawable) return <Nothing>{t('dashboards.body.empty')}</Nothing>
  return (
    <Chart
      labels={chart.labels}
      ticks={chart.ticks}
      series={chart.series}
      axis={chart.axis}
      kind="bars"
      title={rollupSentence(result.rollup, declaration, t)}
      labelHeading={t('dashboards.rollup.month')}
      height={height ?? 150}
    />
  )
}

/** A saved view, compact in its kind — what its address holds, drawn small. */
function SavedBody({
  db,
  declaration,
  declarations,
  name,
  dashboard,
  day,
  locked,
  onTick,
  onMore,
  fill,
  width,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly name: string
  readonly dashboard: string | undefined
  readonly day: string
  readonly locked: boolean
  readonly onTick: Ticking
  readonly onMore: () => void
  /** Given a height: every row, scrolling inside past what fits. */
  readonly fill: boolean
  readonly width: number
}) {
  const t = useT()
  const view = savedView(db, declaration.name, name)
  if (view === undefined) {
    return (
      <Nothing>
        <Phrase text={t('dashboards.body.noView')} parts={{ format: <Bidi>{declaration.title}</Bidi>, name: <Bidi>{name}</Bidi> }} />
      </Nothing>
    )
  }
  const held = addressView(view.address)
  const read = filterQuery(db, declaration, held.filter, declarations, day)
  if (!read.ok) {
    return (
      <Nothing>
        {read.error.kind === 'NO_COLUMN' ? (
          <Phrase text={t('dashboards.body.noColumn')} parts={{ format: <Bidi>{declaration.title}</Bidi>, name: <Bidi>{read.error.name}</Bidi> }} />
        ) : (
          read.error.reason
        )}
      </Nothing>
    )
  }
  const query: RowQuery = {
    ...read.value,
    ...(held.order === undefined ? {} : { order: held.order.column, descending: held.order.descending }),
  }
  const more = (count: number): ReactNode =>
    count > 0 ? (
      <button
        type="button"
        onClick={onMore}
        className="text-caption text-accent hover:underline hover:underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        {t('dashboards.body.more', { count: String(count) })}
      </button>
    ) : null
  const nothing = (
    <Nothing>
      <Phrase text={t('dashboards.body.nothing')} parts={{ words: <Bidi>{savedWords(view, t)}</Bidi> }} />
    </Nothing>
  )
  const entry: Entry = (row) => dashboardEntry(declaration.name, row, view.address, dashboard)

  if (view.kind === 'list') return <ListBody db={db} declaration={declaration} declarations={declarations} query={query} day={day} locked={locked} onTick={onTick} entry={entry} more={more} nothing={nothing} fill={fill} />
  if (view.kind === 'table') return <TableBody db={db} declaration={declaration} declarations={declarations} view={view} query={query} entry={entry} more={more} nothing={nothing} fill={fill} width={width} locked={locked} />
  if (view.kind === 'board') return <BoardBody db={db} declaration={declaration} declarations={declarations} query={query} entry={entry} nothing={nothing} fill={fill} width={width} />
  // A roadmap and a ready list, compact, are the names they hold, in order.
  const label = labelColumn(declaration)
  const ready = view.kind === 'ready' ? readyData(db, declaration, declarations, query, day) : undefined
  const rows = ready !== undefined ? ready.ready.map((each) => each.row) : listRows(db, declaration, query)
  if (rows.length === 0) return nothing
  const shown = rows.slice(0, fill ? TALL : 5)
  const labels = linkLabels(db, shown, declaration, declarations)
  return (
    <>
      {shown.map((row) => (
        <Line key={row.id}>
          <span className="flex min-w-0 flex-1">
            <Bidi className="min-w-0 truncate">{(label === undefined ? '' : valueText(label, row, labels)) || row.id}</Bidi>
          </span>
        </Line>
      ))}
      {rows.length > shown.length && <Foot>{more(rows.length - shown.length)}</Foot>}
    </>
  )
}

/** Where a block's row opens: its entry, the block's address, and the way back (M53 F5). */
type Entry = (row: string) => ReturnType<typeof dashboardEntry>

/**
 * **A row's link to its entry** (M53 F5): reachable by Tab, opened by Enter,
 * the rest of its line beside it — a list's tick stays outside it. Never
 * dragged itself, so a drag from it moves the block, as it always has.
 */
function EntryLink({ to, children }: { readonly to: ReturnType<Entry>; readonly children: ReactNode }) {
  return (
    <Link
      to={to.to}
      state={to.state}
      draggable={false}
      className="group/entry flex min-w-0 flex-1 items-center gap-2.5 self-stretch focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      {children}
    </Link>
  )
}

/** A row's name, underlined while its link is under the pointer. */
const ENTRY_NAME = 'min-w-0 truncate decoration-hairline-strong underline-offset-4 group-hover/entry:underline'

function Line({ children, done = false }: { readonly children: ReactNode; readonly done?: boolean }) {
  return (
    <div className={`flex h-8 items-center gap-2 border-t border-hairline text-body ${done ? 'text-ink-secondary line-through' : ''}`}>
      {children}
    </div>
  )
}

function Foot({ children }: { readonly children: ReactNode }) {
  return <div className="flex items-center gap-3 border-t border-hairline pt-2 text-caption text-ink-secondary">{children}</div>
}

/** What a tick's circle says: *Mark done* on an open row, *Undo: back to open* on a ticked one (`tickSaid`). */
function tickSaying(t: Translate, done: Parameters<typeof tickSaid>[0], ticked: boolean): string {
  const said = tickSaid(done)
  return ticked ? t(said.undo.key, said.undo.parts) : t(said.mark.key, said.mark.parts)
}

/** A saved list: its first five open lines and *N more*, or two lines a group when it is grouped. */
function ListBody({
  db,
  declaration,
  declarations,
  query,
  day,
  locked,
  onTick,
  entry,
  more,
  nothing,
  fill,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly query: RowQuery
  readonly day: string
  readonly locked: boolean
  readonly onTick: Ticking
  readonly entry: Entry
  readonly more: (count: number) => ReactNode
  readonly nothing: ReactNode
  readonly fill: boolean
}) {
  const t = useT()
  const picture = listPicture(db, declaration, declarations, query, viewSettings(db, declaration.name, 'list'), day)
  const done = picture.shape.done
  const all = picture.groups.flatMap((group) => group.rows)
  if (all.length === 0) return <>{nothing}</>
  const line = (each: ListLine) => (
    <Line key={each.key} done={each.ticked}>
      {done !== undefined &&
        (locked || rowWriteRefusal(Format.of(declaration)) !== undefined ? (
          <span className={`inline-flex size-4 flex-none items-center justify-center border-[1.5px] ${each.ticked ? 'border-ink bg-ink text-background' : 'border-ink-secondary'}`} role="img" aria-label={t(each.ticked ? 'dashboards.body.done' : 'dashboards.body.notDone')}>
            {each.ticked && <ActionGlyph name="check" size={12} />}
          </span>
        ) : (
          <button
            type="button"
            role="checkbox"
            aria-checked={each.ticked}
            aria-label={`${tickSaying(t, done, each.ticked)}: ${each.title}`}
            title={tickSaying(t, done, each.ticked)}
            onClick={() => onTick(declaration, each.row, done.column, tickValue(done, !each.ticked, each.ticked ? undefined : each.value))}
            className={`inline-flex size-4 flex-none items-center justify-center border-[1.5px] hover:border-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              each.ticked ? 'border-ink bg-ink text-background' : 'border-ink-secondary'
            }`}
          >
            {each.ticked && <ActionGlyph name="check" size={12} />}
          </button>
        ))}
      <EntryLink to={entry(each.row.id)}>
        <span className="flex min-w-0 flex-1">
          <Bidi className={ENTRY_NAME}>{each.title}</Bidi>
        </span>
        <span className="text-caption whitespace-nowrap text-ink-secondary tabular-nums">
          {each.ticked
            ? ''
            : each.cells.flatMap((cell) => (cell.kind === 'date' ? [cell] : [])).map((cell) => (
                <span key={cell.column} className={cell.late ? 'text-negative' : ''}>
                  {cell.text}
                </span>
              ))}
        </span>
      </EntryLink>
    </Line>
  )
  if (picture.shape.group === undefined) {
    const open = all.filter((each) => !each.ticked)
    const ticked = all.length - open.length
    const shown = open.slice(0, fill ? TALL : 5)
    const rest = open.length - shown.length
    return (
      <>
        {shown.map(line)}
        {(rest > 0 || ticked > 0) && (
          <Foot>
            {more(rest)}
            {ticked > 0 && <span>{t('dashboards.body.doneCount', { count: ticked })}</span>}
          </Foot>
        )}
      </>
    )
  }
  let hidden = 0
  const groups = picture.groups.filter((group) => group.rows.length > 0)
  return (
    <>
      {groups.map((group) => {
        const ordered = [...group.rows.filter((each) => !each.ticked), ...group.rows.filter((each) => each.ticked)]
        const each = fill ? TALL : 2
        hidden += Math.max(0, ordered.length - each)
        return (
          <div key={group.key}>
            <div className="mt-2 flex h-6 items-center gap-2 text-label text-ink-secondary uppercase">
              <Bidi>{group.name}</Bidi>
              <span className="tabular-nums">{group.rows.length}</span>
            </div>
            {ordered.slice(0, each).map(line)}
          </div>
        )
      })}
      {hidden > 0 && <Foot>{more(hidden)}</Foot>}
    </>
  )
}

/**
 * A saved table: four rows of its name and two more columns — the ones it
 * chose, or the first two. **Its columns are the format's widths** (M55 F1,
 * D-558): the one width each column keeps, dragged here as on the format's
 * table and written to the same place, so a width set in either is the
 * other's. Wider than its block, it scrolls inside the block, never the page;
 * locked, it draws the widths with no handle.
 */
function TableBody({
  db,
  declaration,
  declarations,
  view,
  query,
  entry,
  more,
  nothing,
  fill,
  width,
  locked,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly view: SavedView
  readonly query: RowQuery
  readonly entry: Entry
  readonly more: (count: number) => ReactNode
  readonly nothing: ReactNode
  readonly fill: boolean
  readonly width: number
  readonly locked: boolean
}) {
  const mutate = useDocumentStore((state) => state.mutate)
  // Drawn live under a drag and written once, on release, as the table does.
  const [dragging, setDragging] = useState<{ column: string; width: number } | undefined>()
  const total = countRows(db, declaration, query)
  if (total === 0) return <>{nothing}</>
  const rows = listRows(db, declaration, { ...query, limit: fill ? TALL : 4 })
  const labels = linkLabels(db, rows, declaration, declarations)
  const label = labelColumn(declaration)
  const chosen = addressView(view.address).columns[declaration.name]
  const others = (chosen === undefined
    ? declaration.columns.filter((each) => each !== label)
    : chosen.flatMap((name) => declaration.columns.filter((each) => each.name === name && each !== label))
  ).slice(0, tableColumns(width))
  const columns = [...(label === undefined ? [] : [label]), ...others]
  const figure = (column: ColumnDeclaration): boolean => ['integer', 'real', 'decimal', 'money', 'percent', 'quantity'].includes(column.type)
  const widths = columnWidths(db, declaration.name)
  const widthOf = (column: ColumnDeclaration): number =>
    dragging?.column === column.name ? dragging.width : (widths.get(column.name) ?? defaultWidth(column))
  return (
    <>
      <div className="overflow-x-auto">
        <table className="table-fixed border-collapse text-body" style={{ width: columns.reduce((sum, column) => sum + widthOf(column), 0) }}>
          <colgroup>
            {columns.map((column) => (
              <col key={column.name} style={{ width: widthOf(column) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.name}
                  className={`relative border-b border-hairline py-1.5 pe-3 text-label text-ink-secondary uppercase ${figure(column) ? 'text-end' : 'text-start'}`}
                >
                  <span className="block truncate">{entryLabel(column)}</span>
                  {!locked && (
                    <ResizeHandle
                      column={column.name}
                      width={widthOf(column)}
                      onDrag={(width) => setDragging({ column: column.name, width })}
                      onDone={(width) => {
                        setDragging(undefined)
                        mutate((database) => setColumnWidth(database, declaration.name, column.name, width))
                      }}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const to = entry(row.id)
              // Every cell opens the entry; only the first is a stop for Tab, and the one read out.
              return (
                <tr key={row.id} className="group/entry hover:bg-surface">
                  {columns.map((column, at) => (
                    <td key={column.name} className={`border-b border-hairline p-0 ${figure(column) ? 'text-end tabular-nums' : ''}`}>
                      <Link
                        to={to.to}
                        state={to.state}
                        draggable={false}
                        tabIndex={at === 0 ? undefined : -1}
                        aria-hidden={at === 0 ? undefined : true}
                        className="block py-2 pe-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                      >
                        <Bidi className={at === 0 ? `block ${ENTRY_NAME}` : 'block truncate'}>{valueText(column, row, labels)}</Bidi>
                      </Link>
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {total > rows.length && <Foot>{more(total - rows.length)}</Foot>}
    </>
  )
}

/** A saved board: each lane's count and its first two cards. */
function BoardBody({
  db,
  declaration,
  declarations,
  query,
  entry,
  nothing,
  fill,
  width,
}: {
  readonly db: Database
  readonly declaration: FormatDeclaration
  readonly declarations: readonly FormatDeclaration[]
  readonly query: RowQuery
  readonly entry: Entry
  readonly nothing: ReactNode
  readonly fill: boolean
  readonly width: number
}) {
  const shape = boardOf(declaration.columns, boardSettings(db, declaration.name))
  const rows = listRows(db, declaration, query)
  if (shape === undefined || rows.length === 0) return <>{nothing}</>
  const labels = linkLabels(db, rows, declaration, declarations)
  const lanes = shape.lanes
  const nameOf = (row: StoredRow): string => (shape.name === undefined ? '' : valueText(shape.name, row, labels)) || row.id
  // A wider board puts its lanes side by side, as its own tab does.
  const across = width - 1
  return (
    <div className={across > 1 ? 'grid gap-x-4' : undefined} style={across > 1 ? { gridTemplateColumns: `repeat(${String(across)}, minmax(0, 1fr))` } : undefined}>
      {(lanes.values ?? []).map((member) => {
        const held = rows.filter((row) => row.cells[lanes.name] === member)
        if (held.length === 0) return null
        return (
          <div key={member}>
            <div className="mt-2 flex h-6 items-center gap-2 text-label text-ink-secondary uppercase">
              <Bidi>{member.replace(/_/g, ' ')}</Bidi>
              <span className="tabular-nums">{held.length}</span>
            </div>
            {held.slice(0, fill ? TALL : 2).map((row) => (
              <Line key={row.id}>
                <EntryLink to={entry(row.id)}>
                  <span className="flex min-w-0 flex-1">
                    <Bidi className={ENTRY_NAME}>{nameOf(row)}</Bidi>
                  </span>
                </EntryLink>
              </Line>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/** The headline total being made in place: of which format, what figure, where, and its name. */
interface Adding {
  readonly what: 'total'
  readonly format: string
  readonly sum: string | undefined
  readonly ticked: readonly number[]
  readonly name: string
  readonly refused?: string
}

/** What *Add a block* is making in place: a headline total, a view or a chart. */
type Making = Adding | ViewMaking | ChartMaking | InputMaking

/**
 * **Add a block**: the formats' saved views and rollups — a ticked one is on
 * this dashboard already — grouped by format on the document's, then what is
 * made in place: *New view* and *New chart* (M53 F2, D-525), each saved and
 * placed in one step, and *Headline total*.
 */
function AddMenu({
  db,
  formats,
  declarations,
  blocks,
  document,
  day,
  adding,
  onAdding,
  onAdd,
  onPlace,
  onClose,
  opener,
}: {
  readonly db: Database
  readonly formats: readonly FormatDeclaration[]
  readonly declarations: readonly FormatDeclaration[]
  readonly blocks: readonly DashboardBlock[]
  readonly document: boolean
  readonly day: string
  readonly adding: Making | undefined
  readonly onAdding: (next: Making | undefined) => void
  readonly onAdd: (block: DashboardBlock) => void
  readonly onPlace: Placing
  readonly onClose: () => void
  /** *Add a block*, which the keyboard goes back to when Escape closes the menu. */
  readonly opener: RefObject<HTMLButtonElement | null>
}) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const dismiss = useDismiss(true, box, onClose)
  const choosing = adding === undefined
  useEffect(() => {
    if (choosing) firstItem(box.current)
  }, [choosing])
  const dashboard = document ? undefined : formats[0]?.name
  const on = (format: string, name: string): boolean => blocks.some((each) => each.format === format && each.name === name)
  // An input view adds rows, so only a format a person writes here is offered one (D-269).
  const writable = formats.filter((each) => rowWriteRefusalOnScreen(Format.of(each)) === undefined)
  const offered = formats.map((each) => offeredOf(db, each)).filter((each) => !document || each.saved.length > 0 || each.rollups.length > 0)
  return (
    <div
      ref={box}
      role={choosing ? 'menu' : undefined}
      aria-label={choosing ? t('dashboards.addBlock') : undefined}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // A form inside lets Escape through to here: the menu closes, and the keyboard goes back to *Add a block*.
          dismiss(event)
          opener.current?.focus()
          return
        }
        if (choosing) menuKeys(event)
      }}
      className="fc-pop-enter absolute top-[calc(100%+4px)] start-0 z-20 min-w-[270px] border border-hairline-strong bg-elevated py-1 shadow-pop"
    >
      {adding?.what === 'total' ? (
        <HeadlineForm db={db} formats={formats} declarations={declarations} blocks={blocks} document={document} day={day} adding={adding} onAdding={onAdding} onAdd={onAdd} dashboard={dashboard} />
      ) : adding?.what === 'view' ? (
        <ViewForm db={db} formats={formats} declarations={declarations} blocks={blocks} document={document} dashboard={dashboard} day={day} making={adding} onMaking={onAdding} onPlace={onPlace} />
      ) : adding?.what === 'input' ? (
        <InputViewForm db={db} formats={writable} declarations={declarations} blocks={blocks} document={document} dashboard={dashboard} making={adding} onMaking={onAdding} onPlace={onPlace} />
      ) : adding?.what === 'chart' ? (
        <ChartForm db={db} formats={formats} declarations={declarations} blocks={blocks} document={document} dashboard={dashboard} making={adding} onMaking={onAdding} onPlace={onPlace} />
      ) : (
        <>
          {offered.map((each, at) => (
            <div key={each.format.name}>
              {at > 0 && <Sep />}
              {document && (
                <Heading strong>
                  <Bidi>{each.format.title}</Bidi>
                </Heading>
              )}
              {each.saved.length > 0 && <Heading>{t('dashboards.menu.savedViews')}</Heading>}
              {each.saved.map((view) => (
                <MenuItem
                  key={view.name}
                  disabled={on(each.format.name, view.name)}
                  check={on(each.format.name, view.name) ? <ActionGlyph name="check" size={12} /> : undefined}
                  aside={kindWord(t, view.kind)}
                  onClick={() => onAdd({ dashboard, format: each.format.name, kind: 'saved', name: view.name, address: '' })}
                >
                  <Bidi>{view.name}</Bidi>
                </MenuItem>
              ))}
              {each.rollups.length > 0 && <Heading>{t('dashboards.menu.rollups')}</Heading>}
              {each.rollups.map((name) => (
                <MenuItem
                  key={name}
                  disabled={on(each.format.name, name)}
                  check={on(each.format.name, name) ? <ActionGlyph name="check" size={12} /> : undefined}
                  aside={t('dashboards.menu.chart')}
                  onClick={() => onAdd({ dashboard, format: each.format.name, kind: 'rollup', name, address: '' })}
                >
                  <Bidi>{rollupWords(name)}</Bidi>
                </MenuItem>
              ))}
              {!document && each.saved.length === 0 && each.rollups.length === 0 && (
                <p className="px-3 py-1.5 text-caption text-ink-secondary">{t('dashboards.menu.none')}</p>
              )}
            </div>
          ))}
          {offered.length > 0 && <Sep />}
          <MenuItem
            check={<ActionGlyph name="plus" size={12} />}
            aside={t('dashboards.menu.newInputAside')}
            disabled={writable.length === 0}
            onClick={() => {
              const first = writable[0]
              if (first !== undefined) onAdding(newInput(db, first))
            }}
          >
            {t('dashboards.menu.newInput')}
          </MenuItem>
          <MenuItem
            check={<ActionGlyph name="plus" size={12} />}
            aside={t('dashboards.menu.newViewAside')}
            disabled={formats.length === 0}
            onClick={() => {
              const first = formats[0]
              if (first !== undefined) onAdding(newView(first))
            }}
          >
            {t('dashboards.menu.newView')}
          </MenuItem>
          <MenuItem
            check={<ActionGlyph name="plus" size={12} />}
            aside={t('dashboards.menu.newChartAside')}
            disabled={formats.length === 0}
            onClick={() => {
              const first = formats[0]
              if (first !== undefined) onAdding(newChart(first))
            }}
          >
            {t('dashboards.menu.newChart')}
          </MenuItem>
          <MenuItem
            check={<ActionGlyph name="plus" size={12} />}
            aside={t('dashboards.menu.totalAside')}
            disabled={formats.length === 0}
            onClick={() => {
              const first = formats[0]
              if (first !== undefined) onAdding({ what: 'total', format: first.name, sum: undefined, ticked: [], name: '' })
            }}
          >
            {t('dashboards.menu.total')}
          </MenuItem>
        </>
      )}
    </div>
  )
}

function HeadlineForm({
  db,
  formats,
  declarations,
  blocks,
  document,
  day,
  adding,
  onAdding,
  onAdd,
  dashboard,
}: {
  readonly db: Database
  readonly formats: readonly FormatDeclaration[]
  readonly declarations: readonly FormatDeclaration[]
  readonly blocks: readonly DashboardBlock[]
  readonly document: boolean
  readonly day: string
  readonly adding: Adding
  readonly onAdding: (next: Adding | undefined) => void
  readonly onAdd: (block: DashboardBlock) => void
  readonly dashboard: string | undefined
}) {
  const t = useT()
  const declaration = formats.find((each) => each.name === adding.format) ?? formats[0]
  if (declaration === undefined) return null
  const conditions: readonly Condition[] = conditionsOf(db, declaration)
  const sums = summableColumns(declaration)
  const ticked = adding.ticked.flatMap((at) => (conditions[at] === undefined ? [] : [conditions[at]]))
  const address = conditionsAddress(ticked)
  const block: DashboardBlock = {
    dashboard,
    format: declaration.name,
    kind: 'total',
    name: adding.name.trim(),
    ...(adding.sum === undefined ? {} : { sum: adding.sum }),
    address,
  }
  const preview = headline(db, block, declarations, day, t)
  const submit = (): void => {
    const name = adding.name.trim()
    const refusal = totalNameRefusal(name)
    if (refusal !== undefined) return onAdding({ ...adding, refused: refusal })
    if (blocks.some((each) => each.format === declaration.name && each.name === name)) {
      return onAdding({ ...adding, refused: t('dashboards.make.taken', { name }) })
    }
    onAdd(block)
  }
  const radio = 'flex h-6 items-center gap-2 text-body'
  return (
    <>
      <Heading>{t('dashboards.menu.total')}</Heading>
      <div className="flex w-[340px] flex-col gap-2 px-3 pt-1 pb-3">
        {document && formats.length > 1 && (
          <div className="flex flex-col gap-1">
            <span className="text-label">{t('dashboards.make.of')}</span>
            <div className="flex flex-wrap items-center gap-x-3">
              {formats.map((each) => (
                <label key={each.name} className={radio}>
                  <input
                    type="radio"
                    name="headline-format"
                    className="accent-ink"
                    checked={each.name === declaration.name}
                    onChange={() => onAdding({ what: 'total', format: each.name, sum: undefined, ticked: [], name: adding.name })}
                  />
                  <Bidi>{each.title}</Bidi>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-label">{t('dashboards.make.figure')}</span>
          <label className={radio}>
            <input type="radio" name="headline-figure" className="accent-ink" checked={adding.sum === undefined} onChange={() => onAdding({ ...adding, sum: undefined })} />
            {t('dashboards.make.countRows')}
          </label>
          {sums.map((column) => (
            <label key={column.name} className={radio}>
              <input
                type="radio"
                name="headline-figure"
                className="accent-ink"
                checked={adding.sum === column.name}
                onChange={() => onAdding({ ...adding, sum: column.name })}
              />
              <Phrase text={t('dashboards.make.sumOf')} parts={{ column: <Bidi>{entryLabel(column)}</Bidi> }} />
            </label>
          ))}
        </div>
        {conditions.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-label">{t('dashboards.make.where')}</span>
            {conditions.map((condition, at) => (
              <label key={condition.words} className={radio}>
                <input
                  type="checkbox"
                  className="accent-ink"
                  checked={adding.ticked.includes(at)}
                  onChange={(event) =>
                    onAdding({
                      ...adding,
                      ticked: event.target.checked ? [...adding.ticked, at] : adding.ticked.filter((each) => each !== at),
                    })
                  }
                />
                <Bidi>{condition.words}</Bidi>
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-label">{t('dashboards.make.name')}</span>
          <input
            type="text"
            aria-label={t('dashboards.make.name')}
            autoFocus
            value={adding.name}
            placeholder={t('dashboards.make.totalPlaceholder')}
            onChange={(event) => {
              const { refused: _gone, ...rest } = adding
              onAdding({ ...rest, name: event.target.value })
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
            className="h-7 w-full border border-hairline-strong bg-background px-2 text-body outline-none focus:border-accent"
          />
        </div>
        <div className="flex items-baseline gap-2 bg-surface px-2 py-2">
          {preview.ok ? (
            <>
              <Figure figure={preview.value.figure} unit={preview.value.unit} small />
              <span className="text-caption text-ink-secondary">
                {ticked.length > 0 ? (
                  <Bidi>{ticked.map((each) => each.words).join(', ')}</Bidi>
                ) : (
                  <Phrase text={t('dashboards.make.every')} parts={{ format: <Bidi>{declaration.title.toLowerCase()}</Bidi> }} />
                )}
              </span>
            </>
          ) : (
            <span className="text-caption text-negative">{preview.error}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" icon="plus" onClick={submit}>
            {t('dashboards.make.add')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => onAdding(undefined)}>
            {t('dashboards.make.cancel')}
          </Button>
          {adding.refused !== undefined && (
            <span role="alert" className="text-caption text-negative">
              {adding.refused}
            </span>
          )}
        </div>
      </div>
    </>
  )
}
