import { testHost, StudioError } from 'taichu/testing'
import assert from 'node:assert/strict'
import { join } from 'node:path'
const h = await testHost()
try {
  const g = 'gamepack'
  const invalid = { side: 'Left', text: 'test' }
  const project = { title: '双弹板', West: 300, East: 540 }
  await h.call(g, 'save', project, '--revision', '0', '--id', 'first')
  const before = await h.read(g)
  assert.deepEqual(
    (await h.checkTools(g)).map((t) => t.name),
    ['gamepack_pad'],
  )
  async function expect(p, code, command) {
    await assert.rejects(
      p,
      (e) => e instanceof StudioError && e.code === code && (!command || e.command === command),
    )
  }
  await expect(h.cli('call', 'gamepack_pad', '{"side":"Left"}'), 'ACTION_INPUT')
  await expect(
    h.call(g, 'playtest', invalid, '--id', 'wrong', '--revision', '1'),
    'ACTION_INPUT',
    'wrong',
  )
  await expect(h.call(g, 'undo', {}, '--revision', '0'), 'CONFLICT')
  await expect(
    h.call(g, 'save', { ...project, West: 301 }, '--revision', '0', '--id', 'first'),
    'ID_MISMATCH',
    'first',
  )
  await expect(h.cli('call', 'nonexistent', '{}'), 'MISSING')
  assert.deepEqual(await h.read(g), before)
  const job = await h.job(g, (await h.call(g, 'snapshotPads')).job)
  assert.equal(job.phase, 'ready')
  await expect(
    h.call(g, 'deliver', { id: job.media }, '--file', join(h.home, 'absent', 'f.json')),
    'IO',
  )
  console.log('typed errors: ACTION_INPUT, CONFLICT, ID_MISMATCH, MISSING, real IO')
} finally {
  await h.close()
}
