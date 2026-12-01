/**
 * **A format: its declaration, and what every caller asks of it** (D-667).
 *
 * - The declaration stays the plain form a document stores and a tool sends; a `Format` is built where it is read, never stored or sent.
 * - It holds nothing but the declaration, so building one is free and two built from one answer alike.
 * - A shape that is not yet a whole declaration — a draft, a `Pick`, an observed table — asks its own columns.
 * - It sits below everything that takes it, so importing it makes no cycle; `declaration.ts` answers its own lookups by hand.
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
