/**
 * The MCP server: the tool surface, and the plumbing that exposes it.
 *
 * Built on the low-level `Server` rather than `McpServer`, whose `registerTool`
 * takes a Zod schema: that would make `zod` a direct dependency, and the tool
 * surface (D-092) is easier to review as the literal JSON Schema a client gets.
 * The server makes **zero network calls**; `server.test.ts` proves it.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
// The frame's page, built by `vite build --mode frame` and compiled in as a
// string by the `fc:frame-embedded` plugin, so this stays one file.
import FRAME_PAGE from 'virtual:emerald-frame'

import { APP_MIME, SHEET_URI, UI_EXTENSION } from '@/frame/contract.ts'

import { PLUGIN_VERSION } from './document.ts'
import { addSubscriptions } from './subscriptions.ts'
import { engineInstructions, serverInstructions } from './instructions.ts'
import { documentInfoTool } from './tools/documentInfo.ts'
import { categoryTreeTool, transactionsTool, uncategorizedMerchantsTool } from './tools/ledger.ts'
import { monthSummaryTool, yearSummaryTool } from './tools/insights.ts'
import { debtProjectionTool, debtsTool, fixedExpensesTool, goalProjectionTool, savingsTool } from './tools/wealth.ts'
import {
  dismissFixedExpenseCandidatesTool,
  fixedExpenseCandidatesTool,
  trackFixedExpensesTool,
} from './tools/fixed.ts'
import {
  editFixedExpensesTool,
  planMonthTool,
  plansTool,
  setFixedExpenseRolesTool,
  setPlanTool,
  startPlanTool,
} from './tools/plan.ts'
import { paychecksTool, recordPaychecksTool } from './tools/paychecks.ts'
import { setDeductionTypesTool } from './tools/deductionTypes.ts'
import { fundsTool, recordFundReadingsTool } from './tools/funds.ts'
import { createSavingGoalsTool, recordDepositsTool } from './tools/savings.ts'
import { setPlaceAccountsTool } from './tools/placeAccounts.ts'
import { recordHoldingReadingsTool } from './tools/holdingReadings.ts'
import { setTransactionHoldingsTool } from './tools/transactionHoldings.ts'
import { answerTransfersTool, transfersTool } from './tools/transfers.ts'
import { countCardChargesTool, setNoPayMonthsTool } from './tools/waiting.ts'
import { setOpeningBalancesTool } from './tools/accountBalances.ts'
import { setCushionTool, setGoalDepositCategoriesTool } from './tools/goalDeposits.ts'
import { closeGoalsTool, pauseGoalsTool, setGoalAmountsTool, settleSetAsideTool, suggestGoalAmountsTool } from './tools/goalRhythm.ts'
import { createDebtsTool, recordDebtPaymentsTool } from './tools/debts.ts'
import { assignCategoryTool, noteMerchantSuggestionsTool } from './tools/categorize.ts'
import { createRuleTool } from './tools/rules.ts'
import {
  setCardPayersTool,
  setExcludedFromTotalsTool,
  setTransactionNotesTool,
  skipMerchantsTool,
} from './tools/rows.ts'
import { editCategoriesTool } from './tools/categoryEdits.ts'
import { createCategoryTool } from './tools/taxonomy.ts'
import { importStatementTool, statementPreviewTool } from './tools/ingest.ts'
import { recordHoldingsStatementTool } from './tools/holdingStatement.ts'
import { readersTool } from './tools/intake/readers.ts'
import { readOntoFormatTool } from './tools/intake/readOntoFormat.ts'
import { supersedeReadingTool } from './tools/intake/supersede.ts'
import { formatProblemsTool } from './tools/audit.ts'
import { keepCopyTool } from './tools/keepCopy.ts'
import { storeDocumentAsTool } from './tools/storeAs.ts'
import { arrangeViewsTool } from './tools/views.ts'
import { connectFormatsTool } from './tools/formats/connect.ts'
import { declareFormatTool } from './tools/formats/declare.ts'
import { deleteFormatTool } from './tools/formats/deleteFormat.ts'
import { extendFormatTool } from './tools/formats/extend.ts'
import { formatRollupTool } from './tools/formats/rollup.ts'
import { applyRulesTool } from './tools/formats/applyRules.ts'
import { deleteFormatRowsTool } from './tools/formats/deleteRows.ts'
import { formatRowsTool } from './tools/formats/read.ts'
import { formatsTool } from './tools/formats/describe.ts'
import { recordFormatRowsTool } from './tools/formats/record.ts'
import { recordUnitsTool } from './tools/recordUnits.ts'
import { updateFormatRowsTool } from './tools/formats/update.ts'
import { dispatchPlanTool } from './tools/dispatch.ts'
import { claimUnitsTool, landUnitsTool } from './tools/landing.ts'
import { searchDocumentTool } from './tools/searchDocument.ts'
import { startHereTool } from './tools/startHere.ts'
import { showFormatTool, frameCopyTool, servedPage } from './tools/sheet.ts'
import { exportFormatRowsTool } from './tools/exportRows.ts'
import { guideStatusTool } from './tools/guide.ts'
import { keepPacksTool } from './tools/packs.ts'
import { chooseCategoriesTool, createDocumentTool, updateAccountTool } from './tools/setup.ts'
import { withDocumentStore, type DocumentStore } from './store.ts'
import {
  ToolInputError,
  type ElicitForm,
  type ElicitOutcome,
  type PluginTool,
  type ToolContext,
} from './tools/tool.ts'
import { errorText } from '@/core/errorText.ts'

export const SERVER_NAME = 'emerald'

/**
 * **The ledger pack's tools**, kept as one list a reviewer can count (D-092) —
 * counted nowhere in prose, which went stale at every new tool.
 *
 * **Every one is shaped**: there is no general `query` beside them (D-095), since
 * anything gated could be rebuilt with a `SELECT`. A question no tool answers is a
 * request for a new shaped tool. **A name says whether it writes**: reads are noun
 * phrases, writes verb phrases (D-096). Renaming or removing one breaks a stranger's
 * conversation; adding one is cheap.
 */
export const LEDGER_TOOLS: readonly PluginTool[] = [
  documentInfoTool,
  categoryTreeTool,
  uncategorizedMerchantsTool,
  transactionsTool,
  monthSummaryTool,
  yearSummaryTool,
  fixedExpensesTool,
  debtsTool,
  savingsTool,
  goalProjectionTool,
  debtProjectionTool,
  // The fixed-expense detector. Two verbs rather than one: confirming writes a
  // standing commitment and dismissing writes a note, which want different
  // safeguards (D-111).
  fixedExpenseCandidatesTool,
  trackFixedExpensesTool,
  dismissFixedExpenseCandidatesTool,
  // The Plan screen: fixed expenses and the split, and every write on it.
  plansTool,
  planMonthTool,
  setFixedExpenseRolesTool,
  setPlanTool,
  startPlanTool,
  editFixedExpensesTool,
  // Payslips and funds, a read beside each write (D-112): the deposit check puts
  // the payslips and the fund's own report side by side.
  paychecksTool,
  recordPaychecksTool,
  // What each deduction type counts as and pays into — how a fund finds its payslip lines.
  setDeductionTypesTool,
  fundsTool,
  recordFundReadingsTool,
  // Savings and debts: what the user knows and can say (D-113). What the app
  // discovered — the debt review queue, installment promotion — stays app-only.
  createSavingGoalsTool,
  recordDepositsTool,
  setPlaceAccountsTool,
  // What a statement says a holding is worth on a day.
  recordHoldingReadingsTool,
  // Where a goal finds its bank deposits, and the cushion.
  setGoalDepositCategoriesTool,
  setCushionTool,
  pauseGoalsTool,
  // Closing a goal, and whether its money was spent.
  closeGoalsTool,
  settleSetAsideTool,
  suggestGoalAmountsTool,
  setGoalAmountsTool,
  setOpeningBalancesTool,
  createDebtsTool,
  recordDebtPaymentsTool,
  // The document. `guide_status` is the app's Guide me as a list.
  guideStatusTool,
  updateAccountTool,
  chooseCategoriesTool,
  // `choose_categories` keeps or archives what shipped; this adds a name the list never had.
  createCategoryTool,
  // What the Transactions and Categories screens do beyond filing.
  editCategoriesTool,
  setExcludedFromTotalsTool,
  setTransactionNotesTool,
  // What a row's cash turned into inside its account.
  setTransactionHoldingsTool,
  // The two ends of a transfer between the person's own accounts.
  transfersTool,
  answerTransfersTool,
  // The two answers Home's waiting list added: a card charge with no
  // statement, counted as spending, and a month with no pay.
  countCardChargesTool,
  setNoPayMonthsTool,
  setCardPayersTool,
  skipMerchantsTool,
  assignCategoryTool,
  // A memo about merchants that were *not* categorized, so the same names are
  // not asked about twice. The one write with no dry run: it touches no row.
  noteMerchantSuggestionsTool,
  // The widest write here, and the only one with a gate the caller cannot skip.
  createRuleTool,
  statementPreviewTool,
  importStatementTool,
  // A statement of an account with holdings, which the conversation reads
  // itself: rows and readings in one batch, keyed by the balance after each row.
  recordHoldingsStatementTool,
]

/**
 * **The engine's own tools**: the surface over whatever *this document* declares,
 * kept apart from the ledger's because `--engine-only` omits that list.
 *
 * Still shaped (D-095): they name nothing but a declared format, reach nothing but
 * a `fmt_` table, and take no SQL. Their vocabulary comes from the document, which
 * is why `formats` is the one to call first. Anything a person can do on a screen a
 * conversation can do too; `src/parity.test.ts` holds the gaps (D-234).
 */
export const ENGINE_TOOLS: readonly PluginTool[] = [
  formatsTool,
  declareFormatTool,
  // For two formats both already there, and it only ever adds.
  connectFormatsTool,
  // Renames, retypes and removes too, judged by the reconciler as the sheet is.
  extendFormatTool,
  deleteFormatTool,
  formatRowsTool,
  // The same rows to a JSON file, inside the document's folder only.
  exportFormatRowsTool,
  // The one tool here with a page, in a client that draws MCP Apps.
  showFormatTool,
  formatProblemsTool,
  // Every row holding a term across the whole document — and, given a denylist,
  // the scan before a document is shared.
  searchDocumentTool,
  startHereTool,
  formatRollupTool,
  applyRulesTool,
  recordFormatRowsTool,
  updateFormatRowsTool,
  deleteFormatRowsTool,
  // Compositions of the writes above, writing nothing they do not
  // (`src/parity.test.ts` lists them as such).
  claimUnitsTool,
  landUnitsTool,
  dispatchPlanTool,
  recordUnitsTool,
  // `supersede_reading` makes `read_onto_format` safe: an import is idempotent only
  // for the same file by its bytes, so a read must be able to be taken back.
  readOntoFormatTool,
  supersedeReadingTool,
  readersTool,
  keepCopyTool,
  storeDocumentAsTool,
  arrangeViewsTool,
  // The only tool here that does not take a path to something that already exists.
  createDocumentTool,
  keepPacksTool,
]

/**
 * **The frame's own tools**: `_meta.ui.visibility: ["app"]` keeps them out of the
 * model's list in a host that draws MCP Apps. **Listed to every client** (D-446):
 * a host that draws without advertising it refuses a page's call to an unlisted
 * tool, and where a client ignores visibility, the tool refuses a model without
 * the key the page carries (D-447).
 */
export const APP_TOOLS: readonly PluginTool[] = [frameCopyTool]

/**
 * A tool as `tools/list` hands it out: its title said twice, since a client
 * written against the older spec reads only `annotations.title`. Copied here so
 * the two cannot disagree.
 */
export function listedDefinition(definition: Tool): Tool {
  return { ...definition, annotations: { title: definition.title, ...definition.annotations } }
}

/** Everything this server can *answer*, in the order the list above reads. */
const TOOLS: readonly PluginTool[] = [...ENGINE_TOOLS, ...LEDGER_TOOLS, ...APP_TOOLS]

/**
 * How the server was started. `engineOnly` and `skills` are **server arguments,
 * never document state**: `tools/list` and `initialize` carry no document.
 */
export interface ServerOptions {
  /**
   * Offer the engine's tools and not the ledger's — a token measure: the ledger's
   * tools were ~19k of `tools/list`'s ~24k tokens, in context on every turn.
   */
  readonly engineOnly?: boolean
  /**
   * The client reads the Claude plugin's skills: `--skills`, which only the
   * plugin's manifest passes. Each how-to a skill carries is then one line naming
   * it; every other client keeps the full text.
   */
  readonly skills?: boolean
  /**
   * Where a line about the connection goes — `main.ts` writes it to stderr, a
   * host's server log. Said once per client, on `initialized`.
   */
  readonly log?: (line: string) => void
  /**
   * Where every tool's document lives: the file at the path the tool is given
   * unless this says otherwise, as a cloud-drive connector does.
   */
  readonly store?: DocumentStore
}

export function createServer(options: ServerOptions = {}): Server {
  // The engine's first in both modes: a list that opened on the finance tools
  // taught a model that Emerald is a finance app with formats beside it.
  const offered = options.engineOnly === true ? ENGINE_TOOLS : [...ENGINE_TOOLS, ...LEDGER_TOOLS]
  const server = new Server(
    { name: SERVER_NAME, version: PLUGIN_VERSION },
    // `instructions` is rendered once per conversation (D-110), so what many
    // tools share goes there rather than into every description.
    {
      // One resource, the frame page; and a document can be subscribed to (`subscriptions.ts`).
      capabilities: { tools: {}, resources: { subscribe: true } },
      instructions: (options.engineOnly === true ? engineInstructions : serverInstructions)(options.skills === true),
    },
  )

  // The filter is on what is offered only: a caller that names a ledger tool
  // anyway still gets an answer, never "unknown tool".
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: [...offered, ...APP_TOOLS].map((tool) => listedDefinition(tool.definition)),
  }))

  // What a client advertised, logged: a host that draws pages under another key
  // is read off the log, not guessed.
  if (options.log !== undefined) {
    const log = options.log
    server.oninitialized = () => log(clientLine(server.getClientVersion(), server.getClientCapabilities()))
  }

  // The frame page, served from memory. It holds no document — the drawn page
  // fetches one with `frame_copy` — and carries this process's key, which is how
  // `frame_copy` tells the page from a model (D-447).
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [{ uri: SHEET_URI, name: 'sheet', title: 'A format’s table', mimeType: APP_MIME }],
  }))
  server.setRequestHandler(ReadResourceRequestSchema, (request) => {
    if (request.params.uri !== SHEET_URI) {
      throw new Error(
        `No resource at ${request.params.uri}. This server serves ${SHEET_URI}; ` +
          'a document is subscribed to by its file:// URI and read with the tools.',
      )
    }
    // Borderless: the frame wears the host's surface, so a host's own
    // card around it would draw a box inside the conversation.
    return {
      contents: [{ uri: SHEET_URI, mimeType: APP_MIME, text: servedPage(FRAME_PAGE), _meta: { ui: { prefersBorder: false } } }],
    }
  })

  // The one thing this server holds between calls, and it holds nothing of the document.
  addSubscriptions(server)

  server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
    const tool = TOOLS.find((one) => one.definition.name === request.params.name)
    if (tool === undefined) {
      return failure(
        `Unknown tool: ${request.params.name}. This server offers ` +
          `${offered.map((one) => one.definition.name).join(', ')}.`,
      )
    }

    try {
      const args = request.params.arguments ?? {}
      const context = contextFor(server, options.engineOnly === true)
      const store = options.store
      const run = <T,>(work: () => Promise<T>): Promise<T> =>
        store === undefined ? work() : withDocumentStore(store, work)
      if (tool.answer !== undefined) {
        const answer = tool.answer
        const { text, meta, structured } = await run(() => answer(args, context))
        return {
          content: [{ type: 'text', text }],
          ...(structured === undefined ? {} : { structuredContent: structured }),
          ...(Object.keys(meta).length === 0 ? {} : { _meta: meta }),
        }
      }
      const text = await run(() => tool.run(args, context))
      return { content: [{ type: 'text', text }] }
    } catch (error) {
      // A bad argument is the caller's to fix; anything else is this server's
      // fault and says so rather than pretending the document said something.
      if (error instanceof ToolInputError) return failure(error.message)
      return failure(
        `${request.params.name} failed: ${errorText(error)}`,
      )
    }
  })

  return server
}

/**
 * What this client can do for a tool, decided per call from what it declared.
 * `elicit` is present **only** when the client advertised elicitation, so the
 * absent case is the one the type system makes a tool handle.
 *
 * A thrown elicitation folds into `cancel` on purpose: "the user did not answer"
 * and "the client could not ask" lead to the same move — ask in prose — and a UI
 * failure must not become a tool failure.
 */
function contextFor(server: Server, engineOnly: boolean): ToolContext {
  const capabilities = server.getClientCapabilities()
  const name = server.getClientVersion()?.name
  // Who asked, for the line a drawing tool opens with (D-489).
  const client =
    name === undefined
      ? {}
      : { client: { name, saysItDraws: drawsMcpApps(uiExtension(capabilities as Record<string, unknown> | undefined)) } }
  if (capabilities?.elicitation === undefined) return { engineOnly, ...client }

  return {
    engineOnly,
    ...client,
    elicit: async (form: ElicitForm): Promise<ElicitOutcome> => {
      try {
        const result = await server.elicitInput({
          message: form.message,
          requestedSchema: form.requestedSchema as never,
        })
        return result.action === 'accept'
          ? { action: 'accept', content: result.content ?? {} }
          : { action: result.action === 'decline' ? 'decline' : 'cancel' }
      } catch {
        return { action: 'cancel' }
      }
    },
  }
}

/**
 * Whether a client's `io.modelcontextprotocol/ui` entry says it draws this
 * server's pages: present, and listing `text/html;profile=mcp-app` among its
 * media types or listing none. Only the line a drawing tool opens with turns on
 * it (D-489), never whether a copy is served (D-446).
 */
function drawsMcpApps(extension: unknown): boolean {
  if (typeof extension !== 'object' || extension === null) return false
  const types = (extension as { mimeTypes?: unknown }).mimeTypes
  return !Array.isArray(types) || types.includes(APP_MIME)
}

/** A client's `io.modelcontextprotocol/ui` entry, as it declared it. */
function uiExtension(capabilities: Record<string, unknown> | undefined): unknown {
  return (capabilities?.['extensions'] as Record<string, unknown> | undefined)?.[UI_EXTENSION]
}

/**
 * One line about a client that connected: its name and version, whether it
 * advertised MCP Apps and how, and every capability it declared, whole — so
 * a host that draws under another key is read off the log, not guessed.
 */
export function clientLine(
  client: { name?: string; version?: string } | undefined,
  capabilities: Record<string, unknown> | undefined,
): string {
  const extension = uiExtension(capabilities)
  const ui =
    extension === undefined
      ? `${UI_EXTENSION} not advertised`
      : `${UI_EXTENSION} ${JSON.stringify(extension)} (${drawsMcpApps(extension) ? 'draws this server’s pages' : `no ${APP_MIME}`})`
  return (
    `emerald: client ${client?.name ?? 'unnamed'} ${client?.version ?? ''}`.trimEnd() +
    `; ${ui}; capabilities ${JSON.stringify(capabilities ?? {})}`
  )
}

/**
 * A tool failure, not a protocol error: `isError` puts the text in front of the
 * model as a result it can reason about and retry, where a thrown JSON-RPC error
 * never reaches the user. A document refused on schema grounds is not one of
 * these — that refusal is a successful answer.
 */
function failure(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true }
}
