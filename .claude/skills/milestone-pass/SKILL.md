---
name: milestone-pass
description: The end-of-milestone pass in this repository (D-669) — once a milestone's last unit has landed and before the maintainer closes it, survey only what the milestone changed for dead code, a helper written again, comments that break the comment rule, its own stale rows and what it left in the environment; fix the plain faults in the same pass, list the rest for the maintainer as finding rows, and end with the archive step. Use when run-milestone reaches the end of a milestone, or when asked to "run the milestone pass", "check what M67 left", "survey the milestone's diff" or "clean up after the milestone". Not for a survey of the whole codebase, and not the review phase, where the maintainer judges a built milestone.
---

# The milestone pass

Drift is caught at the end of every milestone, scoped to what that milestone changed, so it
never again builds up to the 139 findings of a whole-codebase survey (D-669). **Read-only first**:
everything below is surveyed before anything is changed. Aim: under 20 minutes for a milestone
the size of M66.

## 1. The scope: the base commit

The milestone's base is **the parent of its planning commit** — the branch may have been cut from
another milestone's branch rather than `main` (D-666), so `git merge-base main HEAD` is wrong:

```bash
git log --oneline --reverse <the branch it was cut from>..HEAD | head -3   # "M<NN> planned: …" is first
git rev-parse --short <that commit>^                                        # the base
```

## 2. Survey, in one call each

```bash
node scripts/milestone-pass.mjs --base <base>
```

prints, for the diff from the base (about 40 s for M67's 1,233 files):

- **Dead code**: exports the milestone wrote, or whose last user it removed, that nothing else
  names; catalogue keys it wrote that no code asks for; classes a stylesheet it changed defines
  that nothing draws.
- **A helper written again**: a function it declared that another file declares by the same name
  with most of the same words.
- **Comments**: added comment lines carrying a milestone or unit tag, telling history, or naming a
  physical side in `src/ui/`; added test titles carrying a milestone tag.
- **The mechanical checks**: `scripts/lib/stale-names.mjs` (a comment naming what is not there,
  D-668) and `scripts/import-cycles.mjs` (the rule *No import cycles*).
- **The environment**: worktrees, branches already merged into HEAD, untracked files, ignored
  entries at the root.
- **The rows' base**: `docs/memory.emd` as it was at the base, written to the temp folder.

Then the milestone's own rows, in one turn: `formats since:"<that path>"` (D-663: every row added,
changed or removed since the base, by format), and against `docs/memory.emd`:

```
format_rows review_entry match:{state:open} columns:[unit, do, opened_on] order:opened_on descending:true
format_rows open_question match:{state:open} columns:[question, opened_by, opened_on] order:opened_on descending:true
format_rows finding match:{state:open} columns:[ref, found_by, action, title]
```

**Stale rows are the milestone's own**: a review entry or a question it answered and left open, a
finding it fixed and left open, an inbox row it applied (its body moves at the archive step), and
a decision it turned `amended` or `superseded` that no newer decision names in `amends` or
`supersedes` — compare the decision states at the base with now (`format_rows decision
columns:[ref, state, amends, supersedes]` on both documents, paged by 200).

**Where the installed tools refuse the document** — a branch whose document is newer than the
server the host runs, which says so — every read and write goes through the fresh build:
`node scripts/mcp-call.mjs <tool> '<json>'` (or `@args.json` for a long one), with `"path"` the
document's absolute path (for a plugin user, the document path the hooks printed) and
`"commit":true` on a write. `npm run build:plugin` first only if `src/plugin/` or a pack changed.

## 3. Judge each candidate

The script reads text, so a name built at run time looks unused. **Not a finding:**

- a type exported because an exported function's signature uses it;
- an export only tests name, when the test is the reason it is exported (a seam);
- a class or a catalogue key put together from parts (`changeClass('fc-pulse', …)`, a key typed
  as a union and passed through), a demo anchor or an example inside a comment (`card-M2 U3`);
- two functions of one name across a boundary the layers keep — nothing in `src/domain/` takes
  from `src/data/` or `src/ui/`, and the plugin's `hosts/claude/mod/` never imports `electron/` —
  or with different types or behaviour.

**A merge goes downhill only.** One body imported from where the other lives must not pull a
heavier module into a lighter one: `src/ui/formats/inputBlock.ts` runs in the plugin's server and
hooks without React, so taking a helper from `entryMeasures.ts` (which imports `LinkViews.tsx`)
broke the hook entry point (`hosts/claude/hooks/commands.test.ts`) on M67's first pass. Such a
twin is listed, with the React-free place both could take it from.

A physical side in a comment is a finding only when the code is logical (`end-2`, `ms-auto`,
`start-0`) or should be; a chart or a canvas drawn left to right in Hebrew too (D-586) is right.
Read the code beside the comment: a comment saying *right* beside `paddingRight` and a hint drawn
at `end-2` is a bug in the code, not the comment.

## 4. Fix the plain ones, list the rest

**Fixed in the pass**: a dead export (un-export it, or delete what nothing calls), a twin with one
body (import the other), a false name or a tag in a comment or a test title (the comment rule:
*a comment says what the code cannot*, so a tag is git blame's and the unit row's), a note naming
what does not exist, a stale row of the milestone's own.

**Listed for the maintainer, never changed**: anything that changes what a person or a tool can
do — a behaviour, a route, a tool, a key a person might reach — and **every worktree and branch**:
the pass removes none and deletes none. A file the Claude plugin ships (`hosts/claude/plugin.test.ts`
digests them; `mod/` and everything not `.ts`) waits for the next plugin release: list it.

**Each finding is a `finding` row** — one `record_format_rows finding` call for them all, refs
`P<NN>-1` onward (the milestone's number), `found_by` the pass's unit, `state: done` with its
`outcome` for one fixed, `open` with `action` for one listed (`maintainer` when it changes what
somebody can do, `fix` or `merge` when it is a later unit's). What was judged not a finding gets
no row.

## 5. Test, commit, land

The tests related to what the pass changed, `src/privacy.test.ts`, typecheck and
`npm run docs:check`, then the `closing-pass` skill in its order: commit the fixes (staging only
the pass's files), `land_units` for the pass's unit with that commit and the report, commit the
landing.

## 6. The archive step

```bash
npm run archive:history -- --dry
```

Before the maintainer closes the milestone it moves none of the milestone's own history, only
applied inbox bodies: **say what it would move and leave it to the close**, where the maintainer's
closing commit runs `npm run archive:history` with `node scripts/archive-decisions.mjs`
(`docs/conventions.md`). If the maintainer has already closed it, run both now, in one commit.

## 7. Report

What was fixed and what is listed, by finding ref; what is the maintainer's (each worktree and
branch, each `maintainer` row); whether the archive step runs now or at the close; and how long
the pass took. **The milestone is still closed by the maintainer, never by the pass.**
