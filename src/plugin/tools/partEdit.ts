/**
 * **Part of a field** (M66 U1, D-660): what `update_format_rows` takes beside
 * `values` when a session means to change part of a cell rather than all of it.
 *
 * - `append` — text added to the end of a text column, **joined by one new
 *   line** (none when the field is empty or already ends in one).
 * - `replace` — `{from, to}`: one passage of a text column, refused unless
 *   `from` occurs exactly once, or exactly `count` times when a count is given.
 * - `add` and `remove` — members of a list column (`links`, `enums`), as
 *   `values` would take them; one already there, or one absent, is refused.
 *
 * The gap it closes: adding a sentence to a 2,000-character field meant
 * reading it and sending all of it back, and the answer printed it whole twice
 * — so a session went around the tool and edited the stored text with a
 * script, where nothing checks the write.
 *
 * **Nothing here writes or checks a value.** Each part becomes the whole new
 * value of its column, and that goes through the same steps as `values` —
 * types, enum members, links, constraints, `expect`, the batch whole or
 * nothing. What this adds is the arithmetic on the row as it stands, and a
 * passage — the changed part with a little context — for the answer to show
 * instead of the field twice.
 */

import { err, ok, type Result } from '@/core/result.ts'
import type { ColumnDeclaration, FormatDeclaration } from '@/domain/format/declaration.ts'
import type { StoredRow } from '@/domain/format/row.ts'
import { Format } from '@/domain/format/format.ts'

/** The keys of an edit that change part of a field. */
const PART_KEYS = ['append', 'replace', 'add', 'remove'] as const

/** How much of the field either side of a change the answer shows. */
const CONTEXT = 40

/** Longer than this, what was sent is shown by its two ends. */
const SHOWN = 160

/** What one part did, as the answer shows it: the passage it was and is. */
export interface Passage {
  readonly column: string
  readonly was: string
  readonly is: string
}

interface Parts {
  /** Each column a part changed, to its whole new value, offered as `values` would be. */
  readonly values: Readonly<Record<string, unknown>>
  readonly passages: readonly Passage[]
}

/** The steps a list member goes through on its way to what is stored, and back to a name. */
interface ListHelp {
  /** Members as `values` would take them, to the stored list — or why not. */
  readonly resolve: (column: ColumnDeclaration, members: unknown) => Result<readonly string[], string>
  /** Stored members, by name. */
  readonly names: (column: ColumnDeclaration, members: readonly string[]) => string
}

/** Whether an edit changes part of any field. */
export function changesPart(entry: Readonly<Record<string, unknown>>): boolean {
  return PART_KEYS.some((key) => entry[key] !== undefined)
}

/**
 * The new values an edit's parts come to on `before`, with the passages to
 * show — or the refusal. `named` is the columns its `values` already names: a
 * column is changed one way per edit, except a list's `add` and `remove`
 * together, and a text's `replace` and then its `append`.
 */
export function partValues(
  declaration: FormatDeclaration,
  before: StoredRow,
  entry: Readonly<Record<string, unknown>>,
  named: ReadonlySet<string>,
  help: ListHelp,
): Result<Parts, string> {
  const values: Record<string, unknown> = {}
  const passages: Passage[] = []
  const taken = new Map<string, string>([...named].map((name) => [name, 'values']))

  const columnOf = (key: string, name: string): Result<ColumnDeclaration, string> => {
    const column = Format.of(declaration).column(name)
    if (column === undefined) return err(`\`${key}\` names ${name}, which ${declaration.name} has no column called.`)
    const already = taken.get(name)
    // A list's `remove` and `add` together, and a `replace` then an `append`.
    const pair = (already === 'remove' && key === 'add') || (already === 'replace' && key === 'append')
    if (already !== undefined && !pair) {
      return err(`${name} is changed by both \`${already}\` and \`${key}\` in one edit; change a column one way at a time.`)
    }
    taken.set(name, key)
    return ok(column)
  }

  const text = (column: ColumnDeclaration, key: string, replaced?: unknown): Result<string, string> => {
    if (column.type !== 'text') {
      return err(`\`${key}\` changes part of a text column, and ${column.name} is ${column.type}; give it whole in \`values\`.`)
    }
    const now = replaced ?? before.cells[column.name]
    return ok(typeof now === 'string' ? now : '')
  }

  const replace = objectOf(entry['replace'], 'replace')
  if (!replace.ok) return replace
  for (const [name, offered] of Object.entries(replace.value)) {
    const column = columnOf('replace', name)
    if (!column.ok) return column
    const now = text(column.value, 'replace')
    if (!now.ok) return now
    let value = now.value
    for (const one of Array.isArray(offered) ? offered : [offered]) {
      const spec = replacement(one, name)
      if (!spec.ok) return spec
      const { from, to, count } = spec.value
      const found = occurrences(value, from)
      if (found !== count) {
        return err(
          `\`replace\` on ${name} needs \`from\` to occur ${count === 1 ? 'exactly once' : `exactly ${String(count)} times`}, ` +
            `and ${JSON.stringify(shown(from))} occurs ${times(found)}` +
            (found === 0
              ? '. Read the field again: the passage must match exactly, case and spacing too.'
              : count === 1
                ? `. Give more of the passage so it names one, or \`count: ${String(found)}\` to replace every one.`
                : '.'),
        )
      }
      const at = value.indexOf(from)
      const left = value.slice(Math.max(0, at - CONTEXT), at)
      const right = value.slice(at + from.length, at + from.length + CONTEXT)
      const opens = at > CONTEXT ? '…' : ''
      const closes = at + from.length + CONTEXT < value.length ? '…' : ''
      const more = count > 1 ? ` (and ${String(count - 1)} more)` : ''
      passages.push({
        column: name,
        was: visible(opens + left + shown(from) + right + closes),
        is: visible(opens + left + shown(to) + right + closes) + more,
      })
      value = value.split(from).join(to)
    }
    values[name] = value
  }

  const append = objectOf(entry['append'], 'append')
  if (!append.ok) return append
  for (const [name, added] of Object.entries(append.value)) {
    const column = columnOf('append', name)
    if (!column.ok) return column
    // After a `replace` on the same column, the text it left.
    const now = text(column.value, 'append', values[name])
    if (!now.ok) return now
    if (typeof added !== 'string' || added === '') {
      return err(`\`append\` takes the text to add to ${name}, and was given ${JSON.stringify(added)}.`)
    }
    const joiner = now.value === '' || now.value.endsWith('\n') ? '' : '\n'
    values[name] = now.value + joiner + added
    passages.push({
      column: name,
      was: now.value === '' ? '(empty)' : tail(now.value),
      is: (now.value === '' ? '' : tail(now.value)) + visible(shown(joiner + added)),
    })
  }

  const lists = new Map<string, { column: ColumnDeclaration; added: string[]; removed: string[] }>()
  for (const key of ['remove', 'add'] as const) {
    const offered = objectOf(entry[key], key)
    if (!offered.ok) return offered
    for (const [name, members] of Object.entries(offered.value)) {
      const column = columnOf(key, name)
      if (!column.ok) return column
      if (column.value.type !== 'links' && column.value.type !== 'enums') {
        return err(
          `\`${key}\` takes a list column — several links, or several of an enum — and ${name} is ${column.value.type}; ` +
            'give it whole in `values`.',
        )
      }
      const resolved = help.resolve(column.value, members)
      if (!resolved.ok) return resolved
      const list = lists.get(name) ?? { column: column.value, added: [], removed: [] }
      ;(key === 'add' ? list.added : list.removed).push(...resolved.value)
      lists.set(name, list)
    }
  }
  for (const [name, { column, added, removed }] of lists) {
    const now = before.cells[name]
    const held = Array.isArray(now) ? (now as readonly string[]) : []
    const absent = removed.filter((member) => !held.includes(member))
    if (absent.length > 0) {
      return err(`${verbed(help.names(column, absent), absent.length)} not in ${name}, so there is nothing to remove.`)
    }
    const kept = held.filter((member) => !removed.includes(member))
    const there = added.filter((member) => kept.includes(member))
    if (there.length > 0) {
      return err(`${verbed(help.names(column, there), there.length)} already in ${name}, so there is nothing to add.`)
    }
    const after = [...kept, ...added.filter((member, at) => added.indexOf(member) === at)]
    values[name] = after
    passages.push({
      column: name,
      was: `${String(held.length)} listed`,
      is: [
        ...(added.length > 0 ? [`added ${help.names(column, added)}`] : []),
        ...(removed.length > 0 ? [`removed ${help.names(column, removed)}`] : []),
      ].join('; ') + ` (${String(after.length)} listed)`,
    })
  }

  return ok({ values, passages })
}

function objectOf(raw: unknown, key: string): Result<Readonly<Record<string, unknown>>, string> {
  if (raw === undefined) return ok({})
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return err(`\`${key}\` must be an object of column name to what it does to that column.`)
  }
  return ok(raw as Record<string, unknown>)
}

function replacement(raw: unknown, name: string): Result<{ from: string; to: string; count: number }, string> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return err(`\`replace\` takes \`{from, to}\` for ${name}.`)
  }
  const { from, to, count = 1, ...rest } = raw as Record<string, unknown>
  const unknown = Object.keys(rest)
  if (unknown.length > 0) return err(`\`replace\` on ${name} was given ${unknown.join(', ')}; it takes \`from\`, \`to\` and \`count\`.`)
  if (typeof from !== 'string' || from === '') return err(`\`replace\` on ${name} needs \`from\`, the passage as the field holds it.`)
  if (typeof to !== 'string') return err(`\`replace\` on ${name} needs \`to\`, the text to put in its place (\`""\` takes it out).`)
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
    return err(`\`count\` on ${name} is how many times \`from\` occurs, a whole number of 1 or more.`)
  }
  return ok({ from, to, count })
}

/** How many times `from` occurs, counted as a replacement would take them: left to right, none overlapping. */
function occurrences(value: string, from: string): number {
  return value.split(from).length - 1
}

function times(count: number): string {
  return count === 0 ? 'nowhere' : count === 1 ? 'once' : `${String(count)} times`
}

function verbed(names: string, count: number): string {
  return `${names} ${count === 1 ? 'is' : 'are'}`
}

/** The end of a field, for an append to be seen against. */
function tail(value: string): string {
  return visible(value.length > CONTEXT ? `…${value.slice(-CONTEXT)}` : value)
}

/** What was sent, whole when short and by its two ends when long. */
function shown(value: string): string {
  if (value.length <= SHOWN) return value
  const end = SHOWN / 2
  return `${value.slice(0, end)}…${value.slice(-end)}`
}

/** A new line, written so that a one-line answer still shows where it is. */
function visible(value: string): string {
  return value.replace(/\r?\n/g, '\\n')
}

/**
 * **Where two values of a text column differ, shown the way a part edit is**
 * (M66 U4, D-663): the stretch that changed with 40 characters either side, so
 * a long note that gained a sentence reads as that sentence, not as the field twice.
 */
export function differingPassage(was: string, is: string): { readonly was: string; readonly is: string } {
  const most = Math.min(was.length, is.length)
  let start = 0
  while (start < most && was[start] === is[start]) start += 1
  let end = 0
  while (end < most - start && was[was.length - 1 - end] === is[is.length - 1 - end]) end += 1
  const opens = start > CONTEXT ? '…' : ''
  const left = was.slice(Math.max(0, start - CONTEXT), start)
  const piece = (value: string): string => {
    const middle = value.slice(start, value.length - end)
    const right = value.slice(value.length - end, value.length - end + CONTEXT)
    const closes = end > CONTEXT ? '…' : ''
    return visible(opens + left + shown(middle) + right + closes)
  }
  return { was: piece(was), is: piece(is) }
}
