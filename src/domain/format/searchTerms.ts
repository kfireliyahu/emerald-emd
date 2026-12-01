/**
 * **What a search across a whole document looks for** — two kinds of term:
 * - **typed** — a substring, case-folded as `format_rows`' `search` folds, and
 *   named in the answer by itself.
 * - **a denylist line** — in `git filter-repo --replace-text` form, the one
 *   `src/privacy.test.ts` reads; only the left side is read. Case is kept, as
 *   filter-repo keeps it, so a scan never reports a hit the rewrite cannot clear.
 *   A term is named by its line number, never by itself, so an answer never repeats it.
 */

export interface SearchTerm {
  /** How an answer names it: the term as typed, or `line N` of a denylist. */
  readonly name: string
  /** Whether a text holds it at all. */
  readonly holds: (text: string) => boolean
  /** How many times it is in a text — what the repository check reports. */
  readonly count: (text: string) => number
}

/** Terms as a person typed them — trimmed, folded, the empty and the repeated dropped. */
export function typedTerms(terms: readonly string[]): readonly SearchTerm[] {
  const seen = new Set<string>()
  const out: SearchTerm[] = []
  for (const raw of terms) {
    const term = raw.trim()
    const folded = term.toLowerCase()
    if (folded === '' || seen.has(folded)) continue
    seen.add(folded)
    out.push({
      name: term,
      holds: (text) => text.toLowerCase().includes(folded),
      count: (text) => occurrences(text.toLowerCase(), folded),
    })
  }
  return out
}

/** A denylist line that does not parse, named by its number and never by its text. */
export class DenylistError extends Error {}

/** The terms of a denylist in `--replace-text` form. */
export function denylistTerms(text: string): readonly SearchTerm[] {
  const out: SearchTerm[] = []
  text.split(/\r?\n/).forEach((raw, index) => {
    if (raw.trim() === '' || raw.startsWith('#')) return
    const left = raw.split('==>')[0] ?? ''
    if (left === '') return
    const name = `line ${String(index + 1)}`
    if (left.startsWith('regex:')) {
      let pattern: RegExp
      try {
        pattern = new RegExp(left.slice('regex:'.length), 'g')
      } catch {
        throw new DenylistError(`The denylist's ${name} is not a pattern that parses.`)
      }
      const once = new RegExp(pattern.source)
      out.push({
        name,
        holds: (t) => once.test(t),
        count: (t) => t.match(pattern)?.length ?? 0,
      })
    } else {
      out.push({ name, holds: (t) => t.includes(left), count: (t) => occurrences(t, left) })
    }
  })
  return out
}

function occurrences(text: string, term: string): number {
  let n = 0
  for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + term.length)) n++
  return n
}
