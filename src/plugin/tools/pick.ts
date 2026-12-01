/**
 * **One of a list, by its id or by a name only it carries** (M67 U8, DUP-9).
 *
 * Two of one name is a question, not a guess: the answer is then a sentence
 * asking for the id, as it is when nothing carries the name. Names compare
 * trimmed and case-blind; an id compares exactly.
 */
export function byIdOrName<T extends { readonly id: string; readonly name: string }>(
  items: readonly T[],
  wanted: string,
  said: { readonly noun: string; readonly listedBy: string },
): T | string {
  const byId = items.find((one) => one.id === wanted)
  if (byId !== undefined) return byId
  const lower = wanted.toLowerCase()
  const named = items.filter((one) => one.name.trim().toLowerCase() === lower)
  if (named.length === 1 && named[0] !== undefined) return named[0]
  return named.length === 0
    ? `no ${said.noun} called "${wanted}"; ${said.listedBy}`
    : `${String(named.length)} ${said.noun}s are called "${wanted}"; name one by its id`
}
