/**
 * **The density budget, read and judged**: `probe:screens --budget docs/redesign/budget.json`
 * measures each route against its limits, and this says which breaches fail. The file is
 * `{ limits, exempt, tools }`: `limits` by route hash (`#/year`) or `*`, the route's own
 * winning; `exempt`, routes not redesigned yet, whose breaches print and do not fail — **the
 * list only shrinks** (`src/ui/budget.test.ts`); `tools`, pages no person uses, never
 * budgeted. A plain map of limits still reads, with nothing exempt.
 */

/** The file, checked: what is wrong with it is a breach of its own, never skipped. */
export function readBudget(json) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new Error('A budget is an object.')
  const shaped = 'limits' in json
  const limits = shaped ? json.limits : json
  const exempt = shaped ? (json.exempt ?? []) : []
  const tools = shaped ? (json.tools ?? []) : []
  if (limits === null || typeof limits !== 'object' || Array.isArray(limits)) throw new Error('A budget’s limits are an object keyed by route.')
  for (const list of [exempt, tools]) {
    if (!Array.isArray(list) || list.some((route) => typeof route !== 'string')) throw new Error('`exempt` and `tools` are lists of route hashes.')
  }
  return { limits, exempt: new Set(exempt), tools: new Set(tools) }
}

/**
 * Which breaches fail and which are only reported. `results` are the probe's,
 * each `{ route, theme, breaches }` with its breaches already measured against
 * `limits`. A route in `tools` is left out entirely.
 */
export function judgeBudget(results, budget) {
  const failing = []
  const exempted = []
  for (const result of results) {
    if (budget.tools.has(result.route)) continue
    for (const breach of result.breaches) {
      const line = `${result.route} · ${result.theme}: ${breach}`
      if (budget.exempt.has(result.route)) exempted.push(line)
      else failing.push(line)
    }
  }
  return { failing, exempted }
}
