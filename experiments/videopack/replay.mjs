// E7: real loopback peer loses the acceptance response. Never post real jobs from here.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const root = mkdtempSync('/tmp/taichu-job-')
console.log(root)
const requests = []
const peer = createServer((req, res) => {
  if (req.method === 'POST') {
    requests.push(req.url)
    if (requests.filter((url) => url === req.url).length === 1) return res.destroy()
  }
  res.end(JSON.stringify({ found: requests.includes(req.url) }))
}).listen(0, '127.0.0.1')
await once(peer, 'listening')
const base = 'http://127.0.0.1:' + peer.address().port
const cases = []
try {
  for (const mode of ['retry', 'reconcile', 'unknown']) {
    const path = join(root, mode)
    writeFileSync(path, JSON.stringify({ cmd: mode, status: 'submitting' }), { flush: true })
    await assert.rejects(fetch(base + '/' + mode, { method: 'POST' }))
    const reopen = spawnSync(process.execPath, [
      '-e',
      "process.stdout.write(require('fs').readFileSync(process.argv[1]))",
      path,
    ])
    const saved = JSON.parse(reopen.stdout)
    const url = base + '/' + saved.cmd
    const ack =
      mode === 'unknown'
        ? null
        : await (await fetch(url, { method: mode === 'retry' ? 'POST' : 'GET' })).json()
    const sent = requests.filter((r) => r === '/' + mode).length
    assert.equal(sent, mode === 'retry' ? 2 : 1)
    cases.push({ mode, sent, status: ack?.found ? 'accepted' : 'unknown' })
  }
  for (const early of [true, false]) {
    const current = { version: 2, attempt: 'retry', state: 'processing' }
    const publish = ({ attempt, version }) => {
      if (current.attempt !== attempt || current.version !== version) return false
      current.state = 'available'
      return true
    }
    for (const id of early ? ['old', 'retry'] : ['retry', 'old'])
      assert.equal(publish({ attempt: id, version: 2 }), id === 'retry')
    assert.equal(publish({ attempt: 'retry', version: 1 }), false)
    assert.equal(current.state, 'available')
  }
  console.log(cases)
} finally {
  peer.closeAllConnections()
  peer.close()
}
