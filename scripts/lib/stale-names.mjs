/**
 * A comment that names what is not there (D-668). The survey of the comments
 * found 15 of 25 checked claims false, and the cheapest kind to catch is a
 * name: a backticked identifier nothing declares, or a path that is not in the
 * repository. A comment cannot be compiled, so this compiles the one part of it
 * that can be. `npm run docs:check` fails on what it finds; run alone,
 * `node scripts/lib/stale-names.mjs` prints every one with its file and line.
 *
 * What it reads: the comments of every tracked `.ts`, `.tsx`, `.mjs`, `.cjs`,
 * `.js` and `.mts` under `src/`, `electron/`, `scripts/` and `hosts/`.
 *
 * What it accepts:
 *
 * - **A backticked identifier** in camelCase or PascalCase with a second hump
 *   (`listFormats`, `FormatRows`) when the same word is spelled outside a
 *   comment in those folders, in `package.json`, `tsconfig.json` or
 *   `vite.config.ts`, or in a note under `docs/` (a ledger table's field in
 *   `docs/packs/ledger/04-data-model.md`). `docs/archive/` and `docs/history/`
 *   do not count: a name only history spells is gone. A snake_case word, a
 *   single word and anything with a space are not checked — they are columns,
 *   tool names and prose. In `a.b` each part is checked; in `f(x)`, `f` is.
 * - **A path** — `docs/…`, `src/…`, `electron/…`, `scripts/…`, `hosts/…`,
 *   backticked or not — when git ignores it, or when it exists as a file or a folder, with or without
 *   its extension, or when a file in its folder starts with it and a `-` or a
 *   `.` (`docs/packs/ledger/f06`). A glob or a placeholder (`*`, `<`, `{`,
 *   `NN`, `...`) is not checked.
 * - **A backticked file name** ending `.ts`, `.tsx`, `.mjs`, `.cjs`, `.js`,
 *   `.mts`, `.json` or `.md` when a tracked file anywhere has that name. A
 *   document, a feed or a page (`.emd`, `.yml`, `.html`) is not checked, and
 *   nor is a bare extension (`.format.md`).
 *
 * A name it cannot judge — a library's type the code never spells, a file a
 * build or a host writes, an example a comment invents — goes in `ALLOWED`.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const SOURCE = /\.(ts|tsx|mjs|cjs|js|mts)$/
const FOLDERS = ['src', 'electron', 'scripts', 'hosts']
const CONFIG = ['package.json', 'tsconfig.json', 'vite.config.ts']

/** Names that are true and that nothing here spells. */
const ALLOWED = new Set([
  // Types and options of a library or the platform.
  'IpcRendererEvent', 'BlobPart', 'ArrayBufferLike', 'SharedArrayBuffer', 'KeyframeEffect', 'McpUiStyleVariableKey',
  'McpServer', 'registerTool', 'getSnapshot', 'imageHeight', 'appId', 'sssZ', 'Node.js',
  // Files a build, a host or the app writes, outside the repository.
  'hooks.mjs', 'server.mjs', 'status-line.mjs', 'main.cjs', 'npm-cli.js', 'npx-cli.js', 'recents.json', 'bundled.json',
  'claude_desktop_config.json',
  // Examples a comment or a test makes up.
  'rows.json', 'flour.md', 'Catalog.ts', 'src/a.ts',
])

/**
 * False names in a file the Claude plugin ships (`hosts/claude/mod/`, its `.mjs`
 * hooks): a change there is a plugin release (`hosts/claude/plugin.test.ts`),
 * so each waits for the next one and leaves this set with it.
 */
const HELD = new Set(['hosts/claude/mod/project.ts project.test.ts'])

/**
 * One file split into its comments and the rest. A scanner rather than a
 * regex, since `//` inside a string and a `/` that starts a regex both fool a
 * regex; a template literal's `${…}` is code, so it is followed one level deep.
 */
export function splitComments(text) {
  const comments = []
  let code = ''
  let i = 0
  let line = 1
  const n = text.length
  let lastSignificant = ''
  const regexMayStart = () => lastSignificant === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(lastSignificant)
  while (i < n) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      const stop = end < 0 ? n : end
      comments.push({ line, start: i + 2, text: text.slice(i + 2, stop) })
      i = stop
      continue
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end < 0 ? n : end + 2
      const body = text.slice(i + 2, stop - 2)
      comments.push({ line, start: i + 2, text: body })
      line += body.split('\n').length - 1
      i = stop
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      let depth = 0
      while (j < n) {
        const d = text[j]
        if (d === '\\') {
          j += 2
          continue
        }
        if (c === '`' && d === '$' && text[j + 1] === '{') {
          depth += 1
          j += 2
          continue
        }
        if (c === '`' && depth > 0 && d === '}') {
          depth -= 1
          j += 1
          continue
        }
        if (d === c && depth === 0) break
        if (d === '\n' && c !== '`') break
        j += 1
      }
      const literal = text.slice(i, j + 1)
      code += literal
      line += literal.split('\n').length - 1
      lastSignificant = c
      i = j + 1
      continue
    }
    if (c === '/' && regexMayStart()) {
      let j = i + 1
      let inClass = false
      while (j < n && text[j] !== '\n') {
        const d = text[j]
        if (d === '\\') {
          j += 2
          continue
        }
        if (d === '[') inClass = true
        else if (d === ']') inClass = false
        else if (d === '/' && !inClass) break
        j += 1
      }
      if (j >= n || text[j] === '\n') {
        // No closing slash on the line: a division, not a regex.
        code += c
        lastSignificant = c
        i += 1
        continue
      }
      code += text.slice(i, j + 1)
      lastSignificant = '/'
      i = j + 1
      continue
    }
    if (c === '\n') line += 1
    if (!/\s/.test(c)) lastSignificant = /[\w$)\]]/.test(c) ? 'w' : c
    code += c
    i += 1
  }
  return { comments, code }
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/
/** camelCase, or PascalCase with a second hump: what a function, a component or a type is called. */
const cased = (word) => /^[a-z]/.test(word) ? /[A-Z]/.test(word) && /[a-z]/.test(word) : /^[A-Z]/.test(word) && /[a-z][A-Z]/.test(word)
const PATH = /(?<![\w./-])((?:docs|src|electron|scripts|hosts)\/[\w./@-]*[\w/])/g
/** A file the repository could hold; a document, a feed or a page (`.emd`, `.yml`, `.html`) is not checked. */
const FILE_NAME = /^\w[\w.-]*\.(?:ts|tsx|mjs|cjs|js|mts|json|md)$/

/** What each backticked span names: its cased identifiers, or a file name. */
function backticked(span) {
  const names = []
  const trimmed = span.trim()
  if (FILE_NAME.test(trimmed) && !trimmed.includes('/')) return /NN/.test(trimmed) ? [] : [{ kind: 'file', name: trimmed }]
  if (/\s/.test(trimmed) && !/^[\w$.]+\(.*\)$/.test(trimmed)) return names
  const head = trimmed.replace(/\(.*$/, '').replace(/<.*$/, '').replace(/\[\]$/, '')
  for (const part of head.split('.')) {
    if (IDENTIFIER.test(part) && cased(part)) names.push({ kind: 'identifier', name: part })
  }
  return names
}

/** Every false name in the comments under the four folders, by file and line. */
export function staleCommentNames(root) {
  const tracked = execFileSync('git', ['ls-files', ...FOLDERS], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
  const everything = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  const baseNames = new Set(everything.map((file) => file.split('/').pop()))
  const sources = tracked.filter((file) => SOURCE.test(file))

  // The configuration spells names too (`exactOptionalPropertyTypes`, `setupFiles`), and so do the notes.
  const notes = everything.filter((file) => file.startsWith('docs/') && file.endsWith('.md') && !/^docs\/(archive|history)\//.test(file))
  const words = new Set(
    [...CONFIG, ...notes]
      .filter((file) => fs.existsSync(path.join(root, file)))
      .flatMap((file) => fs.readFileSync(path.join(root, file), 'utf8').match(/[A-Za-z_$][\w$]*/g) ?? []),
  )
  const commentsByFile = []
  for (const file of sources) {
    const { comments, code } = splitComments(fs.readFileSync(path.join(root, file), 'utf8'))
    for (const word of code.matchAll(/[A-Za-z_$][\w$]*/g)) words.add(word[0])
    commentsByFile.push([file, comments])
  }

  const exists = (relative) => {
    const clean = relative.replace(/[./]+$/, '')
    if (fs.existsSync(path.join(root, clean))) return true
    if (['.ts', '.tsx', '.mjs', '.md'].some((ext) => fs.existsSync(path.join(root, clean + ext)))) return true
    // A note cited by its number alone — `docs/packs/ledger/f06` — names the one file it starts.
    const folder = path.join(root, path.dirname(clean))
    const start = path.basename(clean)
    return fs.existsSync(folder) && fs.readdirSync(folder).some((entry) => entry.startsWith(start + '-') || entry.startsWith(start + '.'))
  }

  const stale = []
  for (const [file, comments] of commentsByFile) {
    for (const comment of comments) {
      const lines = comment.text.split('\n')
      lines.forEach((text, offset) => {
        const at = `${file}:${comment.line + offset}`
        for (const match of text.matchAll(/`([^`\n]+)`/g)) {
          for (const { kind, name } of backticked(match[1])) {
            if (ALLOWED.has(name) || HELD.has(`${file} ${name}`)) continue
            if (kind === 'file' ? baseNames.has(name) : words.has(name)) continue
            stale.push({ at, kind, name })
          }
        }
        for (const match of text.matchAll(PATH)) {
          const named = match[1]
          if (/[*<{]|NN|\.\.\./.test(named) || ALLOWED.has(named)) continue
          if (exists(named)) continue
          stale.push({ at, kind: 'path', name: named })
        }
      })
    }
  }
  // A path git ignores (`docs/archive/`, kept privately, D-495) is real in the
  // maintainer's checkout and absent from every clone, so absence proves nothing.
  const paths = [...new Set(stale.filter((each) => each.kind === 'path').map((each) => each.name))]
  if (paths.length === 0) return stale
  let ignored = ''
  try {
    ignored = execFileSync('git', ['check-ignore', '--no-index', '--stdin'], { cwd: root, encoding: 'utf8', input: paths.join('\n') })
  } catch {
    // check-ignore exits 1 when it matched none.
  }
  const kept = new Set(ignored.split('\n').filter(Boolean))
  return stale.filter((each) => each.kind !== 'path' || !kept.has(each.name))
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/').replace(/^(?=[A-Za-z]:)/, '/')}`) {
  const root = path.resolve(import.meta.dirname, '..', '..')
  const stale = staleCommentNames(root)
  for (const each of stale) console.log(`${each.at}  ${each.kind}  ${each.name}`)
  console.log(`${stale.length} stale names`)
}
