/**
 * **A format: its declaration, and what every caller asks of it** (M67 U19, D-667).
 *
 * The third of D-667's objects, beside the plugin's `Document` and `COLUMN_TYPE`.
 * A column by its name was `declaration.columns.find((each) => each.name === name)`
 * written out a hundred times; it is `.column(name)` here, and the sentence
 * refusing a name the format does not have is `.columnNamed(name)`, said one way.
 *
 * **The declaration stays the plain form.** It is what a document stores, what a
 * tool sends and what git diffs; a `Format` is built from it where it is read
 * (`formatNamed`, so the plugin's `Document.format`) and is never stored or sent —
 * `.declaration` is the JSON, as it was. It holds nothing but the declaration,
 * so building one is free and two built from one declaration answer alike. The
 * engine's functions that take a whole declaration first take the format itself
 * (M67 U20), so a caller holding the plain form builds one where it calls them;
 * `listFormats` and `readFormat` hand back formats, and `listDeclarations` the
 * plain form the app's screens keep and pass on (M67 U21).
 *
 * **A shape that is not yet a declaration asks its own columns** — a draft on the
 * screen, a `Pick` of one being checked before it is declared, an observed table.
 * A `Format` is a whole declaration, and only one.
 *
 * It sits beside `declaration.ts` and below everything that takes it, so a
 * module that asks a column of a format imports it without making a cycle;
 * `declaration.ts` is the one module that answers its own lookups by hand.
 */

import type { ColumnDeclaration, FormatDeclaration } from './declaration.ts'

/** A column by its name, or the sentence saying the format has none by that name. */
export type ColumnNamed = { readonly column: ColumnDeclaration } | { readonly refusal: string }

export class Format {
  private constructor(readonly declaration: FormatDeclaration) {}

  /** The format a declaration declares — or none, for a declaration that is not there. */
  static of(declaration: FormatDeclaration): Format
  static of(declaration: FormatDeclaration | undefined): Format | undefined
  static of(declaration: FormatDeclaration | undefined): Format | undefined {
    return declaration === undefined ? undefined : new Format(declaration)
  }

  /** `snake_case`, unique in the document, and what the table is named after. */
  get name(): string {
    return this.declaration.name
  }

  get columns(): readonly ColumnDeclaration[] {
    return this.declaration.columns
  }

  /** The column called `name`, or `undefined` — as nothing is, when no name was given. */
  column(name: string | undefined): ColumnDeclaration | undefined {
    return this.declaration.columns.find((each) => each.name === name)
  }

  /** The column called `name`, or the sentence refusing it, which names the ones there are. */
  columnNamed(name: string | undefined): ColumnNamed {
    const column = this.column(name)
    if (column !== undefined) return { column }
    const names = this.declaration.columns.map((each) => `\`${each.name}\``).join(', ')
    return { refusal: `${this.name} has no column called ${String(name)}. It has ${names}.` }
  }
}
