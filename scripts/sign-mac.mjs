// electron-builder's `afterPack` hook: an ad-hoc signature on the Mac app, before the disk
// image. `mac.identity: null` skips signing, and packing rewrites Electron's Info.plist, which
// breaks the signature it shipped with: macOS calls such a download "damaged", with no Open
// Anyway. Signed ad hoc (`-`, no certificate, no notarization) it is an app Apple could not
// verify, which a person can open. `identity: "-"` would be looked up in the keychain as a
// name, so it is a hook, and it fails the build when codesign does.

import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

/** The codesign call for one packed app: ad hoc, the helpers and frameworks inside it too. */
export function signArgs(app) {
  return ['--force', '--deep', '--sign', '-', app]
}

export default function afterPack(context, run = execFileSync) {
  if (context.electronPlatformName !== 'darwin') return
  const app = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
  run('codesign', signArgs(app), { stdio: 'inherit' })
}
