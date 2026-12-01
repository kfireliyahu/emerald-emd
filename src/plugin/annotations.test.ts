import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { describe, expect, it } from 'vitest'

import { ENGINE_INSTRUCTIONS, SERVER_INSTRUCTIONS } from './instructions.ts'
import { APP_TOOLS, ENGINE_TOOLS, LEDGER_TOOLS, listedDefinition } from './server.ts'

/**
 * Every tool's title and hints, as a directory's review checks them. `destructiveHint`: it can take away what a person
 * kept (a corrected value is not: a write copies first); `idempotentHint`: the same call twice leaves what the first left. */
function annotationFaults(definition: Tool): string[] {
  const faults: string[] = []
  const hints = definition.annotations
  if (typeof definition.title !== 'string' || definition.title.trim() === '') faults.push('no title')
  if (hints === undefined) return [...faults, 'no annotations']
  if (hints.title !== definition.title) faults.push('annotations.title is not its title')
  if (typeof hints.readOnlyHint !== 'boolean') faults.push('no readOnlyHint')
  if (typeof hints.destructiveHint !== 'boolean') faults.push('no destructiveHint')
  // Nothing here leaves the machine.
  if (hints.openWorldHint !== false) faults.push('openWorldHint is not false')
  const properties = (definition.inputSchema.properties ?? {}) as Record<string, unknown>
  // A write that dry-runs until `commit: true` is not read-only: called once more, it writes.
  if (hints.readOnlyHint === true) {
    if (hints.destructiveHint === true) faults.push('read-only and destructive')
    if ('commit' in properties) faults.push('takes `commit`, so it writes')
  } else if (typeof hints.idempotentHint !== 'boolean') {
    faults.push('a write with no idempotentHint')
  }
  return faults
}

const EVERY_TOOL = [...LEDGER_TOOLS, ...ENGINE_TOOLS, ...APP_TOOLS]

describe('tool annotations', () => {
  it('are on every tool of both servers, and say true things', () => {
    const faults = EVERY_TOOL.flatMap((tool) =>
      annotationFaults(listedDefinition(tool.definition)).map((fault) => `${tool.definition.name}: ${fault}`),
    )
    expect(faults).toEqual([])
    // The engine-only server offers a subset of these, and the frame's own call is among them.
    expect(EVERY_TOOL.length).toBeGreaterThanOrEqual(80)
  })

  it('fail a tool that has none', () => {
    const bare: Tool = { name: 'bare', inputSchema: { type: 'object', properties: { commit: {} } } }
    expect(annotationFaults(listedDefinition(bare))).toEqual([
      'no title',
      'no readOnlyHint',
      'no destructiveHint',
      'openWorldHint is not false',
      'a write with no idempotentHint',
    ])
    const readOnlyWrite: Tool = {
      ...bare,
      title: 'Bare',
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    }
    expect(annotationFaults(listedDefinition(readOnlyWrite))).toEqual(['takes `commit`, so it writes'])
  })
})

/**
 * **A stranger reads the tools, and cannot look up this project's notes**.
 * A decision number or a milestone in a description or in the instructions is a
 * reference nobody outside the repository can follow.
 */
describe('what a model reads', () => {
  const INTERNAL = /\bD-\d{3}\b|\bM\d{1,2} ?[UF]\d+\b/g

  it('cites no decision or milestone, in a description or the instructions', () => {
    const texts: [string, string][] = [
      ['instructions', SERVER_INSTRUCTIONS],
      ['engine-only instructions', ENGINE_INSTRUCTIONS],
      ...EVERY_TOOL.map((tool): [string, string] => [tool.definition.name, JSON.stringify(tool.definition)]),
    ]
    const found = texts.flatMap(([where, text]) => (text.match(INTERNAL) ?? []).map((ref) => `${where}: ${ref}`))
    expect(found).toEqual([])
  })
})
