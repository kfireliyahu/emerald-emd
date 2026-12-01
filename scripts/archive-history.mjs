/**
 * Moves finished work's text out of `docs/memory.emd` into `docs/memory-archive.emd` (D-664);
 * run it when a milestone closes, in the same commit as `node scripts/archive-decisions.mjs`.
 *
 *   npm run archive:history            # move it
 *   npm run archive:history -- --dry   # say what would move, write nothing
 *   npm run archive:history -- --root <folder>   # another checkout's docs
 *
 * What moves: a closed milestone's unit `brief` and `report` (the row stays), its settled
 * review entries and done findings, and every applied inbox row's `body`; decisions never
 * move. The work is `src/data/packs/development/archive.ts`, run through Vite's module
 * runner as `scripts/run-source.mjs` does, so both files are written by the engine.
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
