/**
 * The closing pass's mechanical half: decision entries without rows, links to notes that
 * are not there, closed milestones' history left live, rules enforced by gone files,
 * CLAUDE.md's rules block against the rows, the session hooks, the shipped skills, and
 * comments naming what is not there. A claim that quietly became false is the closing
 * pass's grep, not this. **Errors fail; budgets only warn** — a tripwire for a note
 * turning back into a narrative, not a rule about length.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { closedEntriesInLog } from './archive-decisions.mjs'
import { staleCommentNames } from './lib/stale-names.mjs'

const root = path.resolve(import.meta.dirname, '..')
const docs = path.join(root, 'docs')

/** Set just above where each file sat when written, so a budget bites on the next drift. */
const BUDGETS = [
  ['docs/09-decision-log.md', 800, 'a milestone may have closed — its entries move out of the log'],
  ['docs/04-data-model.md', 300, 'the engine has few tables on purpose; a declared one is not a schema change'],
  ['docs/04-data-model-beside.md', 220, 'the tables beside the declarations — few on purpose, as 04 is'],
  ['docs/conventions.md', 240, 'the contract, not a manual — a trap that belongs to one pack belongs in that pack'],
]

/**
 * A note longer than this prints what a whole read of it costs. Nothing fails or
 * warns: the cost was invisible, and that is the only reason it grew.
 */
const READ_COST_LINES = 600

/**
 * A session slices a note by its headings (`grep -n '^#\{2,3\} '`, then `sed -n`), so
 * this measures the longest run of prose between headings. Fenced blocks and table
 * rows don't count: a long one is a single thing, and a heading inside it would be
 * vandalism. Set just above the worst run when written, like the budgets.
 */
const HEADING_MAP_LINES = 400
const PROSE_RUN = 100

const errors = []
const warnings = []
const costs = []

/** `docs/archive/` is kept privately and is not in the repository (D-495), so it is not checked. */
const ARCHIVE = path.join(docs, 'archive')

function markdownFiles(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name)
      if (full === ARCHIVE) return []
      if (entry.isDirectory()) return markdownFiles(full)
      return entry.name.endsWith('.md') ? [path.relative(root, full).split(path.sep).join('/')] : []
    })
}

const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const lines = (file) => read(file).split(/\r?\n/)

// ── Errors ──────────────────────────────────────────────────────────────────

/** The files outside `docs/` that send a session somewhere, so a link in one to a retired note is caught. */
function orientationFiles() {
  const skills = path.join(root, '.claude', 'skills')
  const skillFiles = fs.existsSync(skills)
    ? fs
        .readdirSync(skills, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(skills, entry.name, 'SKILL.md')))
        .map((entry) => `.claude/skills/${entry.name}/SKILL.md`)
    : []
  return ['CLAUDE.md', 'README.md', 'PRODUCT.md', 'DESIGN.md', ...skillFiles]
}

/** A relative link to a note that is not there. Silent in every renderer. */
function checkLinks(files) {
  for (const file of files) {
    for (const match of read(file).matchAll(/\]\((\.[^)#\s]*\.md)/g)) {
      const target = path.resolve(root, path.dirname(file), match[1])
      if (!fs.existsSync(target)) errors.push(`${file} links to ${match[1]}, which does not exist`)
    }
    // The archive exists in the maintainer's checkout and nowhere else (D-495).
    for (const match of read(file).matchAll(/\]\(([^)#\s:]+)[)#]/g)) {
      const target = path.resolve(root, path.dirname(file), match[1])
      if (target === ARCHIVE || target.startsWith(ARCHIVE + path.sep)) {
        errors.push(`${file} links to ${match[1]}, and docs/archive/ is not in the repository — name the D-ref instead`)
      }
    }
  }
}

/** An entry written out twice in the log; an entry with no row is `checkDecisionRows`'s. */
function checkDecisionEntries() {
  const file = 'docs/09-decision-log.md'
  const entries = [...read(file).matchAll(/^## (D-\d+) · /gm)].map((m) => m[1])
  const duplicates = entries.filter((id, i) => entries.indexOf(id) !== i)
  for (const id of new Set(duplicates)) errors.push(`${file}: ${id} is written out twice`)
}

/**
 * A link to a decision's anchor (`09-decision-log.md#d-307`, an archive file's, or
 * `#d-307` inside either) whose entry is not in that file: a renderer scrolls nowhere
 * and says nothing.
 */
function checkDecisionAnchors(files) {
  const holds = new Map()
  const entries = (file) => {
    if (!holds.has(file)) holds.set(file, new Set([...read(file).matchAll(/^## (D-\d+) · /gm)].map((m) => m[1])))
    return holds.get(file)
  }
  const isDecisions = (file) => file === 'docs/09-decision-log.md' || file.startsWith('docs/archive/decisions/')
  for (const file of files) {
    for (const match of read(file).matchAll(/\]\(([^)#\s]*)#d-(\d+)\)/g)) {
      const target = match[1]
        ? path.relative(root, path.resolve(root, path.dirname(file), match[1])).split(path.sep).join('/')
        : file
      if (!isDecisions(target) || !fs.existsSync(path.join(root, target))) continue
      if (!entries(target).has(`D-${match[2]}`)) {
        errors.push(`${file} links to ${match[1]}#d-${match[2]}, and D-${match[2]} is not in ${target} — node scripts/archive-decisions.mjs repoints links to moved entries`)
      }
    }
  }
}

/**
 * The log holds the open milestones' entries and nothing else. Which milestone an
 * entry is, and whether it is closed, are the `decision` and `milestone` rows.
 */
function checkClosedMilestonesArchived() {
  const left = closedEntriesInLog()
  const byMilestone = new Map()
  for (const [id, milestone] of left) byMilestone.set(milestone, [...(byMilestone.get(milestone) ?? []), id])
  for (const [milestone, ids] of byMilestone) {
    errors.push(`docs/09-decision-log.md still holds ${ids.join(', ')}, and ${milestone} is closed — node scripts/archive-decisions.mjs moves them out of the log`)
  }
}

/**
 * A decision written out in the log with no row in `docs/memory.emd`, from the
 * lowest decision the document holds, since it does not hold the back-catalogue.
 * A document stored as SQLite bytes cannot be read by a script (D-246), so that is
 * a note, not an error.
 */
function checkDecisionRows() {
  const file = 'docs/memory.emd'
  const text = read(file)
  if (!text.startsWith('<!-- emerald document')) {
    costs.push(`${file} is stored as SQLite bytes, so no decision was checked for a row — Ctrl+K, Save this document as text`)
    return
  }

  const section = text.split(/^<!-- emerald: /m).find((part) => part.startsWith('decision.format.md')) ?? ''
  const rows = new Set([...section.matchAll(/^### D-(\d+)\s*$/gm)].map((m) => Number(m[1])))
  if (rows.size === 0) return
  const floor = Math.min(...rows)

  const entries = [...read('docs/09-decision-log.md').matchAll(/^## D-(\d+) · /gm)].map((m) => Number(m[1]))
  for (const n of entries) {
    if (n >= floor && !rows.has(n)) {
      errors.push(`D-${n} is in docs/09-decision-log.md and has no row in ${file} — record_format_rows decision, the other half of the entry`)
    }
  }
}

/**
 * A unit row too thin to be the record (D-286): a `built` one with no `landed`
 * cannot be dated, and a `planned` one with no `files` sends its builder back to
 * grep. A built unit with no decision is allowed — a unit can close short.
 */
function checkUnitRows() {
  const file = 'docs/memory.emd'
  const text = read(file)
  if (!text.startsWith('<!-- emerald document')) return
  const section = text.split(/^<!-- emerald: /m).find((part) => part.startsWith('unit.format.md')) ?? ''
  for (const block of section.split(/^### /m).slice(1)) {
    const ref = block.split(/\r?\n/)[0].trim()
    const state = /^state: (\w+)/m.exec(block)?.[1]
    if (state === 'built' && !/^landed: /m.test(block)) {
      errors.push(`${ref} is built and has no landed date in ${file} — the row is the record of a finished unit (D-286)`)
    }
    // A unit under Later gets its files when it moves into a real milestone; warning on it
    // every run hid the warnings that mean something.
    const parked = /^milestone: Later\s*$/m.test(block)
    if (state === 'planned' && !parked && !/^files: \S/m.test(block)) {
      warnings.push(`${ref} is planned and has no files — list what a session should open first (D-286, M27 U1)`)
    }
  }
}

/**
 * The rows of one declared format in the text `docs/memory.emd`, as plain
 * objects keyed by column, the row's label under `label`. A value the writer
 * had to quote (multi-line, padded, starting with a quote) is a JSON string,
 * and a `links` value is a JSON list — the two shapes `document.ts` writes.
 */
function memoryRows(format, file = 'docs/memory.emd') {
  const text = read(file)
  if (!text.startsWith('<!-- emerald document')) return undefined
  const section = text.split(/^<!-- emerald: /m).find((part) => part.startsWith(`${format}.format.md`)) ?? ''
  const rows = section.split(/^## rows\s*$/m)[1] ?? ''
  return rows
    .split(/^### /m)
    .slice(1)
    .map((block) => {
      const [label, ...body] = block.split(/\r?\n/)
      const row = { label: label.trim() }
      for (const line of body) {
        const match = /^([a-z_][a-z0-9_]*): (.*)$/.exec(line)
        if (match === null) continue
        const value = match[2]
        // A quoted value is always JSON; a text that merely starts with `[` is not a list.
        if (value.startsWith('"')) row[match[1]] = JSON.parse(value)
        else if (value.startsWith('[')) {
          try {
            row[match[1]] = JSON.parse(value)
          } catch {
            row[match[1]] = value
          }
        } else row[match[1]] = value
      }
      return row
    })
}

/**
 * History in `docs/memory.emd` that `npm run archive:history` moves to
 * `docs/memory-archive.emd` (D-664): a closed milestone's unit texts, settled review
 * entries and done findings fail. An applied inbox row's body only warns, since the
 * driver applies inbox rows at every landing and the next closure takes them. The
 * archive must be text and hold no decision row: decisions stay live whatever closes.
 */
function checkHistoryArchived() {
  const archive = 'docs/memory-archive.emd'
  if (!fs.existsSync(path.join(root, archive))) {
    errors.push(`${archive} is missing — npm run archive:history writes it, and closed milestones' history lives there (D-664)`)
  } else if (memoryRows('decision', archive) === undefined) {
    errors.push(`${archive} is stored as SQLite bytes — it is committed as text (D-664); open it and save it as text`)
  } else if ((memoryRows('decision', archive) ?? []).length > 0) {
    errors.push(`${archive} holds decision rows — decisions stay in docs/memory.emd (MEM-5, D-664)`)
  }

  const milestones = memoryRows('milestone')
  if (milestones === undefined) return
  const closed = new Set(milestones.filter((row) => row.state === 'closed').map((row) => row.label))
  const units = memoryRows('unit') ?? []
  const milestoneOf = new Map(units.map((row) => [row.label, row.milestone]))
  const onClosed = (unit) => closed.has(milestoneOf.get(unit))
  const left = [
    ...units.filter((row) => closed.has(row.milestone) && ['built', 'dropped'].includes(row.state) && (row.brief || row.report)).map((row) => `${row.label}'s brief or report`),
    ...(memoryRows('review_entry') ?? []).filter((row) => ['accepted', 'fault', 'dropped'].includes(row.state) && onClosed(row.unit)).map((row) => `a ${row.state} review entry on ${row.unit}`),
    ...(memoryRows('finding') ?? []).filter((row) => row.state === 'done' && onClosed(row.found_by)).map((row) => `finding ${row.label}`),
  ]
  if (left.length > 0) {
    errors.push(`docs/memory.emd still holds closed milestones' history (${left.slice(0, 3).join(', ')}${left.length > 3 ? ` and ${left.length - 3} more` : ''}) — npm run archive:history moves it to docs/memory-archive.emd`)
  }
  const bodies = (memoryRows('inbox') ?? []).filter((row) => row.state === 'applied' && row.body).length
  if (bodies > 0) warnings.push(`${bodies} applied inbox rows in docs/memory.emd still hold their body — npm run archive:history moves them at the next closure`)
}

/**
 * A live decision's `affects` naming a file this machine cannot read. Whether the
 * claim in it is gone is the closing pass's grep; this only says which file nobody
 * here could check. A warning, since a home-folder path is another machine's in CI.
 */
function checkAffectedFiles() {
  for (const row of memoryRows('decision') ?? []) {
    if (row.state !== 'live' || typeof row.affects !== 'string') continue
    for (const named of row.affects.split(/\r?\n/).map((each) => each.trim()).filter(Boolean)) {
      const full = named === '~' || named.startsWith('~/') ? path.join(os.homedir(), named.slice(1)) : path.resolve(root, named)
      try {
        fs.accessSync(full, fs.constants.R_OK)
      } catch {
        warnings.push(`${row.label} affects ${named}, which this machine cannot read — check it where it lives, or say in the report that it went unchecked`)
      }
    }
  }
}

/** A `rule` row as CLAUDE.md's rules block shows it: the statement, its decisions, what enforces it. */
function ruleLine(rule) {
  const decisions = Array.isArray(rule.decided_by) && rule.decided_by.length > 0 ? ` (${rule.decided_by.join(', ')})` : ''
  const enforced = rule.enforced_by ? ` — \`${rule.enforced_by}\`` : ''
  return `- **${rule.statement}**${decisions}${enforced}`
}

const RULES_OPEN = '<!-- rules: the rule rows marked always, rendered by `npm run docs:check -- --write`; docs:check fails when they differ -->'
const RULES_CLOSE = '<!-- /rules -->'

/**
 * The `rule` rows, where only a script can check them, since a document knows nothing of its repo:
 * - a live rule's `enforced_by` names files that exist — an error, since a rule citing a
 *   deleted test reads as enforced and is not;
 * - a live rule resting on a superseded decision — a warning, since a rule may outlive one
 *   of several; a computed column cannot read through a `links` column, so this is no view;
 * - CLAUDE.md's rules block is the `always` rows, rendered, and `--write` regenerates it.
 */
function checkRuleRows() {
  const rules = memoryRows('rule')
  if (rules === undefined || rules.length === 0) return
  const live = rules.filter((rule) => rule.state === 'live')

  for (const rule of live) {
    for (const each of String(rule.enforced_by ?? '').split(',').map((part) => part.trim()).filter(Boolean)) {
      if (!fs.existsSync(path.join(root, each))) {
        errors.push(`rule "${rule.label}" is enforced by ${each}, which does not exist — point it at what enforces it now, or empty it`)
      }
    }
  }

  const superseded = new Set((memoryRows('decision') ?? []).filter((row) => row.state === 'superseded').map((row) => row.label))
  for (const rule of live) {
    const gone = (Array.isArray(rule.decided_by) ? rule.decided_by : []).filter((ref) => superseded.has(ref))
    if (gone.length > 0) warnings.push(`rule "${rule.label}" rests on ${gone.join(', ')}, which is superseded — is the rule still live?`)
  }

  const file = 'CLAUDE.md'
  const text = read(file)
  const start = text.indexOf(RULES_OPEN)
  const end = text.indexOf(RULES_CLOSE)
  if (start < 0 || end < start) {
    errors.push(`${file} has no rules block (${RULES_OPEN} … ${RULES_CLOSE}) — the rule rows marked always are rendered there`)
    return
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const rendered = [RULES_OPEN, ...live.filter((rule) => rule.always === 'true').map(ruleLine), RULES_CLOSE].join(eol)
  const current = text.slice(start, end + RULES_CLOSE.length)
  if (current === rendered) return
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(root, file), text.slice(0, start) + rendered + text.slice(end + RULES_CLOSE.length))
    costs.push(`${file}'s rules block was rewritten from the rule rows marked always`)
  } else {
    errors.push(`${file}'s rules block differs from the rule rows marked always — npm run docs:check -- --write`)
  }
}

/**
 * A live term whose naming decision was superseded: the name may have moved on without
 * its row. Not a computed column, which does arithmetic only, and `state` is an enum.
 */
function checkTermRows() {
  const terms = memoryRows('term')
  if (terms === undefined || terms.length === 0) return
  const superseded = new Set((memoryRows('decision') ?? []).filter((row) => row.state === 'superseded').map((row) => row.label))
  for (const term of terms) {
    if (term.state === 'live' && superseded.has(term.named_by)) {
      warnings.push(`term "${term.label}" was named by ${term.named_by}, which is superseded — is it still the name?`)
    }
  }
}

/**
 * **The hooks that put the build and the inbox in a session's context**: a settings
 * edit that drops one fails here rather than quietly sending sessions back to polling.
 */
const HOOK_LINES = [
  ['SessionStart', 'node "$CLAUDE_PROJECT_DIR/scripts/run-hook.mjs" "$CLAUDE_PROJECT_DIR/dist-plugin/hooks.mjs" start-here "$CLAUDE_PROJECT_DIR"'],
  ['UserPromptSubmit', 'node "$CLAUDE_PROJECT_DIR/scripts/run-hook.mjs" "$CLAUDE_PROJECT_DIR/dist-plugin/hooks.mjs" rows "$CLAUDE_PROJECT_DIR" inbox --match state=new --once-per-session'],
]

function checkSessionHooks() {
  let settings
  try {
    settings = JSON.parse(read('.claude/settings.json'))
  } catch (error) {
    errors.push(`.claude/settings.json cannot be read as JSON (${error.message}); its hooks print start_here and the inbox`)
    return
  }
  for (const [event, command] of HOOK_LINES) {
    const commands = (settings.hooks?.[event] ?? []).flatMap((group) => (group.hooks ?? []).map((hook) => hook.command))
    if (!commands.includes(command)) {
      errors.push(`.claude/settings.json has no ${event} hook running \`${command}\` (M47 U1)`)
    }
  }
  let named
  try {
    named = JSON.parse(read('.claude/emerald.json')).document
  } catch {
    named = undefined
  }
  if (typeof named !== 'string' || !fs.existsSync(path.join(root, named))) {
    errors.push('.claude/emerald.json must name the document the hooks read — { "document": "docs/memory.emd" }')
  }
}

/**
 * **A skill this repository uses as it ships has one source**, `hosts/claude/skills/`.
 * Claude Code finds this repository's own skills under `.claude/skills/` only, so the
 * copy there must match byte for byte; a fix made in the copy fails here rather than
 * being lost. `--write` copies the shipped one over it.
 */
const SHIPPED_SKILLS = ['declare-a-format']

function checkShippedSkills() {
  for (const name of SHIPPED_SKILLS) {
    const source = `hosts/claude/skills/${name}/SKILL.md`
    const copy = `.claude/skills/${name}/SKILL.md`
    if (fs.existsSync(path.join(root, copy)) && read(copy) === read(source)) continue
    if (process.argv.includes('--write')) {
      fs.mkdirSync(path.join(root, path.dirname(copy)), { recursive: true })
      fs.writeFileSync(path.join(root, copy), read(source))
      console.log(`  wrote  ${copy}, from ${source}`)
      continue
    }
    errors.push(`${copy} is not ${source}, its source — make the change there, then npm run docs:check -- --write copies it`)
  }
}

/**
 * **A comment that names what is not there**, as `scripts/lib/stale-names.mjs` reads it.
 * The fix is the comment, or its `ALLOWED` for a true name nothing here spells.
 */
function checkCommentNames() {
  const stale = staleCommentNames(root)
  const said = { path: 'no such path is in the repository', file: 'no tracked file has that name', identifier: 'no code or note spells it' }
  for (const each of stale.slice(0, 20)) errors.push(`${each.at}: a comment names \`${each.name}\`, and ${said[each.kind]}`)
  if (stale.length > 20) errors.push(`${stale.length - 20} more comments name what is not there — node scripts/lib/stale-names.mjs lists them all`)
}

// ── Warnings ────────────────────────────────────────────────────────────────

function checkBudgets() {
  for (const [file, budget, why] of BUDGETS) {
    const count = lines(file).length
    if (count > budget) warnings.push(`${file} is ${count} lines, over its ${budget}-line budget — ${why}`)
  }
}


// ── Notes ───────────────────────────────────────────────────────────────────

/** Four characters to the token: rough, and enough, since the point is comparative. */
function reportReadCost(files) {
  const heavy = files
    .filter((file) => !file.startsWith('docs/archive/') && !file.startsWith('docs/history/'))
    .map((file) => ({ file, count: lines(file).length, chars: read(file).length }))
    .filter((entry) => entry.count > READ_COST_LINES)
    .sort((a, b) => b.chars - a.chars)

  for (const { file, count, chars } of heavy) {
    costs.push(`${file} is ${count} lines — reading it whole costs a session ~${Math.round(chars / 4 / 100) / 10}k tokens; grep the headings and sed the section`)
  }
}

/** Is this note still sliceable? See PROSE_RUN. */
function checkHeadingMap(files) {
  for (const file of files) {
    // History is prose moved out of a note verbatim and never edited, so it is never sliced.
    if (file.startsWith('docs/archive/') || file.startsWith('docs/history/')) continue
    const all = lines(file)
    if (all.length <= HEADING_MAP_LINES) continue

    let fenced = false
    let run = 0
    let start = 0
    let longest = 0
    let longestAt = 0

    all.forEach((line, index) => {
      if (/^\s*```/.test(line)) {
        fenced = !fenced
        return
      }
      if (fenced || /^\s*\|/.test(line)) return
      if (/^#{2,3} /.test(line)) {
        run = 0
        start = index + 1
        return
      }
      run += 1
      if (run > longest) {
        longest = run
        longestAt = start
      }
    })

    if (longest > PROSE_RUN) {
      warnings.push(
        `${file} runs ${longest} lines of prose without a heading after line ${longestAt + 1} — a session cannot slice what it cannot find; break it up so grep returns a map`,
      )
    }
  }
}

// ── Run ─────────────────────────────────────────────────────────────────────

const files = markdownFiles(docs)
checkLinks([...files, ...orientationFiles()])
checkDecisionEntries()
checkDecisionAnchors([...files, ...orientationFiles()])
checkClosedMilestonesArchived()
checkDecisionRows()
checkUnitRows()
checkHistoryArchived()
checkAffectedFiles()
checkRuleRows()
checkTermRows()
checkSessionHooks()
checkShippedSkills()
checkCommentNames()
checkBudgets()
checkHeadingMap(files)
reportReadCost(files)

for (const cost of costs) console.log(`  cost   ${cost}`)
for (const warning of warnings) console.log(`  warn   ${warning}`)
for (const error of errors) console.log(`  error  ${error}`)

if (errors.length === 0 && warnings.length === 0) {
  console.log(`docs check: ${files.length} notes, nothing drifted.`)
} else {
  console.log(
    `\ndocs check: ${files.length} notes, ${errors.length} error(s), ${warnings.length} warning(s).`,
  )
  console.log('The one thing this cannot check: a claim that became false. Grep for what you just changed.')
}

process.exit(errors.length > 0 ? 1 : 0)
