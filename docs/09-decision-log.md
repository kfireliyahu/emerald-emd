The history was rewritten once, on 2026-10-15, and origin is the private kfireliyahu/emerald-emd from that day: 712 commits under one identity, no denylist term or old address in any object, the tree at HEAD unchanged; the old repository is never pushed to again, and what still holds the old history is the maintainer's to delete
type: log
project: Emerald
---

# Decision log — the core

Append-only. Never edit a past entry; supersede it with a new one that references it.
Format: date · decision · rationale · alternatives rejected · consequences.

**How this file is organised.** The index below carries every decision that governs **the
engine** — the document, the shell, the intake ladder, the model contract, the plugin harness,
the UI system. Entries for the milestones still open are written out in full further down; a
closed milestone's entries leave this file, and its `decision` rows in `docs/memory.emd` are the
record (`format_rows decision search:"…"`). The long-form entries of earlier milestones are kept
privately and are not in the repository (D-495).

**The ledger pack's decisions are indexed separately**, in
[`packs/ledger/decisions.md`](./packs/ledger/decisions.md). The two indexes are two *views* of
one record: nothing was split, copied or rewritten, so every D-number stays findable from
whichever side you come at it. A handful of entries written during a finance milestone are
indexed here rather than there, because the rule they set turned out to be the engine's — the
reading traps of D-142 to D-153, the confirm surface of D-205 and D-206, the review phase of
D-198.

**Writing a new decision:** append it to the *Open milestones* section below and add its row to
the index. When a milestone closes, `node scripts/archive-decisions.mjs` moves its entries out of this
file in the same commit: its index rows name the milestone, and every Markdown link to them becomes its text;
`npm run docs:check` fails until it has. **Numbering continues** across both
indexes — the next decision is the next number, whichever half it belongs to.

---

## Index

Every core decision, newest at the bottom. "Where" is its milestone, or *below* while the entry is
written out here.

| # | Date | Decision | Where |
|---|---|---|---|
| D-001 | 2026-08-09 | Kotlin Multiplatform — SUPERSEDED by D-019 | M0–M1 |
| D-002 | 2026-08-09 | SQLDelight — SUPERSEDED by D-020 | M0–M1 |
| D-003 | 2026-08-09 | Money as integer minor units | M0–M1 |
| D-005 | 2026-08-09 | User-defined column mapping — SUPERSEDED then RESTATED | M0–M1 |
| D-010 | 2026-08-09 | Everything inferred goes to a confirmation queue | M0–M1 |
| D-012 | 2026-08-09 | AI is optional, opt-in, bring-your-own-key — **superseded by D-124**, no key and no remote path | M0–M1 |
| D-013 | 2026-08-09 | The user maps the columns; the app only guesses | M0–M1 |
| D-017 | 2026-08-09 | Black-on-white minimal UI with functional motion only | M0–M1 |
| D-018 | 2026-08-09 | File import is the architecture, not a stopgap | M0–M1 |
| D-019 | 2026-08-09 | Desktop web app, not a mobile app | M0–M1 |
| D-020 | 2026-08-09 | SQLite in the browser via sql.js, database as a file | M0–M1 |
| D-021 | 2026-08-09 | Document model — your data is a file you own | M0–M1 |
| D-022 | 2026-08-09 | IBM Plex Sans + IBM Plex Sans Hebrew, embedded | M0–M1 |
| D-023 | 2026-08-09 | Date-only values are calendar parts, not `Date` + date-fns | M0–M1 |
| D-024 | 2026-08-09 | The sql.js wasm is compiled into the bundle, not fetched | M0–M1 |
| D-025 | 2026-08-09 | A CSV has no cell types, so none are invented | M0–M1 |
| D-026 | 2026-08-09 | The step ladder is retired; the roadmap is the plan | M0–M1 |
| D-027 | 2026-08-10 | A file is recognised by an aligned header signature, not a stored row | M0–M1 |
| D-028 | 2026-08-10 | The staging area holds a shaped draft, not a blob | M0–M1 |
| D-030 | 2026-08-10 | A real theme toggle, and motion that smooths rather than sits still | M0–M1 |
| D-031 | 2026-08-10 | Upsert-on-signature survives the mappings screen, and duplicate is its exception | M0–M1 |
| D-087 | 2026-08-22 | Zero and unknown are different, and only the caller knows which | M6 |
| D-089 | 2026-08-22 | A gap in a bar chart has to be drawn as nothing | M6 |
| D-090 | 2026-08-22 | An absent figure has to say why it is absent | M6 |
| D-091 | 2026-08-23 | A detail has to add up to the figure above it | M6 |
| D-092 | 2026-08-23 | A review queue you have to empty by hand is the plugin handed back | M7 |
| D-093 | 2026-08-23 | The plugin wraps, and the one thing it could not borrow was a read-only question | M7 |
| D-094 | 2026-08-23 | Read-only is a mode SQLite enforces, not a promise the plugin makes | M7 |
| D-095 | 2026-08-23 | A shaped tool is a capability; a general query is all of them | M7 |
| D-096 | 2026-08-23 | The safest write in the plugin is the one that makes a file that does not exist | M7 |
| D-097 | 2026-08-23 | The second front end is what found the rule in the wrong layer | M7 |
| D-098 | 2026-08-23 | A preview you cannot write from, a copy you can find, a label you cannot lose | M7 |
| D-099 | 2026-08-23 | A rule keeps firing, so a dry run is not enough of a gate | M7 |
| D-100 | 2026-08-23 | The importer runs in Node, so ingestion was the tool set, not the parser | M7 |
| D-101 | 2026-08-23 | The way to reach everyone is the app's own AI, not somebody else's client | M7 |
| D-102 | 2026-08-23 | Deferred: the in-app AI product is a bigger product, and a bank-connected budgeting subscription's | M7 |
| D-103 | 2026-08-23 | A save is a claim about a file you last saw minutes ago | M7 |
| D-104 | 2026-08-23 | A backlog that hands back the same forty names is a conversation with no memory | M7 |
| D-106 | 2026-08-24 | Nothing measured it is not the same as it measured nothing, and neither is a verdict | M6–M7 |
| D-109 | 2026-08-24 | A question no tool answered, answered the way D-095 said to: a twenty-first tool | M6–M7 |
| D-110 | 2026-08-24 | The round trip was the bill, the gate was in the wrong place, and nothing said what the helper was for | M6–M7 |
| D-114 | 2026-08-24 | The write gate is prose, and prose holds only in Claude Code | M9 |
| D-115 | 2026-08-24 | The document-based app gets to open its own documents: a desktop shell | M9 |
| D-117 | 2026-08-25 | The app is called Emerald, the pitch is the tool rather than the ledger, and green stays a signal | M9 |
| D-118 | 2026-08-25 | Ten years of data measured, no Web Worker, and the one read that was loading the ledger into JS | M6.5 |
| D-119 | 2026-08-25 | Two CSVs, a byte-order mark, and a merchant name that is a formula | M6.5 |
| D-120 | 2026-08-25 | The rulepack learns the three brands, the backlog stops printing spending, and a statement is not an instruction | M6.5 |
| D-122 | 2026-08-25 | A model is handed context when it is chosen, and the Israeli parts are found rather than assumed | M9 |
| D-123 | 2026-08-25 | The rename lands, and the mark is the one green that is not a signal | M9 |
| D-124 | 2026-08-25 | The app is free, the download is unsigned, and nothing inside it reaches the network | M9 |
| D-125 | 2026-08-25 | Emerald becomes the accent, and the two greens are separated by role rather than hue | M9 |
| D-126 | 2026-08-25 | The shell opens a window, and the app it opens has not changed a line | M9 |
| D-127 | 2026-08-25 | The document becomes a real file, the save becomes a rename, and the app stops waiting for focus to ask | M9 |
| D-128 | 2026-08-25 | The app opens its own documents, the recents list is what grants them, and the window learns to close | M9 |
| D-129 | 2026-08-25 | Two installers, two icons cut from the mark, and the one line that finally registers the extension | M9 |
| D-130 | 2026-08-25 | The sidebar comes back, because the premise it was rejected on was a browser tab | M9 |
| D-131 | 2026-08-25 | The closing pass, and the half of it a script can do | M9 |
| D-132 | 2026-08-26 | A model produces the mapping template and never the values, and two things stay out of its reach | M9 |
| D-133 | 2026-08-26 | The single file is retired, and three of the four rules it enforced go with it | M9 |
| D-134 | 2026-08-26 | The page never reaches a runtime, the main process does, and loopback is a predicate | M10/M11 |
| D-135 | 2026-08-26 | The provider is a machine preference, and a chosen model is checked rather than assumed | M10/M11 |
| D-136 | 2026-08-26 | The answer's shape is a grammar, the stream is what makes a ceiling enforceable, and every way of stopping is a result | M10/M11 |
| D-137 | 2026-08-26 | A task is what a host can do that a conversation cannot, and the model answers with a line number because a grammar truncated a Hebrew label | M10/M11 |
| D-138 | 2026-08-26 | The slip transcribes, and it proves itself twice — but only where an equation runs | M10/M11 |
| D-139 | 2026-08-26 | The template is stored against the document's own words, and a version chain is what makes re-deriving safe | M10/M11 |
| D-140 | 2026-08-26 | The confirm surface draws the difference between what the slip proved and what only a person can check | M10/M11 |
| D-141 | 2026-08-27 | A payslip is a PDF, so the app reads one — pdf.js on the main thread, and the lines are rebuilt from glyph positions | M10/M11 |
| D-142 | 2026-08-27 | The first real payslip: a page is panels, not lines, and some fonts carry shapes with no record of what they say | M10/M11 |
| D-143 | 2026-08-27 | A boxed total's name and figure are two lines, and a font is judged run by run | M10/M11 |
| D-144 | 2026-08-27 | When a document lies about its own text, the font that drew the shapes is asked instead | M10/M11 |
| D-145 | 2026-08-27 | A deduction row's name is the user's answer, kept against the format rather than asked every month | M10/M11 |
| D-146 | 2026-08-27 | A document that states no encoding at all is read from the order its glyphs are stored in | M10/M11 |
| D-147 | 2026-08-27 | The page says what the figures are and a picture of it says what the words are | M10/M11 |
| D-148 | 2026-08-27 | The formats are a screen, and a wrong match is a click rather than a dead end | M10/M11 |
| D-149 | 2026-08-27 | A fund report is the same document as a payslip, and its proof is a third state | M10/M11 |
| D-150 | 2026-08-27 | A statement's columns are a proposal on the grid, asked for rather than offered | M10/M11 |
| D-152 | 2026-08-27 | The first real fund report: the movements block is exhaustive, and what nothing checks needs a person | M10/M11 |
| D-153 | 2026-08-27 | A deposit table is anchored by its heading and read by shape, and the salary month is what it is for | M10/M11 |
| D-154 | 2026-08-28 | A button may look pressable, and the only thing that can judge it is a person | M13/M14 |
| D-155 | 2026-08-28 | The app saves the document, and the dirty dot stops being a warning | M13/M14 |
| D-156 | 2026-08-28 | The document is a `.emd`, and there is exactly one extension | M13/M14 |
| D-163 | 2026-08-28 | Transcribing a document takes the window, and a flow says so itself | M13/M14 |
| D-164 | 2026-08-28 | Eight reports are a stack, not eight sittings — and dedupe is an ordering as well as a key | M13/M14 |
| D-165 | 2026-08-28 | The movements block is exhaustive, and a line is in it once | M13/M14 |
| D-167 | 2026-08-28 | A figure animates when it changes in front of you, and never when it merely appears | M13/M14 |
| D-168 | 2026-08-28 | The text is made out of the placed lines, so a highlight cannot point at the wrong row | M13/M14 |
| D-170 | 2026-08-28 | A screen four other screens have to point at is not a setting | M13/M14 |
| D-171 | 2026-08-28 | A read belongs to the app, not to the screen that started it | M13/M14 |
| D-172 | 2026-08-28 | A month reads as a month, and the stored form does not move | M13/M14 |
| D-173 | 2026-08-28 | The app's first context menu, and it is on the row rather than on the value | M13/M14 |
| D-178 | 2026-08-29 | A price may be fetched, on purpose and never by default — the page's rule does not move | M16–M17 |
| D-198 | 2026-09-04 | The review is a phase of its own, per milestone, and what a unit leaves it is written down | M16–M17 |
| D-205 | 2026-09-05 | Every figure a reader produces is an editable field on the confirm surface, and what is edited is what is written | M16–M17 |
| D-206 | 2026-09-05 | The same shape on the other three readers, and a reading's arithmetic is a function rather than a fact it stated once | M16–M17 |
| D-208 | 2026-09-07 | The reading vocabulary is the fault rather than the reader, and the investments structure is the maintainer's to redraw | M16–M17 |
| D-209 | 2026-09-07 | Emerald is an engine with four layers, and the line is that a format declares what a document says while code computes what it means | M19 |
| D-210 | 2026-09-15 | A vault of recipes validates the engine against a domain that is not money, redraws the line at stateless-and-relational, and adds provenance as a layer | M19 |
| D-211 | 2026-09-15 | The engine gets its thesis: it is where what a person and a model worked out goes to stay true, reading is one adapter, and the ledger is a pack enabled by default | M19 |
| D-212 | 2026-09-15 | The reading vocabularies move into the document, and the list stays closed at the moment the model is asked | M19 |
| D-213 | 2026-09-15 | A role can be added where the gap is discovered, and every check moves from what the build shipped to what the document declares | M19 |
| D-214 | 2026-09-15 | Three arrows are the spec, the spine is scratched rather than the repo, and a declared table needs a reconciler rather than a migration chain | M19 |
| D-215 | 2026-09-15 | Emerald is the domain layer between a person and a model, prior structure is a dial rather than two adapters, and a format has to be able to come into existence | M19 |
| D-216 | 2026-09-15 | A format is declared in markdown and compiled to a real table, and the reconciler refuses four things rather than guessing | M19 |
| D-217 | 2026-09-15 | A declaration generates a tool's vocabulary rather than the tool list, and the surface stops only adding where nothing else can edit | M19 |
| D-218 | 2026-09-16 | The ledger becomes a pack and the orientation re-centres on the engine; the docs move and the code does not | M19 |
| D-219 | 2026-09-16 | A format is edited in a form, the markdown becomes an import and an export, and a problem is drawn beside the field that caused it | M19 |
| D-220 | 2026-09-17 | A format is declared from the conversation, and the tool creates but never alters | M19 |
| D-221 | 2026-09-17 | A format is worked out from an example, and the grammar it comes back in has no numeric leaf | M19 |
| D-222 | 2026-09-17 | Identities: a `CHECK` says what cannot be stored, an identity says what should add up | M19 |
| D-223 | 2026-09-17 | The engine owns dimension and conversion; a factor that crosses a dimension is a column | M19 |
| D-224 | 2026-09-17 | Links, and the aggregate across one — one hop out, one hop back, and no traversal | M19 |
| D-225 | 2026-09-18 | A quantity carries its own unit per row, and a conversion crosses a dimension through a declared ratio | M19 |
| D-226 | 2026-09-18 | Intake targets a declared format: a reading is a mapping onto its keys, and the proof is the document's own | M19 |
| D-227 | 2026-09-18 | The engine gets its own surface, and the pack is staged behind it | M20 |
| D-228 | 2026-09-18 | The staging flag is per machine, filters only what is offered, and moves the root | M20 |
| D-229 | 2026-09-18 | A format's rows are a screen, the form checks nothing of its own, and a verdict is drawn before the row exists | M20 |
| D-230 | 2026-09-18 | A format begins at three doors, and the app's worked example stops being one domain | M20 |
| D-231 | 2026-09-18 | The nine types get a glyph and a sentence, written once and read by both surfaces | M20 |
| D-232 | 2026-09-18 | An identity is drawn as a balance, and the same balance draws the verdict | M20 |
| D-233 | 2026-09-18 | A connection is a drag between two endpoints, and the ports carry the direction | M20 |
| D-234 | 2026-09-18 | Parity is derived from the writes both halves share, and a gap carries the proof it is still open | M20 |
| D-235 | 2026-09-19 | Intake gets its tool half: the dry run is the preview, and a link a caller names is checked | M20 |
| D-236 | 2026-09-19 | An identity is not an equation: it is one column, and whether the others work it out | M20 |
| D-237 | 2026-09-19 | Declaring a format is a walk of four steps, and a format that exists is added to or removed | M20 |
| D-238 | 2026-09-20 | Emerald is Excel that will not let you be wrong quietly — the ledger is the proof, and the engine's finish line is D-214 | M22 |
| D-239 | 2026-09-20 | An engine-only server: the definitions are the bill, the filter is on what is offered, and it is an argument rather than document state | M22 |
| D-240 | 2026-09-20 | Four formats hold this project's memory: a link resolves by id and not by name, and the proof machinery is idle exactly as predicted | M22 |
| D-241 | 2026-09-20 | A link is read back as a name, the default order is the column a row is named by, and the rule for both had four copies | M22 |
| D-242 | 2026-09-20 | *Won't let you be wrong quietly* is two mechanisms and most formats only get the first | M22 |
| D-243 | 2026-09-20 | A repo's memory is the second crowd, and the markdown is rendered from the document rather than replaced by it | M22 |
| D-244 | 2026-09-20 | The unit is the serializer, not the file — a git filter and a generated markdown are the same work plumbed two ways | M22 |
| D-245 | 2026-09-20 | A serialized row is a block named by what it is called, the id is not written, and the empty string is the one value a tool and a table disagree about | M22 |
| D-246 | 2026-09-20 | A document may be text or SQLite bytes, chosen per file — which retires the rendered file, the git filter and the question between them | M22 |
| D-247 | 2026-09-20 | A text document's row ids are derived from its rows, because a random one is stale before the caller can use it | M22 |
| D-248 | 2026-09-23 | A blank sheet is a door with no steps: types are guessed from the cells, the press says nothing has to add up, and it adds no write | M23 |
| D-249 | 2026-09-23 | Tools first, the ledger second, the development pack third, and every screen waits for one UI milestone — parity keeps the list of what it owes | M23 |
| D-250 | 2026-09-23 | UI before the development pack: M26 is the base UI, M27 is the first pack after the ledger, and its views are what it is for | M23 |
| D-251 | 2026-09-23 | A missing tool is owed or refused, a missing screen is derived, the ledger is a ratchet, and a proof follows imports | M24 |
| D-252 | 2026-09-23 | The ledger needs eleven things from the engine and none is a new shape: polymorphic references are several links with at most one set, reconciliation is declared, and the rest is code | M24 |
| D-253 | 2026-09-23 | A conversation connects two formats that exist, and it only ever adds | M24 |
| D-254 | 2026-09-23 | A conversation adds columns and identities, and removes a whole format no other refers to — a tool, not a refusal | M24 |
| D-255 | 2026-09-23 | A column may be unique: an index the reconciler owns, refused over repeats, and a write that would repeat names the row that holds the value | M24 |
| D-256 | 2026-09-23 | A link may be written as its target's name when that name is unique, and a batch may name its own rows | M24 |
| D-257 | 2026-09-23 | A figure to fixed places is its own type, stored as a whole number and written as a string; a month and a moment are types; a ratio is a dimension | M24 |
| D-258 | 2026-09-24 | A closing message ends with what's next, and asks the maintainer to try something only when it really should be tried | M24 |
| D-259 | 2026-09-24 | A row constraint is one of three sentences, stored as the sentence and compiled to a pair of triggers the reconciler owns | M24 |
| D-260 | 2026-09-24 | An aggregate may fold only the rows that match: one enum or boolean, one hop at most, one member | M24 |
| D-261 | 2026-09-24 | A column of a file fills a link by the target's unique name, exactly, or the line is refused | M24 |
| D-262 | 2026-09-24 | A reading writes one header row of another format, read from positions, and every line links to it | M24 |
| D-263 | 2026-09-24 | A row other rows link to is not removed: the delete is refused, naming what links to it | M24 |
| D-264 | 2026-09-24 | A pack seeds rows by name, and a row is the pack's only while its record says so | M24 |
| D-265 | 2026-09-24 | A pack is declarations, seeded rows and code, and its code writes SQL only against the tables it declares | M25 |
| D-266 | 2026-09-24 | The ledger is on per document, and its seeds wait for the tables they replace | M25 |
| D-267 | 2026-09-24 | Three kinds of logic become declarations — a rollup by period, the latest by an order, and a matching rule — and the rest stays pack code | M25 |
| D-268 | 2026-09-24 | The conversion keeps a row's id, renames a person's clashing name, and the reference tables move first | M25 |
| D-269 | 2026-09-24 | A pack's formats are read anywhere and written only through the pack | M25 |
| D-270 | 2026-09-24 | Unique across several columns is a fourth row constraint, `one row per`, compiled to a unique index | M25 |
| D-271 | 2026-09-24 | A rollup by a month is a fifth table of the declaration, one sentence compiled to one `GROUP BY` | M25 |
| D-272 | 2026-09-25 | `latest` and `earliest` are aggregate kinds that pick one row by an order column, and a tie is unchecked | M25 |
| D-273 | 2026-09-25 | A matching rule is a rule set declared on the rule format, applied on a write of the target and on demand, and never over a person's value | M25 |
| D-274 | 2026-09-25 | A pack's ownership is kept in the document, and the lock sits in the generic callers | M25 |
| D-275 | 2026-09-26 | Transactions and statements move, an import is a `statement` every line links to, and intake is a unit of its own | M25 |
| D-276 | 2026-09-26 | The ledger moves; old documents' data does not come with it | M25 |
| D-277 | 2026-09-26 | Intake moves: the importer's mappings and staged rows are pack formats | M25 |
| D-278 | 2026-09-26 | Holdings, investments and FX move; a trade outlives its position | M25 |
| D-279 | 2026-09-26 | Savings, debts and purchase plans move; a payment found in a transaction links it | M25 |
| D-280 | 2026-09-26 | Funds move, and the ledger declares its first identity | M25 |
| D-281 | 2026-09-26 | Paychecks, splitting and fixed expenses move; net against gross is the paycheck's identity | M25 |
| D-282 | 2026-09-28 | The ledger keeps no table of its own, and is at the front door again | M25 |
| D-283 | 2026-10-01 | M25 closes, and investments leave the ledger whole | M25 |
| D-284 | 2026-10-01 | M26's shape: short verbs, a format's page is a sheet, an entry is a view the format has, and the graph keeps its positions | M26 |
| D-285 | 2026-10-01 | One document is one file; a way out is an export, and a way back in is an import that checks | M26 |
| D-286 | 2026-10-01 | A fact is written once: the unit row is the record, a brief names its files, and the maintainer sees a unit before it is built | M26 |
| D-287 | 2026-10-01 | A milestone is driven: one session relays, a fresh subagent builds each unit, and it stops for the maintainer where a unit needs judging | M26 |
| D-288 | 2026-10-01 | The formats list is cards: the card opens, its other actions are icons, and the corners are square on trial | M26 |
| D-289 | 2026-10-01 | A format's page is a sheet: column widths are kept in the document beside the declaration, and a paste is the tool's batch | M26 |
| D-290 | 2026-10-01 | A format is changed on its sheet: a rename is asked for and keeps its values, and a cell's choices are the app's own list | M26 |
| D-291 | 2026-10-01 | The connections graph is a canvas whose bubbles stay where they are put, and a pack is one bubble until opened | M26 |
| D-292 | 2026-10-01 | A reader is a format's accepted readings grouped by header; files are read in bulk, each by the reader that fits, and a reconciled file is ticked but never written past review | M26 |
| D-293 | 2026-10-01 | A reader keeps its file's column order and follows a moved column by name; it can be renamed and forgotten; a failed check names its lines | M26 |
| D-294 | 2026-10-01 | An entry is a page: a view the format has, its columns in order, each drawn by an input chosen per format and kept beside the declaration | M26 |
| D-295 | 2026-10-01 | The MCP screen reads a plain-words catalog the renderer can import, pinned name for name to the server's own definitions by a test | M26 |
| D-296 | 2026-10-01 | An entry page is headings over inputs, and its order is the view's — dragged, kept beside each column's input, never the declaration's | M26 |
| D-297 | 2026-10-01 | M26 closes on the maintainer's word, with five screen trails carried rather than built | M26 |
| D-298 | 2026-10-01 | M27 is six units, the engine's link risk before its views, and the live roadmap reads while a session writes | M27 |
| D-299 | 2026-10-01 | The development pack is the memory's five declarations, with no seeds and no owner, and `unit.milestone` stays text until `match` reads a link by name | M27 |
| D-300 | 2026-10-01 | A link can name several rows: `links` is a thirteenth type kept in a member table, and `match` takes a link by its target's name | M27 |
| D-301 | 2026-10-01 | A view is a line the pack declares beside its formats, and the first kind is a board: lanes by an enum, a card by its name and the columns that say `card` | M27 |
| D-302 | 2026-10-01 | A roadmap is rows in the order of a number with the rows that name each folded beneath, and a page is one row with its links read one hop each way | M27 |
| D-303 | 2026-10-01 | A ready view is rows in a ready member whose own links name nothing still open, and start_here answers every question a document's views declare in one call | M27 |
| D-304 | 2026-10-01 | A unit is claimed by ref on condition, plugin writes take a lock, and a clean window follows the disk | M27 |
| D-305 | 2026-10-01 | A document keeps a pack by its own test, the development pack only whole, and a kept pack with views is drawn in the rail from them | M27 |
| D-306 | 2026-10-01 | The views are drawn from the approved mockup: a timeline roadmap, motion only for a change, one theme, and accent on live work | M27 |
| D-307 | 2026-10-01 | M27 closes on the maintainer's word, and M28 gets the new design on the ledger's screens, mockup first | M27 |
| D-308 | 2026-10-02 | Investments leave the ledger: the pack retires what it no longer declares, `exchange_rate` stays, and the price socket goes | M28 |
| D-309 | 2026-10-02 | Money moved to something you own is not spent: a transaction a person's declared link names is saved, whatever its category | M28 |
| D-310 | 2026-10-02 | Payslips are read in bulk on Paychecks: a slip's labels choose its reader and its own arithmetic is the fit; the ledger's readers leave Settings for the screens they feed | M28 |
| D-311 | 2026-10-02 | A stored reader whose labels drifted still reads a slip its figures close on; the batch is the store's, not the screen's | M28 |
| D-312 | 2026-10-02 | The frame every screen shares is a tree rail, a split-tile button and the emerald indicator, and Paychecks is one month with three ways between months | M28 |
| D-313 | 2026-10-02 | Home is Month and Year, statements are read in a batch with no review screen, and the four flows carry their own colours on Home's figures | M28 |
| D-314 | 2026-10-02 | Category colours are eleven richer hues drawn as dots beside the name, and none of them is a flow colour | M28 |
| D-315 | 2026-10-02 | Transactions is one page with By merchant and All rows, a row has one menu, Categories is a list and a panel, and a conversation can do all of it | M28 |
| D-319 | 2026-10-03 | Plan is one page: each fixed expense has its own say per plan, a divider trades between its neighbours, a bucket points at six things and wears the colour of what it points at | M28 |
| D-320 | 2026-10-03 | The plan's bar can turn into a ring: one set of outlines, two places for each point, and a preference that is the viewer's | M28 |
| D-321 | 2026-10-03 | A change to a bucket flows only to the right, and a drag snaps to what the bucket is written in | M28 |
| D-322 | 2026-10-03 | Plan deletes buckets and plans, a bill outside the month says so, the comparison covers fixed expenses, and went out is fixed plus the rest | M28 |
| D-323 | 2026-10-03 | Wealth is four places, and a goal's monthly amount is the Plan bucket that points at it | M28 |
| D-324 | 2026-10-03 | A goal reads its bank deposits from one Money moved category, a deposit is derived, set aside or was already there, and the cushion is the Emergency goal | M28 |
| D-327 | 2026-10-03 | A category's target is its Plan bucket: one figure, read from the plan in use for the month, shown on Home as spent / budget | M28 |
| D-326 | 2026-10-03 | Wealth's last slice: a goal can be paused, set-aside money is asked about after 90 days, a fund can carry an agreed return, a split can be suggested, and Points at makes things in place | M28 |
| D-325 | 2026-10-03 | Accounts carry an opening balance that the last statement checks, Debts is the deciding table (no rate, so plain addition), and Funds holds Fee impact as a section and the deposit check as a column | M28 |
| D-328 | 2026-10-03 | Wealth is rebuilt from its mockup's source; a typed goal or debt amount comes from Everything else; the cushion can count Plan's spending buckets | M28 |
| D-329 | 2026-10-03 | Moved against planned counts only the months a goal was taking money: a paused goal is not compared, and the window starts with the goal's first deposit | M28 |
| D-330 | 2026-10-03 | Guide me replaces the ledger's onboarding: a pack declares its steps, a dialog points at the real screens, and a step ticks itself when the document shows it done | M28 |
| D-331 | 2026-10-03 | One editor makes a format and changes it: a new format is the editor on an empty one, the walk and the blank sheet go, and what has to add up is a named band | M29 |
| D-332 | 2026-10-03 | Columns move: the order is the declaration's, a header moves by its grip with a pointer or the arrows, and moving the first text column says the entries are called by another | M29 |
| D-333 | 2026-10-03 | A percent column: millionths of the whole as an integer, entered and shown as 12.5%, read by an identity as its exact fraction, and a money side rounded to the agora, halves away from zero | M29 |
| D-334 | 2026-10-03 | A derived column: an identity's expression producing a value, compiled by the engine into one SQL view per format from the parsed tree, never stored and never editable | M29 |
| D-335 | 2026-10-03 | A time-of-day column, and `end - start` of two times, dates or instants as a span in hours or days, two times wrapping at midnight | M29 |
| D-336 | 2026-10-03 | A text document checks every declaration against all the others, so formats that point at each other reopen | M29 |
| D-337 | 2026-10-03 | Two exports of one bank are one account: a file whose rows another account already holds stops and says so, the mapper offers the existing accounts first, and a reader learns its account on first use | M28 |
| D-338 | 2026-10-03 | A queued file comes out before Write, by its × or Delete, and the window's drop overlay lets go in the capture phase | M28 |
| D-339 | 2026-10-04 | One batch makes its accounts once: every sheet is judged against the sheets before it, the mapper offers the accounts the batch is about to make, and a reader drawn for one file reads the files waiting behind it | M28 |
| D-340 | 2026-10-04 | Deleting a category moves whatever still uses it to a category of the same kind first, and is refused when there is none | M28 |
| D-341 | 2026-10-04 | Use for the month writes no planned deposit into a goal real money already feeds; the ones already written are left for the person | M28 |
| D-342 | 2026-10-04 | A category's group is chosen on the top-level category and inherited below it; Plan's buckets sit under their category's group, read every time | M28 |
| D-343 | 2026-10-04 | Add writes or says which row and cell stops it: the table is asked before the write, a column whose table drifted from its declaration is rebuilt while empty, and a refused foot row stays marked until written | M29 |
| D-344 | 2026-10-04 | A cell is read as it is typed and shows its reading while typed: 87, 87% and 0.87 are 87% and 1 is 1%, a time takes either clock, and the document keeps the currency a new amount starts in | M29 |
| D-345 | 2026-10-04 | A new format asks its name alone first; the sheet marks only the column the panel is open on; a saved column greys out *worked out* with the reason; and a format with no identity is created without a *Nothing does* | M29 |
| D-346 | 2026-10-04 | Worked out and must add up are offered side by side with one time example each; a formula field offers the format's names and marks the ones it knows in positive; a worked-out column is resized like any other and drawn on surface | M29 |
| D-347 | 2026-10-04 | A format sheet header's hidden controls take no width, so a narrow column shows its name; a timing assertion is held to the load it ran under, and a test's default budget is fifteen seconds | M29 |
| D-348 | 2026-10-04 | Groups and top-level categories are one tree, three levels deep: a heading is a top-level category, and a budget on any category counts everything under it | M28 |
| D-349 | 2026-10-04 | A total may fold a worked-out column, as each row shows it; a total of money carries its currency, and two currencies in one are no total | M29 |
| D-350 | 2026-10-04 | A link may be found by a date: written on a write while it is empty, stored as if picked, refused by name when no row or two match, and never over a person's link | M29 |
| D-351 | 2026-10-04 | A fold is called a total wherever a person reads it, a total of money takes no unit, and the link-and-total gesture starts from either end | M29 |
| D-352 | 2026-10-04 | The connection window says what will be true in plain words: belongs to one… / has many…, one/many marks on the line, a headline built from the answers, and a total that opens on a suggested name | M29 |
| D-353 | 2026-10-04 | A link found by a date is applied to the rows already there only when asked: apply_rules with link, and Apply beside Match by date, filling empty links and never a set one | M29 |
| D-354 | 2026-10-04 | A place links to an account, never merges with one: holding_place.account and the account's own cash holding made with it, and an account that holds things read as HOLDINGS beside a stored CASH | M30 |
| D-355 | 2026-10-04 | A row that names a holding is cash turning into it inside one account: transaction.holding and quantity, counted in no flow, and the holding's quantity a declared sum of its rows | M30 |
| D-356 | 2026-10-04 | A transfer between two of your own accounts is one pair: matched by amount and date, suggested on every commit, answered once, and moved at the ordinary end and held at the end that holds things | M30 |
| D-357 | 2026-10-04 | A goal is fed by one source: a Money moved category or the rows that name its holding, never both, and what a holding's rows put in is checked against a printed cost basis | M30 |
| D-358 | 2026-10-04 | A holding is worth its latest reading: a dated reading transcribed from a statement, growth derived from it and keyed by it, quantity × price a check only, and nothing on an account that holds things is income or spending | M30 |
| D-360 | 2026-10-04 | What is in the bank is the ticked accounts' latest statements, split between the goals saved there and the cushion as what is left; parts beyond the balance are a failed check, in the whole and per account, never clamped; the Emergency goal is no longer the cushion | M30 |
| D-361 | 2026-10-05 | In the bank leaves out what an account that holds things holds, and net worth keeps it; Home's Saved lists its three parts; the biggest charges are rows went out counts | M30 |
| D-362 | 2026-10-05 | Every bank account and cash has its place, named as it, and its own Cash — made with the account and held on open; a place is not re-pointed between accounts in one step; a goal's money in a bank account's own Cash is inside its statement and counted once | M30 |
| D-363 | 2026-10-05 | A goal asks one question, where is the money; the answer decides the rest — an account or a place kept by hand asks how much is already there, a holding bought by rows is followed; + New… makes a place in the same write; the category feed is the folded advanced choice; the goal form is one write both halves share | M30 |
| D-364 | 2026-10-05 | A goal whose money is a bank account's own Cash can count the confirmed transfers into it: ticked under the account's answer, off by default; arriving is a deposit, leaving a withdrawal, after the latest Was already there; a third feed, one goal per account, and a pair it reads is no category's | M30 |
| D-365 | 2026-10-05 | A holding with a reading is worth its latest reading wherever it is shown, whether or not a goal follows it; growth is the reading less what went in by its day; the Money map's unseen figures go; an account's bare place goes with it | M30 |
| D-366 | 2026-10-05 | Net worth is everything owned, each once: every holding not liquid and not inside a statement counts on Overview, as it already did in Home's net worth and the savings tool | M30 |
| D-367 | 2026-10-05 | Every question the app has waits in one list at the top of Home and is answered there where the answer is a click or two; the notice bar is one count pointing at it; a month with no pay and a card charge with no statement get an answer of their own | M31 |
| D-368 | 2026-10-05 | Read it keeps the reader, so a statement's columns are mapped once; a statement dropped on a document without the ledger is held and offered one; the empty window says which button keeps money; reader is the one word for reader / mapping / layout / template | M31 |
| D-369 | 2026-10-05 | 50/30/20 lands on the person's top-level categories, each share divided by what went out under them, asking only about headings it cannot place; with no payslip, take-home pay is the salary that came in; a budget set with no plan makes the plan | M31 |
| D-370 | 2026-10-05 | A month's plan is a row, given with a checkbox and kept when the plan is edited; the comparison is the bar itself; a 50/30/20 plan's buckets remember their share | M31 |
| D-371 | 2026-10-05 | Every bank account and cash counts toward the cushion until it is unticked; with no bills the In the bank card tracks them in place, and Plan's cushion line sets the months there | M31 |
| D-372 | 2026-10-05 | A form makes what it needs in place: a select whose last option is + New…, and the category picker always offers it | M31 |
| D-373 | 2026-10-05 | One way to make a rule from a row: the offer, which matches by contains, files the rows already here by default, and asks for its category | M31 |
| D-374 | 2026-10-05 | Putting a pane away steps back to the list's own history entry rather than pushing a new one; Back and Forward arrows by the document's name; Open recent beside Open; the window never scrolls as a page | M31 |
| D-375 | 2026-10-05 | One name for one thing: reader, Where the money is, left out of totals, card payment, bill, and a bucket is for something; Wealth's first tab is Net worth and its accounts section Balances, so Settings › Accounts is the one screen called Accounts | M31 |
| D-376 | 2026-10-05 | A bank or cash account's own place adds up to its statement: each goal saved there is a row with its part, and its own Cash is what no goal has taken; parts beyond the statement are a failed check; nothing stored, and no total moves | M30 |
| D-377 | 2026-10-05 | A link that stops being a card payment leaves the bank row's left-out-of-totals flag as it is; a written payslip runs the same payroll sync from a tool as from a screen | M36 |
| D-378 | 2026-10-05 | Every plugin open brings the ledger up to what this build declares, in memory, and a write saves it with its change; no repository probes for an older shape, and an older text document is refused from its header | M36 |
| D-380 | 2026-10-05 | A filter can say is not, is one of and is empty; the ledger's declared spending is the one rule for what counts, and the person's left-out flag is only theirs | M36 |
| D-381 | 2026-10-05 | A worked-out column reads the latest; a holding's worth is declared, and a goal's feeds are worked out on read, never stored | M36 |
| D-382 | 2026-10-05 | The ledger declares its waiting questions as start views — transfers, card settlements and payments to confirm — and Home counts what they find; a start view's `is` takes true or false on a boolean | M36 |
| D-383 | 2026-10-05 | Net worth is one figure — everything owned, each once, less what is owed — read by Overview, Home and the savings tool from the declared parts plus the statements | M36 |
| D-384 | 2026-10-05 | A bank account's own cash is in no place: a place is an account's because the account's own cash is in it, holding_place.account goes, and a required column made optional keeps its values | M36 |
| D-385 | 2026-10-05 | Net worth is one table — one row per account or place, then the funds and the debts, adding up to netWorth; the cushion is a column of ticks and a line; an account with holdings is one name; and a bank account's own cash is made with it, never on open | M36 |
| D-386 | 2026-10-05 | A pack can rebuild its own table — it vouches for a column it retired or an enum it re-listed, never a person's format — and the ledger's patches go: HOLDINGS and a bucket's FUND and ACCOUNT are real kinds, the inert plan columns and an Emergency goal's months are gone | M36 |
| D-387 | 2026-10-05 | Fewer places to go: one Readers list beside Read files, which reads fund reports too; Rules beside Categories; the whole cushion on Plan; Plan's header one month control; the deposit check a section of Funds; the waiting list opens the thing; Pays into makes what it needs | M36 |
| D-388 | 2026-10-05 | Shorter forms: a goal asks no kind and no kind of goal goes first in a split; a holding asks name, kind and a fee and works out the rest; a deduction type's flags and Pays into are guesses to confirm; Show archived is in each screen's menu | M36 |
| D-389 | 2026-10-05 | A fund is a holding fed by rows: a report is a reading that may carry its parts, its deposit table is reading_deposit rows, payslip lines are its deposits worked out on read, a month whose employer part never arrived fails by name, and the fund formats, inFunds and the Provident and Study fund place kinds go | M36 |
| D-390 | 2026-10-05 | Nothing personal in the repository or its history: synthetic stand-ins in the tree, a denylist kept outside the repo that a test reads, and the history rewritten once with filter-repo plus a callback for the document stored as SQLite bytes | M36 |
| D-391 | 2026-10-05 | A conversation says what a payslip line pays into: set_deduction_types sets a list of deduction types' Counts as and Pays into through the screen's own write, whole batch or nothing, refusing a target of the wrong kind by name | M36 |
| D-392 | 2026-10-05 | set_deduction_types is the whole Deduction types screen: one list makes, renames, re-kinds and removes types and an order puts them first, through the screen's own writes, with removal refused by name where the screen refuses it | M36 |
| D-393 | 2026-10-05 | The cushion shows under a bank account it lives in, read-only: that account's Cash, not for any goal is named the cushion's part, and the whole — total, the other accounts, target, above or short — is said once beneath it, from Plan's own reading, with the way to Plan | M36 |
| D-394 | 2026-10-06 | A yes covers the dry run it answered and nothing after it: a batch of the same shape that follows gets its own dry run and its own yes, and fewer stops come from a bigger batch shown once | M34 |
| D-395 | 2026-10-06 | Many files read in one call, each onto its format, in the order their links need: the plan is the write rehearsed in a transaction that is rolled back, written whole or not at all, a line naming a parent that is not there refused by file and line; declare_format takes several formats the same way | M34 |
| D-396 | 2026-10-06 | What is wrong is said without being asked: every read accounts for each line of the file and reports what the engine can see mechanically in the formats it wrote — a link empty where most rows fill it, rows the same in every column, identities failed or unchecked; format_problems and a band on the format's page say it on demand; nothing is guessed that needs a declared rule | M34 |
| D-397 | 2026-10-06 | A total may fold every row of a format, written `every course` in place of a link — one row states a figure (a degree's average) and an identity proves it against all of them; the total lives on a format and is read by its name, so one hop stays a parse rule | M34 |
| D-398 | 2026-10-06 | Several of a list in one column — `enums`, its members rows of a side table whose CHECK names the list, written as a list, matched on one member, and split from a spreadsheet cell only by a separator the reading states | M34 |
| D-399 | 2026-10-06 | A copy from before — a read or batch of 100 rows or more, and anything somebody asks for, first keeps `<name>.before-<when>-<what>.emd` beside the document, the last three apart from the rolling five, and the answer names it; a browser holds it in the page until it is downloaded | M34 |
| D-400 | 2026-10-06 | A folder of Markdown notes is a table — a note a row (`title`, `file`, each frontmatter key, `body`), a link read from `[[name]]` or `[text](file.md)` as the title of the note it names; a link column is guessed when a header names it; and the Read screen reads a file no reader fits by the guess, shown in place | M34 |
| D-401 | 2026-10-06 | One entry view: a row's page is its entry, in the approved direction A — title, a header line, figures as a grid with their verdicts and worked-out columns, long texts as markdown, and what names it on the right; a field writes when it is left, a new entry is a draft until Add, `page/:id` redirects, and the page's `body`/`line` fold into the entry's `markdown`/`header` | M35 |
| D-402 | 2026-10-06 | Show as, per column type: each type has the approved mockup's set of ways, the first its default and the sheet's look — editing follows from the way, a worked-out column takes its result type's ways, `field` and `search` read as no choice, and a text with inline markdown reads as markdown | M35 |
| D-403 | 2026-10-06 | A conversation arranges a view: `arrange_views` takes a list of settings — an entry's Show as, header line and order, a board's lanes, a sheet column's width — dry-run until `commit`, and `formats` reads the arrangement back; the refusals of D-289, D-294 and D-301 are reversed, the canvas's (D-291) stands | M35 |
| D-404 | 2026-10-06 | The Markdown reader's small faults: a note is called by its frontmatter `title` or its file name and its body is kept whole, a hidden file is never a row, the body's `#tags` are an `inline tags` column, `columns` maps a column to `null` and applies over the mapping shown, a fixed currency or unit goes only to rows with an amount, a dry run cuts long text, and an emoji written as a character reference survives a spreadsheet | M38 |
| D-405 | 2026-10-06 | A document keeps the packs it is asked for: `create_document` takes `packs` (omitted, the ledger on the full server and none engine-only), `keep_packs` and the Packs screen's *Keep this pack here* keep one in a document that exists through one `keepPack`; a format the document holds of the pack is completed when it is the pack's and refused, naming the column, when it only shares the name; a document with rows may keep a pack | M38 |
| D-406 | 2026-10-06 | Links in a note's body: `body links` is a list column of the notes a body links to (`[[name]]`, `![[note#section]]`, `[text](file.md)`), each resolved as D-400 resolves frontmatter; guessed onto the one `links` column pointing at the format they resolve into; and **prose, not a required value** — a link naming no row is left out and named in the read's report, the note still read | M38 |
| D-407 | 2026-10-06 | A new document is called `untitled-YYYY-MM.emd`, and New asks first: the title bar has a New beside Save while a document is open, and every New (it, `Ctrl+N`, the palette, the shell's File menu) goes through `requestNew`, which holds the request in a notice — Save, then new · Discard mine, new · Stay here — when there is unsaved work | M38 |
| D-408 | 2026-10-06 | A source read again updates what it wrote, by a key: a note's file name, or the value of the format's unique column the reading fills; a changed line is written over its row, a new one added, and a row whose line is gone named and removed only on request — a row a person edited since is left and named; the row remembers its line beside it (`format_intake_row.source_key`, `written`), and a text document carries what was read in (`readings.md`) | M38 |
| D-409 | 2026-10-06 | Open… asks before it replaces unsaved work: every Open… through the picker goes through `requestOpenFile`, which holds the request in the same notice as New — Save, then open… · Discard mine, open… · Stay here — before the picker shows | M38 |
| D-410 | 2026-10-06 | A note's list items, or a table in its body, are rows of another format: `items` reads a folder's items as a table of their own — `note`, `section`, `position`, then a list item's `item`, `checked`, `figure`, `unit`, `link` and `text`, or the table's own header — each item's `note` filling the link to its note's row by the key that row was written under; an item is keyed by its note and place; and a link to a row of the same read holds its line until the commit draws the row's id, so two notes of one folder that link each other are both filled | M38 |
| D-411 | 2026-10-06 | The tool surface a stranger tripped on: `format_rows` takes an `offset` and hands back the next one, and a total or derived column by name in `columns`; a link names its row by id, by a name exactly one row holds (unique or not), or by columns of that row — `{name, brand}` — exactly one or refused; the full plugin introduces formats first and `document_info` leads with them; a format with no identity needs no flag — `nothing_must_hold` left `declare_format` and no surface refuses its absence; and the first rows written into a document that holds none take a named copy first, whatever their number | M38 |
| D-412 | 2026-10-06 | A conversation changes a format as its sheet does: `extend_format` takes `rename`, `change` and `remove` through the same `adoptFormat` and reconciler, dry-run until `commit`, refused naming the rows where a value would be lost or re-meant; and a list every row fits — a text made an enum, an enum re-listed or made a text — is rebuilt over its rows on any format | M38 |
| D-413 | 2026-10-07 | The showcase is tours over the real app: a drawn pointer walks a workflow a visitor can take over, a tour's steps are rows the document holds, the document is built at build time by the engine's own tools, and one deployed build serves Emerald's page and the maintainer's site through an iframe with parameters | M33 |
| D-414 | 2026-10-07 | A tour's rows are a document of their own, `tours.emd`, made from the committed `tour.format.md` and `tour_step.format.md` as the two parts of a text document and read by the frame through the engine — never inside the document the tour plays; a caption's reading counts from when it came up, and the first play does not reopen what the page just opened; the app is laid out no narrower than 960, the paper beside it on top of that, and drawn scaled below; and `check-tours` plays the frame itself in a hidden Electron window | M33 |
| D-415 | 2026-10-07 | A tour's caption sets the ring moving at once and is read, capped at 3.5 s, before the first click or keystroke; the app is laid out no narrower than 1120, measured from the sidebar the demo shows; `check-tours` fails a row at which the app scrolls sideways; and below 690 the frame is a crop of the app laid out at desktop size, not the whole app shrunk | M33 |
| D-416 | 2026-10-07 | The tour's ring travels on the app — worked out in the app's own pixels each frame and mapped through the iframe as drawn — never by a CSS transition on its place; and a crop starts at 0.75x until the visitor picks a speed | M33 |
| D-417 | 2026-10-07 | An identity is a claim wherever a person or a model meets it, and a worked-out column is computed: Claims and Computed are two headings on the screen, the band over a format's sheet is Claims, `declare_format` and `extend_format` take `claims` and `computed` with `identities` and `derived` still read, and a `.format.md` writes a `claim` table and `claims: none` and still reads an `identity` table and `checks: none`; `identity` stays the code's word | M33 |
| D-418 | 2026-10-07 | The demo is embedded by a contract of three things: `?tour=` picks the tour and `?autoplay=1` plays it, without which the frame holds the tour's first frame — the poster — under one *Watch the tour* control; the frame tells its parent, as `source: 'emerald-demo'` messages, which step is up, a take-over and a Reset, and nothing else; and `check-tours` refuses and fails any request outside the folder. Pages publishes `dist-demo/` from a public repository only, and the first deploy is the maintainer's | M33 |
| D-419 | 2026-10-07 | The demo's poster is the custom tour at the end of its first scene — the card statement open, the Corner Market row outlined, the first caption up — not its first frame | M33 |
| D-420 | 2026-10-07 | The development pack's `unit.claimed_by` is `taken_by`, its values carried over, and a session takes a unit rather than claiming it | M33 |
| D-421 | 2026-10-07 | App-wide motion is one module, `src/ui/motion/`, of measured FLIPs over the Web Animations API rather than view transitions, keyed by what a row is called; its mockup runs on the dev server only, behind a switch, unapproved | M39 |
| D-422 | 2026-10-07 | A format is a pack's when the document keeps the pack and the pack declares its name; every list of formats puts the person's own first and each pack's under the pack's name, indented, never folded | M33 |
| D-423 | 2026-10-07 | Rows, layout and verdicts move everywhere, figures still count, and the demo's tour waits on what moves layout by its animations' finish, never a delay | M39 |
| D-424 | 2026-10-07 | Navigating is a plain fade keyed by the screen, not the address, and whatever pops in fades out by one page-wide watcher; the mockup's switch is gone | M39 |
| D-425 | 2026-10-07 | What appears enters by a class on the element — `fc-pop-enter` for what opens, a keyed `fc-view-enter` for a step — a keystroke changes no motion key, and the tour check types a key at a time | M39 |
| D-426 | 2026-10-07 | A phone's crop keeps the ring in its window over the outline it holds, may pass the app's right edge under the paper's card, and `check:tours` asks at every anchor | M33 |
| D-427 | 2026-10-07 | A tour can be a conversation: a `chat` line per row in the frame's own panel, said to be written for the tour, and a `write` step whose rows go through `stageRows` and `insertRows` as `record_format_rows`'s do | M33 |
| D-428 | 2026-10-07 | An outline is held only through the rows that only talk — a new scene, or a row that acts without outlining, lets go of it — the newest chat line is outlined as it arrives, and `check:tours` fails on an outline held over a box that has left the screen | M33 |
| D-429 | 2026-10-07 | A tour's `write` can declare a format — made, or added to without a column — and a claim on a pack's format sits on the pack's side, against a link found by date | M33 |
| D-430 | 2026-10-08 | Emerald is AGPL-3.0: the code AGPL-3.0-only, the notes CC BY 4.0, every format declaration, pack and synthetic fixture CC0, the name and mark excluded, a commercial licence on request — published under the maintainer's own name from a fresh repository, after one history rewrite that is the maintainer's act | M33 |
| D-431 | 2026-10-08 | A format's sheet is drawn in the conversation as an MCP App: `format_sheet` names one `ui://` page the server serves from memory, the page is the app's own `FormatRows` over the store's `openBytes`, the file rides in the result's `_meta`, and the frame runs sql.js's asm.js build because a frame's CSP refuses wasm | M41 |
| D-432 | 2026-10-08 | The frame draws every view of a format at the app's own paths, read-only, with a test that fails on a control leading nowhere; `start_here` is a page; the copy goes only to a client that advertises MCP Apps | M41 |
| D-433 | 2026-10-08 | The server draws the engine's views and nothing else draws them: the frame ships inside `server.mjs`, no pack carries UI, nothing leaves the frame, and it is read-only; a model draws when a person asks to see and reads rows with `format_rows` | M41 |
| D-434 | 2026-10-08 | `status.md` is retired: `conventions.md` and `start_here` are the whole orientation, and where the build is lives only in the rows | M40 |
| D-435 | 2026-10-08 | The project's rules are rows of its own `rule` format in `memory.emd`, not lists in conventions.md and CLAUDE.md; CLAUDE.md carries the few marked `always`, rendered and checked by docs:check, and points at the query for the rest | M40 |
| D-436 | 2026-10-08 | The project's names are rows of its own `term` format in `memory.emd` — one name per thing, with what it means, what it must not be confused with, the names turned down, the code's word and the decision that settled it; `docs/10-glossary.md` is deleted | M40 |
| D-437 | 2026-10-08 | The UI's rules are `rule` rows with `scope: ui`, not a second format; the values stay in `tokens.css` and are never copied; `docs/11-ui-design-language.md` is a short note saying which is where | M40 |
| D-438 | 2026-10-08 | What is left in `docs/` is argument, reference the code cannot say, and procedure: the roadmap and `review.md` go to the archive because rows answer them, 03 is deleted into 02 and `rule` rows, 05 moves to the ledger pack, engine.md's H questions become rows, and the decision log keeps its arguments | M40 |
| D-439 | 2026-10-08 | The development pack gains an `inbox` another project's session writes to: `from` is the sending document's path, `start_here` lists what is `new`, and who writes what is a convention its notes state, not a guarantee the engine gives | M44 |
| D-440 | 2026-10-08 | The server holds one kind of state: which documents a connection subscribed to. A document is a resource addressed by its `file://` URI, watched through its directory, and every change is sent as `notifications/resources/updated`; tools stay stateless | M44 |
| D-441 | 2026-10-08 | A subscription can name one format — the document's URI with the format as its fragment — and is told only when that format's rows, compared as printed, differ; `server.mjs watch` prints one line per such change so a session's Monitor wakes on it | M44 |
| D-442 | 2026-10-08 | A drawn view is drawn again when its document changes: the frame subscribes through the host and asks again only when told, and where the host refuses, checks the file's stamp with `frame_copy` — an app-only tool, listed only to a client that draws — on coming into view and every 15 s while in view; it says which in the host's log | M44 |
| D-443 | 2026-10-08 | A pack lists the columns it renamed, and keeping it again renames them in place with their values; a document that keeps a pack already is brought up to date by keeping it again, when this build's pack has grown or renamed a column since | M44 |
| D-444 | 2026-10-08 | The development pack's `open_question` gains `answer`, text: a question answered by a fact says the fact there, and a decision row is written only for a decision | M44 |
| D-445 | 2026-10-08 | The frame wears the host's surfaces, ink, hairlines, small radii and type from `hostContext.styles`, re-applied on `host-context-changed`; the accent, the verdict and figure colours and the square shapes stay Emerald's and must read at 4.5:1 on the host's surface, or the frame keeps Emerald's colours whole; no font origin is allowed in the CSP | M41 |
| D-446 | 2026-10-08 | No tool result carries a copy of the document: the drawn view fetches it with `frame_copy`, now listed to every client and refused without the ticket the view's result carried; the server logs what each client advertised; and the text beside a drawn view names every row it shows and nothing longer | M41 |
| D-447 | 2026-10-08 | The frame takes what to draw from the call's input and proves itself with a key the server writes into the page it serves; no result carries the proof, and `frame_copy` answers in `structuredContent` | M41 |
| D-448 | 2026-10-08 | The frame paints no page of its own in any host, and inside VS Code's webview its root declares no colour scheme, so the browser lays no backdrop under it; it says in the host's log and its own console what the host handed | M41 |
| D-449 | 2026-10-09 | The installers say AGPL and carry every bundled package's licence: a build writes THIRD_PARTY_NOTICES.txt beside what it built, the app's id is `com.kfireliyahu.emerald`, and SheetJS comes vendored from its own CDN at 0.20.3, because npm's 0.18.5 is unpatched | M43 |
| D-450 | 2026-10-09 | Before the repository is public: another product is described by its category, never named, except a host Emerald runs inside, a runtime it speaks to and the maintainer's own story; outside code is not taken for now — issues and discussion are welcome, and a contributor agreement comes first if code ever is; there is no code of conduct; and security reports go to the address LICENSING.md gives | M43 |
| D-451 | 2026-10-09 | The chosen names land everywhere at once: a paycheck is never a payslip or a slip on a screen or in a tool, to categorize is never to file, a bill's form says bill, a link is made under *Links to*, a computed column under *Computed*, the table view is *Table*, a pack's list is *Ready to start*, the rail says *Assistants*, a backup is *Back up now*, a goal is a goal, a reader is never a mapping, and a source read is a file — a document is only the .emd | M43 |
| D-452 | 2026-10-09 | What a downloader is owed: Help opens the license and the third-party notices from the app's own files and an About that names the version, AGPL-3.0-only with no warranty, the source and the not-advice line; Source Code hands the repository — one address, read from package.json — to the system browser on a click; a tag builds the unsigned installers in CI with SHA-256 checksums and attestations; the privacy policy is PRIVACY.md | M43 |
| D-453 | 2026-10-09 | A fresh clone builds the same on every machine: every text file checks out with LF whatever core.autocrlf says, the notices are read from package-lock.json rather than from what npm ls prints, and the three dependencies with install scripts are declined in package.json, because nothing Emerald needs runs at install | M43 |
| D-454 | 2026-10-09 | No known advisory ships: the MCP SDK goes to 1.32 and React Router to 7, because no 6.x release carries the fix; a navigation is drawn as a transition, so the tour runner waits for the routed view to say it drew the address; the dev-only advisories left are major upgrades of build tools that never ship | M43 |
| D-455 | 2026-10-09 | The copy taken before a write goes to Emerald's own per-user folder, one folder per document, and the app lists them to restore; restoring is a person's, on the screen; a named copy stays beside the document | M45 |
| D-456 | 2026-10-09 | The rulings on the survey: the old-document leftovers go, the twins that read differently become one reader each in @/core/ or the engine, a popover is dismissed one way, and a basis point prints one way | M45 |
| D-457 | 2026-10-09 | Earlier copies clean up after themselves: a gone document's folder goes 30 days after its last copy, the Windows uninstaller takes the folder, and Help › About shows it | M45 |
| D-458 | 2026-10-10 | The command palette has a button beside Back and Forward on every screen, its tooltip teaching Ctrl+K (⌘K on a Mac); every item in the shell's menu is a palette command, Help its own group, and a test fails when one is not; the menu bar stays hidden behind Alt | M46 |
| D-459 | 2026-10-12 | Emerald's page is the demo folder's root and the tour frame is `tour.html` beside it; the page is laid out as the app's roadmap and its words are the approved mockup's, the maintainer's to change before rollout; it may make the two requests the app never makes — a form post and a visit count — each only once PRIVACY.md says who processes it and the maintainer has picked the service, so today it offers the maintainer's address and counts nothing; D-124 is unchanged | M33 |
| D-460 | 2026-10-13 | A week of real use on three documents is measured, not remembered, and what it found is M47: the inbox reaches a session by a hook rather than a poll, the first call carries the columns, a unit lands in one call, a link may cross documents, a format says when it last changed, the document is searched whole, and three small faults | M47 |
| D-461 | 2026-10-13 | A column may name a row in another document — `elsewhere`, the seventeenth type: the document's path and the row's name, read there when the file can be read and unresolved, never refused, when it cannot | M47 |
| D-462 | 2026-10-13 | A format says when it last changed: one mark per format, `format.updated_at`, moved by triggers on every write to its rows and kept by a text document as the day in `changed.md` — no migration, no per-row timestamp | M47 |
| D-463 | 2026-10-13 | The whole document is searched in one call, and a scan before it is shared is the same call with a denylist: every row and column by format, the rest of the file counted, the file's bytes read for a deleted value | M47 |
| D-464 | 2026-10-13 | A roadmap asked of rows that fold under one is drawn as that one, the storage choice is a tool, and a rename a held file refuses is tried again for a second | M47 |
| D-465 | 2026-10-13 | A claim over a sum that no row points at is unchecked, not failed, unless it holds over the zero; rows that point here and a filter takes none of are a real zero; and a row with no text column is called by its first date or month | M33 |
| D-466 | 2026-10-13 | The ledger's pictures on Emerald's page are made, not taken, from a made-up year in a document of their own, shown as a reel of four in the page's theme; and a plan's bucket names its goal, debt or category by name as well as by id | M33 |
| D-467 | 2026-10-14 | A filter's member may have spaces — `one of` splits on its commas and a lone one is quoted; a batch of edits is judged by where it ends and written in an order the table takes; a constraint an enum's new list keeps is not reported as dropped; and a name is read within its parent when its format is one row per that parent and name | M48 |
| D-468 | 2026-10-14 | A folder of notes is read with its subfolders on `recursive: true`, each note carrying its `folder`; a body link to a file that is not a note is no link, counted and never named; and a .json file of rows is a kind of file, read as a .csv is | M48 |
| D-469 | 2026-10-14 | `arrange_views` sets a roadmap's, a ready list's and a start view's words as a column's `setting`, refusing one the view would skip; a word only one column may hold moves to the column it is set on; and the roadmap's order is the screen's too | M48 |
| D-470 | 2026-10-14 | A named copy goes to the document's folder of earlier copies, never beside the document, and the File menu lists it marked as named with the same Restore; pruned to its own last three, and swept with a gone document's folder after 30 days (amends D-455) | M48 |
| D-471 | 2026-10-14 | A date moves by whole days and weeks — `last_reviewed + 7 days` — as the whole of a computed column (a computed date, `date()` in the view) or one side of a claim, and either end of `end - start`; never by months; and a computed column sorts, and a computed date filters, on the screen and in `format_rows` alike | M49 |
| D-473 | 2026-10-14 | An agenda is a list of days, not a week's grid: every format with a date column, by its first date or the one its views choose, from today on and grouped by day; above today only the rows a format says it still owes (`done <members>`); `date` in its filter is each format's own; `start_here` asks it only of formats whose date was chosen | M49 |
| D-474 | 2026-10-14 | A bills candidate needs evidence of a bill, not only a repeat: two months need the same figure to the agora on the same day, more need a steady figure or a steady day; and the day is the purchase's, never a card's charge date | M37 |
| D-472 | 2026-10-14 | Today belongs in questions, never in claims: a filter (`due is within 14 days`, `before today`, `after today`, `today`), a sort and a computed column shown on read (`days_left = due - today`) may read the clock; an identity, a declared total, a rule set and the stored view may not, and are refused saying why | M49 |
| D-476 | 2026-10-14 | A filter holds a column to any of several values, to none of them, or to empty — D-380's words in a question: `match:{state:[planned, in_progress]}`, `{not: …}` with an empty cell let through, `null` the empty cell; one `IN` in `listRows`; the address says `?state=planned,in_progress` and `?state!=built`, the screen ticks | M37 |
| D-477 | 2026-10-15 | A column's header lists the values it holds, each with its rows, counted in SQL under the other filters with its own hold set aside — one reading (`columnValues`) for the menu and `format_rows`' `values`; money and a quantity are held by a range in one currency or unit, `10..50 ILS`, words like a window of days | M37 |
| D-478 | 2026-10-15 | Which columns a line or a card draws is chosen per format and held in the address, `?columns:unit=title,state`, beside the filter; a roadmap holds the rows it folds by `?unit.state=planned` and says *n of m shown*; `format_sheet` takes both, `columns:{unit:[title,state]}` and `match:{"unit.state":…}`; saving a choice into the document's views waits for the maintainer | M37 |
| D-479 | 2026-10-15 | A `file` column holds where a file on this computer is, never what is in it: a path, kept relative to the document's folder when the file is under it and absolute otherwise, or a local app's own address from an allowlist of one (`obsidian:`), never `http`; filled by the shell's dialog, a drop or a typed path; opened by the system's own app from the cell, with *show in folder*; a file gone reads *missing* and stops nothing; text columns do not turn paths into links (driver's picks, per the brief) | M37 |
| D-480 | 2026-10-15 | The history was rewritten once, on 2026-10-15, and origin is the private kfireliyahu/emerald-emd from that day: 712 commits under one identity, no denylist term or old address in any object, the tree at HEAD unchanged; the old repository is never pushed to again, and what still holds the old history is the maintainer's to delete | M33 |
| D-481 | 2026-10-16 | The npm package is `emerald-mcp`, because it is the MCP server and nothing else; the repository stays `emerald-emd`, the file format's name, and the plugin and the desktop app ship under the project's name, so the three need no one slug | M43 |
| D-482 | 2026-10-17 | `format_sheet` is `show_format`, with no alias, because a host that defers tools shows a model only the name and the name has to say *show*; and the head of the server's instructions is a budget: both blocks say what Emerald is and when to draw within the first 2,000 characters | M43 |
| D-483 | 2026-10-17 | A session in a git worktree reads and writes the main checkout's document: a document the project names, found inside a linked worktree, is taken at the same place under the parent of the common `.git` when it is there; the hooks' heading names both files; and the guard refuses a worktree's commit of its own copy | M51 |
| D-484 | 2026-10-17 | A unit records where it was worked in git's own words: `branch` and `commit` are text columns of the development pack's `unit`, `claim_units` writes the branch and `land_units` the commit, and a landing that names another branch than the claim's is refused unless it says `other_branch: true` | M51 |
| D-485 | 2026-10-17 | A child session proposes its landing as one `inbox` row — `refs` its unit, its `body` one fenced `json` block in the shape of one of `land_units`' units — and `land_units inbox:[ids]` lands every proposal named as one dry run and one commit, moving each row to `applied` | M51 |
| D-486 | 2026-10-18 | A unit's `paths` are one repository path per line beside its prose `files`, and `dispatch_plan` answers, for a list of unit refs, which can run at once, which share a path and go one after another, and which have no paths and are unknown | M51 |
| D-487 | 2026-10-18 | The inbox hook tells a session each row once: `--once-per-session` remembers, by the session id in the hook's input and in `<document>.told` beside the lock, which rows it printed by what they say, prints a new one in full and then a one-line count once; and a status line, a separate small build reading `<document>.status` that the server's `status` writes, shows the new rows and the units in progress to the person | M51 |
| D-488 | 2026-10-18 | The frame hands rows to the conversation only as far as the host's `ui/initialize` answer offers: with `hostCapabilities.message`, a ready row offers *Start this unit* and an open entry *Ask about this*, each one `ui/message` written from the row's declared label, line and markdown columns; with `.updateModelContext`, Ctrl-click (or `x`) selects rows and the model is told them; with neither, the frame is as it was, and nothing here writes | M51 |
| D-492 | 2026-10-18 | A hook's `start_here` text opens with a line saying it is text and nothing was drawn, and that a request to see calls `start_here` or `show_format` anyway, on a server the host runs itself where the session has one; both instruction blocks say so before 2,000 characters, host-neutral, and the Claude desktop app's case (`emerald-ledger`) is said only in `CLAUDE.md`. D-489's evidence re-checked and holds | M51 |
| D-489 | 2026-10-18 | A drawing tool's answer opens with whether anything was drawn, from what the client declared at `initialize` and never its name: a client advertising MCP Apps should show it and the server cannot see whether it did; one that did not drew nothing as far as the server can tell, and a host may draw only the servers it runs itself, as the Claude desktop app's Code tab does — and the rows follow in every case | M51 |
| D-490 | 2026-10-18 | A closing message ends with the host's next-step box when the host offers one — the recap is what landed and what is not verified, a decision left to the maintainer is the question, and the first button is *Start <next ready unit>*, sending its ref and the instruction to claim it — and a driver hands each unit to a session of the host's when it offers them: sharing the checkout one after another, or each in its own worktree for units `dispatch_plan` says share no path, landing through their inbox proposals; where the host has neither, the message is prose and the driver uses the Agent tool, as before | M51 |
| D-491 | 2026-10-18 | Keeping a pack again brings its formats' notes and its views' settings to this build's wherever the document still holds a value an earlier build of the pack declared there; any other value is the person's, kept, and named in the dry run — and the pack lists what every build declared (`past.ts`), so no session edits a document by hand to catch it up | M51 |
| D-493 | 2026-10-18 | A drawing tool's first line and the hook's are the model's, never the person's: each opens by saying so, and is an instruction — where the client draws, the view is the answer: say nothing about drawing, views, servers or tools, never retype its rows, and add at most a line it does not show; where it does not, answer with the rows as text and no word about why | M51 |
| D-494 | 2026-10-18 | What only Claude reads lives in `hosts/claude/` — the hooks and the status line, the skills a stranger gets, and the plugin's manifest — built beside the server as `hooks.mjs` and `status-line.mjs`; nothing in `src/` or `electron/` imports from `hosts/`, and a host reaches the server only through `src/plugin/host.ts` | M42 |
| D-495 | 2026-10-18 | The repository goes public before the showcase, as one fresh commit with its history kept privately; what a visitor or a new session reads first says what holds, not who decided it; `docs/archive/` leaves the repository; and M33 U4 then deploys with GitHub Pages and a getemerald.dev record at Cloudflare | M42 |
| D-496 | 2026-10-18 | A tour plays only while its frame is seen, and the frame decides it: the player holds the first step and pauses every hold while an `IntersectionObserver` on the frame's own document says less than a third of it is in view or the tab is hidden, so `?autoplay=1` means play when seen on any page that embeds it | M52 |
| D-497 | 2026-10-18 | The MCP server is published as one npm package, `emerald-mcp`, that is `dist-plugin/` as built: every package bundled and no dependencies, a manifest generated from the root one, and a bin each for the server (`emerald-mcp`, full or `--engine-only` by flag), the hooks (`emerald-hooks`) and the status line (`emerald-status-line`) | M42 |
| D-498 | 2026-10-18 | The Claude plugin is `hosts/claude/`, listed by a marketplace at the public repository's root and built by nothing: it pins the published `emerald-mcp` at the manifest's `version`, runs the server through `npx --prefer-offline`, and runs the hooks through `emerald.mjs`, a hand-written launcher that keeps a copy of the package in `${CLAUDE_PLUGIN_DATA}` and starts it with plain `node`; no `.mcpb`, because the directory no longer takes one | M42 |
| D-499 | 2026-10-18 | The Claude plugin runs everything through npm: the hooks are `npx -y --prefer-offline -p emerald-mcp@<version> emerald-hooks …` and the status line `npx … emerald-status-line`, like the server, and `emerald.mjs` is gone; the cost is accepted — ~1.95 s before every prompt for the inbox hook on Windows, against ~0.35 s for `node` | M42 |
| D-500 | 2026-10-18 | The server is listed in the official MCP Registry as `io.github.kfireliyahu/emerald`, from a `server.json` at the repository's root that a workflow publishes, signed in with GitHub OIDC, whenever npm has a version the registry lacks; a version is cut in `package.json`, `server.json` and `PLUGIN_VERSION` and pushed first, and the plugin's pins follow once npm has it, so they may trail the package and never lead it | M42 |
| D-501 | 2026-10-18 | A unit left `in_progress` by a session that stopped is taken over with `claim_units take_over:<its taker>`, refused unless that taker holds it, with `started` reset and the taker replaced kept on `taken_over_from`; `start_here` lists a unit `in_progress` for more than a day as stalled; `land_units` refuses a landing with no `commit` unless it says `same_commit: true`, and keeps the builder's `report` on the unit | M51 |
| D-502 | 2026-10-18 | The desktop app makes no network call unless the person turned updates on, or pressed Check for Updates Now — then one request, to `api.github.com/repos/kfireliyahu/emerald-emd/releases/latest`, from a session of its own that the page never runs in, open only while that check asks; the setting is off by default and the app's, a newer version is a quiet notice in the window whose Download opens the release page, and M42 U9's download will reach `github.com/kfireliyahu/emerald-emd/releases/download/` and the asset hosts it redirects to (`release-assets.githubusercontent.com`, `objects.githubusercontent.com`) only on the same terms; amends D-124 and D-452 | M42 |
| D-503 | 2026-10-18 | On Windows, with updates on, the app downloads the release its check found — `releases/download/v<version>/latest.yml` and `Emerald-Setup.exe` through electron-updater, in its own session, gated to that release while it downloads — checks the installer against the release's sha512, and installs only on Install and restart, after the window closes the ordinary way, reopening the document; macOS stays a notice; the installers lose the version from their names and the page links `releases/latest/download/` | M42 |
| D-504 | 2026-10-18 | The Claude plugin ships the development pack's run-milestone, closing-pass and review-phase as generic skills beside this repo's own; its `version` is how an installed copy learns of an update, so a change to what it ships cuts one — `<pin>+<n>` for a plugin release with no package behind it, by `node scripts/pin-plugin.mjs --plugin`, the bare package version when the pins move — and `plugin.test.ts` fails when the shipped files' digest moves under an unchanged version; amends D-500 | M42 |
| D-505 | 2026-10-19 | The Mac app is signed ad hoc after packing — `codesign --force --deep --sign -` from an `afterPack` hook, with `mac.identity: null` kept — so a download is an app Apple could not verify, which Open Anyway opens, rather than a "damaged" one, which nothing does; the release workflow fails a Mac build whose signature does not verify; no certificate, account or notarization, so D-124's unsigned stands; amends D-124 | M52 |
| D-506 | 2026-10-19 | The MCP server says what Emerald is before it says what a pack is: both instruction blocks open on a format for any kind of thing and on what it reads (a spreadsheet, a `.json` of rows, a folder of Markdown notes read where it is), with `development` and `ledger` as optional packs; no tool or instruction measures work against money; the engine's tools are listed first in both modes; `create_document` keeps no pack unless asked, in both modes; reverses D-405's default | M52 |
| D-507 | 2026-10-19 | The server says first what a model gains from a document — it asks for the matching rows instead of re-reading files, a typed field filters exactly, a link is followed, every session sees the same rows — and checks are one benefit among them, never the reason; whether something belongs is answered by its shape, never by whether it has numbers; amends D-506 | M52 |
| D-508 | 2026-10-20 | Where the host starts a plugin's skills and hooks but not its MCP server (a cloud Cowork task, `CLAUDE_CODE_SKIP_PLUGIN_MCP_SERVERS`), the plugin tells the session how the person adds `emerald-mcp` to the Claude desktop app's own configuration: an `emerald-setup` skill holds the steps once, and a third `SessionStart` hook, plain Node run from the plugin folder, prints it only there; no new package | M52 |
| D-509 | 2026-10-20 | The server also ships as a Claude desktop extension: `emerald.mcpb` on every tagged release, the npm package's `server.mjs` with a manifest and an icon, run `--engine-only` on the Node the Claude desktop app ships, installed by double-click — which registers it in the app itself, where chat and Cowork on that computer reach it; the plugin keeps `npx`, because Claude Code runs a plugin's `.mcpb` on the system `node`; reverses D-498's *no `.mcpb`* for direct install only | M52 |
| D-510 | 2026-10-20 | The npm package's `engines.node` is `>=20.19.0`, the oldest Node a CI job runs it on: `.github/workflows/package.yml` builds it on Node 24 and runs `scripts/check-package.mjs` on 20.19.0, 22 and 24 — the handshake, a document written and read back, both hooks, and an `npx` install that fails on `EBADENGINE`; the desktop extension's `runtimes.node` follows; amends D-497's `>=24` | M52 |
| D-513 | 2026-10-20 | A team weighing Emerald for its development planning is answered before its model objects: both instruction blocks say, right after the 2,000-character head, that plans nobody owns are what it is for, that one document holds work across repositories, stored as text and committed or kept as one file outside every repository, that documents talk through an inbox and an `elsewhere` column, and that a worktree session's landing goes through the main document's inbox; the head says SQLite as bytes or text | M52 |
| D-514 | 2026-10-22 | A view can be saved, and a dashboard holds only views: a saved view is a format's filter, order, columns and kind under a name, kept beside its other views; a dashboard, one per format and one for the document, is an ordered set of saved views, charts of rollups and headline totals, never a free block; neither is a format; recent changes wait and D-462 stands; amends D-402 | M53 |
| D-515 | 2026-10-22 | Tests stop costing more than the work: `.github/workflows/test.yml` runs typecheck and the whole suite on every push to main and the demo deploys only after it (`needs`; demo.yml is gone); a session runs the tests related to its change (`npx vitest related`), `src/privacy.test.ts` and typecheck, and the full suite only when the change is broad; a red CI run is the next session's first task; no slow project, because no few files dominate | M52 |
| D-516 | 2026-10-22 | One general chart draws plain series — labels, series of `Money` or plain figures, and an axis in a currency or a unit — as bars or a line; it draws only what that axis can hold, one series in ink and several in the category palette by key, and a screen reader reads it as a table; a rollup's chart is bars by month (a line on a toggle), one series per linked row, the eight largest drawn and what is left out said under it, never summed into a new figure | M53 |
| D-517 | 2026-10-22 | Hiding a field is the entry view's, beside its order: `hidden` in a column's `format_view_column` setting (and `views.md`) keeps it off the page even when it holds a value, never the title or a required column; `new` marks a column a new entry asks for; one Fields list behind the entry's icon replaces the Arrange mode, and a field moves only within its part, by its label, its row, its menu or Alt+Up/Down; `arrange_views` takes `hidden` and `new_entry`; amends D-296 | M53 |
| D-518 | 2026-10-22 | An entry draws what it holds: on a row that exists a column with no value is not drawn but named on one Empty line at the foot, where a name opens its field in place; a required column is always drawn and says it is needed; a new entry asks for the title, every required column and the ones ticked New entry, starts a required enum nothing implies at its first member, and says what is missing in one line only once Add is pressed; labels read as words without a unit suffix; two plain figures sit in the line under the title | M53 |
| D-519 | 2026-10-22 | Every format has a list: one line per row, a tick, the name and the line's columns, grouped by an enum, a link or a date's buckets; `group`, `line` and `done <members>` are words one column's `format_view_column` setting holds together, `group` and `done` one column's each; the tick writes the done member and an untick the member held before; quick add writes the title, the group's value, the filter's exact values and a required enum's first member as `record_format_rows`' batch, or opens entry/new when a required column is still empty; the list beside an entry is the same list, narrow; the View menu became the format's one tab strip | M53 |
| D-520 | 2026-10-22 | A saved view is its own table, `format_saved_view` (063): a format, a name, a kind (table, board, list, roadmap, ready) and the address as the address spells it, so a window around today stays the phrase; *Save this view* on the FilterBand, the rail lists them under their format and renames and deletes in place; `arrange_views view:saved` saves, renames and deletes, and `show_format` and `format_rows` take `view:"<name>"`; an entry's back link names the view it was opened from | M53 |
| D-521 | 2026-10-22 | A dashboard is an ordered set of blocks in its own table, `format_dashboard_block` (064): a saved view drawn compact in its kind, a rollup's chart, or a headline total (a count, or the sum of a number or money column, under a filter kept as the address spells it), and nothing else; one per format, the last tab of its strip, and one for the document, the rail's *Dashboard* — first and `#/` without a ledger, right under Home with one; arranged in place (Add a block, drag, Move earlier and later, Remove from this dashboard), a block's title opening it in full with `← Dashboard` back; `arrange_views view:dashboard` adds, orders and removes, `show_format view:dashboard` draws it | M53 |
| D-522 | 2026-10-22 | A spreadsheet keyed by a unique column is matched against every row of its format, whichever file or person wrote it: next month's export, renamed, changes the rows last month's wrote and adds what is new, and the dry run and the Read screen say both counts and name the changed cells; only a file's own rows can be gone from it; a row moves to the reading that last wrote it; a read fills only the columns it maps; a format with no unique column the reading fills says so in one sentence and matches on nothing else; amends D-408 | M52 |
| D-524 | 2026-10-22 | A list ticks only where someone said what done is: no default, so a list with no `done` set is plain lines with no tick column in the List tab, beside an entry and on a dashboard; done is set in place from the list's header (*Tick to mark…*, *No ticks*), by `arrange_views` or by a pack's `views.md`; the header says what a tick sets and each circle says it (*Mark done*, *Undo: back to open*); a tick stays in place a moment with an *Undo* that restores the member it held; the development pack declares done for unit, milestone, open_question, review_entry and inbox, the ledger for none; amends D-519 | M53 |
| D-525 | 2026-10-22 | A dashboard makes the view or chart it needs in place: *Add a block* offers *New view* — a list, a table or a board of one format, its filter, order and columns made with the format tab's own pieces and a name — saved and placed in one step, and *New chart* — a count or a sum by month of a date, per a link or not, under a filter — declared as a rollup of its format and placed in one step; picking an existing view or rollup stays; no new write; amends D-521 | M53 |
| D-526 | 2026-10-22 | A chart is listed in the rail under its format, beside the saved views, with a chart glyph: its name opens its tab, and it is renamed and deleted where it stands, Delete asking once; its tab deletes it too; deleting a rollup deletes its dashboard blocks and renaming one takes them along, in `adoptFormat`, so `extend_format remove` and `rename` (which now takes a rollup's name) do the same; a block's *Remove* still leaves the chart and says where to delete it; amends D-521 | M53 |
| D-527 | 2026-10-23 | A dashboard block is resized by dragging its edge — the right edge its width, the bottom its height, the corner both — snapped to the grid's four columns and its rows of 40 pixels (16 between two), from one column and two rows to four columns and twenty rows; a taller view shows more rows and scrolls inside, a wider table more columns and a wider board its lanes side by side, and a chart redraws to its height; the size is kept beside the block's place, `width` and `height` on `format_dashboard_block` (065), written in a text document's dashboard lines, and a block with none keeps the size it had; `arrange_views view:dashboard` `size` sets it and `show_format` names it; amends D-521 | M53 |
| D-528 | 2026-10-23 | A date's filter takes `yesterday`, `tomorrow`, `last N days/weeks` (today and the N−1 days before it) and `this/last/next week/month/year` beside D-472's words, on the local calendar; a date column's filter menu offers them above its ticks, written as a conversation types them, so a view saved from it stays current; the day a week starts on is the document's — `week_start` in `document_setting`, set in Settings › Calendar and by `record_units` `week_starts_on`, and Monday when unset; amends D-472 | M53 |
| D-523 | 2026-10-22 | A repository is set up by `npx emerald-mcp init`, a subcommand of the server's bin: it names or creates the document (with the development pack, as text inside the repository and as bytes outside it), writes CLAUDE.md a section between its own markers holding the start-here table and the column lines from the document, and writes the plugin's two hooks into `.claude/settings.json` only where no Emerald plugin is enabled, never over a hook it did not write; every file is compared before it is written, so a second run changes nothing | M52 |
| D-529 | 2026-11-02 | Design work runs with Impeccable, installed per person and never vendored, its per-edit hook off and its detector run once at the end of a UI unit; it reads a thin `PRODUCT.md` and `DESIGN.md` at the root that point at docs/product.md, tokens.css and the ui rule rows and repeat none of them; the UX-strategy skill set and the design-tool connector are not adopted | M54 |
| D-530 | 2026-11-02 | M54 reviews every surface — the engine's screens, the parked ledger pack's, the desktop shell's chrome, Emerald's page and its tour — against the demo documents in light and dark; each finding is an open `review_entry` row the maintainer judges; a plain breach of a live ui rule row is fixed in place except in the ledger, where it is only recorded; a last unit makes the procedure a project skill | M54 |
| D-531 | 2026-11-02 | M54's rule conflicts answered: needed text is `ink-secondary`, the ramp gains no 13px, a chip is text and a dot everywhere, a chart of several series wears category colours, the entry route replaced the detail pane, the title bar holds no primary, a command has one name in sentence case, the page and the tour keep token sets of their own, and "The database under the chat." leads everywhere | M54 |
| D-532 | 2026-11-02 | M54's faults become thirteen fix units, M54 F1-F13, before M55: shared looks first, each unit sweeping its own files; the ledger's Home, NoLedger and #/read included; a due date only where declared; a window drop onto the open format; recovery as a three-choice notice; the page's first screen leads to Get Emerald; the tour pauses; words are drafted for the maintainer to pick | M54 |
| D-533 | 2026-11-03 | M55's input view is a saved view of kind `input`: the fields it asks are its columns in their order and its defaults are its exact values (a member, a link, a number, or a date word that names one day), kept in `format_saved_view` and `views.md`; one per format may be its default, opened by Add, the list's + and quick add; it stays open after Add and lists what it added; it is in the rail, behind +, and a live block on a dashboard; a conversation makes it with `arrange_views` and uses it with `record_format_rows view:`; M54's fourteen engine-side *Entry:* findings come into M55 and the ledger's stay parked | M55 |
| D-534 | 2026-11-03 | A milestone's units run at once wherever `dispatch_plan` allows, each in its own worktree with its own demo port, by sessions or by the `Agent` tool alike, up to four; a screen is measured by `npm run probe:screens` (`window.emeraldProbe()` in a dev build, in an offscreen Electron window) rather than in the browser pane by hand; a child is handed its files and told to batch its reads; a review writes a rule-backed finding as `fault` and only a judgement as `open`; units under ten minutes that share paths go to one child, and a unit stopped for the maintainer's pick goes on in the same child; amends D-287 and D-490's one-at-a-time for the `Agent` tool | M55 |
| D-535 | 2026-11-03 | M55 U1's picks for the input view, not yet the maintainer's: a page where entry/new opens, beside the list, not a tab; fields in one wrapping row with *Adds as* in entry/new's footer bar; *Just added* with *Undo* under it; made from the format's + (*New input view*, *New view*, *New chart*) with the entry's Fields list carrying *Ask* and *Default*; *Use for Add* marks the one Add opens; the rail lists input views first under the new `input` glyph; a dashboard block's Add is secondary | M55 |
| D-540 | 2026-11-03 | A line a read refused offers Add by hand: the format's Add opens with what the line held, the read is kept for the window's life while it is away, the Add goes back to the read, and the read counts the line added by hand; a row the mapper could not read is skipped from that read only — counted as skipped in the mapper and on Read files, never written, never kept in the reader, and taken back by Put back or by a mapping that reads it | M55 |
| D-538 | 2026-11-03 | A date, a month and an amount read as the table writes them on a dashboard's blocks, a list, a rollup's table and its chart — `2026-07-27`, `2026-09`, `₪60.00` — and a rollup reads in words: its name *Landed by month*, what it counts a sentence; the declaration and every tool keep the name | M55 |
| D-539 | 2026-11-03 | A new column's type is picked from a short list in a person's words — Text · Number · Money · Date · Yes or no · Choice · Link · Computed — with *More types…* one step away under Numbers (Whole number · Exact decimal · Percentage · Quantity), Dates and times (Month · Time of day · Date and time), Several (Several choices · Several links) and Outside this document (File · Row in another document); the picked type shows its name, the stored word is its tooltip, and the declaration's word never changes; the maintainer's pick of three drafts | M55 |
| D-543 | 2026-11-03 | A newcomer's four skills are the plugin's alone, each named for what a person does — `read-a-file`, `what-looks-wrong`, `bring-in-a-plan`, `set-up-a-project` — and setting a project up is a skill of its own beside `emerald-setup`, which fires only where a session has no Emerald tools at all | M56 |
| D-536 | 2026-11-03 | An input view's default mark is a column of `format_saved_view` with a partial unique index (066), on an input view alone; a new row's defaults are one rule, `entryDefaults` — the default input view's, over the address's exact values, over a required enum's first member — read by the table's blank row, entry/new and quick add; a money or quantity default is written `12.90 ILS`; `record_format_rows view:` fills only the keys a row leaves out; `format_rows` refuses an input view; until M55 U3's form, an input view opens a new entry with its address | M55 |
| D-541 | 2026-11-03 | The project pane is a hooks module in the emerald plugin (`hosts/claude/mod/`); it reads only `start_here` and `show_format`, and because Claude Code puts a plugin's `$.mcp.call` to the person's permission check and lets no module allow its own calls, it reads unasked only where `$.tool.check` says the person's rules allow it — `npx emerald-mcp init` writes those two allow rules into the project's `.claude/settings.json` — and otherwise holds a *Read* button whose press raises the dialog; it reads from a timer, never while drawing; `npm run test:mod` runs `claude plugin test` on a copy of the plugin without its Vitest files | M56 |
| D-545 | 2026-11-03 | An entry's refusal sits at its field and says every problem at once — on the form, under each field, outlined and `aria-invalid`, the first focused; in the table's blank row, in a line under the row, each sentence in its own column — and a link left with a name no row holds keeps it, so Add names it; a date is typed as `YYYY-MM-DD` or `today`, `yesterday`, `tomorrow` in the cell and on the form alike, a text field over the platform's calendar; *a* or *an* goes by the word's sound; a placeholder is `ink-secondary` | M55 |
| D-547 | 2026-11-03 | Where Claude Code runs the plugin's hooks module, the module answers SessionStart and UserPromptSubmit itself (start_here; each new inbox row once per session, then the count) and always passes the event on with `emerald_mod_answered` added, and the two npx hook commands start through `hooks/unless-mod.mjs`, which exits on that mark — because a module that answers without `next` silences every settings hook beneath it, the person's own included; it marks only what it answered, watches the document every 5 s for the status line (`$.ui.status`) and a toast, and `init` allows `format_rows` beside the pane's two reads — the unit's pick, for the maintainer to review | M56 |
| D-549 | 2026-11-03 | The plugin's hooks module refuses two write rules at the call — an `Edit` or `Write` on any `.emd` file, and a `git commit` in a linked worktree that would carry the project document's copy — each guard refusing when it fails; `/claim <ref>` and `/land [ref]` write nothing and hand the model the call in the command's `context`, then ask for a turn; the third rule, no `commit: true` without a dry run, is dropped on the maintainer's word | M56 |
| D-550 | 2026-11-03 | A link field opens its rows on focus, in the target's order — the column its roadmap orders by, else its name with numbers read as numbers — each by its name with its entry's title beside it; a name no row has ends the list with *No milestone is called "M9"* and *+ New "M9"*, never the option Enter is on by itself; a target whose required columns its new-row defaults fill is made at once, else a form under the field asks them with the entry's own fields and refusals, Add makes and links it through `stageRows`, and Esc leaves the field as typed; an enum's members read as words in every field | M55 |
| D-552 | 2026-11-03 | Where the Claude plugin starts the server it passes `--skills`, and each how-to a plugin skill carries is one line naming the skill; every other launch keeps the full instructions byte for byte | M56 |
| D-554 | 2026-11-03 | The recordings of the project inside Claude are four clips named in `CLAUDE_RECORDINGS` (`src/demo/page/page.ts`) — the pane opening as a session starts, the same in a terminal, a note from another project arriving, a format declared with its pane filling — each a file in `fixtures/synthetic/demo/` whose poster frame is the PNG of the same name; a clip's figure, and the slot, show only once its file is named, and a test fails when a named clip or its poster is missing | M56 |
| D-556 | 2026-11-03 | An input view's form is its own route, `#/formats/:name/input/:view`, drawn by the format's screen beside its list; with no name it is a new one, a draft until Save; a view or chart made from the format's + is saved and placed on no dashboard; quick add that cannot write a row opens the default input view with what was typed; the frame draws the form read-only | M55 |
| D-557 | 2026-11-03 | An input view's dashboard block judges and writes its row as `record_format_rows` does (`stageRows`, then `insertRows`), every refusal at its field; New input view in Add a block saves the view and its block in one transaction; quick add with the view's fields writes each into its column and opens the input view when a required one is left; the conversation's dashboard text names the block as a form | M55 |
| D-558 | 2026-11-03 | A column's width is one width for the format, dragged in every table of its columns — the format's table, its saved table tab and a saved table placed on a dashboard — with one handle (`ResizeHandle.tsx`); a block wider in columns than its room scrolls inside itself; read-only, the frame included, draws the widths with no handle (amends D-432); a chart's table of months keeps no width | M55 |
| D-559 | 2026-11-03 | Keeping a pack again brings its columns' notes as D-491 brings its formats': the pack's past lists the fingerprint of every note each column had in every build (`PackPast.columns`, under the name the pack uses now), a held note in it becomes this build's, any other is the person's, kept and named; amends D-491 | M52 |
| D-560 | 2026-11-09 | A hosted MCP endpoint that keeps no document: the person's Google Drive holds one `.emd`, made by default where Emerald may see it (`drive.file`); each call reads it, runs the tool and writes it back, and a write to a file changed since it was read is refused and says so; every tool is offered, the ledger's too, with a warning; serverless on Google Cloud, in the project that holds the Drive sign-in; the code lives in this repository | M57 |
| D-561 | 2026-11-09 | The hosted endpoint launches free, with a cap and a kill criterion written before it ships; a paid plan, if one comes, is for the hosted endpoint alone, and the app and the local server stay free and offline (D-124 holds) | M57 |
| D-562 | 2026-11-09 | The Google Drive connector's settings: 200 calls a day and 5 MB per person; stopped if fewer than 5 people use it on two different days within 30 days of going public; at `mcp.getemerald.dev`; one document, `Emerald/Emerald.emd`, stored as text and starting empty; Firestore keeps five fields per Google account and nothing else; invited testers first, the clock starting at public; tools that need a file other than the document are left out; Drive's version history is the earlier copies; getemerald.dev lists it as a feature | M57 |
| D-569 | 2026-11-10 | M58's answers: when two emerald servers are registered the plugin's stays and says once how to remove the other; recording, updating, claiming and landing rows commit on the first call while deleting and changing a format's columns still dry-run first; a decision row may name the files it affects, anywhere on the machine, and the closing pass checks each; the fixes ship as emerald-mcp 0.3.1; M57 is parked on its branch | M58 |
| D-570 | 2026-11-10 | A decision's `affects` is an optional text column of the development pack, one path per line, relative to the repository or absolute anywhere on the machine, rather than a new list type; the closing pass greps each file for the claim made false and names any it cannot read, and docs:check warns on a live decision's path this machine cannot read | M58 |
| D-571 | 2026-11-10 | The plugin notices a second emerald server from its own folder's SessionStart hook (`no-server.mjs`, plain Node, no new emerald-mcp): it reads `~/.claude.json` (user and local scope), the project's `.mcp.json` unless turned off, and — only in a session the desktop app started — the app's `claude_desktop_config.json`; any entry with emerald in its name, command or arguments gets one line on how the person removes it, and nothing is ever written | M58 |
| D-572 | 2026-11-10 | The server's instructions say only what a session needs before its first call — what moved went to the answer that needs it, and how to speak of a view is the drawing tool's first line alone; the SessionStart hook opens with one sentence | M58 |
| D-573 | 2026-11-10 | Recording, updating, claiming and landing rows write on the first call; `commit: false` asks for a preview; deleting and changing a format's columns keep the dry run | M58 |
| D-574 | 2026-11-10 | What stopped the SessionStart hook in the usage report is not known, so the hook is unchanged; what it does that a security tool notices is written down, and the plugin and its message are an open question | M58 |
| D-575 | 2026-11-11 | The ledger is unparked: M59 fixes what a second person hit on first use — a file with two cards made one account per card, the provider's category and leaving a row out working on By merchant, 50 / 30 / 20 shown before it is made, a page that never scrolls into blank, Guide me never opening by itself, and a shape unit that decides what a new document shows; Hebrew is M60, after it | M59 |
| D-576 | 2026-11-11 | A ledger document made before a change keeps opening with its rows: from M59 on, a change to a ledger format or an engine table reaches an existing document as a kept pack already does (D-443) or by a migration, with a test on a document made before it; amends D-276 for documents from here on. Her statement file will not be available, so M59 U2 proves the two-card split on made-up files only | M59 |
| D-577 | 2026-11-11 | A new ledger document holds back the places it has nothing for — Year, Paychecks, Plan, Wealth, Dashboard, and in a ledger-only document Formats, Connections and Agenda — and each comes back with its first row; Home, Transactions and By merchant keep what a first-time person needs and put the rest behind Filter and More (M59 U1's picks, not yet the maintainer's) | M59 |
| D-578 | 2026-11-11 | A statement holding two cards is one account per card: a sheet is cut into sections at a repeated header or a card line, each read with its own header, a section's card column cuts it again, every sheet of a workbook with transactions is read, and the read says how many cards it found before anything is written | M59 |
| D-579 | 2026-11-11 | By merchant's queue is the rows that count: a row left out of totals leaves it, its sums and its ids; the provider's category is an action on each merchant (the editor's draft, as on Transactions) and a heading the list can be grouped by, where Create rule writes one rule for the heading and applies it to rows with no category, with one Undo | M59 |
| D-580 | 2026-11-11 | 50 / 30 / 20 is shown before it is made: every top-level category with its share, its part, what it comes to a month and why, each share changeable in place, the months named once; Make plan writes exactly that and Cancel nothing, and `start_plan` is the same proposal for a conversation | M59 |
| D-581 | 2026-11-11 | The app is a window that never scrolls, and Guide me opens only from a press: the shell is the positioned frame and the page itself cannot scroll; the new document's offer is gone, and Home's Getting started line is dismissed per document with Dismiss | M59 |
| D-582 | 2026-11-11 | A new ledger document shows what M59 U1 picked: the rail holds back each place until the document holds what it shows, Home before a read is the band and Getting started, and Transactions and By merchant put their filters behind Filter and their rarer acts behind More | M59 |
| D-583 | 2026-11-11 | The app in Hebrew: one translation layer for the whole app, Hebrew for everything a ledger document shows after M59, a full right-to-left mirror with English unchanged, the language following the computer until Settings says otherwise and kept per machine, and M59 with M60 shipped as one desktop release after the maintainer tries both | M60 |
| D-584 | 2026-11-11 | The translation layer is hand-rolled in `src/i18n/`: English the source with typed keys, Hebrew one file per area and held complete once it has one, the language the app's entry alone follows, Settings › Language a place of its own, and the shell given its words over the bridge | M60 |
| D-585 | 2026-11-11 | The Hebrew screen's words are a `screen_hebrew` column on the term rows, one word per thing in both languages; a button is a verbal noun, and a word a statement prints is the screen's word | M60 |
| D-586 | 2026-11-11 | Right to left by logical sides: every class and rule that names a side names the start or the end, a chart and a bar placed by measuring stay left to right, a key steps the way its buttons are drawn, and a figure reads as written inside Hebrew | M60 |
| D-587 | 2026-11-11 | A new ledger is seeded in the app's language and keeps it: the categories' Hebrew names sit beside `seededIds.json` under the same ids, a document's seed language is read from its own rows, and the page passes the app's language while `create_document` and `keep_packs` take `language` | M60 |
| D-588 | 2026-11-11 | The shell's words are bundled, not sent: its menu, dialogs and windows' titles are the catalogue's `shell` area, read by `electron/language.ts`, and the page sends only which language — kept in `settings.json`, the computer's until a page has said | M60 |
| D-589 | 2026-11-11 | A translated screen's words are the catalogue's, and a test that parses its files fails on one written inline; a count is a `one`/`other` pair, a sentence holding a document's value is filled with elements, a record the document keeps stays as written, and a card a Hebrew ledger makes in place is `כרטיס 1234` | M60 |
| D-590 | 2026-11-11 | The second half of the screens speaks through the layer: a sentence with a value in it is one word with placeholders drawn by `Phrase`, a word outside a render is `tNow`, a category path's arrow points the way its own words run, a menu opens from its control's start edge, and a test reads the source for typed English | M60 |
| D-595 | 2026-11-16 | One test and one name for what M60 U4 and U5 built twice: `words.test.ts` holds every translated screen, and `Phrase` is the one way to draw a sentence with things in it | M60 |
| D-591 | 2026-11-15 | `start_here` says what a milestone still owes: the milestones nothing under them holds open, and the built units rows still point at, read from views a document already declares, with no new unit state | M61 |
| D-592 | 2026-11-15 | A landing lists the unit's open review entries beside its report and accepts in the same call the ones named by the start of their `do`; nothing picks which the report proves, a child's proposal never accepts, and nothing new is written on an entry | M61 |
| D-593 | 2026-11-15 | A landing takes `follow_ups`, each a planned unit (with a brief, under Later unless it names a milestone), an open question or a review entry, written with the rest; a report that sounds owed and names none is quoted back, never refused | M61 |
| D-594 | 2026-11-16 | Offering a format is a named step of the job: the server's instructions say to offer one, unasked, when one kind of fact keeps turning up as prose, and `start_here` asks the person once where it offers to close a milestone | M61 |
| D-596 | 2026-11-17 | A form's field is sized by dragging its edge, and the width is the form's own: kept in the input view's address as `width:<column>=<px>`, the same on a dashboard's block and on the form's page, set in a conversation with `arrange_views` `widths`, and never the format's table widths | Later |
| D-597 | 2026-11-18 | A row's action is carried by the conversation that wrote the row, through the connectors that conversation already has; a row typed in the app waits, pending in the document, for the next conversation; Emerald holds no login of another service and starts no session of its own | M62 |
| D-598 | 2026-11-18 | A conversation asks once for everything waiting — these rows were added, act on them? — and deleting a row, or moving it to another state, leaves what its action made elsewhere alone | M62 |
| D-601 | 2026-11-23 | A format's rows go out as JSON: a subcommand of the server, a tool that writes only inside the document's folder, and saved exports as rows; money as exact text beside its currency, the same bytes every time | M63 |
| D-602 | 2026-11-23 | The export tool is marked a write: it reads the document and never writes it, so parity counts it a read, but it writes a file, so `readOnlyHint` is false, not destructive, idempotent | M63 |
| D-603 | 2026-11-23 | A nest is one string a person types — `keyword.card as=keywords order=position` — the same on the command line, in the tool and in a saved export's cell; its link back is read off the graph, refused when there are two, and left out of each child | M63 |
| D-604 | 2026-11-23 | Saved exports are the exports pack's one format, `export`, named by its unique `file`; a refused row is reported and the others still written, the run exiting 2, and a document with none exits 2 naming the pack | M63 |
| D-605 | 2026-11-23 | The desktop app writes a document's saved exports from Settings › Export: the page works the bytes out with the command line's own code, moved out of the plugin; the main process holds each file to the open document's folder and compares it on disk without handing its bytes to the page; and Export is offered to a document keeping the ledger or the exports pack | M63 |
| D-606 | 2026-11-25 | The UI is redesigned, not reviewed again: three working directions for the maintainer to pick one, screens built for a newcomer, density measured and budgeted, what leaves a screen kept one click behind, the ledger first and then the engine | M64 |
| D-607 | 2026-11-25 | A month counts a card purchase in the month it was bought, saved is what was put aside from that month's money, and Home opens on the last finished month | M64 |
| D-608 | 2026-11-25 | No session reads the maintainer's own documents any more: a synthetic year stands in, the session picks the design direction, his one look is the real Home in the app, and an Impeccable finish review checks taste in his place | M64 |
| D-609 | 2026-11-25 | How D-607 is built: one basis file every month's figure reads, a card holds a month open until its next statement is read, saved never above a positive left over, and what stays on the charge date | M64 |
| D-611 | 2026-11-25 | The synthetic year is made at build time, ending in the build's own month, its statements written per month from one JSON source and read through the ledger's own import; the specimen page opens in the dev and demo builds only, its panes themed by a class | M64 |
| D-612 | 2026-11-25 | Density is read off one snapshot of `main` by tested arithmetic: a block is a heading-led section, a table, a chart, a list of three rows or a `data-block`, a figure is the secondary-number step or a `data-figure`, a budget is a maximum per route; `--shots` paints each screen at its whole length into `.probe/shots/` beside one contact sheet, and the inventory is `docs/redesign/screens.md` | M64 |
| D-613 | 2026-11-25 | A card statement's printed total is compared with its rows' signed sum, charges less refunds, and every row's magnitude stays only as the second reading | M64 |
| D-614 | 2026-11-25 | Home and the rail take direction A, the report: the month said as one sentence with left over its one figure, a typographic rail, detail in a side panel; with B's month strip as the pager and C's waiting list and palette; the flows leave Home's figures and Plex gains a light weight for the hero | M64 |
| D-615 | 2026-11-25 | The report becomes the design language: A's tokens and two type steps, Plex in four weights, a rail of words whose sections' views are their tab strip, a kit of eight displays chosen by the shape of the data, a side panel and a waiting list, six ui rules rewritten and four added, and a density budget whose exempt list only shrinks | M64 |
| D-616 | 2026-11-25 | Home is rebuilt as the report: the month in one sentence, left over its one figure, what waits one strip below it, four tiles that open their breakdowns beside the page, the fourteen months as the pager, and where it went beside the plan; All months and the by-month chart are the Year screen's, and a redesign-screen skill every later screen follows | M64 |
| D-617 | 2026-11-25 | Where a screen's interactions open: reading more in the side panel, one value in place, a form of several fields in the same panel, a job of several steps on a page of its own with one way back, a choice in a popover, and a dialog only to confirm what cannot be undone | M64 |
| D-618 | 2026-11-25 | Transactions is rebuilt as the report: each tab answers first in one sentence, its views are one tab strip, a row, a rule from a fix and what is left out open beside the rows, a selection acts from the table's own header row, and what was just done keeps its place with its Undo | M64 |
| D-619 | 2026-11-25 | Reading files is the report: the batch said first in one sentence, Write in the list's own header row, a statement's gap beside the list rather than on a page, a removal undone where it was, a reader's delete asked at its button, the mapper's one way back at its head, and Readers one translated list | M64 |
| D-620 | 2026-11-25 | Paychecks is rebuilt as the report: the month's paycheck in one sentence, net pay its one figure, the gross divided into taxes, funds, the rest and the net, each opening its lines beside the page (taxes by deduction type, month and year so far), what waits one strip below, net by month as the pager and every paycheck in a table; Deduction types reads as a table whose rows open their form beside it; a delete deletes at once with Undo where it happened, and the slip's form stays a page of its own | M64 |
| D-621 | 2026-11-25 | Plan is rebuilt as the report: net pay and what the bills take first said as one sentence with whether every shekel has a job, to split its one figure, what waits one strip below it, the split's bar with each bucket held against a month, and the bills one row each with its one choice in place; a bucket, a bill, net pay, the cushion and the plan's months open beside the page | M64 |
| D-622 | 2026-11-26 | Wealth is rebuilt as the report: net worth, funds, goals and debts each answer in one sentence with one display figure and the kit's display for their shape, what waits one list below, then one table whose rows open beside the page; fee impact, the deposit check, a net worth row and the goals' projection move into the side panel, and a removal asks in the row's own menu where no undo is honest | M64 |
| D-623 | 2026-11-26 | Categories, Rules and the Year are rebuilt as the report: each answers its question in a sentence first; the Year is where every month is read and opened (a month opens on Home); a category, a rule, a total and the built-in rules open beside the page; a rename is in place; merging and a delete that moves rows ask at their button; deleting an unused category or a rule and archiving happen at once with Undo where it happened | M64 |
| D-624 | 2026-11-26 | The way in and around is the report: every Settings page and Assistants answer first in one sentence on a shared frame, Accounts reads as rows that open their form beside the page with a delete asked at its button, Assistants' tools open by group beside it, the front door and a document with no ledger say what to do in words with Open… added, the guide's first step names Read files and leaves its note where it stood, the waiting notice speaks only of what changes the month, and the palette says what it can do offline | M64 |
| D-625 | 2026-11-26 | The engine's formats are the report: the formats list and a format's table each answer first in one sentence (how many kinds of things, how many rows and whether they are right), what waits is one strip below, the shape, a rule set's preview and a new view or chart open beside the rows, and a row deletes at once with Undo near it (the next entry opening after a delete from its entry) while a format's delete, which cannot be undone, asks at its button | M64 |
| D-626 | 2026-11-26 | The engine's views are the report: the board, the list, the roadmap, ready, the agenda, the dashboards and the connections each answer their question first in one sentence at the lede step under the title; a card moves at once with Undo in the bar above the lanes, a dashboard's block is removed at once with Undo, and a connection opens as a form in the side panel beside the graph instead of a band across its foot | M64 |
| D-627 | 2026-11-26 | An entry and an input view read as a form: every writable field wears a hairline under it at rest, Add sits under the fields, the list's + is the one way into a new entry, an input view's Fields is a form in the side panel, the table's filter is a funnel beside a boxed search, and the formats screens say every word through the catalogue, in English and Hebrew | M64 |
| D-628 | 2026-11-26 | Undo of a delete on Rules and Categories brings the thing back whole — its id, its place, its count, its colour, the built-in rules that went with it and the rows that named it — through the create that makes one, handed what the delete took, over an engine pair that reads a row before it goes and puts it back; the rule editor, the test box, re-applying and New category choose with ChoiceField and still take a paste | M64 |
| D-629 | 2026-11-26 | Wealth's forms open beside the page and ask the few fields a person types first: the balance and its date for a fund's reading, said back in words against the last reading as it is typed, with the rest of the report one verb further and grown in place; the fund, goal, movement, debt and payment forms take the same shape (`PanelForm`), and the details take the report's ink and ramp | M64 |
| D-630 | 2026-11-26 | The kit catches up with the screens: a small button is the 32px chrome row on the body step, a choice wears a chevron and is never the platform's select, a value-shaped `ValueChoice` replaces Rules' `PickField`, the side panel's first Esc leaves a field and focus returns to the latest opener, a figure keeps its sign in Hebrew, the waiting notice is never filled; and a paycheck by hand is a `PanelForm` in Paychecks' side panel — month, employer, gross and net first, whether it adds up said in words, the slip's lines only if wanted | M64 |
| D-631 | 2026-11-26 | Plan has a Year beside its month, as Home has: each bucket's year is the sum of its months — what each month's plan gave it against what it got, January through the last month that is over, on the plan each month is on and Home's month basis — said first in words with the categories apart from the goals and debts, each bucket a meter whose months open beside the page, a month nobody could measure left out of both sums, and `plan_month` with a `year` answering the same; Plan's bar runs from the inline start, so in Hebrew it mirrors with its drag and arrow keys while the ring stays a clock | M64 |
| D-632 | 2026-11-26 | The engine's other views keep the format's one Add and one strip of controls, and say every word through the catalogue: Roadmap and Ready to start carry the table's Add behind the same refusal; the board's Lanes by, the roadmap's fold filters, In the order of, Columns and Fold all, and the ready list's Columns sit in one strip of the same classes under the tabs; a line or card left at its view's columns drops a state its group already says and a link its name already says; and a sentence the engine builds for a screen is a key and its parts, said by the screen | M64 |
| D-633 | 2026-11-26 | A figure that sums a period up carries its sign's colour — Home's left over and its sentence's two amounts, the Year's left over, Plan's to split, net worth, and a statement's gap in `negative` unless it is nothing — while every other figure stays ink; a list cut short grows in place and never opens the side panel; a plan's meter past its plan draws the plan as a tick and says the share in words; and the probe lays every line out afresh after stretching a page for its picture | M64 |
| D-634 | 2026-11-26 | A rule made outside Rules is made where it was asked for — Transactions and By merchant open Rules' whole editor in their side panel, save it there, and the note says it was made with Undo and *Open in Rules*, which opens that rule in its editor; the platform selects left outside the kit become `ValueChoice`; and a new paycheck opens on the month after the newest slip when last month already has one | M64 |
| D-636 | 2026-11-26 | A file is read through a door named for its kind and drawn with its glyph: Home's header carries *Read bank and card statements* (filled) with *Read paychecks* beside it — one button per kind, not one *Read files* that asks the kind; a fund report is read from its fund as *Read a fund report*; the palette names all three; a waiting line opens its own kind's reader; and a file picked or dropped anywhere is still read as what it is | M64 |
| D-637 | 2026-11-26 | A sentence the engine builds whose parts are sentences of their own is a `Spoken` — a key and parts that may be `Spoken` too — whose English the engine renders from a table the catalogue's English must equal; a helper in `src/ui/formats/` takes a `t` that defaults to English instead; and a sentence says a format by its title in Hebrew, never by an English plural | M64 |
| D-639 | 2026-11-26 | Wealth's details spend only the list's seven type steps — a label is a caption, a figure that does not answer its section is the heading step, the one that does is the kit's tile step — and one primary: the fund detail's Add reading is secondary beside the list's; a detail route is budgeted by `:id`, whichever row it opens; a wealth tag is text and a dot; and a holding reading's refusal is a code and its parts, said by the screen | M64 |
| D-640 | 2026-11-26 | A debt's payoff month is one calculation, `payoffMonth` in `src/domain/debt.ts`, which the debt's detail and the Debts list both read: the payments still to make start in the month after the newest one already recorded, or this month while this month's has not landed | M64 |
| D-642 | 2026-11-26 | Every route is inside its density budget and none is exempt: the last, reading files onto a format, is redesigned with its question as its title and choosing files as its action, and its ceiling counts the two pickers the old measure missed; a question asked where its button was behaves as a popover (`useAskHere`); the page's pictures of the ledger are retaken on the redesigned screens | M64 |
| D-643 | 2026-11-26 | Emerald's page is laid out as a report: an index of words in place of the timeline, the section you are reading in semibold ink with a 6px accent square; what it is answered first at the display step in the light face; and every section one sheet on twelve columns, its question small, its answer as the heading, what backs it beside them and the evidence across the width beneath; no claim, tour, reel or picture is lost and none is retaken | M64 |
| D-644 | 2026-11-26 | A side panel's width is the reader's: its inner edge drags, steps with ← and → and goes back to its default on a double-click; the width is a preference of the machine (`localStorage`, never the document), one for every side panel and one for the wealth lists' pane; between a floor of 360px and a ceiling of half the window | M64 |
| D-645 | 2026-11-26 | Closing a goal that still holds money asks, at its Close, whether the money was spent: spent, `closeGoal` records the withdrawal of what it holds in each holding (a typed money-out row whose why is *spent on the goal*) and closes it in one write, undoable; not spent, it closes and the money stays held; a goal's panel takes money out beside money in; `close_goals` is the conversation's half | M64 |
| D-646 | 2026-11-26 | A screen fills the window's width: no page frame, board, roadmap, table, form grid or chart is held narrow by a fixed cap; prose alone keeps its measure, and a chart is drawn at the width it is shown | M64 |
| D-647 | 2026-11-30 | An entry and a format can be typed in Emerald: a Form/Typed switch on every input view, on New entry and on a format's screen, both on one draft; plain lines, a blank line between entries, and Form unless Typed was chosen | M65 |
| D-648 | 2026-11-30 | Typing has suggestions and colouring from its first unit: an open-source editor component bundled with the app and loaded only when Typed opens, and the colouring is quiet | M65 |
| D-649 | 2026-11-30 | The tools take the same typed text: `record_format_rows`, `declare_format` and `extend_format` gain `text`, read by the screen's reader, and one text declares several formats that point at each other | M65 |
| D-650 | 2026-11-30 | The typed editor is CodeMirror 6: four of its packages, MIT, one chunk of about 295 KB (96 KB gzipped) imported the first time an editor is shown, wrapped as the kit's `TypedEditor`, which knows nothing of formats | M65 |
| D-651 | 2026-11-30 | A typed entry's problems carry a kind and a place: a column nobody typed is said at its entry's first line, an input view's asked defaults are typed and its set ones written beneath, and drafts go back to text in their own order | M65 |
| D-652 | 2026-11-30 | A typed format's words, a name line after a blank line, and what the short spelling does not say kept as it is and counted in one sentence beside the text | M65 |
| D-653 | 2026-11-30 | Typed text through the tools: a refusal names its line counted from 1, `text` beside any other declaration argument is refused, and `formats` ends with an As text section | M65 |
| D-654 | 2026-11-30 | Form or Typed on a screen: an input view keeps Typed in its address as `input:typed=true`, set by `arrange_views typed`; what is missing is said once Add is pressed; Ctrl+Enter adds; the switch is a radio pair, not drawn on a view being made; New entry's Add opens the one entry it wrote, or goes back with several | M65 |
| D-655 | 2026-11-30 | A new format typed: one format on the screen, a second name line refused at its line and Form refused while the text holds two; every change of the text read into the one draft the screen judges; the panel keeps the plan, the refusals and Create, and holds Create while a line is wrong; the choice is the window's, `fc-format-way` | M65 |
| D-656 | 2026-11-30 | An existing format typed: Form or Typed beside its rows on the one draft and the same plan; the name line refused when changed; a renamed line is a drop and an add, so a column holding rows is refused at the line that took its place, saying a rename is Form's; a pack's column refused at its line; a deleted line's refusal at the name line; `extend_format text` is the whole format | M65 |
| D-475 | 2026-10-14 | Finding an entry, three ways, each landing on the one entry view: a format in the rail is a folder that opens to its first twelve entries in its own order, with a filter line and *All n*; the entry at `entry/:id` keeps the list of its format beside it, the pager made visible, walked with the arrow keys and holding the address's search; and the palette finds entries by name first, then by any column, through `searchDocument` (driver's picks, not yet the maintainer's) | M37 |
| D-379 | 2026-10-05 | The ledger reads the figures its formats declare — a debt's balance, a goal's totals, a payslip's unexplained and saved, a fund's latest — and a reading's price check is an identity | M36 |
| D-359 | 2026-10-04 | A broker statement is read by the conversation and written in one batch: each row keyed by its value date, amount and the printed balance after it, the balances checked row by row, and the holdings table as readings | M30 |
| D-318 | 2026-10-02 | A loan payment is spent, not moved: DEBT_PAYMENT leaves MOVED_KINDS, and its categories sit under Spending | M28 |
| D-317 | 2026-10-02 | A salary comes in once: the slip is the figure, the deposit that paid it proves it, and a gap is shown, never picked | M28 |
| D-316 | 2026-10-02 | A category on the Money moved tab is moved, not spent: inside saved, out of went out, and Home lists it | M28 |

---

## Open milestones

The entries of the milestones that are not closed, in number order — whichever milestone each is
(its `decision` row says). A closed milestone's entries leave this file; the index above names
its milestone, and its `decision` rows are the record. M19's, M20's and those of the eleven
milestones closed after M27 (with D-307, M27's own) left together on 2026-10-08 (M43 U5),
thirteen closures late: the step was remembered by hand and was not.
**Now `npm run docs:check` fails while a closed milestone has an entry here**, and
`node scripts/archive-decisions.mjs` is the fix — it moves the entries, repoints their index rows and
rewrites every link to them.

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

## D-632 · 2026-11-26 · The engine's other views keep the format's one Add and one strip of controls, and say every word through the catalogue: Roadmap and Ready to start carry the table's Add behind the same refusal; the board's Lanes by, the roadmap's fold filters, In the order of, Columns and Fold all, and the ready list's Columns sit in one strip of the same classes under the tabs; a line or card left at its view's columns drops a state its group already says and a link its name already says; and a sentence the engine builds for a screen is a key and its parts, said by the screen <a id="d-632"></a>

**Context.** M64 F17-F20, after U14 (D-626) and F9 (D-627). Switching from Table or Board to
Roadmap or Ready to start lost the format's one primary Add; the roadmap's title row held three
fields and cut the fold's filter to *Filter unit b*; the board, the roadmap and the ready list each
drew their controls their own way. The taste check found the ready list's rows each saying PLANNED
under *Ready to start* and a unit's milestone `M2` beside its ref `M2 U3`, on the board too. And
probe:screens in Hebrew still found English on the board (47), the roadmap (24), ready (18), the
agenda (19) and the connections (73), and in sentences `src/domain/format` builds for a screen.

**Decision.**

1. **Roadmap and Ready to start carry the table's Add** (`FormatLinkViews`' frame): hidden behind
   the same refusal (`rowWriteRefusalOnScreen`, a read-only copy), and opening what the table's opens
   — the default input view, or a new entry. One primary on every view of a format.
2. **The views' controls are one strip under the tabs** (`VIEW_STRIP` in `BoardView.tsx`): the
   board's *Lanes by* and *Columns*; the roadmap's filters for what it folds (moved off the title row
   and wide enough to say whose rows), *In the order of*, *Columns* and *Fold all*; the ready list's
   *Columns*. *Columns* is a text action like *Fold all* beside it. A roadmap row's dot still folds it
   for the pointer, but the chevron is its one keyboard stop.
3. **A line or a card at its view's own columns says nothing its group or its name says**
   (`lineColumns.ts`): no state chip on the ready list when its ready state is one member
   (`chosenLines(…, grouped)`), and no link whose words are whole words of the row's name
   (`namedByRow`: `M2` in `M2 U3`, never in `M20 U1`). A column chosen under *Columns* is drawn
   regardless.
4. **The words are the catalogue's, in English and Hebrew**: `views` (board, list, roadmap, ready,
   agenda, day words, *Columns*), two new areas `connections` (the graph, *Every connection, in
   words*, the connection form) and `dashboards` (blocks, making one, a rollup), and `formats` (making
   a format, a column's questions, Show as, a range, the input view's kept and lacking sentences).
   Every file is on `words.test.ts`' translated list.
5. **A sentence the engine builds for a screen returns a key and its parts** (`Said<K>` in
   `view.ts`: `showAsKey`, `tickSaid`, `relativeDaySaid`, `dueSaidOf`, `figureRangeSaying`), and the
   screen says it with `t()`. `src/domain/format` imports nothing from `src/i18n`, not even a type
   (`boundary.test.ts`), so the keys are literal types `t()` checks where it is called. The English
   functions stay for the plugin, which answers a model in English; a function the screen also calls
   takes an optional `t` that defaults to English (`cellText`, `keptSentence`, `lackingSentence`,
   `creationOf`).

**The budget** for `#/formats/milestone/roadmap` and `#/formats/unit/ready` rises by what the Add
costs (an action, a word, the filled colour) — the brief asked for the Add, and the table's route
already pays it.

**Still English** (follow-ups M64 F35-F37): the connections' sentences built in
`src/domain/format/connections.ts` (`edgeWords`, the panel's headline, a column's endpoint hover),
the dashboard's helpers in `src/ui/formats/dashboard.ts` and the refusals of `madeInPlace.ts` and
`inputBlock.ts`, and quick add's placeholder in `listView.ts`; and type tiles (`TYPE_WORDS`).

**Rejected.** Keeping the Add on the table alone (switching views lost the one action the format
asks for). A per-view toolbar of its own (three looks for one job). Importing `MessageKey` into the
domain (the boundary forbids it, and a literal key type checks the same at the call).

## D-647 · 2026-11-30 · An entry and a format can be typed in Emerald: a Form/Typed switch on every input view, on New entry and on a format's screen, both on one draft; plain lines, a blank line between entries, and Form unless Typed was chosen <a id="d-647"></a>

**Context.** The maintainer, 2026-11-30, from use outside this repository: shaping a structure by
filling a form, a field or a column at a time, was slow where typing it would have been quick. He
pictured an input inside Emerald where a new format is typed as its name and its columns, a computed
column among them, and a new entry is typed the same way. The session's first answer was a checker
for the text file in a person's own editor, which was not what he wanted. The forms already keep
what is typed as text and hand it to one checker (`rowDraft.ts`, `draft.ts`; D-219, D-227), so typed
lines are one more way to collect the same text, not a second way to write.

**Decision.** (M65. His picks are 1, 4, 5, 6, 7 and 8, and plain lines over braces after seeing
both; the rest the session's.)

1. **Where.** A Form | Typed switch on every input view (its page and its dashboard block), on New
   entry and on a format's screen, new or existing. Not a separate kind of input view. Form opens
   unless Typed was chosen; an input view keeps the choice in its address, so the document carries
   it, and New entry's and a format's screen's choice is the window's.
2. **One draft.** Both views sit on the draft the form already keeps and go through the engine's one
   coercion and one set of declaration problems. Switching loses nothing.
3. **Plain lines.** An entry is `column: value`, a line each, which is the row block a text document
   already writes. A format is its name, then a column a line, `name: type` with its words after it,
   and a computed column as `name = expression`. A pasted JSON object or list is still read.
4. **English words in every language** (the types, `required`, `unique`, `choice`), so text passes
   between a person, a model and a file. The suggestion list shows the reader's language beside each.
5. **Several entries at once.** A blank line starts the next, and Add writes all of them or none.
   With more than one typed, switching to Form is refused, naming how many.
6. **A column the input view does not ask** is refused at its line, as the form cannot set it either.
7. **An existing format** opens as typed text and is changed there, with the refusals changing its
   columns has today. What the short spelling cannot say is kept, never dropped.
8. **The word is Typed**, not Text, which is a column type's name on the same screens.

**Rejected.** An editor outside the app with a checker as the only way to type (the session's first
proposal). Braces, quotes and commas: a missing comma is a mistake that says nothing about the data.
A separate kind of input view. This is not D-219's rejected paste box, which had no checking and
stood in the form's place: this checks as you type, suggests, and sits beside the form.

**Consequences.** `src/domain/format/` gains a reader for typed entries and one for typed formats,
each with its inverse; an input view's address gains its choice. Open: M65 #4 (whether the file
spells a format the short way too) and M65 #5 (a rename by typing). A list of rows inside a row, and
fields that apply only for some choices, were raised with this and are open questions of their own.

## D-648 · 2026-11-30 · Typing has suggestions and colouring from its first unit: an open-source editor component bundled with the app and loaded only when Typed opens, and the colouring is quiet <a id="d-648"></a>

**Context.** The session proposed a plain text box first, with suggestions and colouring later,
because suggestions at the cursor are the part that is hard to do well. The maintainer wanted both
from the start.

**Decision.** (M65 U2.)

1. **A real editor component**, not a text box: an open-source npm dependency, bundled and served by
   the app itself and loaded on demand as the PDF reader is, so offline holds (D-124) and a person
   who never types pays nothing. The unit that adds it picks it, judged on suggestions at the
   cursor, its own undo, an input method, Hebrew inside a left-to-right line, a screen reader, its
   size and its licence, and records the pick.
2. **Suggestions at the cursor.** In an entry: the columns not typed yet (required first), a
   choice's members, a link's rows by name, a date's one-day words. In a format: the types after a
   name, the words a type takes, the formats a link can point at, a computed line's columns. The
   keys are `ChoiceField`'s: arrows move, Enter or Tab takes, Esc closes.
3. **Quiet colouring** (his pick over a code editor's colours): names in strong ink, values in ink,
   types and words in `ink-secondary`, `negative` only for a problem, whose sentence is said under
   its line so colour is never the only carrier. A line still being typed is unfinished, not a
   problem (D-219).

**Rejected.** A plain text box first. An editor built by hand, which is where suggestions at the
cursor, undo, mixed direction and screen readers go wrong. A code editor's colours, which would be
an exception to colour carrying meaning.

**Consequences.** The stack gains one dependency, named in `CLAUDE.md` and `docs/02-architecture.md`
by the unit that adds it.

## D-649 · 2026-11-30 · The tools take the same typed text: `record_format_rows`, `declare_format` and `extend_format` gain `text`, read by the screen's reader, and one text declares several formats that point at each other <a id="d-649"></a>

**Context.** The maintainer asked whether typing helps a model too or only a person. A model
declares one format a call today, each column an object, and shows a person its proposal in a shape
the app cannot take back.

**Decision.** (M65 U6, and M65 U7 for `extend_format`.) A conversation types too (D-227).
`record_format_rows text:` takes entries as the screen does, several with a blank line between and an
input view's defaults by `view`. `declare_format text:` takes one format or several in one call,
checked together as a text document's declarations are (D-336), so formats that point at each other
need no order. `extend_format text:` changes an existing one. A refusal names the line. The JSON
arguments stay, and both given is refused. `formats` with a format ends with its short text, so a
model reads the spelling it can write. What a model proposes in a conversation is then text a person
can paste into the app, and the reverse.

**Rejected.** Text on the screen alone (parity, D-227). Replacing the JSON arguments (every
conversation written against them would break).

**Consequences.** It helps a model mostly on formats (one call, and smaller: an estimate, not
measured) and little on rows, which already go as a list in one call. Open: M65 #4, whether a text
document writes a format's columns in the short spelling too.

## D-650 · 2026-11-30 · The typed editor is CodeMirror 6: four of its packages, MIT, one chunk of about 295 KB (96 KB gzipped) imported the first time an editor is shown, wrapped as the kit's `TypedEditor`, which knows nothing of formats <a id="d-650"></a>

**Context.** D-648 asked for a real editor component, picked by the unit that adds it on
suggestions at the cursor, its own undo, an input method, Hebrew inside a left-to-right line, a
screen reader, its size and its licence. M65 U2 adds it to the kit with a specimen; no screen uses
it yet.

**Decision.** (M65 U2.)

1. **CodeMirror 6**: `@codemirror/state`, `@codemirror/view`, `@codemirror/commands` and
   `@codemirror/autocomplete` (which bring `@codemirror/language` and a few small helpers), all MIT,
   which AGPL-3.0 carries. On the criteria: its suggestion list is anchored at the cursor and asked
   of the caller on every keystroke; history is its own; it edits through the browser's
   `contenteditable`, so the system's input method works; a mark can be a bidi isolate whose
   direction comes from its first strong letter, and its cursor motion understands isolates, so a
   Hebrew value sits whole inside a left-to-right line; the field is a named textbox, the list a
   listbox whose selected option is the field's active descendant, and a problem is reachable as the
   field's description.
2. **Loaded on demand** as pdf.js is (D-141): `src/ui/components/typedEditorView.ts` is the only file
   that imports it, and `TypedEditor.tsx` reaches it through a dynamic `import()` the first time an
   editor is shown, so the first paint does not carry it (`typedSpans.test.ts` fails on a static
   import). One chunk, **about 295 KB minified, 96 KB gzipped**, served by the app: no worker, no
   font, no request (D-124). Until it arrives the text is shown as it is, in the same box.
3. **The kit's `TypedEditor`** takes the text and a change handler, a function from text and cursor
   to suggestions, problems each with a line, a span and a sentence, and spans to mark as a name, a
   value or a word. Mono at the body step, square, a hairline, colours and sizes from `tokens.css`,
   and `--shadow-pop` on the suggestion list alone. A name is Plex Mono's 500, a face added beside
   the 400 and fetched only when one is drawn. The keys are `ChoiceField`'s while the list is open;
   with none open Tab is the browser's and Esc goes to whatever holds the field. The caret is the
   browser's, so nothing of it animates, and the list enters by `fc-pop-enter`, which reduced motion
   stills.

**Rejected.** A large code editor of the kind that ships language workers and fonts of its own:
megabytes, and workers fetched from a URL, which the shell refuses. A rich-text editing framework:
its document is paragraphs and marks, not lines, and suggestions, colouring and the lines'
direction would be built on top of it. A text box with a coloured copy drawn behind it, and the
small packages that pop a list beside a text box: that is the editor built by hand D-648 rejected,
where mixed direction and screen readers go wrong.

**Consequences.** The stack names it (`CLAUDE.md`, `docs/02-architecture.md`), and
`THIRD_PARTY_NOTICES.txt` carries its licences from the lock file. U3 to U5 draw Typed with it.

## D-651 · 2026-11-30 · A typed entry's problems carry a kind and a place: a column nobody typed is said at its entry's first line, an input view's asked defaults are typed and its set ones written beneath, and drafts go back to text in their own order <a id="d-651"></a>

**Context.** M65 U1 reads typed lines into row drafts with no screen, for the screen (M65 U3) and the
tool (M65 U6) to share. The brief settled the spelling and the refusals (D-647); four things a reader
of the result needs were left to the unit.

**Decision.** (M65 U1, `src/domain/format/typed.ts`.) (1) Every problem carries a kind: `value` is
the engine's sentence about a column that was typed, at its value; `missing` the engine's about a
required column nobody typed, which has no line of its own and is put at its entry's first line;
`unknown`, `twice`, `view` and `json` are what only the text gets wrong, at their line. The screen
chooses when to draw a `missing` one; the reader never holds one back except for the column being
typed on the unfinished line. (2) On an input view, a default on an asked column is typed into the
starting text, so deleting it leaves the field empty, as clearing the form's field does; a default
on a column it does not ask is written beneath what was typed and is never a line. (3) Drafts go back
to text in each draft's own key order, an empty field as `column: ` with nothing after, and a link a
form picked by the name its labels give; the starting text is a draft written the same way, so text
to drafts to text is the same text. (4) What may come next at the cursor is data: a list with the
range it replaces, or, after a link, a request the caller answers with the target's rows by name
(`rowSuggestions` turns the answer into suggestions, a list of links gaining one more name).

**Rejected.** A missing column's problem dropped while typing (a row that cannot be added would look
ready). Merging asked defaults under the text too (a deleted default would come back unseen). A
draft written in the format's order (a person's order would change on every switch).

**Consequences.** M65 U3 draws `missing` problems where it likes and passes `cursor`; M65 U6 hands
each entry's `offered` to the write, all entries or none.

## D-652 · 2026-11-30 · A typed format's words: `to`, `found by`, `in`, `per`, `scale`, `min`, `max`, `required`, `unique`, `of` with a choice's members last, and `—` before a note; a name line after a blank line, with `title` only when it is not the name in words; and the claims, totals, rollups, row constraints, rule sets and prose are kept as they are and counted in one sentence beside the text <a id="d-652"></a>

**Context.** D-647 settled plain lines, `name: type` with its words after it and `name = expression`,
and left the words themselves, and what happens to what the short spelling does not say, to the unit
that writes the reader (M65 U4).

**Decision.** A column line is `name: type` and then, in this order as written and any order as read,
`to` a format, `found by` a date (`found by date in period`), `in` a unit, `per` another, `scale` the
places, `min` and `max` a figure, `required`, `unique`, and `of` a choice's members, a comma between
each, last because a member may hold a space. A note follows `—` (or `--`, which reads the same). The
type is written as its English screen word in lower case (`whole number`) and read as that or the
stored word. A word the type does not take is refused at its place on the line rather than dropped,
so `money in g` is said, never quietly lost. A format starts at a line holding only its name, the
first line or one after a blank line; `title` and what a person calls it follow the name only when
that is not the name in words (`recipe_line title Line of a recipe`). A bare word straight under a
column is that column missing its type, not a new format. The claims, totals, rollups, row
constraints, rule sets, the prose and the pack's hold are carried untouched from the format the text
revises, and counted in one sentence beside the text (`2 claims and the notes are kept as they are`),
never written into it and never dropped.

**Rejected.** A line of its own per claim and rollup, in the `.format.md` sentence (a claim's `=` is
a computed column's `=`, and a person editing a claim's line would be editing what the form edits
elsewhere). `note` as a word (a column, a format and a unit can each be called that). The title on
every name line (a diff on every format over a fact the name already says).

**Consequences.** A format typed from nothing can carry no claim or total until the form or the JSON
arguments add one. A column renamed in the text reads as one removed and one added; telling a rename
apart is for the screen that opens an existing format (M65 U7).

## D-653 · 2026-11-30 · Typed text through the tools: a refusal names its line counted from 1, `text` beside any other declaration argument is refused, and `formats` ends with an As text section <a id="d-653"></a>

**Context.** D-649 gave `record_format_rows` and `declare_format` a `text` argument, read by the
readers of M65 U1 and U4, and left how a refusal points at its line and where `formats` puts the
short text to the unit (M65 U6). The two readers count differently: U1's lines from 1, U4's from 0.

**Decision.** A refusal says its line counted from 1, as a person and an editor count, whichever
reader found it: a row batch adds a *Line* column to its refusal table (the entry's own line for a
problem in the text, the entry's first line for one the write found, a link to no row among them),
and a declaration lists each problem as `line N:` or names a refused format with its name line.
`declare_format text:` is refused beside any other declaration argument (`format`, `columns`,
`formats`, `claims` …), naming them, since a text plus a claim would be two declarations of one
format. `formats` with a `format` ends with an **As text** section: the format in the short
spelling in a code block, then U4's kept sentence when there is one.

**Rejected.** Moving U4's lines to count from 1 (its screen and tests read offsets and a 0-based
line, and the shift is one place in the tool). Merging a text with JSON `claims` in one call (a
second way of saying one format, and the first place two spellings could disagree).

**Consequences.** A claim or a total still needs the JSON arguments or `extend_format`; `extend_format
text:` is M65 U7's.

## D-654 · 2026-11-30 · Form or Typed on a screen: an input view keeps Typed in its address as `input:typed=true`, set by `arrange_views typed`; what is missing is said once Add is pressed; Ctrl+Enter adds; the switch is a radio pair, not drawn on a view being made; New entry's Add opens the one entry it wrote, or goes back with several <a id="d-654"></a>

**Context.** D-647 and D-648 settled where the switch goes, that both views sit on one draft and that
Add writes every entry or none; M65 U1 left when to draw a column nobody typed to the screen (D-651).
M65 U3 put Typed on an input view's page and block and on New entry, and met five things the brief
did not say.

**Decision.** (M65 U3, `src/ui/formats/typedEntries.ts`, `useTypedEntries.ts`, `FormTypedSwitch.tsx`.)
(1) An input view keeps its choice in its address as `input:typed=true` beside `width:` (no column's
name holds a `:`, so it is never read as a column held), absent being Form; `arrange_views view:saved
kind:input typed:true|false` sets and clears it, as `widths` sizes. New entry's choice is the
window's, `fc-entry-way:<format>` in `localStorage`. (2) Before Add is pressed, a column nobody typed
and a line left empty are held back, as the form says what is missing only once Add is pressed;
everything else is said under its line as it is typed, and Add is off while anything drawn stands.
Pressed, the text is read whole (no line held back), each entry is judged by the form's own judge
(`judgeEntry` on the page and New entry, `stageInput` on the block), what that refuses is said at its
entry's line, and all are written in one transaction. (3) Enter starts a line in Typed, so Ctrl+Enter
adds, as Ctrl+Enter adds from any of a form's fields. (4) The switch is a choice and not an action:
the platform's radio pair drawn as two square words, one Tab stop, the arrows between them. It is not
drawn on an input view still being made, which has no Add. (5) New entry's Add, with one entry,
opens it as the form's Add does; with several it goes back to where New entry was opened from, whose
list holds them. (6) On a dashboard block, Typed is kept at one column wide: at the body step the
line holds 29 characters in a 1440px window and 17 in a 1024px one, and longer lines wrap; the line
saying how to type is left off the block.

**Rejected.** A second level of tabs for the switch (one level of tabs). Two buttons as radios (they
would count as two actions and put New entry over its density budget for one choice). Drawing every
problem from the first keystroke (the starting text's empty lines would be a page of red). Staying on
New entry after several entries are added (it has no *Just added* list, and the list beside it shows
them).

**Consequences.** The engine-only tool definitions grow by `typed`, and their bound in
`server.test.ts` goes to 60.5k. M65 U6's `record_format_rows text:` reads the same text the same way.

## D-655 · 2026-11-30 · A new format typed: one format on the screen, a second name line refused at its line and Form refused while the text holds two; every change of the text read into the one draft the screen judges; the panel keeps the plan, the refusals and Create, and holds Create while a line is wrong; the choice is the window's, `fc-format-way` <a id="d-655"></a>

**Context.** D-647 and D-648 put a Form | Typed switch on the new-format screen, on the one draft,
with suggestions and quiet colouring; M65 U4 gave the reader (`typedFormat.ts`, D-652) and U2 the
editor. M65 U5 put them on New format (Start empty) and met five things the brief did not say.

**Decision.** (M65 U5, `src/ui/formats/NewFormat.tsx`, `typedFormatScreen.ts`, `ShapePanel.tsx`,
`entryWay.ts`.) (1) Every change of the text is read into the draft the screen already judges, so
the problems, what Create waits on, the plan and Create are the form's, unchanged (D-219); the text
is never judged a second way. A problem is said under its line; one the reader placed on no line
stays in the panel. (2) The panel, Typed, asks no question: it draws only what no line says, the
plan's refusals in `negative`, Create, Cancel and Copy, and holds Create while any line stands
wrong, counted in one sentence (*Not created: one line to put right*), the line being typed
included though its sentence waits until the line is left. (3) This screen makes one format: a
second name line is refused at that line, and Form is refused while the text holds two, naming
how many; several formats in one text are the tool's (M65 U6). (4) Switching keeps the draft: Form
to Typed writes the form's draft as text (its blank columns left out), and back again, while
neither view changed it, the text comes back exactly as typed, a misspelling included; what the
form added that the lines cannot say (a claim, a total) is carried untouched and counted in one
sentence beside the text, unless the document already has a format of that name. (5) The choice is
the window's, one for every format, `fc-format-way` in `localStorage`. Suggestions put in the
English word and show beside it the type's word in the reader's language where it differs, and
what each word of the spelling does.

**Rejected.** A second editor panel beside the text that asks the form's questions (two places to
change one column). Taking the first of two typed formats into Form and dropping the second (a
switch must lose nothing). Letting Create through while the line under the cursor is unfinished
(Create would write what the line has not said yet).

## D-656 · 2026-11-30 · An existing format typed: Form or Typed beside its rows on the one draft and the same plan; the name line refused when changed; a renamed line is a drop and an add, so a column holding rows is refused at the line that took its place, saying a rename is Form's; a pack's column refused at its line; a deleted line's refusal at the name line; `extend_format text` is the whole format <a id="d-656"></a>

**Context.** D-647 (7) and D-649: a format a person already has opens as typed text and is changed
there, in the app and in a conversation, with the refusals changing its columns has today (D-214)
and what the short spelling cannot say kept (D-652). M65 #5, a rename by typing, is still open, so
the brief asked for the drop-and-add reading. M65 U7 met five things the brief did not settle.

**Decision.** (M65 U7, `src/ui/formats/TypedShape.tsx`, `typedFormatScreen.ts`, `ShapePanel.tsx`,
`FormatRows.tsx`, `owner.ts`, `reconcile.ts`, `src/plugin/tools/formats.ts`.) (1) The Form | Typed
switch heads the side panel where a format's shape is changed beside its rows (M64 U13), the
window's choice `fc-format-way` as on New format. Every change of the text is read against the
stored format into the draft the screen already judges, so the plan before Save, the refusals and
Save are Form's. (2) The text's columns keep the screen's keys by name, so an unchanged column is no
change and a rename made in Form before Typed was chosen stays a rename; a name the format did not
have is a new column. (3) The name line names the format and is not edited (D-219): another name is
refused at that line, and the draft is read under the format's own name meanwhile, so the claims
are carried and the plan stays this format's. The title after `title` is words, not the table's name, and may change. (4) A
refusal of a column the text still has is drawn under that column's line. A column gone that holds
rows is drawn under the line that took its place (a column the format did not have, at its
position), with *rename it in Form, where it keeps its values*; when its line was taken out, under
the name line, since no line is left. A pack's column changed or dropped (D-269), which the engine
says format-wide, moves to that column's line the same way. (5) `extend_format text:` takes the
whole format as `formats` ends with it, read through the same reader against the stored format and
judged by the same steps as the arguments (now one shared function), dry run first (D-573); a
refusal names its line from 1 (D-653), the name line changed or a second format is refused, `text`
beside any change argument is refused, and a gone column holding rows says that `rename` keeps its
values. Found on the way: a column empty in every row made required over rows was rebuilt as a NOT
NULL column added to rows with nothing in it, which SQLite threw mid-save; the reconciler now
refuses it as `REQUIRED_ON_ROWS`, in the words an addition is.

**Rejected.** Guessing a rename from a changed line (M65 #5 is the maintainer's). Moving a gone
column's refusal to a neighbour's line (it would read as that column's fault). Letting the name line
rename the format (D-219). `extend_format text` taking only the lines that change (a text that
leaves a column out would read as dropping it).

## Related

07 Roadmap · [conventions](./conventions.md) · review · `docs/memory.emd` (the `decision` rows)
