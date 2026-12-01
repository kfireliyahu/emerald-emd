import { useEffect, useReducer, useRef } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'

import { useT } from '@/i18n/current.ts'
import { ActionGlyph } from '@/ui/components/ActionGlyph.tsx'

/**
 * Where this entry sits in the window's history. React Router writes
 * `idx` into `history.state` on every entry it makes, counting from the entry
 * the app opened on; an entry it did not make has none — until `HistoryArrows`
 * counts it.
 */
export function historyIndex(): number | undefined {
  const state: unknown = window.history.state
  const idx = typeof state === 'object' && state !== null ? (state as { idx?: unknown }).idx : undefined
  return typeof idx === 'number' ? idx : undefined
}

/**
 * An entry the router did not make — a plain `#/` link, a typed address — has
 * no index, so it is written as one past the entry before it. When it lands
 * where that entry is (`#/` redirected back to the dashboard) it is stepped
 * back over, so Back does not walk to the same screen.
 */
function countEntry(before: { readonly at: number; readonly address: string } | undefined, address: string): 'counted' | 'stepped back' | 'known' {
  if (historyIndex() !== undefined) return 'known'
  if (before !== undefined && before.address === address) {
    window.history.back()
    return 'stepped back'
  }
  const state: unknown = window.history.state
  const kept = typeof state === 'object' && state !== null ? state : {}
  window.history.replaceState({ ...kept, idx: (before?.at ?? -1) + 1 }, '')
  return 'counted'
}

/**
 * Back and forward, by the document's name — where the mouse's side buttons
 * go. The History API does not tell a page what is ahead, so it is counted
 * here: a push drops everything ahead, a step back leaves it.
 */
export function HistoryArrows() {
  const t = useT()
  const navigate = useNavigate()
  const type = useNavigationType()
  const location = useLocation() // drawn again on every move, which is when the index changes
  const before = useRef<{ at: number; address: string } | undefined>(undefined)
  const [, recount] = useReducer((count: number) => count + 1, 0)
  // Once the address has settled: a redirect replaces the entry in the same
  // pass, and an entry is counted where it lands — the window's address then,
  // which the router may not have drawn yet — not on its way there.
  useEffect(() => {
    const settled = window.setTimeout(() => {
      const address = window.location.hash.replace(/^#/, '') || '/'
      const counted = countEntry(before.current, address)
      const at = historyIndex()
      if (at !== undefined) before.current = { at, address }
      if (counted === 'counted') recount()
    }, 0)
    return () => window.clearTimeout(settled)
    // The location itself, not its key: every entry the router did not make has the key `default`.
  }, [location])

  const at = historyIndex()
  const furthest = useRef(at ?? 0)
  if (at !== undefined) furthest.current = type === 'PUSH' ? at : Math.max(furthest.current, at)

  return (
    <div className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label={t('chrome.rail.back')}
        title={t('chrome.rail.back')}
        className="fc-icon-action"
        disabled={at === undefined || at === 0}
        onClick={() => navigate(-1)}
      >
        <ActionGlyph name="left" />
      </button>
      <button
        type="button"
        aria-label={t('chrome.rail.forward')}
        title={t('chrome.rail.forward')}
        className="fc-icon-action"
        disabled={at === undefined || at >= furthest.current}
        onClick={() => navigate(1)}
      >
        <ActionGlyph name="right" />
      </button>
    </div>
  )
}
