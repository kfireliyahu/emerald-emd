/**
 * The shape of a question a local model may be asked — and nothing about what
 * the questions are.
 *
 * Its own file so the ledger's questions (`modelTasks.ts`) and the engine's
 * (`format/proposal.ts`) share it without `src/domain/format/` importing the
 * pack (D-216). `id` is a plain string for the same reason.
 */

/**
 * One job a model can be given: who it is, what it is handed, what shape the
 * answer takes, and what it may spend getting there.
 */
export interface ModelTask<Context> {
  readonly id: string
  /** What a progress line calls it. */
  readonly label: string
  /** Who the model is, and the vocabulary it may use — built from the context, with `schema` (D-212). */
  readonly system: (context: Context) => string
  /**
   * A JSON Schema. Handed to the runtime as a grammar, never asked for in prose.
   *
   * Built from the context (D-212): an `enum` of roles is the *document's*
   * vocabulary, which may carry a role a person added (D-208) — still a closed
   * list when the model is asked, as D-114 requires.
   */
  readonly schema: (context: Context) => unknown
  /**
   * Everything the model is told, built from the document and the vocabulary
   * it needs — preloaded rather than discovered (D-114).
   */
  readonly prompt: (context: Context) => string
  readonly limits: {
    readonly maxTokens: number
    readonly contextTokens: number
    readonly deadlineMs: number
  }
}
