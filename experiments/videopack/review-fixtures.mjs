// Deliberately staged counterfactuals, never imported into the story project.
import { perform } from '../../src/core/packs/videopack/performance.ts'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const root = mkdtempSync('/tmp/eye-')
console.log(root)
const cases = {
  full: '蓝',
  none: '无',
  wrong: '红',
  brief: '蓝',
  hidden: '未知',
  changed: '无',
}
writeFileSync(join(root, 'truth.json'), JSON.stringify(cases))
for (const key of Object.keys(cases)) {
  const ff = spawn(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'rawvideo',
      '-s',
      '1280x720',
      '-pix_fmt',
      'rgba',
      '-r',
      '25',
      '-i',
      '-',
      '-vf',
      'scale=640:360',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-crf',
      '15',
      join(root, key + '.mp4'),
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const done = once(ff, 'close')
  for (let i = 0; i < 51; i++) {
    const red = {
      name: '甲',
      hair: 'short',
      coat: 'red',
      prop: 'none',
      gesture: key === 'wrong' ? 'wave' : 'look',
    }
    const blue = {
      name: '乙',
      hair: 'long',
      coat: key === 'changed' && i >= 25 ? 'green' : 'blue',
      prop: 'none',
      gesture:
        key === 'full' || key === 'hidden' || (key === 'brief' && i >= 8 && i < 19)
          ? 'wave'
          : 'look',
    }
    const c = perform(
      { aspect: '16:9' },
      { actors: [red, blue], place: 'meadow', light: 'morning', boat: false },
      i,
      51,
      418,
    )
    assert.equal(c.width, 1280)
    if (key === 'hidden') {
      const g = c.getContext('2d')
      g.fillStyle = '#444'
      g.fillRect(640, 0, 640, 720)
    }
    if (!ff.stdin.write(c.data())) await once(ff.stdin, 'drain')
  }
  ff.stdin.end()
  assert.equal((await done)[0], 0)
}
