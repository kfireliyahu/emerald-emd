/**
 * **What the demo documents' builders share** (M67 U8, DUP-21): the seeded
 * generator, the money helpers, the call that stops on any refusal, and the
 * rules written before any statement is read. `demo-showcase.mjs` and
 * `demo-year.mjs` each copied these from the other.
 */

import { createRequire } from 'node:module'

export const XLSX = createRequire(import.meta.url)('xlsx')

/** mulberry32: small, seeded, and the same on every machine. */
export function generator(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const cents = (major) => Math.round(major * 100)
export const major = (minor) => minor / 100
/** `₪ 1,234.50` — an amount as a statement prints it. */
export const shekels = (minor) => `₪ ${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * `ask` that throws when an answer says it was refused: a batch can apply part of
 * itself and refuse the rest in prose, and here any refusal stops the build.
 */
export function strictCall(ask, refused = /^Refused/m) {
  return async (name, args) => {
    const text = await ask(name, args)
    if (refused.test(text)) throw new Error(`${name} refused part of it:\n${text.slice(0, 1200)}`)
    return text
  }
}

/** A rule per `[pattern, category]`, previewed then confirmed with its token — so every statement is filed as it is read. */
export async function fileRules(call, target, pairs) {
  for (const [pattern, category] of pairs) {
    const rule = { path: target, pattern, category_id: category }
    const preview = await call('create_rule', rule)
    const confirmation = /confirmation: "([^"]+)"/.exec(preview)?.[1]
    if (confirmation === undefined) throw new Error(`create_rule printed no token:\n${preview.slice(0, 600)}`)
    await call('create_rule', { ...rule, confirmation, commit: true })
  }
}

/** The ids of the bills in a `plans` answer, by name. */
export function billIds(plansText) {
  const ids = new Map()
  const table = /^\| Bill \| Id \|[^\n]*\n\|[^\n]*\n((?:\|[^\n]*\n)*)/m.exec(plansText)?.[1] ?? ''
  for (const match of table.matchAll(/^\| ([^|]+?) \| ([0-9a-f-]{36}) \|/gm)) ids.set(match[1].trim(), match[2])
  return ids
}
