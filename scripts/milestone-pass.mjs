/**
 * **What a milestone left behind**, scoped to its diff (D-669): the read-only half of the
 * `milestone-pass` skill. It prints candidates and changes nothing; a session judges each one,
 * since a name built at run time (a template class, a catalogue key put together from parts, a
 * module loaded by path) looks dead to a text search and is not.
 *
 *   node scripts/milestone-pass.mjs --base <commit>
 *
 * `<commit>` is the milestone branch's base: the parent of the milestone's planning commit.
 * It also writes `docs/memory.emd` as it was at the base to the system's temp folder and
 * prints the path, for `formats since:` to compare the rows against (D-663).
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { importCycles } from './import-cycles.mjs'
import { splitComments, staleCommentNames } from './lib/stale-names.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FOLDERS = ['src', 'electron', 'scripts', 'hosts']
const SOURCE = /\.(ts|tsx|mjs|cjs|js|mts)$/
const TEST = /\.test\.(ts|tsx|mjs)$/
const WORD = /[A-Za-z_$][\w$]*/g
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 })
const escape = (name) => name.replace(/\$/g, '\\$')

const at = process.argv.indexOf('--base')
const base = at >= 0 ? process.argv[at + 1] : undefined
if (!base) {
  console.log('usage: node scripts/milestone-pass.mjs --base <the parent of the milestone planning commit>')
  process.exit(1)
}
const started = Date.now()
const say = (title, lines, limit = 40) => {
  console.log(`\n## ${title} (${lines.length})`)
  for (const line of lines.slice(0, limit)) console.log(`- ${line}`)
  if (lines.length > limit) console.log(`- … ${lines.length - limit} more`)
}

const changed = git('diff', '--name-only', '--diff-filter=AMR', `${base}..HEAD`).split('\n').filter(Boolean)
const tracked = git('ls-files').split('\n').filter(Boolean)
const sources = tracked.filter((file) => FOLDERS.some((folder) => file.startsWith(`${folder}/`)) && SOURCE.test(file) && !file.endsWith('.d.ts'))
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8')

console.log(`# The milestone pass over ${base.slice(0, 9)}..HEAD`)
console.log(`${git('log', '--oneline', `${base}..HEAD`).split('\n').filter(Boolean).length} commits; ${git('diff', '--shortstat', `${base}..HEAD`).trim()}`)

// Where each identifier is spelled in code, comments left out: name → files.
const spelled = new Map()
const note = (name, file) => {
  let files = spelled.get(name)
  if (!files) spelled.set(name, (files = new Set()))
  files.add(file)
}
const codeOf = new Map()
for (const file of sources) {
  const { code } = splitComments(read(file))
  codeOf.set(file, code)
  for (const word of code.matchAll(WORD)) note(word[0], file)
}
for (const file of tracked.filter((name) => /\.(html|json|css)$/.test(name) && !name.startsWith('docs/') && !name.startsWith('fixtures/'))) {
  for (const word of read(file).matchAll(WORD)) note(word[0], file)
}

// The lines the milestone added, by file, and every word on a line it removed.
const added = new Map()
const removedWords = new Set()
let current
for (const line of git('diff', '-U0', '--no-color', `${base}..HEAD`, '--', ...FOLDERS).split('\n')) {
  if (line.startsWith('+++ ')) current = line.startsWith('+++ b/') ? line.slice(6) : undefined
  else if (line.startsWith('--- ')) continue
  else if (line.startsWith('-')) for (const word of line.matchAll(WORD)) removedWords.add(word[0])
  else if (current && line.startsWith('+') && SOURCE.test(current)) {
    if (!added.has(current)) added.set(current, [])
    added.get(current).push(line.slice(1))
  }
}
const addedWords = (file) => new Set((added.get(file) ?? []).join('\n').match(WORD) ?? [])

// 1. Exports the milestone wrote, or whose user it removed, that no other file spells.
const unused = []
const internal = []
const testsOnly = []
const EXPORT = /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|abstract\s+class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm
for (const file of changed.filter((name) => sources.includes(name) && !TEST.test(name))) {
  const code = codeOf.get(file) ?? ''
  const wrote = addedWords(file)
  for (const match of code.matchAll(EXPORT)) {
    const name = match[1]
    if (!wrote.has(name) && !removedWords.has(name)) continue
    const others = [...(spelled.get(name) ?? [])].filter((other) => other !== file)
    const inside = code.match(new RegExp(`(?<![\\w$])${escape(name)}(?![\\w$])`, 'g'))?.length ?? 0
    if (others.length === 0) (inside > 1 ? internal : unused).push(`${file} \`${name}\``)
    else if (wrote.has(name) && others.every((other) => TEST.test(other))) testsOnly.push(`${file} \`${name}\` — ${others.join(', ')}`)
  }
}
say('Exports nothing names, not even their own file — dead', unused)
say("Exports only their own file uses — the export is for nothing", internal, 60)
say('Exports the milestone wrote that only tests name — dead unless the test is the point', testsOnly, 25)

// 2. Catalogue keys the milestone wrote in an English area that no code asks for.
const keys = new Set()
const askedText = sources.filter((file) => !/^src\/i18n\/(en|he)\//.test(file)).map((file) => read(file)).join('\n')
const PLURAL = /\.(zero|one|two|few|many|other)$/
for (const file of changed.filter((name) => /^src\/i18n\/en\/[\w-]+\.ts$/.test(name))) {
  const wrote = (added.get(file) ?? []).join('\n')
  const module = await import(pathToFileURL(path.join(ROOT, file)).href)
  const [area, words] = Object.entries(module)[0] ?? []
  const walk = (object, prefix) => {
    for (const [key, value] of Object.entries(object)) {
      const full = `${prefix}.${key}`.replace(PLURAL, '')
      const plural = value && typeof value === 'object' && Object.keys(value).every((each) => PLURAL.test(`.${each}`))
      if (value && typeof value === 'object' && !plural) {
        walk(value, full)
        continue
      }
      const leaf = full.split('.').pop()
      if (!new RegExp(`(?<![\\w$])['"]?${escape(leaf)}['"]?\\s*:`).test(wrote)) continue
      if ([`'${full}'`, `\`${full}\``, `"${full}"`].some((quoted) => askedText.includes(quoted))) continue
      const parts = full.split('.')
      if (parts.slice(0, -1).some((_, end) => askedText.includes(`${parts.slice(0, end + 1).join('.')}.\${`))) continue
      keys.add(`${file} \`${full}\``)
    }
  }
  if (area && words) walk(words, area)
}
say('Catalogue keys no code asks for (a key put together at run time looks unused)', [...keys])

// 3. Classes a changed stylesheet defines that nothing draws.
const drawn = tracked.filter((file) => /\.(tsx?|html|mjs)$/.test(file) && !file.startsWith('docs/')).map((file) => read(file)).join('\n')
const classes = []
for (const file of changed.filter((name) => name.endsWith('.css'))) {
  const selectors = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}')
  const names = new Set([...selectors.matchAll(/\.([a-zA-Z][\w-]*)(?=[\s.,:{[>+~)]|$)/g)].map((found) => found[1]))
  for (const name of names) {
    if (new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(drawn)) continue
    const stem = name.replace(/-[^-]+$/, '-')
    if (stem !== name && drawn.includes(`${stem}\${`)) continue
    classes.push(`${file} .${name}`)
  }
}
say('Classes nothing draws (a class built from a template looks undrawn)', classes)

// 4. A helper written again: a function the milestone declared, and one of the same name elsewhere with most of its words.
const DECLARATION = /^(?:export\s+)?(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>)/gm
const declared = new Map()
for (const [file, code] of codeOf) {
  if (TEST.test(file)) continue
  for (const match of code.matchAll(DECLARATION)) {
    const name = match[1] ?? match[2]
    if (!declared.has(name)) declared.set(name, new Set())
    declared.get(name).add(file)
  }
}
/** A declaration's text from its name to its closing brace, or to the end of its line. */
const bodyOf = (code, name) => {
  const start = code.search(new RegExp(`(?:function\\s+|const\\s+)${escape(name)}(?![\\w$])`))
  if (start < 0) return ''
  const open = code.indexOf('{', start)
  const newline = code.indexOf('\n', start)
  if (open < 0 || (newline >= 0 && newline < open && !/[(=>,]\s*$/.test(code.slice(start, newline)))) return code.slice(start, newline)
  let depth = 0
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1
    else if (code[i] === '}' && --depth === 0) return code.slice(start, i + 1)
  }
  return code.slice(start)
}
/** Two bodies sharing most of their words: a twin worth reading, not proof of one. */
const similar = (a, b) => {
  const words = (text) => new Set(text.match(/[A-Za-z_$][\w$]*|\S/g) ?? [])
  const x = words(a)
  const y = words(b)
  if (x.size < 8 || y.size < 8) return false
  const shared = [...x].filter((word) => y.has(word)).length
  return shared / (x.size + y.size - shared) >= 0.6
}
const twins = new Set()
for (const [file, lines] of added) {
  if (TEST.test(file)) continue
  for (const line of lines) {
    const match = new RegExp(DECLARATION.source).exec(line)
    const name = match && (match[1] ?? match[2])
    if (!name || name.length < 5) continue
    const mine = bodyOf(codeOf.get(file) ?? '', name)
    const alike = [...(declared.get(name) ?? [])].filter((other) => other !== file && similar(mine, bodyOf(codeOf.get(other) ?? '', name)))
    if (alike.length > 0) twins.add([file, ...alike].sort().map((each) => `${each} \`${name}\``).join(' = '))
  }
}
say('Functions the milestone declared that another file declares alike — read both bodies', [...twins])

// 5. Comments the milestone added that the comment rule reads as history, and test titles with a tag.
const tagged = []
const history = []
const sides = []
const titles = []
const COMMENT = /^\s*(\/\/|\/\*|\*)/
const TAG = /\bM\d{1,2}(?:\s?[UF]\d+)?\b/
const HISTORY = /\b(used to (be|take|have|show|say|live|open|hold|read)|previously|was renamed|renamed from|this session|until now|we now|moved here|no longer does)\b/i
const SIDE = /\b(left|right)[- ](edge|side|padding|margin|aligned|align|column|corner|arrow)\b|\b(top|bottom)-(left|right)\b|\b(at|on|to) the (left|right)\b/i
for (const [file, lines] of added) {
  for (const line of lines) {
    const short = line.trim().slice(0, 140)
    if (COMMENT.test(line)) {
      if (TAG.test(line)) tagged.push(`${file}: ${short}`)
      if (HISTORY.test(line)) history.push(`${file}: ${short}`)
      if (file.startsWith('src/ui/') && SIDE.test(line) && !/right-to-left|left-to-right|left to right/i.test(line)) sides.push(`${file}: ${short}`)
    } else if (TEST.test(file) && /\b(describe|it|test)(\.each\([^)]*\))?\(\s*['"`][^'"`]*\bM\d{1,2}(\s?[UF]\d+)?\b/.test(line)) {
      titles.push(`${file}: ${short}`)
    }
  }
}
say('Added comments carrying a milestone or unit tag', tagged)
say('Added comments that tell history', history)
say('Added comments in src/ui naming a physical side (right-to-left reads start and end)', sides)
say('Added test titles carrying a milestone tag', titles)

// 6. The two mechanical checks, as they are.
say('Comments naming what is not there (scripts/lib/stale-names.mjs)', staleCommentNames(ROOT).map((each) => `${each.at} ${each.kind} \`${each.name}\``))
say('Import cycles (scripts/import-cycles.mjs)', importCycles().map((cycle) => cycle.join(' → ')))

// 7. What it left in the environment.
const here = git('branch', '--show-current').trim()
say('Worktrees', git('worktree', 'list').split('\n').filter(Boolean).slice(1))
say('Branches already merged into HEAD', git('branch', '--merged', 'HEAD', '--format=%(refname:short)').split('\n').filter((name) => name && name !== here && name !== 'main'))
say('Untracked files', git('status', '--short', '--untracked-files=normal').split('\n').filter((line) => line.startsWith('??')).map((line) => line.slice(3)))
const atRoot = new Set(tracked.map((file) => file.split('/')[0]))
say('Ignored entries at the root that are not a build folder', fs.readdirSync(ROOT).filter((name) => !atRoot.has(name) && !/^(node_modules|dist.*|release|\.git|\.claude|\.idea|\.vscode)$/.test(name)))

// 8. The rows: the document at the base, for `formats since:`.
const then = path.join(os.tmpdir(), `memory-at-${base.slice(0, 9)}.emd`)
fs.writeFileSync(then, git('show', `${base}:docs/memory.emd`))
console.log(`\n## Rows\n- docs/memory.emd at the base: ${then.replace(/\\/g, '/')} — \`formats since:"<that path>"\``)
console.log(`\n${((Date.now() - started) / 1000).toFixed(1)} s`)
