import { Fragment, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useLocation, useNavigate, useOutlet, useOutletContext, useResolvedPath } from 'react-router-dom'

import { useT } from '@/i18n/current.ts'
import { PanelEdge } from '@/ui/components/PanelEdge.tsx'
import { historyIndex } from '@/ui/HistoryArrows.tsx'
import { EASING, MOTION_MS, motionOn } from '@/ui/motion/motion.ts'
import { LAYOUT_MOTION } from '@/ui/motion/settle.ts'
import { useWindowTaken } from '@/ui/hooks/useFullWindow.ts'
import { panelWidthStyle, usePanelWidth, type PanelBounds } from '@/ui/hooks/usePanelWidth.ts'

/**
 * A list, and the thing it names, in one window (D-130). The detail is a child
 * route, so the list stays mounted beside it and a bookmark opens the detail in
 * its list (D-031); with no child route the list has the whole width.
 *
 * While a `FlowFrame` is mounted the pane takes the whole window (D-163) and the
 * list is unmounted, not hidden, so it stops re-reading the document. The pane
 * keeps its place in the tree either way: returned at another position, React
 * would remount it and lose the flow's half-typed state, which would release the
 * claim, bring the list back and remount again — a loop that looks like a flicker.
 */
/**
 * The lists that open a pane beside them, by path — what `App.tsx`'s routes nest
 * a detail under with `ListDetail`. A route added there is added here, or opening
 * its pane remounts the whole screen.
 */
const LISTS = ['/wealth/funds', '/wealth/goals', '/wealth/debts'] as const

/**
 * **The screen an address is on**: a list's own path for its detail
 * (`/wealth/funds/3` is the funds screen with its pane open), and the address
 * itself for everything else. The routed views are keyed by it, so opening or
 * closing a pane is the pane arriving or going — never the screen remounting
 * and fading in again under the reader.
 */
export function screenOf(pathname: string): string {
  // **An entry is a pane beside its format's list**: paging from one
  // entry to the next is the entry arriving, never the list remounting under
  // the reader with its scroll and its search box's focus lost.
  const entry = /^(\/formats\/[^/]+\/entry)\/[^/]+$/.exec(pathname)
  if (entry?.[1] !== undefined) return entry[1]
  return LISTS.find((list) => pathname.startsWith(`${list}/`)) ?? pathname
}

/**
 * The history entry a list was last showing on, by the list's path. Outside the
 * component, so a list mounted afresh — a tab switched away and back — still
 * knows it.
 */
let listEntry: { readonly path: string; readonly at: number } | undefined

export function ListDetail({ children, overlay = false }: { children: ReactNode; overlay?: boolean }) {
  const taken = useWindowTaken()
  const navigate = useNavigate()
  const location = useLocation()

  /**
   * Putting the pane away steps back to the list's own entry, so Back pressed to
   * leave the screen does not reopen the pane; a pane opened with no list entry
   * behind it (a link from Home) is replaced by the list. The list's entry is the
   * earliest since the window came to it — the goal drawer's Edit swaps entries
   * without making a new one. (`useNavigationType` cannot tell: inside the app's
   * `<Routes>`, handed a location, every change reads as a pop.)
   */
  const t = useT()
  const list = useResolvedPath('.').pathname
  const close = (): void => {
    const here = historyIndex()
    if (listEntry?.path === list && here !== undefined && here > listEntry.at) navigate(listEntry.at - here)
    else navigate('.', { replace: true })
  }
  const detail = useOutlet({ closePane: close } satisfies Pane)
  const showing = detail !== null

  /**
   * **The pane makes its room**: beside the list, opening, its width
   * grows from nothing and the list narrows as it does rather than at once —
   * motion (2), the layout reshaping. Closing is `closing.ts`'s (`data-motion-close`):
   * the pane fades out of its room while the list takes the width back. The
   * drawer over the list pops in and fades out (`fc-pop-enter`), and a flow that
   * has the whole window does neither.
   */
  const pane = useRef<HTMLElement>(null)
  const beside = !overlay && !taken
  // **The pane's width is the reader's** (D-644): its inner edge drags,
  // and the width is kept for every list's pane across restarts.
  const width = usePanelWidth('pane')
  const was = useRef(showing)
  useLayoutEffect(() => {
    // Opened here, not arrived with: a screen opened on a fund fades in whole.
    const opened = showing && !was.current
    was.current = showing
    const element = pane.current
    if (!opened || !beside || element === null || !motionOn()) return
    const width = element.offsetWidth
    const opening = element.animate(
      [
        { width: '0px', minWidth: '0px', opacity: 0 },
        { width: `${String(width)}px`, minWidth: `${String(width)}px`, opacity: 1 },
      ],
      { duration: MOTION_MS, easing: EASING, id: LAYOUT_MOTION },
    )
    return () => opening.cancel()
    // Only when the pane appears: switching from one fund to the next keeps it.
  }, [showing])
  useEffect(() => {
    const at = historyIndex()
    if (showing || at === undefined) return
    if (listEntry?.path === list && listEntry.at < at) return
    listEntry = { path: list, at }
  }, [showing, list, location.key])
  // Forgotten once the window has left this list for somewhere else.
  useEffect(
    () => () => {
      if (!window.location.hash.startsWith(`#${list}`)) listEntry = undefined
    },
    [list],
  )

  // An overlay is dismissed with Escape, as the mockup's drawer is.
  const open = overlay && showing
  useEffect(() => {
    if (!open) return
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  return (
    <div className="relative flex h-full min-w-0">
      {!taken && <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>}

      {open && !taken && (
        // A scrim under the drawer, so what is behind it reads as behind (the drawer was
        // see-through, `bg-bg` being no token at all). A click on it puts the drawer away.
        <div
          aria-hidden
          data-motion-close
          onClick={close}
          className="absolute inset-0 z-[14] bg-[rgb(0_0_0/0.32)]"
        />
      )}
      {detail !== null && (
        <aside
          ref={pane}
          data-motion-close={beside ? '' : undefined}
          // Wide enough for a figure row and a table of readings, capped as a
          // share so it can never crush the list it belongs to — however wide
          // the reader drags it (D-644), the list keeps 45% of the room. And the
          // whole window, with no rule down its side, while a flow has it.
          className={
            taken
              ? 'flex min-h-0 min-w-0 flex-1 flex-col'
              : overlay
                ? // Over the list rather than beside it: the list keeps its whole width, which a table of
                  // seven columns needs, and the drawer is something you look at and put away.
                  'fc-pop-enter absolute top-0 end-0 bottom-0 z-[15] flex min-h-0 w-[var(--fc-panel-width,30rem)] max-w-[min(100%,max(30rem,60%))] min-w-[min(20rem,100%)] flex-col border-s border-hairline-strong bg-background shadow-pop'
                : 'fc-view-enter relative flex min-h-0 w-[var(--fc-panel-width,30rem)] max-w-[55%] min-w-[20rem] shrink-0 flex-col border-s border-hairline'
          }
          style={taken ? undefined : panelWidthStyle(width)}
          aria-label={overlay ? t('wealth.pane.details') : undefined}
        >
          {!taken && <PanelEdge kind="pane" panel={pane} fallback={paneWidth()} bounds={overlay ? overlayBounds : besideBounds} />}
          {/* Keyed by its address: another fund is another detail, arriving with
              its own fade and none of the last one's half-typed state — which is
              what remounting the whole screen used to give it for free. */}
          <Fragment key={location.pathname}>{detail}</Fragment>
        </aside>
      )}
    </div>
  )
}

interface Pane {
  readonly closePane: () => void
}

/** The pane's way out, for a detail drawn inside `ListDetail` — see `close` there. */
export function useClosePane(): () => void {
  return useOutletContext<Pane>().closePane
}

/**
 * The detail pane's way out, the same in all three details: the list is beside
 * the pane, so the control only shuts it. It steps back to the list's entry
 * rather than adding one, so the browser's own Back leaves the screen afterwards.
 */
export function ClosePane() {
  const close = useClosePane()
  const t = useT()
  return (
    <button
      type="button"
      onClick={close}
      title={t('wealth.pane.closeTitle')}
      className="ms-auto shrink-0 rounded px-2 py-0.5 text-caption text-ink-secondary transition-colors duration-[var(--duration-micro)] hover:bg-surface hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {t('wealth.pane.close')}
    </button>
  )
}

/** `n` rem in CSS pixels: the pane's classes are in rem, and the root's size is the reader's. */
const rem = (n: number): number => n * (typeof document === 'undefined' ? 16 : Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)

/** The pane's width before anything is dragged: 30rem, as its classes say. */
const paneWidth = (): number => rem(30)

/** What the pane is a share of: the list and the pane together. */
const roomOf = (pane: HTMLElement | null): number => pane?.parentElement?.clientWidth ?? (typeof window === 'undefined' ? rem(60) : window.innerWidth)

/**
 * **Beside the list** (D-644): 20rem at the narrowest, and 55% of the room at
 * the widest, so the list it belongs to always keeps 45% — its seven columns
 * still read. Its default stays 30rem; before the drag the cap was 45%, which
 * at a 1280px window left little room to widen.
 */
function besideBounds(pane: HTMLElement | null): PanelBounds {
  const floor = rem(20)
  return { min: floor, max: Math.max(floor, Math.floor(roomOf(pane) * 0.55)) }
}

/** **Over the list** (the goals' drawer): up to 60% of the list, or its 30rem where the list is narrower than that allows. */
function overlayBounds(pane: HTMLElement | null): PanelBounds {
  const room = roomOf(pane)
  return { min: Math.min(rem(20), room), max: Math.min(room, Math.max(paneWidth(), Math.floor(room * 0.6))) }
}
