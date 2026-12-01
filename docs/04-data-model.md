---
type: spec
project: Emerald
---

# 04 — Data model, the core

**The engine's tables hold declarations; everything a user declares is made *from* one** by the
reconciler rather than by a migration in `src/data/db/migrations/`, which is the inversion
[D-214](./09-decision-log.md) made: what is unbounded is the set of *declared* tables. This note is
the declarations; what a document keeps beside them is [04, beside](./04-data-model-beside.md), and
the tables a reading is kept in, [mapping templates](./mapping-templates.md#the-tables-a-reading-is-kept-in).

The ledger pack keeps no table of its own since migration 048 (D-282): its formats are declared,
and [`packs/ledger/04-data-model.md`](./packs/ledger/04-data-model.md) describes what they hold.
The **development pack**'s six formats (`decision`, `unit`, `milestone`, `open_question`,
`review_entry`, `inbox`) are `src/data/packs/development/formats/*.format.md`, which
`docs/memory.emd` declares word for word (`pack.test.ts` holds the two together); the **exports
pack**'s one, `export`, is `src/data/packs/exports/formats/export.format.md`, whose rows
`emerald-mcp export <document.emd>` writes. Neither seeds anything.

## What `schema_version` governs, and what it does not

`schema_version` governs **the built-in tables and nothing else.** A declared table is governed by
its own declaration, which lives in the document, so on open the app makes the tables match,
idempotently. What has to be version-compatible across builds is therefore **the declaration
language, which is one integer** — not the set of tables, which is unbounded. A document authored
on a newer build opens on an older one as long as the declaration language is understood.

**Migration is the app's job exclusively** (D-094). `openDatabase` migrates unconditionally, which
is correct where the code that migrates is the code that renders; the plugin calls
`openDatabaseWithoutMigrating`, reads the version and stops. Reconciliation is called from the
**document store** rather than from `openDatabase` for the same reason: the plugin opens a
document read-only to answer a question and must not reshape it on the way past.

## Formats — the engine, beside the app

Migrations `032` to `046` (D-216 to D-273) made these tables, which **hold declarations**; every
table above them is made from one by the reconciler, and nothing in the finance app references them
or is referenced by them (D-214).

### Format

| Field | Type | Notes |
|---|---|---|
| `name` | text | `snake_case`, and the table is `fmt_<name>`. **The prefix is load-bearing**: no built-in table carries it, so no plan the reconciler produces can reach one. |
| `title` | text | What a person calls it. |
| `language` | integer | The declaration language. A format from a newer one is **left alone and listed as unreadable**, never read down — `SchemaTooNewError`'s refusal at the scale of one format. |
| `notes` | text | The prose, verbatim, never parsed. Half of the note this design was specified against is the argument, and dropping it would make the declaration a worse artefact than the markdown it replaced. |
| `nothing_must_hold` | bool | **[H3](./history/engine-the-first-questions.md)** (D-222). **Since D-411 it is the default**: a format with no identity is allowed whether or not it said so, `declare_format` sets this when it declares none, a `.format.md` may still say `claims: none` (`checks: none` before D-417, still read), and the editor writes it on Create or Save (D-345). Meaningless once an identity exists, and a declaration carrying both is refused rather than resolved. |
| `pack` / `pack_written` / `pack_columns` | text | **Which pack owns it** (schema 47, language 13, M25 E5, D-274): its name, where its rows are written instead — the tail of every refusal — and the pack's columns, comma-separated. NULL for a person's format. **Rows are read anywhere and written only through the pack**; a person may add a column of their own and may not change or drop one of the pack's, nor delete the format. In the document, not the pack's code, because the engine-only server never loads that code. A `.format.md` says `pack:`, `written:` and `pack columns:`. |
| `created_at` / `updated_at` | instant | **`updated_at` is when the format last changed** (M47 U5, D-462): a row of it added, changed or removed — its own table's or a member table's — or its declaration saved. Moved by SQLite, by three `AFTER` triggers per table named `<table>__changed__insert\|update\|delete`, which `keepChangeMarks` makes after every adopt and reconcile and on every plugin open; no caller sets it. A text document keeps the day in a `changed.md` part (`copy_slot: 2026-10-06`), and a format it gives none is `0`, unmarked. |

### FormatColumn

**Primary key** (`format_name`, `name`). Every property becomes SQL rather than being
interpreted — a type is a storage class, `required` is `NOT NULL`, a bound is a comparison.
**There is no free-text `CHECK`**: a declaration carrying SQL is a program, the ruler forbids a
formula DSL, and a string from a model reaching `db.run` is an injection.

| Field | Type | Notes |
|---|---|---|
| `type` | enum | `text` · `integer` · `real` · `date` · `boolean` · `enum` · `money` · `link` · `quantity` · `decimal` · `month` · `instant` · `links` · `percent` · `time` · `enums` · `elsewhere` · `file`. Closed, and closed for `ColumnRole`'s reason (D-114). **`money` is two SQL columns** — `<name>_minor` and `<name>_currency` — because the app's oldest rule has no exception for a table the user declared. **`link` is the eighth** (D-224) and the first whose meaning is outside the row it is in. **`quantity` is the ninth and the second pair** (D-225) — `<name>` as a `REAL` beside `<name>_unit` — for a figure whose unit is the *row's* rather than the column's: `150 g` on one recipe line and `200 ml` on the next. **Language 6 added three** (schema 39, D-257): `decimal` is an `INTEGER` — the figure times ten to its `scale` — written and read as a decimal string, so a rate or a price per unit is never a float; `month` is `YYYY-MM`; `instant` is UTC to the millisecond, `YYYY-MM-DDTHH:MM:SS.sssZ`, written with its offset or refused. **`links` is the thirteenth** (schema 53, language 14, M27 U2, D-300): the ids of several rows of the `target`, in order, and **no column of the format's table** — each member is a row of `fmt_<format>__<column>` (`row_id`, `member_id`, `position`, primary key on the first two), which the reconciler makes, renames and drops (only when empty) like a column. It cannot be required or unique. **`percent` is the fourteenth** (schema 54, language 15, M29 U3, D-333): an `INTEGER` of millionths of the whole — `12.5%` is `125000` — entered and shown as the percent, four places fixed (no `scale`), more refused, never rounded. **A cell is read as typed** (M29 F3, D-344): `87`, `87%` and `0.87` are all 87% — a `%` makes the figure the percent, a bare figure strictly between -1 and 1 and not zero is the fraction, and `1` is 1%; a bound is always the percent. It takes no `unit`; an identity reads it as its fraction, exactly. **`time` is the fifteenth** (schema 56, language 17, M29 U4, D-335): a time of day as `HH:MM` text, twenty-four hours, `CHECK`ed by shape and `<= '23:59'`; typed plainly (`9`, `9:30pm`), no `unit`. **A `date`, a `time` and an `instant` are points**: the only arithmetic one takes part in is `end - start` with another of its type, a span in `h` (times, instants) or `day` (dates), and two times wrap at midnight. **`enums` is the sixteenth** (schema 59, language 22, M34 U5, D-398): **several members of the column's `values`**, kept as `links` is — no column of the format's table, each member a row of `fmt_<format>__<column>` (`row_id`, `member`, `position`, primary key on the first two) whose `member` is `CHECK`ed `IN` the list, so SQLite refuses a member off it and a member is a row a query finds, never a word in a delimited cell. Written as a list (one member alone is a list of one), each matched case-insensitively and stored as the list spells it; `match` is membership; a text document writes a JSON list. It cannot be required, unique or in a unit. A list changed over members it holds is refused, as an enum's is. **`elsewhere` is the seventeenth** (schema 61, language 23, M47 U4, D-461): **a row in another document**, as `TEXT` — that document's path (absolute, or relative to the holding document's folder) and the row's name, `F:/projects/site/site.emd S1 U5`, `CHECK`ed by shape only. By name and never by id, since a text document renews ids. Never refused for being out of reach: the plugin reads it where it points and prints the row's format, name and state beside it, or *unresolved* and why. No `unit`, no `target`. **`file` is the eighteenth** (schema 62, language 24, M37 U6, D-479): **where a file on this computer is**, as `TEXT` `CHECK`ed non-empty — a path with `/`, relative to the holding document's folder when the file is under it and absolute otherwise, or a local app's own address from an allowlist (`obsidian:`); `http`, `https`, any other scheme and a share on another machine are refused. Never what is in it, and never refused for a file that has gone: a read says *missing*. No `unit`, no `target`. |
| `target` | text? | The format a `link` points at, and NULL for every other type. A **format** name, not a table name: a declaration names declarations. It may name the format it is on. The `REFERENCES` clause it compiles to enforces nothing — this app never sets `PRAGMA foreign_keys = ON` (D-067) — so the refusal that holds is at the moment a row is written, naming the column and the id. A write may give the target's **name** instead of its id when the target's first `text` column is `unique` (D-256); it is resolved to the id before the write, and the id is what is stored. |
| `found_by` | text? | **How a `link` fills itself on a write while it is empty** (schema 58, language 18, M29 F8, D-350): `date in period` — this row's date falls in the target's month (a `month`, or a `date`'s month) — or `date on paid_on`, the same day. NULL for every other column. The link found is **stored**, as if picked; no row or two refuses the write by name; a link a person set is never moved. In a `.format.md` it rides in the `points at` cell: `paycheck, found by date in period`. Rows already there are filled only on demand — `apply_rules` with `link`, or *Apply* in the connection window (D-353). |
| `unit` | text? | `g`, `mg`, `kcal`. **Free text, and interpreted where it is one the document knows** (schema 34, D-223): a unit in `MeasurementUnit` converts and one that is not — `per 100g` — is a label. Kept free text on purpose, so no declaration written before U4a stopped parsing. A unit change alters no SQL and every meaning, which is why the reconciler refuses one it can see. |
| `per` | text? | **The other half of a ratio: this column is `unit` per `per`** (schema 36, D-225). A density is `g` per `ml`; what one of them weighs is `g` per `each`. It is the one thing `unit.ts` refuses to know, written down by the person who knows it, about the thing it is a fact about — and an identity crosses a dimension by naming the column after a `via`. `integer` and `real` only, and never without a `unit`. **Changing it is as dangerous as changing a unit and is refused the same way**: no SQL moves, no row is lost, and every figure bridged through it is out by a factor. |
| `scale` | integer? | **How many places a `decimal` keeps**, 1 to 9, and NULL for every other type (schema 39, D-257). More places than this is refused, never rounded. Changing it re-means every stored figure by ten, so the reconciler refuses it over rows as a `TYPE_CHANGED`. |
| `required` | bool | `NOT NULL`. |
| `is_unique` | bool | **No two rows hold the same value** (schema 38, language 5, D-255): a `UNIQUE` index named `<table>__<column>__unique`, which is how the reconciler finds it again. `text`, `integer`, `date`, `link`, and since language 6 `decimal` and `month`. An empty cell collides with nothing. Adding it over values that repeat is the reconciler's fifth refusal, `NOT_UNIQUE`; a write that would repeat one is refused naming the row that holds it. |
| `minimum` / `maximum` | real? | Inclusive, `integer`, `real`, `decimal` and `percent` only — a decimal's is written as the figure, must fit its places, and compiles onto the stored integer; a percent's is the percent (`100`), compiled to millionths. A `quantity` takes neither: a maximum of 500 means nothing when one row is in grams and the next in kilograms. |
| `note` | text | What the column means, in the declarer's words. |
| `position` | integer | Declaration order, which is the artefact's order and the table's. |

### FormatColumnValue

An enum's members, as rows — (`format_name`, `column_name`, `value`), with a `position`. A
comma-separated string would have been shorter and would have been the untyped storage the whole
design rejects.

### FormatIdentity

**Primary key** (`format_name`, `name`). Schema 33, M19 U3, [D-222](./09-decision-log.md).
**Nothing here becomes SQL**, and that is the whole shape of it:

> A `CHECK` says what cannot be stored. An **identity** says what should add up. The first refuses
> the row; the second reports on it.

A label whose macros come to 61.6 against a printed 62 is a real label, so refusing it would lose
the reading that proves the point. The expression is parsed by the engine's own total parser and
evaluated in TypeScript over numbers; it never reaches `db.run` as anything but a value, and
D-216's refusal of a free-text `CHECK` is untouched. **A verdict is computed on read and never
stored** — a stored one is a fact about a declaration that has since changed, which is the frozen
table of totals the vault already suffered from (D-210).

| Field | Type | Notes |
|---|---|---|
| `name` | text | `snake_case`, unique in the format, and what a verdict is reported by. |
| `expression` | text | One `=`, with `+ - * /`, brackets, numbers, this format's own numeric column names, `<expression> in <unit>` (D-223), **one hop through a `link`** — `analogue.kcal` — and the names of this format's aggregates (D-224). **Stored exactly as it was typed** and never normalized: the artefact exists so two versions of a format can be diffed by a person. |
| `tolerance_kind` | enum | `ABSOLUTE` · `RELATIVE`. |
| `tolerance_amount` | real | `ABSOLUTE` is `\|left − right\| ≤ amount`, where zero is exact and is what money wants; `RELATIVE` is a percentage of the right-hand side, which is what a rounded label wants. **On a money column the amount is in minor units.** |
| `note` | text | Why it has to hold, in the declarer's words. |
| `position` | integer | Declaration order, which is the order a person reads them. |

An identity may only name the numeric columns — `integer`, `real`, `decimal`, `percent`, `money`,
`quantity` — and a date, a time or an instant only as one side of `end - start` with another of its
type, a span (D-335), or **as a whole side against another of its type: `follow_up = last_reviewed + 1
week`**, a date moved by whole days or weeks (`7 days`, `2 weeks`), its tolerance a number of days
(D-471); arithmetic over an enum is a category error. **Money enters as its minor units** with its currency carried beside it,
so two currencies meeting in one sum are `unchecked` rather than added (D-138: nothing invents a
rate inside a proof).

**The verdict has three states** (D-149): `proved`, `failed`, and `unchecked` for a row that cannot
answer — a column the identity names is empty here, a divisor is zero, two currencies met, or a
conversion crossed a dimension. On a half-filled format most rows are `unchecked`, which is the
honest answer and not a failure.

**A conversion is written, never inferred** (D-223): `pack in g = serving * servings` proves a
kilogram against grams, and nothing else in an expression consults a unit, since adding grams and
comparing them to an energy is *correct* where Atwater's 4 is `kcal/g`. **An `in` is judged when
the declaration is made**, against the units the document holds, so one that could never work is
refused rather than `unchecked` on every row.

### FormatAggregate

**Primary key** (`format_name`, `name`). Schema 35, D-224 — the clause D-210 moved the line to permit.

> A figure this format works out **from the rows of another format that point at it**.

| Field | Type | Notes |
|---|---|---|
| `name` | text | `snake_case`, unique in the format, and what the figure is reported by. **It may not be a column name of the same format**: an identity can name either, and one word meaning two things is the silence this milestone exists to remove. |
| `kind` | enum | `SUM` · `COUNT` · `AVERAGE` · `MINIMUM` · `MAXIMUM` · `LATEST` · `EARLIEST`. Five folds and two picks, each checkable by hand. No `MEDIAN`, no `DISTINCT`. The picks (schema 45, language 11, M25 E3, D-272) read one row by `by_column` — an order over rows already gathered, not a traversal. `AVERAGE` is here rather than left to `SUM ÷ COUNT` because the hand-written version divides a fold that went `unchecked` by one that did not. |
| `over_format` / `over_column` | text | The rows folded: a format, and its `link` column pointing back here. **Both halves are checked when the declaration is made** — a column pointing somewhere else would fold every row of the source into every row of this format, silently, and the figure would look plausible. **An empty `over_column` is every row of the source, on purpose** — written `every course` (language 21, D-397). |
| `expression` | text | Evaluated on each of those rows, **in the source format's vocabulary** — its own columns, its derived columns as each row shows them (D-349), and one hop through its own links: `amount_g / 100 * ingredient.kcal`. A total of money carries its currency; rows in two are `unchecked`. Empty for `COUNT`. Stored exactly as typed, for the reason an identity is. |
| `unit` | text? | What the result is in. Declared rather than derived, because the expression's own unit is something the engine deliberately will not always name (D-223), and it is what lets an identity write `total_kcal in kJ`. |
| `note` | text | Why it is worth computing. Prose, stored, never parsed. |
| `position` | integer | Declaration order. |
| `where_column` / `where_member` | text? | **Only the rows that match** (schema 41, language 8, M24 U8, D-260). One `enum` or `boolean` column of the source row, or one hop through its link — `deduction_type.reduces_net` — and the one member it has to be, `true` / `false` for a boolean. Both empty folds every row. Checked when declared: a member the column has not got would match nothing and sum to zero. **Since language 19** (D-380, M36 U04) `where_member` holds what follows `is`: `not X` (an empty cell passes it), `one of X, Y`, `not one of X, Y`, `empty`, `not empty` — the last two of any column but a list. A member written before reads as it always did. |
| `by_column` | text? | **What `LATEST` and `EARLIEST` pick by** (schema 45, language 11, M25 E3, D-272): a `date`, `month`, `instant` or `integer` column of the source's own row — never a hop. Required for the picks, refused on a fold. In the artefact it follows the source in the `over` cell, before any filter: `security_price.security by as_of`. |

**Nothing here becomes SQL**, which makes three tables in a row that do not. An aggregate is **folded
on read and never stored**, for the reason a verdict is: the vault's own failure was a table of
totals computed once and frozen into prose while its inputs moved underneath it (D-210). So the
reconciler has nothing to say about one, and the editor reports *"already matches — saving changes
the wording and nothing else"*.

**A sum that skipped a row is not a smaller sum.** The whole fold is `unchecked` the moment any row
it covers cannot answer, and it names the row — D-138 in the one place the alternative looks most
reasonable. Zero rows is a different question: a sum of nothing is **zero**, because a recipe with no
lines really has none, but there is no least member of nothing, so the other three say so. **A claim
over a sum that no row points at is `unchecked`, not failed** (M33 F7, D-465) — there is nothing to
prove yet — unless it holds over the zero; rows that point here and that a filter takes none of are a
real zero, and judged. **A row
with nothing in the filter column is a row that cannot answer**, not a row that does not match.

**A pick needs only the row it picked** (D-272). Two rows tied at the greatest order, or one with
nothing in the order column, make it `unchecked` and name them — a tie is two answers, and choosing
one is a guess. With no filter, the repository finds the candidates in SQL (the rows at the extreme
order, and those with none) rather than reading every row.

**An identity may name an aggregate**, and that is what it is for. `total_kcal / servings =
printed_per_serving` is the sentence a recipe card prints. **An aggregate does not satisfy H3**: a
format that works out a total and proves nothing about it has still answered nothing.

### FormatRollup

**Primary key** (`format_name`, `name`). Schema 44, declaration language 10, D-271.

> A figure **per month**, and per linked row when it says so, over the format's own rows — the
> ledger's statistics, as a declaration.

| Field | Type | Notes |
|---|---|---|
| `name` | text | What the view is asked for by: `spending`. Shared with no column or aggregate of the format. |
| `works_out` | text | The rollup as its one sentence, parsed on read: a kind (`sum`, `count`, `average`, `minimum`, `maximum`), `of` one `integer`, `real`, `decimal` or `money` column, or a derived column that is a number (D-335; read off its view's `SELECT`) (none for `count`; no `average` of money), `by` a `month` column or `month of` a `date` column with at most one `or` fallback, optionally `and` one `link`, optionally `where` filters as an aggregate's, joined by `and`. |
| `note` | text | Why it is worth declaring. Prose, never parsed. |
| `position` | integer | Declaration order. |

**Compiled to one `GROUP BY` when read, never stored** (D-222): by the month, the link and, for
money, the currency — money is never added across two. **A row that cannot answer makes its own
group `unchecked`** and no other: nothing in the folded column, or nothing where a filter reads.

### FormatDerived

**Primary key** (`format_name`, `name`). Schema 55, declaration language 16, D-334.

> A column **worked out from other columns** rather than typed — a spreadsheet's formula, in the
> identity grammar.

| Field | Type | Notes |
|---|---|---|
| `name` | text | The view's column. Shared with no column, stored column or aggregate of the format. |
| `expression` | text | As typed, parsed on every read: an identity's side with no `=` — this format's numbers, one hop `link.column`, an aggregate's name, another derived column, `x in g`, `end - start` of two points (D-335), or a date moved by whole days, `last_reviewed + 7 days` — a computed date, `date(d, '+7 days')` in the view, which sorts and filters like a typed one (D-471). One that reads `today` (`due - today`) is left out of the view and worked out by the reader with its own day (D-472). |
| `note` | text | Why. Prose, never parsed. |
| `position` | integer | Declaration order. |

**Stores no cell.** The reconciler compiles a format's derived columns into one view,
**`fmt_<name>__derived`** — `t.*` and every derived column — from the parsed tree, never the text:
dropped before any table changes and before a migration, rebuilt after (`buildDerivedViews`). A
money result is two columns, `<name>_minor` (rounded once, halves away from zero, D-333) and
`<name>_currency`; anything else is one. An empty input, `x / 0`, two currencies or an aggregate
over a row that cannot answer is `NULL`. **Since language 20** (D-381, M36 U05) an aggregate it names may be a
`latest` or `earliest`: the one row picked by its order, `NULL` on a tie, an undated row or none.

### FormatRuleSet

**Primary key** (`format_name`, `name`). Schema 46, declaration language 12, D-273.

> A format's rows **as rules that set a link of another format** when a text column matches —
> the ledger's category rules, as a declaration. Declared on the format whose rows are the rules.

| Field | Type | Notes |
|---|---|---|
| `format_name` | text | The rule format: `category_rule`. |
| `name` | text | What it is asked for by: `categories`. Shared with no column, aggregate or rollup of the format. |
| `sets` | text | The rule set as its one sentence, parsed on read: `transaction.category from target when merchant_normalized matches pattern by kind (EXACT_MERCHANT equals, CONTAINS contains, REGEX regex) first by origin then priority where is_enabled is true and scope_account is empty, recorded in category_source as RULE, never over MANUAL, noting matched_rule`. The target link and the rule's link name one format; what it reads is text (`or` for several); the kind is `as <kind>` for all, or an enum of the rule's members named against `equals`, `contains`, `starts with`, `regex`; `first by` required integer, date, month, instant or enum columns (an enum by its declared order); filters are the rule's own row, and `is empty` besides; the source an enum of the target holding both members; `noting` a link to the rule format. |
| `note` | text | Why it is worth declaring. Prose, never parsed. |
| `position` | integer | Declaration order. |

**Applied, never stored beyond the sentence**: on a generic write of the target (the format's
page, `record_format_rows`, `update_format_rows`, `read_onto_format`) before the row is judged, and
on demand by `apply_rules` and the rule format's *Apply*. **Not in `insertRows`** — a text document's
rows come back through it on open, and opening must change nothing. A rule's pattern that is empty,
over 200 characters or a regex that does not compile refuses the rule's own write.
**A row is the rules' while its source is empty or the rule member, or while its link is empty and a
person did not empty it**; a link a writer changes is recorded as the person member. Rules tied at
the top of the order naming different rows leave the row as it is and are named.

### FormatConstraint

**Primary key** (`format_name`, `position`). Schema 40, declaration language 7, D-259.

> What has to be true **across the columns of one row** — the three things the ledger's
> cross-column `CHECK`s say, and the one its composite `UNIQUE` indexes say (D-270).

| Field | Type | Notes |
|---|---|---|
| `rule` | text | The constraint as its one sentence, parsed on read: `ref is required when kind is A, B` (with `required only when`, *and empty otherwise*), `at most one of a, b, c`, `amount is at most 0 when direction is OUTFLOW` (or `at least`), `one row per a, b` (optionally `when kind is A, B`) on any type a column may be `unique` on, and `instant`, `enum` or `boolean` too. The deciding column is an enum of the same format and the members are its own; a sign goes on `integer`, `real`, `decimal`, `money` or `quantity`, and reads a money column's minor units. A rule that no longer parses makes its format unreadable rather than quietly unconstrained. |
| `note` | text | Why it has to hold. Prose, stored, never parsed. |
| `position` | integer | Declaration order. |

**Compiled to triggers, never typed as SQL** (D-216). Each constraint is a `BEFORE INSERT` and a
`BEFORE UPDATE` trigger on the declared table, named `<table>__check_<key>__insert` / `__update`
(the key hashes the sentence), raising the sentence itself. A trigger rather than a table `CHECK`
because SQLite cannot add a `CHECK` to a table that exists. **Every write surface refuses first**,
in `row.ts`'s `brokenConstraints`, so a dry run names the rule and the row; the trigger is what holds
for anything that reaches SQLite another way. **At most one of** is how a row points at one of
several formats: several ordinary links, never a link to *any of N* (D-252). **One row per** is the
exception (M25 E1, D-270): a `CREATE UNIQUE INDEX <table>__check_<key>__index` over its columns,
partial (`WHERE kind IN (…)`) when it has a `when`, since it is a fact about the table and a
trigger could only ask it with a subquery. Empty cells collide with nothing, as SQLite's `UNIQUE`.
`repeatedValues` refuses it first, naming the row that already holds the values.

### What the reconciler will not decide by itself

D-214 named two; building it found four, and M24 two more. Each ends the same way — **nothing is written, the plan
says why, a person answers** — and each becomes an ordinary step when the column holds no data,
which is what makes redrafting a format the ordinary work [H9](./history/engine-the-first-questions.md) says it is.

1. **Dropping a column that holds data.**
2. **Changing a column's type, or its unit.**
3. **Re-constraining a column that holds data** — required, enum members, bounds; SQLite cannot
   alter a constraint in place. **Loosening `required` is not one** (D-384, `LOOSEN_COLUMN`), **nor is
   a list every held value fits** (D-412, `REBUILD_TABLE`: the table made again, every row copied).
   **A pack may vouch for its own table** (D-386): `adoptFormat`'s `vouched` names columns its install
   may drop with their data; the ledger names its own in `REBUILT_COLUMNS`.
4. **Adding a required column to a table that already has rows.** SQLite refuses it outright.
5. **Making a column unique over values that repeat** — `NOT_UNIQUE` (D-255).
6. **Adding a row constraint that rows already break** — `NOT_HELD` (D-259); `extend_format` lists
   the rows by id, as it does for a column it would drop with values or a list a row does not fit (D-412).

A `fmt_` table with no declaration behind it is an **orphan** and is left strictly alone.

**An identity is none of the four, and nor is a derived column** (D-334), which is a view rebuilt
from the declarations rather than a table altered. An identity compiles to no SQL, so changing or removing one loses
nothing and the plan for it is empty — the mirror image of a unit change, which alters no SQL and
re-means every stored figure.

**In a document stored as text, the text is the way round the second.** The declaration and its
rows are re-read from the text on open, so a column's type changed in the text — where its values
already read correctly as the new type — is a new table with no plan to refuse it (D-300). No tool
and no screen retypes a column that holds data.

## Cross-cutting, in the core

- **The engine keeps no settings in the document** (D-115), with the exceptions asked for — widths,
  views and the document's own settings — in [04, beside the declarations](./04-data-model-beside.md#settings-in-the-document).
- **Schema 48 drops every table the ledger made before M25** (D-282): a document holds the engine's
  tables and `fmt_` tables, and nothing else.
- **Instants are epoch milliseconds**; date-only values are `YYYY-MM-DD` strings and never a
  `Date` carrying a zone (D-023). A declared `date` column is checked with the same `GLOB` the
  built-in tables use.
- **Money is two columns wherever it appears**, including in a table the user declared — a minor
  units integer beside a three-letter code, with a `CHECK` on the code's shape.

## Related

[conventions](./conventions.md) · [05 Domain Rules](./packs/ledger/05-domain-rules-and-calculations.md) · [engine](./engine.md) · [the decision log](./09-decision-log.md) · [the ledger's tables](./packs/ledger/04-data-model.md)
