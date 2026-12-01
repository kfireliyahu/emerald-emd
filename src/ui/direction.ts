/**
 * Which way the page reads, for what CSS cannot mirror (D-586): a key. ← and →
 * name sides of the keyboard, not the reading order, so under `dir="rtl"` a
 * pager, a board's lanes or a radio group must step the way their buttons are drawn.
 */

/** True while the page is drawn right to left. Asked at the moment, never cached. */
export function pageIsRtl(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
}

/**
 * ← or → as a step along the reading order: +1 toward what comes after (the
 * next month, the next lane), -1 toward what came before, 0 for any other key.
 * In Hebrew the next thing is drawn on the left, so ← is +1.
 */
export function arrowStep(key: string): -1 | 0 | 1 {
  const physical = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0
  if (physical === 0) return 0
  return pageIsRtl() ? (physical === 1 ? -1 : 1) : physical
}

/**
 * **Where a menu opened from a control starts** (D-590): under the
 * control's start edge — its left in English, its right in Hebrew — so a menu
 * grows the way the page reads. `ContextMenu` and the pickers take this point
 * as their own start edge.
 */
export function startEdge(box: { readonly left: number; readonly right: number; readonly bottom: number }): { x: number; y: number } {
  return { x: pageIsRtl() ? box.right : box.left, y: box.bottom }
}
