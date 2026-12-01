import { readPreference, writePreference } from '@/data/runtime/preference.ts'
import { createStore } from '@/state/store.ts'

/**
 * Which of the rail's format folders are open (D-475): the viewer's, kept as
 * the rail's collapse is (`useSidebar`). Keyed by format name; `!` before a name
 * is a folder shut while standing in it, so closing by hand wins over the
 * format you are in opening by itself.
 */

const STORAGE_KEY = 'fc-rail-open'

function read(): ReadonlySet<string> {
  const stored = readPreference(STORAGE_KEY)
  if (stored === undefined) return new Set()
  try {
    const parsed: unknown = JSON.parse(stored)
    return new Set(Array.isArray(parsed) ? parsed.filter((each): each is string => typeof each === 'string') : [])
  } catch {
    return new Set()
  }
}

const open = createStore<ReadonlySet<string>>(read())

/** Shut by hand while in it. */
const shut = (name: string): string => `!${name}`

/**
 * Whether a folder is open: opened by hand, or the one you are in and not shut
 * by hand since.
 */
export function folderIsOpen(held: ReadonlySet<string>, name: string, inside: boolean): boolean {
  return held.has(name) || (inside && !held.has(shut(name)))
}

/** The set after the arrow is pressed. */
export function toggled(held: ReadonlySet<string>, name: string, inside: boolean): ReadonlySet<string> {
  const next = new Set(held)
  if (folderIsOpen(held, name, inside)) {
    next.delete(name)
    if (inside) next.add(shut(name))
  } else {
    next.add(name)
    next.delete(shut(name))
  }
  return next
}

export function toggleFolder(name: string, inside: boolean): void {
  const next = toggled(open.get(), name, inside)
  writePreference(STORAGE_KEY, JSON.stringify([...next]))
  open.set(next)
}

export function useOpenFolders(): ReadonlySet<string> {
  return open.use()
}
