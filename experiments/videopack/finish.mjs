// Render a review copy or a full episode. Compare against a second export with no burned subtitles.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { control } from './control.mjs'
const [dir, out, base, kind = 'final'] = process.argv.slice(2)
const dest = resolve(out)
fs.mkdirSync(dest, { recursive: true })
const draft = kind === 'rough'
assert(base && !/[\\/]/.test(base))
await control(dir, async ({ read, task, call }) => {
  const initial = await read()
  const e = initial.project.episodes[0]
  const paths = []
  const copy = async (id, name) => {
    const path = join(dest, base + name)
    await call('deliver', { id }, path)
    paths.push(path)
  }
  for (const burn of [false, true]) {
    const job = await task('render', {
      episode: e.id,
      draft,
      burn,
      fit: 'cover',
      review: kind === 'reviewed',
    })
    console.log(
      JSON.stringify({
        id: job.id,
        base: job.base,
        elapsed: job.ended - job.started,
        media: job.media,
        sidecar: job.sidecar,
        result: job.output,
      }),
    )
    await copy(job.media, burn ? '.mp4' : '-无字.mp4')
    if (burn && job.sidecar) await copy(job.sidecar, '.srt')
    assert.deepEqual((await read()).project, initial.project)
  }
  console.log(JSON.stringify(paths))
})
