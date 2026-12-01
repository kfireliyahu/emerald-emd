/** Reading one file onto a format: the plan, its dry run, the audit and the write. Split from tools/intake.ts (M67 U9, DUP-27). */

import { auditWritten } from '@/data/intake/batchReading.ts'
import { rehearse } from '@/data/db/database.ts'
import { headerRefuses, intakeRequestOf, planChanges, planReading, planWrites, removableGone, type PlannedRereading, type ReadingPlan } from '@/data/intake/readingPlan.ts'
import { recordIntake, type RereadCounts } from '@/data/repositories/formatIntakeRepository.ts'
import { listFormats, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { indexOf } from '@/data/repositories/formatJoinRepository.ts'
import { findingSentence, tallySentence, type FormatAudit } from '@/domain/format/audit.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { closeSentence, readerName } from '@/domain/format/reader.ts'
import { PENDING_HEADER, positionRow, stagedRows, type ReadResult, type ReadTable } from '@/domain/format/reading.ts'
import { keySentence } from '@/domain/format/reread.ts'
import { offeredKeysOf, type StoredRow } from '@/domain/format/row.ts'
import { verdictSentence } from '@/domain/format/identity.ts'
import { type Document } from '../../document.ts'
import { count, instant, paragraphs, plural, section, table as asTable, verb } from '../../format.ts'
import { cutShort, rowBlock } from '../formats/read.ts'
import { resolveWritable } from '../formats/record.ts'
import { type Args } from '../tool.ts'
import { type Loaded, LONG_TEXT, PROBLEM_ROWS, SAMPLE_TEXT, STORED_ROWS } from './file.ts'
import { ownNotes, type Resolved, resolveReading } from './reading.ts'
import { Format } from '@/domain/format/format.ts'

// --- read_onto_format -------------------------------------------------------

/**
 * The plan, which since M26 U5 is `planReading`'s — the bulk reading screen
 * judges a file with the same calls — plus how its reading was arrived at.
 */
export interface Plan extends Omit<ReadingPlan, 'blocked'> {
  readonly declaration: FormatDeclaration | undefined
  readonly blocked: string | undefined
  readonly resolved: Resolved | undefined
  readonly existing: number
  /** What the engine would see in the formats written, once they are (M34 U3, D-396). */
  readonly audits: readonly FormatAudit[]
  /** `remove_gone`: take away the rows of a source read again whose line is gone (D-408). */
  readonly removeGone: boolean
}

/** A plan with nothing in it but the reason it is refused. */
export function refusedPlan(blocked: string): Plan {
  return {
    declaration: undefined,
    resolved: undefined,
    problems: [],
    dangling: [],
    repeated: [],
    broken: [],
    read: undefined,
    lines: undefined,
    shown: new Map<string, StoredRow>(),
    proof: undefined,
    failing: [],
    header: undefined,
    units: undefined,
    prior: undefined,
    keys: [],
    key: { kind: 'NONE' },
    again: undefined,
    unkeyed: undefined,
    existing: 0,
    audits: [],
    removeGone: false,
    blocked,
  }
}

/** `planReading`'s answer, with how its reading was arrived at. */
export function planFrom(
  plan: ReadingPlan,
  declaration: FormatDeclaration,
  resolved: Resolved,
  existing: number,
  removeGone = false,
): Plan {
  if (plan.blocked !== undefined) return refusedPlan(plan.blocked)
  return { ...plan, declaration, blocked: undefined, resolved, existing, audits: [], removeGone }
}

/** `remove_gone`, from a call's arguments or one file's entry. */
export function removeGoneFrom(args: Args): boolean {
  return args['remove_gone'] === true
}

export function planOf(document: Document, name: string, loaded: Loaded, args: Args): Plan {
  const found = resolveWritable(document, name)
  if ('refusal' in found) return refusedPlan(found.refusal)

  const declaration = found.format.declaration
  const formats = indexOf(listFormats(document.db))
  const resolved = resolveReading(document, declaration, loaded, args, formats, ownNotes(declaration, loaded))
  const existing = rowCountOf(document.db, declaration)
  const plan = planReading(document.db, declaration, loaded.table, { name: loaded.fileName, hash: loaded.hash }, resolved.reading, formats)
  // What the engine would see once it is written: the write, rehearsed and
  // taken back (M34 U3, D-396), so it is said before the commit.
  const removeGone = removeGoneFrom(args)
  const file = { name: loaded.fileName, hash: loaded.hash, removeGone }
  const audits = planWrites(plan)
    ? rehearse(document.db, () => {
        recordIntake(
          document.db,
          intakeRequestOf(plan, declaration, resolved.reading, loaded.table, file, Date.now(), formats),
        )
        return auditWritten(document.db, [{ declaration, reading: resolved.reading }], formats)
      })
    : []
  return { ...planFrom(plan, declaration, resolved, existing, removeGone), audits }
}

/**
 * **What is wrong, said without being asked** (M34 U3, D-396): what the engine
 * sees in each format a read wrote — a link left empty where the rest are
 * filled, rows alike in every column, an identity failed or unchecked.
 */
export function auditText(audits: readonly FormatAudit[], once: boolean): string | undefined {
  if (audits.length === 0) return undefined
  const clean = audits.filter((each) => each.findings.length === 0)
  return paragraphs(
    ...audits
      .filter((each) => each.findings.length > 0)
      .map((each) =>
        section(
          `What looks wrong in ${each.title}${once ? ', once this is written' : ''}`,
          each.findings.map((finding) => `- ${findingSentence(finding)}`).join('\n'),
        ),
      ),
    clean.length === 0
      ? undefined
      : `Nothing looks wrong in ${clean.map((each) => each.title).join(', ')}: no link left empty ` +
          'where the rest are filled, no two rows alike, no claim failed or unchecked.',
  )
}

/**
 * Nothing would be written: a refused document, a broken reading, no row that
 * types — or a source read again with nothing changed in it (D-408).
 */
export function writesNothing(plan: Plan): boolean {
  if (
    plan.blocked !== undefined ||
    plan.problems.length > 0 ||
    plan.dangling.length > 0 ||
    plan.repeated.length > 0 ||
    headerRefuses(plan)
  ) {
    return true
  }
  if (plan.again !== undefined) return !planChanges(plan, plan.removeGone)
  return (plan.read?.rows ?? []).every((row) => row.cells === undefined)
}

/** At most this many rows named under each heading of a read again. */
const AGAIN_NAMED = 20

/**
 * **A source read before, read again** (M38 U3, D-408): what this read changes,
 * adds and finds gone, each row named — the dry run's answer in place of
 * *what would be written*, since most of the file is already in.
 */
function againText(plan: Plan, again: PlannedRereading): string {
  const title = plan.declaration?.title ?? ''
  const named = (row: { readonly key: string; readonly name: string | undefined }): string =>
    row.name === undefined || row.name === row.key ? `“${row.key}”` : `“${row.name}” (${row.key})`
  const listed = <T,>(rows: readonly T[], line: (row: T) => string): string =>
    rows.slice(0, AGAIN_NAMED).map((row) => `- ${line(row)}`).join('\n') +
    (rows.length > AGAIN_NAMED ? `\n- and ${count(rows.length - AGAIN_NAMED)} more` : '')
  const removable = new Set(removableGone(again))
  const removing = plan.removeGone ? removable.size : 0
  const changes = planChanges(plan, plan.removeGone)
  // A file not read before whose lines a unique column finds in rows already
  // there — last month's export, or typed by hand (M50 U3).
  const found = `${plural(again.elsewhere, 'line')} ${verb(again.elsewhere, 'names a row', 'name rows')} ${title} already holds ${keySentence(again.key)}`
  return paragraphs(
    section(
      again.readBefore ? 'Read before — what this read changes' : `Already in ${title} — what this read changes`,
      (again.readBefore
        ? `**${again.from}** was read onto ${title} before, each line found again ${keySentence(again.key)}` +
          (again.elsewhere === 0 ? '. ' : `, and ${found} from another file or by hand. `)
        : `**${again.from}** was not read onto ${title} before, but ${found}: each is that row, not a second one. `) +
        `This read changes ${plural(again.changed.length, 'row')}, adds ${count(again.added.length)}, and finds ` +
        `${count(again.same)} as ${verb(again.same, 'it was', 'they were')}` +
        (again.gone.length === 0 ? '.' : `; ${count(again.gone.length)} ${verb(again.gone.length, 'row has', 'rows have')} no line any more.`) +
        (changes
          ? ''
          : again.readBefore
            ? ' **Nothing has changed since the last read**, so there is nothing to write.'
            : ' **Every line is already there as the file says it**, so there is nothing to write.'),
    ),
    again.changed.length === 0
      ? undefined
      : `**Changed**, written over with what the file says now:\n${listed(again.changed, (row) => `${named(row)}: ${row.columns.join(', ')}`)}`,
    again.added.length === 0
      ? undefined
      : `**Added**:\n${listed(again.added, (key) => `“${key}”`)}`,
    again.edited.length === 0
      ? undefined
      : `**Changed in the document since the last read**, so left as ${verb(again.edited.length, 'it is', 'they are')} — a ` +
        `value somebody typed is never written over by a read:\n${listed(again.edited, named)}`,
    again.gone.length === 0
      ? undefined
      : `**Gone from the file**, ${plan.removeGone ? 'taken away on commit' : 'kept'}:\n` +
        listed(again.gone, (row) =>
          `${named(row)}${again.linked.has(row.rowId) ? ' — another row links to it, so it stays' : ''}`,
        ) +
        (plan.removeGone || removable.size === 0
          ? ''
          : `\n\nNothing is removed unasked. Send \`remove_gone: true\` to take ${removable.size === 1 ? 'it' : `these ${count(removable.size)}`} away.`),
    removing === 0 ? undefined : `${plural(removing, 'row')} will be taken away.`,
  )
}

/** A read again, written: its counts in a sentence (D-408). */
export function againWritten(counts: RereadCounts): string {
  return (
    `${plural(counts.changed, 'row')} changed, ${count(counts.added)} added, ${count(counts.same)} as ${verb(counts.same, 'it was', 'they were')}` +
    (counts.edited === 0 ? '' : `, ${count(counts.edited)} left as changed in the document`) +
    (counts.removed === 0 ? '' : `, ${count(counts.removed)} taken away as gone`) +
    (counts.gone === 0 ? '' : `, ${count(counts.gone)} gone from the file and kept`) +
    '.'
  )
}

function sourceLine(plan: Plan): string {
  const resolved = plan.resolved
  if (resolved === undefined) return ''
  switch (resolved.source) {
    case 'given':
      return (
        'The reader below is your `columns` over the one shown before: a column you named takes ' +
        'its key, one you sent as null reads nothing, and one you did not name kept its key.'
      )
    case 'remembered':
      return (
        'The reader below is the one this document already used for ' +
        `**${resolved.from === undefined ? 'a file' : readerName(resolved.from)}**, whose header is the same as this one` +
        (resolved.moved
          ? ' **in a different order** — every column it reads was followed to where its header ' +
            'cell is in this file. Check the sample beside each key before you commit.'
          : '.')
      )
    default:
      return paragraphs(
        resolved.close === undefined
          ? undefined
          : `The reader for **${readerName(resolved.close.reader)}** was not used: ${closeSentence(resolved.close.why)}`,
        'The reader below is a **guess** and nothing more. Check it with the user, ' +
          'and send `columns` to correct whatever it got wrong.',
      )
  }
}

/**
 * The mapping, with the file's own header and a sample value beside every key.
 *
 * This is the grid said in text, and the sample is the part that matters: a
 * binding printed as `amount → 3` is unreadable, and `column 3 "סכום" → amount,
 * e.g. 12,000.00` is a wrong column somebody can see.
 */
function mappingText(loaded: Loaded, plan: Plan): string {
  const resolved = plan.resolved
  const declaration = plan.declaration
  if (resolved === undefined || declaration === undefined) return ''

  const reading = resolved.reading
  const header = loaded.table.rows[reading.headerRow] ?? []
  const bound = new Map(
    reading.columns.map((each) => [
      each.index,
      each.separator === undefined ? each.key : `${each.key}, split by "${each.separator}"`,
    ]),
  )

  const sampleOf = (index: number): string => {
    for (let line = reading.headerRow + 1; line < loaded.table.rows.length; line += 1) {
      const cell = loaded.table.rows[line]?.[index]
      if (cell !== undefined && cell.kind !== 'empty') return cutShort(cell.text, SAMPLE_TEXT)
    }
    return '-'
  }

  const rows = Array.from({ length: loaded.table.columnCount }, (_, index) => [
    String(index),
    header[index]?.text ?? '-',
    bound.get(index) ?? '(ignored)',
    sampleOf(index),
  ])

  const unbound = offeredKeysOf(Format.of(declaration)).filter(
    (key) => !reading.columns.some((each) => each.key === key) &&
      !reading.fixed.some((each) => each.key === key),
  )

  return paragraphs(
    section('The reader', asTable(['Column', 'Header cell', 'Key', 'First value'], rows)),
    reading.fixed.length === 0
      ? undefined
      : asTable(
          ['Fixed for the whole file', 'Value'],
          reading.fixed.map((each) => [each.key, each.value]),
        ),
    unbound.length === 0
      ? undefined
      : `Nothing fills ${unbound.join(', ')}. A column of the file can, with \`columns\`, or one ` +
        'value for every row can, with `fixed` — a currency the whole export is in, a unit it is ' +
        'measured in, or the one row every line of it belongs to.',
  )
}

/**
 * A folder's head line: how many notes, what was not a note, and the format
 * (M34 U7). Every file in the folder is accounted for — read as a row, or
 * named here as skipped.
 */
function notesHead(loaded: Loaded, declaration: FormatDeclaration, plan: Plan): string {
  const items = loaded.items
  if (items !== undefined) {
    const rows = Math.max(0, loaded.table.rows.length - 1)
    return (
      `**${loaded.fileName}** — ${plural(rows, items.from === 'list' ? 'item' : 'table row')} from ` +
      `${plural(loaded.notes?.length ?? 0, 'note')}, one row each, each named by its note and place. Columns are ` +
      '`note` (the file it sits in, which fills the link to that note’s row), `section` (the heading it is under), ' +
      '`position`, then ' +
      (items.from === 'list'
        ? '`item` as written, `checked` for a task item, `figure` and `unit` (a leading figure and a unit this ' +
          'document knows), `link` (the first note it links to) and `text` (the words left).'
        : 'the table’s own header cells.') +
      ` Onto **${declaration.title}** (\`${declaration.name}\`), which holds ${plural(plan.existing, 'row')}.`
    )
  }
  const skipped = loaded.skipped ?? []
  const fileLinks = loaded.fileLinks ?? 0
  const nested = loaded.notes?.some((note) => note.folder !== '') === true
  return (
    `**${loaded.fileName}** — ${plural(loaded.notes?.length ?? 0, 'note')}, one row each` +
    (skipped.length === 0
      ? ''
      : `; ${plural(skipped.length, 'other file')} not read (${skipped.slice(0, 10).join(', ')}` +
        `${skipped.length > 10 ? ', …' : ''})`) +
    (fileLinks === 0
      ? ''
      : `; ${plural(fileLinks, 'body link')} to a file that is not a note (an image, a PDF) left out`) +
    '. Columns are `title` (the frontmatter’s, else the file name), `file`, ' +
    (nested ? '`folder` (its path under the one read), ' : '') +
    'each frontmatter ' +
    'key, `inline tags` when a body writes `#tags`, `body links` when it links to a note, and ' +
    '`body`, whole; a link is read from `[[name]]` or `[text](file.md)` as the title of the note ' +
    'it names, and a body link that names no row is left out and named, never a refusal. ' +
    `Onto **${declaration.title}** (\`${declaration.name}\`), which holds ${plural(plan.existing, 'row')}.`
  )
}

/** A row's own line of the file — or a note's file name — as the person can go and look at it. */
function problemRows(read: ReadResult, table?: ReadTable): string {
  const failed = read.rows.filter((row) => row.cells === undefined)
  if (failed.length === 0) return ''
  const named = table?.rowNames !== undefined
  const items = table?.keyedBy !== undefined
  return paragraphs(
    section(
      `${plural(failed.length, items ? 'item' : named ? 'note' : 'row')} would not be read`,
      asTable(
        [items ? 'Item' : named ? 'Note' : 'Line', 'Why'],
        failed
          .slice(0, PROBLEM_ROWS)
          .map((row) => [
            table?.rowNames?.[row.line] ?? String(row.line + 1),
            cutShort(row.problem ?? 'It did not type.', LONG_TEXT * 2),
          ]),
      ),
    ),
    failed.length > PROBLEM_ROWS ? `…and ${count(failed.length - PROBLEM_ROWS)} more.` : undefined,
    '**They are left where they are.** Fix the reader or the file and read it again — reading ' +
      'the same file twice offers to take back what it wrote the first time.',
  )
}

/**
 * The body links that named no row, by note (M38 U2) — left out of the rows
 * and said here, since a link in prose is a mention and not a refusal.
 */
export function unlinkedText(read: ReadResult, table?: ReadTable): string | undefined {
  const left = read.rows.flatMap((row) =>
    row.cells === undefined ? [] : (row.unlinked ?? []).map((each) => ({ line: row.line, each })),
  )
  if (left.length === 0) return undefined
  return paragraphs(
    section(
      `${plural(left.length, 'body link')} ${verb(left.length, 'names', 'name')} no row, and ${verb(left.length, 'is', 'are')} left out`,
      asTable(
        ['Note', 'Link', 'Why'],
        left
          .slice(0, PROBLEM_ROWS)
          .map(({ line, each }) => [table?.rowNames?.[line] ?? String(line + 1), each.name, each.reason]),
      ),
    ),
    left.length > PROBLEM_ROWS ? `…and ${count(left.length - PROBLEM_ROWS)} more.` : undefined,
    'Each note is still read. Add the row a link names and read the folder again to fill it.',
  )
}

/**
 * What the format says has to add up, over rows that do not exist yet.
 *
 * **The two counts are separate and neither is folded into the other** (D-138):
 * *would not be read* is a fact about reading the file, *does not add up* is a
 * fact about what it says, and one number for both would be a proof nobody ran.
 */
function proofText(plan: Plan): string {
  const declaration = plan.declaration
  const proof = plan.proof
  if (declaration === undefined || proof === undefined) return ''

  if (declaration.identities.length === 0) {
    return (
      'This format makes no claim, so there is ' +
      'nothing to check these rows against beyond their types.'
    )
  }
  return paragraphs(
    section(
      'What this format claims',
      `${count(proof.proved)} proved · ${count(proof.failed)} failed · ` +
        `${count(proof.unchecked)} unchecked, over the rows above, **before one of them exists**.`,
    ),
    plan.failing.length === 0
      ? undefined
      : asTable(
          ['Line', 'What it fails'],
          plan.failing.slice(0, PROBLEM_ROWS).map((each) => [each.id.replace(/^line /, ''), each.sentences.join(' ')]),
        ),
    plan.failing.length > PROBLEM_ROWS ? `…and ${count(plan.failing.length - PROBLEM_ROWS)} more.` : undefined,
    'That verdict is the declaration’s and not this tool’s: nothing here verifies the import, ' +
      'the document does. `unchecked` is the ordinary answer for a row with nothing in a column ' +
      'a claim names, and a row a claim fails on is still written — a label whose macros ' +
      'come to 61.6 against a printed 62 is a real label.',
  )
}

function priorText(plan: Plan): string | undefined {
  const prior = plan.prior
  if (prior === undefined) return undefined
  return (
    `**This exact file was read on ${instant(prior.readAt)} and wrote ` +
    `${plural(prior.rowCount, 'row')}.** Reading it again adds to them. Call ` +
    `\`supersede_reading\` with \`reading: "${prior.id}"\` first if what you want is to replace ` +
    'them — it takes back exactly those rows and no others.'
  )
}

export function describePlan(loaded: Loaded, plan: Plan): string {
  if (plan.blocked !== undefined) return plan.blocked
  const declaration = plan.declaration
  const resolved = plan.resolved
  if (declaration === undefined || resolved === undefined) return 'No format resolved.'

  const head = loaded.notes !== undefined
    ? notesHead(loaded, declaration, plan)
    : `**${loaded.fileName}** — ${loaded.sheetName === '' ? 'its rows' : `sheet \`${loaded.sheetName}\``}` +
    `${loaded.sheets.length > 1 ? ` of ${count(loaded.sheets.length)} (${loaded.sheets.join(', ')})` : ''}, ` +
    `${plural(loaded.table.rows.length, 'line')}, header on line ` +
    // **Both numbers, because they are not the same number.** A person counts
    // lines from one and `header_row` counts from zero, and a caller that read
    // "line 9" and sent 9 would map the first row of data as the header — a
    // mis-parse with nothing visibly wrong with it.
    `${count(resolved.reading.headerRow + 1)} (\`header_row: ${count(resolved.reading.headerRow)}\`), ` +
    `dates read as ${resolved.reading.dateOrder}. ` +
    `Onto **${declaration.title}** (\`${declaration.name}\`), which holds ` +
    `${plural(plan.existing, 'row')}.`

  if (plan.problems.length > 0) {
    return paragraphs(
      head,
      sourceLine(plan),
      section(
        'This reading will not run',
        asTable(
          ['Key', 'Why'],
          plan.problems.map((problem) => [problem.key ?? '(the reading)', problem.message]),
        ),
      ),
      mappingText(loaded, plan),
      '**Nothing was read.** The fault is in the reader rather than in four hundred rows, ' +
        'which is why it is said once and here.',
    )
  }

  if (plan.broken.length > 0) {
    return paragraphs(
      head,
      section(
        'A line breaks a row constraint',
        plan.broken.slice(0, 20).map((each) => `- ${each}`).join('\n') +
          (plan.broken.length > 20 ? `\n- and ${String(plan.broken.length - 20)} more` : ''),
      ),
      mappingText(loaded, plan),
      '**Nothing was read.** A reading is written whole or not at all. A line that breaks a ' +
        'rule the format declares is a line the reader read wrongly or a rule that is wrong, ' +
        'and neither is something to write past.',
    )
  }

  if (plan.repeated.length > 0) {
    return paragraphs(
      head,
      section(
        'A unique column would repeat a value',
        plan.repeated.map((each) => `- ${each}`).join('\n'),
      ),
      mappingText(loaded, plan),
      '**Nothing was read.** A reading is written whole or not at all, and these lines would ' +
        'hold a value another row already holds. If the file is a corrected export of one read ' +
        'before, `supersede_reading` takes the first reading back.',
    )
  }

  if (plan.dangling.length > 0) {
    return paragraphs(
      head,
      section('A link points at nothing', plan.dangling.join(' ')),
      mappingText(loaded, plan),
      '**Nothing was read.** A `fixed` link names one row that every line of this file belongs ' +
        'to, so it has to name a row that exists — by its id, or by its name when that is ' +
        'unique. `format_rows` on the format it points at lists them.',
    )
  }

  if (headerRefuses(plan)) {
    const header = plan.header
    return paragraphs(
      head,
      section(
        'The header row will not read',
        header?.read.problem ?? header?.dangling.join(' ') ?? 'It did not type.',
      ),
      mappingText(loaded, plan),
      headerText(loaded, plan),
      '**Nothing was read.** Every line belongs to the header row, so lines whose header did ' +
        'not read have nothing to belong to. Point `header.cells` at the right cell, or fix the ' +
        'value in `header.fixed`.',
    )
  }

  const read = plan.read
  if (read === undefined) return 'Nothing was read.'
  const typed = read.rows.filter((row) => row.cells !== undefined)
  const again = plan.again
  // A read again shows only the rows it writes: the changed and the added.
  const staged = stagedRows(read).filter(
    (_, at) => again === undefined || again.update[at] === true || again.matched[at] === undefined,
  )

  return paragraphs(
    head,
    sourceLine(plan),
    mappingText(loaded, plan),
    again !== undefined
      ? againText(plan, again)
      : section(
      'What would be written',
      `${plural(typed.length, 'row')}` +
        `${typed.length === 0 ? '. **Nothing types**, so there is nothing to write.' : '.'}` +
        // Every line accounted for (M34 U3, D-396), so none is dropped quietly.
        (plan.lines === undefined ? '' : ` Every line of the file: ${tallySentence(plan.lines)}`) +
        // Nothing to find a row by, said once and nothing guessed (M50 U3, D-224).
        (plan.unkeyed === undefined || typed.length === 0 ? '' : ` ${plan.unkeyed}`),
    ),
    staged.length === 0
      ? undefined
      : staged
          .slice(0, STORED_ROWS)
          .map((row) => rowBlock(declaration, plan.shown.get(row.id) ?? row, plan.units, undefined, undefined, LONG_TEXT))
          .join('\n\n'),
    staged.length > STORED_ROWS
      ? `…and ${count(staged.length - STORED_ROWS)} more, each read the same way. Every value ` +
        'above is what would be stored, after the declaration’s own types, bounds and units were ' +
        'applied to what the file says.'
      : undefined,
    headerText(loaded, plan),
    problemRows(read, loaded.table),
    unlinkedText(read, loaded.table),
    proofText(plan),
    headerProofText(plan),
    priorText(plan),
    auditText(plan.audits, true),
  )
}

/**
 * The header row as it would be stored, with the cell each key came from.
 *
 * The position and the text the file shows there, side by side — `row -1,
 * column 0: 19000.00₪` — because a position is only checkable beside what is at
 * it, and the one wrong answer that parses is the cell next door.
 */
function headerText(loaded: Loaded, plan: Plan): string | undefined {
  const header = plan.resolved?.reading.header
  const read = plan.header
  if (header === undefined) return undefined
  const rows = [
    ...header.cells.map((each) => {
      const row = positionRow(loaded.table, each.row)
      const cell = row === undefined ? undefined : loaded.table.rows[row]?.[each.index]
      return [
        each.key,
        `row ${String(each.row)}${row !== undefined && row !== each.row ? ` (line ${String(row + 1)})` : ''}, column ${String(each.index)}`,
        cell === undefined || cell.kind === 'empty' ? '(empty)' : cell.text,
      ]
    }),
    ...header.fixed.map((each) => [each.key, 'fixed for the file', each.value]),
  ]
  return paragraphs(
    section(
      `The header row, one row of ${header.format}`,
      asTable(['Key', 'From', 'The file shows'], rows),
    ),
    read?.read.cells === undefined
      ? undefined
      : `Every line's \`${header.link}\` will point at it — shown above as ${PENDING_HEADER}, ` +
        'because it is written first, in the same transaction, and has no id until then.',
  )
}

/** What the header format says has to add up — the printed total against the lines. */
function headerProofText(plan: Plan): string | undefined {
  const header = plan.header
  if (header === undefined || header.read.cells === undefined) return undefined
  if (header.verdicts.length === 0) {
    return (
      `${header.declaration.title} makes no claim, so the header row is ` +
      'written and not checked against its lines. An aggregate over them and a claim ' +
      '(`lines_total = printed_total`) is what makes it a check.'
    )
  }
  return section(
    `What ${header.declaration.title} claims`,
    header.verdicts
      .map((each) => `- ${verdictSentence(each.identity, each.verdict)}`)
      .join('\n') +
      '\n\nOver the lines above, **before one of them exists** — and like a line a claim ' +
      'fails on, a header that fails is still written: a statement whose lines miss its printed ' +
      'total is a real statement, and the failure is what the person needs to see.',
  )
}

export function applyPlan(document: Document, loaded: Loaded, plan: Plan): string {
  if (plan.blocked !== undefined) return plan.blocked
  const declaration = plan.declaration
  const resolved = plan.resolved
  const read = plan.read
  if (declaration === undefined || resolved === undefined || read === undefined) {
    return describePlan(loaded, plan)
  }
  if (
    plan.problems.length > 0 ||
    plan.dangling.length > 0 ||
    plan.repeated.length > 0 ||
    plan.broken.length > 0 ||
    headerRefuses(plan)
  ) {
    return describePlan(loaded, plan)
  }

  const rows = stagedRows(read).map((row) => row.cells)
  if (rows.length === 0) return describePlan(loaded, plan)
  // A source read again with nothing changed in it writes nothing (D-408).
  if (plan.again !== undefined && !planChanges(plan, plan.removeGone)) return describePlan(loaded, plan)

  const formats = indexOf(listFormats(document.db))
  const intake = recordIntake(
    document.db,
    intakeRequestOf(
      plan,
      declaration,
      resolved.reading,
      loaded.table,
      { name: loaded.fileName, hash: loaded.hash, removeGone: plan.removeGone },
      Date.now(),
      formats,
    ),
  )

  const failed = read.rows.filter((row) => row.cells === undefined).length

  return paragraphs(
    intake.again === undefined
      ? `**${plural(intake.rowCount, 'row')} written from ${loaded.fileName}** onto ` +
        `${declaration.title}, which now holds ` +
        `${plural(rowCountOf(document.db, declaration), 'row')}.`
      : (plan.again?.readBefore === false
          ? `**${loaded.fileName} read** onto ${declaration.title}, its lines found ${keySentence(plan.again.key)}: `
          : `**${loaded.fileName} read again** onto ${declaration.title}: `) +
        `${againWritten(intake.again)} ` +
        `${declaration.title} now holds ${plural(rowCountOf(document.db, declaration), 'row')}.`,
    plan.header === undefined || intake.headerRowId === undefined
      ? undefined
      : `**And one row of ${plan.header.declaration.title}**, \`${intake.headerRowId}\`, which every ` +
        'one of those rows points at.',
    failed === 0
      ? undefined
      : `${plural(failed, 'row')} ${verb(failed, 'was', 'were')} left where ${verb(failed, 'it is', 'they are')} — ` +
        'the lines and the reasons are in the dry run above.',
    plan.lines === undefined ? undefined : `Every line of the file: ${tallySentence(plan.lines)}`,
    unlinkedText(read, loaded.table),
    proofText(plan),
    headerProofText(plan),
    auditText(auditWritten(document.db, [{ declaration, reading: resolved.reading }], formats), false),
    intake.again !== undefined || plan.key.kind !== 'NONE'
      ? `The document remembers which row each line of ${loaded.fileName} is, under the reading ` +
        `\`${intake.id}\`, so reading it again updates them, adds what is new and names what is gone.`
      : `The document remembers which rows came from that file, under the reading \`${intake.id}\`. ` +
        '`supersede_reading` takes exactly those rows back and keeps the reader, so reading a ' +
        'corrected export is one call rather than a cleanup' +
        (intake.headerRowId === undefined ? '.' : ', and it takes the header row back with them.'),
  )
}
