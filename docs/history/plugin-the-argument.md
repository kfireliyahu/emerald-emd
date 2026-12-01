---
type: history
project: Emerald
---

# The plugin’s argument, and what its first sessions cost (2026-09 to 2026-10)

*Moved here verbatim from `docs/plugin.md` on 2026-12-01 (M67 U3, D-685), links rebased. History,
not the specification: why the format tools are shaped as they are (M19 to M27), what the first real sessions cost,
and the tool description that talked a conversation out of a capability.*

## Seven that are about no subject, and what they cost the surface's oldest claim

> **M19 U2** ([D-217](../09-decision-log.md)), a sixth at U2b ([D-220](../09-decision-log.md)) and a
> seventh at U4a ([D-223](../09-decision-log.md)).
> Every tool above is a capability somebody wrote by hand about a thing the app knows. `formats`,
> `declare_format`, `format_rows`, `record_format_rows`, `update_format_rows`,
> `delete_format_rows` and `record_units` are about **whatever the document declares** —
> their vocabulary comes from the file rather than from the build, which is why `formats` is the
> one to call first and why the rest refuse a column by naming the ones that exist.
>
> **They are still shaped.** They can name nothing but a declared format, reach nothing but a
> `fmt_` table, and take no SQL from anybody; D-095's rule is that a question no tool answers is a
> new shaped tool, and a vocabulary the user wrote down is not the general query wearing a hat.
> What a declaration could *not* generate is the tool list itself — `tools/list` carries no
> document, so a per-format tool name would be about a table nobody had pointed at.
>
> **And this is where "everything here adds" stops being true of the whole surface.** That claim
> was never about safety; it is about where an edit belongs, and every app-only edit below is
> app-only because a screen exists for it. A declared format’s **rows** have no screen, so the
> conversation is the only place one can be corrected or taken back. The assertion in
> `server.test.ts` was narrowed to name the two exceptions rather than deleted, so a third would
> fail out loud.
>
> **The rows have a screen now** (M20 U1, [D-229](../09-decision-log.md)), and the tools did not
> retire with the reason for them. `#/formats/<name>` reads, adds, corrects and removes rows, and
> it goes through the same `coerceRow` these tools do, so a refusal reads the same on both —
> which is M20's parity rule rather than a coincidence. What changed is the argument: they are
> the exception because a format the user declared is *theirs*, both halves of it, not because
> there was nowhere else to send them.
>
> **The declaration does have one now** (D-219), and D-220 put the line there: `declare_format`
> creates and never alters, because a new format can lose nothing while a changed one is a plan
> drawn against rows that already exist. The same entry fixed a sentence in `mutatingCall` — a dry
> run that was going to refuse no longer invites a `commit: true` — which is one fix to every
> mutating tool that can refuse in advance.

### What the rows prove, where they come from and what they point at (M19 U3, U4)

> **U3 gave those rows something to prove** ([D-222](../09-decision-log.md)). `formats` prints what
> a format claims about one of these; `format_rows` carries a **verdict** with every row it returns —
> `proved`, `failed`, or `unchecked` when the row has nothing in a column the identity names — and
> that is deliberately beside the row rather than in a summary underneath, because a proof about
> something the reader has to go and find is the shape D-138 keeps catching. `declare_format` takes
> `identities`, and refused a format that neither declared one nor said `nothing_must_hold` —
> **until M38 U5** (D-411), when no identity became the default and the
> key left the schema. **Since M33 U3a an identity is a *claim* to a model too**
> (D-417): the key is `claims`, a derived column is `computed`, and
> `identities` and `derived` are still read.

> **U4a gave a conversion somewhere to come from** ([D-223](../09-decision-log.md)). `formats` now
> ends with what this document can convert between, grouped by what each unit measures, because a
> conversion is resolved against **the document's rows and not this build's array** — a caller that
> assumed the array would be wrong in exactly the kitchen where `tbsp` is 20 ml. `record_units`
> teaches it one it has not got and corrects a factor that was a convention rather than a
> definition, and it **refuses to change what a unit measures**: a `tbsp` that became a mass would
> keep every figure and make every one of them wrong by a factor, which is the reconciler's
> `UNIT_CHANGED` refusal met in another table. It exists at all because a unit table nobody can add
> to is D-208 again — a vocabulary compiled into the binary that cannot name what a real document
> measures in. **Since M29 F3 it also takes `currency`** (D-344) —
> the document's, what a new amount on a screen starts in — and `formats` prints it under the units.
> A row a conversation writes still names its own currency: the document's is offered by a form,
> never assumed by the engine.

> **U4b gave a row somewhere else to point** ([D-224](../09-decision-log.md)). A column may be a
> `link`, so `declare_format` takes a `target` and refuses a link without one; `format_rows` prints
> every aggregate the format declares beside the row it is about, above the verdicts, because an
> identity may name one and the reader following `per_serving: failed` needs the figure that went
> into it already on the page. **A row naming an id the other format has not got is refused when it
> is written** — the `REFERENCES` clause enforces nothing here (D-067), so this is the check that
> holds, and it names the column and the id.

### Joining formats, and the engine owing no tool (M20 U5, M24)

> **The one thing this surface cannot do on its own**: `recipe_line` links to `recipe` and `recipe`
> folds `recipe_line`, so neither can be declared first by a tool that creates and never alters. A
> conversation sets up the link and **Connections** adds the aggregate — on the graph, where both
> formats are on the screen and the ordering has nowhere to go wrong (M20 U5,
> [D-233](../09-decision-log.md); it was the editor until then). It is asserted in a test rather than
> worked around, because widening `declare_format` to dodge D-220's divide is a decision that
> belongs to the maintainer.
>
> **M24 U2 closed it without widening it** (D-253).
> `connect_formats` joins two formats that both exist — a `link` on one, and optionally the
> aggregate the other folds back along it — through the same `adoptFormat` the graph calls, and it
> **only adds**: a plan with any step but `ADD_COLUMN` is refused, a required link on a format
> with rows is the reconciler's own refusal, and re-pointing or removing stays at `#/connections`.
> **U3 added the other two** (D-254): `extend_format` adds columns and
> identities on the same only-adds terms (lifted by M38 U6, D-412:
> it renames, retypes and removes as the sheet does), and `delete_format` removes a whole format, refused while
> another refers to it. The engine now owes no tool ([`parity.md`](../parity.md)).
> **U4 made a column able to be unique** (D-255): `declare_format`
> and `extend_format` take it, and every row write refuses a repeat naming the row that holds it.
> **U5 lets a link be written by name** (D-256): `record_format_rows`
> and `update_format_rows` take `supersedes: "D-240"` wherever the target's naming column is unique,
> and a batch may name its own rows — no `format_rows` call to find an id first.
> **M38 U5 widened it** (D-411): a name one row holds names it in any
> naming column, and two rows sharing a name are told apart by columns — `ingredient: {name: "Salt",
> brand: "Fine"}`, exactly one row or refused. `format_rows` takes an `offset` and says the next one,
> and a total or derived column by name in `columns`; `document_info` leads with the formats.
> **M27 U6 made a write conditional** (D-304): an `update_format_rows`
> edit names its row by `where: {ref: "M27 U6"}` instead of an id, and `expect: {state: "planned"}`
> refuses the batch unless the row still holds that. Every plugin write holds `<document>.lock` from
> read to rename, so two sessions claiming one unit cannot both get it.
> **M66 U1 changes part of a field** (D-660): beside `values`, an edit takes `append` (text added
> to the end of a text column, after one new line — none when the field is empty or already ends in
> one), `replace` (`{from, to}`, refused unless `from` occurs exactly once, or `count` times, the
> refusal saying how many), and `add` and `remove` for a list column (one already there, or absent,
> refused). Each comes to the column's whole new value and is judged as `values` is; the answer shows
> the changed passage with forty characters either side, never the field twice
> (`src/plugin/tools/partEdit.ts`). The tool is no longer idempotent: one `append` twice adds twice.
> **M66 U4 says which rows changed since a point** (D-663): `formats since: commit` compares the
> document with its repository's last commit, read by a local `git show` (`src/plugin/git.ts`), and
> `since: <path>` with any earlier `.emd`; per format, the rows added, changed (each column `was → is`,
> a long text by the passage that changed) and removed, matched by a unique column — the naming one
> first — or, with none, by whole rows. No git, or the file not committed, says so and names the other way.
> **U6 added three types** (D-257): `decimal` takes a `scale` and a
> figure as `"3.5"`, stored as a whole number and refused rather than rounded past its places;
> `month` is `2026-09`; `instant` is written with its offset. `bp` and `%` are units.
> **U7 added row constraints** (D-259): `declare_format` and
> `extend_format` take `constraints: [{ rule, note }]` — `x is required [only] when kind is A`,
> `at most one of a, b`, `amount is at most 0 when direction is OUTFLOW` — and every row write
> refuses a row that breaks one, quoting the rule.
> **U8 lets an aggregate fold only the rows that match** (D-260): an
> aggregate takes `where: "deduction_type.reduces_net is true"` in `declare_format`,
> `extend_format` and `connect_formats` — one enum or boolean, one hop at most, one member — and
> the figure beside a row says which rows it folded. **M36 U04** (D-380)
> added `is not X` (an empty cell passes), `is one of X, Y` and `is empty` / `is not empty`, to a
> total and a rollup alike.
> **M26 F1 added `readers`** (D-293): a format's readers with an id
> each, `rename` and `forget` lists, dry-run until `commit`. Forgetting takes back no row.
> **M29 U2 lets a conversation move columns** (D-332): `extend_format`
> takes `order`, every column once, the new ones included; no row changes, and the answer says when
> the rows are called by another column afterwards. A pack's naming column stays first.
> **M25 E5 locked a pack's formats** (D-274): `format_rows` and
> `formats` read them as ever, and every generic write — `record_format_rows`, `update_format_rows`,
> `delete_format_rows`, `read_onto_format`, `supersede_reading`, `apply_rules` onto one,
> `delete_format` — refuses in the dry run with the pack's own sentence saying where instead.
> `extend_format` and `connect_formats` still add a person's own column to one.
> **M29 F11 taught `apply_rules` a `link`** (D-353): with `format` the
> format the link is on, it fills that link's empty cells by its `found_by`, dry run first — a set link
> is never moved, and a row with no match or two is named and left empty.
> **M25 E4 added `apply_rules`** (D-273) and `rule_sets` on
> `declare_format` and `extend_format`: a format's rows as rules setting a link of another format —
> `transaction.category from target when merchant_normalized matches pattern as contains first by
> priority, recorded in category_source as RULE, never over MANUAL`. A write of the target applies
> them by itself; `apply_rules` runs one over the rows already there, dry run first. A person's value
> is never overwritten, and a tie is named rather than picked. It cost the engine-only surface its
> margin: `declare_format`'s description was tightened to stay under the 30,000-character budget.
> **M34 U4 added every row** (D-397): an aggregate may say
> `every: true` in place of `over_column` — every row of `over_format`, on `declare_format` and on
> `extend_format`, which takes `aggregates` now. A degree states its average; an identity proves it.
> **M25 E3 added two picks** (D-272): an aggregate's `of` may be
> `latest` or `earliest`, with a `by` naming a date, month, instant or integer of the source —
> `{ of: latest, by: as_of, works_out: price }` — on `declare_format`, `extend_format` and
> `connect_formats`. Beside a row it says which day it came from; a tie at the top is `unchecked`.
> **M25 E2 added `format_rollup`** (D-271): a figure per month, and
> per linked row, that a format declares as `rollups: [{ name, works_out }]` on `declare_format` or
> `extend_format` — `sum of amount by month of charge_date or transaction_date and category where
> direction is OUTFLOW`. One `GROUP BY`; money per currency; a month with a row that cannot answer
> is `unchecked` and names it. The format's page shows the same table.

### Derived columns, the list, the agenda and a fourth constraint

> **M29 U3b added derived columns** (D-334): `derived: [{ name,
> works_out, note }]` on `declare_format` and `extend_format` — `price * (1 + vat)`. `formats` lists
> each with what it comes out as; `format_rows` prints it marked *(derived)*, or names the empty
> input. Anything that opens the file reads them in the view `fmt_<name>__derived`.
> **M29 U4 added `time`** (D-335): a column type taking `"09:30"` (or
> `"9:30pm"`), and `end - start` of two times or two dates in a derived column — hours, past
> midnight too, or days — which a rollup may sum.
> **M49 U1 added a date moved by whole days** (D-471): `last_reviewed + 7 days`, `start + 2 weeks`
> as a computed date or one side of a claim; `format_rows` sorts by a computed column and holds a
> computed date to a value in `match`.
> **M49 U2 added today, in questions only** (D-472): `match:{due: "within 14 days"}` (or `before
> today`, `after today`, `today`) in `format_rows` and `show_format`, the same words in a rollup's
> `where`, and `days_left = due - today` as a computed column; the day is the plugin's own clock. A
> claim, a declared total or a rule set naming today is refused.
> **M37 U3 held a column to several values** (D-476): in `format_rows` and `show_format`,
> `match:{state:[planned, in_progress]}` is any of them (a list column, holding any), `{state:{not:
> built}}` or `{not:[a, b]}` none of them with an empty cell let through, and `null` the empty cell
> — `{owner:null}`, `{owner:{not:null}}`, `[planned, null]`: D-380's words for a declared filter, in
> a question. `where` and `expect` still name one value per column.
> **M53 U7 added dashboards** (D-521): `arrange_views view:dashboard format:task add:[{saved:"Due
> today"}, {rollup:done_by_month}, {total:"Open", count:true, match:{state:{not:done}}}]` puts
> blocks on a format's dashboard — a saved view, a rollup's chart, a headline total (a `count`, or the
> `sum` of a number or money column, under a `match`) and nothing else — and `order` and `remove`
> take blocks' names; with no `format` it is the document's, each block naming its `format`.
> `show_format view:dashboard` (no `format`: the document's) draws it, its text naming every block
> with what it holds now. `start_here` is unchanged.
> **M53 F6 added words around today** (D-528): `match:{due: "this week"}` — and `yesterday`,
> `tomorrow`, `last 7 days`, `this|last|next week|month|year` — beside D-472's; `format_rows values:due`
> lists them first with their rows, as a date's filter menu does. A week starts on the document's day,
> which `record_units week_starts_on:"sunday"` sets and `formats` says; Monday when unset.
> **M53 F4 sizes a block** (D-527): `size:[{name:"Open tasks", width:4, height:8}]` on the same setting
> — a width in the grid's columns (1 to 4) and a height in its rows (2 to 20), either alone — as dragging
> the block's edge does on screen; `show_format` names a sized block's size, and one with none draws as it did.
> **M55 U2 added input views** (D-533, D-536): `arrange_views view:saved name:"Card charge" kind:input
> fields:[merchant, amount] defaults:{date:"today", account:"Visa"} default:true` keeps a saved view
> that asks for rows — the fields in order, the defaults a value of the column's type or a date's
> `today`/`yesterday`/`tomorrow`, kept as the word — and makes it the format's default (one per format;
> `default:false` lets it go). Refused, every reason at once, by the screen's own check: a required
> column neither asked nor defaulted, a default its column refuses (`this week` among them), a computed
> column. `record_format_rows view:"Card charge"` fills each row's left-out fields from its defaults and
> the dry run names them per row (*Row 1 — date and account from Card charge*), refusing a view of
> another kind; `show_format view:"Card charge"` draws its form read-only (the frame opens its own form, its
> fields disabled and no Add, M55 U3); `format_rows` refuses one; `formats` names a format's input views apart.
> `widths:{merchant: 320}` sizes its fields as dragging their edges does, the form's own and never the
> table's (`null` back to the type's; Later U-input-widths, D-596).
> **M53 U5 added saved views** (D-520): `arrange_views view:saved name:"Due today" kind:list
> match:{due:"today"}` keeps a format's filter, folds, columns, sort and kind under a name — the
> address as the app spells it, so `today` stays the phrase — and `rename` and `delete: true` change
> one; `show_format view:"Due today"` draws it and `format_rows view:"Due today"` reads it, a `match`
> given beside it added to the view's. `formats` with a `format` lists them. **On one already saved, only
> what is given changes** (M52 F3): a setting left out stays, one given replaces that setting, one named
> empty (`match:{}`, `search:""`, `order:""`, `columns:{}`) is let go, and the answer says what it kept.
>
> **M53 U4 added the list** (D-519): `show_format view:list` draws a format's rows one line each,
> grouped as `arrange_views view:list` says (`group`, `line`, `due`, `done <members>` — words one column
> holds together, `group line`), each row named with its tick; every format has one. **A row has a
> tick only where `done <members>` is set** (M53 F1, D-524): nothing guesses it, and a list with none
> is plain lines. **A date says late only where `due` is set** on it (M54 F2, D-532), as the list's
> *Due* sets it on screen; the first date is never taken for one.
>
> **M49 U3 added the agenda** (D-473): `show_format view:agenda` (no `format`) draws every dated
> format's rows from today grouped by day, overdue above it where a format says what finished is;
> `match:{date: "within 14 days"}` holds each format by its own agenda date. `arrange_views
> view:agenda` sets `date`, `done <members>` and `line`, and `start_here` asks what is due within 7
> days of the formats whose date was chosen.
> **M37 U5 chose what a line draws** (D-478): `show_format`'s `columns:{unit:[title,state]}` is
> which columns a format's lines and cards draw, written into the frame's address as
> `?columns:unit=title,state`; on a roadmap `match:{"unit.state": planned}` holds the rows it folds.
>
> **M25 E1 added a fourth constraint** (D-270): `one row per account,
> natural_key`, and `one row per plan when mode is REMAINDER` — unique together, an index rather than
> triggers. Every row write refuses a repeat naming the row that holds the values, and
> `extend_format` refuses adding one over rows that already share them, listing which.

### What is missing, intake, and the first call (M19 U6, U7, M27 U5)

> **U6 counted what is missing rather than arguing about it** ([D-234](../09-decision-log.md)).
> `src/parity.test.ts` derives the engine's capabilities from the writes both halves share and
> names the half each one lacks. Each gap carries the assertion that keeps it honest, so the day one
> is built the audit goes red rather than the prose going stale — **which is exactly how U7 closed
> two of the six** ([D-235](../09-decision-log.md)). The four left were what **M21** was scoped from, and since D-249 the tool halves are **M24**'s:
> **no tool alters a declaration, connects two formats that already exist or deletes one — and no
> screen writes a unit.**

> **U7 gave intake its tool half** ([D-235](../09-decision-log.md)), and it is the pack's reader
> generalized rather than the pack's screens rewritten. Since M24 U10 a reading may also write
> **one header row of another format** — `header: { format, link, cells, fixed }`, cells as
> positions with a negative row counted from the end — and every line links to it
> (D-262). `read_onto_format` takes any `.xlsx`,
> `.xls` or `.csv` — and since M34 U7 a Markdown note or a folder of them, a note a row
> (D-400), with its subfolders on
> `recursive`, and since M48 U2 a `.json` file of rows (D-468) — onto a declared format and `supersede_reading` takes back exactly what one file
> wrote, keeping the mapping; since M38 U3 a source read again updates its rows by a key, naming
> what changed, was added and is gone (D-408), and since M50 U3 a unique column keys any file against every row of the format, so next month's export updates last month's rows (D-522). Since M38 U4 `items` reads a note's list items or table rows onto a second format, each linked back to its note's row (D-410). **Nothing in either parses anything** — `readWorkbook` reads the
> file, `sheetReading.ts` is the seam, and `readRows` and `tally` are the screen's own functions —
> and **the dry run is the preview**, which is why this is two tools where the pack needs
> `statement_preview` beside `import_statement`. Two things a grid gave a person for free are the
> whole of what was new: the mapping printed as *column · the file's own header · key · first
> value*, so a moved column is visible, and **a fixed `link` checked against the rows that exist**,
> which the screen gets from its select and which `insertRows` would otherwise write dangling.
> **Since M34 U2 it reads many files in one call** (`files`, D-395),
> each onto its format, in the order their links need, the plan the write rehearsed and rolled back.
> **Since M34 U3 every read says what looks wrong, unasked** (D-396):
> every line of the file accounted for (heading, read, refused, empty, summing to its lines), and
> what the engine sees in each format written — a link empty where most rows fill it, rows the same
> in every column, identities failed or unchecked. `format_problems` says the same on demand.

> **`start_here` is the first call of a session** (M27 U5, D-303). It
> takes a path and nothing else, and answers every question the document's own views declare: each
> `ready` view (rows in a ready member whose `waits` link names nothing still open) and each `start`
> view (`is <member>` on an enum, `is true`/`is false` on a boolean, `latest <count>` on a date or
> number). The ledger declares three — transfers, card settlements, payments to confirm (D-382). Shaped in D-095's sense by
> construction — one format, one member, one count, no join — and each answer prints the
> `format_rows` call that lists it whole. **On a document that keeps the ledger, or that declares no
> question at all, it then says where new work begins** — `formats`, then
> `read_onto_format` (a spreadsheet, a `.json` of rows or a folder of Markdown notes) or `declare_format`
> (M34 U1; reworded in M42 F5, D-506, so it no longer measures the work against money). **And it ends with what a row looks like** (M47 U2,
> D-460): one line per format the document declares, generated from the declaration by
> `compactDeclarations` — required columns in bold, types, enum members, what a link points at, the
> key a money or quantity takes, bounds, worked-out columns — and the line that says which writes
> go on the first call and which dry-run until `commit: true` (D-573). A pack's locked formats are named, not spelled out. A week on three documents
> found every session calling `formats` once per format before it could write a row; `formats` stays
> the whole declaration, with its prose. `CLAUDE.md`'s *Ask the document* table is written from
> the same `startQuestions`, and `pack.test.ts` fails when the two disagree.

## What the first real session cost, measured

Three findings, all from using it rather than reading it (D-110). Worth keeping in this note
because each one is a shape decision that would otherwise be re-argued from taste.

**The bill is round trips.** The whole surface is 24KB of JSON, about 5.9k tokens, sent once per
conversation and cached; a complete onboarding run returned 6.8KB. Neither is the expense. **Every
tool call is a model turn that re-sends the entire transcript**, and the tools were shaped so one
intent took dozens: one merchant per `assign_category` call and a dry run by default meant forty
merchants was eighty turns. So `assign_category`, `create_category` and `add_institutions` take
**lists**, and one list means one preview, one confirmation and one `.bak` for the batch. An
onboarding that sets up two named accounts went from **8 calls and 6.8KB to 4 calls and 1.8KB**.

The old single-argument forms are **refused with the sentence that rewrites them** rather than kept
alongside. Two ways to say the same thing is a surface nobody can keep honest, and the window for
that change is now, before a stranger's conversation depends on the old shape.

**The gate was in the wrong place.** `NO_ONBOARDING` (D-097) says a document in its first run holds
nothing older than the current conversation — which justifies *skipping the backup*, and was
written as a *refusal*. So a card opened last month could not be added and a category could not be
archived from a conversation, both things the app allows on any day. The invariant now picks
between two protections rather than between doing it and not: `writeWithBackup` copies the document
outside onboarding and skips the copy inside — *the document holds no account or transaction* since
D-330, when onboarding went.

`keep_ids` stayed behind on purpose. "Keep these, archive the rest" is right on a fresh document and
a wrecking ball on one holding a year of filed rows. The argument decides the semantic and the state
decides which arguments are legal — `archive_ids` and `restore_ids` always, `keep_ids` during the
first run only. **Ungating is not the same as discarding the reasoning behind the gate.**

**Nothing said what the helper was for.** Twenty-one accurate tool descriptions, and a conversation
that waited to be told rather than asking for the payslip in the user's downloads folder. MCP's
`initialize` carries `instructions` and **Claude Code renders them** — verified, not assumed. They
are sent once and cached, which makes them the right home for the goal (ask for statements,
payslips and fund reports **by name**), the working practices (batch; decide then confirm once; do
not re-read what a tool just told you), and the vocabulary.

The instructions also say plainly **what is not here** — paychecks, funds, savings, debts, the
splitter, and category management. That is the sentence that went stale twice already, so the test
over it asserts the *capability*: every tool it names must exist, and every screen it calls app-only
must have no tool matching. The day `record_paycheck` lands, the assertion goes red in the same diff.

### Forty-five calls on another project (M52 F2)

The development pack, used on another project, cost about forty-five calls in one session: every
write a call, and every call the backup paragraph again. *Typing into a doc is faster while ideas are
still fluid.* Three answers, none of them a new tool:

- **The copy is said once.** See the backup bullet above.
- **Collect, then write once.** Every write tool already took a list; the instructions now say to
  collect the rows a conversation turns up and send them together.
- **A text document can be typed into.** Stored as text (D-246), a document is Markdown: a row is
  `### its name` and `column: value` lines under its format's `## rows`. **Measured before it was
  said**: the next call reads a hand edit back and checks every value, and a bad one — a date that is
  not one, a member the enum has not got, an unknown column, a required one left out, a name used
  twice, a link to no row — refuses the whole document (`UNREADABLE`) with the line and the reason
  until it is fixed. Nothing is dropped quietly, so the instructions and the skills that write rows
  say: while ideas are moving, edit the text, then one `format_problems` call checks it. A hand edit
  takes no copy, and its rows get ids only when read again.

## The tool that lied about itself

The onboarding flow's import step told its reader **the plugin cannot import** — true when it was
written (D-096), false from the moment D-100 built ingestion, and still on screen weeks later. A
conversation reached that step, believed it, and skipped an import the plugin could have done,
telling the user to go drop the file on the app window instead.

The test suite did not catch it. It *pinned* it: the onboarding walkthrough asserted
`toContain('cannot do it yet')`, so the green suite was certifying the absence of a feature that
had shipped. Building ingestion did not make one test fail, because no test connected the tools to
the sentence describing them.

**This is the second instance of one failure mode**, and that is what makes it worth a section
rather than a fix. D-104 found `document_info` printing no account ids while three tool
descriptions sent their caller there. Both times: the capability was built, the prose around it was
not updated, and *the prose is the interface*. A tool description is not documentation that a
reader may skip — it is an instruction the caller follows, so a stale one does not go unread, it
actively talks a conversation out of a capability sitting in the same tool list.

**The rule that follows:** a test over prose asserts the *capability*, not the wording. The import
step's test now checks that the step names `statement_preview` and `import_statement`, which is a
claim that goes false the day either tool is renamed or removed, rather than a string match that
survives the feature changing underneath it.
