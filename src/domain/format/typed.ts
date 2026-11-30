/**
 * **An entry typed as lines** — M65 U1, D-647, D-648, D-651.
 *
 * The Typed half of a Form | Typed switch, with no screen: what the screen
 * (M65 U3) and `record_format_rows text:` (M65 U6) both read, so the two read
 * the same text the same way. An entry is `column: value`, a line each — **the
 * row block a text document already writes** (`document.ts`'s `rowLineOf` and
 * `readScalar`, never a second reader) — and a blank line starts the next one.
 * A pasted JSON object, or a list of them, is read too, its values as a .json
 * file's cells are (`jsonRows.ts`).
 *
 * **Nothing here checks a value.** Each entry becomes a `RowDraft` — every
 * value the text as typed — and the engine's own `coerceProblems` says what is
 * wrong, its sentence unchanged; this file only says *where*: the entry, the
 * line and the span the column came from. What is this file's own is what only
 * the text can get wrong: a line that names no column, a column typed twice in
 * one entry, and on an input view a column the view does not ask.
 *
 * **A line still being typed is unfinished, not a problem** (D-219): the line
 * under the cursor with a name and no value yet says nothing until it is left.
 *
 * Money and a quantity are two lines, as the row block writes them — `price:
 * 12.90` beside `price_currency: ILS` — and a text over several lines is one
 * line holding a JSON string, as the text document writes it.
 */

import { labelColumn, type ColumnDeclaration, type FormatDeclaration } from './declaration.ts'
import { readScalar, rowLineOf, writeScalar } from './document.ts'
import { inputDraft, oneValue, ONE_DAY_WORDS, type InputShape } from './inputView.ts'
import { cellOf, isPlain } from './jsonRows.ts'
import { coerceProblems, companionKeyOf, offeredKeysOf } from './row.ts'
import { draftOfMembers, membersOfDraft, offeredOf, type RowDraft } from './rowDraft.ts'
import { stringListOf } from './stringList.ts'
import type { UnitTable } from './unit.ts'

/** A stretch of the text: the line it starts on (from 1) and its offsets in the whole text. */
export interface TypedRange {
  readonly line: number
  readonly from: number
  readonly to: number
}

/** Where one column of an entry was typed: its name and its value. */
export interface TypedField {
  /** The offered key — a column's name, or a money's currency or a quantity's unit beside it. */
  readonly key: string
  readonly name: TypedRange
  readonly value: TypedRange
}

/** One entry of the text. */
export interface TypedEntry {
  /** From its first line's start to its last line's end. */
  readonly at: TypedRange
  /** Offered key to the text as typed — only what was typed, never a view's defaults. */
  readonly draft: RowDraft
  readonly fields: readonly TypedField[]
  /** What the write is handed: the draft over an input view's defaults, as `offeredOf` gives it. */
  readonly offered: Readonly<Record<string, string | readonly string[]>>
}

/**
 * What is wrong, and where. `value` is the engine's sentence about a column
 * that was typed, at its value; `missing` the engine's about one that was not,
 * at the entry's first line; the rest are what only the text gets wrong.
 */
export type TypedProblemKind = 'value' | 'missing' | 'unknown' | 'twice' | 'view' | 'json'

export interface TypedProblem {
  readonly kind: TypedProblemKind
  /** Which entry, from 0. */
  readonly entry: number
  /** The column it is about, when it is about one. */
  readonly column: string | undefined
  readonly at: TypedRange
  readonly reason: string
}

export interface TypedReading {
  readonly entries: readonly TypedEntry[]
  readonly problems: readonly TypedProblem[]
  /** The line under the cursor that is still being typed, which says nothing yet. */
  readonly unfinished: TypedRange | undefined
}

export interface TypedOptions {
  /** `YYYY-MM-DD`: what a date typed as `today` is, and an input view's date default. */
  readonly today: string
  /** The input view typed into, whose asked fields are the only lines it takes. */
  readonly view?: InputShape | undefined
  /** Where the cursor is, as an offset in the text; nothing when no one is typing. */
  readonly cursor?: number | undefined
  readonly units?: UnitTable | undefined
}

/** One line of the text, without its line break. */
interface Line {
  readonly number: number
  readonly from: number
  readonly to: number
  readonly text: string
}

/** One `key: value` as the text gave it, before the format is asked about it. */
interface RawField extends TypedField {
  readonly text: string
  /** The line's whole stretch, for a problem about the line rather than its value. */
  readonly line: TypedRange
  /** Why its value could not be read at all — a quoted value that is not a JSON string. */
  readonly refused: string | undefined
}

/** Whether the text is JSON rather than lines: a line never starts with a brace or a bracket. */
function isJsonText(text: string): boolean {
  return /^\s*[[{]/.test(text)
}

/**
 * **The text's entries, and what is wrong with them** — each problem at its
 * entry, line and span. Every entry is read whatever is wrong with another, so
 * a person sees every problem at once; whether to write is the caller's, and
 * D-647 says all of them or none.
 */
export function readTyped(declaration: FormatDeclaration, text: string, options: TypedOptions): TypedReading {
  if (isJsonText(text)) return readJson(declaration, text, options)

  const lines = linesOf(text)
  const cursor = options.cursor
  const cursorLine = cursor === undefined ? undefined : lines.find((line) => cursor >= line.from && cursor <= line.to)
  const entries: TypedEntry[] = []
  const problems: TypedProblem[] = []
  let unfinished: TypedRange | undefined

  for (const group of groupsOf(lines)) {
    let typing: string | undefined
    const kept = group.filter((line) => {
      if (line !== cursorLine || !isUnfinished(line.text)) return true
      unfinished = rangeOf(line)
      typing = rowLineOf(line.text)?.key
      return false
    })
    const first = kept[0]
    const last = kept[kept.length - 1]
    if (first === undefined || last === undefined) continue

    const index = entries.length
    const raw: RawField[] = []
    for (const line of kept) {
      const pair = rowLineOf(line.text)
      if (pair === undefined) {
        problems.push({ kind: 'unknown', entry: index, column: undefined, at: rangeOf(line), reason: noColumnSentence(declaration) })
        continue
      }
      const decoded = readScalar(pair.written)
      const valueFrom = line.from + pair.at
      raw.push({
        key: pair.key,
        name: { line: line.number, from: line.from, to: line.from + pair.key.length },
        value: { line: line.number, from: valueFrom, to: valueFrom + pair.written.length },
        line: rangeOf(line),
        text: decoded.ok ? decoded.value : pair.written,
        refused: decoded.ok ? undefined : `${pair.key}: ${decoded.error}`,
      })
    }
    entries.push(
      settle(declaration, index, raw, {
        at: { line: first.number, from: first.from, to: last.to },
        head: rangeOf(first),
        typing,
        options,
        problems,
      }),
    )
  }
  return { entries, problems, unfinished }
}

/**
 * One entry's fields as a draft, and the problems in it: first what only the
 * text gets wrong, then the engine's own, each put at the line it is about.
 */
function settle(
  declaration: FormatDeclaration,
  index: number,
  raw: readonly RawField[],
  context: {
    readonly at: TypedRange
    readonly head: TypedRange
    readonly typing: string | undefined
    readonly options: TypedOptions
    readonly problems: TypedProblem[]
  },
): TypedEntry {
  const { options, problems } = context
  const known = new Set(offeredKeysOf(declaration))
  const allowed = options.view === undefined ? known : askedKeys(declaration, options.view)
  const draft: Record<string, string> = {}
  const fields: TypedField[] = []
  const said = new Set<string>()

  for (const field of raw) {
    const column = columnOfKey(declaration, field.key)
    if (!known.has(field.key) || column === undefined) {
      problems.push({ kind: 'unknown', entry: index, column: undefined, at: field.line, reason: unknownKeySentence(declaration, field.key) })
      continue
    }
    if (!allowed.has(field.key) && options.view !== undefined) {
      problems.push({ kind: 'view', entry: index, column: column.name, at: field.line, reason: viewSentence(column, options.view) })
      continue
    }
    if (Object.hasOwn(draft, field.key)) {
      problems.push({ kind: 'twice', entry: index, column: column.name, at: field.line, reason: `${field.key} is given twice in one entry.` })
      continue
    }
    draft[field.key] = field.text
    fields.push({ key: field.key, name: field.name, value: field.value })
    if (field.refused !== undefined) {
      problems.push({ kind: 'value', entry: index, column: column.name, at: field.value, reason: field.refused })
      said.add(column.name)
    }
  }

  const typingColumn = context.typing === undefined ? undefined : columnOfKey(declaration, context.typing)?.name
  const defaults = options.view === undefined ? {} : inputDraft(declaration, setDefaults(options.view), options.today)
  const offered = offeredOf(declaration, { ...defaults, ...draft }, options.today)

  for (const problem of coerceProblems(declaration, offered, options.units)) {
    const name = problem.column
    if (name !== undefined && (said.has(name) || name === typingColumn)) continue
    const column = name === undefined ? undefined : declaration.columns.find((each) => each.name === name)
    const companion = column === undefined ? undefined : companionKeyOf(column)
    const typed = fields.find((field) => field.key === name) ?? fields.find((field) => field.key === companion)
    problems.push(
      typed === undefined
        ? { kind: 'missing', entry: index, column: name, at: context.head, reason: problem.reason }
        : { kind: 'value', entry: index, column: name, at: typed.value, reason: problem.reason },
    )
  }

  return { at: context.at, draft, fields, offered }
}

/** The column an offered key belongs to: its own, or the money or quantity it sits beside. */
function columnOfKey(declaration: FormatDeclaration, key: string): ColumnDeclaration | undefined {
  return declaration.columns.find((column) => column.name === key || companionKeyOf(column) === key)
}

/** The keys an input view takes a line for: each asked column, and its currency or unit beside it. */
function askedKeys(declaration: FormatDeclaration, view: InputShape): ReadonlySet<string> {
  const keys = new Set<string>()
  for (const name of view.fields) {
    const column = declaration.columns.find((each) => each.name === name)
    if (column === undefined) continue
    keys.add(column.name)
    const companion = companionKeyOf(column)
    if (companion !== undefined) keys.add(companion)
  }
  return keys
}

/** The defaults an input view sets itself — on the columns it does not ask, which are not typed. */
function setDefaults(view: InputShape): Readonly<Record<string, unknown>> {
  return Object.fromEntries(Object.entries(view.defaults).filter(([name]) => !view.fields.includes(name)))
}

/** Why a line for a column the view does not ask is refused: the view sets it, or leaves it out. */
function viewSentence(column: ColumnDeclaration, view: InputShape): string {
  return Object.hasOwn(view.defaults, column.name)
    ? `This view sets ${column.name} itself, so it is not typed here.`
    : `This view leaves ${column.name} out, so it is not typed here.`
}

/** The engine's own sentence for a key the format has not got. */
function unknownKeySentence(declaration: FormatDeclaration, key: string): string {
  return coerceProblems(declaration, { [key]: '' })[0]?.reason ?? `${declaration.name} has no ${key}.`
}

function noColumnSentence(declaration: FormatDeclaration): string {
  return `This line names no column. A line is "column: value", and ${declaration.name} has ${offeredKeysOf(declaration).join(', ')}.`
}

/** A line with a name and no value yet — or not even a colon. */
function isUnfinished(text: string): boolean {
  const colon = text.indexOf(':')
  return colon === -1 || text.slice(colon + 1).trim() === ''
}

function linesOf(text: string): readonly Line[] {
  const lines: Line[] = []
  let from = 0
  let number = 1
  for (;;) {
    const end = text.indexOf('\n', from)
    const stop = end === -1 ? text.length : end
    const to = stop > from && text[stop - 1] === '\r' ? stop - 1 : stop
    lines.push({ number, from, to, text: text.slice(from, to) })
    if (end === -1) return lines
    from = end + 1
    number += 1
  }
}

/** The runs of lines with something on them; a blank line ends one. */
function groupsOf(lines: readonly Line[]): readonly (readonly Line[])[] {
  const groups: Line[][] = []
  let current: Line[] = []
  for (const line of lines) {
    if (line.text.trim() !== '') {
      current.push(line)
      continue
    }
    if (current.length > 0) groups.push(current)
    current = []
  }
  if (current.length > 0) groups.push(current)
  return groups
}

function rangeOf(line: Line): TypedRange {
  return { line: line.number, from: line.from, to: line.to }
}

// ---------------------------------------------------------------------------
// JSON pasted in

/** The entries of a pasted JSON object, or a list of them, each value as a .json file's cell is. */
function readJson(declaration: FormatDeclaration, text: string, options: TypedOptions): TypedReading {
  const lines = linesOf(text)
  const lineAt = (offset: number): Line => lines.find((line) => offset >= line.from && offset <= line.to) ?? lines[0] ?? { number: 1, from: 0, to: 0, text: '' }
  const spanOf = (from: number, to: number): TypedRange => ({ line: lineAt(from).number, from, to })
  const start = skipSpace(text, 0)

  try {
    JSON.parse(text)
  } catch (error) {
    const reason = `This reads as JSON and is not JSON (${error instanceof Error ? error.message : String(error)}).`
    return { entries: [], problems: [{ kind: 'json', entry: 0, column: undefined, at: rangeOf(lineAt(start)), reason }], unfinished: undefined }
  }

  const problems: TypedProblem[] = []
  const objects: number[] = []
  if (text[start] === '{') objects.push(start)
  else {
    let at = skipSpace(text, start + 1)
    let item = 0
    while (at < text.length && text[at] !== ']') {
      const end = skipValue(text, at)
      if (text[at] === '{') objects.push(at)
      else {
        problems.push({
          kind: 'json',
          entry: objects.length,
          column: undefined,
          at: spanOf(at, end),
          reason: `Item ${String(item + 1)} of the list is not an object, and an entry is one.`,
        })
      }
      at = skipSpace(text, end)
      if (text[at] === ',') at = skipSpace(text, at + 1)
      item += 1
    }
  }

  const entries = objects.map((open, index) => {
    const { members, end } = membersOf(text, open)
    const raw: RawField[] = members.map((member) => {
      const name = spanOf(member.keyFrom, member.keyTo)
      return {
        key: member.key,
        name,
        value: spanOf(member.valueFrom, member.valueTo),
        line: { line: name.line, from: member.keyFrom, to: member.valueTo },
        text: jsonValueText(JSON.parse(text.slice(member.valueFrom, member.valueTo)) as unknown),
        refused: undefined,
      }
    })
    const head = lineAt(open)
    return settle(declaration, index, raw, {
      at: spanOf(open, end),
      head: { line: head.number, from: open, to: head.to },
      typing: undefined,
      options,
      problems,
    })
  })
  return { entries, problems, unfinished: undefined }
}

/** A JSON value as a draft holds it: a list as the JSON list a list field keeps, anything else as its cell's text. */
function jsonValueText(value: unknown): string {
  if (Array.isArray(value) && value.every(isPlain)) {
    return draftOfMembers(value.filter((each) => each !== null && String(each).trim() !== '').map(String))
  }
  return cellOf(value).text
}

interface JsonMember {
  readonly key: string
  readonly keyFrom: number
  readonly keyTo: number
  readonly valueFrom: number
  readonly valueTo: number
}

/** An object's members and where each sits, the object at `open` being valid JSON. */
function membersOf(text: string, open: number): { readonly members: readonly JsonMember[]; readonly end: number } {
  const members: JsonMember[] = []
  let at = skipSpace(text, open + 1)
  while (at < text.length && text[at] !== '}') {
    const keyFrom = at
    const keyTo = skipString(text, at)
    const key = JSON.parse(text.slice(keyFrom, keyTo)) as unknown
    const valueFrom = skipSpace(text, skipSpace(text, keyTo) + 1)
    const valueTo = skipValue(text, valueFrom)
    if (typeof key === 'string') members.push({ key, keyFrom, keyTo, valueFrom, valueTo })
    at = skipSpace(text, valueTo)
    if (text[at] === ',') at = skipSpace(text, at + 1)
  }
  return { members, end: at + 1 }
}

function skipSpace(text: string, from: number): number {
  let at = from
  while (at < text.length && /\s/.test(text[at] ?? '')) at += 1
  return at
}

function skipString(text: string, from: number): number {
  let at = from + 1
  while (at < text.length) {
    const char = text[at]
    if (char === '\\') at += 2
    else if (char === '"') return at + 1
    else at += 1
  }
  return at
}

function skipValue(text: string, from: number): number {
  const first = text[from]
  if (first === '"') return skipString(text, from)
  if (first === '{' || first === '[') {
    let depth = 0
    let at = from
    while (at < text.length) {
      const char = text[at]
      if (char === '"') {
        at = skipString(text, at)
        continue
      }
      if (char === '{' || char === '[') depth += 1
      else if (char === '}' || char === ']') {
        depth -= 1
        if (depth === 0) return at + 1
      }
      at += 1
    }
    return at
  }
  let at = from
  while (at < text.length && !/[\s,\]}]/.test(text[at] ?? '')) at += 1
  return at
}

// ---------------------------------------------------------------------------
// The starting text, and drafts as text

export interface StartOptions {
  /** The input view typed into: its asked fields, in order, its asked defaults typed. */
  readonly view?: InputShape | undefined
  /** With no input view, the columns New entry asks beside the required ones and the name. */
  readonly asked?: ReadonlySet<string> | undefined
  /** A currency or unit carried from the row above (`blankDraft`), written beside its figure's line. */
  readonly carried?: RowDraft | undefined
}

/**
 * **The draft an empty Typed starts from**: an input view's asked fields in
 * order, a line each, with its asked defaults typed — a one-day word kept as
 * the word — or with no input view the columns New entry asks, required first.
 * A money or quantity column brings its currency or unit line beside it.
 */
export function startingDraft(declaration: FormatDeclaration, options: StartOptions = {}): RowDraft {
  const draft: Record<string, string> = {}
  const put = (column: ColumnDeclaration): void => {
    draft[column.name] = ''
    const companion = companionKeyOf(column)
    if (companion !== undefined) draft[companion] = options.carried?.[companion] ?? ''
  }

  const view = options.view
  if (view !== undefined) {
    for (const name of view.fields) {
      const column = declaration.columns.find((each) => each.name === name)
      if (column === undefined) continue
      put(column)
      if (!Object.hasOwn(view.defaults, name)) continue
      const held = view.defaults[name]
      if (column.type === 'date') {
        const word = oneValue(held)
        if (word !== undefined) draft[name] = word.trim()
      } else Object.assign(draft, inputDraft(declaration, { [name]: held }, ''))
    }
    return draft
  }

  const named = labelColumn(declaration)
  const asked = options.asked ?? new Set<string>()
  for (const column of declaration.columns) if (column.required) put(column)
  for (const column of declaration.columns) {
    if (!column.required && (column === named || asked.has(column.name))) put(column)
  }
  return draft
}

/** The text an empty Typed starts with — `startingDraft`, written. */
export function startingText(declaration: FormatDeclaration, options: StartOptions = {}): string {
  return typedText(declaration, [startingDraft(declaration, options)], { view: options.view })
}

export interface WriteOptions {
  /** On an input view, only what it asks is written: a line for anything else would be refused. */
  readonly view?: InputShape | undefined
  /** What a linked row's id is called, so a link a form picked is written by name. */
  readonly labels?: ReadonlyMap<string, string> | undefined
}

/**
 * **Drafts as typed text**, so switching from Form to Typed loses nothing:
 * each draft's keys in its own order, a line each, a blank line between
 * entries. Read back, the text gives the same drafts, and written again the
 * same text — for anything this wrote.
 */
export function typedText(declaration: FormatDeclaration, drafts: readonly RowDraft[], options: WriteOptions = {}): string {
  const known = new Set(offeredKeysOf(declaration))
  const allowed = options.view === undefined ? known : askedKeys(declaration, options.view)
  return drafts
    .map((draft) =>
      Object.entries(draft)
        .filter(([key]) => known.has(key) && allowed.has(key))
        .map(([key, text]) => {
          const value = byName(columnOfKey(declaration, key), key, text, options.labels)
          return value === '' ? `${key}: ` : `${key}: ${writeScalar(value)}`
        })
        .join('\n'),
    )
    .filter((entry) => entry !== '')
    .join('\n\n')
}

/** A link's id as the name it is known by, when the labels know it; any other text as it is. */
function byName(column: ColumnDeclaration | undefined, key: string, text: string, labels: ReadonlyMap<string, string> | undefined): string {
  if (column === undefined || labels === undefined || column.name !== key) return text
  if (column.type === 'link') return labels.get(text.trim()) ?? text
  if (column.type === 'links') {
    const ids = membersOfDraft(text)
    return ids === undefined || ids.length === 0 ? text : draftOfMembers(ids.map((id) => labels.get(id) ?? id))
  }
  return text
}

// ---------------------------------------------------------------------------
// What may come next at the cursor

/** One thing a screen may offer: what goes in, over the suggestion's range, and what it is called. */
export interface TypedSuggestion {
  readonly insert: string
  readonly label: string
  /** On a column offered at a line's start: whether the format needs it. */
  readonly required?: boolean
}

/**
 * What may come next where the cursor is — data a screen draws: a list to pick
 * from, replacing `from` to `to`; or, after a link column, a request the caller
 * answers with the target's rows by name (`rowSuggestions`), since the domain
 * reads nothing; or nothing.
 */
export type TypedSuggestions =
  | { readonly kind: 'none' }
  | { readonly kind: 'list'; readonly from: number; readonly to: number; readonly items: readonly TypedSuggestion[] }
  | {
      readonly kind: 'rows'
      readonly from: number
      readonly to: number
      readonly column: string
      /** The format whose rows are asked for. */
      readonly target: string
      /** What is typed so far, for the caller to narrow by. */
      readonly typed: string
      /** For a list of links, the names already in it. */
      readonly listed: readonly string[]
      readonly several: boolean
      /** What goes before the name: a space when the colon has none after it. */
      readonly lead: string
    }

const NONE: TypedSuggestions = { kind: 'none' }

/**
 * At a line's start, or in its name, the columns not typed yet in this entry,
 * required first (on an input view, only what it asks); after a choice column
 * its members; after a yes/no its two words; after a date the one-day words;
 * after a link a request for the target's rows.
 */
export function suggestionsAt(
  declaration: FormatDeclaration,
  text: string,
  cursor: number,
  options: { readonly view?: InputShape | undefined } = {},
): TypedSuggestions {
  if (isJsonText(text)) return NONE
  const lines = linesOf(text)
  const index = lines.findIndex((line) => cursor >= line.from && cursor <= line.to)
  const line = lines[index]
  if (line === undefined) return NONE
  const colon = line.text.indexOf(':')

  if (colon === -1 || cursor - line.from <= colon) {
    const typed = new Set<string>()
    const collect = (other: Line | undefined): boolean => {
      if (other === undefined || other.text.trim() === '') return false
      const key = rowLineOf(other.text)?.key
      if (key !== undefined) typed.add(key)
      return true
    }
    // The lines above and below the cursor's, up to a blank one: the entry it is in.
    let above = index - 1
    while (collect(lines[above])) above -= 1
    let below = index + 1
    while (collect(lines[below])) below += 1
    return {
      kind: 'list',
      from: line.from,
      to: colon === -1 ? line.to : line.from + colon,
      items: columnSuggestions(declaration, options.view, typed, colon !== -1),
    }
  }

  const pair = rowLineOf(line.text)
  const column = pair === undefined ? undefined : declaration.columns.find((each) => each.name === pair.key)
  if (pair === undefined || column === undefined) return NONE
  if (options.view !== undefined && !options.view.fields.includes(column.name)) return NONE
  const from = line.from + pair.at
  const lead = pair.at === colon + 1 ? ' ' : ''
  const words = (each: readonly string[]): TypedSuggestions => ({
    kind: 'list',
    from,
    to: line.to,
    items: each.map((word) => ({ insert: lead + writeScalar(word), label: word })),
  })

  switch (column.type) {
    case 'enum':
      return words(column.values)
    case 'enums': {
      const listed = stringListOf(pair.written) ?? []
      return {
        kind: 'list',
        from,
        to: line.to,
        items: column.values
          .filter((member) => !listed.includes(member))
          .map((member) => ({ insert: lead + JSON.stringify([...listed, member]), label: member })),
      }
    }
    case 'boolean':
      return words(['true', 'false'])
    case 'date':
      return words(ONE_DAY_WORDS)
    case 'link':
    case 'links': {
      const several = column.type === 'links'
      const written = readScalar(pair.written)
      return {
        kind: 'rows',
        from,
        to: line.to,
        column: column.name,
        target: column.target ?? '',
        typed: written.ok ? written.value : pair.written,
        listed: several ? (stringListOf(pair.written) ?? []) : [],
        several,
        lead,
      }
    }
    default:
      return NONE
  }
}

/** The caller's answer to a request for rows — the target's rows by name — as suggestions to draw. */
export function rowSuggestions(
  request: Extract<TypedSuggestions, { readonly kind: 'rows' }>,
  names: readonly string[],
): readonly TypedSuggestion[] {
  if (!request.several) return names.map((name) => ({ insert: request.lead + writeScalar(name), label: name }))
  return names
    .filter((name) => !request.listed.includes(name))
    .map((name) => ({ insert: request.lead + JSON.stringify([...request.listed, name]), label: name }))
}

/** The columns a line may start with, not typed yet: required first, each with its currency or unit after it. */
function columnSuggestions(
  declaration: FormatDeclaration,
  view: InputShape | undefined,
  typed: ReadonlySet<string>,
  hasColon: boolean,
): readonly TypedSuggestion[] {
  const columns = view === undefined ? declaration.columns : view.fields.flatMap((name) => declaration.columns.find((each) => each.name === name) ?? [])
  const ordered = [...columns.filter((column) => column.required), ...columns.filter((column) => !column.required)]
  return ordered.flatMap((column) => {
    const companion = companionKeyOf(column)
    return [column.name, ...(companion === undefined ? [] : [companion])]
      .filter((key) => !typed.has(key))
      .map((key) => ({ insert: hasColon ? key : `${key}: `, label: key, required: column.required }))
  })
}
