#!/usr/bin/env node
/**
 * Builds the documents the demo opens, by driving `dist-plugin/server.mjs` over stdio, from the
 * synthetic sources in `fixtures/synthetic/demo/`. **A document is never committed**: one made
 * here is at this build's schema, where a committed `.emd` falls a migration behind. The tours
 * are rows of `tours.emd`, and **no tour is in the document it plays** (D-414). Any tool that
 * answers with an error fails the build: a demo that opens on a half-made document is worse
 * than none.
 *
 * Usage (npm run build:demo does all three):
 *   npm run build:plugin
 *   node scripts/make-demo-document.mjs [folder]   default: .demo/
 *   vite build --mode demo                         copies .demo/ into dist-demo/
 */

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { makeShowcase } from './demo-showcase.mjs'
import { makeYear } from './demo-year.mjs'
import { connect } from './mcp-call.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SERVER = path.join(REPO, 'dist-plugin', 'server.mjs')
const FIXTURES = path.join(REPO, 'fixtures', 'synthetic')
const SOURCES = JSON.parse(readFileSync(path.join(FIXTURES, 'demo', 'ledger.json'), 'utf8'))
const CHARGES = JSON.parse(readFileSync(path.join(FIXTURES, 'demo', 'card-charges.json'), 'utf8'))
const TIMESHEET = JSON.parse(readFileSync(path.join(FIXTURES, 'demo', 'timesheet.json'), 'utf8'))
const SHOWCASE = JSON.parse(readFileSync(path.join(FIXTURES, 'demo', 'showcase.json'), 'utf8'))
const YEAR = JSON.parse(readFileSync(path.join(FIXTURES, 'demo', 'year', 'year.json'), 'utf8'))

const folder = path.resolve(process.argv[2] ?? path.join(REPO, '.demo'))

try {
  statSync(SERVER)
} catch {
  console.error(`No ${path.relative(REPO, SERVER)} — run npm run build:plugin first.`)
  process.exit(1)
}

mkdirSync(folder, { recursive: true })

// A write's backup copies go to a folder of the build's own, removed when it is done,
// never the machine's per-user one.
const copies = mkdtempSync(path.join(tmpdir(), 'emerald-demo-copies-'))
const client = await connect({
  server: SERVER,
  env: { ...process.env, EMERALD_BACKUPS_DIR: copies },
  name: 'make-demo-document',
  stderr: 'inherit',
})

async function call(name, args) {
  const { ok, text } = await client.call(name, args)
  // A refusal is not always an error: a declaration that cannot be accepted
  // answers in prose that nothing was written. Either way, the build stops.
  if (!ok || /nothing was written|declares no formats/i.test(text)) {
    client.close()
    throw new Error(`${name} refused:
${text.slice(0, 1200)}`)
  }
  console.log(`  ${name}`)
  return text
}

/** A fresh document at `name` in the folder, with the packs named. */
async function fresh(name, packs) {
  const target = path.join(folder, name)
  rmSync(target, { force: true })
  console.log(`Making the demo document: ${path.relative(REPO, target)}`)
  await call('create_document', { path: target, packs })
  return target
}

// The ledger tour's: a statement makes its account. Its import refuses a file whose
// printed total does not reconcile; the next statement, the one the tour reads, is `bundled.json`'s.
const ledger = await fresh('demo.emd', ['ledger'])
await call('import_statement', {
  path: ledger,
  file: path.join(FIXTURES, SOURCES.statement.file),
  new_account: SOURCES.statement.account,
  // Kept as a reader, so the statement the tour reads is known on sight.
  save_mapping_as: SOURCES.statement.reader,
  commit: true,
})
// The shops last month's statement left unfiled, filed by rules — which file
// the same shops in the tour's statement too. A rule commits on the token
// its preview printed.
for (const rule of SOURCES.rules) {
  const preview = await call('create_rule', { path: ledger, ...rule })
  const confirmation = /confirmation: "([^"]+)"/.exec(preview)?.[1]
  if (confirmation === undefined) throw new Error(`create_rule printed no token:
${preview.slice(0, 600)}`)
  await call('create_rule', { path: ledger, ...rule, confirmation, commit: true })
}
await call('record_paychecks', { path: ledger, paychecks: SOURCES.paychecks, commit: true })
await call('create_goals', { path: ledger, goals: SOURCES.goals, commit: true })
await call('create_debts', { path: ledger, debts: SOURCES.debts, commit: true })
// Lived in: the savings were counted lately, so Home does not ask about
// them once the tour's statement is read. Nothing tells the detector the shops
// are not bills: two statements of the same shops are not evidence of one.
await call('record_holding_readings', { path: ledger, readings: SOURCES.readings, commit: true })

// The custom tour's: no pack, card charges as a format somebody declared.
const custom = await fresh('custom.emd', [])
await call('record_units', { path: custom, currency: CHARGES.currency, commit: true })
await call('declare_format', { path: custom, ...CHARGES.format, commit: true })
await call('record_format_rows', { path: custom, format: CHARGES.format.format, rows: CHARGES.rows, commit: true })

// The timesheet tour's: the ledger and the paycheck the tour's days are claimed against.
const timesheet = await fresh('timesheet.emd', ['ledger'])
await call('record_units', { path: timesheet, currency: TIMESHEET.currency, commit: true })
await call('record_paychecks', { path: timesheet, paychecks: TIMESHEET.paychecks, commit: true })
// A plan the net goes to, so scene 1 has nothing red that is not the story.
await call('set_plan', { path: timesheet, plans: TIMESHEET.plans, commit: true })

// The ledger's pictures on Emerald's page: a made-up year in a document of
// its own, so no tour's document changes under its tour.
const showcase = await fresh('showcase.emd', ['ledger'])
await makeShowcase(showcase, SHOWCASE, call)

// The synthetic year: fourteen made-up months ending in this one, every case a real
// ledger shows, for screens to be drawn and checked on (`npm run probe:screens -- --document year.emd`).
const year = await fresh('year.emd', ['ledger'])
const now = new Date()
await makeYear(year, YEAR, call, { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() })

// The development tour's: the pack's declarations and views, each format
// under its rows from `project.md`, as the parts of a text document — the
// file `docs/memory.emd` is, at this build's schema. Read back below.
const PACK = path.join(REPO, 'src', 'data', 'packs', 'development')
const lf = (text) => text.replace(/\r\n/g, '\n').replace(/\n+$/, '')
const projectRows = new Map(
  lf(readFileSync(path.join(FIXTURES, 'demo', 'project.md'), 'utf8'))
    .replace(/^<!--[\s\S]*?-->\n*/, '')
    .split(/^## /m)
    .filter((each) => each.trim() !== '')
    .map((each) => {
      const [name = '', ...rest] = each.split('\n')
      return [name.trim(), rest.join('\n').trim()]
    }),
)
const packParts = readdirSync(path.join(PACK, 'formats'))
  .filter((name) => name.endsWith('.format.md'))
  .sort()
  .map((name) => {
    const rows = projectRows.get(name.replace(/\.format\.md$/, '')) ?? ''
    const declared = lf(readFileSync(path.join(PACK, 'formats', name), 'utf8'))
    return `<!-- emerald: ${name} -->\n${declared}\n${rows === '' ? '' : `\n${rows}\n`}`
  })

// Every tour: the committed parts, joined as `joinParts` joins them, under
// the header of this build's schema — which the plugin says when it makes a
// document, so the number is never copied here.
const tours = path.join(folder, 'tours.emd')
rmSync(tours, { force: true })
console.log(`Making the demo document: ${path.relative(REPO, tours)}`)
const made = await call('create_document', { path: tours, packs: [] })
const schema = /schema version (\d+)/.exec(made)?.[1]
if (schema === undefined) throw new Error(`create_document did not say its schema:\n${made}`)
const part = (name) =>
  `<!-- emerald: ${name} -->\n` +
  `${readFileSync(path.join(FIXTURES, 'demo', name), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '')}\n`
writeFileSync(
  tours,
  [`<!-- emerald document, schema ${schema} -->`, part('tour.format.md'), part('tour_step.format.md')].join('\n'),
)
// The development tour's document, under the same header.
const project = path.join(folder, 'project.emd')
rmSync(project, { force: true })
console.log(`Making the demo document: ${path.relative(REPO, project)}`)
// The pack's views, with the widths `project.md` keeps put after their header.
const packViews = lf(readFileSync(path.join(PACK, 'views.md'), 'utf8'))
const widths = projectRows.get('views') ?? ''
const views = `<!-- emerald: views.md -->\n${packViews.replace(/^---\nemerald: views\n---\n/, (header) => `${header}\n${widths}\n`)}\n`
writeFileSync(project, [`<!-- emerald document, schema ${schema} -->`, ...packParts, views].join('\n'))
for (const [format, count] of [['milestone', 3], ['unit', 7], ['decision', 4]]) {
  const answer = await call('format_rows', { path: project, format, limit: 1 })
  if (!new RegExp(`^${String(count)} rows of`, 'm').test(answer)) {
    throw new Error(`project.emd: ${format} did not read back ${String(count)} rows:\n${answer.slice(0, 600)}`)
  }
}

// Read back through the engine: a step it refuses fails the build here, not the demo.
for (const format of ['tour', 'tour_step']) {
  const answer = await call('format_rows', { path: tours, format, limit: 1 })
  if (!/^\d+ rows? of/m.test(answer)) throw new Error(`tours.emd: ${format} did not read back:
${answer.slice(0, 600)}`)
}

client.close()
rmSync(copies, { recursive: true, force: true })

// The plugin keeps a named copy beside a large write (`<name>.before-<when>-<what>.emd`, or an
// older `.bak`), and the whole folder is served beside the page, so the copies go.
for (const name of readdirSync(folder)) {
  if (name.endsWith('.bak') || /\.before-.*\.emd$/.test(name)) rmSync(path.join(folder, name), { force: true })
}

// The papers the frame shows beside the app, each in light and dark,
// served beside the documents.
for (const name of readdirSync(path.join(FIXTURES, 'demo'))) {
  if (/^(receipt|timesheet)(-dark)?\.png$/.test(name)) copyFileSync(path.join(FIXTURES, 'demo', name), path.join(folder, name))
}

// The recordings for Emerald's page, each with its poster frame (the PNG of the same
// name), and the ledger's pictures (npm run demo:shots).
const demoFiles = readdirSync(path.join(FIXTURES, 'demo'))
const isPoster = (name) => name.endsWith('.png') && demoFiles.some((other) => /\.(mp4|webm)$/.test(other) && other.replace(/\.(mp4|webm)$/, '.png') === name)
for (const name of demoFiles) {
  if (/\.(mp4|webm)$/.test(name) || /^ledger-[a-z-]+\.png$/.test(name) || isPoster(name)) {
    copyFileSync(path.join(FIXTURES, 'demo', name), path.join(folder, name))
  }
}

// The files the demo's picker offers where the app would open the system's file
// picker, listed in `bundled.json`.
const bundled = [SOURCES.next.file]
for (const name of bundled) copyFileSync(path.join(FIXTURES, 'demo', name), path.join(folder, name))
writeFileSync(path.join(folder, 'bundled.json'), `${JSON.stringify(bundled)}
`)

for (const each of [ledger, custom, timesheet, showcase, year, project, tours]) {
  console.log(`Made ${path.relative(REPO, each)} (${Math.round(statSync(each).size / 1024)} KB)`)
}
