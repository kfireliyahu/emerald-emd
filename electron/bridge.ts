/**
 * The contract between the shell and the renderer: everything the page can
 * see of the process hosting it, and nothing else.
 *
 * **This is one of the two files in `electron/` that `src/` imports** — the
 * other is `copies.ts`, a document's copies named and swept, which the plugin
 * shares (M67 U9, D-710). The direction is deliberate and it is the only
 * exception to "`src/` never imports the shell": the renderer has to be able to
 * name the capabilities it is offered, and a contract both sides read is how the
 * two stay in step. It imports nothing that runs, so importing it from `src/`
 * costs the renderer nothing but the type.
 *
 * Everything here is a named function behind a named channel. The page never
 * receives `ipcRenderer`, and nothing is exposed by being reachable.
 */

import type { BackupsFolder, EarlierCopy } from './copies.ts'

/** The property `contextBridge` hangs this on: `window.emerald`. */
export const BRIDGE_KEY = 'emerald'

/**
 * The extension, defined here because the shell is what registers it with the
 * operating system and what filters the native dialogs by it; the app reads it
 * back through `src/data/storage/adapter.ts`.
 */
export const DOCUMENT_EXTENSION = '.emd'

/** The document as bytes, and where those bytes came from. */
export interface DocumentFile {
  readonly path: string
  /** The basename — what the header shows and what a copy is named after. */
  readonly name: string
  readonly bytes: Uint8Array
}

/**
 * What the file looked like at a moment: cheap facts, not content. The same
 * shape as `FileMark` in `src/data/storage/externalChange.ts`, which is where
 * the policy that compares two of them lives.
 */
export interface DocumentMark {
  readonly lastModified: number
  readonly size: number
}

export type DocumentMarkReading =
  | { readonly kind: 'mark'; readonly mark: DocumentMark }
  /** Moved, renamed, deleted, or locked by something else. */
  | { readonly kind: 'unreadable'; readonly reason: string }

/** One of the documents this person has opened before (D-128). */
export interface RecentDocument {
  readonly path: string
  /** The basename, so a menu can be built without touching the disk. */
  readonly name: string
  readonly openedAt: number
}

/**
 * Each recent document's folder, cut to the end that tells it apart (M54 F7):
 * the last folder alone, and as many more as it takes when two entries share a
 * name — `2025.emd` in `…/old` and in `…/k`, not twice `2025.emd`. A tail is
 * marked with `…` and the path's own separator; a folder shown whole is not.
 *
 * Here because both halves list the recents — the File menu in main, the title
 * bar's Open recent in the page — and the two must tell them apart alike.
 */
export function recentFolders(recents: readonly { readonly path: string; readonly name: string }[]): string[] {
  const folders = recents.map((entry) => {
    const separator = entry.path.includes('\\') ? '\\' : '/'
    const parts = entry.path.split(/[\\/]/)
    parts.pop()
    return { separator, parts }
  })
  const tail = (parts: readonly string[], count: number): string => parts.slice(-count).join('/').toLowerCase()
  return recents.map((entry, index) => {
    const { separator, parts } = folders[index] ?? { separator: '/', parts: [] }
    const rivals = folders.filter(
      (_folder, other) => other !== index && recents[other]?.name.toLowerCase() === entry.name.toLowerCase(),
    )
    let count = 1
    while (count < parts.length && rivals.some((rival) => tail(rival.parts, count) === tail(parts, count))) count += 1
    // A path from the root starts with an empty part, which is the root itself.
    const whole = parts.join(separator) || separator
    if (count >= parts.length - (parts[0] === '' ? 1 : 0)) return whole
    return `…${separator}${parts.slice(-count).join(separator)}`
  })
}

/**
 * What the page tells the shell about the document it holds (M54 F7).
 * `name` is absent with no document open.
 */
export interface ShellDocumentState {
  readonly name?: string
  readonly unsaved: boolean
  /** Help › Guide me walks the ledger's screens, so it acts only where one is kept. */
  readonly guide: boolean
}

/**
 * The shell asking the app to do something.
 *
 * Everything here is something the document store already knows how to do: the
 * File menu and a double-clicked document are second ways to reach the buttons
 * in the header, never a second implementation of them.
 */
export type ShellCommand =
  | { readonly kind: 'new' }
  | { readonly kind: 'open' }
  | { readonly kind: 'save' }
  | { readonly kind: 'save-as' }
  /** The operating system, the menu's recents, or a second launch handed us a file. */
  | { readonly kind: 'open-path'; readonly path: string }
  /** The window is closing and the user chose to save first; see `main.ts`. */
  | { readonly kind: 'save-and-close' }
  /** View › Toggle the sidebar. The key is the page's; the menu item is the shell's. */
  | { readonly kind: 'toggle-sidebar' }
  /** View › Commands…, the same split: the shell shows the key, the page binds it. */
  | { readonly kind: 'command-palette' }
  /** Help → Guide me (M28 U9, D-330): the guide's walk, picked up where it stopped. */
  | { readonly kind: 'guide' }
  /** File → Earlier copies of this document (M45 U4, D-455): the list, with Restore. */
  | { readonly kind: 'earlier-copies' }
  /** Help → About Emerald (M45 F3, D-457): the page's About, with the folder of earlier copies. */
  | { readonly kind: 'about' }

/**
 * The real filesystem, as much of it as the renderer is allowed to see.
 *
 * Every path here has to have come back from `open` or `chooseSavePath` — a
 * dialog the user answered. A path the shell did not hand out is refused, so
 * this is authority over the files someone picked rather than over the disk.
 */
export interface EmeraldDocuments {
  /** Native open dialog, then read. `undefined` when the user cancelled. */
  open(): Promise<DocumentFile | undefined>
  /** Re-read a path already granted — the "reload from disk" behind a conflict. */
  read(path: string): Promise<DocumentFile>
  /**
   * The documents this person has opened before, most recent first. Every path
   * in here is granted, because every path in here was chosen from a dialog
   * once (D-128).
   */
  recents(): Promise<readonly RecentDocument[]>
  /**
   * File › Open recent › Clear recent documents, from the palette too (M46 U1). Missing from
   * a shell older than M46.
   */
  clearRecents?(): Promise<void>
  /**
   * The shell asking the app to do something — a menu item, or a document the
   * operating system handed us to open. Returns an unsubscribe.
   */
  onCommand(listener: (command: ShellCommand) => void): () => void
  /**
   * "I am listening now." Called once, immediately after `onCommand`.
   *
   * A document handed to us at launch is ready before the page is, and a
   * command sent to a window that has not subscribed yet is simply lost —
   * which is how the first version of this silently ignored every
   * double-click. `did-finish-load` is not the same moment: the page's load
   * event can beat React's effects. Only the page knows when it is listening,
   * so the page is what says so.
   */
  ready(): void
  /** Native save dialog. Returns the path, `undefined` when cancelled. */
  chooseSavePath(suggestedName: string): Promise<string | undefined>
  /** Write the document, atomically. Our own writes never come back as changes. */
  write(path: string, bytes: Uint8Array): Promise<void>
  /**
   * Keep a copy of a document as it was, as `<name>.<label>.emd`, in its folder
   * of earlier copies (M25 U2; there since M48 U4, D-470). The main process
   * names the file from a path it already granted, so the page chooses no path;
   * `undefined` when that copy already exists, which is never overwritten — the
   * first copy is the one worth keeping.
   */
  backup(path: string, bytes: Uint8Array, label: string): Promise<string | undefined>
  mark(path: string): Promise<DocumentMarkReading>
  /**
   * The copies taken of this document before a write, newest first, from
   * Emerald's own folder (M45 U4, D-455) — the rolling ones and the named ones,
   * marked by `before` (M48 U4, D-470). Empty when there are none.
   */
  earlierCopies(path: string): Promise<readonly EarlierCopy[]>
  /**
   * Put an earlier copy back: a copy of the file as it is now is taken first,
   * into the same folder, then the earlier one is written over the document,
   * atomically. Returns where the copy of the current file went. The page
   * names the copy by the `name` `earlierCopies` gave it — never a path — and
   * reopens the document afterwards.
   */
  restoreEarlierCopy(path: string, copy: string): Promise<string>
  /** Watch this document, or stop watching when `undefined`. One at a time. */
  watch(path: string | undefined): Promise<void>
  /**
   * Something else wrote the watched file. The listener is told *that* it
   * changed and asks for the details itself, so a push and a check on focus
   * are the same code path with different triggers.
   */
  onChanged(listener: () => void): () => void
  /**
   * What the window holds, pushed whenever it changes: the document's name,
   * whether there is unsaved work, and whether Guide me has a ledger to walk.
   *
   * The shell cannot see the document — it is bytes in the renderer's memory —
   * and it has to know before it lets the window close. `beforeunload` is not
   * an answer here: in Electron a `beforeunload` that objects cancels the close
   * with **no dialog at all**, which is a window that silently refuses to shut.
   * The name is what the close question names, and the rest is what the File
   * and Help menus grey out by (M54 F7).
   */
  setState(state: ShellDocumentState): void
  /** Close the window without asking again — the renderer has just saved. */
  closeWindow(): void
}

/**
 * The window the page is drawn in, as much of it as the page has to know.
 *
 * The shell draws no title bar of its own since D-130: the app draws it, which
 * means the app needs the two things it cannot see for itself — how much room
 * the platform's own buttons take, and a way to tell the platform what colour
 * to paint them. Everything else about the frame is CSS.
 */
/**
 * What the renderer needs in order to draw a title bar that fits. The numbers
 * are decided in `electron/windowChrome.ts`, which is also what configures the
 * window from them, so the two sides cannot drift.
 */
export interface WindowChrome {
  /** The app draws the title bar. False means the OS still does. */
  readonly frameless: boolean
  /** Height of the bar, matching what the shell reserved. */
  readonly height: number
  /** Room to leave at the inline start — macOS's traffic lights. */
  readonly insetStart: number
  /** Room to leave at the inline end — Windows' and Linux's caption buttons. */
  readonly insetEnd: number
}

export interface EmeraldWindow {
  /** The frame's measurements, decided in `electron/windowChrome.ts`. */
  readonly chrome: WindowChrome
  /**
   * Repaint the caption buttons Chromium draws for us (Windows and Linux).
   *
   * The theme lives in the renderer's `localStorage` and the shell cannot read
   * it, so the window opens following the system and the page corrects it as
   * soon as it knows better. A no-op on macOS, where the buttons are the
   * system's own.
   */
  setTheme(theme: 'light' | 'dark'): void
  /**
   * Say which language the page settled on (M60 U7, D-588), whenever that changes. The choice is in
   * the page's `localStorage` too, so the shell keeps the last one it was told in its own settings,
   * draws its menu, dialogs and windows' titles in it, and opens in it next time.
   */
  setLanguage(language: 'en' | 'he'): void
}

/* ------------------------------------------------- the local model runtime */

/**
 * The runtimes a person might already be running on this machine.
 *
 * Two, and both of them speak HTTP on a loopback port they picked years ago.
 * A bundled `llama.cpp` sidecar is the third and it is not here yet: this list
 * is *what to look for before offering to install anything*, which is the order
 * M10 asks for.
 */
export const RUNTIME_KINDS = ['ollama', 'lmstudio'] as const

export type RuntimeKind = (typeof RUNTIME_KINDS)[number]

/** What a person reads. The ids above are what the code compares. */
export const RUNTIME_LABELS: Readonly<Record<RuntimeKind, string>> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
}

/**
 * One model a runtime says it has.
 *
 * **No context window here, and that is deliberate.** Neither runtime prints it
 * in its list endpoint, and both will answer for one model at a time — which is
 * exactly the moment D-122 says the fit is decided. Detection answers "what is
 * installed and what does it cost on disk"; choosing is a separate question
 * asked once, of one model.
 */
export interface ModelCard {
  /** Exactly what the runtime is asked for. Never prettified. */
  readonly id: string
  /** The same thing, made readable. Falls back to `id`. */
  readonly label: string
  /** On disk, when the runtime says. A download budget has to have a number. */
  readonly sizeBytes?: number
}

/**
 * What looking at one runtime's port found.
 *
 * `absent` and `unusable` are split because they are different sentences to a
 * person: nothing is listening there, versus something is and it is not this.
 * The second is what a port collision looks like, and a detector that called it
 * "not installed" would send someone to install what they already have.
 */
export type RuntimeProbe =
  | {
      readonly kind: 'ready'
      readonly runtime: RuntimeKind
      readonly origin: string
      readonly version?: string
      readonly models: readonly ModelCard[]
    }
  | { readonly kind: 'absent'; readonly runtime: RuntimeKind; readonly origin: string }
  | {
      readonly kind: 'unusable'
      readonly runtime: RuntimeKind
      readonly origin: string
      readonly reason: string
    }

/**
 * A provider is a local runtime and a model name (M10), and this is the whole
 * of it.
 *
 * The seam used to be justified by making a local runtime and a remote API the
 * same shape to everything above. There is no remote shape any more (D-124), so
 * it earns its keep on the narrower argument that still holds: Ollama, LM Studio
 * and a bundled sidecar are three runtimes, and M11's surfaces must not know
 * which one answered.
 */
export interface Provider {
  readonly runtime: RuntimeKind
  readonly origin: string
  readonly model: string
}

/**
 * The local model runtime, as much of it as the page is allowed to reach.
 *
 * **Nothing here runs unless a person asked for it.** Off by default is a rule
 * with teeth in exactly one place — nothing in the shell calls `detect` at
 * launch — because a probe is a socket, and a socket opened on a schedule is a
 * socket nobody chose to open.
 *
 * **And the page never speaks to a runtime itself.** The renderer's session
 * cancels every request that is not `app://`, `blob:` or `data:` (D-124), and
 * `localhost` stays on the far side of that line; the main process is what
 * holds the connection, under the loopback guard in `electron/runtimes.ts`.
 */
/**
 * What a model is asked, and under what ceilings.
 *
 * **There is no free-form conversation here on purpose.** Under D-132 a local
 * model produces a *mapping template* — which fields exist and where — and
 * never a value, so every call this app makes wants a structured answer whose
 * shape is known before the model runs. `schema` is that shape, and it is
 * handed to the runtime as a grammar rather than as a request in the prompt:
 * both runtimes will constrain decoding to a JSON schema, which turns "the
 * model returned prose instead of JSON" from a failure mode into an
 * impossibility.
 */
export interface GenerateRequest {
  readonly provider: Provider
  /** Who the model is being, in one paragraph. */
  readonly system: string
  /** The question. Preloaded context belongs in here, not in a second turn. */
  readonly prompt: string
  /**
   * A JSON Schema the answer must satisfy. Omitted means free text, which
   * nothing in the app asks for yet.
   */
  readonly schema?: unknown
  readonly limits?: GenerateLimits
}

/**
 * The three ceilings, each of which exists because a run without it produced
 * nothing over a long time (D-114).
 */
export interface GenerateLimits {
  /** Generated tokens. A model in a loop will otherwise fill its own context. */
  readonly maxTokens?: number
  /** Wall clock, from the request leaving. One payslip once took 38 minutes. */
  readonly deadlineMs?: number
  /** The context window to ask the runtime for. */
  readonly contextTokens?: number
}

/** Why generation stopped — which is a result in every case, never an error. */
export type GenerateStop =
  /** The model finished on its own. The only case where `text` is complete. */
  | 'complete'
  /** Hit `maxTokens`. */
  | 'capped'
  /** Hit `deadlineMs`. */
  | 'timedOut'
  /** `cancel()` — a person pressed stop. */
  | 'cancelled'

export type GenerateResult =
  | {
      readonly kind: 'answer'
      readonly stop: GenerateStop
      /** What was generated, with any reasoning block removed. */
      readonly text: string
      /** Parsed when a `schema` was asked for and the text satisfied it. */
      readonly value?: unknown
      readonly tokens: number
      readonly elapsedMs: number
    }
  /** The runtime refused, vanished, or answered something that is not this. */
  | { readonly kind: 'failed'; readonly reason: string; readonly elapsedMs: number }

export interface EmeraldRuntimes {
  /**
   * Look at every known runtime's port, in parallel, and say what is there.
   * One entry per `RUNTIME_KINDS` member, always, in that order — "we looked
   * and found nothing" is an answer a screen has to be able to draw.
   */
  detect(): Promise<readonly RuntimeProbe[]>
  /**
   * Ask the chosen model a question, and get an answer or a reason there is
   * none.
   *
   * **One at a time**, like the document watcher: a second call while one is in
   * flight is refused rather than queued. A local model is one process on one
   * card, and two requests do not run twice as fast — they run at half speed
   * each and make the first one look broken.
   *
   * Never rejects for anything the model or the runtime did. A refusal, a
   * timeout and a cap are all `GenerateResult`s, because every one of them is
   * something a screen has to be able to say out loud.
   */
  generate(request: GenerateRequest): Promise<GenerateResult>
  /** Stop the generation in flight. Its promise resolves with `cancelled`. */
  cancel(): void
  /**
   * Tokens so far, pushed while a generation runs. Returns an unsubscribe.
   *
   * This is what keeps a slow answer from looking like a hung app: the first
   * token off a cold 17 GB model can be minutes away, and a progress line is
   * the difference between waiting and giving up.
   */
  onProgress(listener: (tokens: number) => void): () => void
}

/** What Help › About says (M45 F3, D-457): what the native panel said, and where the earlier copies are. */
export interface AboutFacts {
  readonly applicationName: string
  readonly version: string
  readonly copyright: string
  /** Lines, as `electron/about.ts` writes them. */
  readonly credits: string
  readonly backups: BackupsFolder
}

/** The app itself, as Help › About shows it. */
export interface EmeraldApp {
  about(): Promise<AboutFacts>
  /** Open Emerald's folder of earlier copies in the system's file manager — the one folder, never a path the page names. */
  openBackupsFolder(): Promise<void>
  /**
   * Help › License and Help › Third-party notices, from the palette as well as the menu
   * (M46 U1): the text, from `dist/`, in a window of its own. Missing from a shell older
   * than M46, which the palette treats as no such command.
   */
  openText?(text: 'license' | 'notices'): Promise<void>
  /** Help › Source code: the repository's one address, in the system browser. The page names no URL. */
  openSource?(): Promise<void>
}

/**
 * **Updates, if you turn them on** (M42 U8, D-502). The main process asks and decides; the page
 * shows the one notice and holds the setting's switch. The page names no address and reaches
 * nothing: the check runs in a session of its own (`electron/updates.ts`, `network.ts`).
 */
export type UpdateNotice =
  /** Check for updates now, while it asks. */
  | { readonly kind: 'checking' }
  /**
   * A newer release: `<version> is out`, with Download and Later. On Windows with the setting on it
   * is said only when the download could not be made, and `unfetched` says why (M42 U9).
   */
  | { readonly kind: 'available'; readonly version: string; readonly unfetched?: string }
  /** Windows, after a press with the setting on (M42 U9): the newer installer is on its way. */
  | { readonly kind: 'downloading'; readonly version: string }
  /** Windows (M42 U9): downloaded and checked, `<version> is ready`, with Install and restart and Later. */
  | { readonly kind: 'ready'; readonly version: string }
  /** Only after a press: this is the newest. */
  | { readonly kind: 'latest'; readonly version: string }
  /** Only after a press: why it could not tell. A scheduled check fails silently. */
  | { readonly kind: 'failed'; readonly reason: string }

export interface UpdateState {
  /** The setting, off by default. */
  readonly automatic: boolean
  /** This app's version. */
  readonly version: string
  /**
   * Whether this app downloads a newer version itself with the setting on (Windows, M42 U9) or only
   * says so (macOS until its installers are signed). About's words follow it.
   */
  readonly downloads: boolean
  /** What the window says, until Later or Dismiss; `undefined` is nothing. */
  readonly notice: UpdateNotice | undefined
}

export interface EmeraldUpdates {
  state(): Promise<UpdateState>
  setAutomatic(on: boolean): Promise<UpdateState>
  checkNow(): Promise<UpdateState>
  /** Later, or Dismiss: the notice goes until the next start or the next day's check. */
  later(): Promise<UpdateState>
  /** Download: the newest release's page in the person's own browser. The page names no address. */
  openReleasePage(): Promise<void>
  /**
   * Install and restart (M42 U9): close the window the ordinary way — the unsaved-work question
   * included, and Cancel cancels the install — then run the downloaded installer and open Emerald
   * again on `reopen`, the document open now, which the shell takes only if it handed it out.
   * Optional because a shell older than M42 U9 has no such thing.
   */
  install?(reopen: string | undefined): Promise<void>
  onChange(listener: (state: UpdateState) => void): () => void
}

/**
 * **A file a cell points at** (M37 U6) — the `file` column, opened from the page.
 *
 * The one place the page names a path the person did not pick in a dialog of
 * ours (D-128 otherwise): a document holds paths, and a click on one asks the
 * shell to hand that file to the system's own app. Nothing is read into the
 * page — not a byte, not a `file://` load — so the page learns only whether a
 * file is there and whether it opened. `electron/linkedFiles.ts` is the gate.
 */
export interface EmeraldFiles {
  /** The native dialog for any file; its absolute path, or `undefined` when cancelled. */
  choose(): Promise<string | undefined>
  /** Where a file dropped on the page lives; `''` when it has no path (a page's own `File`). */
  pathOf(file: File): string
  /** Whether each of these absolute paths is there now, in order. */
  present(paths: readonly string[]): Promise<readonly boolean[]>
  /** Hand a path or a local address to the system to open. `undefined` when it opened, else why not. */
  open(target: string): Promise<string | undefined>
  /** Show the file selected in its folder. `undefined` when shown, else why not. */
  show(path: string): Promise<string | undefined>
}

/**
 * **The addresses a `file` cell may hold besides a path: a local app's own**,
 * handed to the system to open in that app (M37 U6). An allowlist and not a
 * denylist, because an `http:` address is a request and every scheme left off
 * this list might be one too (D-124, D-308). One so far — a note app's — and
 * the list grows by a decision. The engine keeps the same list
 * (`src/domain/format/file.ts`), and `linkedFiles.test.ts` fails when they differ.
 */
export const LOCAL_SCHEMES: readonly string[] = ['obsidian']

/**
 * **Kinds of file that are programs**, which the shell will show in their
 * folder and never run from a cell (M37 U6): a document arrives from elsewhere,
 * and a click on a cell is not consent to run what it names.
 */
export const PROGRAM_EXTENSIONS: readonly string[] = [
  'app', 'appref-ms', 'application', 'bat', 'chm', 'cmd', 'com', 'command', 'cpl', 'desktop',
  'exe', 'gadget', 'hta', 'inf', 'jar', 'js', 'jse', 'lnk', 'msc', 'msi', 'msix', 'msp', 'pif',
  'ps1', 'psm1', 'reg', 'scf', 'scr', 'settingcontent-ms', 'sh', 'url', 'vbe', 'vbs', 'website',
  'wsf', 'wsh',
]

/** Node's `path`, as much of it as `inDocumentFolder` needs — handed in, since this file imports nothing. */
export interface FolderPaths {
  dirname(path: string): string
  resolve(...paths: string[]): string
  relative(from: string, to: string): string
  isAbsolute(path: string): boolean
}

/**
 * **A file named relative to a document, held to the document's folder** (M63
 * U3, D-601; here since M63 U4, D-605): the path to write, or `undefined` when
 * it leaves that folder or the folders under it. One rule for every writer of a
 * saved export — the command line, the tool (`src/plugin/exportCommand.ts`) and
 * the shell's main process (`exportFiles.ts`) — so a document someone sends
 * cannot make any of them write anywhere else. Here because both sides already
 * read this file, and the shell reaches into `src/` only for its words (D-588).
 */
export function inDocumentFolder(paths: FolderPaths, documentPath: string, file: string): string | undefined {
  const folder = paths.dirname(paths.resolve(documentPath))
  const target = paths.resolve(folder, file)
  const inside = paths.relative(folder, target)
  return inside === '' || inside.startsWith('..') || paths.isAbsolute(inside) ? undefined : target
}

/**
 * **One saved export's bytes, as the app worked them out** (M63 U4, D-605): the
 * file as the `export` row names it, relative to the document's folder, and the
 * text the export would write there. The page sends what it worked out; the
 * main process decides where that is, and refuses anywhere outside the folder.
 */
export interface ExportFile {
  readonly file: string
  readonly text: string
}

/**
 * What became of one: `current` holds exactly these bytes, `differs` holds
 * others, `missing` is not there, `written` was just written, `refused` lies
 * outside the document's folder and was neither read nor written.
 */
export type ExportFileState = 'current' | 'differs' | 'missing' | 'written' | 'refused'

export interface ExportFileOutcome {
  readonly file: string
  readonly state: ExportFileState
}

/**
 * **A document's saved exports, written from Settings › Export** (M63 U4,
 * D-605). Both calls name the open document by the path the shell handed out
 * and refuse any other; every file is held to that document's folder and the
 * folders under it **in the main process** (`electron/exportFiles.ts`), never
 * only here. Nothing on disk is read into the page: `check` compares in the main
 * process and answers with a word per file.
 */
export interface EmeraldExports {
  /** Each file against what is on disk, in order. Writes nothing. */
  check(documentPath: string, files: readonly ExportFile[]): Promise<readonly ExportFileOutcome[]>
  /** Writes each file that is missing or differs, atomically; one already current is left alone. */
  write(documentPath: string, files: readonly ExportFile[]): Promise<readonly ExportFileOutcome[]>
}

export interface EmeraldBridge {
  /** The shell's version, which is the app's — see `package.json`. */
  readonly version: string
  /** `'win32'`, `'darwin'`, `'linux'`. What a keyboard hint has to know. */
  readonly platform: string
  readonly documents: EmeraldDocuments
  readonly window: EmeraldWindow
  readonly runtimes: EmeraldRuntimes
  /** Missing from a shell older than M45 F3, which the page treats as no About of its own. */
  readonly app?: EmeraldApp
  /** Missing from a shell older than M37 U6, where a `file` cell shows its path and copies it. */
  readonly files?: EmeraldFiles  /** Missing from a shell older than M42 U8, which the page treats as no updates at all. */
  readonly updates?: EmeraldUpdates
  /** Missing from a shell older than M63 U4, which the page treats as no saved exports to write. */
  readonly exports?: EmeraldExports
}

/** One channel per capability; `changed` and `command` run main → page. */
export const DOCUMENT_CHANNELS = {
  open: 'emerald:documents/open',
  read: 'emerald:documents/read',
  chooseSavePath: 'emerald:documents/choose-save-path',
  write: 'emerald:documents/write',
  backup: 'emerald:documents/backup',
  mark: 'emerald:documents/mark',
  earlierCopies: 'emerald:documents/earlier-copies',
  restoreEarlierCopy: 'emerald:documents/restore-earlier-copy',
  watch: 'emerald:documents/watch',
  recents: 'emerald:documents/recents',
  clearRecents: 'emerald:documents/clear-recents',
  changed: 'emerald:documents/changed',
  command: 'emerald:documents/command',
  /** Page → main, one-way: what the shell cannot see for itself. */
  ready: 'emerald:documents/ready',
  state: 'emerald:documents/state',
  closeWindow: 'emerald:documents/close-window',
} as const

/** The local model runtime's channels. One so far, and it is a question. */
export const RUNTIME_CHANNELS = {
  detect: 'emerald:runtimes/detect',
  generate: 'emerald:runtimes/generate',
  /** Page → main, one-way: stop whatever is running. */
  cancel: 'emerald:runtimes/cancel',
  /** Main → page, while one runs. */
  progress: 'emerald:runtimes/progress',
} as const

/** The app's own channels: two questions and Help's three openers, and none names a path. */
export const APP_CHANNELS = {
  about: 'emerald:app/about',
  openBackupsFolder: 'emerald:app/open-backups-folder',
  openText: 'emerald:app/open-text',
  openSource: 'emerald:app/open-source',
} as const

/** Updates (M42 U8, U9): six questions, and `changed` runs main → page. */
export const UPDATE_CHANNELS = {
  state: 'emerald:updates/state',
  setAutomatic: 'emerald:updates/set-automatic',
  checkNow: 'emerald:updates/check-now',
  later: 'emerald:updates/later',
  openReleasePage: 'emerald:updates/open-release-page',
  install: 'emerald:updates/install',
  changed: 'emerald:updates/changed',
} as const

/** A `file` cell's channels (M37 U6): every one a question, and `open` the only one that acts. */
export const FILE_CHANNELS = {
  choose: 'emerald:files/choose',
  present: 'emerald:files/present',
  open: 'emerald:files/open',
  show: 'emerald:files/show',
} as const

/** Saved exports (M63 U4): both name the open document, and the main process holds every file to its folder. */
export const EXPORT_CHANNELS = {
  check: 'emerald:exports/check',
  write: 'emerald:exports/write',
} as const

/** The window's own channels. Page → main, one-way, like `unsaved` above. */
export const WINDOW_CHANNELS = {
  theme: 'emerald:window/theme',
  language: 'emerald:window/language',
} as const

/**
 * How the version reaches a sandboxed preload. `process.env` is not there to
 * read, and a preload may not require the `app` module; an extra argv entry is
 * the one channel that survives the sandbox and needs no IPC round trip.
 */
export const VERSION_ARGUMENT = '--emerald-version='

export function versionFromArguments(argv: readonly string[]): string {
  const found = argv.find((argument) => argument.startsWith(VERSION_ARGUMENT))
  return found === undefined ? '0.0.0' : found.slice(VERSION_ARGUMENT.length)
}
