/**
 * Runs the plugin's hooks module tests under Claude Code (D-541):
 *
 *   npm run test:mod        # claude plugin test, on hosts/claude without its Vitest files
 *
 * `claude plugin test <dir>` runs every `*.test.ts` and `*.test.tsx` under the folder with no
 * Node, so the plugin's Vitest files fail to load there: this copies the plugin aside without
 * them, keeping `mod/`'s own tests. Needs `claude` on the PATH, so CI never runs it.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const plugin = join(root, 'hosts', 'claude')
const staged = join(mkdtempSync(join(tmpdir(), 'emerald-mod-test-')), 'emerald')

/** What stays behind: a Vitest file outside the module, and what the engine lays beside a mod it loaded. */
function isLeftOut(path) {
  const file = relative(plugin, path).split(sep).join('/')
  if (file === 'tsconfig.json' || file === 'node_modules' || file.startsWith('.claude-plugin/types')) return true
  return /\.test\.tsx?$/.test(file) && !file.startsWith('mod/')
}

cpSync(plugin, staged, { recursive: true, filter: (path) => !isLeftOut(path) })
const run = spawnSync('claude', ['plugin', 'test', staged], { stdio: 'inherit' })
rmSync(join(staged, '..'), { recursive: true, force: true })
process.exit(run.status ?? 1)
