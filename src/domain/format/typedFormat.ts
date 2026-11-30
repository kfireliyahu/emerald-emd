/**
 * **A format typed as lines** — M65 U4, D-647, D-652.
 *
 * The format half of *Typed*, with no screen: text into the `FormatDraft` the
 * form already fills, a declaration back into text, the problems placed on
 * their lines, and what may come next at a cursor — so the screens and the
 * tools share one reader.
 *
 * ```
 * recipe
 * name: text required unique — What it is called
 * servings: whole number min 1
 * course: choice required of starter, main, dessert
 * per_serving = cost / servings
 *
 * recipe_line
 * recipe: link to recipe required
 * amount: quantity required
 * ```
 *
 * A format is its name on a line of its own — the first line, or one after a
 * blank line — with `title` and what a person calls it after the name when
 * that is not the name in words. Then a column a line, `name: type` and the
 * words the type takes: `to` a format, `found by` a date, `in` a unit, `per`
 * another, `scale`, `min`, `max`, `required`, `unique`, `of` a choice's
 * members (last, since a member may hold a space), and `—` before a note. A
 * computed column is `name = expression`, in the grammar computed columns
 * already have (D-334). No braces, quotes or commas of our own; the commas
 * between a choice's members are the draft's own spelling of them.
 *
 * **What the spelling does not say is kept, never dropped** (D-652): a
 * format's claims, totals, rollups, row constraints, rule sets, prose and pack
 * are carried from the format the text revises, untouched, and counted in one
 * sentence beside the text — `keptSentence`.
 *
 * It is a second view of the same draft and never a second way to write:
 * nothing here says what a declaration may be. `draftProblems` does, and this
 * file only says on which line.
 */

import {
  isChoiceType,
  isLinkType,
  isListType,
  type ColumnDeclaration,
  type ColumnType,
  type FormatDeclaration,
} from './declaration.ts'
import {
  acceptsBounds,
  acceptsRatio,
  acceptsUnique,
  acceptsUnit,
  declarationOf,
  draftOf,
  draftProblems,
  newColumn,
  newDerived,
  type ColumnDraft,
  type DerivedDraft,
  type FormatDraft,
} from './draft.ts'
import { completionAt, formulaNames } from './formula.ts'
import { foundByText, parseFoundBy, type FoundBy } from './foundBy.ts'
import { SEEDED_UNITS, type UnitTable } from './unit.ts'
import { TYPE_WORDS, typedTypePhrases, typedTypeWord, typeOfTypedWord } from './vocabulary.ts'

/* ----------------------------------------------------------------- words */

/** The words a column line may carry after its type, in the order they are written. */
export const SPELLING_WORDS = [
  'to',
  'found by',
  'in',
  'per',
  'scale',
  'min',
  'max',
  'required',
  'unique',
  'of',
] as const

export type SpellingWord = (typeof SPELLING_WORDS)[number]

/** What starts a note, written; `--` reads the same for a keyboard without the dash. */
const NOTE_MARK = '—'
const NOTE_SEPARATOR = /\s(—|--)(\s|$)/

/** The words taking a value after them, and how many tokens it is. */
const ONE_TOKEN: ReadonlySet<string> = new Set(['to', 'scale', 'min', 'max'])
const UNTIL_NEXT_WORD: ReadonlySet<string> = new Set(['in', 'per'])
const FOUND_BY_TOKENS = 3

/**
 * The words a column of this type takes — what the form draws a control for,
 * and nothing else (D-219: no unit on money). `—` and a note go on any.
 */
export function wordsTaken(type: ColumnType): readonly SpellingWord[] {
  const taken: SpellingWord[] = []
  if (isLinkType(type)) taken.push('to')
  if (type === 'link') taken.push('found by')
  if (acceptsUnit(type)) taken.push('in')
  if (acceptsRatio(type)) taken.push('per')
  if (type === 'decimal') taken.push('scale')
  if (acceptsBounds(type)) taken.push('min', 'max')
  if (!isListType(type)) taken.push('required')
  if (acceptsUnique(type)) taken.push('unique')
  if (isChoiceType(type)) taken.push('of')
  return taken
}

/** `open_question` as `Open question` — the title a name line need not say. */
export function titleFromName(name: string): string {
  const words = name.trim().replace(/_+/g, ' ').trim()
  return words === '' ? '' : `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/* ------------------------------------------------------------- the reader */

/** A stretch of the text, by offset: `from` inclusive, `to` exclusive. */
export interface TypedSpan {
  readonly from: number
  readonly to: number
}

/**
 * One word of a line and what it is — enough for a screen to colour it
 * quietly (D-648): a name, a type, a word of the spelling, the value a word
 * takes, a note or a computed column's expression.
 */
export interface TypedWord extends TypedSpan {
  readonly role: 'NAME' | 'TITLE' | 'TYPE' | 'WORD' | 'VALUE' | 'NOTE' | 'EXPRESSION'
  /** For a `WORD` and the `VALUE` after it: which word. */
  readonly word?: SpellingWord | 'title' | 'note'
}

export interface TypedLine extends TypedSpan {
  /** 0-based. */
  readonly line: number
  readonly kind: 'FORMAT' | 'COLUMN' | 'COMPUTED' | 'BLANK' | 'NOTHING'
  /** The format it belongs to, by its place in `formats`. */
  readonly format: number | undefined
  /** The draft's key for the column or computed column on it. */
  readonly key: string | undefined
  readonly words: readonly TypedWord[]
}

export interface TypedFormat {
  readonly draft: FormatDraft
  /** Its name line. */
  readonly line: number
  /** What the spelling does not say and is carried as it was, in one sentence. */
  readonly kept: string | undefined
}

export interface TypedProblem extends TypedSpan {
  readonly line: number
  readonly message: string
}

export interface TypedReading {
  readonly formats: readonly TypedFormat[]
  readonly lines: readonly TypedLine[]
  /** Every problem, on its line, in reading order. */
  readonly problems: readonly TypedProblem[]
  /**
   * What would be said about the line the cursor is on — **unfinished, not a
   * problem** (D-219, D-648), for a screen to hold back until the line is left.
   */
  readonly unfinished: readonly TypedProblem[]
}

export interface TypedOptions {
  /** Every format the document already has. */
  readonly existing?: readonly FormatDeclaration[]
  /** The formats this text changes, by name: what it does not say is carried from them. */
  readonly revising?: readonly FormatDeclaration[]
  readonly units?: UnitTable
  /** The cursor's offset, when somebody is typing. */
  readonly cursor?: number
}

interface Token {
  readonly text: string
  readonly from: number
  readonly to: number
}

interface RawLine {
  readonly line: number
  readonly from: number
  readonly to: number
  readonly content: string
}

interface ColumnReading {
  readonly column: ColumnDraft
  readonly words: readonly TypedWord[]
  readonly problems: readonly TypedProblem[]
}

interface Block {
  name: string
  title: string
  line: number
  nameWords: TypedWord[]
  columns: { draft: ColumnDraft; line: number }[]
  derived: { draft: DerivedDraft; line: number }[]
}

const LOOKS_LIKE =
  'A column line is its name, a colon and its type — `servings: whole number` — and a computed column is `name = expression`.'

/**
 * Typed text into drafts, one per format in it, with each line read, each
 * problem on its line and the cursor's line held back as unfinished.
 *
 * Checked together, as a text document's declarations are (D-336): every
 * format is held against the document's others and against every other
 * format in the text, so two that point at each other read in either order.
 */
export function readTypedFormats(text: string, options: TypedOptions = {}): TypedReading {
  const existing = options.existing ?? []
  const revising = options.revising ?? []
  const units = options.units ?? SEEDED_UNITS
  const raw = splitLines(text)
  const blocks: Block[] = []
  const lines: TypedLine[] = []
  const reading: TypedProblem[] = []
  let afterBlank = true

  for (const each of raw) {
    const content = each.content
    if (content.trim() === '') {
      lines.push({ ...span(each), line: each.line, kind: 'BLANK', format: undefined, key: undefined, words: [] })
      afterBlank = true
      continue
    }
    const tokens = tokensOf(content, each.from)
    const first = tokens[0]
    const second = tokens[1]
    const nameLine =
      afterBlank &&
      first !== undefined &&
      !/[:=]/.test(first.text) &&
      (second === undefined || second.text.toLowerCase() === 'title')
    afterBlank = false
    if (nameLine && first !== undefined) {
      const words: TypedWord[] = [{ role: 'NAME', from: first.from, to: first.to }]
      let title = titleFromName(first.text)
      if (second !== undefined) {
        words.push({ role: 'WORD', word: 'title', from: second.from, to: second.to })
        const rest = content.slice(second.to - each.from).trim()
        const last = tokens[tokens.length - 1]
        if (rest !== '' && last !== undefined && tokens[2] !== undefined) {
          words.push({ role: 'TITLE', word: 'title', from: tokens[2].from, to: last.to })
          title = rest
        } else {
          reading.push(problem(each, 'Write what a person calls the format after `title` — `recipe_line title Line of a recipe` — or leave `title` out.'))
        }
      }
      blocks.push({ name: first.text, title, line: each.line, nameWords: words, columns: [], derived: [] })
      lines.push({ ...span(each), line: each.line, kind: 'FORMAT', format: blocks.length - 1, key: undefined, words })
      continue
    }

    const block = blocks[blocks.length - 1]
    const noteAt = noteIndex(content)
    const body = noteAt === undefined ? content : content.slice(0, noteAt)
    const colon = body.indexOf(':')
    const equals = body.indexOf('=')
    const separator =
      colon === -1 && equals === -1 ? undefined : colon === -1 ? '=' : equals === -1 ? ':' : colon < equals ? ':' : '='
    const at = separator === ':' ? colon : equals
    const name = separator === undefined ? '' : body.slice(0, at).trim()

    if (separator === undefined || name === '' || /\s/.test(name)) {
      const message =
        separator === undefined && tokens.length === 1 && block !== undefined
          ? `${tokens[0]?.text ?? ''} needs a type after a colon — \`${tokens[0]?.text ?? ''}: text\`.`
          : `This line reads as nothing. ${LOOKS_LIKE}`
      reading.push(problem(each, message))
      lines.push({ ...span(each), line: each.line, kind: 'NOTHING', format: undefined, key: undefined, words: [] })
      continue
    }
    if (block === undefined) {
      reading.push(problem(each, 'A format starts with its name on a line of its own, and its columns come after it — `recipe`, then `name: text`.'))
      lines.push({ ...span(each), line: each.line, kind: 'NOTHING', format: undefined, key: undefined, words: [] })
      continue
    }
    const nameStart = each.from + content.indexOf(name)
    const nameWord: TypedWord = { role: 'NAME', from: nameStart, to: nameStart + name.length }
    const noteWords: TypedWord[] = []
    let note = ''
    if (noteAt !== undefined) {
      const mark = content.slice(noteAt).search(/—|--/) + noteAt
      const markLength = content.startsWith('--', mark) ? 2 : 1
      noteWords.push({ role: 'WORD', word: 'note', from: each.from + mark, to: each.from + mark + markLength })
      note = content.slice(mark + markLength).trim()
      if (note !== '') {
        const noteFrom = each.from + mark + markLength + (content.slice(mark + markLength).length - content.slice(mark + markLength).trimStart().length)
        noteWords.push({ role: 'NOTE', word: 'note', from: noteFrom, to: noteFrom + note.length })
      }
    }

    if (separator === '=') {
      const expression = body.slice(at + 1).trim()
      const words: TypedWord[] = [nameWord]
      if (expression === '') {
        reading.push(problem(each, `${name} needs what it works out after the \`=\` — \`${name} = price * 2\`.`))
      } else {
        const expressionFrom = each.from + at + 1 + (body.slice(at + 1).length - body.slice(at + 1).trimStart().length)
        words.push({ role: 'EXPRESSION', from: expressionFrom, to: expressionFrom + expression.length })
      }
      const draft: DerivedDraft = { ...newDerived(), name, expression, note }
      block.derived.push({ draft, line: each.line })
      lines.push({ ...span(each), line: each.line, kind: 'COMPUTED', format: blocks.length - 1, key: draft.key, words: [...words, ...noteWords] })
      continue
    }

    const read = readColumn(name, body.slice(at + 1), each.from + at + 1, note, each)
    reading.push(...read.problems)
    block.columns.push({ draft: read.column, line: each.line })
    lines.push({
      ...span(each),
      line: each.line,
      kind: 'COLUMN',
      format: blocks.length - 1,
      key: read.column.key,
      words: [nameWord, ...read.words, ...noteWords],
    })
  }

  const formats = blocks.map((block) => formatOf(block, revising))
  const declarations = formats.map((each) => declarationOf(each.draft))
  const checked: TypedProblem[] = []
  formats.forEach((format, index) => {
    const others = declarations.filter((_, other) => other !== index)
    const neighbours = [...existing.filter((each) => !others.some((other) => other.name === each.name)), ...others]
    const block = blocks[index]
    if (block === undefined) return
    const nameLine = raw[block.line]
    for (const found of draftProblems(format.draft, neighbours, units)) {
      const where = found.where
      const key = where.kind === 'COLUMN' || where.kind === 'DERIVED' ? where.key : undefined
      const owner = key === undefined ? undefined : lines.find((each) => each.key === key)
      const at = owner ?? nameLine
      if (at === undefined) continue
      checked.push({ line: at.line, from: at.from, to: at.to, message: found.message })
    }
  })

  const all = [...reading, ...checked].sort((a, b) => a.line - b.line)
  const cursor = options.cursor
  const cursorLine = cursor === undefined ? undefined : raw.find((each) => each.from <= cursor && cursor <= each.to)?.line
  return {
    formats,
    lines,
    problems: all.filter((each) => each.line !== cursorLine),
    unfinished: all.filter((each) => each.line === cursorLine),
  }
}

function formatOf(block: Block, revising: readonly FormatDeclaration[]): TypedFormat {
  const base = revising.find((each) => each.name === block.name)
  const carried = base === undefined ? undefined : draftOf(base)
  const derived = block.derived.map((each) => each.draft)
  const draft: FormatDraft = {
    name: block.name,
    title: block.title,
    notes: base?.notes ?? '',
    columns: block.columns.map((each) => each.draft),
    identities: carried?.identities ?? [],
    aggregates: carried?.aggregates ?? [],
    ...(derived.length === 0 ? {} : { derived }),
    ...(base?.constraints === undefined ? {} : { constraints: base.constraints }),
    ...(base?.rollups === undefined ? {} : { rollups: base.rollups }),
    ...(base?.ruleSets === undefined ? {} : { ruleSets: base.ruleSets }),
    ...(base?.owner === undefined ? {} : { owner: base.owner }),
    revising: base?.name,
  }
  return { draft, line: block.line, kept: base === undefined ? undefined : keptSentence(base) }
}

function readColumn(name: string, words: string, offset: number, note: string, line: RawLine): ColumnReading {
  const tokens = tokensOf(words, offset)
  const read: TypedWord[] = []
  const problems: TypedProblem[] = []
  const at = (from: number, to: number, message: string): void => {
    problems.push({ line: line.line, from, to, message })
  }
  const column: { -readonly [K in keyof ColumnDraft]: ColumnDraft[K] } = { ...newColumn(), name, note }
  const first = tokens[0]
  if (first === undefined) {
    at(line.from, line.to, `${name} needs a type after the colon — \`${name}: text\`.`)
    return { column, words: read, problems }
  }
  const typed = typeAt(tokens)
  if (typed === undefined) {
    const until = tokens.findIndex((each, index) => index > 0 && isWord(each.text))
    const last = tokens[(until === -1 ? tokens.length : until) - 1] ?? first
    const phrase = words.slice(first.from - offset, last.to - offset)
    at(first.from, last.to, `\`${phrase}\` is not a type. A column's type is one of ${typeList()}.`)
    return { column, words: read, problems }
  }
  const type = typed.type
  column.type = type
  const lastType = tokens[typed.length - 1] ?? first
  read.push({ role: 'TYPE', from: first.from, to: lastType.to })
  const taken = wordsTaken(type)
  const used = new Set<string>()
  const shown = TYPE_WORDS[type].shown

  let index = typed.length
  while (index < tokens.length) {
    const token = tokens[index]
    if (token === undefined) break
    const lower = token.text.toLowerCase()
    const word: SpellingWord | undefined =
      lower === 'found' && tokens[index + 1]?.text.toLowerCase() === 'by'
        ? 'found by'
        : (SPELLING_WORDS as readonly string[]).includes(lower) && lower !== 'found by'
          ? (lower as SpellingWord)
          : undefined
    if (word === undefined) {
      at(token.from, token.to, `\`${token.text}\` is not a word a column takes. ${takesSentence(shown, taken)}`)
      index += 1
      continue
    }
    const wordEnd = word === 'found by' ? (tokens[index + 1]?.to ?? token.to) : token.to
    index += word === 'found by' ? 2 : 1
    // The value the word takes, by tokens.
    let value: Token[] = []
    if (ONE_TOKEN.has(word)) {
      const next = tokens[index]
      value = next === undefined ? [] : [next]
    } else if (UNTIL_NEXT_WORD.has(word)) {
      let end = index
      while (end < tokens.length && !isWord(tokens[end]?.text ?? '')) end += 1
      value = tokens.slice(index, end)
    } else if (word === 'found by') {
      value = tokens.slice(index, index + FOUND_BY_TOKENS)
    } else if (word === 'of') {
      value = tokens.slice(index)
    }
    index += value.length
    const firstValue = value[0]
    const lastValue = value[value.length - 1]
    const valueText = firstValue === undefined || lastValue === undefined ? '' : words.slice(firstValue.from - offset, lastValue.to - offset)

    if (!taken.includes(word)) {
      at(token.from, lastValue?.to ?? wordEnd, `A ${shown.toLowerCase()} column takes no \`${word}\`. ${takesSentence(shown, taken)}`)
      continue
    }
    if (used.has(word)) {
      at(token.from, lastValue?.to ?? wordEnd, `\`${word}\` is written twice on ${name}.`)
      continue
    }
    used.add(word)
    read.push({ role: 'WORD', word, from: token.from, to: wordEnd })
    const needsValue = word !== 'required' && word !== 'unique'
    if (needsValue && valueText === '') {
      at(token.from, wordEnd, `\`${word}\` needs ${VALUE_NEEDED[word]} after it.`)
      continue
    }
    if (firstValue !== undefined && lastValue !== undefined) {
      read.push({ role: 'VALUE', word, from: firstValue.from, to: lastValue.to })
    }
    switch (word) {
      case 'to':
        column.target = valueText
        break
      case 'found by': {
        const found = parseFoundBy(valueText)
        if (found.ok && value.length === FOUND_BY_TOKENS) column.foundBy = found.value
        else at(token.from, lastValue?.to ?? wordEnd, found.ok ? `\`found by\` is a date, \`in\` or \`on\`, and a column — \`found by date in period\`.` : found.error)
        break
      }
      case 'in':
        column.unit = valueText
        break
      case 'per':
        column.per = valueText
        break
      case 'scale':
        column.scale = valueText
        break
      case 'min':
        column.minimum = valueText
        break
      case 'max':
        column.maximum = valueText
        break
      case 'required':
        column.required = true
        break
      case 'unique':
        column.unique = true
        break
      case 'of':
        column.values = valueText
        break
    }
  }
  return { column, words: read, problems }
}

const VALUE_NEEDED: Readonly<Record<SpellingWord, string>> = {
  to: 'the format it points at',
  'found by': 'a date, `in` or `on`, and a column',
  in: 'a unit',
  per: 'a unit',
  scale: 'the places it keeps',
  min: 'a figure',
  max: 'a figure',
  required: 'nothing',
  unique: 'nothing',
  of: "the choice's members, a comma between each",
}

function takesSentence(shown: string, taken: readonly SpellingWord[]): string {
  const words = [...taken.map((each) => `\`${each}\``), `\`${NOTE_MARK}\` and a note`]
  return `A ${shown.toLowerCase()} column takes ${listed(words)}.`
}

function typeList(): string {
  return listed(typedTypePhrases().filter((each) => each.phrase === typedTypeWord(each.type)).map((each) => `\`${each.phrase}\``))
}

function listed(items: readonly string[]): string {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`
}

/** The longest run of tokens at the start that names a type. */
function typeAt(tokens: readonly Token[]): { readonly type: ColumnType; readonly length: number } | undefined {
  for (let length = Math.min(4, tokens.length); length >= 1; length -= 1) {
    const type = typeOfTypedWord(tokens.slice(0, length).map((each) => each.text).join(' '))
    if (type !== undefined) return { type, length }
  }
  return undefined
}

function isWord(text: string): boolean {
  const lower = text.toLowerCase()
  return lower === 'found' || (SPELLING_WORDS as readonly string[]).includes(lower)
}

function noteIndex(content: string): number | undefined {
  const found = NOTE_SEPARATOR.exec(content)
  return found === null ? undefined : found.index
}

function splitLines(text: string): readonly RawLine[] {
  const lines: RawLine[] = []
  let from = 0
  text.split('\n').forEach((each, line) => {
    const content = each.endsWith('\r') ? each.slice(0, -1) : each
    lines.push({ line, from, to: from + content.length, content })
    from += each.length + 1
  })
  return lines
}

function tokensOf(text: string, offset: number): readonly Token[] {
  return [...text.matchAll(/\S+/g)].map((each) => ({
    text: each[0],
    from: offset + each.index,
    to: offset + each.index + each[0].length,
  }))
}

function span(line: RawLine): TypedSpan {
  return { from: line.from, to: line.to }
}

function problem(line: RawLine, message: string): TypedProblem {
  return { line: line.line, from: line.from, to: line.to, message }
}

/* ------------------------------------------------------------- the writer */

/**
 * A declaration as typed text — its name line, a column a line, then its
 * computed columns. Deterministic, and read back by `readTypedFormats` to the
 * same draft: text to draft to declaration to text is the same text.
 */
export function formatText(declaration: FormatDeclaration): string {
  const name =
    declaration.title === titleFromName(declaration.name)
      ? declaration.name
      : `${declaration.name} title ${declaration.title}`
  return [
    name,
    ...declaration.columns.map(columnLine),
    ...(declaration.derived ?? []).map((each) => withNote(`${each.name} = ${each.expression}`, each.note)),
  ].join('\n')
}

/** Several formats as one text, a blank line before each name line. */
export function formatsText(declarations: readonly FormatDeclaration[]): string {
  return declarations.map(formatText).join('\n\n')
}

function columnLine(column: ColumnDeclaration): string {
  const words = [`${column.name}: ${typedTypeWord(column.type)}`]
  if (isLinkType(column.type) && column.target !== undefined && column.target !== '') words.push(`to ${column.target}`)
  if (column.foundBy !== undefined) words.push(`found by ${foundByText(column.foundBy)}`)
  if (column.unit !== undefined && column.unit !== '') words.push(`in ${column.unit}`)
  if (column.per !== undefined && column.per !== '') words.push(`per ${column.per}`)
  if (column.scale !== undefined) words.push(`scale ${column.scale}`)
  if (column.minimum !== undefined) words.push(`min ${column.minimum}`)
  if (column.maximum !== undefined) words.push(`max ${column.maximum}`)
  if (column.required) words.push('required')
  if (column.unique) words.push('unique')
  if (column.values.length > 0) words.push(`of ${column.values.join(', ')}`)
  return withNote(words.join(' '), column.note)
}

function withNote(line: string, note: string): string {
  const said = note.trim()
  return said === '' ? line : `${line} ${NOTE_MARK} ${said}`
}

/**
 * **What the short spelling does not say, counted** (D-652) — `3 claims and 1
 * rollup are kept as they are` — or nothing when it says everything. Each is
 * carried untouched from the format the text revises; none is dropped.
 */
export function keptSentence(declaration: FormatDeclaration): string | undefined {
  const counted = (count: number, one: string, many: string): readonly string[] =>
    count === 0 ? [] : [`${count} ${count === 1 ? one : many}`]
  const parts = [
    ...counted(declaration.identities.length, 'claim', 'claims'),
    ...counted(declaration.aggregates.length, 'total', 'totals'),
    ...counted(declaration.rollups?.length ?? 0, 'rollup', 'rollups'),
    ...counted(declaration.constraints?.length ?? 0, 'row constraint', 'row constraints'),
    ...counted(declaration.ruleSets?.length ?? 0, 'rule set', 'rule sets'),
    ...(declaration.notes.trim() === '' ? [] : ['the notes']),
  ]
  if (parts.length === 0) return undefined
  const one = parts.length === 1 && (parts[0]?.startsWith('1 ') ?? false)
  return `${listed(parts)} ${one ? 'is kept as it is' : 'are kept as they are'}.`
}

/* ------------------------------------------------------ what comes next */

export interface TypedSuggestion {
  /** The English word to put in, as the spelling writes it. */
  readonly insert: string
  /**
   * What the screen shows in the reader's language beside it: the type, the
   * word of the spelling, the format's or the column's name.
   */
  readonly key: string
  readonly kind: 'TYPE' | 'WORD' | 'FORMAT' | 'NAME'
  /** A format's title, or what a name in a computed line is. */
  readonly says?: string
}

export interface TypedSuggestions extends TypedSpan {
  readonly items: readonly TypedSuggestion[]
}

/**
 * What may come next at the cursor, as data: after a name the types, after a
 * type only the words that type takes, after `to` the document's formats and
 * the ones in this text, and in a computed line this format's columns and
 * totals. Nothing where nothing is a choice — a name, a figure, a note.
 */
export function typedSuggestions(
  text: string,
  cursor: number,
  options: Omit<TypedOptions, 'cursor'> = {},
): TypedSuggestions | undefined {
  const line = splitLines(text).find((each) => each.from <= cursor && cursor <= each.to)
  if (line === undefined) return undefined
  const before = line.content.slice(0, cursor - line.from)
  if (noteIndex(before) !== undefined || /\s(—|--)$/.test(before)) return undefined
  const colon = before.indexOf(':')
  const equals = before.indexOf('=')
  if (colon === -1 && equals === -1) return undefined
  const tokenEnd = cursor + (/^\S*/.exec(line.content.slice(cursor - line.from))?.[0].length ?? 0)

  if (equals !== -1 && (colon === -1 || equals < colon)) {
    return computedSuggestions(text, cursor, line, equals, options)
  }

  const after = before.slice(colon + 1)
  const afterFrom = line.from + colon + 1
  const typed = after.trimStart()
  const typedFrom = afterFrom + (after.length - typed.length)
  const lower = typed.toLowerCase()
  const tokens = tokensOf(after, afterFrom)
  const partial = /\S$/.test(before) ? tokens[tokens.length - 1] : undefined
  const complete = partial === undefined ? tokens : tokens.slice(0, -1)
  const matched = typeAt(complete)
  const phrases = typedTypePhrases()
  const longer = phrases.filter((each) => each.phrase.startsWith(lower.replace(/\s+/g, ' ')) && each.phrase !== lower.trimEnd())

  if (matched === undefined || (longer.length > 0 && lower.trimEnd() !== matchedPhrase(complete, matched.length))) {
    const seen = new Set<ColumnType>()
    const items = longer
      .filter((each) => {
        if (seen.has(each.type)) return false
        seen.add(each.type)
        return true
      })
      .map((each) => ({ insert: typedTypeWord(each.type), key: each.type as string, kind: 'TYPE' as const }))
    return items.length === 0 ? undefined : { from: typedFrom, to: tokenEnd, items }
  }

  // After the type: which words are used, and whether the last wants a value.
  const type = matched.type
  const used = new Set<string>()
  // `awaiting` is a word whose value is not written yet; the partial is that value.
  let awaiting: string | undefined
  let index = matched.length
  while (index < complete.length) {
    const lowerToken = (complete[index]?.text ?? '').toLowerCase()
    awaiting = undefined
    if (lowerToken === 'found' && complete[index + 1]?.text.toLowerCase() === 'by') {
      used.add('found by')
      const left = complete.length - (index + 2)
      if (left < FOUND_BY_TOKENS) awaiting = 'found by'
      index += 2 + Math.min(left, FOUND_BY_TOKENS)
      continue
    }
    // A choice's members are free text to the end of the line.
    if (lowerToken === 'of') return undefined
    index += 1
    if (!isWord(lowerToken)) continue
    used.add(lowerToken)
    if (ONE_TOKEN.has(lowerToken)) {
      if (index < complete.length) index += 1
      else awaiting = lowerToken
    } else if (UNTIL_NEXT_WORD.has(lowerToken)) {
      const start = index
      while (index < complete.length && !isWord(complete[index]?.text ?? '')) index += 1
      if (index === start) awaiting = lowerToken
    }
  }
  const prefix = (partial?.text ?? '').toLowerCase()
  const from = partial?.from ?? cursor

  if (awaiting === 'to') {
    const reading = readTypedFormats(text, options)
    const named = new Map<string, string>()
    for (const each of options.existing ?? []) named.set(each.name, each.title)
    for (const each of reading.formats) {
      const name = each.draft.name.trim()
      if (name !== '' && !named.has(name)) named.set(name, each.draft.title)
    }
    const items = [...named]
      .filter(([name]) => name.toLowerCase().startsWith(prefix))
      .map(([name, title]) => ({ insert: name, key: name, kind: 'FORMAT' as const, says: title }))
    return items.length === 0 ? undefined : { from, to: tokenEnd, items }
  }
  // A figure, a unit or a date is the person's to write.
  if (awaiting !== undefined) return undefined
  const items: TypedSuggestion[] = [
    ...wordsTaken(type)
      .filter((each) => !used.has(each) && each.startsWith(prefix))
      .map((each) => ({ insert: each, key: each as string, kind: 'WORD' as const })),
    ...(prefix === '' ? [{ insert: NOTE_MARK, key: 'note', kind: 'WORD' as const }] : []),
  ]
  return items.length === 0 ? undefined : { from, to: tokenEnd, items }
}

function matchedPhrase(tokens: readonly Token[], length: number): string {
  return tokens
    .slice(0, length)
    .map((each) => each.text.toLowerCase())
    .join(' ')
}

function computedSuggestions(
  text: string,
  cursor: number,
  line: RawLine,
  equals: number,
  options: Omit<TypedOptions, 'cursor'>,
): TypedSuggestions | undefined {
  const reading = readTypedFormats(text, options)
  const index = reading.lines.find((each) => each.line === line.line)?.format
  const format = index === undefined ? undefined : reading.formats[index]
  if (format === undefined) return undefined
  const others = [
    ...(options.existing ?? []).filter((each) => each.name !== format.draft.name),
    ...reading.formats.filter((_, other) => other !== index).map((each) => declarationOf(each.draft)),
  ]
  const names = formulaNames(format.draft, others)
  const expressionFrom = line.from + equals + 1
  const expression = line.content.slice(equals + 1)
  const completion = completionAt(expression, cursor - expressionFrom, names)
  if (completion === undefined) return undefined
  return {
    from: expressionFrom + completion.from,
    to: expressionFrom + completion.to,
    items: completion.options.map((each) => ({ insert: each.name, key: each.name, kind: 'NAME' as const, says: each.says })),
  }
}

export type { FoundBy }
