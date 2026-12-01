import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { backupsRoot } from './copies.ts'

// The Windows uninstaller's `customUnInstall` (`build/installer.nsh`, electron-builder's default
// `nsis.include`) removes the folder `backupsRoot` names; this keeps the two from drifting.
const script = readFileSync(join(import.meta.dirname, '..', 'build', 'installer.nsh'), 'utf8')

describe('the uninstaller (M45 F3, D-457)', () => {
  it('removes the folder backupsRoot names on Windows, and only on an uninstall, never an update', () => {
    const folder = backupsRoot('win32', { LOCALAPPDATA: '$LOCALAPPDATA' }, 'unused')
    const macro = /!macro customUnInstall\r?\n([\s\S]*?)!macroend/.exec(script)?.[1] ?? ''

    expect(macro).toContain(`RMDir /r "${folder}"`)
    // electron-builder runs the old uninstaller silently when an update installs.
    const guarded = /\$\{ifNot\} \$\{isUpdated\}([\s\S]*?)\$\{endIf\}\s*$/.exec(macro)?.[1] ?? ''
    expect(guarded).toContain(`RMDir /r "${folder}"`)
    // Emerald's own folder goes only when it is empty: no /r.
    expect(macro).toMatch(/RMDir "\$LOCALAPPDATA\\Emerald"\r?\n/)
  })

  it('is where electron-builder looks for it', () => {
    const config = readFileSync(join(import.meta.dirname, '..', 'electron-builder.yml'), 'utf8')
    expect(config).toMatch(/^\s+buildResources: build$/m)
    expect(config).not.toMatch(/^\s+include:/m)
  })
})
