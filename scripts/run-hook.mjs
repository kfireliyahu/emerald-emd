#!/usr/bin/env node
/**
 * **The project's hooks, run where they are built** (M67 U5, ENV-20):
 *
 *   node scripts/run-hook.mjs <path to dist-plugin/hooks.mjs> <command> …
 *
 * runs the built hooks with the rest of its arguments, as `.claude/settings.json` ran them before.
 * `dist-plugin/` is not tracked, so a fresh worktree has none until it builds, and the hooks used to
 * print nothing there — no start_here, and no word that it was missing. Now `start-here` prints one
 * line instead, naming the document a worktree's child writes its proposal to: the main checkout's,
 * by its absolute path (D-666). The inbox hook stays quiet; that line has said it.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const [hooks, command, ...rest] = process.argv.slice(2)

if (hooks !== undefined && existsSync(hooks)) {
  const run = spawnSync(process.execPath, [hooks, command, ...rest], { stdio: 'inherit' })
  process.exit(run.status ?? 1)
}

if (command === 'start-here') {
  const project = rest[0] ?? process.cwd()
  console.log(`Emerald: this checkout has no dist-plugin/ (a fresh worktree?), so start_here and the inbox are not printed here. ${whereTheDocumentIs(project)}`)
}

/** The main checkout's document, by its absolute path: the one a worktree child proposes to. */
function whereTheDocumentIs(project) {
  // Relative in the main checkout (`.git`), absolute in a worktree.
  const common = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: project, encoding: 'utf8' })
  const main = common.status === 0 ? path.dirname(path.resolve(project, common.stdout.trim())) : project
  let named = 'docs/memory.emd'
  try {
    named = JSON.parse(readFileSync(path.join(main, '.claude', 'emerald.json'), 'utf8')).document ?? named
  } catch {
    // the default
  }
  const document = path.resolve(main, named)
  const inWorktree = path.resolve(main) !== path.resolve(project)
  return inWorktree
    ? `The document is the main checkout's, ${document} — write to it by that path, never a copy under this worktree; \`npm run build:plugin\` here prints them.`
    : `\`npm run build:plugin\` prints them; the document is ${document}.`
}
