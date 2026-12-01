/**
 * Looking for a local model runtime — two HTTP requests to `127.0.0.1` — and the
 * rule that makes looking safe. The page cannot reach `localhost` (D-124); it asks
 * over IPC and the main process holds the connection. Node's `fetch` does **not**
 * pass the session guard, and `net.fetch` would mean loosening that guard for the
 * page too, so `isLoopbackOrigin` is the gate: pure, and tested. Nothing builds a
 * URL from the document. Off until called; no probe runs at launch.
 */

import { RUNTIME_KINDS, type ModelCard, type RuntimeKind, type RuntimeProbe } from './bridge.ts'

/** Each runtime's own default port; one moved elsewhere reads as `absent`. */
export const DEFAULT_ORIGINS: Readonly<Record<RuntimeKind, string>> = {
  ollama: 'http://127.0.0.1:11434',
  lmstudio: 'http://127.0.0.1:1234',
}

/**
 * An absent runtime refuses at once and a present one lists from memory, so a
 * short ceiling costs nothing and stops a silent port making the app look hung.
 */
const PROBE_TIMEOUT_MS = 2000

/** Enough for a list of models; anything longer is not one. */
const MAX_RESPONSE_BYTES = 1_000_000

/**
 * A URL on this machine's loopback and nothing else — strict on purpose:
 * - `localhost` exactly, never `localhost.example.com`;
 * - `127.0.0.0/8`, the whole block. `URL` normalises decimal, octal and hex
 *   spellings first, so `http://2130706433/` arrives as `127.0.0.1`;
 * - `[::1]`, which `URL` normalises from every longer spelling.
 * `http:` only — no wire to listen to on loopback, and `https:` would only widen
 * what a mistyped origin reaches — and no credentials (`http://ollama@example.com/`).
 */
export function isLoopbackOrigin(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }

  if (parsed.protocol !== 'http:') return false
  if (parsed.username !== '' || parsed.password !== '') return false

  const host = parsed.hostname
  if (host === 'localhost' || host === '[::1]') return true

  // Already normalised to dotted-quad by `URL` if it is an IPv4 address at all.
  const quad = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  return quad !== null && quad[1] === '127'
}

/** What a runtime's list endpoint gave back, or why we are not using it. */
type Listing =
  | { readonly ok: true; readonly models: readonly ModelCard[] }
  | { readonly ok: false; readonly reason: string }

/** Ollama's `GET /api/tags`, not `/v1/models`, for `size`: the blob on disk in bytes. */
export function readOllamaTags(body: unknown): Listing {
  const models = (body as { models?: unknown } | null)?.models
  if (!Array.isArray(models)) return { ok: false, reason: 'answered, but not with a model list' }

  const cards: ModelCard[] = []
  for (const entry of models) {
    const row = entry as { name?: unknown; model?: unknown; size?: unknown }
    const id = typeof row.name === 'string' ? row.name : row.model
    if (typeof id !== 'string' || id === '') continue
    cards.push({
      id,
      label: id,
      ...(typeof row.size === 'number' && Number.isFinite(row.size) ? { sizeBytes: row.size } : {}),
    })
  }
  return { ok: true, models: cards }
}

/**
 * LM Studio's own `GET /api/v0/models`, not `/v1/models`, which gives only an id:
 * this gives size and kind, and an install usually holds embedding models too.
 */
export function readLmStudioModels(body: unknown): Listing {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return { ok: false, reason: 'answered, but not with a model list' }

  const cards: ModelCard[] = []
  for (const entry of data) {
    const row = entry as { id?: unknown; type?: unknown; size_on_disk?: unknown }
    if (typeof row.id !== 'string' || row.id === '') continue
    // Only a stated other kind is excluded: an older build that does not say lists everything.
    if (typeof row.type === 'string' && row.type !== 'llm' && row.type !== 'vlm') continue
    const size = row.size_on_disk
    cards.push({
      id: row.id,
      label: row.id,
      ...(typeof size === 'number' && Number.isFinite(size) ? { sizeBytes: size } : {}),
    })
  }
  return { ok: true, models: cards }
}

/** How each runtime is asked, and how its answer is read. */
const LISTINGS: Readonly<
  Record<RuntimeKind, { readonly path: string; readonly read: (body: unknown) => Listing }>
> = {
  ollama: { path: '/api/tags', read: readOllamaTags },
  lmstudio: { path: '/api/v0/models', read: readLmStudioModels },
}

/** Only Ollama prints one, and only as a courtesy. */
const VERSION_PATHS: Readonly<Partial<Record<RuntimeKind, string>>> = {
  ollama: '/api/version',
}

/** Narrow enough that a test can hand over a function and no server. */
export type FetchLike = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/** Nothing is listening on that port — which is the ordinary answer, not a fault. */
const NOTHING_THERE = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'EADDRNOTAVAIL'])

/**
 * `fetch` throws a flat `TypeError: fetch failed`; the `code` is on its `cause`,
 * or inside an `AggregateError` when a name resolved to several addresses.
 */
function* causes(error: unknown): Generator<unknown> {
  const seen = new Set<unknown>()
  let current: unknown = error
  while (current !== null && current !== undefined && !seen.has(current)) {
    seen.add(current)
    yield current
    if (current instanceof AggregateError) for (const inner of current.errors) yield* causes(inner)
    current = current instanceof Error ? current.cause : undefined
  }
}

/** Refused is `absent`; anything else is `unusable`, so nobody is told to install what they have. */
function failureFrom(runtime: RuntimeKind, origin: string, error: unknown): RuntimeProbe {
  for (const link of causes(error)) {
    const code = (link as { code?: unknown }).code
    if (typeof code === 'string' && NOTHING_THERE.has(code)) {
      return { kind: 'absent', runtime, origin }
    }
    if (link instanceof Error && link.name === 'TimeoutError') {
      return {
        kind: 'unusable',
        runtime,
        origin,
        reason: 'something is listening on that port but did not answer',
      }
    }
  }
  const detail = error instanceof Error ? (error.cause ?? error) : error
  return { kind: 'unusable', runtime, origin, reason: String(detail) }
}

async function readJson(response: Response): Promise<unknown> {
  const length = Number(response.headers.get('content-length') ?? '0')
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) {
    throw new Error('that is not a model list')
  }
  const text = await response.text()
  if (text.length > MAX_RESPONSE_BYTES) throw new Error('that is not a model list')
  return JSON.parse(text) as unknown
}

/** Ask one runtime what it has. The guard is here, where the request is made, not at the call site. */
export async function probeRuntime(
  runtime: RuntimeKind,
  origin: string,
  fetchLike: FetchLike = fetch,
): Promise<RuntimeProbe> {
  if (!isLoopbackOrigin(origin)) {
    return {
      kind: 'unusable',
      runtime,
      origin,
      reason: 'a model runtime is reached on this machine or not at all',
    }
  }

  const listing = LISTINGS[runtime]
  let body: unknown
  try {
    const response = await fetchLike(`${origin}${listing.path}`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (!response.ok) {
      return {
        kind: 'unusable',
        runtime,
        origin,
        reason: `answered ${response.status} — something else may be on that port`,
      }
    }
    body = await readJson(response)
  } catch (error) {
    return failureFrom(runtime, origin, error)
  }

  const read = listing.read(body)
  if (!read.ok) return { kind: 'unusable', runtime, origin, reason: read.reason }

  const version = await readVersion(runtime, origin, fetchLike)
  return {
    kind: 'ready',
    runtime,
    origin,
    models: read.models,
    ...(version === undefined ? {} : { version }),
  }
}

/** Never a reason to fail the probe — a runtime that lists models is usable. */
async function readVersion(
  runtime: RuntimeKind,
  origin: string,
  fetchLike: FetchLike,
): Promise<string | undefined> {
  const path = VERSION_PATHS[runtime]
  if (path === undefined) return undefined
  try {
    const response = await fetchLike(`${origin}${path}`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (!response.ok) return undefined
    const value = ((await readJson(response)) as { version?: unknown } | null)?.version
    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

/**
 * Every known runtime, in parallel so two timeouts never run back to back; one
 * entry each in `RUNTIME_KINDS` order, since "looked and found nothing" is not an empty list.
 */
export async function detectRuntimes(
  origins: Readonly<Record<RuntimeKind, string>> = DEFAULT_ORIGINS,
  fetchLike: FetchLike = fetch,
): Promise<readonly RuntimeProbe[]> {
  return Promise.all(
    RUNTIME_KINDS.map((runtime) => probeRuntime(runtime, origins[runtime], fetchLike)),
  )
}
