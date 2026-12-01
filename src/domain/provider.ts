/**
 * What the app makes of a chosen local model provider and what detection found.
 * The probing is electron/runtimes.ts in the main process — the page may not
 * open a socket (D-134).
 *
 * - Chosen is not the same as answering: a runtime stops, a large model gets
 *   deleted. A stored reference outside the document is checked, never assumed.
 */

import type { ModelCard, Provider, RuntimeKind, RuntimeProbe } from '../../electron/bridge.ts'

/** Where a provider stands. `off` is the default and not a failure: the app is whole without it. */
type ProviderState =
  /** No shell: a browser tab has no bridge, so it has no provider. */
  | { readonly kind: 'unsupported' }
  /** Nothing chosen. Off by default means this is where everyone starts. */
  | { readonly kind: 'off' }
  /** Chosen, and the last look found it. */
  | { readonly kind: 'ready'; readonly provider: Provider; readonly model: ModelCard }
  /** Chosen, and the last look did not find it. Says which of the ways. */
  | { readonly kind: 'missing'; readonly provider: Provider; readonly reason: string }

/** One model a person could pick, carrying the runtime that has it. */
interface ModelChoice {
  readonly runtime: RuntimeKind
  readonly origin: string
  readonly model: ModelCard
}

/**
 * Is this the provider the person chose? The origin is part of it: following a
 * runtime that moved ports would be the app choosing where requests go.
 */
export function sameProvider(a: Provider, b: Provider): boolean {
  return a.runtime === b.runtime && a.origin === b.origin && a.model === b.model
}

/** Everything that could be picked, flattened across runtimes, in probe order. */
export function modelChoices(probes: readonly RuntimeProbe[]): readonly ModelChoice[] {
  const choices: ModelChoice[] = []
  for (const probe of probes) {
    if (probe.kind !== 'ready') continue
    for (const model of probe.models) {
      choices.push({ runtime: probe.runtime, origin: probe.origin, model })
    }
  }
  return choices
}

/**
 * What the models found take up on disk, in bytes. A model with no stated size
 * adds nothing, so this is a floor, not a total.
 */
export function diskUsed(probes: readonly RuntimeProbe[]): number {
  let total = 0
  for (const choice of modelChoices(probes)) total += choice.model.sizeBytes ?? 0
  return total
}

/** Whether every model found stated its size — what lets a caller say "at least". */
export function diskUsedIsComplete(probes: readonly RuntimeProbe[]): boolean {
  return modelChoices(probes).every((choice) => choice.model.sizeBytes !== undefined)
}

/**
 * The stored choice and the last look, together. Undefined `probes` means
 * nobody has looked (nothing probes until asked, D-134), and an unchecked
 * choice reads `ready` rather than missing.
 */
export function resolveProvider(
  chosen: Provider | undefined,
  probes: readonly RuntimeProbe[] | undefined,
  supported: boolean,
): ProviderState {
  if (!supported) return { kind: 'unsupported' }
  if (chosen === undefined) return { kind: 'off' }

  if (probes === undefined) {
    return { kind: 'ready', provider: chosen, model: { id: chosen.model, label: chosen.model } }
  }

  const probe = probes.find((entry) => entry.runtime === chosen.runtime)
  if (probe === undefined || probe.kind === 'absent') {
    return { kind: 'missing', provider: chosen, reason: 'that runtime is not running' }
  }
  if (probe.kind === 'unusable') {
    return { kind: 'missing', provider: chosen, reason: probe.reason }
  }
  if (probe.origin !== chosen.origin) {
    return { kind: 'missing', provider: chosen, reason: 'that runtime has moved' }
  }

  const model = probe.models.find((entry) => entry.id === chosen.model)
  if (model === undefined) {
    return { kind: 'missing', provider: chosen, reason: 'that model is no longer installed' }
  }
  return { kind: 'ready', provider: chosen, model }
}

/**
 * A size a person can read, in binary units as the runtimes and disk dialogs
 * print them. One decimal below 100, none above, none for bytes.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB'
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'] as const
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : value < 100 ? 1 : 0
  return `${value.toFixed(digits)} ${units[unit] ?? 'bytes'}`
}
