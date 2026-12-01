#!/usr/bin/env node
/**
 * **One tool call on the fresh build** (M67 U5, ENV-19): `dist-plugin/server.mjs` started over
 * stdio, one `tools/call`, its answer printed. The repository's own `emerald` server is off in most
 * sessions, and the one they talk to is the desktop app's build, which lags a change made this
 * session — so keeping a changed pack on `docs/memory.emd`, or trying a tool just built, is this.
 *
 *   npm run build:plugin
 *   node scripts/mcp-call.mjs <tool> '<json args>' [--document <path>] [--server <server.mjs>] [--engine-only]
 *   node scripts/mcp-call.mjs keep_packs '{"packs":["development"]}'
 *   node scripts/mcp-call.mjs record_format_rows @rows.json        # a long argument, from a file
 *
 * `path` is `--document`, else the one in the arguments, else the document `.claude/emerald.json`
 * names in this checkout. It prints the answer's text and exits 1 when the tool refused.
 *
 * **It is also the client the other scripts share** — try-frame, check-package, mcpb and
 * make-demo-document: `connect()` below. It answers what the server asks back (`roots/list`, which
 * otherwise leaves a call hanging; `ping`), and it imports only Node's own modules, so
 * check-package still runs on the oldest Node it checks with nothing installed.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const SERVER = path.join(REPO, 'dist-plugin', 'server.mjs')
const PROTOCOL = '2025-06-18'

/**
 * A server started over stdio and initialized. `request` resolves a result and throws an error
 * carrying the server's `code`; `call` never throws, and says whether the tool answered.
 *
 * @param {{ server?: string, args?: string[], env?: NodeJS.ProcessEnv, cwd?: string, name?: string,
 *   capabilities?: object, roots?: string[], stderr?: 'pipe' | 'inherit', timeout?: number }} [options]
 */
export async function connect(options = {}) {
  const { server = SERVER, args = [], env, cwd, name = 'mcp-call', capabilities = {}, roots = [], stderr = 'pipe', timeout = 120_000 } = options
  const child = spawn(process.execPath, [server, ...args], { stdio: ['pipe', 'pipe', stderr], env, cwd })
  const waiting = new Map()
  const listeners = new Map()
  let said = ''
  let buffer = ''
  let next = 1
  let gone

  const post = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  child.stderr?.on('data', (chunk) => (said += chunk))
  child.on('exit', (code) => {
    gone = new Error(`the server exited (${code})${said ? `: ${said.trim()}` : ''}`)
    for (const [, { reject }] of waiting) reject(gone)
    waiting.clear()
  })
  child.on('error', (error) => {
    gone = error
    for (const [, { reject }] of waiting) reject(error)
    waiting.clear()
  })

  /** What the server asks of its client. Unanswered, `roots/list` holds every call after it. */
  const answer = (message) => {
    if (message.method === 'roots/list') post({ id: message.id, result: { roots: roots.map((root) => ({ uri: pathToFileURL(root).href })) } })
    else if (message.method === 'ping') post({ id: message.id, result: {} })
    else post({ id: message.id, error: { code: -32601, message: `${name} does not answer ${message.method}` } })
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let at
    while ((at = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at + 1)
      if (!line) continue
      let message
      try {
        message = JSON.parse(line)
      } catch {
        continue
      }
      if (message.method !== undefined && message.id !== undefined) answer(message)
      else if (message.method !== undefined) for (const listener of listeners.get(message.method) ?? []) listener(message)
      else {
        const pending = waiting.get(message.id)
        waiting.delete(message.id)
        if (message.error) pending?.reject(Object.assign(new Error(message.error.message), { code: message.error.code, data: message.error.data }))
        else pending?.resolve(message.result)
      }
    }
  })

  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone)
      const id = next++
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new Error(`no answer to ${method} in ${Math.round(timeout / 1000)} s`))
      }, timeout)
      const settle = (done) => (value) => {
        clearTimeout(timer)
        done(value)
      }
      waiting.set(id, { resolve: settle(resolve), reject: settle(reject) })
      post({ id, method, ...(params === undefined ? {} : { params }) })
    })

  const notify = (method, params) => post({ method, ...(params === undefined ? {} : { params }) })

  let initialized
  try {
    initialized = await request('initialize', { protocolVersion: PROTOCOL, capabilities, clientInfo: { name, version: '1' } })
  } catch (error) {
    child.kill()
    throw error
  }
  notify('notifications/initialized')

  return {
    /** What `initialize` answered: `serverInfo`, `capabilities`, `protocolVersion`, `instructions`. */
    server: initialized,
    request,
    notify,
    /** Every `method` notification the server sends from now on. */
    onNotification(method, listener) {
      listeners.set(method, [...(listeners.get(method) ?? []), listener])
    },
    /** Every tool, across pages. */
    async tools() {
      const tools = []
      let cursor
      do {
        const page = await request('tools/list', cursor === undefined ? {} : { cursor })
        tools.push(...(page.tools ?? []))
        cursor = page.nextCursor
      } while (cursor !== undefined)
      return tools
    },
    /** One tool call: `ok` is false when it refused or the call failed, and `text` says why. */
    async call(tool, args) {
      try {
        const result = await request('tools/call', { name: tool, arguments: args })
        const text = (result.content ?? []).map((part) => part.text ?? '').join('\n')
        return { ok: !result.isError, text: text || JSON.stringify(result.structuredContent ?? result), result }
      } catch (error) {
        return { ok: false, text: error.message, result: undefined }
      }
    },
    /** What the server wrote to stderr, when it was piped. */
    get stderr() {
      return said
    },
    close() {
      child.stdin.end()
      child.kill()
    },
  }
}

/** `@file.json` reads the file; anything else is the JSON itself. */
function argumentsFrom(raw) {
  if (raw === undefined) return {}
  const text = raw.startsWith('@') ? readFileSync(raw.slice(1), 'utf8') : raw
  return JSON.parse(text)
}

function namedDocument() {
  try {
    const named = JSON.parse(readFileSync(path.join(REPO, '.claude', 'emerald.json'), 'utf8')).document
    return typeof named === 'string' ? path.resolve(REPO, named) : undefined
  } catch {
    return undefined
  }
}

async function main(argv) {
  const positional = []
  const option = {}
  for (let at = 0; at < argv.length; at++) {
    const each = argv[at]
    if (each === '--engine-only') option.engineOnly = true
    else if (each === '--document' || each === '--server') option[each.slice(2)] = argv[++at]
    else if (each.startsWith('--document=') || each.startsWith('--server=')) option[each.slice(2, each.indexOf('='))] = each.slice(each.indexOf('=') + 1)
    else positional.push(each)
  }
  const [tool, raw] = positional
  if (tool === undefined) {
    console.error("usage: node scripts/mcp-call.mjs <tool> '<json args>' | @args.json [--document <path>] [--server <server.mjs>] [--engine-only]")
    process.exit(2)
  }
  const server = option.server === undefined ? SERVER : path.resolve(option.server)
  if (!existsSync(server)) {
    console.error(`mcp-call: ${server} is missing — run \`npm run build:plugin\` first`)
    process.exit(2)
  }
  const args = argumentsFrom(raw)
  const document = option.document ?? args.path ?? namedDocument()
  if (document !== undefined) args.path = path.resolve(document)

  const client = await connect({ server, args: option.engineOnly ? ['--engine-only'] : [], roots: [REPO] })
  try {
    const { ok, text } = await client.call(tool, args)
    console.log(text)
    if (!ok) {
      if (client.stderr) console.error(client.stderr.trim())
      process.exitCode = 1
    }
  } finally {
    client.close()
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`mcp-call: ${error.message}`)
    process.exit(1)
  })
}
