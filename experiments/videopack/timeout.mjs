// Let the real transport deadline expire after acceptance. No model, no billing.
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { control } from './control.mjs'
import { project, shot } from '../../dist/shared/video.js'
const dir = mkdtempSync('/tmp/taichu-deadline-')
const ids = []
const peer = createServer(async (req, res) => {
  if (req.url === '/system_stats')
    return res.end(
      JSON.stringify({
        system: { argv: ['--offline', '--disable-all-custom-nodes'], comfyui_version: 'clock' },
      }),
    )
  if (req.url === '/prompt') {
    let raw = ''
    for await (const x of req) raw += x
    ids.push(JSON.parse(raw).prompt_id)
    // No reply. The transport must abandon this one request without replaying it.
    return
  }
  res.writeHead(404).end()
}).listen(0, '127.0.0.1')
await once(peer, 'listening')
process.env.TAICHU_COMFY_PORT = String(peer.address().port)
try {
  await control(dir, async ({ read, call }) => {
    const p = project('逆风'),
      s = shot(1),
      e = p.episodes[0]
    s.action = '空中的树叶落在草地上。'
    e.shots.push(s)
    await call('save', p)
    const args = {
      shot: s.id,
      episode: e.id,
      reference: 'none',
      steps: 12,
      width: 288,
      length: 25,
      seed: 1,
    }
    const start = Date.now()
    const { job } = await call('generate', args)
    for (let n = 0; n < 65; n++) {
      const row = (await read()).jobs.find((j) => j.id === job)
      if (row.phase === 'unknown') break
      assert(['queued', 'running'].includes(row.phase))
      await wait(1000)
    }
    const lost = await read()
    assert.equal(lost.jobs[0].phase, 'unknown')
    assert.deepEqual(lost.project, p)
    assert.equal(lost.assets.length, 0)
    assert.deepEqual(ids, [job])
    assert(Date.now() - start >= 44000)
    await assert.rejects(call('generate', args), /未知/)
    console.log(
      dir,
      'timed out after',
      Date.now() - start,
      'ms; POST count',
      ids.length,
      'external',
      job,
    )
    peer.closeAllConnections()
    await new Promise((resolve) => peer.close(resolve))
    const offline = (await call('generate', { ...args, seed: 2 })).job
    for (let n = 0; n < 30 && (await read()).jobs[0].phase !== 'failed'; n++) await wait(150)
    const end = await read()
    assert.equal(end.jobs[0].id, offline)
    assert.equal(end.jobs[0].phase, 'failed')
    assert.equal(end.jobs[0].external, undefined)
    assert.deepEqual(end.project, p)
    console.log('offline', end.jobs[0].detail, 'prior job', end.jobs[1].phase)
  })
} finally {
  peer.closeAllConnections()
  if (peer.listening) peer.close()
}
