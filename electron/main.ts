/**
 * The shell's main process: one window, the same bundle as `dist/` loaded from `app://`.
 * It adds what a process can enforce and a browser tab cannot: an origin the renderer
 * owns, a session that cancels any request to anywhere else (D-124), and a preload as the
 * only opening to Node. It wires the document's dialogs, write and watcher (`documents.ts`),
 * lets the renderer name only files the user pointed at, and places the frame (`windowChrome.ts`).
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  session,
  shell,
  type WebContents,
} from 'electron'

import { aboutCredits, aboutPanelOptions, BUNDLED_TEXTS, SOURCE_URL, type BundledText } from './about.ts'
import { APP_ORIGIN, APP_SCHEME, contentTypeFor, resolveAppRequest } from './appProtocol.ts'
import { APP_CHANNELS, DOCUMENT_CHANNELS, DOCUMENT_EXTENSION, EXPORT_CHANNELS, FILE_CHANNELS, RUNTIME_CHANNELS, UPDATE_CHANNELS, VERSION_ARGUMENT, WINDOW_CHANNELS, type AboutFacts, type GenerateRequest, type RecentDocument, type ShellCommand, type ShellDocumentState } from './bridge.ts'
import { backupsRoot } from './copies.ts'
import {
  createDocumentWatcher,
  createPathGrants,
  documentFromArguments,
  listEarlierCopies,
  measureEarlierCopies,
  readDocument,
  readDocumentMark,
  restoreEarlierCopy,
  withDocumentExtension,
  writeBackup,
  writeDocument,
  type DocumentWatcher,
} from './documents.ts'
import { checkExportFiles, exportFilesOf, writeExportFiles } from './exportFiles.ts'
import { openLinked, presentLinked, showLinked, type LinkedFileSystem } from './linkedFiles.ts'
import { keptLanguage, languageFrom, shellWords, withName, withSettings, type Language, type ShellWords } from './language.ts'
import { buildMenuTemplate, type MenuState } from './menu.ts'
import { isAllowedDownloadRequest, isAllowedRequest, isAllowedUpdateRequest } from './network.ts'
import { cancelGeneration, generate } from './generate.ts'
import { loadRecents, missingRecent, saveRecents, withRecent, withoutRecent } from './recents.ts'
import { detectRuntimes } from './runtimes.ts'
import { isolated } from '../src/core/text.ts'
import {
  automaticFrom,
  createUpdates,
  RELEASE_DOWNLOADS,
  RELEASES_LATEST,
  RELEASES_PAGE,
  reopenFrom,
  reopenText,
  TICK_MS,
  type Downloader,
  type Updates,
} from './updates.ts'
import { createWindowsDownloader, QuietNsisUpdater, UPDATER_PARTITION } from './windowsUpdater.ts'
import { titleBarOverlay, trafficLightPosition, usesControlsOverlay, windowBackground } from './windowChrome.ts'

/** Set only by `scripts/dev-desktop.mjs`: the renderer comes from Vite instead of `dist/` over `app://`. */
const DEV_SERVER_URL = process.env['EMERALD_DEV_SERVER_URL']

/** A release answer read instead of asking GitHub, to verify the notice; an unpackaged shell only. */
const UPDATE_ANSWER_FILE = process.env['EMERALD_UPDATE_ANSWER']

/**
 * A local feed laid out as a GitHub release (`<feed>v<version>/latest.yml` and the
 * installer), to verify Windows' download; an unpackaged shell only. With it set,
 * the download's gate allows that feed and no GitHub host.
 */
const UPDATE_FEED = process.env['EMERALD_UPDATE_FEED']

/** `dist/` sits beside `dist-electron/` in the repo and a packaged app alike, so no `isPackaged` branch. */
const RENDERER_ROOT = join(__dirname, '..', 'dist')

/**
 * The renderer loads its own script, stylesheet and fonts, and reaches nothing else. Two concessions:
 * - **`wasm-unsafe-eval`**: SQLite is WebAssembly, and Chromium will not instantiate a
 *   module under a CSP without it. It permits compiling wasm only — not `unsafe-eval`'s `eval`.
 * - **`unsafe-inline` for styles**: React `style` attributes and the hand-rolled SVG charts.
 * The session guard is what stops a request; this header stops the markup that would make one.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  // For the OCR worker (D-147): `'self'` is `app://` and `blob:` the worker script
  // built from it; neither reaches the network, and the session guard is untouched.
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

// Only before `app.ready`. `standard` gives the renderer a real origin — and with
// it `localStorage`, where the crash snapshot lives — and `secure` a secure context.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
])

// Every renderer, not only the ones created with `sandbox: true` below.
app.enableSandbox()

function serveRenderer(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppRequest(request.url, RENDERER_ROOT)
    if (file === undefined) return new Response('Not found', { status: 404 })

    try {
      const bytes = await readFile(file)
      return new Response(bytes, {
        headers: {
          'content-type': contentTypeFor(file),
          'content-security-policy': CONTENT_SECURITY_POLICY,
        },
      })
    } catch {
      // A broken or half-copied build: a 404 in the console, not a crash.
      return new Response('Not found', { status: 404 })
    }
  })
}

function guardSession(): void {
  const current = session.defaultSession

  current.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedRequest(details.url, DEV_SERVER_URL)
    if (!allowed) console.warn(`[emerald] blocked request to ${details.url}`)
    callback({ cancel: !allowed })
  })

  // A local-first app has nothing to ask the operating system for.
  current.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  current.setPermissionCheckHandler(() => false)
  current.setDevicePermissionHandler(() => false)
}

/**
 * Help's license and notices: a plain window over a file in `dist/`, served by the
 * same `app://` handler behind the same session guard. One window per text.
 */
const textWindows = new Map<BundledText, BrowserWindow>()

/** A page that crashes again this soon after its reload is not reloaded again. */
const CRASH_AGAIN_MS = 10_000

/**
 * "The window" — for menu commands, the unsaved-work question, a second launch —
 * is the document's: a license window must neither get a command nor reset the
 * page's listening flag.
 */
function isTextWindow(window: BrowserWindow): boolean {
  for (const open of textWindows.values()) if (open === window) return true
  return false
}

function documentWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter((window) => !isTextWindow(window))
}

function closeTextWindows(): void {
  for (const window of textWindows.values()) if (!window.isDestroyed()) window.close()
}

function openText(text: BundledText): void {
  const open = textWindows.get(text)
  if (open !== undefined && !open.isDestroyed()) {
    open.focus()
    return
  }
  const { file } = BUNDLED_TEXTS[text]
  const window = new BrowserWindow({
    width: 760,
    height: 720,
    title: words().windows[text],
    autoHideMenuBar: true,
    backgroundColor: windowBackground(currentTheme()),
    // No preload: a page of text has no business with the bridge.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  })
  // No menu of its own: on Windows and Linux the menu is the window's, and New and
  // Open… would act on the document's window behind it. On macOS the one menu bar is
  // the app's, and `fromMenu` brings the document's window forward first.
  if (process.platform !== 'darwin') window.removeMenu()
  // A text file has no <title>, and the page would otherwise rename the window to its URL.
  window.on('page-title-updated', (event) => event.preventDefault())
  window.on('closed', () => textWindows.delete(text))
  window.webContents.on('did-finish-load', () => dressText(window))
  textWindows.set(text, window)
  void window.loadURL(`${APP_ORIGIN}/${file}`)
}

/** The page's theme, which lives in its localStorage where the shell cannot read; the system's until it says. */
let pageTheme: 'light' | 'dark' | undefined

function currentTheme(): 'light' | 'dark' {
  return pageTheme ?? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
}

/**
 * **`settings.json`, the shell's per-machine settings** — the updates switch and
 * the language — read once and held, so writing one keeps the other. Writes are
 * chained, so the file ends as the last one left it.
 */
let settings: { text: string | undefined } | undefined
let settingsWrites: Promise<void> = Promise.resolve()

function settingsFile(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function settingsText(): string | undefined {
  if (settings === undefined) {
    let text: string | undefined
    try {
      text = readFileSync(settingsFile(), 'utf8')
    } catch {
      text = undefined
    }
    settings = { text }
  }
  return settings.text
}

function saveSettings(patch: Readonly<Record<string, unknown>>): Promise<void> {
  const text = withSettings(settingsText(), patch)
  settings = { text }
  const file = settingsFile()
  settingsWrites = settingsWrites.then(async () => {
    try {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, text)
    } catch (error) {
      // What was set still holds for this run; the next start reads what the file last kept.
      console.warn(`[emerald] could not write ${file}: ${String(error)}`)
    }
  })
  return settingsWrites
}

/**
 * **The language the shell writes in** (D-588): the page's last word, kept in
 * `settings.json` so the menu is right from the first frame after a restart, else
 * the computer's. `app.getLocale()` is right only once the app is ready.
 */
let shellLanguage: Language | undefined

function currentLanguage(): Language {
  shellLanguage ??= languageFrom(settingsText(), app.getLocale())
  return shellLanguage
}

function words(): ShellWords {
  return shellWords(currentLanguage())
}

/**
 * **Help's text in the app's theme and type**: the app's own stylesheet from
 * `dist/`, so every colour and size is a token, and the page's theme on `data-theme`.
 */
function dressText(window: BrowserWindow): void {
  if (window.isDestroyed()) return
  void window.webContents.insertCSS(textWindowCss())
  void window.webContents.executeJavaScript(
    `document.documentElement.dataset.theme = ${JSON.stringify(currentTheme())}`,
  )
}

let textCss: string | undefined

function textWindowCss(): string {
  if (textCss !== undefined) return textCss
  let sheet = ''
  try {
    const assets = join(RENDERER_ROOT, 'assets')
    const found = readdirSync(assets).find((name) => /^index-.*\.css$/.test(name))
    // Its fonts are named relative to the sheet, and a text window's page is one folder up.
    if (found !== undefined) sheet = readFileSync(join(assets, found), 'utf8').replaceAll('url(./', 'url(/assets/')
  } catch {
    // A half-copied build still shows the text, in the viewer's own look.
    sheet = ''
  }
  textCss = `${sheet}\npre { font: inherit; white-space: pre-wrap; margin: 0 auto; max-width: 80ch; padding: calc(var(--spacing) * 6); }`
  return textCss
}

/**
 * Help › Source code: a constant from `package.json` (`about.ts`), never a URL from
 * the renderer, opened in the person's own browser on a click — the page still reaches nothing.
 */
function openSource(): void {
  void shell.openExternal(SOURCE_URL)
}

/**
 * **Updates, if you turn them on** (D-502) — the one request this app makes, on
 * the setting or a press of Check for updates now. It asks from **a session of
 * its own**, which nothing the page loads runs in: the page's session refuses the
 * address either way, and this one allows that address alone, only while a check
 * asks (`isAllowedUpdateRequest`). It sends only the app's name, version and a
 * fixed language, and a redirect is an error, not a second host.
 */
function serveUpdates(): Updates {
  const stub = app.isPackaged || UPDATE_ANSWER_FILE === undefined || UPDATE_ANSWER_FILE === '' ? undefined : UPDATE_ANSWER_FILE
  const asking = session.fromPartition('emerald-updates')
  // The language too: Chromium would otherwise send the system's, which says where somebody is.
  asking.setUserAgent(`Emerald/${app.getVersion()}`, 'en')
  asking.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  asking.setPermissionCheckHandler(() => false)

  const downloads = serveDownloads(() => updates)
  const updates = createUpdates({
    version: app.getVersion(),
    automatic: automaticFrom(settingsText()),
    downloader: downloads,
    fetchLatest: async () => {
      if (stub !== undefined) return JSON.parse(await readFile(stub, 'utf8')) as unknown
      const response = await asking.fetch(RELEASES_LATEST, {
        headers: { accept: 'application/vnd.github+json' },
        redirect: 'error',
      })
      if (!response.ok) throw new Error(`GitHub answered ${String(response.status)}.`)
      return (await response.json()) as unknown
    },
    // If the file cannot be written the switch holds for this run; the next start reads off, the safe side.
    saveAutomatic: (on) => saveSettings({ automaticUpdates: on }),
    publish: (state) => {
      for (const window of documentWindows()) window.webContents.send(UPDATE_CHANNELS.changed, state)
    },
    now: () => Date.now(),
  })

  asking.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedUpdateRequest(details.url, updates.gateOpen())
    if (!allowed) console.warn(`[emerald] blocked update request to ${details.url}`)
    callback({ cancel: !allowed })
  })

  ipcMain.handle(UPDATE_CHANNELS.state, () => updates.state())
  ipcMain.handle(UPDATE_CHANNELS.setAutomatic, (_event, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('The setting is on or off.')
    return updates.setAutomatic(on)
  })
  ipcMain.handle(UPDATE_CHANNELS.checkNow, () => updates.checkNow())
  ipcMain.handle(UPDATE_CHANNELS.later, () => updates.later())
  // A constant — never an address the answer named.
  ipcMain.handle(UPDATE_CHANNELS.openReleasePage, () => shell.openExternal(RELEASES_PAGE))

  // At start, then hourly asking whether a day has passed; nothing at all while it is off.
  void updates.tick()
  const timer = setInterval(() => void updates.tick(), TICK_MS)
  app.on('will-quit', () => clearInterval(timer))
  return updates
}

/**
 * **Windows' download** (D-503): the updater in `windowsUpdater.ts`, its session
 * held to `isAllowedDownloadRequest` — one release's `latest.yml` and installer,
 * only while that version is downloading — with the same user agent and language
 * as the check and the updater's staging-id header dropped. `undefined` (a newer
 * version is only said) on macOS, whose updater needs a signed app, and in an
 * unpackaged shell not pointed at a local feed.
 */
function serveDownloads(updates: () => Updates): Downloader | undefined {
  if (process.platform !== 'win32') return undefined
  const feed = app.isPackaged || UPDATE_FEED === undefined || UPDATE_FEED === '' ? undefined : UPDATE_FEED
  if (!app.isPackaged && feed === undefined) return undefined
  const base = feed ?? RELEASE_DOWNLOADS

  // Created here first, with the options the updater asks for, so the guard is on the session it uses.
  const fetching = session.fromPartition(UPDATER_PARTITION, { cache: false })
  fetching.setUserAgent(`Emerald/${app.getVersion()}`, 'en')
  fetching.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  fetching.setPermissionCheckHandler(() => false)
  fetching.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedDownloadRequest(details.url, updates().downloading(), base)
    if (!allowed) console.warn(`[emerald] blocked update download request to ${details.url}`)
    callback({ cancel: !allowed })
  })
  fetching.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders }
    for (const name of Object.keys(headers)) if (name.toLowerCase() === 'x-user-staging-id') delete headers[name]
    callback({ requestHeaders: headers })
  })

  const updater = new QuietNsisUpdater()
  if (feed !== undefined) {
    // An unpackaged shell has no app-update.yml; this names the cache, as the installed one does.
    const config = join(app.getPath('userData'), 'dev-app-update.yml')
    try {
      writeFileSyncSafe(config, 'updaterCacheDirName: emerald-updater-dev\n')
    } catch (error) {
      console.warn(`[emerald] could not write ${config}: ${String(error)}`)
    }
    updater.forceDevUpdateConfig = true
    updater.updateConfigPath = config
  }
  return createWindowsDownloader(updater, { version: app.getVersion(), base })
}

/** `writeFileSync`, making the folder first: the app's folder does not exist on a first run. */
function writeFileSyncSafe(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/**
 * The document side: dialogs, file operations, recents, the File menu, and the
 * documents the operating system hands us. `grants` is the access model: a path
 * is usable only once the user pointed at it — a dialog this run, or the recents
 * (D-128). Not a defence against a hostile page, but so that a renderer mistake
 * stays about the user's document and not about the user's disk.
 */
function serveDocuments(updates: Updates): void {
  const grants = createPathGrants()
  const recentsFile = join(app.getPath('userData'), 'recents.json')
  let recents: readonly RecentDocument[] = []

  /** A document handed over before the page listens — the ordinary case at launch; flushed on `ready`. */
  let pendingOpen: string | undefined
  let listening = false

  /** Pushed by the renderer, since the shell cannot see inside the document. */
  let held: ShellDocumentState = { unsaved: false, guide: false }
  const menuState = (): MenuState => ({ document: held.name !== undefined, guide: held.guide })

  const watcher: DocumentWatcher = createDocumentWatcher(() => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(DOCUMENT_CHANNELS.changed)
    }
  })
  app.on('will-quit', () => watcher.close())

  /** Asked at each dialog, so the filter's name is in the language now. */
  const filters = () => [
    { name: words().dialogs.documentFilter, extensions: [DOCUMENT_EXTENSION.replace(/^\./, '')] },
  ]

  function send(command: ShellCommand): void {
    const [window] = documentWindows()
    if (window === undefined || !listening) {
      // Only `open-path` is worth holding: the rest come from a menu, which needs a window.
      if (command.kind === 'open-path') pendingOpen = command.path
      return
    }
    window.webContents.send(DOCUMENT_CHANNELS.command, command)
  }

  /**
   * On macOS the one menu bar is the app's, so a key pressed in a text window
   * reaches it too: the document's window comes forward first, not acted on out of sight.
   */
  function fromMenu(command: ShellCommand): void {
    const focused = BrowserWindow.getFocusedWindow()
    if (focused !== null && isTextWindow(focused)) documentWindows()[0]?.focus()
    send(command)
  }

  function refreshMenu(): void {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        buildMenuTemplate(
          process.platform,
          recents,
          {
            send: fromMenu,
            clearRecents: () => void writeRecents([]),
            // The page's About, not the native panel: it shows the folder of earlier copies with a button to open it.
            showAbout: () => fromMenu({ kind: 'about' }),
            openText,
            openSource,
            checkForUpdates: () => void updates.checkNow(),
          },
          menuState(),
          words(),
        ),
      ),
    )
  }

  /** The page's language, said on every change: kept for the next start, the menu and Help's windows redrawn. */
  ipcMain.on(WINDOW_CHANNELS.language, (_event, value: unknown) => {
    if (value !== 'en' && value !== 'he') return
    if (keptLanguage(settingsText()) !== value) void saveSettings({ language: value })
    if (value === currentLanguage()) return
    shellLanguage = value
    refreshMenu()
    for (const [text, window] of textWindows) if (!window.isDestroyed()) window.setTitle(words().windows[text])
  })

  /** The page's word on what it holds; the menu is rebuilt only when what it greys out by moves. */
  function hold(next: ShellDocumentState): void {
    const before = menuState()
    held = next
    const after = menuState()
    if (before.document !== after.document || before.guide !== after.guide) refreshMenu()
  }

  /** The one place recents change: the list, the menu and the file stay in step. */
  async function writeRecents(next: readonly RecentDocument[]): Promise<void> {
    recents = next
    refreshMenu()
    try {
      await saveRecents(recentsFile, next)
    } catch (error) {
      // Noted, not raised: a save must not fail because the recents could not be written.
      console.warn(`[emerald] could not write ${recentsFile}: ${String(error)}`)
    }
  }

  /** A document the user chose: granted, remembered, and offered by the OS too. */
  function noteOpened(path: string): string {
    const full = grants.grant(path)
    app.addRecentDocument(full)
    void writeRecents(withRecent(recents, full, Date.now()))
    return full
  }

  function granted(value: unknown): string {
    if (typeof value !== 'string' || !grants.isGranted(value)) {
      // Reaches the page as a rejected promise, which the store shows as an error.
      throw new Error('That file was never opened here. Use Open… to choose it.')
    }
    return value
  }

  /** Every path the recents list remembers is one the user chose once. */
  async function restoreRecents(): Promise<void> {
    recents = await loadRecents(recentsFile)
    for (const entry of recents) grants.grant(entry.path)
    refreshMenu()
  }

  ipcMain.handle(DOCUMENT_CHANNELS.open, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const result =
      window === null
        ? await dialog.showOpenDialog({ filters: filters(), properties: ['openFile'] })
        : await dialog.showOpenDialog(window, { filters: filters(), properties: ['openFile'] })

    const [picked] = result.filePaths
    if (result.canceled || picked === undefined) return undefined
    return readDocument(noteOpened(picked))
  })

  ipcMain.handle(DOCUMENT_CHANNELS.chooseSavePath, async (event, suggestedName: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    // Spread, not an explicit `undefined`: under `exactOptionalPropertyTypes` they differ.
    const options = {
      // Windows would otherwise title it Save As, under an item that says something else.
      title: words().dialogs.saveAsTitle,
      filters: filters(),
      ...(typeof suggestedName === 'string' ? { defaultPath: suggestedName } : {}),
    }
    const result =
      window === null
        ? await dialog.showSaveDialog(options)
        : await dialog.showSaveDialog(window, options)

    if (result.canceled || result.filePath === undefined || result.filePath === '') return undefined
    return noteOpened(withDocumentExtension(result.filePath))
  })

  ipcMain.handle(DOCUMENT_CHANNELS.read, async (_event, path: unknown) => {
    const file = granted(path)
    let read: Awaited<ReturnType<typeof readDocument>>
    try {
      read = await readDocument(file)
    } catch (error) {
      // A recent that is gone leaves the list rather than offering to fail again.
      void writeRecents(withoutRecent(recents, file))
      throw missingRecent(error, file)
    }
    // Opened from the list, it rises to the top of it, as one picked from Open… does.
    noteOpened(file)
    return read
  })

  ipcMain.handle(DOCUMENT_CHANNELS.write, async (_event, path: unknown, bytes: unknown) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('A document is written as bytes.')
    const file = granted(path)
    // Noted before the write's own filesystem event can arrive, so a save is never reported as a change.
    watcher.noteOurWrite(file, await writeDocument(file, bytes))
  })

  ipcMain.handle(DOCUMENT_CHANNELS.mark, (_event, path: unknown) => readDocumentMark(granted(path)))

  // The same folder of earlier copies the plugin writes to, local and never
  // Electron's roaming `userData`. Read per call, so the variable that moves it moves it for both.
  const copiesRoot = (): string => backupsRoot(process.platform, process.env, homedir())

  // A named copy of a document this window holds. The page names neither the
  // folder nor the file: both come from the granted path.
  ipcMain.handle(DOCUMENT_CHANNELS.backup, async (_event, path: unknown, bytes: unknown, label: unknown) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('A document is written as bytes.')
    if (typeof label !== 'string') throw new Error('A backup is labelled with a word.')
    return writeBackup(copiesRoot(), granted(path), bytes, label)
  })

  ipcMain.handle(DOCUMENT_CHANNELS.earlierCopies, (_event, path: unknown) =>
    listEarlierCopies(copiesRoot(), granted(path)),
  )

  // The page names a copy by the name the list gave it; the folder comes from
  // the granted path, and `restoreEarlierCopy` refuses any other name.
  ipcMain.handle(DOCUMENT_CHANNELS.restoreEarlierCopy, async (_event, path: unknown, copy: unknown) => {
    if (typeof copy !== 'string') throw new Error('An earlier copy is named by its file name.')
    const file = granted(path)
    // The recents name the folders made before each one recorded its document.
    const restored = await restoreEarlierCopy(
      copiesRoot(),
      file,
      copy,
      new Date(),
      recents.map((each) => each.path),
    )
    // Our own write, like a save: the watcher must not report it as somebody else's.
    watcher.noteOurWrite(file, restored.mark)
    return restored.safetyCopy
  })

  ipcMain.handle(APP_CHANNELS.about, async (): Promise<AboutFacts> => {
    const panel = aboutPanelOptions(app.getVersion())
    return {
      applicationName: panel.applicationName,
      version: panel.applicationVersion,
      copyright: panel.copyright,
      credits: aboutCredits(app.getVersion(), SOURCE_URL, 'page'),
      backups: await measureEarlierCopies(copiesRoot()),
    }
  })

  ipcMain.handle(APP_CHANNELS.openBackupsFolder, async () => {
    const root = copiesRoot()
    // Made if it is not there yet, so the button opens an empty folder rather than failing.
    await mkdir(root, { recursive: true })
    const failure = await shell.openPath(root)
    if (failure !== '') throw new Error(failure)
  })

  // The document the window works on, which the page points at on every open,
  // save and Save as (`src/data/storage/desktop.ts`).
  let openDocument: string | undefined
  ipcMain.handle(DOCUMENT_CHANNELS.watch, (_event, path: unknown) => {
    openDocument = path === undefined ? undefined : granted(path)
    return watcher.watch(openDocument)
  })

  // Saved exports: only the open document's, every file held to its folder here
  // in the main process (`exportFiles.ts`), never only in the page that sent the names.
  const openExporting = (path: unknown): string => {
    const file = granted(path)
    if (file !== openDocument) throw new Error('Saved exports are written for the document open in this window.')
    return file
  }
  ipcMain.handle(EXPORT_CHANNELS.check, (_event, path: unknown, files: unknown) =>
    checkExportFiles(openExporting(path), exportFilesOf(files)),
  )
  ipcMain.handle(EXPORT_CHANNELS.write, (_event, path: unknown, files: unknown) =>
    writeExportFiles(openExporting(path), exportFilesOf(files)),
  )

  ipcMain.handle(DOCUMENT_CHANNELS.recents, () => recents)
  ipcMain.handle(DOCUMENT_CHANNELS.clearRecents, () => writeRecents([]))

  // The page names which text, and only one of the two; the address is never the page's.
  ipcMain.handle(APP_CHANNELS.openText, (_event, text: unknown) => {
    if (text !== 'license' && text !== 'notices') throw new Error('No such text.')
    openText(text)
  })
  ipcMain.handle(APP_CHANNELS.openSource, () => openSource())

  ipcMain.on(DOCUMENT_CHANNELS.ready, () => {
    listening = true
    const path = pendingOpen
    pendingOpen = undefined
    if (path !== undefined) send({ kind: 'open-path', path })
  })

  ipcMain.on(DOCUMENT_CHANNELS.state, (_event, value: unknown) => {
    const row = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
    const name = row['name']
    hold({
      ...(typeof name === 'string' && name !== '' ? { name } : {}),
      unsaved: row['unsaved'] === true,
      guide: row['guide'] === true,
    })
  })

  ipcMain.on(DOCUMENT_CHANNELS.closeWindow, (event) => {
    // The renderer has just saved, answering the question below. `destroy`, not
    // `close`, so the guard does not ask again.
    BrowserWindow.fromWebContents(event.sender)?.destroy()
  })

  /**
   * The question a document-based app owes the person closing it. Not
   * `beforeunload`: in Electron one that objects cancels the close and shows
   * **nothing**, a window that refuses to shut and never says why.
   */
  function guardClose(window: BrowserWindow): void {
    window.on('close', (event) => {
      if (!held.unsaved || isTextWindow(window)) return
      // A crashed page holds nothing to save — its crash snapshot is offered back when
      // it opens — and asking would send Save to nobody, leaving the window open.
      if (window.webContents.isCrashed()) return
      event.preventDefault()

      // Names the document, and says restart when Install and restart is what closes it.
      const said = words().dialogs
      const name = isolated(held.name ?? said.thisDocument)
      const choice = dialog.showMessageBoxSync(window, {
        type: 'warning',
        buttons: [said.save, said.dontSave, said.cancel],
        defaultId: 0,
        cancelId: 2,
        message: withName(installing ? said.unsavedRestarting : said.unsavedClosing, name),
        detail: installing ? said.unsavedRestartingDetail : said.unsavedDetail,
      })

      if (choice === 1) window.destroy()
      // The renderer saves, then asks to be closed: a save refused because the file
      // changed underneath (D-092) leaves the window open on the conflict.
      else if (choice === 0) send({ kind: 'save-and-close' })
      // Cancel keeps the window, and an Install and restart that asked for the close is off.
      else stopInstalling()
    })
  }

  /**
   * **Install and restart**: the window closes the ordinary way, unsaved-work
   * question included, and the installer runs only once the app quits because of
   * it; Cancel cancels it. The open document is written down first, if this run
   * handed it out, and reopened after the installer. The document is never touched.
   */
  const reopenFile = join(app.getPath('userData'), 'reopen.json')
  let installing = false

  function stopInstalling(): void {
    if (!installing) return
    installing = false
    void rm(reopenFile, { force: true })
  }

  ipcMain.handle(UPDATE_CHANNELS.install, async (_event, reopen: unknown) => {
    if (updates.ready() === undefined) throw new Error('No update is ready to install.')
    const path = typeof reopen === 'string' && grants.isGranted(reopen) ? reopen : undefined
    await mkdir(app.getPath('userData'), { recursive: true })
    if (path === undefined) await rm(reopenFile, { force: true })
    else await writeFile(reopenFile, reopenText(path))
    installing = true
    closeTextWindows()
    for (const window of documentWindows()) window.close()
  })

  app.on('will-quit', () => {
    if (!installing) return
    installing = false
    if (!updates.install()) rmSync(reopenFile, { force: true })
  })

  /** The document Install and restart wrote down, once, and only if the recents still grant it. */
  function takeReopen(): string | undefined {
    let text: string | undefined
    try {
      text = readFileSync(reopenFile, 'utf8')
      rmSync(reopenFile, { force: true })
    } catch {
      return undefined
    }
    const path = reopenFrom(text)
    return path !== undefined && grants.isGranted(path) ? path : undefined
  }

  /** A document the OS handed us, from any of the three ways it can arrive. */
  function openFromSystem(path: string | undefined): void {
    if (path === undefined) return
    send({ kind: 'open-path', path: noteOpened(path) })
  }

  app.on('open-file', (event, path) => {
    // macOS: a double-click, a drop on the dock icon, or the dock's own recents.
    event.preventDefault()
    openFromSystem(path)
  })

  app.on('second-instance', (_event, argv) => openFromSystem(documentFromArguments(argv)))

  /**
   * **A page that crashes reloads** (D-532), onto the notice offering back what its
   * crash snapshot kept. A second crash within `CRASH_AGAIN_MS` of that reload is
   * not reloaded into a loop: it says so, once.
   */
  let reloadedAt = 0

  function recover(window: BrowserWindow, reason: string): void {
    if (reason === 'clean-exit' || window.isDestroyed()) return
    listening = false
    hold({ unsaved: false, guide: false })
    const now = Date.now()
    if (now - reloadedAt < CRASH_AGAIN_MS) {
      void dialog.showMessageBox(window, {
        type: 'error',
        message: words().dialogs.crashedAgain,
        detail: words().dialogs.crashedAgainDetail,
      })
      return
    }
    reloadedAt = now
    window.webContents.reload()
  }

  app.on('browser-window-created', (_event, window) => {
    guardClose(window)
    // A reload throws away the subscription, and the page says so again when it
    // comes back. Asked at the event, since a text window is not in `textWindows`
    // until its constructor returns. **A new document only, never a move within
    // one**: `did-start-loading` also fires for every `#/` route, which would
    // stop the File menu reaching the page after the first click in the rail.
    window.webContents.on('did-start-navigation', (details) => {
      if (isTextWindow(window) || !details.isMainFrame || details.isSameDocument) return
      listening = false
      hold({ unsaved: false, guide: false })
    })
    window.webContents.on('render-process-gone', (_gone, details) => {
      if (!isTextWindow(window)) recover(window, details.reason)
    })
  })

  void restoreRecents().then(() => openFromSystem(documentFromArguments(process.argv) ?? takeReopen()))
}

/**
 * The local model runtime: the one socket this process opens, and only when
 * somebody asked. The renderer cannot reach `localhost` (D-124); the main process
 * answers for it, and `electron/runtimes.ts` refuses any origin not this machine's
 * loopback — tested, because Node's `fetch` does not pass the session guard.
 * Registered at startup, **called at startup by nothing**: that is off by default.
 */
function serveRuntimes(): void {
  ipcMain.handle(RUNTIME_CHANNELS.detect, () => detectRuntimes())

  ipcMain.handle(RUNTIME_CHANNELS.generate, (event, request: unknown) =>
    // Progress goes to the window that asked, so two windows never see each other's count.
    generate(request as GenerateRequest, (tokens) => {
      if (!event.sender.isDestroyed()) event.sender.send(RUNTIME_CHANNELS.progress, tokens)
    }),
  )

  ipcMain.on(RUNTIME_CHANNELS.cancel, () => cancelGeneration())
}

/**
 * **A `file` cell's four questions**: pick, is it there, open, show in folder.
 * `linkedFiles.ts` is the gate — no program run, no share reached, no address but
 * a local app's — and the page gets back only a picked path, a yes or no, or why not.
 */
function serveFiles(): void {
  const io: LinkedFileSystem = {
    shell,
    platform: process.platform,
    exists: async (path) => {
      try {
        await stat(path)
        return true
      } catch {
        return false
      }
    },
  }

  ipcMain.handle(FILE_CHANNELS.choose, async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options = { properties: ['openFile' as const] }
    const result = window === null ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options)
    const [picked] = result.filePaths
    return result.canceled || picked === undefined ? undefined : picked
  })
  ipcMain.handle(FILE_CHANNELS.present, (_event, paths: unknown) => presentLinked(paths, io))
  ipcMain.handle(FILE_CHANNELS.open, (_event, target: unknown) => openLinked(target, io))
  ipcMain.handle(FILE_CHANNELS.show, (_event, path: unknown) => showLinked(path, io))
}

/**
 * The page's theme, for the caption buttons Chromium paints. `setTitleBarOverlay`
 * throws where there is no overlay, so macOS never reaches it.
 */
function serveWindow(): void {
  ipcMain.on(WINDOW_CHANNELS.theme, (event, value: unknown) => {
    if (value !== 'light' && value !== 'dark') return
    pageTheme = value
    // Help's text windows follow the page's theme, not the system's.
    for (const window of textWindows.values()) {
      if (window.isDestroyed()) continue
      window.setBackgroundColor(windowBackground(value))
      dressText(window)
    }
    if (!usesControlsOverlay(process.platform)) return
    BrowserWindow.fromWebContents(event.sender)?.setTitleBarOverlay(titleBarOverlay(value))
  })
}

/** Applied to every `WebContents` the app ever creates, not only the first. */
function hardenContents(contents: WebContents): void {
  // Nowhere for a second window to go; `window.open` and `target="_blank"` both land here.
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))

  contents.on('will-navigate', (event, url) => {
    const home = DEV_SERVER_URL ?? APP_ORIGIN
    if (!url.startsWith(home)) event.preventDefault()
  })

  contents.on('will-attach-webview', (event) => event.preventDefault())

  // The menu bar is behind Alt on Windows and Linux; this key works either way.
  contents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return
    const key = input.key.toLowerCase()
    const toggle =
      input.key === 'F12' ||
      (input.control && input.shift && key === 'i') ||
      (input.meta && input.alt && key === 'i')
    if (toggle) contents.toggleDevTools()
  })
}

/**
 * The app draws its own title bar (D-130). `hidden` keeps the drag, double-click
 * to maximise and Windows' snap layouts but paints no bar; macOS keeps its traffic
 * lights, moved down, and Windows and Linux get an overlay in colours we hand it.
 */
function frameOptions(): Electron.BrowserWindowConstructorOptions {
  const dark = nativeTheme.shouldUseDarkColors
  if (usesControlsOverlay(process.platform)) {
    // The system's until the renderer says, since the shell cannot read its localStorage.
    return { titleBarStyle: 'hidden', titleBarOverlay: titleBarOverlay(dark ? 'dark' : 'light') }
  }
  return { titleBarStyle: 'hidden', trafficLightPosition: trafficLightPosition() }
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Emerald',
    ...frameOptions(),
    // Behind Alt on Windows and Linux: every menu item is a palette command too.
    autoHideMenuBar: true,
    // A packaged app takes its icon from the executable; the dev loop would otherwise wear Electron's.
    ...(app.isPackaged ? {} : { icon: join(__dirname, '..', 'build', 'icon.png') }),
    // Shown on `ready-to-show`, so the first sight is the app, not a white rectangle.
    show: false,
    // The page's theme is in localStorage, read before its first paint; this follows
    // the system or the page's last word. `--color-background`, held by `windowChrome.test.ts`.
    backgroundColor: windowBackground(currentTheme()),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      additionalArguments: [`${VERSION_ARGUMENT}${app.getVersion()}`],
    },
  })

  window.once('ready-to-show', () => window.show())
  // Help's text windows belong to the document's: they do not keep the app open after it.
  window.on('closed', () => closeTextWindows())
  void window.loadURL(DEV_SERVER_URL ?? `${APP_ORIGIN}/index.html`)
}

/**
 * One instance: a double-clicked `.emd` must reach the open window, not start a
 * second writer over the same file. The second launch's argument reaches the
 * first by `second-instance`, which `serveDocuments` handles.
 */
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [existing] = documentWindows()
    if (existing === undefined) return
    if (existing.isMinimized()) existing.restore()
    existing.focus()
  })

  app.on('web-contents-created', (_event, contents) => hardenContents(contents))

  // Windows groups taskbar buttons and the jump list by this id; it must match
  // `appId` in `electron-builder.yml` or `addRecentDocument` lands nowhere.
  if (process.platform === 'win32') app.setAppUserModelId('com.kfireliyahu.emerald')

  void app.whenReady().then(() => {
    // macOS shows it from the app menu, Windows and Linux from Help › About Emerald.
    app.setAboutPanelOptions(aboutPanelOptions(app.getVersion()))
    guardSession()
    serveRenderer()
    serveDocuments(serveUpdates())
    serveWindow()
    serveRuntimes()
    serveFiles()

    createWindow()

    app.on('activate', () => {
      if (documentWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
