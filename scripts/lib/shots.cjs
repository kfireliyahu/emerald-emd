/**
 * **What the demo's picture-takers share** (M67 U8, DUP-21): a server for the
 * built demo folder on a loopback port. `make-demo-poster.cjs` and
 * `make-demo-shots.cjs` each wrote it out.
 */

const { createReadStream, statSync } = require('node:fs')
const { createServer } = require('node:http')
const path = require('node:path')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
}

/** A server for the files under `folder`, nothing outside it; `/` is its `index.html`. */
function serveFolder(folder) {
  return createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname)
    const file = path.join(folder, pathname === '/' ? 'index.html' : pathname)
    if (!file.startsWith(folder) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
    createReadStream(file).pipe(response)
  })
}

/** Listen on a free loopback port, and say which. */
async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}

module.exports = { serveFolder, listen }
