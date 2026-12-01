#!/usr/bin/env node
/**
 * **Lands worktree children's branches on the milestone's branch** (M67 U5, ENV-18, D-666): what
 * run-milestone's step 3 did by hand.
 *
 *   node scripts/land-worktree.mjs <branch>…        # in the main checkout, on the milestone's branch
 *
 * For each branch, in the order given: `git merge --no-edit`, which keeps the child's commit hash
 * that its proposal names. Two conflicts are known and resolved here:
 *
 * - **both sides appending decision-log entries** (`docs/09-decision-log.md`): every `## D-xxx`
 *   entry of both sides is kept, in number order. Anything else in the hunk — a changed line, one
 *   number on both sides — is not an append, and stops.
 * - **the plugin's version pin** (`hosts/claude/.claude-plugin/plugin.json`,
 *   `hosts/claude-plugin-release.json`), where two children each cut the next plugin version: this
 *   side is taken and `node scripts/pin-plugin.mjs --plugin` cuts one after both, in the merge.
 *
 * Any other conflict aborts that merge and stops, naming the files; the branches before it stay
 * landed, and a rerun skips them (`Already up to date`). Then `npm run docs:check`, and each landed
 * branch's worktree is removed — refused when its `node_modules` is a junction, which
 * `git worktree remove` deletes through (it emptied half of this repository's once) — and the branch
 * deleted with `git branch -d`, which refuses one that is not merged.
 *
 * docs:check red does not keep the worktrees: their commits are merged by then. Its usual red here
 * is a child's decision whose row is still in its inbox proposal, which `land_units inbox:[…]`
 * writes; that call stays the driver's, an MCP call. The script never pushes and refuses `main`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const LOG = 'docs/09-decision-log.md'
const PINS = ['hosts/claude/.claude-plugin/plugin.json', 'hosts/claude-plugin-release.json']

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', cwd: root, ...options })
  return { code: result.status ?? 1, out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() }
}

function stop(message, code = 1) {
  console.error(`land-worktree: ${message}`)
  process.exit(code)
}

const branches = process.argv.slice(2).filter((each) => !each.startsWith('-'))
if (branches.length === 0) stop('usage: node scripts/land-worktree.mjs <branch>…', 2)

const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' })
if (top.status !== 0) stop('not in a git checkout')
const root = top.stdout.trim()
const here = git(['branch', '--show-current']).out
if (here === '' || here === 'main' || here === 'master') {
  stop(`this checkout is on ${here || 'no branch'}. A milestone lands on its own branch and only the maintainer merges main (D-666): check out the milestone's branch first.`)
}
for (const branch of branches) {
  if (git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).code !== 0) stop(`no branch ${branch}`)
}

/** The hunks of a conflicted file: `ours` and `theirs` as text, `base` when diff3 wrote one. */
function hunks(text) {
  const found = []
  const pattern = /^<<<<<<< [^\n]*\n([\s\S]*?)(?:^\|\|\|\|\|\|\| [^\n]*\n([\s\S]*?))?^=======\n([\s\S]*?)^>>>>>>> [^\n]*\n/gm
  for (const match of text.matchAll(pattern)) {
    found.push({ whole: match[0], ours: match[1] ?? '', base: match[2] ?? '', theirs: match[3] ?? '' })
  }
  return found
}

/** One side of a hunk as decision entries by number, or undefined when it holds anything else. */
function entries(side) {
  const byNumber = new Map()
  const parts = side.split(/^(?=## D-\d+\b)/m)
  for (const part of parts) {
    if (part.trim() === '') continue
    const number = /^## D-(\d+)\b/.exec(part)?.[1]
    if (number === undefined) return undefined
    byNumber.set(Number(number), part.replace(/\s+$/, ''))
  }
  return byNumber
}

/** Both sides' entries in number order, or why not. */
function resolveLog(file) {
  const raw = readFileSync(file, 'utf8')
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  let text = raw.replace(/\r\n/g, '\n')
  for (const hunk of hunks(text)) {
    if (hunk.base.trim() !== '') return 'a hunk changes text both sides had, so it is not an append'
    const ours = entries(hunk.ours)
    const theirs = entries(hunk.theirs)
    if (ours === undefined || theirs === undefined) return 'a hunk holds something other than whole `## D-xxx` entries'
    for (const [number, entry] of theirs) {
      if (ours.has(number) && ours.get(number) !== entry) return `both sides wrote D-${number}, differently — two children took the same number`
      ours.set(number, entry)
    }
    const merged = [...ours.keys()].sort((a, b) => a - b).map((number) => ours.get(number))
    const trailing = /\n\s*\n$/.test(hunk.ours) || /\n\s*\n$/.test(hunk.theirs) ? '\n\n' : '\n'
    text = text.replace(hunk.whole, () => `${merged.join('\n\n')}${trailing}`)
  }
  if (/^(<<<<<<<|>>>>>>>) /m.test(text)) return 'a conflict marker is left that is not a whole hunk'
  writeFileSync(file, eol === '\n' ? text : text.replace(/\n/g, eol))
  return undefined
}

/** A pin conflict is only ever the manifest's `version` and the release record's `version` and `digest`. */
function pinOnly(file) {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const found = hunks(text)
  if (found.length === 0) return false
  return found.every((hunk) =>
    [hunk.ours, hunk.base, hunk.theirs].every((side) =>
      side.split('\n').every((line) => line.trim() === '' || /^\s*"(version|digest)": "[^"]*",?$/.test(line)),
    ),
  )
}

const HINTS = {
  '.claude/launch.json':
    'both sides changed .claude/launch.json — usually each removed or added configurations. Keep every change of both sides, check it still parses as JSON, then `git add` it and `git commit --no-edit`.',
}

const landed = []
for (const branch of branches) {
  console.log(`\n── ${branch}`)
  const merged = git(['merge', '--no-edit', branch])
  if (merged.code === 0) {
    console.log(merged.out.split('\n').slice(0, 3).join('\n'))
    landed.push(branch)
    continue
  }
  const conflicted = git(['diff', '--name-only', '--diff-filter=U']).out.split('\n').filter(Boolean)
  if (conflicted.length === 0) stop(`git merge ${branch} failed before any conflict:\n${merged.err || merged.out}`)
  const unknown = []
  let pinned = false
  for (const file of conflicted) {
    const full = path.join(root, file)
    if (file === LOG) {
      const why = resolveLog(full)
      if (why === undefined) {
        git(['add', '--', file])
        console.log(`resolved ${file}: both sides' entries kept, in number order`)
      } else unknown.push(`${file} (${why})`)
    } else if (PINS.includes(file) && pinOnly(full)) {
      git(['checkout', '--ours', '--', file])
      git(['add', '--', file])
      pinned = true
      console.log(`resolved ${file}: this side's pin taken; pin-plugin cuts the next one below`)
    } else unknown.push(file)
  }
  if (unknown.length > 0) {
    git(['merge', '--abort'])
    const hints = unknown.map((file) => HINTS[file.split(' ')[0]]).filter(Boolean)
    stop(
      [
        `merging ${branch} conflicts where this script resolves nothing, so the merge is aborted:`,
        ...unknown.map((file) => `  ${file}`),
        ...hints.map((hint) => `  hint: ${hint}`),
        `Resolve it by hand (\`git merge --no-edit ${branch}\`, fix, \`git commit --no-edit\`), then rerun with the branches from ${branch} on.`,
        landed.length > 0 ? `Landed before it: ${landed.join(', ')}.` : 'Nothing was landed.',
      ].join('\n'),
    )
  }
  if (pinned) {
    const pin = spawnSync(process.execPath, [path.join(root, 'scripts', 'pin-plugin.mjs'), '--plugin'], { cwd: root, stdio: 'inherit' })
    if (pin.status !== 0) stop(`node scripts/pin-plugin.mjs --plugin failed; the merge of ${branch} is resolved and staged but not committed`)
    git(['add', '--', ...PINS])
  }
  const committed = git(['commit', '--no-edit'])
  if (committed.code !== 0) stop(`committing the merge of ${branch} failed:\n${committed.err || committed.out}`)
  console.log(`merged ${branch}, its conflicts resolved`)
  landed.push(branch)
}

console.log('\n── npm run docs:check')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const check = spawnSync(npm, ['run', '--silent', 'docs:check'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' })
const green = check.status === 0

console.log('\n── worktrees and branches')
const listed = git(['worktree', 'list', '--porcelain']).out.split(/\n\n+/)
const worktreeOf = (branch) =>
  listed
    .map((block) => ({ at: /^worktree (.+)$/m.exec(block)?.[1], branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] }))
    .find((each) => each.branch === branch)?.at
let kept = 0
for (const branch of landed) {
  const at = worktreeOf(branch)
  if (at !== undefined) {
    const modules = path.join(at, 'node_modules')
    if (existsSync(modules) && lstatSync(modules).isSymbolicLink()) {
      console.log(`kept ${at}: its node_modules is a junction, and git worktree remove deletes through one. Remove the link alone first (cmd /c rmdir "${modules}"), then git worktree remove.`)
      kept++
      continue
    }
    const removed = git(['worktree', 'remove', at])
    if (removed.code !== 0) {
      console.log(`kept ${at}: ${removed.err || removed.out}`)
      kept++
      continue
    }
    console.log(`removed ${at}`)
  }
  const deleted = git(['branch', '-d', branch])
  console.log(deleted.code === 0 ? `deleted ${branch}` : `kept ${branch}: ${deleted.err || deleted.out}`)
  if (deleted.code !== 0) kept++
}

console.log(
  `\nLanded ${landed.join(', ')} on ${here}. docs:check is ${green ? 'green' : 'red — a decision whose row is still in a proposal is written by land_units inbox:[…]; anything else is a stop'}.` +
    (kept > 0 ? ` ${kept} worktree or branch kept, above.` : '') +
    ' Next: land_units inbox:[{id, other_branch:true}, …] for the proposals, then commit docs/memory.emd.',
)
process.exit(green ? 0 : 1)
