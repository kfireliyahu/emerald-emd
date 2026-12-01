/**
 * Moves finished work's text out of `docs/memory.emd` into `docs/memory-archive.emd`
 * (M67 U2, D-664) — run it when a milestone closes, in the same commit as
 * `node scripts/archive-decisions.mjs`.
 *
 *   npm run archive:history            # move it
 *   npm run archive:history -- --dry   # say what would move, write nothing
 *   npm run archive:history -- --root <folder>   # another checkout's docs
 *
 * What moves: the `brief` and `report` of every unit under a closed milestone
 * (the row stays, with its ref, state, commit and decision), every settled
 * review entry and done finding of a closed milestone (whole), and the `body`
 * of every applied inbox row. Decision rows never move. The archive declares
 * the same formats, so a session asks it by the same ref:
 * `format_rows unit match:{ref:"M54 U3"}` with the archive's path. `start_here`
 * and the hooks read `docs/memory.emd` only. The work is
 * `src/data/packs/development/archive.ts`, run through Vite's module runner as
 * `scripts/run-source.mjs` does, so both files are written by the engine.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer, createServerModuleRunner } from 'vite'

const args = process.argv.slice(2)
const dry = args.includes('--dry')
const rootAt = args.indexOf('--root')
const root = resolve(rootAt >= 0 ? args[rootAt + 1] : '.')
const mainPath = join(root, 'docs', 'memory.emd')
const archivePath = join(root, 'docs', 'memory-archive.emd')

const server = await createServer({
  appType: 'custom',
  clearScreen: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, watch: null, ws: false },
})
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false })
let code = 0
try {
  const { archiveHistory } = await runner.import(resolve('src/data/packs/development/archive.ts'))
  const mainText = readFileSync(mainPath, 'utf8')
  const archiveText = existsSync(archivePath) ? readFileSync(archivePath, 'utf8') : undefined
  const today = new Date().toISOString().slice(0, 10)
  const result = await archiveHistory(mainText, archiveText, today)
  if (!result.ok) {
    process.stderr.write(`${result.error}\n`)
    code = 1
  } else {
    const { units, reviewEntries, findings, inboxBodies } = result.value.moved
    const size = (text) => `${Math.round(Buffer.byteLength(text) / 1024)} KB`
    const any = units + reviewEntries + findings + inboxBodies > 0
    process.stdout.write(
      `${dry ? 'Would move' : 'Moved'}: ${units} units' brief and report, ${reviewEntries} review entries, ` +
        `${findings} findings, ${inboxBodies} inbox bodies.\n` +
        `docs/memory.emd ${size(mainText)} -> ${size(result.value.main)}; ` +
        `docs/memory-archive.emd ${archiveText === undefined ? 'new' : size(archiveText)} -> ${size(result.value.archive)}\n`,
    )
    if (!dry && (any || archiveText === undefined)) {
      writeFileSync(mainPath, result.value.main)
      writeFileSync(archivePath, result.value.archive)
    }
  }
} finally {
  await server.close()
}
process.exit(code)
