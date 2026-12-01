import type { Database } from 'sql.js'

import type { Money } from '@/core/money.ts'
import { verifyRunningBalance, type BalanceCheck } from '@/domain/bankImport.ts'
import type { Direction as DraftDirection, DraftMapping, DraftTransaction } from '@/domain/model/importing.ts'
import {
  peekAccountForImport,
  resolveAccountForImport,
  type Account,
  type AccountKind,
} from '../repositories/accountRepository.ts'
import { ledgerLanguageOf } from '../packs/ledger/pack.ts'
import { listMappings } from '../repositories/importMappingRepository.ts'
import { acceptAllNew } from '../repositories/stagedRowRepository.ts'
import { accountsHoldingRows, existingNaturalKeys, type RowsHeld } from '../repositories/transactionRepository.ts'
import { allParsed, applyMapping, bankRowsOf, leaveOut, type ParsedRow } from './apply.ts'
import { commitSession, type CommitResult } from './commit.ts'
import { guessMapping, missingRequiredRoles } from './guess.ts'
import { defaultMappingName, statedCardLast4 } from './mappingName.ts'
import { assignNaturalKeys } from './naturalKey.ts'
import { findPrintedTotal, reconcileRows, type PrintedTotal } from './printedTotal.ts'
import type { SheetCell, SheetTable, SheetWorkbook } from './sheetTable.ts'
import { statementSections } from './sections.ts'
import { computeHeaderSignature, matchSavedMapping } from './signature.ts'
import { stageImport } from './stage.ts'

/**
 * Statements read in a batch and written with one Write. A sheet is read and judged, nothing
 * written: a row already in the document is known by its natural key, so only the checks — the
 * printed total and a bank file's running balance — and failed rows ask for a look. A failed
 * row is fixed by correcting the cell, so the mapping parses it like any other. Write stages,
 * accepts what is new and commits, as `import_statement` does (D-100, D-227). The account is a
 * request until `writeSheets`, since resolving one can create it.
 */

/** Which account a sheet goes to, as `resolveAccountForImport` takes it. */
interface AccountRequest {
  readonly boundAccountId: string | undefined
  readonly last4: string | undefined
  readonly fallbackName: string
  readonly kind: AccountKind
  /**
   * A person said these rows go where the request points though another account holds some —
   * *Keep apart*. Absent, such an overlap stops the sheet and asks.
   */
  readonly separate?: boolean | undefined
}

export interface StatementSheet {
  /** Unique within a batch: the file's, and the sheet's index after it. */
  readonly id: string
  readonly fileName: string
  readonly fileHash: string
  /** The sheet as the file had it. Corrections are applied over it, never into it. */
  readonly table: SheetTable
  readonly mapping: DraftMapping
  /** The saved mapping that read it, when it was a stored one. */
  readonly mappingId: string | undefined
  readonly account: AccountRequest
  /** Row index → column index → what the cell says, typed by a person. */
  readonly corrections: ReadonlyMap<number, ReadonlyMap<number, string>>
  /** Rows a person skipped from this read, by index (D-540) — never the reader's. */
  readonly skipped?: ReadonlySet<number> | undefined
  /**
   * **One card of a section whose card column holds several** (D-578):
   * only the rows of `only` are this sheet's, and `rest` takes the rows with no
   * card and the rows that did not read, so each is counted once.
   */
  readonly card?: { readonly only: string; readonly rest: boolean } | undefined
}

/**
 * What reading a workbook came to: sheets a stored reader knows, or a new layout. `rest` is
 * every other sheet holding transactions in an unknown layout — kept, as a second card is often
 * a second sheet (D-578).
 */
type WorkbookRead =
  | { readonly kind: 'sheets'; readonly sheets: readonly StatementSheet[]; readonly rest: readonly SheetTable[] }
  | { readonly kind: 'new-layout' }

/**
 * Every sheet a saved mapping fits exactly, read with it; a close match is a new layout, asked
 * in the mapper. An unfitted sheet waits in `rest` if it holds transactions (D-578), and a
 * summary sheet is left alone. Each sheet is cut into its cards (`sheetsFrom`).
 */
export function readStatementWorkbook(
  db: Database,
  input: { readonly fileName: string; readonly fileHash: string; readonly workbook: SheetWorkbook; readonly id: string },
): WorkbookRead {
  const candidates = listMappings(db)
  const sheets: StatementSheet[] = []
  const rest: SheetTable[] = []
  input.workbook.sheets.forEach((table, index) => {
    const match = candidates.length === 0 ? undefined : matchSavedMapping(table, candidates)
    if (match === undefined || match.comparison.kind !== 'exact') {
      rest.push(table)
      return
    }
    sheets.push(
      ...sheetsFrom({
        id: `${input.id}:${String(index)}`,
        fileName: input.fileName,
        fileHash: input.fileHash,
        table,
        mapping: match.mapping,
        mappingId: match.candidate.id,
        mappingName: match.candidate.name,
        boundAccountId: match.candidate.accountId,
      }),
    )
  })
  return sheets.length === 0 ? { kind: 'new-layout' } : { kind: 'sheets', sheets, rest: rest.filter(holdsTransactions) }
}

/** The fewest rows a sheet's own guess must read for the sheet to be a statement and not a summary. */
const STATEMENT_ROWS = 2

/**
 * Whether a sheet holds transactions: the app's own guess at its columns reads
 * a few. A summary sheet beside the transactions — one line per card, a total —
 * does not, and is still left alone.
 */
export function holdsTransactions(table: SheetTable): boolean {
  const guessed = guessMapping(table)
  if (guessed === undefined || missingRequiredRoles(guessed).length > 0) return false
  return allParsed(applyMapping(table, guessed)).length >= STATEMENT_ROWS
}

/**
 * The other sheets of a workbook in the layout one sheet was just read with,
 * each with the mapping fitted to it — a card per sheet is a sheet per card (D-578).
 */
export function sameLayoutSheets(
  workbook: SheetWorkbook,
  table: SheetTable,
  mapping: DraftMapping,
): readonly { readonly table: SheetTable; readonly mapping: DraftMapping }[] {
  const candidate = { headerSignature: computeHeaderSignature(table, mapping.headerRowIndex), mapping }
  return workbook.sheets.flatMap((other) => {
    if (other.name === table.name) return []
    const match = matchSavedMapping(other, [candidate])
    return match?.comparison.kind === 'exact' ? [{ table: other, mapping: match.mapping }] : []
  })
}

/**
 * Every card a sheet holds, each a sheet of its own (D-578): cut at a repeated header or card
 * line (`statementSections`), then by a mapped card column holding several. Each card's account
 * is its last four digits — a mapped column, then the stated number — found or made on Write.
 */
export function sheetsFrom(input: Parameters<typeof sheetFrom>[0]): readonly StatementSheet[] {
  const sections = statementSections(input.table, input.mapping)
  return sections.flatMap((section, index) =>
    byCard(
      sheetFrom({
        ...input,
        ...(sections.length === 1
          ? {}
          : {
              id: `${input.id}:${String(index)}`,
              table: section.table,
              mapping: section.mapping,
              statedLast4: section.statedLast4,
            }),
      }),
      section.statedLast4,
    ),
  )
}

function byCard(sheet: StatementSheet, stated: string | undefined): readonly StatementSheet[] {
  const cards: string[] = []
  for (const draft of allParsed(sheetRows(sheet))) {
    if (draft.cardLast4 !== undefined && !cards.includes(draft.cardLast4)) cards.push(draft.cardLast4)
  }
  if (cards.length < 2) return [sheet]
  const home = stated !== undefined && cards.includes(stated) ? stated : cards[0]
  return cards.map((card) => ({
    ...sheet,
    id: `${sheet.id}:${card}`,
    account: { ...sheet.account, last4: card, fallbackName: accountNameFor(card, '', sheet.fileName) },
    card: { only: card, rest: card === home },
  }))
}

/** One card a read found, and how many of its rows read. */
export interface CardCount {
  readonly last4: string | undefined
  readonly rows: number
}

/** The cards a read's sheets are for, in their order, with the rows each holds. */
export function cardsOf(sheets: readonly StatementSheet[]): readonly CardCount[] {
  const found: { last4: string | undefined; rows: number }[] = []
  for (const sheet of sheets) {
    const rows = allParsed(sheetRows(sheet)).length
    const card = found.find((each) => each.last4 === sheet.account.last4)
    if (card === undefined) found.push({ last4: sheet.account.last4, rows })
    else card.rows += rows
  }
  return found
}

/**
 * What a read says before anything is written, when it found more than one
 * card: `2 cards: ••1234 · 41 rows, ••5678 · 17 rows`. Nothing for one card.
 */
export function cardsSentence(cards: readonly CardCount[]): string | undefined {
  if (cards.length < 2) return undefined
  const rows = (count: number): string => `${String(count)} ${count === 1 ? 'row' : 'rows'}`
  return (
    `${String(cards.length)} cards: ` +
    cards.map((card) => `${card.last4 === undefined ? 'no card number' : `••${card.last4}`} · ${rows(card.rows)}`).join(', ')
  )
}

/** A sheet from a mapping — a stored one, or one a person just drew (`kind` is theirs then). */
export function sheetFrom(input: {
  readonly id: string
  readonly fileName: string
  readonly fileHash: string
  readonly table: SheetTable
  readonly mapping: DraftMapping
  readonly mappingId: string | undefined
  readonly mappingName: string | undefined
  readonly boundAccountId: string | undefined
  readonly kind?: AccountKind | undefined
  readonly skipped?: ReadonlySet<number> | undefined
  /** The number a section of a sheet states on its card line, ahead of the file's. */
  readonly statedLast4?: string | undefined
}): StatementSheet {
  const rows = leaveOut(applyMapping(input.table, input.mapping), input.skipped)
  const last4 =
    allParsed(rows)[0]?.cardLast4 ??
    input.statedLast4 ??
    cardLast4Of(rows, input.fileName, input.table, input.mapping.headerRowIndex)
  const name =
    input.mappingName ??
    defaultMappingName({
      fileName: input.fileName,
      table: input.table,
      headerRowIndex: input.mapping.headerRowIndex,
      cardLast4: last4,
    })
  return {
    id: input.id,
    fileName: input.fileName,
    fileHash: input.fileHash,
    table: input.table,
    mapping: input.mapping,
    mappingId: input.mappingId,
    account: {
      boundAccountId: input.boundAccountId,
      last4,
      fallbackName: accountNameFor(last4, name, input.fileName),
      kind: input.kind ?? guessKind(rows),
    },
    corrections: new Map(),
    ...(input.skipped === undefined || input.skipped.size === 0 ? {} : { skipped: input.skipped }),
  }
}

/**
 * Which card a file is for: a mapped column wins, then the number the file
 * states about itself (D-033). Account identity, not decoration.
 */
function cardLast4Of(
  rows: readonly ParsedRow[],
  fileName: string,
  table: SheetTable,
  headerRowIndex: number,
): string | undefined {
  return allParsed(rows)[0]?.cardLast4 ?? statedCardLast4({ fileName, table, headerRowIndex })
}

/**
 * **A running balance is the tell** (D-070): a bank statement restates the
 * balance on every row and a card statement never does.
 */
export function guessKind(rows: readonly ParsedRow[]): AccountKind {
  return rows.some((row) => row.outcome.kind === 'parsed' && row.outcome.balance !== undefined)
    ? 'BANK'
    : 'CREDIT_CARD'
}

/**
 * The account name when there is none yet. The last-4 is the identity, so a name matters only
 * when no card number is stated — then the mapping's name, stable where a file name is not.
 */
export function accountNameFor(last4: string | undefined, mappingName: string, fileName: string): string {
  if (last4 !== undefined) return `Card ${last4}`
  const stem = fileName.replace(/\.[^.]+$/, '')
  return (mappingName.trim() === '' ? stem : mappingName).slice(0, 60)
}

/**
 * The name in the document's language (D-589): `Card 1234`, or `כרטיס 1234` in a Hebrew
 * ledger (`ledgerLanguageOf`). Only a name the app made; a person's word stays.
 */
export function accountNameIn(db: Database, name: string, last4: string | undefined): string {
  if (last4 === undefined || name !== `Card ${last4}` || ledgerLanguageOf(db) !== 'he') return name
  return `כרטיס ${last4}`
}

function namedIn<T extends { readonly last4: string | undefined; readonly fallbackName: string }>(db: Database, account: T): T {
  const name = accountNameIn(db, account.fallbackName, account.last4)
  return name === account.fallbackName ? account : { ...account, fallbackName: name }
}

function sheetNamedIn(db: Database, sheet: StatementSheet): StatementSheet {
  const account = namedIn(db, sheet.account)
  return account === sheet.account ? sheet : { ...sheet, account }
}

// --- Corrections -----------------------------------------------------------

/** The sheet with every typed correction in its cells. */
function correctedTable(sheet: StatementSheet): SheetTable {
  if (sheet.corrections.size === 0) return sheet.table
  const rows = sheet.table.rows.map((cells, rowIndex) => {
    const fixes = sheet.corrections.get(rowIndex)
    if (fixes === undefined) return cells
    const width = Math.max(cells.length, ...[...fixes.keys()].map((column) => column + 1))
    return Array.from({ length: width }, (_, column): SheetCell => {
      const typed = fixes.get(column)
      if (typed === undefined) return cells[column] ?? { kind: 'empty', text: '' }
      return typed.trim() === '' ? { kind: 'empty', text: '' } : { kind: 'string', text: typed, value: typed }
    })
  })
  return { ...sheet.table, rows }
}

/** Every row the mapping makes of the sheet, corrections included — of its own card, when it is one of several. */
export function sheetRows(sheet: StatementSheet): readonly ParsedRow[] {
  const rows = sectionRows(sheet)
  const card = sheet.card
  if (card === undefined) return rows
  return rows.filter((row) =>
    row.outcome.kind === 'parsed'
      ? row.outcome.transaction.cardLast4 === undefined
        ? card.rest
        : row.outcome.transaction.cardLast4 === card.only
      : card.rest,
  )
}

/** Every row of the sheet's section, every card's: what its printed total covers. */
function sectionRows(sheet: StatementSheet): readonly ParsedRow[] {
  return leaveOut(applyMapping(correctedTable(sheet), sheet.mapping), sheet.skipped)
}

/** The sheet with one cell typed over. An empty string clears the correction. */
export function correct(sheet: StatementSheet, rowIndex: number, column: number, text: string): StatementSheet {
  const corrections = new Map(sheet.corrections)
  const row = new Map(corrections.get(rowIndex) ?? [])
  const original = sheet.table.rows[rowIndex]?.[column]?.text ?? ''
  if (text === original) row.delete(column)
  else row.set(column, text)
  if (row.size === 0) corrections.delete(rowIndex)
  else corrections.set(rowIndex, row)
  return { ...sheet, corrections }
}

// --- The verdict -----------------------------------------------------------

/**
 * What a sheet came to, before anything is written:
 *
 * - `ok` — its checks agree, or it prints none: ticked.
 * - `same` — every row is already here.
 * - `elsewhere` — rows are already in another account (a second reader of one bank); waits for
 *   *Into that account* or *Keep apart*, never written quietly.
 * - `gap` — a printed total or running balance disagrees, or nothing read; left out until seen.
 */
export interface SheetVerdict {
  readonly state: 'ok' | 'same' | 'gap' | 'elsewhere'
  readonly rows: readonly ParsedRow[]
  readonly parsed: number
  readonly newRows: number
  readonly duplicates: number
  readonly failed: readonly ParsedRow[]
  readonly printed: PrintedTotal | undefined
  /** One per currency, charges less refunds — a file with two sections prints two totals (D-613). */
  readonly parsedTotals: readonly Money[]
  /** `undefined` when the file prints no total: unchecked, not agreed (D-149). */
  readonly reconciles: boolean | undefined
  readonly balance: BalanceCheck
  /** The account it would go to, when that is already known. */
  readonly accountId: string | undefined
  /** That account's name, or the name a new one would get. */
  readonly accountName: string
  /** The earlier file whose new account this sheet also goes to — one account, made once. */
  readonly madeBy: string | undefined
  /** The other account holding most of its rows, when one holds enough to say so. */
  readonly elsewhere: Elsewhere | undefined
}

/**
 * Where the batch has sent rows so far, by account — a real one by id, or the one a request
 * will make — so each later sheet is judged against it as well as the document, and two
 * exports of one new account find each other.
 */
interface PendingAccount {
  /** The account's id, or `new:` and what `findOrCreateAccount` will match it by. */
  readonly key: string
  /** Set when the account exists; a pending *new* account has none until Write. */
  readonly accountId: string | undefined
  readonly name: string
  readonly last4: string | undefined
  /** The request that makes it — what a later sheet copies to land on it. */
  readonly request: AccountRequest
  /** The first file going there. */
  readonly madeBy: string
  /** Rows on their way there and not in the document yet, by natural key. */
  readonly rows: ReadonlyMap<string, DraftDirection>
}

/**
 * Another account holding rows of a sheet: one the document has, or — when
 * `request` is set — one a sheet earlier in the batch is about to make.
 */
interface Elsewhere {
  readonly key: string
  readonly accountId: string | undefined
  readonly accountName: string
  readonly last4: string | undefined
  readonly rows: number
  /** The pending account's request, which *Into* copies. */
  readonly request?: AccountRequest | undefined
  /** The file that sends the rows there, when they are not written yet. */
  readonly madeBy?: string | undefined
}

/** Where a request lands, and what it already finds there. */
interface Placement {
  /** The account the document already has for it, if any. */
  readonly account: Account | undefined
  readonly key: string
  /** The pending account the batch already sends rows to under the same key. */
  readonly joins: PendingAccount | undefined
  readonly duplicates: number
  /** The rows not already where they are going — what writing would add. */
  readonly fresh: readonly { readonly key: string; readonly direction: DraftDirection }[]
  readonly elsewhere: Elsewhere | undefined
}

/**
 * What `resolveAccountForImport` matches a new account by: the last-4, else the name — so two
 * requests with one key make one account.
 */
function newAccountKey(request: { readonly last4: string | undefined; readonly fallbackName: string }): string {
  return request.last4 === undefined ? `new:@${request.fallbackName}` : `new:#${request.last4}`
}

/**
 * Where a sheet's rows land, judged against the document and the batch so far: rows already
 * there are duplicates, and the account most of the rest are in is where they may belong.
 */
export function placeRows(
  db: Database,
  request: { readonly boundAccountId: string | undefined; readonly last4: string | undefined; readonly fallbackName: string },
  drafts: readonly DraftTransaction[],
  soFar: readonly PendingAccount[] = [],
): Placement {
  const account = peekAccountForImport(db, request)
  const key = account?.id ?? newAccountKey(request)
  const joins = soFar.find((pending) => pending.key === key)
  const already = account === undefined ? new Set<string>() : existingNaturalKeys(db, account.id)
  const keys = assignNaturalKeys(drafts)
  const isDuplicate = (naturalKey: string): boolean => already.has(naturalKey) || joins?.rows.has(naturalKey) === true
  const duplicates = keys.filter(isDuplicate).length
  const fresh = keys.flatMap((naturalKey, index) => {
    const draft = drafts[index]
    return draft === undefined || isDuplicate(naturalKey) ? [] : [{ key: naturalKey, direction: draft.direction }]
  })

  // The document's accounts and the batch's, counted together: a row is in one
  // or the other, because the batch keeps only rows the document does not hold.
  const held = new Map<string, Elsewhere>()
  for (const found of accountsHoldingRows(db, fresh, account?.id)) held.set(found.accountId, { ...found, key: found.accountId })
  for (const pending of soFar) {
    if (pending.key === key) continue
    const rows = fresh.filter((row) => pending.rows.get(row.key) === row.direction).length
    if (rows === 0) continue
    const before = held.get(pending.key)
    held.set(
      pending.key,
      before !== undefined
        ? { ...before, rows: before.rows + rows }
        : {
            key: pending.key,
            accountId: pending.accountId,
            accountName: pending.name,
            last4: pending.last4,
            rows,
            request: pending.accountId === undefined ? pending.request : undefined,
            madeBy: pending.madeBy,
          },
    )
  }
  const top = [...held.values()].sort((a, b) => b.rows - a.rows)[0]
  const elsewhere = top !== undefined && top.rows >= Math.min(2, drafts.length) ? top : undefined
  return { account, key, joins, duplicates, fresh, elsewhere }
}

export function judgeSheet(db: Database, sheet: StatementSheet, soFar: readonly PendingAccount[] = []): SheetVerdict {
  return judged(db, sheetNamedIn(db, sheet), soFar).verdict
}

function judged(
  db: Database,
  sheet: StatementSheet,
  soFar: readonly PendingAccount[],
): { readonly verdict: SheetVerdict; readonly placement: Placement } {
  const rows = sheetRows(sheet)
  const drafts = allParsed(rows)
  const placement = placeRows(db, sheet.account, drafts, soFar)
  const { account, duplicates, elsewhere } = placement
  const failed = rows.filter((row) => row.outcome.kind === 'error')

  const lastDataRowIndex = rows.reduce(
    (last, row) => (row.outcome.kind === 'parsed' ? row.rowIndex : last),
    sheet.mapping.dataStartRowIndex,
  )
  const printed = findPrintedTotal(correctedTable(sheet), {
    headerRowIndex: sheet.mapping.headerRowIndex,
    lastDataRowIndex,
    currency: sheet.mapping.defaultCurrency,
  })
  // A total printed under a section speaks for every card in it.
  const covered = allParsed(sheet.card === undefined ? rows : sectionRows(sheet))
  const { totals: parsedTotals, reconciles } = reconcileRows(printed, covered.map((draft) => draft.amount))
  const balance = verifyRunningBalance(bankRowsOf(rows))

  const newRows = drafts.length - duplicates
  const state =
    elsewhere !== undefined && sheet.account.separate !== true
      ? 'elsewhere'
      : drafts.length === 0 || reconciles === false || balance.kind === 'DIVERGED'
      ? 'gap'
      : newRows === 0
        ? 'same'
        : 'ok'

  return {
    placement,
    verdict: {
      state,
      rows,
      parsed: drafts.length,
      newRows,
      duplicates,
      failed,
      printed,
      parsedTotals,
      reconciles,
      balance,
      accountId: account?.id,
      accountName: account?.name ?? sheet.account.fallbackName,
      madeBy: account === undefined ? placement.joins?.madeBy : undefined,
      elsewhere,
    },
  }
}

/**
 * A batch judged in order, each sheet against those before it. `writes` is a person's say on a
 * sheet (ticked, forced); only a sheet to be written sends rows. Returns every verdict and where
 * rows go — also what the mapper offers a file still coming in.
 */
export function judgeBatch(
  db: Database,
  sheets: readonly { readonly id: string; readonly sheet: StatementSheet }[],
  writes: (id: string, verdict: SheetVerdict) => boolean,
): { readonly verdicts: ReadonlyMap<string, SheetVerdict>; readonly pending: readonly PendingAccount[] } {
  const verdicts = new Map<string, SheetVerdict>()
  let pending: readonly PendingAccount[] = []
  for (const { id, sheet: given } of sheets) {
    const sheet = sheetNamedIn(db, given)
    const { verdict, placement } = judged(db, sheet, pending)
    verdicts.set(id, verdict)
    if (writes(id, verdict)) pending = sendRows(pending, placement, sheet)
  }
  return { verdicts, pending }
}

/** The batch with a sheet's fresh rows on their way to where it lands. */
function sendRows(pending: readonly PendingAccount[], placement: Placement, sheet: StatementSheet): readonly PendingAccount[] {
  const rows = new Map(placement.joins?.rows ?? [])
  for (const row of placement.fresh) rows.set(row.key, row.direction)
  const joins = placement.joins
  if (joins !== undefined) return pending.map((each) => (each === joins ? { ...each, rows } : each))
  const request: AccountRequest = { ...sheet.account, separate: undefined }
  return [
    ...pending,
    {
      key: placement.key,
      accountId: placement.account?.id,
      name: placement.account?.name ?? sheet.account.fallbackName,
      last4: placement.account?.last4 ?? sheet.account.last4,
      request,
      madeBy: sheet.fileName,
      rows,
    },
  ]
}

/**
 * The other account a sheet's rows are already in, when enough are: two rows, or all of a
 * shorter file. One shared coffee on two cards is a coincidence.
 */
export function overlapElsewhere(
  db: Database,
  rows: readonly { readonly key: string; readonly direction: DraftDirection }[],
  parsed: number,
  except: string | undefined,
): RowsHeld | undefined {
  const top = accountsHoldingRows(db, rows, except)[0]
  return top !== undefined && top.rows >= Math.min(2, parsed) ? top : undefined
}

/**
 * Send the sheet to the account already holding its rows (*Into Everyday Bank*). An account the
 * batch is about to make is joined by taking its request.
 */
export function pointAt(
  sheet: StatementSheet,
  held: Pick<Elsewhere, 'accountId' | 'last4' | 'request'>,
): StatementSheet {
  if (held.accountId === undefined) {
    return held.request === undefined ? sheet : { ...sheet, account: { ...held.request, separate: undefined } }
  }
  return {
    ...sheet,
    account: { ...sheet.account, boundAccountId: held.accountId, last4: held.last4 ?? sheet.account.last4, separate: undefined },
  }
}

/** The sheet kept where it was going, overlap and all — *Keep apart*. */
export function keepApart(sheet: StatementSheet): StatementSheet {
  return { ...sheet, account: { ...sheet.account, separate: true } }
}

// --- Write -----------------------------------------------------------------

interface WrittenSheet {
  readonly sheet: StatementSheet
  readonly result: CommitResult
}

/**
 * Write the sheets — staged, new rows accepted, committed, as `import_statement` does (D-100),
 * so rules categorise on commit. `force` is *Write anyway* on a sheet whose running balance
 * disagrees; a printed total never blocked a commit. The caller wraps this in one `mutate`.
 */
export function writeSheets(
  db: Database,
  sheets: readonly { readonly sheet: StatementSheet; readonly force: boolean }[],
  now: number,
): readonly WrittenSheet[] {
  return sheets.map(({ sheet, force }) => {
    const account = resolveAccountForImport(db, namedIn(db, sheet.account), now)
    const staged = stageImport(
      db,
      {
        accountId: account.id,
        fileName: sheet.fileName,
        fileHash: sheet.fileHash,
        sheetName: sheet.table.name,
        mappingId: sheet.mappingId,
        rows: sheetRows(sheet),
        table: correctedTable(sheet),
        headerRowIndex: sheet.mapping.headerRowIndex,
        currency: sheet.mapping.defaultCurrency,
      },
      now,
    )
    acceptAllNew(db, staged.sessionId, now)
    return { sheet, result: commitSession(db, staged.sessionId, now, { ignoreBalanceCheck: force }) }
  })
}

/** The months the rows of a sheet fall in, on the date money left the account. */
export function monthsOf(rows: readonly ParsedRow[]): readonly string[] {
  const months = new Set<string>()
  for (const draft of allParsed(rows)) {
    const date = draft.chargeDate ?? draft.transactionDate
    months.add(`${String(date.year)}-${String(date.month).padStart(2, '0')}`)
  }
  return [...months].sort()
}
