---
type: log
project: Emerald
---

# Decision log — the core

Append-only. Never edit a past entry; supersede it with a new one that references it.
Format: date · decision · rationale · alternatives rejected · consequences.

**How this file is organised.** Every decision is a `decision` row in `docs/memory.emd`, and
the rows are the index (D-665): `format_rows decision search:"…"` finds one, and
`format_rows decision order:date descending:true columns:[ref, date, title, milestone]` lists them.
This file holds the entries of the milestones still open, written out in full. A closed
milestone's entries leave it, and its `decision` rows are the record; the long-form entries of
earlier milestones are kept privately and are not in the repository (D-495).

**The ledger pack's first decisions are indexed separately**, in
[`packs/ledger/decisions.md`](./packs/ledger/decisions.md): D-001 to D-059 have no rows, so that
index is the only list of them.

**Writing a new decision:** its row (`record_format_rows decision`, or `land_units`) and its entry
in the *Open milestones* section below; `npm run docs:check` fails while an entry has no row. When
a milestone closes, `node scripts/archive-decisions.mjs` moves its entries out of this file in the
same commit, and every Markdown link to them becomes its text; `npm run docs:check` fails until it
has. **Numbering continues** across the engine and the pack — the next decision is the next number,
whichever half it belongs to.

---

## Open milestones

The entries of the milestones that are not closed, in number order — whichever milestone each is
(its `decision` row says). A closed milestone's entries leave this file, and its `decision` rows
are the record. M19's, M20's and those of the eleven
milestones closed after M27 (with D-307, M27's own) left together on 2026-10-08 (M43 U5),
thirteen closures late: the step was remembered by hand and was not.
**Now `npm run docs:check` fails while a closed milestone has an entry here**, and
`node scripts/archive-decisions.mjs` is the fix — it moves the entries and rewrites every link to
them.

## D-560 · 2026-11-09 · A hosted MCP endpoint that keeps no document: the person's Google Drive holds one `.emd`, made by default where Emerald may see it (`drive.file`); each call reads it, runs the tool and writes it back, and a write to a file changed since it was read is refused and says so; every tool is offered, the ledger's too, with a warning; serverless on Google Cloud, in the project that holds the Drive sign-in; the code lives in this repository <a id="d-560"></a>

**Context.** Today Emerald reaches a conversation only where the host starts a local server: the
desktop app, Claude Code, local Cowork. A chat on the web or on a phone adds only a remote server
by its address, and cloud Cowork starts no plugin server at all (D-508). *The database under the
chat* (D-531) holds only where the chat is. Asked how a hosted Emerald could keep the local-first
promise, the maintainer chose (2026-11-09) the person's own cloud storage over a store of ours.

**Decision.**

- **The endpoint keeps nothing.** The document is a file in the person's Google Drive; a call
  downloads it, runs the same tool the local server runs, and uploads it when the tool wrote. There
  is no user table and no stored document; the token the host holds can be Google's own, encrypted.
- **One document, made by default** on first use. Emerald asks for `drive.file`, so it sees only
  the files it made or the person opened with it, never the rest of their Drive.
- **A changed file refuses the write and says so** — the upload is conditional on the revision it
  read; nothing merges and nothing retries.
- **Every tool is offered, the ledger pack's too.** What goes in is the person's choice; they are
  warned that the document now lives in their Drive and passes through the endpoint.
- **Serverless on Google Cloud** (Cloud Run functions, Firebase's included), in the same Google
  Cloud project as the Drive sign-in's OAuth client — the cheapest that fits, and the platform the
  maintainer knows.
- **The code lives in this repository** (the driver's recommendation, asked): it is the engine and
  the plugin's tool layer behind another transport, so it shares their tests, the parity rule and
  the AGPL. It is its own build, beside `build:plugin`.

**Rejected.** *A store of ours behind accounts* — data custody, backups and breach risk for a sole
maintainer, and the file stops being the person's. *A stateless endpoint the file travels to and
from on every call* — in a chat the model is the only carrier, `docs/memory.emd` is 2.2 MB, and it
puts the whole document through the conversation, the opposite of asking for rows. *A secret-address
store* — a leaked address is a leaked document. *Emerald as a skill in the chat's sandbox* — no
document survives the conversation.

**Consequences.** The same file syncs to the person's computer through Drive's own client, so the
desktop app and a phone chat work in one document with no sync of ours; two writers at once meet
the refused write above. The offline rule (D-124) stays the app's and the local server's: this is a
separate build, and the plugin's no-network test does not cover it. `PRIVACY.md` gains the
endpoint before Google's app review, which asks for a privacy policy and a homepage on the domain.
Tools that take `path` take a document named in the person's Drive instead.

## D-561 · 2026-11-09 · The hosted endpoint launches free, with a cap and a kill criterion written before it ships; a paid plan, if one comes, is for the hosted endpoint alone, and the app and the local server stay free and offline (D-124 holds) <a id="d-561"></a>

**Context.** The *Monetization* question (opened by D-238) rejected a hosted model because it
reintroduces a backend and data custody. D-560's endpoint keeps no document, so the objection does
not reach it. The maintainer pointed at a personal-sync subscription as the shape.

**Decision.** The endpoint ships free, capped, with its kill criterion written down before launch,
as M33 U9 does for a listing. If people use it, a paid plan for the endpoint follows — a reach
people pay for (the web chat, a phone, other assistants), and later shared documents for a team.
The desktop app and the local MCP server stay free and make no network call; D-124 is unchanged.

**Rejected.** Billing at launch — payments, VAT and support before anyone has shown they want it.
Per-call pricing — a price on every question works against asking instead of reading.

**Consequences.** The cap and the kill criterion are the maintainer's numbers to set before the
endpoint ships (D-562 sets them). Selling it later wants a merchant-of-record payment service for VAT.

## D-562 · 2026-11-09 · The Google Drive connector's settings: 200 calls a day and 5 MB per person; stopped if fewer than 5 people use it on two different days within 30 days of going public; at `mcp.getemerald.dev`; one document, `Emerald/Emerald.emd`, stored as text and starting empty; Firestore keeps five fields per Google account and nothing else; invited testers first, the clock starting at public; tools that need a file other than the document are left out; Drive's version history is the earlier copies; getemerald.dev lists it as a feature <a id="d-562"></a>

**Context.** D-560 and D-561 left M57's numbers and edges to the maintainer, listed before any brief
(the rule on planning a milestone). He answered them on 2026-11-09, and named the feature: the
**Google Drive connector**, a feature beside the app and the local plugin.

**Decision.**

- **Cap:** 200 calls a day and a 5 MB document per person; a call over it is refused, saying when
  it resets.
- **Kill criterion:** the connector is stopped if fewer than 5 people use it on two different days
  within 30 days of going public. It counts use, not curiosity.
- **Address:** `mcp.getemerald.dev`, a subdomain mapped to Google Cloud; the site stays where it is.
- **The document:** a folder `Emerald` holding `Emerald.emd`, stored as text so Drive previews it,
  starting empty with packs added when asked.
- **What is kept:** in Firestore, per Google account, a one-way hash of the account id, today's
  date, calls today, the first day used and whether it was used on a later day. Never a call, its
  arguments, a tool name, a file name or anything from the document.
- **Before Google's review:** testing mode, up to 100 accounts the maintainer invites; the 30 days
  start when it goes public.
- **Tools that need another file** — a statement, a folder of notes, another `.emd`,
  `store_document_as`, `keep_copy`, `create_document` — are not offered: the connector works on the
  one document. This narrows D-560's *every tool*, which was about the packs, not about files.
- **Earlier copies:** Drive's own version history; the connector adds none.
- **How people hear of it:** getemerald.dev lists the Google Drive connector with its address. The
  plugin does not change.

**Rejected.** A higher cap or none (a runaway loop costs the free tier); a sign-in count as the kill
criterion (curiosity, not use); `getemerald.dev/mcp` (the whole site would move to Google Cloud);
storing the document as bytes (Drive could not preview it); counting from request logs (a per-day
cap read from logs is slow and loose); taking a file's text in the call (more to build first).

**Consequences.** PRIVACY.md lists the five fields word for word, and how to have them deleted is
asked when M57 U5 is taken. The connector's instructions and tool list differ from the local
server's, and a test holds the line between them (M57 U2).

## D-596 · 2026-11-17 · A form's field is sized by dragging its edge, and the width is the form's own: kept in the input view's address as `width:<column>=<px>`, the same on a dashboard's block and on the form's page, set in a conversation with `arrange_views` `widths`, and never the format's table widths <a id="d-596"></a>

**Context.** The maintainer, on his own dashboard (2026-11-17): he wanted a field of an input
view's block wider or narrower and could not. A form drew every field at a fixed size by its type —
on the block 160 or 240 pixels, on the page 176 or 288 — while a table's columns, on the format's
table and on a dashboard's saved table alike, have been dragged since M55 F1 (D-558).

**Decision.** (Later U-input-widths. Whose width it is, the maintainer's choice, asked in plain
words; the rest the session's.)

1. **The form's own width** (his pick, over *the same width as the table*): a field's width belongs
   to the input view and is the same pixels wherever the view is drawn — its dashboard block and its
   own page. The format's table widths (`format_column_view`, D-289, D-558) are untouched either way.
2. **Kept in the view's address**, `?columns:charge=merchant,amount&width:merchant=320`, beside the
   fields and defaults it already holds (D-536): no migration, a text document's `views.md` part
   carries it unchanged, and a rename or delete takes it along. Whole pixels inside the table's own
   bounds (`boundedWidth`, 48 to 1200), and only for a field it asks — one no longer asked loses its
   width when the view is next written. Absent is the type's size, as before.
3. **On screen, the table's handle**: `ResizeHandle` on each field's trailing edge, on the block and
   the page — drag, arrows by 16, double-click or Delete back to the type's. A one-column block
   stacks its fields to fill it, and draws no handle. A width dragged never clears what is typed.
4. **In a conversation**, `arrange_views view:saved kind:input` takes `widths: {column: px | null}`;
   a width for a field not asked is refused, and `widths` on a shown view goes with an input view.

**Rejected.** One width per column shared with the table (his call: a form and a table want
different widths); a width per dashboard block (one form on two dashboards is rare, and the page
would not show it); a new table for widths (a migration and a document change for what one address
key holds).

**Consequences.** `InputShape` carries `widths`; `addressView` reads `width:` keys and
`canonicalAddress` keeps them, so a shown view's address would keep one too, unread.

## D-597 · 2026-11-18 · A row's action is carried by the conversation that wrote the row, through the connectors that conversation already has; a row typed in the app waits, pending in the document, for the next conversation; Emerald holds no login of another service and starts no session of its own <a id="d-597"></a>

**Context.** M62 (planned the same day): a format declares an action, a call to a tool on another
MCP server with its inputs filled from the row, and the result kept back in the row. Who makes the
call was M62 #1. Four carriers were weighed in conversation with the maintainer: Emerald as an MCP
client signing in to each server itself; a fresh session started per row; a scheduled sweep; and the
conversation already open. Checked the same day: claude.ai connectors load only inside Claude
sessions on the person's own account, and their sign-ins are not lent to another app; one large
provider's official calendar MCP server accepts only sign-in clients registered with that provider
as agentic, so a direct call means setup per provider; and the Agent SDK's overview says that, unless previously approved,
Anthropic does not allow third-party developers to offer claude.ai login or rate limits in their
products. One real working environment, asked the same question, found almost every sign-in held
inside the assistant and preferred to carry actions itself.

**Decision.** (M62 #1 and #5, the maintainer's choice.)

1. **The conversation that writes the row carries its action.** A write that makes an action due
   answers with it: the tool, and the inputs Emerald filled from the row. The conversation calls
   the tool through its own connector, unchanged, and reports the result back. The model chooses no
   value (D-132); it delivers what the document filled.
2. **A row typed in the app waits.** Its entry stays pending in the document, and the next
   conversation that opens the document is told what is waiting and carries it. Nothing is lost
   and nothing runs in the background.
3. **Emerald holds no other service's sign-in and starts no session.** No code specific to a
   provider, no API key for the person to make, and nothing run on a person's subscription without
   Anthropic's approval. Asking for that approval is a later choice, if app-typed rows waiting for a
   chat proves too slow.

**Rejected.** Emerald signing in to each server itself (generic code, but every provider needs its
own registration and review, which is the specific-code-per-service the maintainer does not want);
a session per row (tokens on every row, and the sign-in it needs is the one the Agent SDK note
rules out without approval); a scheduled sweep (the same sign-in, and not smooth).

**Consequences.** The queue is still written with the row, as the record and the retry for rows
nobody carried yet; it is plumbing the person never manages. M62 #4 (where waiting and failed
actions show) now includes the line a conversation opens with. M62 #7 keeps one door open: a
server that runs on the person's own machine needs no sign-in, so Emerald could call it itself.

## D-598 · 2026-11-18 · A conversation asks once for everything waiting — these rows were added, act on them? — and deleting a row, or moving it to another state, leaves what its action made elsewhere alone <a id="d-598"></a>

**Context.** M62 #2 asked whether every action asks before it does anything outside the document,
and whether one yes covers several; M62 #3 asked what happens to what an action made (an event, a
ticket) when its row is deleted or moves to a state like dropped. Both the maintainer's, answered
the same day as D-597.

**Decision.** (The maintainer's words: "ask in bulk, x was added, should we act on it"; and for
deletes, "nothing".)

1. **One question for everything waiting.** When a write makes actions due, or a conversation
   opens to actions waiting, the conversation asks once, naming them — *Shakshuka, Lentil soup and
   Salad were added: put them on the calendar?* — and one yes carries them all. A no leaves them
   waiting; it does not drop them.
2. **A delete does nothing elsewhere.** Deleting a row, or moving it to any state, leaves what its
   action made where it is. No undo, and no on-delete trigger in the declaration.

**Rejected.** A question per row (the bulk is the point: a week of meals is one decision); actions
declared to go without asking (one question is cheap, and nothing leaves the document unseen);
undoing on delete, or a per-action choice (more to declare, and an event removed by accident is
worse than one left behind).

**Consequences.** M62 U1, the spike, asks in bulk and never touches the calendar on a delete;
its document and calendar were the maintainer's picks too (a new meals document of his own, a
calendar of its own).
Replacing on change (a tool with no update) is unaffected: a changed row is not a deleted one.

## D-599 · 2026-11-18 · What an action has due is worked out from the rows against what was last sent, not queued when a row is written <a id="d-599"></a>

**Context.** D-597 lets a row typed in the app wait for the next conversation, but the app knows
nothing of actions: no write path records that a row now needs one. M62 U1, the spike, had to find
an app-typed and an app-changed row at the next `start_here`.

**Decision.** Due is worked out whenever the document is read for it. A row whose kept column is
empty and that nothing was sent for is due to be made; a row whose source columns (the ones its
inputs read) differ from the version last sent is due to be changed. What was sent is kept per row:
the tool, the inputs, the row version, and what came back or the error. So no write path needs a
hook, the app's included, and a deleted row has nothing due (D-598). Source columns are compared,
never filled inputs: a conversion such as the next date moves every day.

**Rejected.** A queue written beside each row write (every write path, the app's too, would need
it, and a row changed twice would queue twice); comparing the filled inputs (they move with the
clock).

**Consequences.** Found in M62 U1, where both rows were found by the next `start_here`. Landed
from the spike's inbox row by M67 U1; the spike's branch is deleted and its report on the unit row
is the record.

## D-600 · 2026-11-18 · A change goes as an update only when the update tool takes every column that changed; otherwise it is a replace, asked in the same one question <a id="d-600"></a>

**Context.** A row can change in a column the target's update tool cannot carry — a calendar
event's repeat days, which `update_event` does not take. In M62 U1 a change of days went as a time
change, and the row and the calendar then disagreed with nothing left to notice it.

**Decision.** The declaration's update names the inputs it carries. A change only to columns those
inputs read is an update. A change to any other source column is a replace — make the new one,
remove the old one, which D-598 allows a changed row — named with its reason in the same one
question. An update is never reported done while part of the change was dropped.

**Rejected.** Sending the update and dropping what it cannot carry (what M62 U1 did, silently
wrong); refusing the change (the person meant it).

**Consequences.** An action's declaration says what its update carries. Landed from the spike's
inbox row by M67 U1.

## D-601 · 2026-11-23 · A format's rows go out as JSON: a subcommand of the server, a tool that writes only inside the document's folder, and saved exports as rows; money as exact text beside its currency, the same bytes every time <a id="d-601"></a>

**Context.** D-285 named an export as the way out of a document, and none was built. A project
that keeps its data in a `.emd` needed the rows as JSON for its build and a stale-data check, and
the only way out without a model was its own script reading the SQLite tables, which would not
have read a document stored as text. Its list, in order of value: a headless command, the same
filters as `format_rows`, plain values, child rows folded in, the same bytes every time, a
`--check`, saved exports in the document, and the same as a tool.

**Decision.** The maintainer's picks:

1. **Money and quantity as exact text**, `"12.90"`, beside their own `<column>_currency` and
   `<column>_unit` keys: the shape `record_format_rows` takes, so an export reads back in.
2. **Saved exports are rows** of a format the document declares, seen and edited in the app like
   any table, and written from the command line, a conversation and an app button.
3. **The tool writes only inside the document's folder** and the folders under it; the command
   line writes wherever it is told.
4. **M63 goes before M62.**

The planning session's picks, not yet the maintainer's: `export` is a subcommand of the one server
file beside `init` and `watch`; a file is a JSON array of objects with keys in declaration order,
empty columns left out, two-space indent, LF and a trailing newline, rows in the asked order with
ties broken by the label column and then the id; no ids unless asked; a link is its row's label;
`links` and `enums` are arrays in stored order; a percent is a fraction written from its digits,
never through a float; `--check` writes nothing and exits 1 when a file differs or is missing; a
saved export's file outside the document's folder is refused, so a document someone sends cannot
make the command write elsewhere; the app's button is on Settings › Export, desktop shell only.

**Rejected.** A number for money (D-003); minor units (a reader has to know to divide); a tool that
writes anywhere; saved exports kept in each format's declaration.

**Consequences.** M63's four units: one format to a file (U1), child rows folded in (U2), saved
exports as a pack's rows (U3), the app's button (U4).

## D-602 · 2026-11-23 · The export tool is marked a write: it reads the document and never writes it, so parity counts it a read, but it writes a file, so `readOnlyHint` is false, not destructive, idempotent <a id="d-602"></a>

**Context.** M63 U1's brief called `export_format_rows` read-only, since it only reads the document
and gives the engine no write (D-227). But `readOnlyHint` is what a client shows a person before it
approves a call, and `annotations.test.ts` defines it as *the call never writes*; this one puts a file
on disk, and overwrites one already there.

**Decision.** Its hints say it writes: `readOnlyHint: false`, `destructiveHint: false` (it replaces
only the bytes of the export it is asked for, inside the document's folder — D-601), `idempotentHint:
true` (the same call twice leaves the same file, and the second writes nothing). The catalog says
*writes*. Parity is untouched: it reaches no engine write, so no capability row is owed.

**Rejected.** `readOnlyHint: true` — a client could run it unasked and a file would appear; a
destructive mark — it can only replace a file in the document's own folder with rows of that
document, which a person asked for by name.

**Consequences.** `server.test.ts`'s list of reads leaves it out; the engine-only definitions budget
is 60k.

## D-603 · 2026-11-23 · A nest is one string a person types — `keyword.card as=keywords order=position` — the same on the command line, in the tool and in a saved export's cell; its link back is read off the graph, refused when there are two, and left out of each child <a id="d-603"></a>

**Context.** M63 U2 folds a child format's rows into each exported row. The command line needs a way
to give a nest's key, order and columns, and U3 keeps saved exports as rows whose nests column holds
one nest per line — so whatever the command line takes has to be something a person types in one cell.

**Decision.** One string per nest: the child format, or `child.link` to say which link, then any of
`as=<key>`, `order=<column>`, `descending` and `columns=a,b`, separated by spaces (`parseNest` in
`src/plugin/exportCommand.ts`). `--nest` takes it, repeatable; the tool's `nest` takes an array of
`{format, as, order, descending, columns}` objects or of the same strings. The link back is
`linksBack` over `connections.ts`' `edgesOf`, so a `links` column counts and a dangling one does not;
two links to the parent's format are refused naming both as `child.link`. The link back is left out of
each child, and naming it in `columns` is refused. Children take the parent's `--ids`; an `as` the
parent's objects already have is refused; a row with none has `[]`. One level: `nest=`, a `nest` key or
`a.b.c` is refused with a sentence.

**Rejected.** Separate `--nest-as`, `--nest-order`, `--nest-columns` flags — they pair by position
with the `--nest` before them, and a saved export's cell could not hold them; JSON in the flag — not
something a person types; a child filter (`match`) — not asked for, and a second export with its own
match does it.

**Consequences.** U3's nests column is these strings, one per line, read by `parseNest`. The line an
export prints says `2 rows of card, with 3 rows of keyword folded in`.

## D-604 · 2026-11-23 · Saved exports are the exports pack's one format, `export`, named by its unique `file`; a refused row is reported and the others still written, the run exiting 2, and a document with none exits 2 naming the pack <a id="d-604"></a>

**Context.** D-601 made saved exports rows of a format the document declares, written from the
command line, a conversation and the app. M63 U3 builds the pack and `export <document.emd>` without
`--format`; what the format is called, what a row holds and what a run says when some rows fail were
the building session's to pick.

**Decision.** A third pack, `exports` (`src/data/packs/exports/`), of one format, `export`: `file`
(required, unique, its label), `format`, `columns`, `order`, `descending` (yes/no), `match`, `nests`,
`note`. `columns`, `match` and `nests` hold one entry per line; a `match` line is `column: value`, two
lines on one column are either, an empty value matches an empty cell; a `nests` line is D-603's string.
A document keeps the pack when it declares `export` in a shape that does not clash with it, so a
person's own `export` is never read as saved exports. Keeping a pack of declared formats is one
function now, `installDeclared` (`src/data/packs/declared.ts`), which the development pack calls too.
The rows are read into asks in `src/data/packs/exports/saved.ts`, which imports no Node, and
`ExportAsk`, `NestAsk` and `parseNest` move from `src/plugin/exportCommand.ts` to
`src/domain/format/export.ts`, so the app's button (U4) reads a saved export the way the command line
does. A run writes, or checks, every row by file: a file outside the document's folder, a format or
column the document has not got, or a `match` or `nests` line that cannot be read is reported on
stderr naming its file, the others carry on, and the run exits 2; else `--check` exits 1 when any file
is stale or missing; else 0. A document with no saved exports — no `export` format, or no rows — is
told so in a sentence naming the pack, and exits 2, so a build asking for its exports never passes on
nothing. The flags of one export (`--to`, `--match` and the rest) without `--format` are refused.

**Rejected.** A direction enum for the order (`descending` mirrors the flag and the tool); a `search`,
`link` or `ids` column — not asked for, and a column added later is one more optional column the pack
completes; exit 0 when a document has none — a CI `--check` would pass while checking nothing;
skipping a row whose format is gone — D-601 says reported, never skipped.

**Consequences.** `keep_packs` and `create_document` take `exports`, and the Packs screen shows a third
pack. U4 lists `savedExports(db)` on Settings › Export and writes them.

## D-605 · 2026-11-23 · The desktop app writes a document's saved exports from Settings › Export: the page works the bytes out with the command line's own code, moved out of the plugin; the main process holds each file to the open document's folder and compares it on disk without handing its bytes to the page; and Export is offered to a document keeping the ledger or the exports pack <a id="d-605"></a>

**Context.** D-601 put the app's button on Settings › Export, desktop shell only, and M63 U4 builds
it. Three things were the building session's to pick: where the code that turns a saved row into
bytes lives once the renderer needs it, what crosses the bridge, and how a document that keeps saved
exports but no ledger reaches a screen the rail offered only to the ledger.

**Decision.**

- **One piece of code works an export out, in `src/data/export/formatExport.ts`** — `exportRows`,
  `savedExportTexts`, and `format_rows`' `chosenColumns` and filter refusal with them — moved out of
  `src/plugin/exportCommand.ts` and `tools/formats.ts`, never copied. It takes a database and an
  `ExportContext` (the day, and the plugin's own `resolve`, whose refusals tell a model what to
  call); the plugin keeps what needs Node. `ToolInputError` moved to `src/core/inputError.ts`, which
  that code throws from the renderer too; `tools/tool.ts` re-exports it.
- **The bridge carries bytes one way.** `exports.check(path, files)` and `exports.write(path, files)`
  send each file as the row names it with the text the page worked out; the main process
  (`electron/exportFiles.ts`) answers with a word per file — current, differs, missing, written,
  refused — and never hands a file's contents to the page.
- **Held in the main process**: the path must be granted and be the document this window watches,
  and every file goes through `inDocumentFolder`, the plugin's `withinFolder` moved into `bridge.ts`
  with Node's `path` handed in (as `writeAtomically` takes its disk), so the command line, the tool
  and the shell hold a file to one rule and the shell still reaches into `src/` only for its words
  (D-588).
- **Export stays the engine's place and is offered to a document keeping either pack** (`anyOf` on
  its rail entry): no ledger guard in front of it, the months' and transactions' CSV drawn only where
  a ledger is kept, the saved exports only in the shell. A document with changes not saved yet is
  exported from what is open and the section says so; one never saved says to save it first.

**Rejected.** A bridge call that reads a file into the page (it would learn what else is on disk); a
second copy of the folder check in `electron/`, or the shell importing it from `src/` (D-588); Export offered to every document (a document keeping
neither pack would get a place holding only Save as, not asked for); the plugin's `resolve` moved to
`data/` (its sentences are a model's instructions).

**Consequences.** The term `Export` is the app's. A shell older than M63 U4 has no `exports` on its
bridge, and the page draws no section, as in a browser tab.

## D-657 · 2026-12-01 · A variant is one format with a kind column and the columns each kind requires, already enforced; Emerald names and teaches it and writes a row's children in one call, and builds no new concept for it <a id="d-657"></a>

**Context.** M66. Another project kept its memory in a development-pack document through a long
session and reported that Emerald has no variants (one kind of thing in several kinds, each with
its own fields), so that structure moved into code and the document stopped being its one source.

**Decision.** A format with an enum `kind` column and `x is required only when kind is A` claims
(`REQUIRED_WHEN` with `only`, `constraint.ts`) is a variant: the database refuses a row of one
kind carrying another's fields or missing its own. What was missing is that nobody could find it,
and that a row and its child rows take two calls. So the guide, the declare-a-format skill and
`formats` name the pattern as variants, and `record_format_rows` takes a row's children inline, as
`export_format_rows` folds them in (D-603). A form showing only the chosen kind's fields waits on
M65, which works on the same forms.

**Rejected.** A variant type in the declaration language: a second way to say what claims already
say.

## D-658 · 2026-12-01 · A decision names the decisions it changes part of in `amends`, a list of decisions beside `supersedes`, which now means replaced whole; landing a decision that amends others sets each still `live` to `amended` <a id="d-658"></a>

**Context.** M66 U5. A decision that changed part of earlier ones said so in prose (*Amended by
D-x* in their answers), so finding what one amended was a text search, and the amended row's state
was set by hand. `supersedes` held one decision, and its note said *replaces or amends*.

**Decision.**

1. **`amends: → [decision]`** on the development pack's `decision`: optional, a `links` list, so a
   decision amending three earlier ones names all three. `supersedes` stays a single link and now
   means *replaced whole*; its note and the format's notes say which is which.
2. **A document made before it carries forward** (D-276, D-443, D-576): keeping the pack again
   completes its `decision` with `amends` at the format's language (14, the first with `links`),
   its rows kept. `pack.test.ts` proves it in both encodings, and `docs/memory.emd` is kept with
   this build's pack. The decision entry shows `amends` in its header line beside `supersedes`.
3. **Landing sets the state.** `land_units`' decisions take `amends` as any column, and each decision
   it names that is `live` goes to `amended`, a step of its own after the decisions are written, so
   the diff says so (`## decision amended`). One already `amended` or `superseded` is left: a
   decision that amends a superseded one does not bring it back. Written through
   `record_format_rows` directly, nothing changes state: that stays the writer's.

**Rejected.** Making `supersedes` a list and reading *amended* off the state alone: one column
would mean two things again. Setting the state on every write of `amends`, not only a landing: the
pack carries no code that writes, and a landing is the one place the pack's own tool writes
decisions.

**Not in this unit.** Rewriting this project's past *Amended by* prose into links.

## D-660 · 2026-12-01 · An edit changes part of a field: `append` joins its text after one new line, `replace` needs its `from` exactly once (or `count` times), `add` and `remove` refuse a member already there or absent; each becomes the column's whole new value, judged as `values` is, and the answer shows only the passage <a id="d-660"></a>

**Context.** M66 U1. `update_format_rows` replaced a whole value, so adding a sentence to a
2,000-character field meant reading it and sending all of it back, and the answer printed the
field whole before and after. Another project's session went around the tool and edited its
text-stored document with a script, where nothing checks the write.

**Decision.** Beside `values`, an edit takes `append`, `replace`, `add` and `remove`
(`src/plugin/tools/partEdit.ts`). Each is worked out on the row as it stands into the column's
whole new value, and from there takes exactly the path `values` takes — types, enum members,
links, row constraints, `expect`, the batch whole or nothing. **An append joins with one new
line**, and nothing when the field is empty or already ends in one: of a space and a new line it
is the plainer, because it never runs two sentences into one word and Markdown reads a single new
line as a space anyway; a paragraph break is the caller's `
` at the start of its text. A
`replace` matches exactly, case and spacing too, and counts occurrences left to right without
overlap; it may be a list, applied in order. A column is changed one way per edit, except a
list's `remove` with its `add`, and a text's `replace` then its `append`. The answer, dry run and
write alike, shows the passage with forty characters either side and what was sent by its two ends
past 160, and a list's change as what was added and removed with the count, so its size does not
grow with the field. The tool's `idempotentHint` is now false.

**Rejected.** A choice of joiner per call: one more thing to get wrong, for what a leading
`
` already says. A `replace` that takes the first of several matches: the refusal that says how
many is the point. A screen half: a person edits part of a field in the app already (D-227).

## D-661 · 2026-12-01 · A note that explains the document rather than the write is said once per document in a server's run: where its copies go, and a text document's ids ending with the call (once per encoding); copies swept and a refusal's copies are said whenever they happen; every saved export answers with the files not current, then one line for the rest, on the command line too <a id="d-661"></a>

**Context.** M66 U2. Over a long session on another project the same text came back thousands of
times: the paragraph on a text document's ids after every `record_format_rows`, and a saved-exports
run naming every file, current or not — nineteen lines when two changed. Where the copies go was
already said once per document (M52 F2), but copies swept on a later write went unsaid.

**Decision.** The server process is the conversation. `src/plugin/once.ts` keeps what a run has
said, keyed by note and document: the copies note (`write.ts`) and the ids note (`formats.ts`) are
said on the first write to a document and not after. **A process serving several documents tells
each one**, since a model reading the second was never told about it; the ids note is keyed by the
encoding too, so a document stored the other way since is told again. Copies of a gone document
swept are said on whichever write sweeps them, and a refusal still ends with where the earlier
copies are. A write the store refused takes back what its work marked as said, so the retry says
it. Every saved export (`savedLines` in `exportCommand.ts`) names each file written, refused,
stale or missing, then `N files are already current.` (with `check`, `N files are current.`).
**The command line takes the same summary**: a build's log is read for what changed too, and one
function keeps the tool's and the command's answers from drifting apart.

**Rejected.** A note said once per process whatever the document: the second document's model
would never hear that its ids end with the call. Keeping the command line's line per file: a person
at a terminal reads it once, but a build reads it on every run, and the current files say nothing
the count does not.

## D-662 · 2026-12-01 · A `match` or `where` that finds nothing names, for each column that alone excludes every row, up to five values it holds near the one asked — the same after spacing and punctuation, ending with it, or holding it as a whole word — and the call that finds them; never an edit distance <a id="d-662"></a>

**Context.** M66 U3. `format_rows unit match:{ref:"U1"}` answered *No unit rows match* while
`M32 U1` was a row, and the session concluded the row was missing. The answer was true and said
nothing a model could act on; the value it had was a short form of one the document holds.

**Decision.** `src/plugin/near.ts`. When `format_rows` finds no row and the format has some, each
text, enum or link column of `match` held to one value **that alone finds no row** names up to five
values it holds near the one asked, nearest first: the same once case, spacing, punctuation and
symbols are gone (`D-657` for `D657`), ending with it, or holding it — both at a word's edge, so
`U10` is never near `U1`. A link's value is the linked row's name. The line ends with the `match`
that finds them, that column alone. `update_format_rows`' refusal for a `where` names them the same
way, with the `where` that names the first, its other columns kept. **A match whose columns exclude
everything only together names nothing**: each column found rows, so no value of one is wrong, and
which to change is not the server's guess. A miss with nothing near, and any `search`, says what it
said before. `delete_format_rows` takes ids only, so it has no `where` to answer.

**Rejected.** An edit distance, or a prefix: `U10` and `U11` are near `U1` by either and are other
rows — a guess that names an unrelated row is worse than the plain miss. Naming near values for
every column of a several-column match: the column that excluded nothing is not the mistake.

## D-663 · 2026-12-01 · A format's rows changed since a point — added, changed with the columns that changed, removed — are `formats since:`, an argument rather than a tool: `commit` reads the last git commit by a local `git show`, or a path names any earlier `.emd`; rows match by a unique column, the naming one first, and a format with none by whole rows <a id="d-663"></a>

**Context.** M66 U4. To write a commit message or close a sitting, a session relied on its own
memory of what it had touched. A format said when it last changed (D-462) but not which rows.

**Decision.** `since` on `formats`, not a new tool: `formats` already answers *when did this
change*, and an argument costs ~300 characters of the tool list where a tool costs a name, a title,
annotations and its own description. `since: commit` runs `git log -1` and `git show
HEAD:./<file>` in the file's folder (`src/plugin/git.ts`) — a local process reading the repository's
own objects, no remote, so D-124 holds — and opens the bytes through the same gate and packs as the
file (`openDocumentBytes`). `since: <path>` opens any `.emd`, such as a copy Emerald kept. Not
installed, not a repository, no commit yet, the file never committed, or a document that is not a
file on this machine: the answer says which and names the other way, with this document's copies
folder. Per format (`src/plugin/tools/since.ts`): rows added (with their id now), changed (each
column, `was → is`; a list as what it gained and lost; a long or multi-line text as the passage that
changed, 40 characters either side, as D-660 shows an edit) and removed; columns declared or dropped
since; a format declared since, or no longer. **Rows match by a unique column — the naming column
when it is unique, else the first unique column both versions declare — since a text document
renews ids.** A row with that column empty, and every row of a format with no unique column, is
matched whole: a changed row is then one removed and one added, and the answer says so. Values
compare as they print, a link by the linked row's name, so the two encodings compare equal. The
answer scales with the changes: unchanged formats are one count, and each list stops at 25.

**Rejected.** A tool of its own (`changed_rows`): a name and a description for what is the same
question `formats` answers about time. Matching by id: a text document renews them. A per-row
timestamp: D-462 rejected it. Reading git's objects without git: a second implementation of git.

## D-664 · 2026-12-01 · History moves out of docs/memory.emd into a second document committed beside it, docs/memory-archive.emd, which start_here and the hooks never read and every checkout, worktree and cloud session still has <a id="d-664"></a>

**Context.** M67, planned from five read-only surveys (M67 U0). About 1.2 MB of the 3 MB project-notes document is history (closed milestones’ unit briefs and reports, applied inbox bodies, settled review entries, M45’s findings). Where does it go: the private docs/archive as M64’s decisions went, a committed second document, or nowhere?

**Decision.** A second document, docs/memory-archive.emd, stored as text and committed beside docs/memory.emd: what moved is found by the same ref with format_rows on the archive’s path, start_here and the hooks never open it, and the move repeats when a milestone closes. Decision rows stay in docs/memory.emd. Rejected: the private docs/archive (cloud sessions and worktrees lose it) and keeping everything (every session pays for history it never reads). The maintainer, 2026-12-01 (M67 survey, decision 1).

## D-665 · 2026-12-01 · The decision log keeps its entries and drops its index: the decision rows are the index, and docs:check reads them <a id="d-665"></a>

**Context.** M67, planned from five read-only surveys (M67 U0). The decision log’s index table repeats every decision row line for line (about 525 lines). Keep it?

**Decision.** No. The rows answer it (format_rows decision search:…, order:date), and docs:check fails when a ## D-xxx entry has no row by reading the rows rather than the index. The entries stay, never edited. The maintainer, 2026-12-01 (M67 survey, decision 10).

## D-666 · 2026-12-01 · A milestone runs on its own branch, cut from main or from the milestone it builds on; units land there, no session pushes or touches main, and the maintainer merges <a id="d-666"></a>

**Context.** M67, planned from five read-only surveys (M67 U0). M57, M64, M65 and M66 each ran on a branch of their own while closing-pass and run-milestone still said to commit and push to main, so every driver overrode them by hand. Is a branch per milestone the rule?

**Decision.** Yes. The skills say so, a worktree child is handed the main document’s absolute path outright, and landing a worktree child is one script (M67 U5). The maintainer, 2026-12-01 (M67 survey, decision 12).

## D-667 · 2026-12-01 · An object where a concept’s data and its operations travel together — a plugin Document, a Format, one object per column type — and plain functions everywhere else; repositories stay named functions taking the Database first <a id="d-667"></a>

**Context.** M67, planned from five read-only surveys (M67 U0). The maintainer asked for object-oriented code; a live rule said domain logic is plain exported functions, not classes. Where should objects be?

**Decision.** Where a concept’s data and operations already travel together by convention: a plugin Document opened once per call (instead of path threaded through every function), a Format wrapping a declaration (replacing 131 copies of a column lookup), and one object per column type (gathering the type switches spread over 11 files). Repositories and the rest of the domain stay functions; the rule Plain functions is reworded to say when each is right. Rejected: classes throughout (renames 524 functions for little gain) and no objects at all. The maintainer, 2026-12-01 (M67 survey, decision 6).

## D-668 · 2026-12-01 · A comment says what the code cannot, in the fewest lines; a check keeps the names comments cite true; the cut is a script, then judgment on the heaviest 100 files and the long preambles, then the rule as each file is next touched <a id="d-668"></a>

**Context.** M67, planned from five read-only surveys (M67 U0). Comments are about 23% of the code’s bytes and 15 of 25 checked claims were false. How much of a pass?

**Decision.** A script first: false names fixed, the 387 moved docs/fNN paths, milestone and unit tags dropped (a bare D-xxx stays), and a stale-name check in docs:check. Then judgment only where the weight is: the 100 heaviest files (49% of the 52,141 comment lines) and every preamble over 8 lines (3 in a test), in four sessions by folder. Everything else under the rule as it is next touched. Rejected: reading every comment now (about 30 sessions). The maintainer, 2026-12-01 (M67 survey, decision 5, made cheaper).

## D-669 · 2026-12-01 · Every milestone ends with a pass over what it changed — dead code, repeated helpers, comments, its own stale rows, leftovers — before the maintainer closes it, so drift is caught each time <a id="d-669"></a>

**Context.** M67, planned from five read-only surveys (M67 U0). How does drift stop building up to a survey of 139 findings?

**Decision.** An end-of-milestone pass, a skill run-milestone calls before saying a milestone is built, scoped to the milestone’s diff and its rows: plain faults fixed in the pass, anything that changes what a person or tool can do listed for the maintainer, then the archive step. Rejected: a survey every fifth milestone (later, wider and colder). The maintainer, 2026-12-01.

## D-685 · 2026-12-01 · Prose moved out of a note goes to a committed docs/history/ folder, verbatim and never edited, each note keeping a paragraph that links it; rows of history stay in docs/memory-archive.emd <a id="d-685"></a>

**Context.** M67 U3. D-665's survey ruled that engine.md's answered section H, plugin.md's argument and measurements, the ledger's roadmap and its onto-formats survey leave their notes, to the archive document M67 U2 made (D-664) or to a committed folder beside it if prose fits a folder better than rows. Which?

**Decision.** A folder, `docs/history/`, committed: the archive document holds rows of the development pack's formats, and these are long arguments with headings and links, which a format would hold only as one body column nobody can slice. Each file is the moved text verbatim with its links rebased and a line saying where it came from; the note it left keeps a paragraph and a link. `npm run docs:check` checks its links and leaves it out of the read-cost and heading-map checks, since it is read by grep and never edited. Rejected: rows in docs/memory-archive.emd (prose in a cell), the private docs/archive (cloud sessions and worktrees lose it, D-664), and deleting it (the reasoning behind the tool surface's shape lives there).

## D-700 · 2026-12-01 · start_here lists the units of the milestone being built and counts the rest: a ready view's `folds <members>` on its link to another format makes each row of it in those members one count line, and the development pack folds units under a milestone still `planned` <a id="d-700"></a>

**Context.** M67 U6, ENV-16, the maintainer's ruling of 2026-12-01: start_here printed 15-19 KB at every session start, and 18 of its 19 ready units were under Later or a parked milestone, with the held chains of M32, M57 and Later under them; the next unit of the milestone being driven was one line among them.

**Decision.** A ready view takes a fifth word, `folds <members>`, on a link to another format (shown on the line, as `line` would): in `start_here`, the ready and held rows under a row of that format in one of those members are taken out of the lists and said as one line per row — `Later · 12 ready, 1 held` with the `format_rows` call that lists them. The development pack's unit ready view says `milestone: folds planned`. With D-702 the milestone being built is `open`, so its units are listed and every other milestone's are counted: Later, M32 and M57 today. The screen's ready view still lists every row; only `start_here`, read whole at every start, counts.

**Alternatives rejected.** A `parked` milestone state for Later and M57 (another member someone must remember to set; *not open* already says it once a claim opens a milestone); counting only Later (M32's and M57's held chains were the rest of the noise); a rule in startHere.ts naming the development pack (the views are the pack's, and the engine reads them).

## D-701 · 2026-12-01 · Open questions and review entries carry the day they were written, `opened_on`, and start_here shows the newest five of each with the count; land_units writes it <a id="d-701"></a>

**Context.** M67 U6, ENV-16: start_here listed every open question (20) and every open review entry (25 at the survey) at every start. The ruling was a count and the newest five, and neither format had a date to say which are newest.

**Decision.** Both formats gain an optional date column, `opened_on`, and their start views `opened_on: latest 5` beside `state: is open`: five lines, then "20 rows in all" and the whole list's call. `land_units` writes the landing's day on the review entries and follow-up questions it records, where the document's pack has the column. Rows written before have none and sort as older than any that has. What a milestone still owes reads every open row, as before, though the start view shows five.

**Alternatives rejected.** The order rows were written in (a text document writes its rows sorted by name, so the order is lost on every save); a `newest` view word reading the table's row order (the same loss); a required column (every existing row would need a day nobody knows).

## D-702 · 2026-12-01 · Claiming a unit opens its milestone while it is still `planned`, Later never; closing stays the maintainer's <a id="d-702"></a>

**Context.** M67 U6, MEM-15 and MEM-24: no milestone was ever `open` — 42 closed, 6 planned, the one being built among them — so start_here's "milestone — state is open" always said None, and CLAUDE.md's table promised an answer it never gave.

**Decision.** `claim_units` writes, in the same call, each milestone the claimed units are under that is still `planned` to `open`. Later is never opened: a unit there is taken by no session until the maintainer moves it. A milestone already open or closed is left alone, and closing it stays the maintainer's word (`land_units close_milestone`). M67 is set open by hand as the first case; M66, built on its own branch, is the maintainer's.

**Alternatives rejected.** Dropping the `open` state (it is what D-700 tells the milestone being built by); opening at the first landing (the milestone is being built from the claim on).

## D-703 · 2026-12-01 · The inbox hook keeps what it matched with the document's modified time and size, in the system's temporary folder, and does not open an unchanged document for a session it has told everything <a id="d-703"></a>

**Context.** M67 U6, ENV-15: the `UserPromptSubmit` hook opened docs/memory.emd before every prompt — 2.1-2.5 s on 3 MB, 0.85 s on 1.7 MB — to print, almost always, nothing.

**Decision.** `rows … --once-per-session` stamps the document (modified time and size) before it reads, and keeps the marks of the rows the question matched under that stamp in `emerald-hooks/` in the system's temporary folder. A run whose stamp is unchanged and whose session was told every one of those marks answers from them — the count once, then nothing — without opening the document. A session not yet told a row opens it, since the row's text is not kept.

**Alternatives rejected.** Beside the document, as `.told` is (the ruling put it outside the repository; losing it costs one open); caching the printed text (a session's answer depends on what it was told, and a second copy of a row's text would go stale).

## D-704 · 2026-12-01 · Type checks are incremental, and a chain checks once: `tsc` keeps its build info in node_modules/.cache, each build script is a check and a `bundle:` script, a chain that already checked calls the bundle, and CI checks once per push <a id="d-704"></a>

**Context.** M67 U6, ENV-13 and ENV-14: `tsc --noEmit` took 31-35 s, and build, build:plugin and build:electron each ran it, so `npm run desktop` and the installers ran it twice; CI ran it in the test job, again in the demo job's build:plugin, and three more times in the package workflow, which built the same plugin on each of three Nodes.

**Decision.** `incremental: true` with `tsBuildInfoFile` under node_modules/.cache/tsc: a check with nothing changed reads the last one's answer. `build:plugin`, `build:electron` and `build:demo` are `tsc --noEmit` followed by `bundle:plugin`, `bundle:electron` and `bundle:demo`; desktop, pack and dist:* call `build` (which checks) and then `bundle:electron`. In CI the test job's typecheck is the one full check: the demo job bundles, and the package workflow bundles the plugin once and hands it to the three Node versions as an artifact.

**Alternatives rejected.** Taking `tsc` out of the build scripts (a local build would ship code nothing checked); `tsc --build` with project references (a restructure for the same saving).

## D-705 · 2026-12-01 · The shell may import a file from `src/` that imports nothing: its words, and the dependency-free helpers in `src/core/` <a id="d-705"></a>

**Context.** M67 U8, DUP-3, DUP-13 and DUP-18: `electron/` wrote its own copy of a caught error's text, of bidi isolation and of an FNV hash, because D-588 let it reach `src/` only for its words.

**Decision.** D-588's test now holds every `src/` file the shell imports to importing nothing that runs, rather than naming three word files: `electron/` imports `src/core/errorText.ts`, `src/core/text.ts` and `src/core/hash.ts` directly, and `language.test.ts` lists each import. `bridge.ts` still imports nothing that runs from Node: the backup sweep's `node:fs` adapter is a factory there that each caller hands its own imports (DUP-14).

**Alternatives rejected.** Twins in `electron/` kept equal by a test (two implementations of one job, the thing M67 removes); moving the helpers into `bridge.ts` (the renderer's contract is not where a hash belongs).

## D-706 · 2026-12-01 · The plugin finds a format by name in one place, `src/plugin/formatLookup.ts`, and every tool refuses an unsettled table <a id="d-706"></a>

**Context.** M67 U8, DUP-8: five copies looked a format up by name and refused a missing one in three wordings; three of them (`arrange_views`, a format's dashboard and a dashboard block) skipped the checks for a format this build cannot read and for a table that does not match its declaration, so they served what every other tool refuses.

**Decision.** `resolve` moved out of `tools/formats.ts` into `src/plugin/formatLookup.ts`, taking the document's formats when the caller has them; views and the dashboard go through it. The name lookup itself is `formatNamed` in `src/domain/format/named.ts`, pure, which the app's export uses too. A missing format is refused as `This document has no format called X. It has A, B.`, names plain, in every tool.

**Alternatives rejected.** Adding the two checks to each copy (five places to keep agreeing).

## D-707 · 2026-12-01 · A rollup prints a real number to six significant digits, as a verdict does <a id="d-707"></a>

**Context.** M67 U8, DUP-16: `figureText` printed six significant digits for a verdict and an aggregate and twelve for a rollup, under one name, so a rollup's sum over reals showed float noise. The maintainer ruled six (2026-12-01).

**Decision.** The rollup's group figure is `groupFigureText`, which prints a real through `identity.ts`'s `figureText`; the aggregate's own six-digit `trim` is gone into it too. The export's plain decimal is `decimalText`, no longer a second `moneyText`.

**Alternatives rejected.** Twelve digits everywhere (every verdict would show `61.599999999999994`).

## D-708 · 2026-12-01 · A write tool's `run` is `writeRun(build, commits)`: the path, whether it commits, and the mutation, written once <a id="d-708"></a>

**Context.** M67 U8, DUP-10: every write tool wrote the same `run` (the path, `args['commit'] === true`, a `Mutation`, `mutatingCall`), and six re-validated their batch as a non-empty list of objects by hand.

**Decision.** `writeRun` in `src/plugin/write.ts` beside `Mutation`, which builds the mutation from the arguments (async where it reads a file) and takes `commitArg` (a dry run unless `commit: true`) or `writesNow`. `commitArg` and `readRecords` live in `tools/tool.ts`. Tool definitions are unchanged: each tool's `commit` wording stays its own, so the tool list does not grow. A `run` that also uses the path itself stays hand-written.

**Alternatives rejected.** A factory that also writes the definition (it would take every description and schema as arguments, and descriptions are per tool on purpose).

## D-709 · 2026-12-01 · The ledger's stored lists are read with the strict reader: a damaged list reads as empty, never partly <a id="d-709"></a>

**Context.** M67 U8, DUP-12: the repositories kept a lenient `stringListOf` that dropped non-strings, though M45 ruled one strict reader. The maintainer ruled the strict one (2026-12-01).

**Decision.** A template's pinned fields and an institution's aliases read through `src/domain/format/stringList.ts`, each caller choosing `?? []`; the lenient reader is gone, and `src/data/repositories/json.ts` is `cells.ts`, holding the repositories' shared cell helpers (`moneyCells`, `textOf`, `decodeEach`).

**Alternatives rejected.** Keeping the lenient reader for the ledger (two answers to one damaged value).

## D-710 · 2026-12-01 · `src/` imports two files of the shell: `bridge.ts`, the contract, and `copies.ts`, a document's copies <a id="d-710"></a>

**Context.** M67 U9, DUP-31: `electron/bridge.ts` was 1,335 lines, the IPC contract and, below it, the naming and sweeping of a document's copies — a named copy, the atomic write, the earlier copies in Emerald's folder and their sweep — which the plugin's backups and the renderer's desktop storage use too. The maintainer ruled the split, the rule widened to name the second file (2026-12-01).

**Decision.** The copies are `electron/copies.ts`, moved without change; `bridge.ts` keeps the contract and imports `copies.ts` for types only. `src/` imports `bridge.ts` and `copies.ts` from the shell and nothing else, held by `src/shellSeam.test.ts` (a test may reach further: the menu's parity test reads the menu); a host reaches the shell through the same two (`src/plugin/hostBoundary.test.ts`). Widens D-127; the shell's reach into `src/core/hash.ts` (D-705) is `copies.ts`'s now.

**Alternatives rejected.** The copies in `src/core/` (they name the shell's own folder and read `DOCUMENT_EXTENSION` from the contract). Leaving them in `bridge.ts` (a contract a reader has to page past six hundred lines of file naming to see).

## D-711 · 2026-12-01 · No module imports itself round a loop: the shared piece moves below both, and a test fails on a new cycle <a id="d-711"></a>

**Context.** M67 U9, DUP-25: twenty runtime import cycles — seventeen among the ledger's repositories around `splitPlanRepository` and `savingsRepository`, two in the engine (`declaration` ↔ `derived` ↔ `ddl`), one among the entry's views. An ES module cycle works until one of its imports is used while the modules load; then a reorder elsewhere fails with `undefined`.

**Decision.** `scripts/import-cycles.mjs` walks `src/` and `electron/` over the imports that exist at run time (not `import type`, not all-`type` names, not `import()`), and `src/importCycles.test.ts` fails naming each cycle. They were broken by moves, no logic changed: the relinks a removal or a merge makes (`unaimBuckets`, `reaimBuckets`, `reaimBucketLink`, `unbasePlans`, `refileFixedExpenses`) are `relinkRepository.ts`, importing no other repository; the savings split is layered — goal rows, goal feeds, deposits, goal detail, then the reads across everything; `declaration.ts` keeps the shape and the names and `declarationProblems.ts` says what is wrong; a rollup's query is `rollupSql.ts`; `forgetIntakes` sits in `formatRepository.ts`, which calls it. Components that draw one another — a field, its control, a link's control and the form that makes a linked row — stay one file (`ui/formats/Field.tsx`).

**Alternatives rejected.** `madge` through `npx` (a package fetched at check time, against D-124's offline rule, for what fifty lines over the TypeScript parser already in the tree do). An `import type` that hides a value. Passing a component through context to split a recursion (a rewrite, not a move).

## D-723 · 2026-12-01 · `listFormats` and `readFormat` hand back a `Format`; the screens keep the plain list, and the row repositories keep the declaration <a id="d-723"></a>

**Context.** M67 U21, the second half of U20's brief (D-667): `listFormats` returned declarations, so every caller that went on to the engine wrapped each one in `Format.of`.

**Decision.** `listFormats` returns `readonly Format[]` and `readFormat` a `Format`, built where they are read. `listDeclarations` is the same read in the plain form: what the app's screens hold and pass down as props, building a `Format` where they read one. A list that is looked up by name for the engine takes formats: `formatNamed`, `declarationProblems`' neighbours, `FormatIndex` (`indexOf`), `RowQuery.formats`, the format maps of `reading.ts` and `fitReader`, `deleteRows` and `rowsLinkingTo`, `runRollup`, and the plugin's own list helpers. The row repositories (`listRows`, `insertRows`, `readRow`, `countRows`, `updateRow` …) keep `(db, declaration)`: their callers pass a plain declaration about three times in four (`listRows`: 76 calls unwrapping a format, 146 passing a declaration), so taking a `Format` would add more wrappers than it removed. A function that wrapped one declaration more than once builds it once.

**Found.** A `Format` satisfies any `Pick<FormatDeclaration, …>` whose other fields are optional, and reads them as `undefined`: `namingScope` (columns and constraints), reached through a map typed for columns only, lost a format's constraints and a body link went unguessed. So `reading.ts` types its maps as `Format` maps and unwraps where it needs a constraint.

**Alternatives rejected.** The screens holding formats (the brief keeps the wire form there). The row repositories taking a `Format` (measured above). Keeping `listFormats` plain and adding a second reader that builds formats (two names for the one read either way; the one the engine wants is the one called `listFormats`).

## D-725 · 2026-12-01 · A screen's memos move out as plain functions it calls, never as hooks of their own <a id="d-725"></a>

**Context.** M67 U18 split `FormatRows.tsx`'s component body (DUP-29's remainder). Its brief said *the data/editing memos as hooks*; the live rule *A component is one file* says a screen reads its data in a `useMemo` keyed on the document's `revision`, not a hook of its own.

**Decision.** The memos' bodies move out as plain functions of what they read — `sheetDataOf` and `shapedOf` (`sheetData.ts`), `entryEditingOf` and `judgeDraft` (`entryEditing.ts`) — and the screen keeps each `useMemo`, with the same dependencies, calling them. A hook is extracted only for what is not a read (`useUndoKey`, a key listener). The foot's writes (`footOf`) and the link field's maker (`linkMakerOf`) are plain functions too, its state staying the screen's; the header, the tab strip, the foot's refusals and the side panels are components.

**Alternatives rejected.** `useSheetData`-style hooks (the brief's words): a second way for a screen to read the document, against the rule, for no change in what renders. Leaving the memos in place: they were half the body.

## D-726 · 2026-12-01 · A comment's names are checked against the code, the configuration and the live notes; a tag goes only where a script can take it out cleanly <a id="d-726"></a>

**Context.** M67 U12, D-668's first step: a stale-name check in `docs:check`, and the mechanical cuts. A name in a comment can be true without the code spelling it — a ledger field `docs/packs/ledger/04-data-model.md` lists and the model leaves out on purpose, a library's type, a file a build writes — and 561 of the ~4,800 comment lines with a milestone tag carry it in a sentence (*since M28 F10*) that no pattern can rewrite.

**Decision.** `scripts/lib/stale-names.mjs` checks a backticked camelCase or two-hump PascalCase identifier, a backticked file name and any `docs/`, `src/`, `electron/`, `scripts/` or `hosts/` path in the comments of the tracked source under those four folders. A name passes when code there, `package.json`, `tsconfig.json`, `vite.config.ts` or a note under `docs/` spells it — not `docs/archive/` or `docs/history/`, since a name only history spells is gone — and a path when it exists or a file in its folder starts with it (`docs/packs/ledger/f06`). A true name nothing can spell goes in its `ALLOWED`. Tags left comments wherever a pattern could take them without a person: a parenthetical of refs keeps its `D-xxx` and loses the rest, a tag before a decision or after a dash goes, a line that opened with one starts after it. A tag in running prose stays for the folder-by-folder judgment units (U13 to U16), which rewrite those sentences anyway. The parity test's count history went with `server.test.ts`'s, the same changelog in another file.

**Alternatives rejected.** Checking names against the code alone: forty true ledger-field names would have needed rewording or an allow list longer than the check. Failing `docs:check` on any milestone tag: 561 prose lines to rewrite by hand in a unit the brief keeps mechanical. Deleting tagged sentences outright: a judgment cut, which the brief keeps out of this diff.

## Related

07 Roadmap · [conventions](./conventions.md) · review · `docs/memory.emd` (the `decision` rows)
