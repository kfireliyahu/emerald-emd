/**
 * Stored mapping templates for label-value documents (the first rung of the reading ladder).
 * Unlike a spreadsheet mapping (`importMappingRepository.ts`), edited in place, a template is
 * superseded: last year's slips still need the map that read them. A template that no longer
 * decodes is skipped, and the ladder falls to the next rung.
 */

import { stringListOf } from '@/domain/format/stringList.ts'
import { decodeEach, integerOf, objectOf } from './cells.ts'
import type { ColumnRoleId } from '@/domain/model/columnRoles.ts'
import type { Database } from 'sql.js'

import { newId } from '@/core/id.ts'
import {
  DERIVED_BY,
  TEMPLATE_KINDS,
  carryPinnedFields,
  type DerivedBy,
  type DeductionAnchor,
  type DocumentTemplate,
  type FieldAnchor,
  type TemplateAnchors,
  type TemplateKind,
} from '@/domain/model/templates.ts'
import { columnRoleIds } from './columnRoleRepository.ts'
import { query } from '../db/database.ts'
import { declared, instantOf, millisOf } from '../packs/ledger/tables.ts'
import { insertRows, updateRow } from './formatRowRepository.ts'

interface SaveTemplateInput {
  readonly kind: TemplateKind
  readonly name: string
  readonly labelSignature: string
  readonly anchors: TemplateAnchors
  readonly derivedBy: DerivedBy
  /**
   * Whether a person has agreed to it. False until the confirm surface says so — a seed shipped
   * with the app too — and `readableTemplates` hands out none that are false.
   */
  readonly confirmed?: boolean | undefined
}

const SELECT = `SELECT id, kind, name, label_signature, anchors, derived_by, confirmed,
                       pinned_fields, version, superseded, last_used, use_count
                  FROM fmt_document_template
                 WHERE state IN ('CURRENT', 'SUPERSEDED')`

const CURRENT = " AND state = 'CURRENT'"

/** Most recently used first, then the newest version — the same order the mappings list takes. */
const ORDER = " ORDER BY COALESCE(last_used, '') DESC, version DESC, name"

/** Every current template, confirmed or not. What the formats screen lists (D-148). */
export function listTemplates(db: Database, kind?: TemplateKind): readonly DocumentTemplate[] {
  const filter = kind === undefined ? '' : ' AND kind = ?'
  const parameters = kind === undefined ? [] : [kind]
  return decodeAll(db, query(db, SELECT + CURRENT + filter + ORDER, parameters))
}

/**
 * The templates the first rung may execute: current and confirmed. Gated here, since no caller
 * has a reason to want the other set unattended.
 */
export function readableTemplates(db: Database, kind: TemplateKind): readonly DocumentTemplate[] {
  return decodeAll(db, query(db, `${SELECT}${CURRENT} AND kind = ? AND confirmed IS NOT NULL${ORDER}`, [kind]),
  )
}

export function findTemplateById(db: Database, id: string): DocumentTemplate | undefined {
  return decodeAll(db, query(db, `${SELECT} AND id = ?`, [id]))[0]
}

/** The current template for exactly this signature, confirmed or not. */
export function findTemplateBySignature(
  db: Database,
  kind: TemplateKind,
  signature: string,
): DocumentTemplate | undefined {
  return decodeAll(db, query(db, `${SELECT}${CURRENT} AND kind = ? AND label_signature = ?${ORDER}`, [
      kind,
      signature,
    ]),
  )[0]
}

/**
 * Store a derived template, superseding the one for this format: never an update, so the map a
 * paycheck was read with survives. Pinned fields (`carryPinnedFields`) and the format's name
 * come across; the new one is unconfirmed even if the old was, as its anchors are new.
 */
export function saveTemplate(
  db: Database,
  input: SaveTemplateInput,
  now: number,
): DocumentTemplate {
  const previous = findTemplateBySignature(db, input.kind, input.labelSignature)

  const anchors = previous === undefined ? input.anchors : carryPinnedFields(previous, input.anchors)
  const pinnedFields = previous?.pinnedFields ?? []
  const version = (previous?.version ?? 0) + 1
  const name = previous === undefined ? input.name : previous.name

  const templates = declared(db, 'document_template')
  if (previous !== undefined) {
    updateRow(db, templates, previous.id, { state: 'SUPERSEDED', superseded: instantOf(now) })
  }

  const template: DocumentTemplate = {
    id: newId(),
    kind: input.kind,
    name,
    labelSignature: input.labelSignature,
    anchors,
    derivedBy: input.derivedBy,
    confirmedAt: input.confirmed === true ? now : undefined,
    pinnedFields,
    version,
    supersededAt: undefined,
    lastUsedAt: undefined,
    useCount: 0,
  }

  insertRows(
    db,
    templates,
    [
      {
        name: template.name,
        kind: template.kind,
        label_signature: template.labelSignature,
        anchors: JSON.stringify(template.anchors),
        derived_by: template.derivedBy,
        confirmed: template.confirmedAt === undefined ? null : instantOf(template.confirmedAt),
        pinned_fields: JSON.stringify(template.pinnedFields),
        version: template.version,
        state: 'CURRENT',
        use_count: 0,
      },
    ],
    [template.id],
  )

  return template
}

/** What the user calls this format. Set at the confirm step, changed on the formats screen. */
export function renameTemplate(db: Database, id: string, name: string, _now: number): void {
  updateRow(db, declared(db, 'document_template'), id, { name })
}

/**
 * Move a field to where it actually is: the anchor is replaced and pinned, so the next
 * derivation carries the correction forward.
 */
export function correctTemplateField(
  db: Database,
  id: string,
  anchor: FieldAnchor,
  _now: number,
): DocumentTemplate | undefined {
  const template = findTemplateById(db, id)
  if (template === undefined) return undefined

  const anchors = replaceAnchor(template.anchors, anchor)
  const pinnedFields = template.pinnedFields.includes(anchor.field)
    ? template.pinnedFields
    : [...template.pinnedFields, anchor.field]

  updateRow(db, declared(db, 'document_template'), id, {
    anchors: JSON.stringify(anchors),
    pinned_fields: JSON.stringify(pinnedFields),
  })

  return { ...template, anchors, pinnedFields }
}

/**
 * What the person said this format's deduction rows are — the one answer, not location, this
 * file stores (D-145): what a row is cannot be derived or checked by arithmetic (D-132). Pinned
 * through `correctTemplateField`'s list, so a re-derivation carries it. Rows the template does
 * not have are ignored, not appended.
 */
export function nameDeductionRows(
  db: Database,
  id: string,
  named: ReadonlyMap<string, string>,
  _now: number,
): DocumentTemplate | undefined {
  const template = findTemplateById(db, id)
  if (template === undefined) return undefined
  if (named.size === 0) return template

  // A fund report has no rows to name: its template is single figures, and there
  // is nothing on it that is an answer rather than a location (D-145 is about
  // the payslip's deductions table specifically).
  if (template.anchors.shape !== 'payslip') return template

  const payslip = template.anchors
  let changed = false
  const deductions = payslip.deductions.map((row) => {
    const wanted = named.get(row.field)
    if (wanted === undefined || wanted === row.deductionTypeId) return row
    changed = true
    return { ...row, deductionTypeId: wanted }
  })
  if (!changed) return template

  const anchors: TemplateAnchors = { ...payslip, deductions }
  const pinnedFields = [...template.pinnedFields]
  for (const row of deductions) {
    if (row.deductionTypeId === undefined) continue
    if (!pinnedFields.includes(row.field)) pinnedFields.push(row.field)
  }

  updateRow(db, declared(db, 'document_template'), id, {
    anchors: JSON.stringify(anchors),
    pinned_fields: JSON.stringify(pinnedFields),
  })

  return { ...template, anchors, pinnedFields }
}

/** Record that a template read a document — on commit, never on preview, as `recordMappingUse`. */
export function recordTemplateUse(db: Database, id: string, now: number): void {
  db.run('UPDATE fmt_document_template SET last_used = ?, use_count = use_count + 1 WHERE id = ?', [
    instantOf(now),
    id,
  ])
}

/** Soft, like everything else here: nothing is auto-deleted and history is kept. */
export function deleteTemplate(db: Database, id: string, _now: number): void {
  updateRow(db, declared(db, 'document_template'), id, { state: 'REMOVED' })
}

// --- Encoding ---------------------------------------------------------------

function replaceAnchor(anchors: TemplateAnchors, anchor: FieldAnchor): TemplateAnchors {
  const isDeduction =
    anchors.shape === 'payslip' && anchors.deductions.some((row) => row.field === anchor.field)

  if (!isDeduction) {
    const fields = anchors.fields.some((field) => field.field === anchor.field)
      ? anchors.fields.map((field) => (field.field === anchor.field ? anchor : field))
      : [...anchors.fields, anchor]
    return { ...anchors, fields }
  }
  if (anchors.shape !== 'payslip') return anchors

  // A deduction row keeps the column shape it was read with unless the
  // correction states one: the user is moving a label, and where the basis
  // column sits is not what they were asked about.
  const deductions = anchors.deductions.map((row) =>
    row.field === anchor.field ? { ...row, ...anchor } : row,
  )
  return { ...anchors, deductions }
}

const VALID_KINDS: ReadonlySet<string> = new Set<string>(TEMPLATE_KINDS)
const VALID_DERIVED_BY: ReadonlySet<string> = new Set<string>(DERIVED_BY)

/**
 * What this document calls a column role, per table (D-213), read once per decode: a stored
 * template may name a role a document added (D-208), which the `const` would drop.
 */
interface TableVocabularies {
  readonly deposit: readonly string[]
}

function vocabularies(db: Database): TableVocabularies {
  return {
    deposit: columnRoleIds(db, 'DEPOSIT'),
  }
}

function decodeAll(
  db: Database,
  rows: readonly Record<string, unknown>[],
): readonly DocumentTemplate[] {
  const vocabulary = vocabularies(db)
  return decodeEach(rows, (row) => decode(row, vocabulary))
}

function decode(
  row: Record<string, unknown>,
  vocabulary: TableVocabularies,
): DocumentTemplate | undefined {
  const kind = String(row['kind'])
  const derivedBy = String(row['derived_by'])
  if (!VALID_KINDS.has(kind) || !VALID_DERIVED_BY.has(derivedBy)) return undefined

  const anchors = decodeAnchors(row['anchors'], vocabulary)
  if (anchors === undefined) return undefined

  // Kind and shape must agree — two records of one fact. A payslip reader handed a report's
  // anchors finds nothing and stores a template never right; skipped, to the next rung.
  if (SHAPE_OF_KIND[kind as TemplateKind] !== anchors.shape) return undefined

  const version = integerOf(row['version'])
  if (version === undefined) return undefined

  return {
    id: String(row['id']),
    kind: kind as TemplateKind,
    name: String(row['name'] ?? ''),
    labelSignature: String(row['label_signature'] ?? ''),
    anchors,
    derivedBy: derivedBy as DerivedBy,
    confirmedAt: millisOf(row['confirmed']),
    pinnedFields: stringListOf(row['pinned_fields']) ?? [],
    version,
    supersededAt: millisOf(row['superseded']),
    lastUsedAt: millisOf(row['last_used']),
    useCount: Number(row['use_count'] ?? 0),
  }
}

/** Which anchor shape each kind is stored with. One row's two names for itself. */
const SHAPE_OF_KIND: Readonly<Record<TemplateKind, TemplateAnchors['shape']>> = {
  PAYSLIP: 'payslip',
  FUND_REPORT: 'fundReport',
}

/**
 * A template with no anchors does not decode: it would match, read nothing, fail and re-derive,
 * indistinguishable from a format that changed.
 */
function decodeAnchors(
  value: unknown,
  vocabulary: TableVocabularies,
): TemplateAnchors | undefined {
  const parsed = objectOf(value)
  if (parsed === undefined) return undefined

  if (parsed['shape'] === 'fundReport') {
    const fields = decodeAnchorList(parsed['fields'])
    if (fields.length === 0) return undefined
    const table = decodeTable(parsed['depositTable'], vocabulary.deposit)
    return { shape: 'fundReport', fields, ...(table === undefined ? {} : { depositTable: table }) }
  }
  if (parsed['shape'] !== 'payslip') return undefined

  const fields = decodeAnchorList(parsed['fields'])
  const deductions = decodeDeductionList(parsed['deductions'])

  if (fields.length === 0 && deductions.length === 0) return undefined
  return { shape: 'payslip', fields, deductions }
}

/**
 * A rows-with-no-labels table: its heading anchor and column order (D-153, D-188). Without this
 * decode a report's deposit table silently read back as no rows. Both halves or neither, as
 * `anchorDepositTable` writes it.
 */
function decodeTable(
  value: unknown,
  roles: readonly string[],
): { readonly header: FieldAnchor; readonly columns: readonly { readonly index: number; readonly role: ColumnRoleId }[] } | undefined {
  // Already parsed — `objectOf` takes the JSON *string* the column holds,
  // and this is a value inside it.
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const parsed = value as Record<string, unknown>

  const header = decodeAnchor(parsed['header'])
  if (header === undefined) return undefined

  const raw = parsed['columns']
  if (!Array.isArray(raw)) return undefined

  const known = new Set<string>(roles)
  const columns: { readonly index: number; readonly role: ColumnRoleId }[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const record = entry as Record<string, unknown>
    const index = integerOf(record['index'])
    const role = record['role']
    if (index === undefined || index < 0) continue
    if (typeof role !== 'string' || !known.has(role)) continue
    columns.push({ index, role })
  }

  return columns.length === 0 ? undefined : { header, columns }
}

function decodeAnchorList(value: unknown): readonly FieldAnchor[] {
  if (!Array.isArray(value)) return []
  const anchors: FieldAnchor[] = []
  for (const entry of value) {
    const anchor = decodeAnchor(entry)
    if (anchor !== undefined) anchors.push(anchor)
  }
  return anchors
}

function decodeDeductionList(value: unknown): readonly DeductionAnchor[] {
  if (!Array.isArray(value)) return []
  const rows: DeductionAnchor[] = []
  for (const entry of value) {
    const anchor = decodeAnchor(entry)
    if (anchor === undefined) continue
    const record = entry as Record<string, unknown>
    // A flag that is not `true` is false: an older row reads as the narrow case, which cannot
    // invent an employer figure. A stored type id is checked by the review ladder, not here,
    // since a type can be deleted after decoding.
    const named = record['deductionTypeId']
    rows.push({
      ...anchor,
      hasEmployerColumn: record['hasEmployerColumn'] === true,
      hasBasisColumn: record['hasBasisColumn'] === true,
      ...(typeof named === 'string' && named !== '' ? { deductionTypeId: named } : {}),
    })
  }
  return rows
}

/** One anchor, or nothing: without its label or field there is nothing to look for, and the field reads missing. */
function decodeAnchor(entry: unknown): FieldAnchor | undefined {
  if (typeof entry !== 'object' || entry === null) return undefined
  const record = entry as Record<string, unknown>

  const field = record['field']
  const label = record['label']
  const occurrence = integerOf(record['occurrence'])
  const derivedLine = integerOf(record['derivedLine'])
  if (typeof field !== 'string' || field === '') return undefined
  if (typeof label !== 'string' || label === '') return undefined
  if (occurrence === undefined || occurrence < 0) return undefined

  return { field, label, occurrence, derivedLine: derivedLine ?? 0 }
}
