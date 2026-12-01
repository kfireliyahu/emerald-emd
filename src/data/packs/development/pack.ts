/**
 * The development pack — a project's memory as `decision`, `unit`, `open_question`,
 * `review_entry` (D-240), `milestone` and `inbox`, one `.format.md` per format beside this
 * (D-244, D-265); `pack.test.ts` keeps `docs/memory.emd` from drifting from them. It seeds
 * nothing and has no code that writes, so its formats declare no owner (D-269); any document
 * may keep it (`installDevelopmentPack`). `views.md` is its views part (D-294, D-301): boards
 * and lists the engine draws, with no screen of its own.
 */

import type { Database } from 'sql.js'

import { err, ok, type Result } from '@/core/result.ts'
import { readFormat as readFormatText, readViews, type ParsedFormat } from '@/domain/format/document.ts'
import { startQuestions, type StartQuestion } from '@/domain/format/view/ready.ts'
import { type ViewSetting } from '@/domain/format/view/kinds.ts'
import { SEEDED_UNITS } from '@/domain/format/unit.ts'
import { installDeclared, type DeclaredInstall } from '../declared.ts'
import type { PackRename } from '../fit.ts'
import VIEWS from './views.md?raw'

const SOURCES = import.meta.glob<string>('./formats/*.format.md', {
  query: '?raw',
  import: 'default',
  eager: true,
})

let parsed: Result<readonly ParsedFormat[], string> | undefined

/** Every format the pack declares, each after the formats it links to. */
export function developmentFormats(): Result<readonly ParsedFormat[], string> {
  parsed ??= parseAll()
  return parsed
}

/** The names of the pack's formats. */
export function developmentFormatNames(): ReadonlySet<string> {
  const formats = developmentFormats()
  return new Set(formats.ok ? formats.value.map((each) => each.declaration.name) : [])
}

/**
 * The views the pack declares, each naming a format and a column it has — or
 * the sentence saying which line does not.
 */
export function developmentViews(): Result<readonly ViewSetting[], string> {
  const read = readViews(VIEWS)
  if (!read.ok) return err(`The development pack's views: ${read.error}`)
  const formats = developmentFormats()
  if (!formats.ok) return formats
  for (const view of read.value.views) {
    const declaration = formats.value.find((each) => each.declaration.name === view.format)?.declaration
    if (declaration?.columns.some((column) => column.name === view.column) !== true) {
      return err(`The development pack's ${view.format} ${view.view} names ${view.column}, which it has not got.`)
    }
  }
  return ok(read.value.views)
}

/**
 * `CLAUDE.md`'s *Ask the document* table, written from the pack (D-303): one line per question
 * `start_here` answers, from the same `startQuestions`. `pack.test.ts` fails when the table
 * between the markers differs, and prints the one to paste.
 */
export function startHereTable(): Result<string, string> {
  const formats = developmentFormats()
  if (!formats.ok) return formats
  const views = developmentViews()
  if (!views.ok) return views
  const settingsOf =
    (kind: ViewSetting['view']) =>
    (format: string): ReadonlyMap<string, string> =>
      new Map(
        views.value
          .filter((each) => each.view === kind && each.format === format)
          .map((each) => [each.column, each.setting] as const),
      )
  const questions = startQuestions(
    formats.value.map((each) => each.declaration),
    settingsOf('ready'),
    settingsOf('start'),
  )
  return ok(startTableOf(questions))
}

/**
 * The table itself, for any document's questions: the pack's above, and the
 * section `emerald-mcp init` writes into a repository's CLAUDE.md from that
 * document's own views, so the two are one shape.
 */
export function startTableOf(questions: readonly StartQuestion[]): string {
  return [
    '| `start_here` answers | The whole list |',
    '|---|---|',
    ...questions.map(
      (each) =>
        `| ${each.kind === 'ready' ? `**Ready to start** \`${each.format}\`` : `\`${each.format}\``}: ${each.what} | ` +
        `${each.call === undefined ? 'only `start_here`' : `\`${each.call}\``} |`,
    ),
  ].join('\n')
}

function parseAll(): Result<readonly ParsedFormat[], string> {
  const texts = new Map<string, string>()
  for (const [path, text] of Object.entries(SOURCES)) {
    const name = /([a-z_]+)\.format\.md$/.exec(path)?.[1]
    if (name !== undefined) texts.set(name, text)
  }

  const formats: ParsedFormat[] = []
  for (const name of linkOrder(texts)) {
    const read = readFormatText(
      texts.get(name) ?? '',
      SEEDED_UNITS,
      formats.map((each) => each.declaration),
    )
    if (!read.ok) return err(`The development pack's ${name}: ${read.error}`)
    if (read.value.declaration.name !== name) {
      return err(`${name}.format.md declares ${read.value.declaration.name}.`)
    }
    formats.push(read.value)
  }
  return ok(formats)
}

/**
 * The formats, each after the ones its `link` rows point at. No aggregate
 * points back yet, so one pass is the whole order; a link into its own format
 * (`decision.supersedes`) is not an edge. A target the pack does not declare is
 * left for `readFormat` to refuse by name.
 */
function linkOrder(texts: ReadonlyMap<string, string>): readonly string[] {
  const order: string[] = []
  const visit = (name: string, seen: ReadonlySet<string>): void => {
    if (order.includes(name) || seen.has(name) || !texts.has(name)) return
    const targets = (texts.get(name) ?? '')
      .split('\n')
      .map((line) => line.split('|').map((cell) => cell.trim()))
      .filter((cells) => (cells[2] === 'link' || cells[2] === 'links') && cells[3] !== undefined && cells[3] !== name)
      .map((cells) => cells[3] ?? '')
    for (const target of targets) visit(target, new Set([...seen, name]))
    order.push(name)
  }
  for (const name of [...texts.keys()].sort()) visit(name, new Set())
  return order
}

/**
 * **The columns this pack renamed**, oldest first (D-443): keeping the
 * pack again in a document that holds the old name renames it, values and all.
 */
export const DEVELOPMENT_RENAMES: readonly PackRename[] = [{ format: 'unit', from: 'claimed_by', to: 'taken_by' }]

/** What keeping the pack did: the formats it declared, and those it completed. */
type DevelopmentInstall = DeclaredInstall

/**
 * Give a document the pack's declarations it does not hold yet, completing those
 * it holds of it and following the column it renamed (`DEVELOPMENT_RENAMES`,
 * D-443) — `installDeclared` (`../declared.ts`) says how. Idempotent.
 */
export function installDevelopmentPack(db: Database, now: number): Result<DevelopmentInstall, string> {
  const formats = developmentFormats()
  if (!formats.ok) return formats
  const views = developmentViews()
  if (!views.ok) return views
  return installDeclared(db, now, {
    title: 'The development pack',
    formats: formats.value,
    views: views.value,
    renames: DEVELOPMENT_RENAMES,
  })
}
