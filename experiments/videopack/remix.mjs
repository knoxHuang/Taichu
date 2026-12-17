// Compare remixes of the same revision against a cold render on a second isolated copy.
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/taichu-remix-')
console.log(root)
const decode = (file, track) =>
  execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-map', '0:' + track, '-f', 'hash', '-hash', 'sha256', '-'],
    { encoding: 'utf8' },
  ).trim()
const stats = {}
for (const pass of ['cold', 'reuse']) {
  const dir = join(root, pass)
  cpSync(resolve(process.argv[2]), dir, {
    recursive: true,
    filter: (p) => !p.endsWith('.taichu.lock'),
  })
  await control(dir, async ({ read, call, task }) => {
    const doc = (await read()).project
    const ep = doc.episodes[0]
    const film = async (name) => {
      const result = await task('render', {
        episode: ep.id,
        draft: false,
        burn: true,
        fit: 'cover',
        review: true,
      })
      const file = join(root, name + '.mp4')
      await call('deliver', { id: result.media }, file)
      const report = {
        elapsed: result.ended - result.started,
        sha: result.media,
        reuse: result.output.reusedVideo,
        picture: decode(file, 'v'),
        sound: decode(file, 'a'),
      }
      console.log(name, report)
      stats[name] = report
    }
    if (pass === 'reuse') await film('original')
    ep.sounds.find((s) => s.role === 'music').gain = 22
    await call('save', doc)
    await film(pass)
    if (pass === 'reuse') {
      ep.shots.at(-1).caption = '再见。'
      await call('save', doc)
      await film('invalidate')
    }
  })
}
assert.equal(stats.reuse.reuse, stats.original.sha)
assert.equal(stats.reuse.picture, stats.original.picture)
assert.notEqual(stats.original.sound, stats.reuse.sound)
assert.equal(stats.cold.sound, stats.reuse.sound)
assert.equal(stats.cold.sha, stats.reuse.sha)
assert.equal(stats.cold.picture, stats.reuse.picture)
assert.equal(stats.invalidate.reuse, undefined)
assert.notEqual(stats.invalidate.picture, stats.reuse.picture)
console.log('PASS', stats.cold.elapsed, stats.reuse.elapsed)
