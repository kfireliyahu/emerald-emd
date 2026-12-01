/**
 * **Import cycles, found over the import graph** (M67 U9, DUP-25).
 *
 * An ES module cycle works until one of its imports is used while the modules
 * are still loading, and then a reorder somewhere else fails with `undefined`.
 * So none are allowed: this walks every module under `src/` and `electron/`,
 * follows each import that exists at run time — never `import type`, never an
 * import whose names are all `type`, never a dynamic `import()`, which loads
 * after the cycle has settled — and names every cycle it finds.
 *
 *   node scripts/import-cycles.mjs     prints the cycles; exits 1 when there are any
 *
 * `importCycles()` is what `src/importCycles.test.ts` runs.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOTS = ['src', 'electron']
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.js', '.mjs']

function modulesUnder(dir) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...modulesUnder(full))
    else if (EXTENSIONS.some((extension) => entry.name.endsWith(extension)) && !entry.name.endsWith('.d.ts')) found.push(full)
  }
  return found
}

function resolveSpecifier(from, specifier) {
  let base
  if (specifier.startsWith('@/')) base = path.join(ROOT, 'src', specifier.slice(2))
  else if (specifier.startsWith('.')) base = path.resolve(path.dirname(from), specifier)
  else return undefined
  const candidates = [base, ...EXTENSIONS.map((extension) => base + extension), base.replace(/\.js$/, '.ts'), path.join(base, 'index.ts')]
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
}

/** The specifiers a module imports at run time. */
function runtimeImports(file) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false)
  const specifiers = []
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause
      if (clause?.isTypeOnly) continue
      const named = clause?.namedBindings
      const onlyTypes = clause !== undefined && clause.name === undefined && named !== undefined && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly)
      if (!onlyTypes) specifiers.push(statement.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && !statement.isTypeOnly) {
      const named = statement.exportClause
      const onlyTypes = named !== undefined && ts.isNamedExports(named) && named.elements.length > 0 && named.elements.every((element) => element.isTypeOnly)
      if (!onlyTypes) specifiers.push(statement.moduleSpecifier.text)
    }
  }
  return specifiers
}

/** Every import cycle, each as the files around it from where it was entered, relative to the repository. */
export function importCycles() {
  const files = ROOTS.flatMap((root) => modulesUnder(path.join(ROOT, root)))
  const edges = new Map(files.map((file) => [file, runtimeImports(file).map((specifier) => resolveSpecifier(file, specifier)).filter((target) => target !== undefined)]))
  const cycles = []
  const state = new Map()
  const stack = []
  const visit = (file) => {
    state.set(file, 'open')
    stack.push(file)
    for (const next of edges.get(file) ?? []) {
      if (!edges.has(next)) continue
      if (state.get(next) === 'open') cycles.push(stack.slice(stack.indexOf(next)).map((each) => path.relative(ROOT, each).replace(/\\/g, '/')))
      else if (state.get(next) === undefined) visit(next)
    }
    stack.pop()
    state.set(file, 'done')
  }
  for (const file of [...files].sort()) if (state.get(file) === undefined) visit(file)
  return cycles
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cycles = importCycles()
  for (const cycle of cycles) console.log([...cycle, cycle[0]].join(' → '))
  console.log(cycles.length === 0 ? 'No import cycles.' : `${cycles.length} import cycle(s).`)
  process.exit(cycles.length === 0 ? 0 : 1)
}
