import type { TourSnapshot } from './player.ts'

/**
 * **What the frame tells the page it is embedded in** (D-418), and nothing
 * else: the step on screen, a take-over, and a Reset. `step` counts from 1 as
 * the strip does (`2 / 5`); a Reset says 1. Posted to `'*'`: with
 * `referrerpolicy=no-referrer` the frame cannot know the page's origin, and two
 * counts and a word tell nobody anything. Only to `window.parent`, if any.
 */
export const EMBED_SOURCE = 'emerald-demo'

type EmbedEvent = 'step' | 'took-over' | 'reset'

interface EmbedMessage {
  readonly source: typeof EMBED_SOURCE
  readonly event: EmbedEvent
  readonly step: number
  readonly of: number
}

type Seen = Pick<TourSnapshot, 'mode' | 'scene' | 'lost'>

/**
 * What a change of the player's state says to the parent, if anything: a step
 * coming up while the tour plays — never while it fast-forwards — or the
 * visitor taking it over. A tour that lost its way says nothing; it is not the
 * visitor's doing.
 */
export function messageBetween(was: Seen | undefined, now: Seen, of: number): EmbedMessage | undefined {
  if (now.mode === 'watch' && (was === undefined || was.mode !== 'watch' || was.scene !== now.scene)) {
    return { source: EMBED_SOURCE, event: 'step', step: now.scene + 1, of }
  }
  if (now.mode === 'try' && now.lost === undefined && was?.mode !== 'try') {
    return { source: EMBED_SOURCE, event: 'took-over', step: now.scene + 1, of }
  }
  return undefined
}

/** Reset: the tour goes back to its first step. */
export function resetMessage(of: number): EmbedMessage {
  return { source: EMBED_SOURCE, event: 'reset', step: 1, of }
}

/** To the page around the frame, when there is one. */
export function tell(message: EmbedMessage, from: Window = window): void {
  if (from.parent === from) return
  from.parent.postMessage(message, '*')
}
