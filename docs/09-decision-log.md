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

## Related

07 Roadmap · [conventions](./conventions.md) · review · `docs/memory.emd` (the `decision` rows)
