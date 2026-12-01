/**
 * The stdio entry point. `npm run build:plugin` bundles this to
 * `dist-plugin/server.mjs`, which is what a Claude Code MCP config runs.
 *
 * Nothing may ever be written to stdout from this process except JSON-RPC —
 * a stray `console.log` anywhere under `src/plugin/` corrupts the stream and
 * the server dies with a parse error that names no cause. Diagnostics go to
 * stderr, which the client shows in its own logs.
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { SKILLS_FLAG } from './catalog.ts'
import { createServer } from './server.ts'
import { claudeConfigDir, parseInitArgs, runInit } from './init.ts'
import { parseWatchArgs, runWatch } from './watchCommand.ts'
import { parseExportArgs, runExport } from './exportCommand.ts'

/**
 * `--engine-only` is **an argument, never read from a document**: `tools/list`
 * carries no document. An unknown argument is ignored rather than fatal —
 * nothing may go to stdout to complain, and a server that will not start over a
 * flag is worse than one that starts.
 */
const argv = process.argv.slice(2)

/**
 * `watch`, `init` and `export` are subcommands rather than more bins: the server
 * is one file a person already has, and `build:plugin` writes one. Only there is
 * stdout for something other than JSON-RPC.
 */
if (argv[0] === 'init') {
  // A repository set up to keep its planning in a document — `init.ts`. Run once by a person, so stdout is theirs.
  const args = parseInitArgs(argv.slice(1), process.cwd())
  if (!args.ok) {
    process.stderr.write(`${args.error}
`)
    process.exitCode = 2
  } else {
    process.exitCode = await runInit(args.value, { configDir: claudeConfigDir() }, {
      line: (text) => process.stdout.write(`${text}
`),
      complain: (text) => process.stderr.write(`${text}
`),
    })
  }
} else if (argv[0] === 'export') {
  // A format's rows to a JSON file, the same bytes every time — `exportCommand.ts`.
  // Stdout is one line saying what was written.
  const args = parseExportArgs(argv.slice(1), process.cwd())
  if (!args.ok) {
    process.stderr.write(`${args.error}
`)
    process.exitCode = 2
  } else {
    process.exitCode = await runExport(args.value, {
      line: (text) => process.stdout.write(`${text}
`),
      complain: (text) => process.stderr.write(`${text}
`),
    })
  }
} else if (argv[0] === 'watch') {
  const args = parseWatchArgs(argv.slice(1), process.cwd())
  if (!args.ok) {
    process.stderr.write(`${args.error}
`)
    process.exitCode = 2
  } else {
    const stopped = new Promise<void>((resolve) => {
      process.once('SIGINT', resolve)
      process.once('SIGTERM', resolve)
    })
    process.exitCode = await runWatch(
      args.value,
      {
        line: (text) => process.stdout.write(`${text}
`),
        complain: (text) => process.stderr.write(`${text}
`),
      },
      stopped,
    )
  }
} else {
  const engineOnly = argv.includes('--engine-only')
  // Only the Claude plugin passes it: its skills say what the text then does not.
  const skills = argv.includes(SKILLS_FLAG)
  // What each client advertised goes to stderr, which a host shows in its own server log.
  await createServer({ engineOnly, skills, log: (line) => process.stderr.write(`${line}
`) }).connect(new StdioServerTransport())
}
