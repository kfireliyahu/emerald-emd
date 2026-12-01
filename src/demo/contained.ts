import { bringIntoView } from './tour/runner.ts'

/**
 * **The app inside a frame never moves the page around it.** A browser answers
 * `focus()` and `scrollIntoView()` by scrolling every ancestor, the embedding
 * page included, so a tour would drag the page to itself while the visitor
 * reads elsewhere. Only when embedded, both are bounded to the app's document:
 * focus never scrolls, and the element's own scroller is scrolled by hand.
 */
export function containScrolling(win: Window & typeof globalThis): void {
  if (win.parent === win) return
  const focus = win.HTMLElement.prototype.focus
  win.HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions): void {
    focus.call(this, { ...options, preventScroll: true })
    if (options?.preventScroll !== true) bringIntoView(this)
  }
  win.Element.prototype.scrollIntoView = function (this: Element): void {
    if (this instanceof win.HTMLElement) bringIntoView(this)
  }
}
