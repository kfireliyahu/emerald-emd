/**
 * A file on this computer, in a cell — where it is, never what is in it; a file that has gone
 * shows as missing, never a refused write. Two spellings:
 * - A path, stored with `/`, relative to the document's folder when under it (`fileValueFor`).
 * - A local app's address (`obsidian://…`), only from `LOCAL_SCHEMES`.
 * A web address or another machine's share is refused: opening one is a request (D-124, D-308).
 */

import { err, ok, type Result } from '@/core/result.ts'

import { isAbsolutePath, pathFrom } from './elsewhere.ts'
import { Format } from './format.ts'

/**
 * The local app schemes a cell may hold — an allowlist, since any unvetted scheme might be a
 * request; it grows only by a decision. `electron/bridge.ts` keeps the same list, and
 * `electron/linkedFiles.test.ts` fails when the two differ.
 */
export const LOCAL_SCHEMES: readonly string[] = ['obsidian']

/** A scheme of two letters or more: one letter is a Windows drive. */
const SCHEME = /^([a-z][a-z0-9+.-]+):/i

/** The schemes a cell may hold, as a person would write them. */
function schemesText(): string {
  return LOCAL_SCHEMES.map((each) => `${each}:`).join(', ')
}

/**
 * The one spelling a value is stored in, or why it is not a file. A path quoted by *copy as
 * path*, written with `\`, or as a `file:///` URL is the same path.
 */
export function parseFile(value: string): Result<string, string> {
  let text = value.trim()
  if (/^(["']).*\1$/.test(text) && text.length >= 2) text = text.slice(1, -1).trim()
  if (text === '') return err('a file is a path on this computer, and this is empty.')

  // A file URL is a path written as an address: `file:///C:/x.pdf` is `C:/x.pdf`.
  const fileUrl = /^file:\/\/([^/]*)(\/.*)?$/i.exec(text)
  if (fileUrl !== null) {
    const host = fileUrl[1] ?? ''
    if (host !== '' && host.toLowerCase() !== 'localhost') return err(onAnotherMachine(value))
    let path: string
    try {
      path = decodeURIComponent(fileUrl[2] ?? '')
    } catch {
      return err(`"${value}" is not a file URL this can read. Write the path itself.`)
    }
    text = /^\/[a-z]:\//i.test(path) ? path.slice(1) : path
  }

  const scheme = SCHEME.exec(text)?.[1]?.toLowerCase()
  if (scheme !== undefined) {
    if (LOCAL_SCHEMES.includes(scheme)) return ok(text)
    if (scheme === 'http' || scheme === 'https') {
      return err(
        `"${value}" is a web address, and opening one is a request — Emerald makes none. A file is a path on this computer, or an app's own address (${schemesText()}).`,
      )
    }
    return err(`"${value}" is a ${scheme}: address. A file is a path on this computer, or an app's own address (${schemesText()}).`)
  }

  const path = text.replace(/\\/g, '/')
  if (path.startsWith('//')) return err(onAnotherMachine(value))
  if (path === '' || path === '/') return err(`"${value}" names no file.`)
  return ok(path)
}

function onAnotherMachine(value: string): string {
  return `"${value}" is on another machine, and reaching it is a request — Emerald makes none. Copy it onto this one, or link where it is synced to.`
}

/** Whether a stored value is an app's address rather than a path. */
function isFileAddress(value: string): boolean {
  return SCHEME.test(value)
}

/**
 * What a written value is stored as: relative when under the document's folder
 * (`C:/work/plans/scans/a.pdf` beside `C:/work/plans/plans.emd` is `scans/a.pdf`), else as
 * written. A value that is not a file comes back as it was, for the write to refuse.
 */
export function fileValueFor(written: string, holder: string | undefined): string {
  const parsed = parseFile(written)
  if (!parsed.ok) return written
  const value = parsed.value
  if (holder === undefined || isFileAddress(value) || !isAbsolutePath(value)) return value
  const folder = `${holder.replace(/\\/g, '/').replace(/\/[^/]*$/, '')}/`
  // A drive path is Windows's, where `C:/Work` and `c:/work` are one folder.
  const drive = /^[a-z]:\//i.test(folder)
  const under = drive ? value.toLowerCase().startsWith(folder.toLowerCase()) : value.startsWith(folder)
  return under && value.length > folder.length ? value.slice(folder.length) : value
}

/** Where a stored value points: an address, or a path made absolute against the holder. */
type FileWhere =
  | { readonly kind: 'address'; readonly address: string }
  | {
      readonly kind: 'path'
      /** Absolute, or `undefined` when the value is relative and the holder has no path. */
      readonly path: string | undefined
    }

export function fileWhere(value: string, holder: string | undefined): FileWhere {
  if (isFileAddress(value)) return { kind: 'address', address: value }
  return { kind: 'path', path: pathFrom(value, holder) }
}

/**
 * What a cell shows of a value: a path's file name — `receipt.pdf` — and an
 * address's `file`, which is the note it opens, or the address without its scheme.
 */
export function fileNameOf(value: string): string {
  if (isFileAddress(value)) {
    const query = value.indexOf('?')
    if (query >= 0) {
      const file = new URLSearchParams(value.slice(query + 1)).get('file')
      if (file !== null && file !== '') return lastPart(file)
    }
    return value.replace(SCHEME, '').replace(/^\/+/, '')
  }
  return lastPart(value)
}

function lastPart(path: string): string {
  const parts = path.replace(/\\/g, '/').replace(/\/+$/, '').split('/')
  return parts[parts.length - 1] || path
}

/**
 * A batch of rows with every `file` cell stored the way `fileValueFor` says —
 * what a conversation's write does with the document's own path, so `C:/…/plans/a.pdf`
 * written to `C:/…/plans/plans.emd` lands as `a.pdf`. Other cells are untouched.
 */
export function withFilesPlaced(
  format: Format,
  rows: readonly Record<string, unknown>[],
  holder: string | undefined,
): readonly Record<string, unknown>[] {
  const files = format.columns.filter((column) => column.type === 'file').map((column) => column.name)
  if (files.length === 0) return rows
  return rows.map((row) => {
    const placed: Record<string, unknown> = { ...row }
    for (const name of files) {
      const value = placed[name]
      if (typeof value === 'string') placed[name] = fileValueFor(value, holder)
    }
    return placed
  })
}
