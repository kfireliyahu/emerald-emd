/**
 * What a person pastes to talk to this document from an assistant: the line
 * for Claude Code, a desktop assistant's configuration block, and the sentence
 * naming the file. The path goes in the sentence, since every tool takes one and
 * one server serves every document. The server is `npx -y emerald-mcp` (D-497);
 * on Windows a desktop assistant starts `npx` through `cmd /c`.
 */

import { CATALOG_SERVER_NAME, ENGINE_ONLY_FLAG } from '@/plugin/catalog.ts'

/** The npm package the server ships as. */
const SERVER_PACKAGE = 'emerald-mcp'

interface ConnectInput {
  /** The open document's absolute path, or `undefined` when it has none yet. */
  readonly documentPath: string | undefined
  /** True when the document keeps no ledger, so its tools are not worth offering. */
  readonly engineOnly: boolean
  /** True on Windows, where a desktop assistant starts `npx` through `cmd /c`. */
  readonly windows?: boolean
}

interface ConnectSnippets {
  readonly claudeCode: string
  readonly desktop: string
  /** `undefined` when there is no path to name. */
  readonly firstMessage: string | undefined
}

export function connectSnippets(input: ConnectInput): ConnectSnippets {
  const npx = ['-y', SERVER_PACKAGE, ...(input.engineOnly ? [ENGINE_ONLY_FLAG] : [])]
  const claudeCode = ['claude mcp add', CATALOG_SERVER_NAME, '-- npx', ...npx].join(' ')
  const server = input.windows === true ? { command: 'cmd', args: ['/c', 'npx', ...npx] } : { command: 'npx', args: npx }
  const desktop = JSON.stringify({ mcpServers: { [CATALOG_SERVER_NAME]: server } }, null, 2)
  const firstMessage =
    input.documentPath === undefined
      ? undefined
      : `My Emerald document is at ${input.documentPath} — start with the formats it declares.`
  return { claudeCode, desktop, firstMessage }
}
