// Drive the public client against a disposable compiled Core, never the user's existing session.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import fs from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { request } from '../../dist/shared/client.js'
import { selection, studioCall, studioRead } from '../../dist/shared/studioClient.js'

export async function control(directory, fn) {
  const dir = resolve(directory)
  const home = fs.mkdtempSync('/tmp/tc-studio-')
  const old = process.env.HOME
  process.env.HOME = home
  fs.mkdirSync(dir, { recursive: true })
  const child = spawn(
    process.execPath,
    [
      ...(process.env.TAICHU_VIDEO_TRACE ? ['--import', './experiments/videopack/trace.mjs'] : []),
      'dist/core/main.js',
      dir,
      ...(fs.existsSync(join(dir, 'workspace.taichu.json')) ? [] : ['--init']),
    ],
    { env: { ...process.env, HOME: home }, stdio: ['ignore', 'pipe', 'inherit'] },
  )
  const exit = once(child, 'exit')
  try {
    await once(child.stdout, 'data', { signal: AbortSignal.timeout(8000) })
    const { snapshot: s } = await request(dir, { op: 'open' })
    const scope = selection(s, 'videopack')
    const read = () => studioRead(dir, scope)
    const call = async (method, args, file, id = randomUUID(), base) => {
      const response = await studioCall(
        s,
        { ...scope, base: base ?? (await read()).revision },
        { method, args, command: id },
        file,
      )
      if (response.error) throw Error(response.error)
      return response
    }
    const waitJob = async (job) => {
      const last = Date.now() + 6 * 3600 * 1000
      let step = -1
      while (Date.now() < last) {
        const r = (await read()).jobs.find((t) => t.id === job)
        assert(r)
        if (r.progress !== step) {
          console.log(r.method, job, r.phase, r.progress, r.detail ?? '')
          step = r.progress
        }
        if (r.phase === 'ready') return r
        if (['failed', 'cancelled', 'unknown'].includes(r.phase)) throw Error(r.detail)
        await wait(r.provider === 'Wan' ? 2500 : 150)
      }
      throw Error('Job timed out')
    }
    const task = async (...args) => waitJob((await call(...args)).job)
    return await fn({ dir, s, scope, read, call, task, waitJob })
  } finally {
    child.kill()
    await exit
    process.env.HOME = old
  }
}
