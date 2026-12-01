/**
 * What a pack declared before, so keeping it again can tell its value from a person's (D-491).
 * The document records no origin, so the pack lists the fingerprint of every notes text and
 * view setting it ever declared: a value an earlier build declared is the pack's, and keeping
 * again writes the new one (or removes it); anything else is the person's, kept and named in the
 * dry run. A place newly declared counts its absence as the earlier value. `development/pack.test.ts`
 * fails when a value is not listed here, and prints the line to add.
 */

import type { ViewKind } from '@/domain/format/view/kinds.ts'

/**
 * What every build of a pack declared — the half of its history keeping it again
 * needs. The current build's values are in it too, so a document that keeps
 * this build is recognised by the next one.
 */
export interface PackPast {
  /** A format's name to the fingerprints (`fingerprint`) of every notes text the pack declared for it. */
  readonly notes: Readonly<Record<string, readonly string[]>>
  /**
   * `format.column` to the fingerprints of every note the pack declared for that
   * column: a column's note is told from a person's the way a format's
   * is. A column renamed (D-443) is listed under the name the pack uses now.
   */
  readonly columns: Readonly<Record<string, readonly string[]>>
  /**
   * `format view column` to every setting the pack declared there, `null` for a
   * build that declared the format and had no line for it. A place missing
   * here is one no build declared a line for until the current one.
   */
  readonly views: Readonly<Record<string, readonly (string | null)[]>>
}

/** A notes text as the past lists it: 32-bit FNV-1a, eight hex digits. */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5
  for (let at = 0; at < text.length; at++) {
    hash ^= text.charCodeAt(at)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** Where one view setting lives. */
interface SettingPlace {
  readonly format: string
  readonly view: ViewKind
  readonly column: string
}

/** A view setting keeping the pack writes: `from` what the document holds, `to` the pack's; either may be none. */
export interface SettingChange extends SettingPlace {
  readonly from: string | undefined
  readonly to: string | undefined
}

/** The key `PackPast.views` uses for a place. */
export function placeKey(place: SettingPlace): string {
  return `${place.format} ${place.view} ${place.column}`
}

/** Whether `held` — none when undefined — is a value some build of the pack declared at `place`. */
export function wasThePacks(past: PackPast, place: SettingPlace, held: string | undefined): boolean {
  const values = past.views[placeKey(place)]
  return values === undefined ? held === undefined : values.includes(held ?? null)
}

/** Whether a document's notes for `format` are notes some build of the pack declared. */
export function notesWereThePacks(past: PackPast, format: string, held: string): boolean {
  return past.notes[format]?.includes(fingerprint(held)) === true
}

/** Whether a document's note for `format.column` is a note some build of the pack declared there. */
export function columnNoteWasThePacks(past: PackPast, format: string, column: string, held: string): boolean {
  return past.columns[`${format}.${column}`]?.includes(fingerprint(held)) === true
}

/** A change, as the dry run and the Packs screen both say it. */
export function settingPhrase(change: SettingChange, done: boolean): string {
  const where = `${change.format} ${change.view} ${change.column}`
  if (change.to === undefined) return `${done ? 'took' : 'takes'} ${where} off (it was ${change.from ?? 'none'})`
  if (change.from === undefined) return `${done ? 'set' : 'sets'} ${where} to ${change.to}`
  return `${done ? 'changed' : 'changes'} ${where} from ${change.from} to ${change.to}`
}

/** A setting the person chose, kept over the pack's, as both halves say it. */
export function keptPhrase(change: SettingChange): string {
  return `${change.format} ${change.view} ${change.column} is ${change.from ?? 'none'} (the pack’s is ${change.to ?? 'none'})`
}
