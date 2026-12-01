import { useRef } from 'react'

/** A key that changed: how many times it has, and what it said before the last. */
export interface Change {
  readonly times: number
  readonly was: string
}

/**
 * Which keyed things changed since the last render (D-306). Nothing changes on
 * the first render, and a key seen for the first time is no change (D-167):
 * only a key whose signature differs from last render's counts.
 *
 * Keys are what a row is called, never its id: a text document renews ids on
 * every write (D-247). `times` is what a caller alternates two keyframe names on
 * (`-a`/`-b`), so a second change replays; the answer is kept between renders so
 * an unrelated re-render never cuts an animation off.
 */
export function useChanges(entries: readonly (readonly [string, string])[]): ReadonlyMap<string, Change> {
  const seen = useRef<ReadonlyMap<string, string> | undefined>(undefined)
  const changes = useRef<ReadonlyMap<string, Change>>(EMPTY)
  changes.current = changesSince(seen.current, entries, changes.current)
  seen.current = new Map(entries)
  return changes.current
}

/** The decision, with no hook around it so it can be tested without a DOM. */
export function changesSince(
  previous: ReadonlyMap<string, string> | undefined,
  entries: readonly (readonly [string, string])[],
  before: ReadonlyMap<string, Change>,
): ReadonlyMap<string, Change> {
  if (previous === undefined) return before
  let next: Map<string, Change> | undefined
  for (const [key, signature] of entries) {
    const was = previous.get(key)
    if (was === undefined || was === signature) continue
    next ??= new Map(before)
    next.set(key, { times: (before.get(key)?.times ?? 0) + 1, was })
  }
  return next ?? before
}

/** `fc-x-a` or `fc-x-b` for a change, alternating so a second one replays. */
export function changeClass(base: string, change: Change | undefined): string {
  if (change === undefined) return ''
  return `${base}-${change.times % 2 === 1 ? 'a' : 'b'}`
}

const EMPTY: ReadonlyMap<string, Change> = new Map()
