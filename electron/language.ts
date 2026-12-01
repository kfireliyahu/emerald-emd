/**
 * **The shell in the app's language** (D-588). Its words must exist before any page loads —
 * a first run on a Hebrew computer — so **they are bundled**: `src/i18n/en/shell.ts`,
 * `src/i18n/he/shell.ts` and `src/i18n/language.ts`, import-free data and the only `src/` this
 * reaches (`language.test.ts` holds it). Which language is the page's word, kept in
 * `settings.json`; until a page has said, the computer's `app.getLocale()`.
 */

import { shell as english } from '../src/i18n/en/shell.ts'
import { shell as hebrew } from '../src/i18n/he/shell.ts'
import { isLanguage, languageOfTag, type Language } from '../src/i18n/language.ts'

export type { Language }

/** The English's shape with its words widened, so a Hebrew one has the same type. */
type Words<T> = { readonly [K in keyof T]: T[K] extends string ? string : Words<T[K]> }

export type ShellWords = Words<typeof english>

/** A translation over the English, key by key: a word Hebrew lacks shows in English. */
function over<T>(base: T, translated: unknown): T {
  if (typeof base === 'string') return (typeof translated === 'string' && translated.trim() !== '' ? translated : base) as T
  const out: Record<string, unknown> = {}
  const from = typeof translated === 'object' && translated !== null ? (translated as Record<string, unknown>) : {}
  for (const [key, value] of Object.entries(base as Record<string, unknown>)) out[key] = over(value, from[key])
  return out as T
}

const HEBREW: ShellWords = over<ShellWords>(english, hebrew)

/** The shell's words in a language. */
export function shellWords(language: Language): ShellWords {
  return language === 'he' ? HEBREW : english
}

/** `{name}` put in — the one placeholder the shell's words have. */
export function withName(pattern: string, name: string): string {
  return pattern.replaceAll('{name}', name)
}

/**
 * The language the shell starts in: the one the page last said, kept in `settings.json`, else the
 * computer's. Anything unreadable is as if nothing were kept.
 */
export function languageFrom(settings: string | undefined, locale: string | undefined): Language {
  return keptLanguage(settings) ?? languageOfTag(locale)
}

/** The language `settings.json` keeps, if a page has ever said one. */
export function keptLanguage(settings: string | undefined): Language | undefined {
  const kept = readSettings(settings)['language']
  return isLanguage(kept) ? kept : undefined
}

/**
 * `settings.json` with some keys set and every other kept: the updates setting and the language
 * share the file, and writing one must not drop the other.
 */
export function withSettings(settings: string | undefined, patch: Readonly<Record<string, unknown>>): string {
  return `${JSON.stringify({ ...readSettings(settings), ...patch }, null, 2)}\n`
}

function readSettings(text: string | undefined): Record<string, unknown> {
  if (text === undefined) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
