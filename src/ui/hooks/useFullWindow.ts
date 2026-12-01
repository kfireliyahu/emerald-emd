import { useEffect, useSyncExternalStore } from 'react'
import { createStore } from '@/state/store.ts'

/**
 * Whether something has taken the whole window — outside the tabs
 * (docs/packs/ledger/06). A flow claims the window while it is mounted; the
 * sidebar, the tab strip and the list-and-detail layout read the claim and get
 * out of the way.
 *
 * A counter, not a boolean: two claims overlap for a frame when one flow hands
 * over to the next, and a boolean cleared by whichever left second would drop
 * the window back into the list. Not persisted: a reload has nothing on screen.
 */

const claims = createStore(0)

function snapshot(): boolean {
  return claims.get() > 0
}

/** True while any flow has the window. Read by the shell, never by a flow. */
export function useWindowTaken(): boolean {
  return useSyncExternalStore(claims.subscribe, snapshot, snapshot)
}

/** The same answer, outside React — which is what makes the store testable. */
export function isWindowTaken(): boolean {
  return snapshot()
}

/**
 * Claim the window, and hand back the release.
 *
 * Separated from the hook so the counting and the deferred release can be
 * tested as what they are: two rules about a number, both of which are wrong in
 * ways that look like a flicker rather than like a failure.
 */
export function claimWindow(): () => void {
  claims.set(claims.get() + 1)

  let released = false
  return () => {
    if (released) return
    released = true
    // The decrement itself is a microtask late, not just the notification: one
    // flow hands over to the next in a single commit, and React runs every
    // cleanup before any setup. `useSyncExternalStore` reads `getSnapshot` on
    // every render, so a synchronous count would show a free window in between.
    queueMicrotask(() => claims.set(claims.get() - 1))
  }
}

/**
 * Claim the window for as long as this component is mounted.
 *
 * `FlowFrame` is the only caller and that is deliberate — a claim without the
 * frame is a screen that hides the nav and offers no way back, which is the
 * one shape this must never produce.
 */
export function useClaimWindow(): void {
  useEffect(claimWindow, [])
}
