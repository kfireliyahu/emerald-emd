/** A saved view: its kind, its name and the address it keeps. */

import { DASHBOARD_VIEW } from './dashboard.ts'

/**
 * **A saved view** (D-514, D-520): a format's address
 * (`?due=today&state!=done&order:due=ascending`) and the kind that draws it,
 * under a name per format. Never rows of its own. Kept in `format_saved_view`.
 * **The address is kept as spelled**, so `due=today` is worked out on the day
 * it is opened, never the day it was saved; `addressFilter.ts` reads it.
 */
export const SAVED_KINDS = ['table', 'board', 'list', 'roadmap', 'ready', 'input'] as const

export type SavedKind = (typeof SAVED_KINDS)[number]

export interface SavedView {
  readonly format: string
  readonly name: string
  readonly kind: SavedKind
  /** The address's query as the address spells it — `?due=today` — or empty for every row. */
  readonly address: string
  /**
   * **The format's default input view** (D-533, D-536): the one Add and quick
   * add open, whose defaults every new row starts from. At most one per format,
   * and only an input view.
   */
  readonly isDefault?: boolean
}

/** The longest name a saved view takes — `063_saved_view`'s CHECK. */
const SAVED_NAME_LONGEST = 60

/** The longest address a saved view keeps — `063_saved_view`'s CHECK. */
export const SAVED_ADDRESS_LONGEST = 2000

export function isSavedKind(word: string): word is SavedKind {
  return (SAVED_KINDS as readonly string[]).includes(word)
}

/**
 * Why a name cannot be a saved view's, or nothing. A name is said in a
 * sentence and drawn in the rail, so it is one line, and it never opens with a
 * `?` — a model passing an address where a name goes is told so rather than
 * keeping a view called `?state=open`. A view kind's own word is the view
 * itself (`show_format view:list`), so it cannot be a saved view's name too.
 */
export function savedNameRefusal(name: string): string | undefined {
  const trimmed = name.trim()
  if (trimmed === '') return 'A saved view needs a name.'
  if (trimmed !== name) return 'A saved view’s name does not start or end with a space.'
  if (/[\r\n]/.test(name)) return 'A saved view’s name is one line.'
  if (name.length > SAVED_NAME_LONGEST) return `A saved view’s name is at most ${String(SAVED_NAME_LONGEST)} characters.`
  if (name.startsWith('?')) return 'A saved view’s name is words, not an address.'
  const word = name.toLowerCase()
  if (isSavedKind(word) || word === 'sheet' || word === 'agenda' || word === 'entry' || word === DASHBOARD_VIEW) {
    return `${name} is a view’s own name; a saved view is called something else.`
  }
  return undefined
}

/** An address as a saved view keeps it: empty, or the query with its `?`. */
export function savedAddress(address: string): string {
  const trimmed = address.trim()
  if (trimmed === '' || trimmed === '?') return ''
  return trimmed.startsWith('?') ? trimmed : `?${trimmed}`
}
