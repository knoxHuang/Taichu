// E3 diagnostic: retain the intermediate clips of the compiled renderer in a private directory.
import { join, resolve } from 'node:path'
import { ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { compose } from '../../dist/core/packs/videopack/render.js'
import { control } from './control.mjs'
const target = resolve(process.argv[2])
const dir = fs.mkdtempSync('/tmp/tcv-segments-')
console.log(dir)
const launch = ChildProcess.prototype.spawn
ChildProcess.prototype.spawn = function (options) {
  const value = launch.call(this, options)
  if (options.file.endsWith('/ffmpeg')) {
    fs.appendFileSync(join(dir, 'calls.jsonl'), JSON.stringify(options.args) + '\n')
    this.stderr.on('data', (chunk) => process.stderr.write(chunk))
  }
  return value
}
await control(target, async ({ read }) => {
  const state = await read()
  const p = state.project
  const io = {
    dir,
    signal: new AbortController().signal,
    progress: () => {},
    source: async (id) =>
      join(
        target,
        '.taichu-studios/videopack/media',
        id + '.' + state.assets.find((a) => a.id === id).ext,
      ),
    put: async (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  }
  const result = await compose(io, state, p, p.episodes[0], {
    draft: true,
    burn: !process.argv.includes('--clean'),
    review: true,
    fit: 'cover',
  })
  console.log(result)
})
