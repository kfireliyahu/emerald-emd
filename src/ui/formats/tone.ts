/**
 * **How a state looks** (D-306): presentation only — no rule, count or view
 * reads a tone to decide anything, so it is a word list, not a declaration.
 * `live` (under way, the one tone that wears `accent`), `done` (filled),
 * `struck` (dashed and struck through), `waiting` (hollow). An unknown member
 * is `waiting` on purpose: hollow claims nothing, so a word missing from the
 * list costs a dot its fill and never puts accent on something nobody works on.
 */
type Tone = 'live' | 'done' | 'struck' | 'waiting'

const LIVE: ReadonlySet<string> = new Set(['in_progress', 'open', 'active', 'doing'])
const DONE: ReadonlySet<string> = new Set(['built', 'closed', 'done', 'live', 'answered', 'accepted', 'finished'])
const STRUCK: ReadonlySet<string> = new Set(['dropped', 'superseded', 'cancelled', 'canceled'])

export function toneOf(member: string | undefined): Tone {
  if (member === undefined) return 'waiting'
  const word = member.toLowerCase()
  if (LIVE.has(word)) return 'live'
  if (DONE.has(word)) return 'done'
  if (STRUCK.has(word)) return 'struck'
  return 'waiting'
}

/** A member as a chip prints it: `in_progress` is "in progress". */
export function memberText(member: string): string {
  return member.replace(/_/g, ' ')
}

/**
 * Where a timeline's line stops being solid: the first `live` row, or the
 * first row that is not `done` when none is live — or past the end when every
 * row is done. Solid is what happened; dashed is what is still ahead.
 */
export function liveIndex(tones: readonly Tone[]): number {
  const live = tones.indexOf('live')
  if (live !== -1) return live
  const ahead = tones.findIndex((tone) => tone !== 'done' && tone !== 'struck')
  return ahead === -1 ? tones.length : ahead
}
