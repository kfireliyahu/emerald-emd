/**
 * **One reader for a stored JSON list of strings**: a list of strings, or
 * nothing. Damaged input is refused, never coerced — `[1, null]` is not
 * `["1", "null"]`, cells nobody wrote.
 */
export function stringListOf(stored: unknown): readonly string[] | undefined {
  if (typeof stored !== 'string') return undefined
  try {
    const value: unknown = JSON.parse(stored)
    return Array.isArray(value) && value.every((each) => typeof each === 'string')
      ? (value as string[])
      : undefined
  } catch {
    return undefined
  }
}
