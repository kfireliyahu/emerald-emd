import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * **`src/` imports two files from `electron/`: `bridge.ts`, the contract, and `copies.ts`, a
 * document's copies named and swept** (D-127, widened by D-710 in M67 U9). The renderer is the same
 * `src/` the static site serves, so the shell's seam is kept to what both halves must read alike. A
 * test may reach further — the menu's parity test reads the menu itself — and is not held here.
 */

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SEAM = ['electron/bridge.ts', 'electron/copies.ts']
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)'([^']+)'/gm

describe('the shell seam', () => {
  it('src/ reaches into electron/ only for bridge.ts and copies.ts', () => {
    const crossings: string[] = []
    for (const name of readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue
      const file = join('src', name)
      for (const [, specifier] of readFileSync(join(ROOT, file), 'utf8').matchAll(SPECIFIER)) {
        if (specifier === undefined || !specifier.startsWith('.')) continue
        const landing = normalize(join(dirname(file), specifier)).split(sep).join('/').replace(/(\.ts)?$/, '.ts')
        if (landing.startsWith('electron/') && !SEAM.includes(landing)) crossings.push(`${file.split(sep).join('/')} → ${landing}`)
      }
    }
    expect(crossings).toEqual([])
  })
})
