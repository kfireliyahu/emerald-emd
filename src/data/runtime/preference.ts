/**
 * A preference this copy of the app remembers — theme, sidebar, a hint seen, the model runtime —
 * in `localStorage`, never a document (D-115, D-130). Every touch may fail (a private window,
 * `file://`): a read is then nothing and a write lasts the session, so errors are dropped here
 * once. Keys stay as they were (`fc-theme`, `emerald.rowMenuHint`, …) so choices survive builds.
 */

/** The stored value, or `undefined` when there is none or nowhere to keep one. */
export function readPreference(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined
  } catch {
    return undefined
  }
}

/** Remember a value, or forget it with `undefined`. Not remembered when there is no storage. */
export function writePreference(key: string, value: string | undefined): void {
  try {
    if (value === undefined) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Nowhere to keep it: the choice still applies for this session.
  }
}
