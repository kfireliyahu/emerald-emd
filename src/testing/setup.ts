// Runs before every test file (vite.config.ts `setupFiles`): whatever the file
// made with `tempDir` is gone when it finishes.
import { afterAll } from 'vitest'

import { BACKUPS_ROOT_VARIABLE } from '../../electron/copies'
import { removeTempDirs, tempPathSync } from './tempDir'

// The plugin's copies before a write go to Emerald's own per-user folder
// (D-455); a test's go to a folder of the file's own, removed with the rest —
// made by the first copy, so a file whose tests all skip leaves nothing (M51 F6).
process.env[BACKUPS_ROOT_VARIABLE] = tempPathSync('emerald-backups-')

// The inbox hook's cache (D-703) lives in the system temp — which, in a run, is
// the run's own folder, checked empty at the end (globalSetup.ts). A test that
// runs the hook kept it there and failed the run on close: so every file's goes
// to a folder of its own, removed with the rest, as the copies do. Named, not
// imported: nothing in src/ reaches into hosts/ (hostBoundary.test.ts).
process.env['EMERALD_HOOK_CACHE'] = tempPathSync('emerald-hook-cache-')

afterAll(removeTempDirs)
