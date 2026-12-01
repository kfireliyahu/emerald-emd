/**
 * **What the server and the frame agree on.** An MCP App (SEP-1865) is a tool
 * naming a `ui://` page that a client draws in a sandboxed frame beside the
 * result; a client that does not shows the text instead. Pure data and no
 * import, so `src/plugin/` in Node and the frame in a browser both take it.
 */

/** The page the server serves, and the one a tool's `_meta.ui.resourceUri` names. */
export const SHEET_URI = 'ui://emerald/sheet.html'

/** The media type an MCP App's page is served as. The spec's, verbatim. */
export const APP_MIME = 'text/html;profile=mcp-app'

/**
 * The key in a tool result's `_meta` that says which document the page draws
 * and how to fetch it (`SheetPayload`) — **never the document itself**
 * (D-446): the page fetches that with `frame_copy`. `_meta` rather than
 * `structuredContent`, because it is the one no client is expected to show a model.
 */
export const SHEET_META = 'emerald/sheet'

/**
 * The capability a client that draws MCP Apps advertises (SEP-1865), under
 * `capabilities.extensions`, with the media types it draws. **Nothing turns on
 * it** (D-446): VS Code's chat draws a page without advertising it this way,
 * so the server logs what each client advertised and answers every client alike.
 */
export const UI_EXTENSION = 'io.modelcontextprotocol/ui'

/**
 * Which of the engine's views the frame opens on — the ones the app
 * routes for a format, chosen by the format's own views, and `start`, which is
 * `start_here`'s picture: the roadmaps the ready rows fold under, then what is
 * ready. An entry is not opened from a tool; it is a row clicked in any of them.
 */
export type FrameView = 'sheet' | 'board' | 'list' | 'roadmap' | 'ready' | 'start' | 'agenda' | 'dashboard'

export const FRAME_VIEWS: readonly FrameView[] = ['sheet', 'board', 'list', 'roadmap', 'ready', 'start', 'agenda', 'dashboard']

/**
 * What travels under `SHEET_META`: which document and which view.
 * **Never how to fetch it** (D-447): VS Code passes a view the result
 * without its `_meta`, so the frame takes what to draw from the call's input
 * and reads this only where the input did not come; the proof that the caller
 * is the drawn view is `KEY_META`, in the page.
 */
export interface SheetPayload {
  /** The file's name, as the app's title would say it. */
  readonly name: string
  /** The declared format to draw; empty for `start`, which draws several. */
  readonly format: string
  /** The view to open on. Absent is the sheet. */
  readonly view?: FrameView
  /**
   * The file's absolute path, as the tools take it, and its resource URI
   * (a `file://` URI) — what the frame names in `frame_copy` to fetch
   * the document, and subscribes to, to be drawn again when it changes.
   */
  readonly path: string
  readonly uri: string
  /**
   * The rows asked for: `show_format`'s `match` and `search`, which
   * the frame writes into the address it opens on. Read only where the input
   * did not come, as the rest of this is.
   */
  readonly match?: Readonly<Record<string, unknown>>
  readonly search?: string
  /** Which columns each format's lines draw: `show_format`'s `columns`, also written into the address. */
  readonly columns?: Readonly<Record<string, readonly string[]>>
}

/**
 * **The page carries the proof, not the result** (D-447): the server
 * writes a key it makes at start into the page it serves, as
 * `<meta name="emerald-frame-key" content="…">`, and `frame_copy` hands the
 * document only to a caller presenting it. A host reads the page with
 * `resources/read` and draws it; no host puts that in a model's context.
 */
export const KEY_META = 'emerald-frame-key'

/**
 * How `frame_copy`'s refusal of a caller without the key begins, so the frame
 * can tell it from any other failure and say what it means to a person: the
 * page came from an Emerald that has since restarted.
 */
export const NOT_THIS_VIEW = 'frame_copy answers only a view drawn in the conversation'

/**
 * **The frame's own tool**: the document, or word that it has
 * not changed since a stamp. Visible to the app and never to the model
 * (`_meta.ui.visibility: ["app"]`), listed to every client, and refused
 * without the key the page carries. Its answer is a `CopyPayload` in
 * `structuredContent`, which a host passes on where it may drop `_meta`.
 */
export const COPY_TOOL = 'frame_copy'

/** `frame_copy`'s answer in `_meta`, read only where `structuredContent` did not come. */
export const COPY_META = 'emerald/copy'

/** What `frame_copy` hands back: the stamp, the file's name and URI, and the bytes only when it moved. */
export interface CopyPayload {
  readonly stamp: string
  readonly name?: string
  readonly uri?: string
  /** Base64; absent when the file is still the one `since` named. */
  readonly bytes?: string
}
