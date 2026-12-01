---
type: spec
project: Emerald
---

# 04 — Data model, beside the declarations

The engine's tables that hold what a document keeps **beside** its formats' declarations: which
rows a pack seeded, how a format's rows are shown (column widths, saved views, dashboards, the
connections canvas), the units a quantity converts between, and the document's own settings. The
declarations themselves are [04 Data Model](./04-data-model.md); the tables a reading is kept in
are [mapping templates](./mapping-templates.md#the-tables-a-reading-is-kept-in). Split from 04 on
2026-12-01 (M67 U3) to keep each note sliceable.

## FormatSeed

**Primary key** (`format_name`, `seed_key`). Schema 43, M24 U12, D-264.

> Which rows of a declared table a pack put there — kept beside the table for `FormatIntakeRow`'s
> reason.

| Field | Type | Notes |
|---|---|---|
| `format_name` | text | The seeded format. |
| `seed_key` | text | The row's name under the format's **unique** naming column — not its id, which a text document re-mints (D-247). |
| `state` | text | `SEEDED` — the pack's, and a later build may correct it. `REMOVED` — a person took it away and a reseed does not bring it back. **A row a person edited has no record**: it is theirs. |

`updateRow` deletes the record on an edit that changes a cell, and `deleteRows` sets `REMOVED`. A
text document carries the records in a `seeds.md` part when there are any.

## FormatColumnView

**Primary key** (`format_name`, `column_name`). Schema 49, M26 U2, D-289.

> How wide a format's sheet draws a column. **Presentation, so beside the declaration and never in
> it**; kept per document by request (D-289).

| Field | Type | Notes |
|---|---|---|
| `format_name` | text | The format. `deleteFormat` clears its rows. |
| `column_name` | text | No foreign key: a declaration is rewritten whole on every save, and a width for a column that has gone is read by nobody. |
| `width` | integer | CSS pixels, `CHECK` 48 to 1200. |

A text document carries the widths in a `views.md` part, only for columns that still exist. No tool
writes here (D-289).

## FormatSavedView

**Primary key** (`format_name`, `name`). Schema 63, M53 U5, D-514, D-520; the input view and its default mark schema 66, M55 U2, D-533, D-536.

> A format's filter, order, columns and kind of view under a name — what a view's address holds,
> kept so the rail opens it again and a conversation draws it by name. **Presentation, never the
> declaration**, and not a format (D-514).

| Field | Type | Notes |
|---|---|---|
| `format_name` | text | The format. `deleteFormat` clears its rows. |
| `name` | text | 1 to 60 characters, one line, never opening with `?` nor a view's own word (`savedNameRefusal`). What a dashboard points at, with the format. |
| `kind` | text | `table` · `board` · `list` · `roadmap` · `ready` · `input`, `CHECK`ed: the view it opens as. An `input` view asks for rows rather than showing them (066, D-533): its address's columns for its own format are the fields it asks, in order, and its exact values its defaults — a value of the column's type (a money or a quantity as `12.90 ILS`), or on a date `today`, `yesterday` or `tomorrow`, kept as the word and worked out when used. A field's width is the view's own, `width:<column>=<px>` (D-596): whole pixels, 48 to 1200, for a field it asks — the same on its dashboard block and its page, and never the format's table widths. `inputViewRefusals` refuses a required column neither asked nor defaulted, a default its column refuses (a range word like `this week` among them) and a computed column asked or defaulted. |
| `address` | text | The address's query as `addressFilter.ts` spells it, in one spelling — `?due=today&state!=done&order:due=ascending`, or empty for every row; at most 2,000 characters. Kept as words, so a window around today (`today`, `within 7 days`) is worked out the day it is opened. No foreign key to a column: an address naming a column that has gone draws every row and says why. |
| `is_default` | integer 0/1 | 1 on **the format's default input view** (066, D-536): its defaults are where every new row starts — the table's blank row, a new entry and quick add (`entryDefaults`: its defaults, then the address's exact values, then a required enum's first member). `CHECK`ed to an `input` view, and at most one per format by the partial unique index `format_saved_view_default`; `saveView` takes the mark from the one that had it. |

Not more rows of `format_view_column`: a setting there is one word of at most 32 characters for one
column. Written by the FilterBand's *Save this view* and the rail's rename and delete, and by
`arrange_views view:saved` (D-520; an input view `kind: input` with `fields`, `defaults`, `default` and `widths`, D-536, D-596). A text document carries each as a block of its `views.md` part
under `### <format> saved` — `name`, `kind`, `address`, and `default: true` on the default input view.

## FormatDashboardBlock

**No key; one row per block.** Schema 64, M53 U7, D-514, D-521; its size schema 65, M53 F4, D-527.

> A dashboard's blocks, in order — a format's (`dashboard` its name) or the document's (`dashboard`
> NULL). A block is a saved view drawn compact in its kind, a rollup's chart, or a headline total,
> **and nothing else** (D-514): no free text, no embed. **Presentation, never the declaration**, and
> not a format.

| Field | Type | Notes |
|---|---|---|
| `dashboard` | text, nullable | The format whose dashboard it is on, or NULL for the document's. |
| `position` | integer | Its place, from 0; every write renumbers the dashboard's blocks. |
| `format_name` | text | The format the block reads — always `dashboard` on a format's (`setDashboardBlocks` refuses another). |
| `kind` | text | `saved` · `rollup` · `total`, `CHECK`ed. |
| `name` | text | 1 to 60 characters: the saved view's name, the rollup's, or the headline total's own. Unique with `format_name` on one dashboard (`format_dashboard_block_one`, on `ifnull(dashboard, '')`). |
| `sum` | text, nullable | A headline total's column summed — a number or money column; NULL is a count. Only on `total`. |
| `address` | text | A headline total's filter as `addressFilter.ts` spells it (`?state!=done`), empty for every row; at most 2,000 characters. Only on `total`. |
| `width` | integer, nullable | Its width in the grid's columns, 1 to 4 (065). NULL is the width it had before there were sizes: a headline total one column, every other block two. |
| `height` | integer, nullable | Its height in the grid's rows, 2 to 20 — a row 40 pixels, and 16 between two (065). NULL is its content's height. |

Not more rows of `format_view_column`, for 063's reason. A saved view's rename renames its blocks and
its delete deletes them; so does a rollup's, in `adoptFormat` (M53 F3, D-526) — a rollup renamed
(`renames` carries it, new to old, as it does a column) takes its blocks along and one the
declaration drops takes them away, and a block that still cannot find its rollup (a text document's
declaration changed by hand) is drawn as gone, with the sentence, until it is removed; `deleteFormat` clears the format's dashboard and every block that reads
it. Written by the dashboard's own screen (Add a block, drag, an edge dragged to resize, Move earlier and later, Remove from this
dashboard) and by `arrange_views view:dashboard` (D-521; `size`, D-527). A text document carries each block in its
`views.md` part in order, under `### <format> dashboard` or, for the document's, `### Document
dashboard` (a capital no format's name has) — `kind`, `name`, the `format` it reads on the document's,
a headline total's `sum` and `address`, and a `width` and `height` where the block was given a size.

## FormatGraphPlace

**Primary key** (`kind`, `name`). Schema 50, M26 U4, D-291.

> Where a bubble sits on the connections canvas — `FormatColumnView`'s kind of thing, kept its way.

| Field | Type | Notes |
|---|---|---|
| `kind` | text | `FORMAT` — one format's bubble; `deleteFormat` clears it. `PACK` — the one bubble a pack's formats fold into (D-269); a pack is not a row anywhere, so there is no foreign key. |
| `name` | text | The format's name, or the pack's. |
| `x`, `y` | integer | Canvas pixels before zoom, `CHECK` within ±100,000. |

A format with no place is put by the rank layout. A text document carries the places in a
`graph.md` part, only for formats and packs still there. No tool writes here (D-291).

## MeasurementUnit

**Primary key** `symbol`. Schema 34, M19 U4a, [D-223](./09-decision-log.md), and it is
[H7](./history/engine-the-first-questions.md)'s answer in a table.

> **The engine owns dimension and conversion. A factor that crosses a dimension is a column
> somebody declared.**

`kg` to `g` is arithmetic — true in every domain, needing nothing from the document but the two
symbols — and a pack that rebuilt it would rebuild it badly, which is the `cost`-role bug (D-208)
one level up. `ml` to `g` is not arithmetic: it needs a density, and a density is a fact about
*pasta* rather than about volume. So a conversion inside a dimension happens and one across a
dimension stops and names what it would need.

**U4c gave that refusal a way through without moving it** (D-225). An identity writes `amount in g
via ingredient.density`, and the engine crosses the dimension by doing arithmetic on the ratio that
column declares — `unit` per `per`, one hop away. The engine still knows no density: it performs a
fact it was handed and refuses every crossing it was not. A build that ever puts one in `unit.ts`
has made the mistake H7 was opened to prevent, whatever `convertAcross` says.

| Field | Type | Notes |
|---|---|---|
| `symbol` | text | `kg`, `tbsp`, `µg` — as written on a column and after an identity's `in`. **Case is kept**: `mg` and `Mg` are a thousandfold apart in every table that has ever printed both. |
| `dimension` | enum | `MASS` · `VOLUME` · `LENGTH` · `TIME` · `ENERGY` · `COUNT` · `RATIO`. `RATIO` (schema 39, D-257) is seeded with `%`, its base, and `bp`; nothing converts a ratio into money. **Physics, not food** — the list reaches past the three the recipe vault needs so the engine's unit model is not shaped by one pack. `COUNT` is seeded with `each` alone: one clove and one can are both one thing, and what a clove weighs is the far side of the line above. |
| `per_base` | real | How many of that dimension's base unit — `g`, `ml`, `mm`, `s`, `kJ`, `each` — one of these is. A ratio of measurements is not money, and a `money` column carries no unit at all, so there is no path from this multiply to an amount. |
| `origin` | enum | `SEEDED` · `USER`, as `ColumnRole` draws it (D-212), so a later build can correct a factor it got wrong without overwriting a number a person entered. |
| `note` | text | What it is, or which convention it follows. Prose, stored, never parsed. |
| `created_at` | instant | |

**Rows rather than a `const`, and there are two reasons.** The first is D-212's: a vocabulary
compiled into the binary cannot name a thing a real document measures in, and somebody weighing in
`oz` or portioning in `slice` would be at the wall that cost M16 ₪3,639 with a release as the fix.
The second is new. **A tablespoon is 15 ml here and 20 ml in Australia**; a cup is 240 ml and also
250; a fluid ounce is two volumes on two sides of an ocean. Those are conventions rather than facts
the engine gets to be right about, so every seeded row that is a convention says so in its note —
which is what tells a person the row is theirs to change. `record_units` is how they change it.

**Nothing here becomes DDL, a `CHECK` or a trigger**, and a column's `unit` is *not* a foreign key
into this table: `per 100g` is a label somebody wrote, and refusing it would have broken every
declaration written before schema 34.

**`in` is the one symbol this table may never hold.** It is the word an identity converts with —
`serving_weight in g` — so the inch cannot be seeded and a column may be called neither `in` nor
`via`, the word that names the fact a conversion crosses a dimension through (D-225). That is
the whole price of the syntax.

## DocumentSetting

**Primary key** `key`. Schema 57, M29 F3, D-344. What a document
says about itself, beside its formats — and the second exception to *the engine keeps no settings in
the document*, by request, as widths were the first.

| Field | Type | Notes |
|---|---|---|
| `key` | text | One so far: `currency`. A key and a value rather than a column per setting, for D-034's reason. |
| `value` | text | For `currency`, three capital letters, `CHECK`ed: what a new amount on a screen starts in until a row says otherwise. Chosen on a money column's panel the first time one is made, changeable there or with `record_units`. A row already kept never moves with it. |

A text `.emd` writes it as `settings.md` (`currency: ILS`), and only when one was chosen.

## Settings in the document

- **The engine keeps no settings in the document** (D-115). The theme and the local-model
  preference are the machine's, in `localStorage`. **One exception, by request:**
  a sheet's column widths are the document's, in `format_column_view` (D-289), and so are the
  connections canvas's places, in `format_graph_place` (D-291), and the way each column is
  shown on a format's entry (Show as, D-294, D-402), in `format_view_column`, and its currency and the day its weeks start on, in `document_setting` (D-344, D-528) — one table for every view, and
  a board is more rows of it: `lanes` on the enum its lanes are, `card` on a column a card shows (D-301), and so are a roadmap (`order`, `under`, `line`) and a page (`body`, `line`) (D-302, retired by D-401: still read, drawn by nothing), a ready view (`waits`, `ready <members> done <members>`, `line`, and `stalls <days>` on a date, D-501) and a start view (`is <member>`, `latest <count>`, `line`) (D-303), and an agenda (`date`, `done <members>`, `line`) (D-473), and a list (`group`, `line`, `done <members>`, words one column holds together, D-519); a view saved under a name is its own table, `format_saved_view` (D-520), and so is a dashboard's block, `format_dashboard_block` (D-521). An entry's `setting` is a way to show the column (`figure`, `bar`, `steps`… — a worked-out column's too; the retired `field` and `search` read as none, D-402), a place on the page
  (`#2`), `header` (in the line under the title, D-401), `hidden` (kept off this entry view even when it holds a value, never the title or a required column) and `new` (a new entry asks for it) (D-517), or several (`line #1 header`): the page's order is the view's and never the declaration's (D-296). The screens write these and so does a conversation, through `arrange_views` (D-403) — Show as, `header`, `hidden`, `new_entry`, the order, a board's `lanes` and a width, and since D-469 every roadmap, ready and start word as a column's `setting`, one column holding a sole word (`order`, `waits`, `ready …`, `latest`) at a time; the roadmap's *In the order of* is the screen's too, and a word is at most 32 characters (052's CHECK); a canvas place stays the screen's (D-291). **A pack's settings are a format it
  declares** (D-282): the ledger's `setting`, a unique `key` and a JSON `value`, which is what
  `app_setting` (migration 006, D-034) was until migration 048 dropped it.

## Related

[04 Data Model](./04-data-model.md) · [mapping templates](./mapping-templates.md) · [engine](./engine.md)
