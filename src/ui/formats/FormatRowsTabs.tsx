import { Fragment } from 'react'
import { useNavigate } from 'react-router-dom'
import { type FormatDeclaration } from '@/domain/format/declaration.ts'
import { INPUT_KIND } from '@/domain/format/inputView.ts'
import { useT } from '@/i18n/current.ts'
import { Bidi } from '@/ui/Bidi.tsx'
import { rollupWords } from '@/ui/formats/dashboard.ts'
import { FormatPlus } from '@/ui/formats/FormatPlus.tsx'
import { newChart, newView, type ChartMaking, type ViewMaking } from '@/ui/formats/MakeBlock.tsx'
import { SavedTab, TAB_LABEL, TAB_OFF, TAB_ON } from '@/ui/formats/SavedTab.tsx'
import { type SavedView } from '@/domain/format/view/saved.ts'
import {
  boardPath,
  dashboardPath,
  formatPath,
  inputPath,
  listPath,
  readyPath,
  roadmapPath,
  savedViewPath,
} from '@/ui/nav.ts'

/**
 * **The format's one tab strip** (M53 U4, U1's mockup (a)): Table, Board and
 * List, then the views a format has only when it has them, then its rollups —
 * what the View menu held. A view of its own is a route, so it can be
 * bookmarked; a rollup is a choice on the table's. **A saved view is one of its
 * tabs** (M54 F2): marked current while the address is the one it saved, and
 * then no other tab is. Moved out of screens/FormatRows.tsx (M67 U18).
 */
export function FormatRowsTabs({
  declaration,
  address,
  board,
  list,
  dashboard,
  shownRollup,
  savedHere,
  saved,
  hasBoard,
  hasRoadmap,
  hasReady,
  readOnly,
  locked,
  onView,
  onMaking,
}: {
  readonly declaration: FormatDeclaration
  /** The address's filter and order, carried to every view. */
  readonly address: string
  readonly board: boolean
  readonly list: boolean
  readonly dashboard: boolean
  /** The rollup the table shows, by name. */
  readonly shownRollup: string | undefined
  /** The saved view the address is, by name. */
  readonly savedHere: string | undefined
  readonly saved: readonly SavedView[]
  readonly hasBoard: boolean
  readonly hasRoadmap: boolean
  readonly hasReady: boolean
  /** Drawn where nothing is written: no +. */
  readonly readOnly: boolean
  /** No row of it can be written here: no input view from the +. */
  readonly locked: boolean
  /** The table's rows, or one of its rollups by name. */
  readonly onView: (view: string | undefined) => void
  readonly onMaking: (making: ViewMaking | ChartMaking) => void
}) {
  const t = useT()
  const navigate = useNavigate()
  return (
    <nav aria-label={t('formats.rows.views')} className="flex h-8 shrink-0 items-stretch gap-4 overflow-x-auto border-b border-hairline px-6">
      {[
        {
          label: t('formats.rows.tabs.table'),
          on: !board && !list && !dashboard && shownRollup === undefined && savedHere === undefined,
          go: () => {
            onView(undefined)
            if (board || list || dashboard) navigate(formatPath(declaration.name) + address)
          },
        },
        ...(hasBoard ? [{ label: t('formats.rows.tabs.board'), on: board && savedHere === undefined, go: () => navigate(boardPath(declaration.name) + address) }] : []),
        { label: t('formats.rows.tabs.list'), on: list && savedHere === undefined, go: () => navigate(listPath(declaration.name) + address) },
        ...(hasRoadmap ? [{ label: t('formats.rows.tabs.roadmap'), on: false, go: () => navigate(roadmapPath(declaration.name) + address) }] : []),
        ...(hasReady ? [{ label: t('formats.rows.tabs.ready'), on: false, go: () => navigate(readyPath(declaration.name) + address) }] : []),
        // An input view adds rows rather than showing them: the rail's, never a tab (D-535).
        ...saved
          .filter((each) => each.kind !== INPUT_KIND)
          .map((each) => ({ label: each.name, on: savedHere === each.name, go: () => undefined, saved: each })),
        ...(declaration.rollups ?? []).map((each) => ({
          label: rollupWords(each.name),
          on: shownRollup === each.name,
          // **One click** (M54 F2): from another view the rollup rides the
          // navigation, where setting it first was lost to the new route.
          go: () => {
            if (board || list || dashboard) navigate(formatPath(declaration.name) + address, { state: { rollup: each.name } })
            else onView(each.name)
          },
        })),
        // **Its dashboard, last** (M53 U7, D-521): the format still opens on Table.
        // **The format's +** (M55 U3, D-535): one place to make its views, before Dashboard's hairline.
        ...(!readOnly ? [{ label: t('formats.rows.tabs.new'), on: false, go: () => undefined, plus: true }] : []),
        { label: t('formats.rows.tabs.dashboard'), on: dashboard, go: () => navigate(dashboardPath(declaration.name)), apart: true },
      ].map((tab) => (
        <Fragment key={`${'apart' in tab ? 'apart ' : 'saved' in tab ? 'saved ' : ''}${tab.label}`}>
          {'apart' in tab && <span aria-hidden className="my-2 w-px shrink-0 bg-hairline" />}
          {'plus' in tab ? (
            <FormatPlus
              input={!locked}
              onPick={(pick) => {
                if (pick === 'input') navigate(inputPath(declaration.name, undefined) + address)
                else onMaking(pick === 'view' ? newView(declaration) : newChart(declaration))
              }}
            />
          ) : 'saved' in tab && tab.saved !== undefined ? (
            <SavedTab
              view={tab.saved}
              on={tab.on}
              onGo={() => navigate(savedViewPath(declaration.name, tab.saved.kind, tab.saved.address, tab.saved.name))}
            />
          ) : (
            <button
              type="button"
              aria-current={tab.on ? 'page' : undefined}
              onClick={tab.on ? undefined : tab.go}
              className={`${TAB_LABEL} ${tab.on ? TAB_ON : TAB_OFF}`}
            >
              <Bidi>{tab.label}</Bidi>
            </button>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
