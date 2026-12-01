import type { Translate } from './current.ts'

/**
 * **Words as a sentence lists them, in the language now**: `a`, `a and b`,
 * `a, b and c` (M67 U7) — `core/text.ts`'s `listed` for a screen, with the
 * catalogue's *and*. One implementation where eight screens each wrote the
 * join under five keys that all said `{rest} and {last}` in English.
 *
 * Hebrew has two of them, so there are two keys: `views.and` attaches its ו to
 * the last word (`א וב`), and `views.andMaqaf` joins it with a maqaf (`א ו־ב`),
 * as Plan's lists, the cushion's and a category's uses have always written it.
 */
export function joined(t: Translate, parts: readonly string[]): string {
  return listedWith(t, parts, 'views.and')
}

/** `joined` with Hebrew's ו joined by a maqaf: `a, b ו־c`. English reads the same. */
export function joinedMaqaf(t: Translate, parts: readonly string[]): string {
  return listedWith(t, parts, 'views.andMaqaf')
}

function listedWith(t: Translate, parts: readonly string[], key: 'views.and' | 'views.andMaqaf'): string {
  if (parts.length <= 1) return parts[0] ?? ''
  return t(key, { rest: parts.slice(0, -1).join(', '), last: parts.at(-1) ?? '' })
}
