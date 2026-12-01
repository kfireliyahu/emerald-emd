/**
 * Asking a local model under ceilings: one run gave 21,864 tokens over 38 minutes and no answer (D-114).
 * - *It streams*, not to render: headers come at once, the cap holds live, cancel is instant.
 * - *`node:http`, not `fetch`*: undici's 300 s header timeout is not settable per request,
 *   and a cold 17 GB model can be minutes from its first byte.
 * - *The answer's shape is a grammar*, a JSON schema the decoder cannot leave.
 * **The origin is re-checked** (D-134): the provider comes from the page's editable `localStorage`.
 */

import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http'

import type { GenerateRequest, GenerateResult, GenerateStop, Provider } from './bridge.ts'
import { isLoopbackOrigin } from './runtimes.ts'

/**
 * `deadlineMs` is five minutes: a cold load plus a slow answer, not 38 of nothing.
 * `contextTokens` is a floor, not a ceiling: Ollama's default 4096 silently cuts
 * a prompt carrying preloaded context.
 */
const DEFAULTS = { maxTokens: 4096, deadlineMs: 300_000, contextTokens: 32_768 } as const

/** A hard stop on accumulated characters, in case a runtime's tokens are not what we count. */
const MAX_CHARS = 4_000_000

/** Reasoning blocks are narration, and the app has no use for them. */
export function stripReasoning(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .trim()
}

/**
 * The body each runtime wants: Ollama takes ceilings in `options` and the schema
 * in `format`; the OpenAI-compatible surface takes `max_tokens` and `response_format`.
 */
export function requestBody(request: GenerateRequest): Record<string, unknown> {
  const limits = {
    maxTokens: request.limits?.maxTokens ?? DEFAULTS.maxTokens,
    contextTokens: request.limits?.contextTokens ?? DEFAULTS.contextTokens,
  }
  const messages = [
    { role: 'system', content: request.system },
    { role: 'user', content: request.prompt },
  ]

  if (request.provider.runtime === 'ollama') {
    return {
      model: request.provider.model,
      messages,
      stream: true,
      // With it on, one payslip produced 21,864 tokens over 38 minutes and no answer.
      think: false,
      ...(request.schema === undefined ? {} : { format: request.schema }),
      options: {
        temperature: 0,
        num_ctx: limits.contextTokens,
        num_predict: limits.maxTokens,
      },
    }
  }

  return {
    model: request.provider.model,
    messages,
    stream: true,
    temperature: 0,
    max_tokens: limits.maxTokens,
    ...(request.schema === undefined
      ? {}
      : {
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'answer', strict: true, schema: request.schema },
          },
        }),
  }
}

/** Where each runtime takes a chat request. */
function chatPath(provider: Provider): string {
  return provider.runtime === 'ollama' ? '/api/chat' : '/v1/chat/completions'
}

/**
 * One line of a stream → its text: Ollama's NDJSON, or the OpenAI-compatible
 * surface's Server-Sent Events (`data: {…}`, ending `data: [DONE]`).
 */
export function readChunk(
  runtime: Provider['runtime'],
  line: string,
): { readonly text: string; readonly done: boolean } | undefined {
  const trimmed = line.trim()
  if (trimmed === '') return undefined

  if (runtime === 'ollama') {
    try {
      const parsed = JSON.parse(trimmed) as {
        message?: { content?: unknown }
        done?: unknown
      }
      const content = parsed.message?.content
      return { text: typeof content === 'string' ? content : '', done: parsed.done === true }
    } catch {
      return undefined
    }
  }

  if (!trimmed.startsWith('data:')) return undefined
  const payload = trimmed.slice(5).trim()
  if (payload === '[DONE]') return { text: '', done: true }
  try {
    const parsed = JSON.parse(payload) as {
      choices?: readonly { delta?: { content?: unknown }; finish_reason?: unknown }[]
    }
    const choice = parsed.choices?.[0]
    const content = choice?.delta?.content
    return {
      text: typeof content === 'string' ? content : '',
      done: choice?.finish_reason != null,
    }
  } catch {
    return undefined
  }
}

/**
 * Tokens, roughly, for a cap enforced mid-stream. Four characters a token is
 * English's ratio; Hebrew tokenises worse, so this **overestimates** for it, and
 * a cap that trips early is the safe side.
 */
function approximateTokens(chars: number): number {
  return Math.ceil(chars / 4)
}

/** A generation in flight, and the handle that stops it. */
interface Running {
  readonly abort: () => void
}

let running: Running | undefined

/** Whether something is generating right now — one at a time is the rule. */
export function isGenerating(): boolean {
  return running !== undefined
}

/** Stop whatever is running. Its promise resolves with `cancelled`. */
export function cancelGeneration(): void {
  running?.abort()
}

/** Injectable so a test can hand over a stream and never open a socket. */
export type Transport = (
  url: string,
  body: unknown,
  handlers: {
    readonly onLine: (line: string) => void
    readonly onEnd: (error?: Error) => void
  },
) => { readonly abort: () => void }

/** The real one: `node:http`, streaming, no header timeout of its own. */
const httpTransport: Transport = (url, body, handlers) => {
  const target = new URL(url)
  const payload = JSON.stringify(body)
  let request: ClientRequest | undefined
  let done = false

  const finish = (error?: Error): void => {
    if (done) return
    done = true
    handlers.onEnd(error)
  }

  request = httpRequest(
    {
      hostname: target.hostname,
      port: target.port,
      path: target.pathname,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
      },
    },
    (response: IncomingMessage) => {
      if (response.statusCode !== undefined && response.statusCode >= 400) {
        response.resume()
        finish(new Error(`the runtime answered ${response.statusCode}`))
        return
      }
      response.setEncoding('utf8')
      let buffer = ''
      response.on('data', (piece: string) => {
        buffer += piece
        let cut = buffer.indexOf('\n')
        while (cut !== -1) {
          handlers.onLine(buffer.slice(0, cut))
          buffer = buffer.slice(cut + 1)
          cut = buffer.indexOf('\n')
        }
      })
      response.on('end', () => {
        if (buffer !== '') handlers.onLine(buffer)
        finish()
      })
      response.on('error', (error: Error) => finish(error))
    },
  )

  request.on('error', (error: Error) => finish(error))
  request.write(payload)
  request.end()

  return {
    abort: () => {
      request?.destroy()
      // Not an error: the stop reason wanted is `cancelled`, not "socket hang up".
      finish()
    },
  }
}

/**
 * Ask the model: an answer or a reason there is none. **Never rejects for
 * anything the model or runtime did** — a refusal, cap, timeout and cancel are
 * all results a screen must say. A second call in flight is a `failed` result too.
 */
export async function generate(
  request: GenerateRequest,
  onProgress: (tokens: number) => void = () => {},
  transport: Transport = httpTransport,
): Promise<GenerateResult> {
  const started = Date.now()
  const since = (): number => Date.now() - started

  if (running !== undefined) {
    return { kind: 'failed', reason: 'a model is already answering', elapsedMs: since() }
  }
  if (!isLoopbackOrigin(request.provider.origin)) {
    // The provider came from `localStorage`, which is editable.
    return {
      kind: 'failed',
      reason: 'a model runtime is reached on this machine or not at all',
      elapsedMs: since(),
    }
  }

  const limits = {
    maxTokens: request.limits?.maxTokens ?? DEFAULTS.maxTokens,
    deadlineMs: request.limits?.deadlineMs ?? DEFAULTS.deadlineMs,
  }

  return new Promise<GenerateResult>((resolve) => {
    let text = ''
    let tokens = 0
    let stop: GenerateStop = 'complete'
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const settle = (result: GenerateResult): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      running = undefined
      resolve(result)
    }

    const answer = (): void => {
      const cleaned = stripReasoning(text)
      let value: unknown
      if (request.schema !== undefined && stop === 'complete') {
        try {
          value = JSON.parse(cleaned)
        } catch {
          // Left undefined: a truncated answer is ordinary, and the caller sees `stop`.
          value = undefined
        }
      }
      settle({
        kind: 'answer',
        stop,
        text: cleaned,
        ...(value === undefined ? {} : { value }),
        tokens,
        elapsedMs: since(),
      })
    }

    const connection = transport(
      `${request.provider.origin}${chatPath(request.provider)}`,
      requestBody(request),
      {
        onLine: (line) => {
          if (settled) return
          const chunk = readChunk(request.provider.runtime, line)
          if (chunk === undefined) return

          if (chunk.text !== '') {
            text += chunk.text
            tokens = approximateTokens(text.length)
            onProgress(tokens)
          }

          if (tokens >= limits.maxTokens || text.length >= MAX_CHARS) {
            stop = 'capped'
            connection.abort()
            answer()
            return
          }
          if (chunk.done) {
            connection.abort()
            answer()
          }
        },
        onEnd: (error) => {
          if (settled) return
          if (error !== undefined) {
            settle({ kind: 'failed', reason: error.message, elapsedMs: since() })
            return
          }
          // Ended without a done marker: whatever arrived is the answer.
          answer()
        },
      },
    )

    running = connection
    timer = setTimeout(() => {
      if (settled) return
      stop = 'timedOut'
      connection.abort()
      answer()
    }, limits.deadlineMs)

    // A cancel that arrives before the first byte still has to land.
    running = {
      abort: () => {
        if (settled) return
        stop = 'cancelled'
        connection.abort()
        answer()
      },
    }
  })
}
