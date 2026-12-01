import { describe, expect, it } from 'vitest'

import { errorText } from '@/core/errorText.ts'
import { isolated, isolatedLtr } from '@/core/text.ts'

/** M67 U7: one way to say a caught value, and one way to isolate a value inside a string. */
describe('errorText', () => {
  it('says an Error by its message and anything else as String says it', () => {
    expect(errorText(new Error('That name is taken.'))).toBe('That name is taken.')
    expect(errorText(new TypeError('no such row'))).toBe('no such row')
    expect(errorText('refused')).toBe('refused')
    expect(errorText(42)).toBe('42')
    expect(errorText(undefined)).toBe('undefined')
  })
})

describe('isolated', () => {
  it('wraps a value first-strong, or left to right', () => {
    expect(isolated('שופרסל')).toBe('⁨שופרסל⁩')
    expect(isolatedLtr('+4%')).toBe('⁦+4%⁩')
  })
})
