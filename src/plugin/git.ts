/**
 * **A document's last commit, read from git on this machine** (M66 U4, D-663).
 *
 * `formats since: commit` compares a document with the version its repository
 * last committed, and this is the one place that asks git for it: `git log` for
 * the commit, `git show HEAD:./<file>` for its bytes. Both are a local process
 * reading the repository's own objects — no remote is named and none is
 * reached, so the offline rule (D-124) holds — and neither writes: `GIT_OPTIONAL_LOCKS=0`
 * keeps even git's index refresh off the disk.
 *
 * **Git is optional.** Not installed, not a repository, no commit yet, or the
 * file never committed: each is an answer that says so, never a failure, and
 * the caller names the other way — an earlier copy by its path.
 *
 * Here and not in `src/domain/`, which imports nothing from Node.
 */

import { execFile } from 'node:child_process'
import { basename, dirname } from 'node:path'

/** What git says about the file's last committed version. */
export type LastCommit =
  | { readonly kind: 'COMMITTED'; readonly bytes: Uint8Array; readonly commit: string; readonly day: string }
  | { readonly kind: 'NO_GIT' }
  | { readonly kind: 'NO_REPOSITORY' }
  | { readonly kind: 'NO_COMMIT' }
  | { readonly kind: 'NOT_COMMITTED'; readonly commit: string }
  | { readonly kind: 'FAILED'; readonly message: string }

/** One run of git: its output, or that it is not installed, or what it said on failing. */
export type GitOutcome =
  | { readonly ok: true; readonly stdout: Uint8Array }
  | { readonly ok: false; readonly missing: boolean; readonly stderr: string }

export type GitRunner = (args: readonly string[], cwd: string) => Promise<GitOutcome>

/** The largest committed document read back: far past any `.emd` worth comparing. */
const MAX_BYTES = 512 * 1024 * 1024

export const runGit: GitRunner = (args, cwd) =>
  new Promise((resolve) => {
    execFile(
      'git',
      [...args],
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: MAX_BYTES,
        windowsHide: true,
        timeout: 30_000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ ok: true, stdout: new Uint8Array(stdout) })
          return
        }
        resolve({
          ok: false,
          missing: (error as NodeJS.ErrnoException).code === 'ENOENT',
          stderr: Buffer.from(stderr).toString('utf8').trim() || error.message,
        })
      },
    )
  })

/** The file at `path` as its repository's last commit holds it, or why there is none. */
export async function lastCommit(path: string, run: GitRunner = runGit): Promise<LastCommit> {
  const cwd = dirname(path)
  const head = await run(['log', '-1', '--format=%h %ci'], cwd)
  if (!head.ok) {
    if (head.missing) return { kind: 'NO_GIT' }
    if (/not a git repository/i.test(head.stderr)) return { kind: 'NO_REPOSITORY' }
    if (/does not have any commits|unknown revision|bad default revision/i.test(head.stderr)) return { kind: 'NO_COMMIT' }
    return { kind: 'FAILED', message: head.stderr }
  }
  const [commit = '', day = ''] = Buffer.from(head.stdout).toString('utf8').trim().split(' ')
  // `./` makes the path the working folder's, which is the file's own.
  const shown = await run(['show', `HEAD:./${basename(path)}`], cwd)
  if (!shown.ok) {
    if (shown.missing) return { kind: 'NO_GIT' }
    return { kind: 'NOT_COMMITTED', commit }
  }
  return { kind: 'COMMITTED', bytes: shown.stdout, commit, day }
}
