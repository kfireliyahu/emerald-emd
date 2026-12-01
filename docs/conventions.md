---
type: conventions
project: Emerald
---

# Working conventions

Instructions for any Claude session working on Emerald. This file is the contract between
sessions. `CLAUDE.md` at the repo root points here.

## What this project is

**The database under the chat** ([product](./product.md) is the short version, and the sentence
said first, D-531): a local, file-based database that you and an AI model fill together, and that won't
let you be wrong quietly. Underneath, it is the domain layer between a
person, a model, and their own data. A person and a model work
something out — what a kind of thing is, which fields it has, what has to add up — and Emerald is
where that goes to stay true. TypeScript, React, SQLite in the browser via sql.js. No backend, no
accounts, no network call (D-308).

**The app is document-based.** The user opens a `.emd` file — a real SQLite database, stored as
SQLite bytes or as text and chosen per file (D-246) — works, and
saves it. See [the decision log](./09-decision-log.md) D-021 and D-115 before touching anything
storage-related.

Ships as an **unsigned desktop download** (D-115, D-124); the same `dist/` is also a static site.

**A personal-finance app is the first pack**, and it is most of `src/`. It is
[unparked by M59](./packs/ledger/README.md) (D-575) — take its work from M59's units — and **since M25 it is a pack in the
full sense**: declared formats and the code that writes them, kept per document, shown in the rail
when the open document keeps it (D-266, D-282). It is also the
on-ramp, the demo, and the whole evidence base.

## Before you start

1. Read this file and **`start_here`** on `docs/memory.emd` — where the build is: the open
   milestones, the units ready to take, the open questions, the latest decisions. **The
   `SessionStart` hook has already printed it** (M47 U1), and the `UserPromptSubmit` one prints a
   new inbox row in full the first time a session meets it and a one-line count after (M51 U6), so neither is a call and the inbox is never polled; call it only
   when it is missing — in a fresh worktree, where `dist-plugin/` is not built, the hook says so in
   one line and names the main checkout's document (M67 U5). Those two are the
   whole orientation, and there is no status file (D-434); [the index](./00-index.md) is the map if
   you need to find a note. **A review session asks for its milestone's open `review_entry` rows**
   (the `review-phase` skill).
2. **A red CI run is your first task** (M51 F6): `gh run list --workflow test.yml --branch main
   --limit 1`. If the last push to main failed, fixing it comes before the unit you came for.
3. Read the specific note for the thing you're touching, plus [04 Data Model](./04-data-model.md).
4. Do **not** read every note in the folder. Context is the scarce resource. There is no roadmap
   note: the plan is the `milestone` rows, in `position` order (D-438). Never read the decision log
   whole: the `decision` rows are its index (D-665), so ask them and grep the log for the entry.
5. If a decision is missing, ask the rows (`format_rows decision search:"…"`) before inventing one.

**The full record of earlier milestones is kept privately**; every decision is a `decision` row in
`docs/memory.emd` (`format_rows decision search:"…"`). **A closed milestone's unit briefs and reports, its settled review entries and findings, and applied inbox bodies are in `docs/memory-archive.emd`**, the same formats asked by the same ref (`format_rows unit match:{ref:"M54 U3"}` with its path), which `start_here` and the hooks never read (D-664).

**`docs/packs/ledger/` is the ledger's notes**, unparked by M59 (D-575). Read it when you are touching
finance code. Its notes describe a real, working, thirty-table application — they are accurate, and
they are not the plan.

**A code comment that cites `docs/fNN` or `docs/04-data-model.md` for a ledger table means
`docs/packs/ledger/`.** Those citations were written before the pack existed and were left alone
rather than rewritten across two hundred files; the note is here so nobody reads one as a missing
file.

**A code comment that cites `docs/conventions.md` for a rule** — *every import is idempotent*, *nothing is
auto-accepted*, *routing is hash-based* — **means the `rule` rows** (D-435): the lists moved out of
this note and the comments were left alone, for the same reason. **One that cites `docs/11` for a
rule means the `scope: ui` rows** (D-437). **One that cites `docs/05` means
[`packs/ledger/05`](./packs/ledger/05-domain-rules-and-calculations.md), and one that cites
`docs/07-roadmap.md` or `docs/review.md` means the `milestone` and `review_entry` rows** (D-438).

## The rules

**They are rows, not this note** (M40 U2, D-435). What were this
note's *Non-negotiable rules*, *Style*, *Things that will bite you* (the shell's with them) and *The
findings that outlive the milestone that found them* — and CLAUDE.md's *Rules that are easy to break
by accident*, which said half of them again — are rows of the project's own `rule` format in
`docs/memory.emd`, merged where two notes said one thing. Each carries its `why`, the decisions
behind it (`decided_by`) and the test that fails when it breaks (`enforced_by`). CLAUDE.md carries
the few marked `always`; ask for the rest:

```
format_rows rule match:{scope:engine, state:live} columns:[statement, why]   # engine app ui shell plugin practice product
format_rows rule match:{kind:law} columns:[statement, why]                    # law non_negotiable trap style
format_rows rule search:"<the thing>"
```

**The pack's traps are not rows here**: they are in [`packs/ledger/README.md`](./packs/ledger/README.md),
where every trap about statements, installments, payroll and fund reports went.

**A new rule is a row** (`record_format_rows rule`), never a bullet in a note. `npm run docs:check`
fails when a live rule's `enforced_by` names a file that is gone, warns when one rests on a
superseded decision, and fails when CLAUDE.md's block differs from the `always` rows
(`npm run docs:check -- --write` renders it).

## When you change things

- Schema change → update [04 Data Model](./04-data-model.md), add a migration entry, note it in
  [the decision log](./09-decision-log.md). **A declared format is not a schema change** — the
  reconciler makes the document's tables match its declarations on open, which is the whole point
  of there being no migration chain for them (D-214, D-216).
- Changed the development pack (`src/data/packs/development/`) → `npm run build:plugin`, then
  **`node scripts/mcp-call.mjs keep_packs '{"packs":["development"]}'`** keeps the change on
  `docs/memory.emd`, committed with it. The server a session talks to is usually the desktop app's
  build, which lags a change made this session; `mcp-call.mjs` is one tool call on the fresh
  `dist-plugin/` — any tool, `@args.json` for a long argument, `--document` for another file (M67 U5).
- New architectural decision → append it to the **Open milestones** section of
  [the decision log](./09-decision-log.md), with date, decision, rationale and alternatives
  rejected, and its `decision` row, which is its index line (D-665). Never edit past entries;
  supersede them. **Numbering continues** across the engine and the pack — the next decision is the
  next number whichever it belongs to.
- Closed a milestone (the maintainer's call) → **`node scripts/archive-decisions.mjs`** and
  **`npm run archive:history`** in the same commit. The second moves its units' briefs and reports, its
  settled review entries and done findings, and every applied inbox row's body, into
  `docs/memory-archive.emd` (D-664). The first moves the milestone's log entries out of the log into the private record and repoints
  every link to them. `docs:check` fails while a closed milestone has an entry left in the log —
  thirteen closures went by without the move before it did (M43 U5).
- New term, or a name changed → a `term` row in `docs/memory.emd` (`record_format_rows term`,
  D-436); there is no glossary note. `format_rows term search:"<word>"`
  before naming anything, so a thing gets one name.
- Finished a unit → **its `unit` row is the record** (D-286): `state: built`, `landed`, `decision`,
  and its `files` corrected to what was actually touched — with its decision rows and review entries,
  **one `land_units` call** (M47 U3). Taking one is `claim_units`. A fact is written once, in the row, and the decision
  log keeps the argument.
- Planned a unit → its **`files`** column names the files a session should open first, so the
  next one starts there rather than rediscovering them with grep (D-286), and its **`paths`** the
  same files one per line, which `dispatch_plan` compares to say which units can run at once (D-486). Units a session writes are
  listed in its closing message, one line each with the question it is least sure of: **the maintainer
  sees a unit before any session builds it.**
- **Testing → the tests related to the change; CI runs the rest** (M51 F6, D-515). While building
  and before the commit: `npx vitest related <changed files> --run` and `npm run typecheck`, and
  before the commit `npx vitest run src/privacy.test.ts` too — it reads what is tracked, so no change
  is ever "related" to it, and its denylist is on the maintainer's machine. `related` follows imports,
  so a test that *reads* a changed file — a skill, a script it runs, a pack's `views.md` — is named by
  its path (a skill: `npx vitest run hosts/claude`, which holds the plugin's version check). **The full suite locally
  only when the change is broad**: the engine core in `src/domain/`, a dependency, `vite.config.ts` or
  the test setup in `src/testing/` — `related` reaches half the suite from there anyway.
  `.github/workflows/test.yml` runs typecheck and the whole suite on every push to main, and the demo
  deploys only after it passes. A brief never asks for repeat full runs. Measured 2026-10-22 on the
  maintainer's 8 cores: the suite ~115 s, typecheck ~24 s, `related` for a plugin or UI change ~22 s;
  since M67 U6 the typecheck is incremental (D-704): ~32 s cold, ~6 s once it has run.
- **`npm run check:tours` → only when the unit touches what a tour drives or shows**: `src/ui/`,
  `src/demo/`, the tours' data, or the words on a screen a tour passes through. A unit in
  `electron/`, `src/plugin/`, `hosts/`, `scripts/` or the docs alone skips it and says so; it rebuilds
  the demo and plays nine runs, about four minutes, and no CI job runs it (it needs a display), so
  skipping it where nothing it watches changed costs nothing (2026-10-18).
- Finished every unit of a milestone → say so, and **stop**. Closing it is the review phase, and
  the review phase is the maintainer's.
- Handing a finding to another project → a row in **its** inbox, written once with `state: new`,
  with `about` naming the row it concerns (`../shop/shop.emd S1 U5`, D-461), and only what it lacks: read its `start_here` and latest decisions first (the inbox format's notes
  have the rest, and a document older than the pack gets the inbox by `keep_packs`).
- **Before you commit → the closing pass below.**

## The closing pass

At a commit seam, not as a separate sweep. Three things and one command, and none of them asks you
to read `docs/` in order to audit it — the pass is scoped to what you touched.

1. **Write the rows, and nowhere else.** The unit's row goes `built` with `landed`, `decision` and
   its `files` corrected; each new decision gets its row beside its log entry. The `milestone`
   row changes only when a *milestone* does (D-286). There is no status file to
   update — `start_here` reads the rows (D-434).
2. **Grep for what you just made false.** First one search over `docs/` for the claim you changed. This
   is the only item no script can do for you and it is the one that keeps costing sessions: *"the
   installer has never been run"*, *"next is the desktop shell"*, *"M9 has one unit left"* each
   outlived the commit that falsified them. A superseded claim in a note is worse than no note,
   because it is read as current. **Then the files each decision you wrote names in `affects`**
   (D-570): grep each for the claim it made false, fix it when it is yours to edit, and name in the
   report any you could not read or fix — that is where a grep of `docs/` never looks.
3. **End the closing message with what's next** (D-258): the next unit, what is the maintainer's to do
   or decide first, and a request to try something only when it really matters. **If the host offers a
   next-step box, end with it** (D-490): the recap is what landed and what is not verified, a
   decision of the maintainer's is the question, and the first button is *Start <next ready unit>*, sending its
   ref and the instruction to claim it; where there is no box, the message stays prose.

**A change to what the server says** — `src/plugin/instructions.ts` or a tool's description — runs
`npm run build:plugin` and `npm run check:cold` (`scripts/ask-cold.mjs`) before the commit, and the
session reads the answers (M42 F7): a stranger's model found D-506's and D-507's framing before this
project did. **It is also the check before a release** — a version cut for npm, the plugin or the
desktop app — whatever the release changed (M67 U5).

```
npm run docs:check
```

covers the mechanical half. **Errors fail; budgets only warn** — over a budget means condense
something before adding more, never delete something that belongs.

## Showing the maintainer — and why this is no longer a phase

**The finding stands: four times a real document destroyed a green test suite** and each time
rewrote a rule the code is still built on — the payslip (D-142), the pension report (D-152), the
broker statement that found seven units inside a finished milestone (D-194), and a vault of
notes kept by hand, which turned out to be this engine implemented by hand (D-210). Tests say the code does what the
session believed; they have never once said the feature was right.

**What failed was the deferral, not the finding** ([D-238](./09-decision-log.md)). A queue read a
fortnight later by a session that built none of it does not get read: thirty entries, and M19's
still unspent when M20 piled thirteen more on top.

So, from 2026-09-20:

- **The closing message ends with what's next** (D-258), not a test
  script: the next unit and why, anything that is the maintainer's to do or decide first, and whether the
  next session can simply start. **It asks the maintainer to try something only when it really
  matters** — when the unit's rightness rests on something only the maintainer can judge or only a
  real document shows (a working `.emd`, a change the maintainer will see and might not want) — and
  then in a line or two.
- **The old queue is retired** (D-438). What was still live in
  it is `review_entry` rows, because the missing column was always `state`; nothing new is written
  to it.
- **A milestone is still closed by the maintainer and never by a session.** That part was right.

## Definition of done

- Domain logic has Vitest unit tests, including the edge cases the note lists.
- Anything that reads a document has a fixture-based test with a real (anonymized) file.
- The screen handles empty, loading, error, and "no data yet" states.
- Nothing crashes on an empty database.
- **It still works with the network off**, which the shell enforces rather than hopes for.
- Keyboard navigation works on any screen with a table — `useRowCursor` is the movement.
- `npm run docs:check` is clean and the closing pass is done.
- **The closing message says what's next** (D-258).

## Related

[00 Index](./00-index.md) · [engine](./engine.md) · [the decision log](./09-decision-log.md)
