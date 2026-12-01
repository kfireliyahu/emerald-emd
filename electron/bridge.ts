/**
 * The contract between the shell and the renderer: everything the page can
 * see of the process hosting it, and nothing else.
 * **One of the two files in `electron/` that `src/` imports** (the other is
 * `copies.ts`): the renderer has to name the capabilities it is offered. It
 * imports nothing that runs, so it costs the renderer only the type. Everything
 * is a named function behind a named channel; the page never gets `ipcRenderer`.
 */

import type { BackupsFolder, EarlierCopy } from './copies.ts'

/** The property `contextBridge` hangs this on: `window.emerald`. */
export const BRIDGE_KEY = 'emerald'

/**
 * Defined here because the shell registers it with the operating system and
 * filters the native dialogs by it; the app reads it through `src/data/storage/adapter.ts`.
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
 * Cheap facts about the file at a moment, not content. The same shape as
 * `FileMark` in `src/data/storage/externalChange.ts`, which compares two of them.
 */
export interface DocumentMark {
  readonly lastModified: number
  readonly size: number
}

export type DocumentMarkReading =
  | { readonly kind: 'mark'; readonly mark: DocumentMark }
  /** Moved, renamed, deleted, or locked by something else. */
  | { readonly kind: 'unreadable'; readonly reason: string }

/** One of the documents this person has opened before. */
export interface RecentDocument {
  readonly path: string
  /** The basename, so a menu can be built without touching the disk. */
  readonly name: string
  readonly openedAt: number
}

/**
 * Each recent document's folder, cut to the end that tells it apart: the last
 * folder alone, and more when two entries share a name — `2025.emd` in `…/old`
 * and in `…/k`. A tail is marked with `…` and the path's own separator.
 * Here because the File menu and the title bar's Open recent must agree.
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

/** What the page tells the shell about the document it holds; `name` is absent with none open. */
export interface ShellDocumentState {
  readonly name?: string
  readonly unsaved: boolean
  /** Help › Guide me walks the ledger's screens, so it acts only where one is kept. */
  readonly guide: boolean
}

/**
 * The shell asking the app to do something. The File menu and a double-clicked
 * document are second ways to reach the header's buttons, never a second implementation.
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
  /** Help › Guide me: the guide's walk, picked up where it stopped. */
  | { readonly kind: 'guide' }
  /** File › Earlier copies of this document: the list, with Restore. */
  | { readonly kind: 'earlier-copies' }
  /** Help › About Emerald: the page's About, with the folder of earlier copies. */
  | { readonly kind: 'about' }

/**
 * The real filesystem, as much of it as the renderer may see. Every path must
 * have come back from `open`, `chooseSavePath` or the recents — a dialog the
 * user answered; any other is refused, so this is authority over picked files, not the disk.
 */
export interface EmeraldDocuments {
  /** Native open dialog, then read. `undefined` when the user cancelled. */
  open(): Promise<DocumentFile | undefined>
  /** Re-read a path already granted — the "reload from disk" behind a conflict. */
  read(path: string): Promise<DocumentFile>
  /** Opened before, most recent first; every path is granted, since each was chosen from a dialog once. */
  recents(): Promise<readonly RecentDocument[]>
  /** File › Open recent › Clear recent documents. Missing from an older shell. */
  clearRecents?(): Promise<void>
  /** A menu item, or a document the operating system handed us. Returns an unsubscribe. */
  onCommand(listener: (command: ShellCommand) => void): () => void
  /**
   * "I am listening now." Called once, right after `onCommand`. A document
   * handed over at launch is ready before the page, and a command sent before
   * the page subscribes is lost. `did-finish-load` is not this moment — the load
   * event can beat React's effects — so only the page can say it.
   */
  ready(): void
  /** Native save dialog. Returns the path, `undefined` when cancelled. */
  chooseSavePath(suggestedName: string): Promise<string | undefined>
  /** Write the document, atomically. Our own writes never come back as changes. */
  write(path: string, bytes: Uint8Array): Promise<void>
  /**
   * Keep a copy as `<name>.<label>.emd` in the document's folder of earlier
   * copies. The main process names it from a path it granted, so the page
   * chooses no path. `undefined` when that copy exists: it is never overwritten,
   * since the first copy is the one worth keeping.
   */
  backup(path: string, bytes: Uint8Array, label: string): Promise<string | undefined>
  mark(path: string): Promise<DocumentMarkReading>
  /** Copies taken before writes, newest first — rolling and named, marked by `before`. Empty when none. */
  earlierCopies(path: string): Promise<readonly EarlierCopy[]>
  /**
   * Put an earlier copy back: the file as it is now is copied first, then the
   * earlier one is written over it, atomically. Returns where the current file's
   * copy went. The page names the copy by the `name` `earlierCopies` gave — never
   * a path — and reopens the document afterwards.
   */
  restoreEarlierCopy(path: string, copy: string): Promise<string>
  /** Watch this document, or stop watching when `undefined`. One at a time. */
  watch(path: string | undefined): Promise<void>
  /**
   * Something else wrote the watched file. The listener is told only *that*, and
   * asks for details itself, so a push and a check on focus share one path.
   */
  onChanged(listener: () => void): () => void
  /**
   * What the window holds, pushed whenever it changes. The shell cannot see the
   * document, and must know before it lets the window close. Not `beforeunload`:
   * in Electron one that objects cancels the close with **no dialog at all**.
   * The name is what the close question names; the rest greys out File and Help.
   */
  setState(state: ShellDocumentState): void
  /** Close the window without asking again — the renderer has just saved. */
  closeWindow(): void
}

/**
 * What the renderer needs to draw a title bar that fits — the shell draws none
 * (D-130). The numbers come from `electron/windowChrome.ts`, which also
 * configures the window from them, so the two sides cannot drift.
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
   * Repaint the caption buttons Chromium draws (Windows and Linux). The theme
   * lives in the page's `localStorage`, which the shell cannot read, so the
   * window opens following the system and the page corrects it. A no-op on macOS.
   */
  setTheme(theme: 'light' | 'dark'): void
  /**
   * The language the page settled on, whenever it changes. The shell keeps the
   * last one in its own settings, draws its menu, dialogs and titles in it, and opens in it next time.
   */
  setLanguage(language: 'en' | 'he'): void
}

/* ------------------------------------------------- the local model runtime */

/**
 * The runtimes a person might already be running, both speaking HTTP on a
 * loopback port: what to look for before offering to install anything.
 */
export const RUNTIME_KINDS = ['ollama', 'lmstudio'] as const

export type RuntimeKind = (typeof RUNTIME_KINDS)[number]

/** What a person reads. The ids above are what the code compares. */
export const RUNTIME_LABELS: Readonly<Record<RuntimeKind, string>> = {
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
}

/**
 * One model a runtime says it has. **No context window, on purpose:** neither
 * runtime lists it, and both answer for one model at a time — the moment D-122
 * says the fit is decided.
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
 * What looking at one runtime's port found. `absent` (nothing listening) and
 * `unusable` (something else is — a port collision) are split, so nobody is
 * sent to install what they already have.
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

/** A local runtime and a model name, so nothing above has to know which runtime answered. */
export interface Provider {
  readonly runtime: RuntimeKind
  readonly origin: string
  readonly model: string
}

/**
 * What a model is asked, and under what ceilings. **No free-form conversation,
 * on purpose:** a model produces a mapping, never a value (D-132), so every call
 * wants a structured answer. `schema` is handed to the runtime as a grammar, not
 * asked for in the prompt, so prose instead of JSON cannot happen.
 */
export interface GenerateRequest {
  readonly provider: Provider
  /** Who the model is being, in one paragraph. */
  readonly system: string
  /** The question. Preloaded context belongs in here, not in a second turn. */
  readonly prompt: string
  /** A JSON Schema the answer must satisfy. Omitted means free text. */
  readonly schema?: unknown
  readonly limits?: GenerateLimits
}

/** The three ceilings; a run without each produced nothing over a long time (D-114). */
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

/**
 * The local model runtime, as much as the page may reach. **Nothing runs unless
 * a person asked** — nothing calls `detect` at launch, since a probe is a socket.
 * **The page never speaks to a runtime itself:** its session cancels anything not
 * `app://`, `blob:` or `data:` (D-124); the main process holds the connection,
 * under the loopback guard in `electron/runtimes.ts`.
 */
export interface EmeraldRuntimes {
  /** Every known runtime's port, in parallel: one entry per `RUNTIME_KINDS` member, always, in order. */
  detect(): Promise<readonly RuntimeProbe[]>
  /**
   * Ask the chosen model, and get an answer or a reason there is none.
   * **One at a time**: a second call in flight is refused, not queued — two
   * requests on one card each run at half speed. Never rejects for anything the
   * model or runtime did: a refusal, a timeout and a cap are all results.
   */
  generate(request: GenerateRequest): Promise<GenerateResult>
  /** Stop the generation in flight. Its promise resolves with `cancelled`. */
  cancel(): void
  /**
   * Tokens so far, while a generation runs; returns an unsubscribe. The first
   * token off a cold 17 GB model can be minutes away, and this keeps it from looking hung.
   */
  onProgress(listener: (tokens: number) => void): () => void
}

/** What Help › About says, and where the earlier copies are. */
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
  /** Help › License and Third-party notices, from `dist/`, in a window of its own. Missing from an older shell. */
  openText?(text: 'license' | 'notices'): Promise<void>
  /** Help › Source code: the repository's one address, in the system browser. The page names no URL. */
  openSource?(): Promise<void>
}

/**
 * **Updates, if you turn them on** (D-502). The main process asks and decides;
 * the page shows the notice and holds the switch, naming no address: the check
 * runs in a session of its own (`electron/updates.ts`, `network.ts`).
 */
export type UpdateNotice =
  /** Check for updates now, while it asks. */
  | { readonly kind: 'checking' }
  /**
   * A newer release, with Download and Later. On Windows with the setting on it
   * is said only when the download could not be made, and `unfetched` says why.
   */
  | { readonly kind: 'available'; readonly version: string; readonly unfetched?: string }
  /** Windows, after a press with the setting on: the newer installer is on its way. */
  | { readonly kind: 'downloading'; readonly version: string }
  /** Windows: downloaded and checked, `<version> is ready`, with Install and restart and Later. */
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
  /** Whether this app downloads a newer version itself (Windows) or only says so (macOS, unsigned). */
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
   * Install and restart: close the window the ordinary way — Cancel on the
   * unsaved-work question cancels the install — then run the downloaded installer
   * and reopen `reopen`, which the shell takes only if it handed it out. Missing from an older shell.
   */
  install?(reopen: string | undefined): Promise<void>
  onChange(listener: (state: UpdateState) => void): () => void
}

/**
 * **A file a cell points at** — the `file` column, opened from the page. The
 * one path the page names that the person did not pick in our dialog: the
 * shell hands it to the system's own app. Nothing is read into the page, so it
 * learns only whether a file is there and opened. `electron/linkedFiles.ts` is the gate.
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
 * **The addresses a `file` cell may hold besides a path: a local app's own.**
 * An allowlist, because any scheme left off might be a request (D-124, D-308).
 * The engine keeps the same list (`src/domain/format/file.ts`), and
 * `linkedFiles.test.ts` fails when they differ.
 */
export const LOCAL_SCHEMES: readonly string[] = ['obsidian']

/**
 * **Kinds of file that are programs**, which the shell shows in their folder and
 * never runs from a cell: a document arrives from elsewhere, and a click is not consent.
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
 * **A file named relative to a document, held to the document's folder**: the
 * path to write, or `undefined` when it leaves that folder or those under it.
 * One rule for every writer of a saved export — the command line, the tool
 * (`src/plugin/exportCommand.ts`) and `exportFiles.ts` — so a document someone
 * sends cannot make any of them write elsewhere.
 */
export function inDocumentFolder(paths: FolderPaths, documentPath: string, file: string): string | undefined {
  const folder = paths.dirname(paths.resolve(documentPath))
  const target = paths.resolve(folder, file)
  const inside = paths.relative(folder, target)
  return inside === '' || inside.startsWith('..') || paths.isAbsolute(inside) ? undefined : target
}

/**
 * **One saved export, as the app worked it out**: the file relative to the
 * document's folder, and its text. The main process decides where that is, and
 * refuses anywhere outside the folder.
 */
export interface ExportFile {
  readonly file: string
  readonly text: string
}

/**
 * `current` holds exactly these bytes, `differs` holds others, `missing` is not
 * there, `written` was just written, `refused` lies outside the document's
 * folder and was neither read nor written.
 */
export type ExportFileState = 'current' | 'differs' | 'missing' | 'written' | 'refused'

export interface ExportFileOutcome {
  readonly file: string
  readonly state: ExportFileState
}

/**
 * **A document's saved exports, written from Settings › Export.** Both calls
 * name the open document by a path the shell handed out; every file is held to
 * its folder **in the main process** (`electron/exportFiles.ts`), never only
 * here. Nothing on disk is read into the page: `check` answers a word per file.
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
  /** Missing from an older shell, which the page treats as no About of its own. */
  readonly app?: EmeraldApp
  /** Missing from an older shell, where a `file` cell shows its path and copies it. */
  readonly files?: EmeraldFiles  /** Missing from an older shell, which the page treats as no updates at all. */
  readonly updates?: EmeraldUpdates
  /** Missing from an older shell, which the page treats as no saved exports to write. */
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

/** The local model runtime's channels. */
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

/** Updates: six questions, and `changed` runs main → page. */
export const UPDATE_CHANNELS = {
  state: 'emerald:updates/state',
  setAutomatic: 'emerald:updates/set-automatic',
  checkNow: 'emerald:updates/check-now',
  later: 'emerald:updates/later',
  openReleasePage: 'emerald:updates/open-release-page',
  install: 'emerald:updates/install',
  changed: 'emerald:updates/changed',
} as const

/** A `file` cell's channels: every one a question, and `open` the only one that acts. */
export const FILE_CHANNELS = {
  choose: 'emerald:files/choose',
  present: 'emerald:files/present',
  open: 'emerald:files/open',
  show: 'emerald:files/show',
} as const

/** Saved exports: both name the open document, and the main process holds every file to its folder. */
export const EXPORT_CHANNELS = {
  check: 'emerald:exports/check',
  write: 'emerald:exports/write',
} as const

/** The window's own channels. Page → main, one-way. */
export const WINDOW_CHANNELS = {
  theme: 'emerald:window/theme',
  language: 'emerald:window/language',
} as const

/**
 * How the version reaches a sandboxed preload: `process.env` is not there and a
 * preload may not require `app`; an extra argv entry survives the sandbox with no IPC round trip.
 */
export const VERSION_ARGUMENT = '--emerald-version='

export function versionFromArguments(argv: readonly string[]): string {
  const found = argv.find((argument) => argument.startsWith(VERSION_ARGUMENT))
  return found === undefined ? '0.0.0' : found.slice(VERSION_ARGUMENT.length)
}
