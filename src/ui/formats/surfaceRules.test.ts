import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { contrast, parseColour } from '@/frame/hostStyle.ts'
import { FIELD, FIELD_MULTILINE, SELECT } from '@/ui/components/fieldLook.ts'

/**
 * **The ui rule rows a reviewed surface keeps** (M54 U1): the plain breaches a
 * design review fixed in place, held here so they do not come back. Each M54
 * unit that reviews a surface adds its files to `REVIEWED`.
 *
 * - *Choices are ChoiceField*: no platform `<select>` or `<datalist>`.
 * - *Every value is a token*: no type size written in pixels where the ramp in
 *   `tokens.css` has a step of that size (`text-caption` is 12px, `text-body`
 *   14px, `text-heading` 16px, `text-secondary-number` 20px, `text-title` 24px,
 *   `text-hero` 40px). Sizes the ramp has no step for are a review entry, not
 *   this test's. And no colour written in a component: no hex, no `rgb()` or
 *   `rgba()`, no Tailwind `white` or `black` (M54 U3).
 */
const REVIEWED = [
  'src/ui/screens/DeclaredFormats.tsx',
  'src/ui/screens/FormatRows.tsx',
  'src/ui/formats/sheetData.ts',
  'src/ui/formats/foot.ts',
  'src/ui/formats/ApplyRulesPlan.tsx',
  'src/ui/formats/entryMeasures.ts',
  'src/ui/formats/FormatRowsHeader.tsx',
  'src/ui/formats/FormatRowsTabs.tsx',
  'src/ui/formats/FootRefusals.tsx',
  'src/ui/formats/FormatRowsPanel.tsx',
  'src/ui/formats/entryEditing.ts',
  'src/ui/formats/footWrites.ts',
  'src/ui/formats/linkMaker.ts',
  'src/ui/formats/sheetAnswer.ts',
  'src/ui/screens/FormatLinkViews.tsx',
  'src/ui/formats/NewFormat.tsx',
  'src/ui/formats/EntryView.tsx',
  'src/ui/formats/Field.tsx',
  'src/ui/formats/FieldsList.tsx',
  'src/ui/formats/Verdicts.tsx',
  'src/ui/formats/inputs.tsx',
  'src/ui/formats/fieldStyle.ts',
  'src/ui/formats/cellText.ts',
  'src/ui/formats/EntryValue.tsx',
  'src/ui/formats/EntryList.tsx',
  'src/ui/formats/RowSheet.tsx',
  // M64 U13 (D-625): a row's delete at once, and its refusal at the button.
  'src/ui/formats/DeleteAtOnce.tsx',
  'src/ui/formats/TypedField.tsx',
  'src/ui/formats/MembersField.tsx',
  'src/ui/formats/FormulaField.tsx',
  'src/ui/formats/BoardView.tsx',
  'src/ui/formats/ListView.tsx',
  'src/ui/formats/LinkViews.tsx',
  // M54 U2: views and dashboards.
  'src/ui/formats/Dashboard.tsx',
  'src/ui/formats/MakeBlock.tsx',
  'src/ui/formats/RollupView.tsx',
  'src/ui/formats/FilterBand.tsx',
  'src/ui/formats/ConnectionGraph.tsx',
  'src/ui/formats/ConnectionPanel.tsx',
  'src/ui/screens/Dashboard.tsx',
  'src/ui/screens/Connections.tsx',
  'src/ui/screens/Agenda.tsx',
  'src/ui/screens/Calendar.tsx',
  'src/ui/charts/Chart.tsx',
  // M54 U3: intake — reading a file onto a format, the mapper, the document pane, readers.
  'src/ui/screens/ReadFiles.tsx',
  'src/ui/import/ReadFilesBar.tsx',
  'src/ui/formats/IntakePanel.tsx',
  'src/ui/formats/ReadersLine.tsx',
  'src/ui/import/MapperScreen.tsx',
  'src/ui/import/MappingBar.tsx',
  'src/ui/import/PreviewStrip.tsx',
  'src/ui/import/SheetGrid.tsx',
  'src/ui/import/StageBar.tsx',
  'src/ui/documents/DocumentPane.tsx',
  'src/ui/documents/DocumentTextInput.tsx',
  'src/ui/documents/ReadField.tsx',
  'src/ui/documents/Look.tsx',
  'src/ui/screens/Readers.tsx',
  'src/ui/import/GapPanel.tsx',
  'src/ui/paychecks/ReadSlips.tsx',
  'src/ui/components/ConfirmAtButton.tsx',
  'src/ui/screens/LocalModel.tsx',
  // M54 U4: the document's own screens — home, the rail, the document bar, the palette, notices, the guide, settings.
  'src/ui/Sidebar.tsx',
  'src/ui/RailFolder.tsx',
  'src/ui/NavGlyph.tsx',
  'src/ui/DocumentBar.tsx',
  'src/ui/TitleBar.tsx',
  'src/ui/HistoryArrows.tsx',
  'src/ui/EarlierCopies.tsx',
  'src/ui/CommandPalette.tsx',
  'src/ui/Notices.tsx',
  'src/ui/About.tsx',
  'src/ui/guide/Guide.tsx',
  'src/ui/guide/GuideLine.tsx',
  'src/ui/screens/Home.tsx',
  'src/ui/screens/HomeShell.tsx',
  'src/ui/screens/Overview.tsx',
  'src/ui/screens/NoLedger.tsx',
  'src/ui/screens/Mcp.tsx',
  'src/ui/screens/Packs.tsx',
  'src/ui/screens/Export.tsx',
  'src/ui/screens/Section.tsx',
  'src/ui/home/WaitingList.tsx',
  'src/ui/home/HomePanel.tsx',
  'src/demo/tour/Frame.tsx',
  'src/ui/home/parts.tsx',
  // M54 F13: the ledger's read screen (D-532 lets this one fix unit touch it).
  'src/ui/screens/ReadStatements.tsx',
  // M64 F6: Rules and Categories' forms choose with ChoiceField.
  'src/ui/screens/Categories.tsx',
  'src/ui/screens/Rules.tsx',
  'src/ui/rules/RuleEditor.tsx',
  'src/ui/rules/TestBox.tsx',
  'src/ui/rules/ReapplyPanel.tsx',
  // M64 F2, F14, F23 (D-630): the kit's choices, the promotion panel, and a paycheck by hand.
  'src/ui/components/SelectOrNew.tsx',
  'src/ui/categories/PromotionPanel.tsx',
  'src/ui/paychecks/PaycheckEditor.tsx',
  'src/ui/paychecks/ReconciliationStrip.tsx',
  'src/ui/paychecks/DeductionTypeSelect.tsx',
  // M64 F29 (D-634): the platform selects left outside the kit.
  'src/ui/savings/PlaceEditor.tsx',
  'src/ui/savings/HoldingEditor.tsx',
  'src/ui/fixed/FixedExpenseEditor.tsx',
  'src/ui/fixed/CandidateCard.tsx',
  'src/ui/debts/SplitPurchases.tsx',
  'src/ui/formats/WorkedOut.tsx',
  'src/ui/paychecks/FormatPicker.tsx',
  'src/ui/plan/PointsAt.tsx',
  'src/ui/screens/FeeImpact.tsx',
  'src/ui/transactions/DetailPanel.tsx',
]

/**
 * *Hebrew needs bidi isolation* (M54 U4): the names that come out of a
 * document — its file name, a format's title, a pack's group, a page's label
 * in the rail — are rendered inside `Bidi`, never as a bare child. Where it
 * truncates, the ellipsis is the `Bidi`'s own (`<Bidi className="min-w-0
 * truncate">` in a `flex min-w-0` box), never its wrapper's:
 * `src/ui/bidiTruncation.test.ts` holds that half.
 */
const DOCUMENT_STRINGS = ['documentName', 'fileName(pendingOpen)', 'child.label', 'child.group', 'section.label', 'format.title', 'command.label', 'line.chat', 'shown.now', 'shown.was']

const RAMP_SIZES = ['12', '14', '16', '20', '24', '40']

/**
 * *Keyboard first*: `outline-none` only beside what replaces it — the 2px
 * `accent` ring, an `accent` border or plane — in the same class string or the
 * lines that continue it. A `surface` tint is not one: it is 1.07:1 against the
 * page in both themes (M54 U1).
 */
const REPLACEMENTS = ['focus-visible:outline-2', 'focus-visible:bg-accent', 'focus:border-accent']

/** Where the ring is drawn by what holds the field, not the field itself. */
const HELD_ELSEWHERE = [
  // The entry list's search: its label draws the ring (`has-[:focus-visible]`).
  'p-0 text-body text-ink outline-none placeholder:text-ink-secondary',
  // The entry list's scroll box, which is not a stop of its own.
  'relative min-h-0 flex-1 overflow-auto outline-none',
  // Quick add: its label draws the accent rule inside it on focus-within.
  'h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-ink outline-none',
  // A dashboard block's resize edges: the 2px `accent` rule inside them shows on focus.
  // Its corner draws the ring every other stop does (M54 F3), so it is not here.
  'group/edge absolute top-0 -end-1 z-10 flex h-full w-2 cursor-ew-resize',
  'group/edge absolute -bottom-1 start-0 z-10 flex h-2 w-full cursor-ns-resize',
  // A rail folder's filter: its label turns its rule `accent` on focus-within (M54 U4).
  'w-full min-w-0 border-0 bg-transparent p-0 text-caption text-ink outline-none placeholder:text-ink-secondary',
  // A rail entry being renamed: the field exists only while it has focus, and its rule is `accent` throughout.
  'h-6 w-full min-w-0 border-0 border-b border-accent bg-transparent p-0 text-caption text-ink outline-none',
  // A saved view's tab being renamed (M54 F2): as the rail's, its rule is `accent` throughout.
  'h-6 w-40 min-w-0 border-0 border-b border-accent bg-transparent p-0 text-body text-ink outline-none',
  // A dialog's own box (About, Earlier copies): focused by script so Esc reaches it, never a Tab stop.
  'flex-col overflow-hidden rounded-lg border border-hairline-strong bg-elevated shadow-pop outline-none',
]

describe('a reviewed surface keeps the ui rule rows', () => {
  for (const path of REVIEWED) {
    const source = readFileSync(path, 'utf8')

    it(`${path} draws every choice with ChoiceField`, () => {
      expect(source).not.toMatch(/<(select|datalist)[\s>]/)
    })

    it(`${path} sizes type from the ramp where the ramp has the size`, () => {
      const literal = new RegExp(`text-\\[(${RAMP_SIZES.join('|')})px\\]`, 'g')
      expect(source.match(literal) ?? []).toEqual([])
    })

    it(`${path} takes every colour from the tokens`, () => {
      const literal = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\b(bg|text|border|fill|stroke)-(white|black)\b/g
      expect(source.match(literal) ?? []).toEqual([])
    })

    it(`${path} rings what holds a hidden input`, () => {
      // A visually hidden input takes focus where nobody can see it, so what
      // holds it draws the ring on focus-within (*Keyboard first*, M54 U3).
      const lines = source.split('\n')
      const unringed = lines.flatMap((line, at) => {
        if (!line.includes('className="sr-only"')) return []
        const before = lines.slice(Math.max(0, at - 8), at)
        if (!before.some((each) => each.includes('<input'))) return []
        // One that never takes focus (a picker opened by a button) needs no ring.
        if (lines.slice(at, at + 3).some((each) => each.includes('tabIndex={-1}'))) return []
        return before.some((each) => each.includes('focus-within:outline')) ? [] : [`${path}:${String(at + 1)}`]
      })
      expect(unringed).toEqual([])
    })

    it(`${path} isolates every name a document gave it`, () => {
      const names = DOCUMENT_STRINGS.map((each) => each.replace(/[.()]/g, '\\$&')).join('|')
      const bare = [...source.matchAll(new RegExp(`(?<![$=])\\{(${names})\\}`, 'g'))].flatMap((found) =>
        /<Bidi(\s[^>]*)?>\s*$/.test(source.slice(0, found.index)) ? [] : [`${path}: ${found[0]}`],
      )
      expect(bare).toEqual([])
    })

    it(`${path} replaces every outline it takes away`, () => {
      const lines = source.split('\n')
      const bare = lines.flatMap((line, at) => {
        if (!line.includes('outline-none')) return []
        if (HELD_ELSEWHERE.some((each) => line.includes(each))) return []
        const string = lines.slice(at, at + 3).join(' ')
        return REPLACEMENTS.some((each) => string.includes(each)) ? [] : [`${path}:${String(at + 1)}`]
      })
      expect(bare).toEqual([])
    })
  }
})

describe('raw cells keep the bundled type', () => {
  it('falls back from Plex Mono to the bundled Hebrew, which carries ₪ (M54 U3)', () => {
    const tokens = readFileSync('src/ui/theme/tokens.css', 'utf8')
    expect(tokens).toMatch(/--font-mono: "IBM Plex Mono", "IBM Plex Sans Hebrew",/)
  })
})

describe('the title bar leaves the caption buttons their room', () => {
  // *The app draws the title bar*: without `min-w-0` the document's row is as wide as its
  // name, and a long one pushed Save, New, Open… and Open recent under the platform's
  // caption buttons at the default size (M54 U6).
  it('lets the document row shrink, so the name truncates instead', () => {
    const bar = readFileSync('src/ui/DocumentBar.tsx', 'utf8')
    expect(bar).toMatch(/key="open" className="[^"]*\bmin-w-0\b/)
  })
})

describe('an empty state is ink-secondary', () => {
  // *An empty state is one sentence* in `ink-secondary`; `ink-tertiary` read 2.6:1 on the
  // light dialog and 3.4:1 on the dark one (M54 U6). The shell's dialogs, checked by name.
  it.each(['src/ui/EarlierCopies.tsx'])('%s', (path) => {
    const empties = readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => /None yet|Open a document from a file|earlierCopies\.(none|nothingOpen)/.test(line))
    expect(empties.length).toBeGreaterThan(0)
    expect(empties.filter((line) => line.includes('text-ink-tertiary'))).toEqual([])
  })
})

describe('Emerald’s page respects the reader’s font size', () => {
  // *rem for type*: the page's root was `font-size: 16px`, which overrode a reader's own
  // setting for every rem on the page (M54 U7). A percentage keeps 16px as the default.
  it('sizes its root in a percentage, never in pixels', () => {
    const page = readFileSync('src/demo/page/page.css', 'utf8')
    const root = /\nhtml \{([^}]*)\}/.exec(page)?.[1] ?? ''
    expect(root).toMatch(/font-size: 100%;/)
    expect(page).not.toMatch(/font-size:\s*[\d.]+px/)
  })
})

describe('Emerald’s page spends a token set of its own (M54 F8)', () => {
  // *Every value is a token*: the page's hand-written sheet keeps its own spacing on the
  // 8px steps, a rem ramp with no near-duplicates and named durations, and spends them —
  // it wrote 10, 14, 6, 7 and 35px between the steps, thirteen rem sizes and 700ms for the gem.
  const page = readFileSync('src/demo/page/page.css', 'utf8')
  const body = page.replace(/\n:root \{[^}]*\}/, '')

  it('declares its tokens once, at its root', () => {
    expect(page).toMatch(/\n:root \{[^}]*--page-space-2:[^}]*--page-text-body:[^}]*--page-gem:/)
  })

  it('spaces with its steps: no number in a margin, padding, gap or inset', () => {
    const spacing = /\n\s*((?:margin|padding|gap|row-gap|column-gap|inset|top|bottom)(?:-[a-z-]+)?):\s*([^;]+);/g
    const literal = [...body.matchAll(spacing)]
      .filter(([, , value = '']) => /(^|[\s(])-?\d*\.?\d+(px|rem)/.test(value.replace(/calc\(-1 \* var\([^)]*\)\)/g, '')))
      .map(([line = '']) => line.trim())
    expect(literal).toEqual([])
  })

  it('sizes its type from its ramp, and times its motion with named durations', () => {
    expect(body.match(/font-size:\s*[\d.]+rem/g) ?? []).toEqual([])
    expect(body.match(/\b\d+ms\b/g) ?? []).toEqual([])
  })

  it('can be walked by a keyboard and a screen reader (WCAG 1.3.1, 2.4.1, 2.4.3, 4.1.2)', () => {
    const html = readFileSync('demo-page.html', 'utf8')
    // A skip link is the first stop, to main; the footer is a landmark of its own, outside main.
    expect(/<body>\s*<a class="skip" href="#main"/.test(html)).toBe(true)
    expect(html).toContain('<main id="main"')
    expect(html.indexOf('<footer>')).toBeGreaterThan(html.indexOf('</main>'))
    // An ol holds only its rows; the claim card is announced by its summary.
    expect(html).toMatch(/<ol class="index" id="index"><\/ol>/)
    expect(html).toMatch(/id="claim" role="img"/)
    // An empty frame is no tab stop until main.ts loads it.
    const frames = html.match(/<iframe [^>]*>/g) ?? []
    expect(frames.length).toBe(4)
    for (const frame of frames) expect(frame).toContain('tabindex="-1"')
    // Every row of the rail has a heading in its section.
    const sections = [...html.matchAll(/<section class="row[^"]*" id="([^"]+)" data-row>([\s\S]*?)<\/section>/g)]
    expect(sections.length).toBe(12)
    expect(sections.filter(([, , inner = '']) => !/<h[1-3][\s>]/.test(inner)).map(([, id]) => id)).toEqual([])
  })

  it('writes start and end, never left and right, so a right-to-left language mirrors it', () => {
    expect(body.match(/\n\s*(left|right|margin-left|margin-right|padding-left|padding-right):/g) ?? []).toEqual([])
    expect(body).not.toMatch(/text-align:\s*(left|right)/)
  })
})

describe('the page’s reel holds still under reduced motion', () => {
  // *Reduced motion runs none of it*: a picked step un-paused the reel, so after one pick
  // the pictures advanced every 6 s under reduced motion (M54 U7). Only Play starts it there.
  it('un-pauses on a picked step only when motion is on', () => {
    const reel = readFileSync('src/demo/page/reel.ts', 'utf8')
    const pick = /step\.addEventListener\('click', \(\) => \{([^}]*)\}\)/.exec(reel)?.[1] ?? ''
    expect(pick).toContain('if (!reduced.matches) paused = false')
    expect(pick.replace('if (!reduced.matches) paused = false', '')).not.toMatch(/paused = false/)
  })
})

describe('an earlier copy keeps its label’s start', () => {
  // *Hebrew needs bidi isolation*: the ellipsis on the Bidi span, never on the box around
  // "named · before …" (M54 U6). bidiTruncation.test.ts sees only a box that opens onto <Bidi>.
  it('truncates the Bidi span itself', () => {
    const copies = readFileSync('src/ui/EarlierCopies.tsx', 'utf8')
    expect(copies).toContain('<Bidi className="min-w-0 truncate">{copy.before}</Bidi>')
  })
})

describe('the tour sizes its type from the ramp', () => {
  // *Every value is a token*: frame.css wrote 12, 14 and 20px where the ramp has
  // `--text-caption`, `--text-body` and `--text-secondary-number` (M54 U8). Its 11, 13
  // and 17px have no step, and are a review entry.
  it('names the ramp’s step wherever the ramp has the size', () => {
    const frame = readFileSync('src/demo/tour/frame.css', 'utf8')
    const literal = new RegExp(`font-size:\\s*(${RAMP_SIZES.join('|')})px`, 'g')
    expect(frame.match(literal) ?? []).toEqual([])
  })
})

describe('the tour asks for reduced motion when it moves', () => {
  // *Reduced motion runs none of it*: the player read the OS once, when the frame
  // mounted, so asking for less motion mid-tour left the ring travelling and the
  // typing typed (M54 U8). It is a getter now, read at each travel and each type.
  it('reads the preference at the moment, never once at mount', () => {
    const frame = readFileSync('src/demo/tour/Frame.tsx', 'utf8')
    expect(frame).toMatch(/get reduced\(\) \{\s*return reducedMotion\(\)/)
    expect(frame).not.toMatch(/reduced: window\.matchMedia/)
  })
})

describe('the tour’s play button casts no shadow', () => {
  // *No gradients, no shadows*: `--shadow-pop` belongs to the rooms that float, and
  // Watch the tour is a control (M54 U8). The receipt's and the chat card's shadows
  // are a question for the maintainer, recorded.
  it('keeps --shadow-pop off .tour-play', () => {
    const frame = readFileSync('src/demo/tour/frame.css', 'utf8')
    const play = /\n\.tour-play \{([^}]*)\}/.exec(frame)?.[1] ?? ''
    expect(play).toContain('background: var(--color-accent)')
    expect(play).not.toMatch(/box-shadow/)
  })
})

describe('the shared looks every screen spends (M54 F1)', () => {
  const tokens = readFileSync('src/ui/theme/tokens.css', 'utf8')

  // *A chip is text and a dot* (D-531): `.fc-state` loses its border app-wide, and
  // its fill with it; the tone is the text's colour and the dot's.
  it('draws a chip as text and a dot, with no border and no fill', () => {
    const rules = [...tokens.matchAll(/\n\s*(\.fc-state[^{,]*)\{([^}]*)\}/g)]
    const boxed = rules.flatMap(([, selector = '', body = '']) =>
      selector.includes('::before') || selector.includes('-dot') ? [] : /\b(border|background)\b/.test(body) ? [selector.trim()] : [],
    )
    expect(rules.length).toBeGreaterThan(4)
    expect(boxed).toEqual([])
    expect(tokens).toMatch(/\.fc-state:not\(:has\(> \.fc-state-dot, > svg\)\)::before \{/)
  })

  // *Square by spending the radius tokens*: a field is square like a button and a menu.
  it('squares every field by spending --radius-control', () => {
    for (const look of [FIELD, SELECT, FIELD_MULTILINE]) {
      expect(look).not.toMatch(/\brounded-(sm|md|lg|xl|full)\b/)
      expect(look).toMatch(/\brounded-control\b/)
    }
  })

  // *Contrast 4.5:1 for text*: a live chip, a flow and a negative figure on a selected
  // row's plane, in both themes (accent 4.43:1 light, flow-saved 4.16:1 dark before).
  it('keeps every tone that sits on a selected row at AA', () => {
    const value = (token: string, theme: 'light' | 'dark') => {
      const blocks = theme === 'light' ? [tokens.slice(tokens.indexOf('@theme {'))] : tokens.split(/:root\[data-theme="dark"\](?:,\s*\.fc-theme-dark)? \{/).slice(1)
      for (const block of blocks) {
        const found = new RegExp(`${token}:\\s*(#[0-9a-fA-F]+);`).exec(block.slice(0, block.indexOf('\n}')))?.[1]
        if (found !== undefined) return parseColour(found)!
      }
      throw new Error(`${token} has no ${theme} value`)
    }
    const short = (['light', 'dark'] as const).flatMap((theme) =>
      ['accent', 'negative', 'positive', 'flow-in', 'flow-out', 'flow-saved', 'flow-tax', 'ink-secondary'].flatMap((tone) => {
        const ratio = contrast(value(`--color-${tone}`, theme), value('--color-accent-soft', theme))
        return ratio >= 4.5 ? [] : [`${theme} ${tone} ${ratio.toFixed(2)}`]
      }),
    )
    expect(short).toEqual([])
  })
})

describe('the formats and rows surface, swept (M54 F2)', () => {
  // *Every value is a token* and *Nothing between the spacing steps* (D-531): no
  // type size in pixels at all — 13px moves onto 12 or 14, 11px onto the label or
  // the caption — and no spacing or height between the steps. A layout width
  // (`max-w-[1120px]`, a lane's `min-w-[200px]`) is a measure, not a step.
  const SWEPT = [
    'src/ui/screens/DeclaredFormats.tsx',
    'src/ui/screens/FormatRows.tsx',
    'src/ui/formats/sheetData.ts',
    'src/ui/formats/foot.ts',
    'src/ui/formats/ApplyRulesPlan.tsx',
    'src/ui/formats/entryMeasures.ts',
    'src/ui/formats/FormatRowsHeader.tsx',
    'src/ui/formats/FormatRowsTabs.tsx',
    'src/ui/formats/FootRefusals.tsx',
    'src/ui/formats/FormatRowsPanel.tsx',
    'src/ui/formats/entryEditing.ts',
    'src/ui/formats/footWrites.ts',
    'src/ui/formats/linkMaker.ts',
    'src/ui/formats/sheetAnswer.ts',
    'src/ui/formats/BoardView.tsx',
    'src/ui/formats/EntryView.tsx',
    'src/ui/formats/Field.tsx',
    'src/ui/formats/FieldsList.tsx',
    'src/ui/formats/Verdicts.tsx',
    'src/ui/formats/inputs.tsx',
    'src/ui/formats/fieldStyle.ts',
    'src/ui/formats/cellText.ts',
    'src/ui/formats/EntryValue.tsx',
    'src/ui/formats/EntryList.tsx',
    'src/ui/formats/ListView.tsx',
    'src/ui/formats/FormatDoors.tsx',
    'src/ui/formats/SavedTab.tsx',
  ]
  it.each(SWEPT)('%s sizes type from the ramp and spaces on the steps', (path) => {
    const source = readFileSync(path, 'utf8')
    expect(source.match(/\btext-\[[0-9.]+px\]|\btracking-\[|\bleading-\[/g) ?? []).toEqual([])
    const between = /(?<![\w-])-?(?:m|p|[mp][xytblrse]|gap|gap-[xy]|space-[xy]|inset|inset-[xy]|top|left|right|bottom|h|min-h)-\[[0-9.]+px\]/g
    expect(source.match(between) ?? []).toEqual([])
  })

  // *One level of tabs* (D-531): every tab's label is ink-secondary, and the open one ink.
  it('labels the format’s tabs in ink-secondary', () => {
    const tabs = readFileSync('src/ui/formats/SavedTab.tsx', 'utf8')
    expect(tabs).toMatch(/TAB_OFF =\s*'text-ink-secondary /)
    // The format's tab strip, out of FormatRows since M67 U18.
    const rows = readFileSync('src/ui/formats/FormatRowsTabs.tsx', 'utf8')
    expect(rows).toContain('${tab.on ? TAB_ON : TAB_OFF}')
    expect(rows).not.toMatch(/text-ink-tertiary shadow-\[inset_0_-2px_0_transparent\]/)
  })

  // *A screen names itself with a heading* (WCAG 2.4.6), and *Words name the rule*:
  // a format's table name is machinery, never on its page or its card.
  it('heads a format’s page with its title, and shows no table name', () => {
    // A format's page heads itself in its header, out of FormatRows since M67 U18.
    for (const path of ['src/ui/formats/FormatRowsHeader.tsx', 'src/ui/screens/DeclaredFormats.tsx']) {
      const source = readFileSync(path, 'utf8')
      expect(source).toMatch(/<h1 className="m-0 text-title leading-tight font-medium/)
      expect(source).not.toContain('tableNameFor(')
    }
  })

  // *A card is one link* (D-531): a board card's title is stretched over it, and its arrows sit above.
  it('makes the whole board card its link', () => {
    const board = readFileSync('src/ui/formats/BoardView.tsx', 'utf8')
    expect(board).toMatch(/fc-board-card relative /)
    expect(board).toMatch(/fc-card-title [^"]*after:absolute after:inset-0/)
    expect(board).toContain('relative z-10 ms-auto flex')
  })
})


describe('the views and dashboards, swept (M54 F3)', () => {
  const SWEPT = [
    'src/ui/formats/Dashboard.tsx',
    'src/ui/formats/MakeBlock.tsx',
    'src/ui/formats/RollupView.tsx',
    'src/ui/formats/FilterBand.tsx',
    'src/ui/formats/ConnectionGraph.tsx',
    'src/ui/formats/ConnectionPanel.tsx',
    'src/ui/formats/LinkViews.tsx',
    'src/ui/screens/Dashboard.tsx',
    'src/ui/screens/Connections.tsx',
    'src/ui/screens/Agenda.tsx',
    'src/ui/screens/Calendar.tsx',
    'src/ui/screens/FormatLinkViews.tsx',
    'src/ui/charts/Chart.tsx',
  ]
  // *Every value is a token*, *Nothing between the spacing steps*, *Square by
  // spending the radius tokens* and *Contrast 4.5:1 for text* (D-531): no type,
  // tracking or leading in pixels, no spacing between the steps, no radius but a
  // dot's, and no text in ink-tertiary but a placeholder's or a disabled one's.
  it.each(SWEPT)('%s sizes, spaces, squares and inks from the tokens', (path) => {
    const source = readFileSync(path, 'utf8')
    expect(source.match(/\btext-\[[0-9.]+px\]|\btracking-\[|\bleading-\[/g) ?? []).toEqual([])
    const between = /(?<![\w-])-?(?:m|p|[mp][xytblrse]|gap|gap-[xy]|space-[xy]|inset|inset-[xy]|top|left|right|bottom|h|min-h)-\[[0-9.]+px\]/g
    expect(source.match(between) ?? []).toEqual([])
    expect(source.match(/\brounded(?:-(?:sm|md|lg|xl))?\b(?!-)/g) ?? []).toEqual([])
    expect(source.match(/(?<![\w:-])text-ink-tertiary\b/g) ?? []).toEqual([])
    // *No gradients, no shadows*: a drop target is a rule, never a shadow.
    expect(source).not.toMatch(/shadow-\[/)
  })

  // *Mono for raw cells only* and *Charts are ink*: a bar's figure is the app's own
  // type, an axis's labels ink-secondary; and *A card is one link*: a board card's
  // hover lifts nothing.
  it('draws a chart’s figures in the app’s type, and a board card’s hover without a shadow', () => {
    const tokens = readFileSync('src/ui/theme/tokens.css', 'utf8')
    const rule = (selector: string): string => {
      const at = tokens.indexOf(`\n${selector} {`)
      return at === -1 ? '' : tokens.slice(at, tokens.indexOf('}', at))
    }
    expect(rule('.fc-chart-val')).not.toMatch(/font-mono/)
    expect(rule('.fc-chart-val')).toMatch(/font-size: var\(--text-label\)/)
    expect(rule('.fc-col-tick')).toMatch(/fill: var\(--color-ink-secondary\)/)
    const hover = [...tokens.matchAll(/\n(\.fc-board-card[^{]*:hover[^{]*)\{([^}]*)\}/g)].map(([, , body = '']) => body)
    expect(hover.length).toBeGreaterThan(0)
    for (const body of hover) expect(body).not.toMatch(/shadow-pop/)
  })

  // *Keyboard first*, the WAI-ARIA menu pattern and separator: a block's ⋯ menu
  // and Add a block move by the arrows and give Escape back to what opened them;
  // each resize handle says its value; ⋯ is a 28px target with a 16px icon.
  it('keeps the dashboard’s menus and handles in the keyboard’s reach', () => {
    const dashboard = readFileSync('src/ui/formats/Dashboard.tsx', 'utf8')
    expect(dashboard.match(/menuKeys\(event\)/g)).toHaveLength(2)
    expect(dashboard).toContain('more.current?.focus()')
    expect(dashboard).toContain('opener.current?.focus()')
    expect(dashboard.match(/\{\.\.\.(across|along)\}/g)).toHaveLength(3)
    expect(dashboard).toContain(`'aria-valuenow': width`)
    expect(dashboard).toMatch(/className="fc-icon-action [^"]*"\s*>\s*<ActionGlyph name="more" size=\{16\}/)
  })

  // *Choices are ChoiceField: it stays a text field* — the band's column field is typed into.
  it('lets the filter’s column field be typed into', () => {
    const band = readFileSync('src/ui/formats/FilterBand.tsx', 'utf8')
    const field = band.slice(band.indexOf('export function ColumnFilter'), band.indexOf('function tickKey'))
    expect(field).not.toMatch(/readOnly/)
    expect(field).toMatch(/\n\s*filter\n/)
  })

  // *A screen names itself*: one h1, on the title step — and since M64 U14
  // (D-626) its answer under it, one sentence at the lede step.
  it('heads each screen with one h1 on the title step, and its answer under it', () => {
    for (const path of ['src/ui/screens/Dashboard.tsx', 'src/ui/screens/Connections.tsx', 'src/ui/screens/FormatLinkViews.tsx']) {
      const source = readFileSync(path, 'utf8')
      expect(source.match(/<h1 /g)).toHaveLength(1)
      expect(source).toMatch(/<h1 className="m-0 text-title leading-tight font-medium">/)
      expect(source.match(/text-lede/g)).toHaveLength(1)
    }
    // Calendar is a Settings page since M64 U12 (D-624): its one h1 is the shared frame's.
    expect(readFileSync('src/ui/screens/Calendar.tsx', 'utf8')).toContain("<SettingsPage title={t('rail.calendar')}")
    expect(readFileSync('src/ui/screens/SettingsPage.tsx', 'utf8').match(/<h1 /g)).toHaveLength(1)
  })
})

describe('intake, swept (M54 F4)', () => {
  const SWEPT = [
    'src/ui/screens/ReadFiles.tsx',
    'src/ui/formats/IntakePanel.tsx',
    'src/ui/documents/DocumentTextInput.tsx',
    'src/ui/documents/DocumentPane.tsx',
    'src/ui/documents/Look.tsx',
    'src/ui/screens/Readers.tsx',
    'src/ui/screens/LocalModel.tsx',
  ]
  // As F3's: no type, tracking or leading in pixels, no spacing between the
  // steps, no radius, no text in ink-tertiary, no shadow.
  it.each(SWEPT)('%s sizes, spaces, squares and inks from the tokens', (path) => {
    const source = readFileSync(path, 'utf8')
    expect(source.match(/\btext-\[[0-9.]+px\]|\btracking-\[|\bleading-\[|\btext-(?:xs|sm|base|lg|xl)\b/g) ?? []).toEqual([])
    const between = /(?<![\w-])-?(?:m|p|[mp][xytblrse]|gap|gap-[xy]|space-[xy]|inset|inset-[xy]|top|left|right|bottom|h|min-h|max-w)-\[[0-9.]+px\]/g
    expect(source.match(between) ?? []).toEqual([])
    expect(source.match(/\brounded(?:-(?:sm|md|lg|xl|\[[^\]]*\]))?(?![\w-])/g) ?? []).toEqual([])
    expect(source.match(/(?<![\w:-])text-ink-tertiary\b/g) ?? []).toEqual([])
    expect(source).not.toMatch(/shadow-\[/)
  })

  // *Words name the rule*: a key is a column's words wherever a person reads it,
  // and a placeholder never looks like an answer.
  it('names a format’s keys in words on the intake grid', () => {
    const panel = readFileSync('src/ui/formats/IntakePanel.tsx', 'utf8')
    expect(panel).toContain('label: capitalize(keyWords(declaration, each))')
    expect(panel).not.toMatch(/label: key \}/)
    expect(panel).not.toMatch(/placeholder=\{column\.type === 'money' \? 'ILS'/)
    expect(panel).not.toMatch(/join\(' · '\)/)
    const files = readFileSync('src/ui/screens/ReadFiles.tsx', 'utf8')
    expect(files.match(/keysInWords\(/g)?.length).toBeGreaterThanOrEqual(4)
  })

  // *The mapper shows the raw cell* (D-531): mono, numbers right, mapped ink, unmapped ink-secondary.
  it('draws the intake grid’s cells as the raw cells they are', () => {
    const panel = readFileSync('src/ui/formats/IntakePanel.tsx', 'utf8')
    expect(panel).toMatch(/px-2 py-1 font-mono \$\{figures\[index\] === true \? 'text-end tabular-nums'/)
    expect(panel).toContain(`bound.has(index) ? 'text-ink' : 'text-ink-secondary'`)
    expect(panel).not.toContain('${FIELD} w-full min-w-max')
  })

  // *One primary action per screen*: a disabled Write is never filled, and says why.
  it('fills Write only when it is the next step, and says why it writes nothing', () => {
    const files = readFileSync('src/ui/screens/ReadFiles.tsx', 'utf8')
    expect(files).toContain(`variant={accepted.length > 0 && across.length === 0 && editing === undefined ? 'primary' : 'secondary'}`)
    expect(files).toContain(`variant={planWrites(plan) ? 'primary' : 'secondary'}`)
    expect(files).toContain('whyNothing(reviewed)')
    // One list of problems: the committed reading's is not drawn over the draft's.
    expect(files).toMatch(/\{plan !== undefined && editing === undefined && \(?\s*<PlanLines/)
  })

  // *The button is a split tile* and *An icon is an action*: no label dressed as a
  // button, no action hidden until hover, no empty state with a filled button.
  it('draws actions as the shared ones, seen at rest', () => {
    expect(readFileSync('src/ui/documents/DocumentTextInput.tsx', 'utf8')).toContain('<Button icon="open"')
    expect(readFileSync('src/ui/screens/Readers.tsx', 'utf8')).not.toMatch(/opacity-0/)
    expect(readFileSync('src/ui/screens/Readers.tsx', 'utf8')).not.toMatch(/variant="primary"/)
    // Its h1 is the Settings frame's since M64 U12 (D-624).
    expect(readFileSync('src/ui/screens/LocalModel.tsx', 'utf8')).toContain(`title={t('rail.localModel')}`)
  })

  // D-532: the window's drop reads onto the format on screen, and its overlay says so.
  it('routes a window drop by where it lands', () => {
    const app = readFileSync('src/App.tsx', 'utf8')
    expect(app).toContain('dropTarget(')
    expect(app).toContain('Drop to read onto <Bidi>')
    expect(app).not.toMatch(/rounded border-2 border-dashed/)
    expect(readFileSync('src/ui/screens/ReadFiles.tsx', 'utf8')).toContain('windowDrop.use()')
  })
})

describe('the rail, the palette and the way back, swept (M54 F5)', () => {
  const SWEPT = [
    'src/ui/Sidebar.tsx',
    'src/ui/RailFolder.tsx',
    'src/ui/CommandPalette.tsx',
    'src/ui/components/ThemeToggle.tsx',
    'src/ui/HistoryArrows.tsx',
  ]
  // As F3's and F4's: no type, tracking or leading in pixels, no spacing between
  // the steps, no control's radius (a dialog keeps its room's), no text or icon
  // in ink-tertiary but a placeholder's, and no inline pixel sizes.
  it.each(SWEPT)('%s sizes, spaces, squares and inks from the tokens', (path) => {
    const source = readFileSync(path, 'utf8')
    expect(source.match(/\btext-\[[0-9.]+px\]|\btracking-\[|\bleading-\[/g) ?? []).toEqual([])
    const between = /(?<![\w-])-?(?:m|p|[mp][xytblrse]|gap|gap-[xy]|space-[xy]|inset|inset-[xy]|top|left|right|bottom|h|min-h|w)-\[[0-9.]+px\]/g
    expect((source.match(between) ?? []).filter((each) => !/^w-\[(56|200)px\]$/.test(each))).toEqual([])
    expect(source.match(/\brounded(?:-(?:sm|md|full|\[[^\]]*\]))?(?![\w-])/g) ?? []).toEqual([])
    expect(source.match(/(?<![\w:-])text-ink-tertiary\b/g) ?? []).toEqual([])
    expect(source.match(/style=\{\{[^}]*\b(?:width|height|margin\w*|padding\w*):\s*\d/g) ?? []).toEqual([])
  })

  // *Exactly one aria-current=page, on the page that is lit*: the rail draws no
  // NavLink, which marks every active link, and marks the one it lights.
  it('marks one place in the rail as the page', () => {
    const sidebar = readFileSync('src/ui/Sidebar.tsx', 'utf8')
    expect(sidebar).not.toMatch(/<NavLink\b/)
    expect(sidebar).toContain(`aria-current={marked ? 'page' : undefined}`)
    expect(sidebar).toContain(`aria-current={child === litPage ? 'page' : undefined}`)
    expect(readFileSync('src/ui/RailFolder.tsx', 'utf8')).toContain(`aria-current={lit && current === undefined && !onSaved ? 'page' : undefined}`)
  })

  // *Keyboard first*, WCAG 2.5.8 and 4.1.2: a stable name beside aria-expanded
  // and aria-pressed, a count apart from its name, and 24px targets.
  it('names the rail’s controls stably, and gives them room', () => {
    const folder = readFileSync('src/ui/RailFolder.tsx', 'utf8')
    expect(folder).not.toMatch(/\$\{open \? 'Close' : 'Open'\} \$\{child\.label\}/)
    expect(folder).toContain("aria-label={t('chrome.rail.folder.entries', { label: child.label })}")
    expect(folder).toContain(`'aria-describedby': countId`)
    expect(folder).not.toMatch(/\bh-5 w-5\b|\bh-7 w-5\b/)
    const sidebar = readFileSync('src/ui/Sidebar.tsx', 'utf8')
    expect(sidebar).toContain("<span className=\"sr-only\">{t('chrome.rail.collapse')}</span>")
    expect(sidebar).not.toMatch(/collapsed \? 'Expand sidebar'/)
  })

  // *Square*, *No gradients, no shadows* and the APG radio group: one stop, the arrows move it.
  it('draws the theme control square, flat and moved by the arrows', () => {
    const toggle = readFileSync('src/ui/components/ThemeToggle.tsx', 'utf8')
    expect(toggle).not.toMatch(/shadow-/)
    expect(toggle).toContain('tabIndex={chosen ? 0 : -1}')
    expect(toggle).toContain('arrowStep(event.key)')
    expect(toggle).not.toMatch(/hover:bg-surface/)
  })

  // The ARIA combobox and listbox: the field owns the options, which are never
  // Tab stops; a heading names a group; Tab stays inside the modal dialog.
  it('keeps the palette’s keyboard in its field', () => {
    const palette = readFileSync('src/ui/CommandPalette.tsx', 'utf8')
    expect(palette).toContain('role="combobox"')
    expect(palette).toContain(`if (event.key === 'Tab') {`)
    expect(palette).toContain(`role="group" aria-labelledby=`)
    expect(palette).not.toMatch(/<button[^>]*\n?[^>]*role="option"/)
    expect(palette).not.toMatch(/<p className="px-4 pt-3 pb-1 text-label/)
  })

  // WCAG 2.4.2 and the way back: the title names the document, and Back is
  // offered only where the window counts an entry behind.
  it('titles the window and counts every entry it goes back over', () => {
    expect(readFileSync('src/ui/Sidebar.tsx', 'utf8')).toContain('useDocumentTitle(')
    const arrows = readFileSync('src/ui/HistoryArrows.tsx', 'utf8')
    expect(arrows).toContain('disabled={at === undefined || at === 0}')
    expect(arrows).toContain('window.history.replaceState(')
  })
})

describe('the document’s own screens, notices and dialogs, swept (M54 F6)', () => {
  const SWEPT = [
    'src/ui/screens/Mcp.tsx',
    'src/ui/screens/Packs.tsx',
    'src/ui/screens/Export.tsx',
    // M64 U12 (D-624): the Settings frame and the accounts page on it.
    'src/ui/screens/SettingsPage.tsx',
    'src/ui/screens/Accounts.tsx',
    'src/ui/screens/Overview.tsx',
    // M64 U10 (D-622): the rest of Wealth, as it was redesigned.
    'src/ui/screens/Funds.tsx',
    'src/ui/screens/Goals.tsx',
    'src/ui/screens/Debts.tsx',
    'src/ui/savings/Movements.tsx',
    'src/ui/wealth/rowMenu.tsx',
    // M64 F72 (D-645): closing a goal, its question at the button and its Undo.
    'src/ui/savings/GoalClose.tsx',
    // M64 F3 (D-629): Wealth's forms, in the side panel.
    'src/ui/components/PanelForm.tsx',
    'src/ui/funds/SnapshotEditor.tsx',
    'src/ui/funds/FundEditor.tsx',
    'src/ui/savings/GoalEditor.tsx',
    'src/ui/savings/DepositEditor.tsx',
    'src/ui/debts/DebtEditor.tsx',
    'src/ui/debts/PaymentEditor.tsx',
    'src/ui/screens/FundDetail.tsx',
    'src/ui/screens/GoalDetail.tsx',
    'src/ui/screens/DebtDetail.tsx',
    'src/ui/screens/FeeImpact.tsx',
    'src/ui/screens/DepositCheck.tsx',
    'src/ui/wealth/NetWorthOpened.tsx',
    'src/ui/wealth/parts.tsx',
    'src/ui/About.tsx',
    'src/ui/EarlierCopies.tsx',
    'src/ui/Notices.tsx',
    'src/ui/DocumentBar.tsx',
    'src/ui/guide/Guide.tsx',
    'src/ui/guide/GuideLine.tsx',
  ]
  // As F5's: no type, tracking or leading in pixels, no spacing between the
  // steps (a field's width is a measure, kept), no control's radius (a dialog
  // keeps its room's, a status dot is round), no text in ink-tertiary.
  it.each(SWEPT)('%s sizes, spaces, squares and inks from the tokens', (path) => {
    const source = readFileSync(path, 'utf8')
    expect(source.match(/\btext-\[[0-9.]+px\]|\btracking-\[|\bleading-\[/g) ?? []).toEqual([])
    const between = /(?<![\w-])-?(?:m|p|[mp][xytblrse]|gap|gap-[xy]|space-[xy]|inset|inset-[xy]|top|left|right|bottom|h|min-h|w)-\[[0-9.]+px\]/g
    expect((source.match(between) ?? []).filter((each) => !/^w-\[\d+px\]$/.test(each))).toEqual([])
    expect(source.match(/\brounded(?:-(?:sm|md|\[[^\]]*\]))?(?![\w-])/g) ?? []).toEqual([])
    expect(source.match(/(?<![\w:-])text-ink-tertiary\b/g) ?? []).toEqual([])
  })

  // One h1 a screen; a button named for what it does; colour for signal only.
  it('heads #/mcp, #/settings/packs and #/settings/export once, and names their buttons', () => {
    const mcp = readFileSync('src/ui/screens/Mcp.tsx', 'utf8')
    // The words are the catalogue's since M60 U5 (D-590).
    const english = readFileSync('src/i18n/en/settings.ts', 'utf8')
    // One h1, the Settings frame's, since M64 U12 (D-624).
    expect(mcp).toContain(`title={t('rail.assistants')}`)
    expect(mcp).toContain('<SettingsPage')
    expect(mcp).toContain(`copy={t('settings.assistants.copyCommand')}`)
    expect(english).toContain(`copyCommand: 'Copy the command'`)
    expect(mcp).not.toMatch(/'Copied' : 'Copy'\}/)
    expect(mcp).not.toContain('text-negative')
    expect(readFileSync('src/ui/mcp/connect.ts', 'utf8')).not.toMatch(/dist-plugin|SERVER_PLACEHOLDER/)
    const packs = readFileSync('src/ui/screens/Packs.tsx', 'utf8')
    expect(packs).toContain(`<SettingsPage title={t('rail.packs')}`)
    expect(packs).toContain("variant={primary ? 'primary' : 'secondary'}")
    expect(packs).toContain(`t('settings.packs.keepHere', { pack: packObject(pack, t) })`)
    expect(english).toContain(`keepHere: 'Keep {pack} here'`)
    expect(packs).not.toMatch(/rounded-lg|border-hairline-strong bg-elevated/)
    const exported = readFileSync('src/ui/screens/Export.tsx', 'utf8')
    expect(exported).not.toMatch(/Settings · Export|File ›/)
    expect(exported).toContain(`t('settings.export.saveAs')`)
    expect(english).toContain(`saveAs: 'Save as…'`)
  })

  // A modal traps Tab and gives focus back; one at a time; loading is Working.
  it('holds focus in About and Earlier copies, one at a time', () => {
    for (const path of ['src/ui/About.tsx', 'src/ui/EarlierCopies.tsx']) {
      const source = readFileSync(path, 'utf8')
      expect(source).toContain('useModalDialog(panel, close)')
      expect(source).toContain('openDialog.set(')
      expect(source).not.toContain('Looking…')
      expect(source).toContain('<Working size={20}')
    }
    const earlier = readFileSync('src/ui/EarlierCopies.tsx', 'utf8')
    expect(earlier).not.toMatch(/None yet\. One is taken/)
    expect(earlier).not.toMatch(/<span className="fc-label flex-1">\s*Earlier copies of/)
    expect(readFileSync('src/ui/About.tsx', 'utf8')).not.toMatch(/Could not open it: \{failure\}/)
  })

  // An error is an alert, work running is Working, a cause is a person's, and
  // unsaved work is never discarded by the exit that looks safe.
  it('says the notices plainly', () => {
    const notices = readFileSync('src/ui/Notices.tsx', 'utf8')
    expect(notices).toContain('<span role="alert" className="min-w-0">')
    expect(notices.match(/working: true/g)?.length).toBe(2)
    expect(notices).not.toMatch(/Could not check for updates\. \{notice\.reason\}/)
    // The words are the catalogue's since M60 U5 (D-590); the English is checked there.
    expect(notices).toContain("label: t('chrome.notices.actions.tryAgain')")
    expect(readFileSync('src/i18n/en/chrome.ts', 'utf8')).toContain("tryAgain: 'Try again'")
    expect(notices).not.toContain("'Answer them'")
    expect(notices).not.toMatch(/A copy from before <Bidi>\{kept\.what\}<\/Bidi> is among this document/)
    expect(notices).toContain("label: t('chrome.notices.actions.notNow'), onClick: () => recovery.set(undefined)")
    expect(readFileSync('src/i18n/en/chrome.ts', 'utf8')).toContain("notNow: 'Not now'")
    expect(readFileSync('src/App.tsx', 'utf8')).not.toContain('window.confirm(')
  })

  // The title bar is chrome: no primary, and nothing said only on hover.
  it('keeps the title bar secondary and its words true', () => {
    const bar = readFileSync('src/ui/DocumentBar.tsx', 'utf8')
    expect(bar).not.toContain('variant="primary"')
    expect(bar).not.toMatch(/Answer that above/)
    expect(bar).toContain('isMac()')
  })

  // WCAG 2.5.8: a guide step is a 24px target.
  it('gives each guide step a 24px target', () => {
    const tokens = readFileSync('src/ui/theme/tokens.css', 'utf8')
    const rule = /\.fc-guide-dots button \{([^}]*)\}/.exec(tokens)?.[1] ?? ''
    expect(rule).toMatch(/width: 24px/)
    expect(rule).toMatch(/height: 24px/)
  })
})

describe('the ledger screens a stranger meets, swept (M54 F13)', () => {
  const SWEPT = [
    'src/ui/screens/Home.tsx',
    'src/ui/home/HomePanel.tsx',
    'src/ui/home/parts.tsx',
    'src/ui/screens/NoLedger.tsx',
    'src/ui/screens/ReadStatements.tsx',
    'src/ui/import/MapperScreen.tsx',
    'src/ui/import/SheetGrid.tsx',
    'src/ui/import/PreviewStrip.tsx',
    'src/ui/import/StageBar.tsx',
  ]
  // As F6's: no type, tracking or leading in pixels, no spacing between the
  // steps (a column's width is a measure, kept), no control's radius, no text
  // in ink-tertiary.
  it.each(SWEPT)('%s sizes, spaces, squares and inks from the tokens', (path) => {
    const source = readFileSync(path, 'utf8')
    expect(source.match(/text-\[[0-9.]+px\]|tracking-\[|leading-\[|text-(?:xs|sm|base|lg|xl)/g) ?? []).toEqual([])
    const between = /(?<![\w-])-?(?:m|p|[mp][xytblrse]|gap|gap-[xy]|space-[xy]|inset|inset-[xy]|top|left|right|bottom|h|min-h|w)-\[[0-9.]+px\]/g
    expect((source.match(between) ?? []).filter((each) => !/^w-\[\d+px\]$/.test(each))).toEqual([])
    expect(source.match(/rounded(?:-(?:sm|md|lg|\[[^\]]*\]))?(?![\w-])/g) ?? []).toEqual([])
    expect(source.match(/(?<![\w:-])text-ink-tertiary/g) ?? []).toEqual([])
  })

  // Home is the report (M64 U5, D-616; it replaced D-531's All months, which
  // is the Year screen's): the sentence, then the one display figure, then what
  // is waiting below them; the months paged by the strip; every detail in the
  // side panel; and every figure ink, the kit's and nothing hand-drawn.
  it('answers first, keeps what waits below the answer, and opens detail beside the page', () => {
    const home = readFileSync('src/ui/screens/Home.tsx', 'utf8')
    expect(home.match(/size="display"/g)?.length).toBe(1)
    expect(home.indexOf("t('home.month.sentence'")).toBeGreaterThan(0)
    expect(home.indexOf("t('home.month.sentence'")).toBeLessThan(home.indexOf('size="display"'))
    expect(home.indexOf('{strip}', home.indexOf('size="display"'))).toBeGreaterThan(home.indexOf('size="display"'))
    expect(home).toContain('<MonthStrip')
    expect(home).toContain('<HomePanel')
    expect(home).not.toMatch(/function AllMonths\(|MonthChart|FLOW_TEXT|text-flow-(?:in|out|saved|tax)|<svg/)
    const panel = readFileSync('src/ui/home/HomePanel.tsx', 'utf8')
    expect(panel).toContain('<SidePanel')
    expect(panel).not.toMatch(/text-flow-(?:in|out|saved|tax)|<svg/)
  })

  // One name per thing: one Read files, one Add a paycheck, one Keep the ledger here.
  it('names reading, adding a paycheck and keeping the ledger once', () => {
    expect(readFileSync('src/ui/home/WaitingList.tsx', 'utf8')).not.toMatch(/Read…|^\s*Add (?:by hand|a paycheck)\s*$/m)
    // The words are the catalogue's since M60 U4 (D-589). Home adds no paycheck
    // since M64 U5 (D-616): Paychecks does, and Home names none.
    expect(readFileSync('src/i18n/en/home.ts', 'utf8').match(/: 'Add a paycheck',$/gm) ?? []).toEqual([])
    // The catalogue's words since M64 U12 (D-624): one button, said once, for both of its pages.
    const noLedger = readFileSync('src/ui/screens/NoLedger.tsx', 'utf8')
    expect(noLedger.match(/t\('chrome\.noLedger\.keep'\)/g)?.length).toBe(1)
    expect(readFileSync('src/i18n/en/chrome.ts', 'utf8')).toContain("keep: 'Keep the ledger here'")
    expect(noLedger).not.toMatch(/Keep a ledger/)
    expect(noLedger.match(/<h1 className="m-0 text-title/g)?.length).toBe(1)
    expect(readFileSync('src/App.tsx', 'utf8')).not.toContain('Drop statements, payslips and fund reports, any number')
  })

  // #/read: one sentence when empty, no counting, a Write filled only when it
  // writes, and a file with no reader waiting, not wrong.
  it('reads files with one primary, and no reader is not a problem', () => {
    const read = readFileSync('src/ui/screens/ReadStatements.tsx', 'utf8')
    expect(read).not.toMatch(/Working size=\{56\}|Reading \$\{String/)
    expect(read).toContain("variant={reading === 0 && toWrite.length > 0 ? 'primary' : 'secondary'}")
    expect(read).not.toMatch(/<Tone tone="negative">No reader yet/)
    expect(read).not.toContain('no reader knows these columns yet')
    // The waiting notice's Open Home is never filled (M64 F2, D-630): the screen under it keeps its one primary.
    expect(readFileSync('src/ui/Notices.tsx', 'utf8')).toMatch(/actions\.openHome'\), onClick: \(\) => navigate\('\/'\) \}/)
  })

  // The report on reading files (M64 U7, D-619): the answer first, in words;
  // the ticked files' Write in the list's own header row; a file's gap beside
  // the list, never a page; a removal undone where it was; a delete that has no
  // undo asking at its button, never in a bar at the foot; and the mapper's one
  // way back at its head.
  it('answers first, keeps Write in the list header, opens the gap beside the list', () => {
    const read = readFileSync('src/ui/screens/ReadStatements.tsx', 'utf8')
    expect(read.indexOf("t('reading.files.answer.")).toBeGreaterThan(0)
    expect(read.indexOf('text-lede')).toBeLessThan(read.indexOf('data-tour="write-files"'))
    expect(read).toMatch(/<GapPanel\s+id=\{panel\}\s+onClose=\{closePanel\}/)
    expect(read).toContain("t('reading.files.undo')")
    expect(read).not.toMatch(/navigate\(`\/read\/\$\{/)
    expect(readFileSync('src/ui/import/GapPanel.tsx', 'utf8')).toContain('<SidePanel')
    const slips = readFileSync('src/ui/paychecks/ReadSlips.tsx', 'utf8')
    expect(slips.indexOf("t('reading.slips.answer.")).toBeGreaterThan(0)
    expect(slips).toContain("t('reading.files.undo')")
    const readers = readFileSync('src/ui/screens/Readers.tsx', 'utf8')
    expect(readers).toContain('<ConfirmAtButton')
    expect(readers).not.toMatch(/function DeletePanel|border-t border-hairline bg-surface/)
    expect(readFileSync('src/ui/import/MapperScreen.tsx', 'utf8')).toContain("t('reading.mapper.back')")
    for (const bar of ['src/ui/import/ReadFilesBar.tsx', 'src/ui/paychecks/SlipBatchBar.tsx']) {
      expect(readFileSync(bar, 'utf8'), bar).not.toContain("'primary'")
    }
  })

  // The mapper (D-531): titled by its file, the role a small label, the raw
  // cells mono with unmapped ink-secondary, and a chip that is text and a dot.
  it('titles the mapper and draws its grid as the sheet’s own', () => {
    expect(readFileSync('src/ui/import/MapperScreen.tsx', 'utf8')).toContain('<Bidi className="min-w-0 truncate">{workbook.fileName}</Bidi>')
    const grid = readFileSync('src/ui/import/SheetGrid.tsx', 'utf8')
    expect(grid).toContain('className={`${ROLE} ${role === undefined ?')
    expect(grid).toContain("? 'text-ink-secondary'")
    expect(grid).toContain('text-label text-ink-secondary select-none')
    expect(readFileSync('src/ui/import/PreviewStrip.tsx', 'utf8')).toContain('<span className="fc-state ms-2 align-middle">')
  })
})
