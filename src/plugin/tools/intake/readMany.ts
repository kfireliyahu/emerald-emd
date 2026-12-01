/** Many files in one call (M34 U2, D-395): each read as one would be, refused or written as one batch. Split from tools/intake.ts (M67 U9, DUP-27). */

import { planBatch, writeBatch, type BatchFile } from '@/data/intake/batchReading.ts'
import { lineCounts, planWrites } from '@/data/intake/readingPlan.ts'
import { listFormats, rowCountOf } from '@/data/repositories/formatRepository.ts'
import { indexOf } from '@/data/repositories/formatJoinRepository.ts'
import { tallySentence, type FormatAudit } from '@/domain/format/audit.ts'
import type { FormatDeclaration } from '@/domain/format/declaration.ts'
import { type Document } from '../../document.ts'
import { count, paragraphs, plural, section, table as asTable } from '../../format.ts'
import { resolveWritable } from '../formats/record.ts'
import { ToolInputError, optionalString, requireString, type Args } from '../tool.ts'
import { asItems, documentUnits, itemsFrom, type Loaded, loadFile, withNotesAcross } from './file.ts'
import { type Resolved, resolveReading } from './reading.ts'
import { againWritten, auditText, describePlan, type Plan, planFrom, refusedPlan, removeGoneFrom, unlinkedText } from './readOne.ts'

// --- many files in one call (M34 U2, D-395) ---------------------------------

/** Files one call reads. A folder of exports, not an archive. */
const FILES_MAX = 50

/** One file of the call, with the format it goes onto and its own mapping arguments. */
interface Asked {
  readonly loaded: Loaded
  readonly format: string
  readonly args: Args
}

/** What the call asked for: one file from the top-level arguments, or each of `files`. */
export async function askedFrom(args: Args): Promise<readonly Asked[]> {
  const files = args['files']
  // An item's unit is one the document knows (M38 U4), so it is asked once.
  const entries = Array.isArray(files) ? (files as unknown[]) : [args]
  const wantsItems = entries.some((each) => typeof each === 'object' && each !== null && (each as Args)['items'] != null)
  const units = wantsItems ? await documentUnits(requireString(args, 'path')) : []
  const load = async (one: Args): Promise<Loaded> => {
    const loaded = await loadFile(requireString(one, 'file'), optionalString(one, 'sheet'), one['recursive'] === true)
    const items = itemsFrom(one)
    return items === undefined ? loaded : asItems(loaded, items.from, items.under, units)
  }
  if (files === undefined || files === null) {
    const format = requireString(args, 'format')
    return withNotesAcross([{ loaded: await load(args), format, args }])
  }
  if (args['file'] !== undefined || args['format'] !== undefined) {
    throw new ToolInputError(
      'Send `files`, or `format` and `file` for one file — not both. In `files`, each entry names its own.',
    )
  }
  if (!Array.isArray(files) || files.length === 0) {
    throw new ToolInputError('`files` must be a list of `{ file, format }`, with at least one in it.')
  }
  if (files.length > FILES_MAX) {
    throw new ToolInputError(`${String(files.length)} files is more than the ${String(FILES_MAX)} this reads in one call.`)
  }
  const loaded = await Promise.all(
    files.map(async (each: unknown) => {
      if (typeof each !== 'object' || each === null || Array.isArray(each)) {
        throw new ToolInputError('Each entry of `files` is an object: `{ file, format }`, and any columns it needs.')
      }
      const one = each as Args
      const format = requireString(one, 'format')
      return { loaded: await load(one), format, args: one }
    }),
  )
  return withNotesAcross(loaded)
}

export interface Batch {
  /** Each file's plan, at its position in `files`. */
  readonly plans: readonly Plan[]
  /** Positions in `files`, in the order they are read. */
  readonly order: readonly number[]
  /** What `writeBatch` takes: the files that resolved, in the order given. */
  readonly files: readonly BatchFile[]
  /** What the engine would see once the lot is written (M34 U3, D-396). */
  readonly audits: readonly FormatAudit[]
}

export function batchOf(document: Document, asked: readonly Asked[]): Batch {
  const formats = indexOf(listFormats(document.db))
  const plans: Plan[] = []
  const ready: { at: number; declaration: FormatDeclaration; resolved: Resolved; existing: number }[] = []
  const found = asked.map((one) => resolveWritable(document, one.format))
  // Every folder of notes the call reads, by the titles it writes onto its format.
  const written = asked.flatMap((one, at) => {
    const each = found[at]
    return each === undefined || 'refusal' in each || one.loaded.notes === undefined || one.loaded.items !== undefined
      ? []
      : [{ at, format: each.format.declaration.name, names: new Set(one.loaded.notes.map((note) => note.title)) }]
  })
  for (const [at, one] of asked.entries()) {
    const each = found[at]
    if (each === undefined) continue
    if ('refusal' in each) {
      plans[at] = refusedPlan(each.refusal)
      continue
    }
    const declaration = each.format.declaration
    // A file's own notes count too: a link between two notes of one folder is
    // filled (M38 U4). A folder's items go back to the format its notes are
    // read onto in this call.
    const items = one.loaded.items
    const notesAt = items === undefined ? -1 : asked.findIndex((other, k) => k !== at && other.loaded.items === undefined && other.loaded.fileName === items.source)
    const notesFormat = notesAt === -1 ? undefined : found[notesAt]
    const parent = notesFormat === undefined || 'refusal' in notesFormat ? undefined : notesFormat.format.declaration.name
    ready.push({
      at,
      declaration,
      resolved: resolveReading(document, declaration, one.loaded, one.args, formats, written, parent),
      existing: rowCountOf(document.db, declaration),
    })
  }

  const files: BatchFile[] = ready.map((each) => {
    const loaded = asked[each.at]?.loaded
    const one = asked[each.at]
    return {
      name: loaded?.fileName ?? '',
      hash: loaded?.hash ?? '',
      table: loaded?.table ?? { rows: [], columnCount: 0 },
      declaration: each.declaration,
      reading: each.resolved.reading,
      removeGone: one === undefined ? false : removeGoneFrom(one.args),
    }
  })
  const planned = planBatch(document.db, files, formats, Date.now())
  for (const [k, each] of ready.entries()) {
    const plan = planned.plans[k]
    plans[each.at] =
      plan === undefined
        ? refusedPlan('Not read.')
        : planFrom(plan, each.declaration, each.resolved, each.existing, files[k]?.removeGone === true)
  }
  const order = planned.order.flatMap((k) => (ready[k] === undefined ? [] : [ready[k].at]))
  const refused = asked.flatMap((_, at) => (ready.some((each) => each.at === at) ? [] : [at]))
  return { plans, order: [...order, ...refused], files, audits: planned.audits }
}

/** Every file may be written — the batch is written whole or not at all. */
export function batchRefuses(batch: Batch): boolean {
  return batch.plans.some((plan) => !planWrites(plan))
}

export function describeBatch(asked: readonly Asked[], batch: Batch): string {
  const rows = batch.order.map((at, step) => {
    const plan = batch.plans[at]
    const counts = plan === undefined ? { typed: 0, failed: 0 } : lineCounts(plan)
    return [
      String(step + 1),
      asked[at]?.loaded.fileName ?? '',
      plan?.declaration?.title ?? asked[at]?.format ?? '',
      plan !== undefined && planWrites(plan) ? count(counts.typed) : 'refused',
      count(counts.failed),
    ]
  })
  const refused = batch.order.filter((at) => {
    const plan = batch.plans[at]
    return plan === undefined || !planWrites(plan)
  })
  const typed = batch.plans.reduce((sum, plan) => sum + lineCounts(plan).typed, 0)

  return paragraphs(
    section(
      `${plural(asked.length, 'file')}, read in the order their links need`,
      asTable(['Read', 'File', 'Onto', 'Rows', 'Lines refused'], rows),
    ),
    refused.length > 0
      ? `**Nothing will be written.** The files are written whole or not at all, and ` +
          `${refused.map((at) => asked[at]?.loaded.fileName ?? '').join(', ')} ` +
          'cannot be — each says why below.'
      : `**${plural(typed, 'row')} from ${plural(asked.length, 'file')}**, each file read after the ` +
          'ones its links point into, so a line can name a row from a file above it. A line ' +
          'refused is named under its file, by line; the rest of that file is written.',
    ...batch.order.map((at) => {
      const one = asked[at]
      const plan = batch.plans[at]
      return one === undefined || plan === undefined ? undefined : `---\n\n${describePlan(one.loaded, plan)}`
    }),
    batch.audits.length === 0 ? undefined : `---\n\n${auditText(batch.audits, true) ?? ''}`,
  )
}

export function applyBatch(document: Document, asked: readonly Asked[], batch: Batch): string {
  if (batchRefuses(batch)) return describeBatch(asked, batch)
  const formats = indexOf(listFormats(document.db))
  const written = writeBatch(document.db, batch.files, formats, Date.now())
  if (written.intakes.some((each) => each === undefined)) {
    return paragraphs('**Nothing was written.** Between the preview and now, this document stopped agreeing.', describeBatch(asked, batch))
  }
  const rows = written.order.map((k) => {
    const intake = written.intakes[k]
    const plan = written.plans[k]
    return [
      batch.files[k]?.name ?? '',
      batch.files[k]?.declaration.title ?? '',
      count(intake?.rowCount ?? 0),
      count(plan === undefined ? 0 : lineCounts(plan).failed),
      `\`${intake?.id ?? ''}\``,
    ]
  })
  const total = written.intakes.reduce((sum, each) => sum + (each?.rowCount ?? 0), 0)
  return paragraphs(
    `**${plural(total, 'row')} written from ${plural(written.intakes.length, 'file')}**, in this order:`,
    asTable(['File', 'Onto', 'Rows written', 'Lines refused', 'Reading'], rows),
    ...written.order.map((k) => {
      const lines = written.plans[k]?.lines
      return lines === undefined ? undefined : `${batch.files[k]?.name ?? ''}: ${tallySentence(lines)}`
    }),
    ...written.order.map((k) => {
      const again = written.intakes[k]?.again
      return again === undefined ? undefined : `${batch.files[k]?.name ?? ''}: ${againWritten(again)}`
    }),
    ...written.order.map((k) => {
      const read = written.plans[k]?.read
      return read === undefined ? undefined : unlinkedText(read, batch.files[k]?.table)
    }),
    auditText(written.audits, false),
    'A refused line is left where it is — the dry run named each one. `supersede_reading` with a ' +
      'reading above takes back exactly what that file wrote, and keeps its reader.',
  )
}
