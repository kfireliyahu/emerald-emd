---
type: spec
project: Emerald
updated: 2026-09-16
---

# The engine

**Everything about what Emerald is, in one place** — its thesis, its four layers, the line it
draws, and the questions it has not answered yet. It began as a proposal
([D-209](./09-decision-log.md) to [D-211](./09-decision-log.md)) and is now **what is being
built**: where it stands is `start_here` on `memory.emd`, and what is next is the `milestone` rows.

**Section H's questions are `open_question` rows** (`format_rows open_question search:"section H"`, and H10 by its `ref`; D-438):
each one's state, the decision that opened it and the one that answered it. The argument for the two
still open, H5 and H8, is at the foot of this note; the rest is
[history](./history/engine-the-first-questions.md) (D-685). **Several have been answered by building rather
than by reasoning, and that is the pattern** — H2, H3 and H6 are settled; H11's answer arrived
when the screen that was supposed to answer it was looked at and rejected
([D-218](./09-decision-log.md)).

This file is unnumbered on purpose. The numbered notes specify parts; this one says what the
whole thing is for.

> **The domain layer between a person and a model** — a typed local store with a proof engine, where
> what you and a model worked out goes to stay true.

**That is the architecture, and since [D-238](./09-decision-log.md) it is no longer the sentence
said first.** The pitch is *The database under the chat* ([D-531](./09-decision-log.md));
[`product.md`](./product.md) carries it, and who this is for. This note is the argument underneath,
and it stays as it is.

## What it is

**The model is the interface. The person is the intent. Emerald is the typed middle both operate
on** ([D-215](./09-decision-log.md)).

**The repo has been proving this property for a year in the wrong place.** `src/domain/` imports
nothing from React, sql.js or the DOM — interface-independent and storage-independent by rule. The
product is that same property one level up, and naming it that way hands a session a test the words
*engine* and *bridge* never gave it:

> **If it is about presentation or storage, it is not the domain layer.**

That is why a declarative UI layer and a formula DSL are out — one property, rather than two bans
that have to be remembered separately. *Engine* survives as the informal word and as this file's
name; it is not the positioning.

## What it is for

**The spec is three arrows**, and it is a sentence rather than a layer diagram
([D-214](./09-decision-log.md), 2026-09-15):

> **read a document / talk with user on Claude → format (which is the data) → make connections to
> other formats**

**Intake · Format · Links.** That is tighter than the four layers below it and it is what a session
should build against; the layers are how, the arrows are what. **The repo already serves intake and
fights the other two** — thirty hand-written tables are the opposite of *format is the data* — which
is why the format model is built **clean, beside the finance app, in the same document, touching
none of it**, and why intake is imported rather than rebuilt.

**This section is the thesis. Everything below it is mechanism.** It exists because the mechanism was
written first and on its own it does not tell a session what the product is for, which showed up
exactly where you would expect — sessions building correctly against D-209 and D-210 and unable to
make a judgement the spec had not already made for them ([D-211](./09-decision-log.md)).

A model session produces two things: **structure** (the shape you and it worked out) and
**realisations** (what follows from the figures). Both die when the session ends. What survives is a
transcript nobody rereads and, at best, a note with numbers frozen into it. **Emerald is where those
two things go instead** — the structure becomes a typed table, the realisations stay attached to the
figures they rest on, and when a figure moves, what depended on it says so.

> **Emerald is the contractor.** It does not decide what you want built. It takes the shape you
> specify, does the load-bearing work you should not have to do by hand, and tells you when something
> has stopped holding.

### Four things that follow, and they are not obvious

1. **Prior structure is a dial, not two intake adapters** ([D-215](./09-decision-log.md)). A card
   statement arrives with columns and a printed total that must reconcile; a payslip arrives
   label-value with no schema; a product label arrives as a photograph; an intent — *"I want to track
   the products I try"* — arrives with no structure at all. **It is the same job at every setting:
   what changes is how much of arrow 1 runs, and the output is always a format.**

   So the zero-structure end is the ordinary case rather than the exception, which is why
   M19 starts with a format that has no
   document behind it and retargets intake last. The ladder, the mapper, the confirm surface and the
   proof engine do not change; what changes is that **a format is never obliged to have a document
   behind it**, and no screen may assume one. The vault that validated this whole idea (D-210) **had
   no documents in it at all**.

2. **Provenance and staleness are the point, not the last gap.** Filed below as
   [H8](#h8-when-a-figure-changes-what-happens-to-the-prose-about-it), which undersells it. `Daily
   Targets.md` states `1,581 kcal · 97 g protein · 3,033 mg sodium` and concludes *"protein is solved
   and sodium is the problem"* — computed once, by a model, frozen into prose, silently wrong the
   moment a brand changes. **The competitor that actually matters is a folder of markdown and a good
   model.** It is free, it works, it improves on somebody else's release schedule, and this
   project already ran one (D-210). The delta is types, identities, provenance and staleness. That is the product.

3. **Designing a format is public-safe by construction; filling one is private by construction.**
   A schema conversation contains no figures, so it can happen with the best model in the world, in
   the cloud, with nothing at stake. Filling the table happens here, with a local model or a pair of
   hands. **Nothing else occupies this position** — the assistant built into an all-in-one notes-and-database
   workspace sees the data, a spreadsheet copilot sees the data, a plugin for a notes app over plain
   Markdown files may do anything. It is also why D-124 costs this product
   nothing: the network was only ever wanted for the half that carries no personal information, and
   that half already happens somewhere else.

4. **The app never does the thinking the user came to do.** It does the bookkeeping that stops the
   thinking from rotting. This is the tie-breaker for any fork the rest of this note leaves open, and
   it is not new — it already decided **prompted** over automatic in [H3](#h3-may-a-format-carry-no-identities-at-all)
   and **flag** over regenerate in [H8](#h8-when-a-figure-changes-what-happens-to-the-prose-about-it),
   both times before anybody had named it.

### Abstract data, not abstract reasoning

*Organize abstract things* needs a boundary or it becomes *Emerald organizes your thoughts*, which it
cannot do and must not claim ([D-215](./09-decision-log.md)).

- **In scope:** what is enumerable, typed, comparable and linkable. A product you tried, an
  ingredient, a position, a deduction line.
- **Out, permanently:** the argument about what the figures mean. That is yours, by the rule above —
  and it is exactly why [H8](#h8-when-a-figure-changes-what-happens-to-the-prose-about-it) says
  **flag** rather than **regenerate**.

**Typed and proved, or it is a folder.** A domain layer that does not enforce types and does not check
identities is a note-taking app with a thesis.

### Who it is for, which did not widen

**The person who already keeps this by hand and is tired of it.** Not the person who has never used a
spreadsheet — that person does not keep a recipe vault either, and designing for them would trade a
real audience for an imagined one. [12 Market Reality](./packs/ledger/12-market-reality.md) said *build it for
yourself*; this is that conclusion reached a second time from a different direction, and the second
arrival is the reason to trust it.

### The nearest neighbours, named honestly

| | What it has | What it does not |
|---|---|---|
| **A spreadsheet** | Formulas: you author the computation, it produces a number | Cannot tell you it rotted. A formula produces a value; an **identity** produces a verdict |
| **An all-in-one notes-and-database workspace** | Flexible schemas, relations | Untyped storage, no document reading, no proof. **The only version of this that becomes one is the one with a `value TEXT` column, and it is rejected** |
| **A markdown notes app + a model** | Everything, today, free | No enforced types, no identities, no provenance, no staleness. **It was the prototype and it failed inside one week** — `Yogurt` stores `price_ils_per_100g`, the soy milk stores `price_ils` plus `package_ml` |
| **Typed, relational spreadsheet-databases** | Typed, relational, formula language, one of them self-hosts | **The real nearest neighbour.** No document ingestion with proof, no provenance, no staleness. Three things — that is the entire delta, and it is worth knowing so nobody rebuilds one by accident |

## Where it came from, in one paragraph

M16 broke because a vocabulary compiled into the binary could not name a column a real broker
statement printed ([D-208](./09-decision-log.md)). The reading went past the bug: **the
trouble was never that investments are hard, it is that they are *specific*** — and so is payroll,
and so is a pension report. What the app does is take an arbitrary document, map it onto an
expectation of what the data should be, prove the reading, and connect the result to other data.
**That mechanism is domain-independent and the domains are content.**

**The code arrived there before the idea did.** D-013 refuses per-provider parsers. D-149 forced one
ladder across payslips and fund reports. D-206 put four confirm surfaces under one rule. D-137 and
D-132 make a model answer with positions and never values. `il-core.json` is one rulepack in a
directory built for many. And `HOLDING_COLUMN_ROLES`, `TRADE_COLUMN_ROLES` and the payslip and
fund-report roles are **four per-domain vocabularies over one mechanism** — a pack system that had
not been told it was one.

## The four layers

| | What it is | Who authors it | Code or data |
|---|---|---|---|
| **Core** | Money as minor units, the `.emd` document, the ingestion ladder, the mapping machinery, the confirm surface, the proof engine, the model contract. **Knows nothing about money's purpose.** | You | Code |
| **Pack** | A domain: curated formats, reference tables, identities worth checking, readers for its document types, screens where a table will not do. | You, or a developer | ~⅕ code |
| **Format** | A kind of thing — a payslip, an ingredient, a product you tried. Columns, identities, links. Compiles to real DDL. | **The user**, with Claude, using no personal figures | Data |
| **Template** | How *one issuer's actual file* maps onto a format. Already exists as [F17](./mapping-templates.md) and is unchanged by any of this. | The user, per file | Data |

**Format and template are different things and the distinction is the centre of the design**: a
format is what a payslip *is*; a template is how *this employer's* PDF lands on it.

## The line

> **Stateless and relational is declarable. Temporal, iterative or semantic is code.**

**Declarable:** identities (`units × price = value`, `Σ rows = printed total`, `4P + 4C + 9F + 2Fib ≈
kcal`), links between entities, derived columns, **aggregates across a link with unit conversion**,
threshold banding. **Built in U4b** ([D-224](./09-decision-log.md)), and the bound that keeps it on
this side of the line is **one hop**: an expression may read a column of the row it names, and an
aggregate folds the rows that name this one. A second hop is a parse error, so a traversal has no
syntax rather than a rule.

**Code, always:** cost basis as a moving average over time-ordered events (temporal). The trace
view, where *spent is not stopped* and a fund is an arrival (semantic). The splitter, an allocation
with modes. **A declaration language that reaches these is a programming language, and nobody will
write in it.**

D-209 drew this line at "no loops or decision trees" and permitted only simple aggregates; D-210
moved it after a real domain needed sums across a join. **The forbidden set did not change; the
permitted set grew, and the difference is a unit system** ([H7](./history/engine-the-first-questions.md#h7-is-the-unit-system-the-engines-or-a-packs)).

**Today belongs in questions, never in claims** (D-472). A filter
(`due is within 14 days`, `before today`, `this week` — D-528), a sort and a computed column worked out on read (`days_left
= due - today`) may read the clock; an identity, a total a claim reads, a rule set and the stored view
may not. A proof that held yesterday must not fail tomorrow with nothing changed.

## Why correctness survives user-authored schemas

The obvious objection is that flexible schemas forfeit the constraints. **The app already disproves
it.** `deduction_type` (`012_paychecks.sql:19`) is a real table whose rows *the user creates*,
carrying `linked_debt_id` — a foreign key from a user-made vocabulary row into another entity —
participating in the deduction→fund link (D-169).

**Correctness never came from schemas being fixed. It came from their being real.** A declaration
that compiles to actual DDL is as constrained as `030_price_precision.sql`. What forfeits D-004's
CHECK and D-118's numbers is **untyped storage** — EAV rows, JSON blobs, a `value TEXT` column — not
who authored the declaration. **That is the only version of this that becomes an all-in-one
notes-and-database workspace, and it is rejected.**

## What a pack contains, and why that answers the freedom worry

The concern was that developer-authored packs *"ruin the idea of freedom for the users"*. Enumerated
against the nutrition case, a pack is: curated formats (data), identities worth checking (data),
reference tables — RDAs, banding thresholds, analogues, unit and retention factors (data), links to
other packs (data), **readers** for its document types (part code), and **screens** where a generic
table will not do (code). **Roughly four fifths is declarations.**

**So a pack is a seed, not a dependency** — closer to a template workbook than to a plugin, and
editing a pack's format is the same act as writing one. Developer-dependency survives only for
screens and exotic maths.

**And the plugin is what makes that true.** If the shaped tools are generated from a format's
declaration, **a format is usable by Claude the minute it exists, with no screen at all**. That
demotes screens from capability to polish, and it is exactly how the recipe vault below works today:
no interface, a person and a model as the interface.

## The evidence: a vault that is the engine, built by hand

A recipes vault — twelve ingredient notes, two recipes and a targets note, built in three days
with Claude in a markdown notes app. **It is not evidence for the idea so much as the idea already
implemented by hand** (D-210).

- **The frontmatter is a format declaration.** Twenty-five typed fields per ingredient, consistent
  across every note, with nothing enforcing it — and the gap showed inside one week: `Yogurt` stores
  `price_ils_per_100g` while the soy milk stores `price_ils` plus `package_ml`. **Two shapes for one
  fact.**
- **The house style was reinvented independently.** `micros_basis: analogue | mixed` is a **third
  state**, which is `proved / failed / unchecked` (D-149) arrived at again in another domain.
  `verified: 2026-09-13` is staleness tracking with nowhere to live.
- **The identities were already written, in prose.** `4×6.6 + 4×2 + 9×2.8 + 2×1 = 61.6 against 62
  declared` is `holdingReconciles` with a rounding tolerance. The pasta note cross-checks a cooked
  label against a dry one at a yield of 2.0 and reports *"four for four"*.

**`Ingredients/Pasta.md` is the specification.** If a declaration can hold that note, the engine
exists.

## The layer the app does not have: provenance and freshness

`Daily Targets.md` states that two meals give `1,581 kcal · 97 g protein · 3,033 mg sodium`, then
concludes *"protein is solved and sodium is the problem"*. **Those figures were computed once, by a
model, and frozen into prose.** Change a brand, correct an analogue, adjust a quantity — the table is
silently wrong and every conclusion resting on it with it. Nothing recomputes; nothing flags it.

**That is the disease the confirm surface and `restate*` cure for financial documents**, suffered in
another domain by the person who built the cure. So the engine owes four things:

1. **A source per figure** — off a label, from an analogue, computed, typed by a person, proposed by
   a model.
2. **A verified date per figure**, rather than per file.
3. **Downstream flagging** when an input moves.
4. **Notes that declare their dependencies and go stale visibly**
   ([H8](#h8-when-a-figure-changes-what-happens-to-the-prose-about-it)) — **the only genuinely novel
   thing in the design**, and it exists because this is the rare app holding both the arithmetic and
   the argument about it in one file.

## The surface, counted

**11 features already built · 6 changing shape · 29 new.** The reading half barely moves — intake,
the ladder, the model contract, stored templates and the dry-run write path are built and stay.
Everything new clusters in formats, provenance, views and packs. **That is the answer to "am I
rebuilding what I did": no — a layer is added above it and finance moves sideways into a pack.**

**What retires:** the investments statement reader, the four hand-written column vocabularies, the
hand-written plugin tools, and four separate confirm surfaces becoming one.

**What does not move at all:** money as minor units and a currency code; no network from the page;
`accent` marks what you can act on and never colours a figure; hash routing; bidi isolation; real
statement files never entering the repo; and a session never closing a milestone.

**What stays expensive** used to read *per-document migrations*, and
[D-214](./09-decision-log.md) took most of that away: the declarations live in the document and are
the source of truth, so the tables are **reconciled to match them on open** rather than migrated
along a chain. What is left is genuinely hard and much smaller — **dropping a column that holds data,
and changing a column's type or unit**, which the reconciler must refuse rather than guess.

## What is still open

Before the engine was built, this note asked eleven questions (section H, 2026-09-07) and
specified its first unit (built 2026-09-15, D-216). Nine were answered by decisions and by
building, and both are now history: [the first questions](./history/engine-the-first-questions.md).
Two are still open, and each is an `open_question` row too:

### H5. What happens to the data when a pack is removed?

Unasked so far and it cannot stay unasked, because the answer constrains the schema. A pack
owns tables. Uninstalling it can orphan them, delete them, or refuse while rows exist. **The
document is the user's** (D-115), which argues that nothing is ever deleted and an unknown table is
carried untouched — but then a document accumulates tables no installed code understands, and the
schema gate has to tolerate that rather than refuse the file.

**How a pack arrives is the same question (2026-09-07).** Could packs
work like **a notes app's community plugins**? The *shape* transfers — a manifest, a bundled
module, a minimum schema version, enable and disable per install. **The distribution does not**, on
three separate grounds:

- **D-124.** The community browser and auto-update are outbound calls that fetch **executable code**,
  in the renderer, from a host nobody allowlisted. That is the opposite of the one socket that was
  allowed (one host, off by default, on a press somebody made). The update check D-502 allows since
  is that shape too: one address, off by default, and it fetches a version number, not code.
- **The disanalogy that matters.** A notes-app plugin uninstalls and the notes are unchanged, because
  markdown does not care. **An Emerald pack has run migrations against the user's money file**,
  so uninstall is not symmetric — which is precisely this question, and a plugin ecosystem turns it
  from theoretical into urgent, because strangers' code would be doing the migrating.
- **The security asymmetry.** A notes app's users accept *"plugins can do anything"* for notes. This file
  holds salary, pension, bank and broker figures, and the product's strongest claim is that none of
  it leaves the machine. **A runtime plugin system is the cheapest way to destroy that guarantee, and
  it would be the project's promise broken by someone else's code.**

**Three tiers, and the first is the recommendation.** (1) **Bundled, enabled at first run** — every
pack ships in the binary, the first run picks which to turn on, and turning one on runs its
migrations. No dynamic code loading, no network, the CSP untouched, exhaustiveness intact.
(2) **Sideloaded folders** — the notes app's model minus the registry; D-124 survives, discoverability does not.
(3) **A community registry** — needs network, updates and trust, and reverses D-124.

**Do not read H6 as requiring a plugin system.** *The engine, packs chosen at first run* demands
**enablement**, not installation, and tier 1 satisfies it completely. The answer already given
commits to nothing here.

### H8. When a figure changes, what happens to the prose about it?

Opened by [D-210](./09-decision-log.md), and the app has never faced it. Every sentence the finance
screens print is generated per render from live figures, so it cannot go stale. **In the vault the
valuable text is written once and kept** — *"protein is solved and sodium is the problem"*, *"one
tablespoon less soy sauce fixes most of it"* — and it rests on figures that can move underneath it.

The numbers can recompute. **The reasoning cannot**, and the reasoning is the part worth having.

- **Do nothing** — prose is prose, and the reader takes the risk. Cheapest, and it is the status quo
  that is currently producing silently-wrong conclusions in the recipes vault.
- **A note declares what it depends on**, and is marked when a dependency moves. Not regenerated, not
  deleted — **flagged**, which is `unchecked` applied to English. Consistent with the house style and
  with D-205's rule that a reading is corrected rather than overwritten.
- **Regenerate the note** — attractive and wrong: it discards the person's own judgement along with
  the model's, and there is no way to tell which sentences were which.

**The middle option is the one to design**, and it is the only genuinely novel thing in the whole
engine idea — it exists because this is the rare app holding both the arithmetic and the argument
about it in one file.

## Related

[09 Decision Log](./09-decision-log.md) — D-208 to D-210 · [08 Suggestions and Open Questions](./packs/ledger/08-suggestions-and-open-questions.md) · [F17 Mapping Templates](./mapping-templates.md) · [conventions](./conventions.md)
