// Copy this check into the assembled team's project. Only the SDK and the team's own code.
import { testHost } from 'taichu/testing'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import fs from 'node:fs'

const host = await testHost()
try {
  const [p] = (await host.cli('open')).studios
  const { id } = p
  const video = id === 'videopack'
  const { project, shot } = video ? await import('./dist/shared/video.js') : {}
  const initial = video ? project('独立工程') : { title: '双弹板', West: 480, East: 360 }
  if (video) initial.episodes[0].shots.push({ ...shot(1), locked: true }, shot(2))
  await host.call(id, 'save', initial, '--revision', '0', '--id', 'one')
  assert((await host.call(id, 'save', initial, '--revision', '0', '--id', 'one')).replayed)
  await assert.rejects(host.call(id, 'save', initial, '--revision', '0', '--id', 'two'), /CONFLICT/)
  const result = await host.cli(
    'call',
    video ? 'video_summary' : 'gamepack_pad',
    video ? '{}' : '{"side":"West"}',
  )
  assert.equal(video ? result.result.result.count : result.result.speed, video ? 2 : 480)
  if (video) {
    const bad = structuredClone(initial)
    bad.episodes[0].shots[0].title = '锁定后修改'
    await assert.rejects(host.call(id, 'save', bad), /锁定/)
    await host.call(id, 'save', { ...initial, name: '第二稿' })
    await host.call(id, 'undo')
    assert.equal((await host.read(id)).project.name, '独立工程')
    await host.call(id, 'redo')
    assert.equal((await host.read(id)).project.name, '第二稿')
  } else {
    const files = [
      ['snapshotPads', { format: 1, scene: initial }],
      ['reportPads', { format: 1, unit: 'px', peak: { West: 116, East: 64.53 } }],
    ]
    for (const [method, expected] of files) {
      const job = await host.job(id, (await host.call(id, method)).job)
      assert.equal(job.phase, 'ready', job.detail)
      const file = join(host.home, method + '.json')
      const args = ['--file', file, '--id', 'export-' + method, '--revision', '1']
      const ref = { id: job.media }
      assert.equal((await host.call(id, 'deliver', ref, ...args)).media, ref.id)
      assert((await host.call(id, 'checkDelivery', ref, ...args)).replayed)
      await assert.rejects(host.call(id, 'deliver', ref, '--file', file), /EXISTS/)
      assert.deepEqual(JSON.parse(fs.readFileSync(file)), expected)
      assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), ref.id)
      fs.chmodSync(file, 0o600)
      fs.writeFileSync(file, 'x'.repeat(fs.statSync(file).size))
      await assert.rejects(host.call(id, 'checkDelivery', ref, ...args), /内容不符/)
    }
  }
  console.log(id, 'independent contract OK')
} finally {
  await host.close()
}
