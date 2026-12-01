/**
 * **A format by its name, or the sentence naming the ones there are** (M67 U8, DUP-8).
 *
 * Pure, so the app's export and the plugin's resolver find a format the same way
 * and say the same thing when it is not there. What else a caller checks — a
 * format this build cannot read, a table that does not match its declaration — it
 * checks after, against its own database.
 */

import type { FormatDeclaration } from './declaration.ts'
import { Format } from './format.ts'

/** The format, built here where it is read in (M67 U19, D-667), or the sentence refusing the name. */
export type FormatNamed = { readonly format: Format } | { readonly refusal: string }

export function formatNamed(declared: readonly FormatDeclaration[], name: string): FormatNamed {
  const declaration = declared.find((one) => one.name === name)
  if (declaration !== undefined) return { format: Format.of(declaration) }
  return {
    refusal:
      declared.length === 0
        ? `This document declares no formats, so it has no ${name}.`
        : `This document has no format called ${name}. It has ${declared.map((one) => one.name).join(', ')}.`,
  }
}
