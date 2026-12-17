// Run from the SDK-built GamePack directory. Only fault this driver's own Core children.
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { Socket } from 'node:net'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'

if (import.meta.main) {
  const home = fs.mkdtempSync('/tmp/taichu-recovery-')
  console.log(home)
  const env = { HOME: home, PATH: process.env.PATH, TAICHU_PI_DIR: 'disabled' }
  const dir = join(home, 'work')
  const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  function call(method, args, ...flags) {
    return JSON.parse(
      execFileSync(
        process.execPath,
        ['dist/cli.js', 'studio', dir, 'gamepack', JSON.stringify({ method, args }), ...flags],
        { env, stdio: 'pipe', timeout: 7000 },
      ),
    )
  }
  async function withCore(crash, exercise) {
    const child = spawn(
      process.execPath,
      [
        '--import',
        import.meta.filename,
        'dist/core/main.js',
        dir,
        ...(fs.existsSync(dir) ? [] : ['--init']),
      ],
      { env: { ...env, STUDIO_CRASH: crash }, stdio: ['ignore', 'pipe', 'inherit'] },
    )
    const done = once(child, 'exit', { signal: AbortSignal.timeout(15000) })
    try {
      await once(child.stdout, 'data', { signal: AbortSignal.timeout(7000) })
      await exercise()
      if (crash) assert.equal((await done)[1], 'SIGKILL')
    } finally {
      child.kill()
      await done
    }
  }
  const scene = { title: '双弹板', West: 480, East: 360 }
  await withCore('asset', () => {
    call('save', scene)
    call('snapshotPads', {}, '--revision', '1', '--id', 'initial')
  })
  let ref
  await withCore('', () => {
    const s = call('state')
    assert.equal(s.jobs.length, 1)
    assert.equal(s.jobs[0].phase, 'failed')
    assert.equal(s.assets.length, 0)
    assert.deepEqual(s.project, scene)
    assert(call('snapshotPads', {}, '--revision', '1', '--id', 'initial').replayed)
    assert.equal(call('state').jobs.length, 1)
    call('snapshotPads')
    const next = call('state')
    assert.equal(next.assets.length, 1)
    ref = { id: next.assets[0].id }
  })
  for (const point of ['beforeReceipt', 'afterReceipt']) {
    const file = join(home, point + '.json')
    const flags = ['--file', file, '--revision', '1', '--id', point]
    await withCore(point, () => assert.throws(() => call('deliver', ref, ...flags)))
    const ino = fs.statSync(file).ino
    await withCore('', () => {
      const receipt = call('checkDelivery', ref, ...flags)
      if (point === 'beforeReceipt') assert(receipt.missing)
      else assert(receipt.replayed && receipt.media === ref.id)
      assert.equal(hash(file), ref.id)
      assert.equal(fs.statSync(file).ino, ino)
      assert.deepEqual(JSON.parse(fs.readFileSync(file)), { format: 1, scene })
    })
  }
  console.log('interrupted staging and both delivery boundaries OK')
} else if (process.env.STUDIO_CRASH) {
  const crash = () => process.kill(process.pid, 'SIGKILL')
  const unlink = fs.unlinkSync,
    remove = fs.rmSync,
    end = Socket.prototype.end
  fs.unlinkSync = function (path) {
    unlink(path)
    if (process.env.STUDIO_CRASH === 'asset' && String(path).includes('/commit-')) crash()
  }
  fs.rmSync = function (path, opts) {
    remove(path, opts)
    if (process.env.STUDIO_CRASH === 'beforeReceipt' && String(path).includes('/.taichu-export-'))
      crash()
  }
  Socket.prototype.end = function (data, ...rest) {
    if (
      process.env.STUDIO_CRASH === 'afterReceipt' &&
      typeof data === 'string' &&
      data.startsWith('{') &&
      JSON.parse(data).studio?.media
    )
      crash()
    return end.call(this, data, ...rest)
  }
}
