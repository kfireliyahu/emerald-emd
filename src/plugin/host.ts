/**
 * **What a host's own code may use of the server.** The server is host-neutral;
 * what only one host reads — hooks, a status line, skills, a plugin manifest —
 * lives in `hosts/<host>/` and reaches the server through this file alone.
 * Nothing in `src/` imports from `hosts/` (`src/plugin/hostBoundary.test.ts`).
 * A host gets answers as a client does, through a tool's `run`, so what a hook
 * prints is what the tool says.
 */

export { err, ok, type Result } from '@/core/result.ts'

export { matching, readFormat, readFormats, type RowMatch, type WatchedRow } from './formatWatch.ts'
export { formatRowsTool } from './tools/formats/read.ts'
export { recordFormatRowsTool } from './tools/formats/record.ts'
export { updateFormatRowsTool } from './tools/formats/update.ts'
export { createDocumentTool } from './tools/setup.ts'
export { FOR_THE_MODEL } from './tools/sheet.ts'
export { startHereTool } from './tools/startHere.ts'
export { NO_CLIENT } from './tools/tool.ts'
export { SKILLS_FLAG } from './catalog.ts'
export { PLUGIN_INSTRUCTIONS } from './instructions.ts'
