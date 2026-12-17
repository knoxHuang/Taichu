// Actual production adapter. Capture new candidates; the current cut must remain unchanged.
import { control } from './control.mjs'
import { join, resolve } from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const [
  directory,
  results,
  numbers = '2',
  width = '288',
  length = '49',
  steps = '20',
  seed = '2807',
  reference = 'shot',
] = process.argv.slice(2)
const root = resolve(results)
fs.mkdirSync(root, { recursive: true })
await control(directory, async ({ read, call, task }) => {
  const input = await read()
  const e = input.project.episodes[0]
  for (const number of numbers.split(',').map(Number)) {
    const shot = e.shots[number - 1]
    console.log(number, shot.title, new Date().toISOString())
    const job = await task('generate', {
      episode: e.id,
      shot: shot.id,
      reference,
      width: +width,
      steps: +steps,
      seed: +seed,
      ...(+length ? { length: +length } : {}),
    })
    const path = join(root, number + '-' + reference + '-' + job.id)
    fs.writeFileSync(path + '.json', JSON.stringify(job, null, 2), { flag: 'wx' })
    await call('deliver', { id: job.media }, path + '.mp4')
    assert.equal(
      createHash('sha256')
        .update(fs.readFileSync(path + '.mp4'))
        .digest('hex'),
      job.media,
    )
    assert.deepEqual((await read()).project, input.project)
    console.log('verified', path + '.mp4', job.ended - job.started, job.cost)
  }
})
