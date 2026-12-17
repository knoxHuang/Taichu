// Run against two already-built trees. Each sample owns its Core, profile and synthetic workspace.
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { _electron } from 'playwright-core'

const [before, after, rounds = '4'] = process.argv.slice(2)
assert(before && after && Number.isInteger(+rounds) && +rounds > 0)
const root = fs.mkdtempSync('/tmp/taichu-timing-')
console.log(root)
const samples = []
const pi = process.env.TAICHU_PI_DIR
const response = JSON.stringify({
  id: 'fixed',
  object: 'chat.completion.chunk',
  model: 'default_model',
  choices: [{ index: 0, delta: { role: 'assistant', content: '受控回复' }, finish_reason: 'stop' }],
})
let requests = 0
const model = createServer(async (req, res) => {
  let text = ''
  for await (const chunk of req) text += chunk
  const payload = JSON.parse(text)
  assert(!payload.tools?.length && text.includes('固定问题'))
  requests++
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  res.end('data: ' + response + '\n\ndata: [DONE]\n\n')
}).listen(0, '127.0.0.1')
await once(model, 'listening')

async function trial(dir, label, count, round) {
  const home = fs.mkdtempSync(join(root, 'case-'))
  process.env.HOME = home
  const env = {
    ...process.env,
    TAICHU_NODE: process.execPath,
    TAICHU_PI_DIR: pi || 'disabled',
    TAICHU_PI_PORT: String(model.address().port),
    TAICHU_PI_MODEL_ID: 'default_model',
    TAICHU_PI_MODEL_NAME: 'fixed',
  }
  for (const key of ['TAICHU_MCP_CONFIG', 'TAICHU_RELAY_TOKEN', 'TAICHU_REMOTE', 'NODE_OPTIONS'])
    delete env[key]
  const folder = join(home, 'workspace')
  fs.mkdirSync(folder)
  const file = join(folder, 'workspace.taichu.json')
  const turns = Array.from({ length: count }, (_, i) => ({
    id: 'q' + i,
    thread: 't' + i,
    text: '记录' + i,
    files: [],
    reply: '画'.repeat(2000),
  }))
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      workspaceId: 'timing',
      goal: { text: '' },
      revision: 0,
      history: [],
      turns,
    }),
  )
  const load = (name) => import(pathToFileURL(join(dir, 'dist/shared', name + '.js')).href)
  const { request } = await load('client')
  async function measure(name, fn) {
    const start = performance.now()
    const result = await fn()
    samples.push({ round, count, label, name, ms: performance.now() - start })
    return result
  }
  let child, app
  try {
    const { snapshot: s } = await measure('coreCold', async () => {
      child = spawn(process.execPath, [join(dir, 'dist/core/main.js'), folder], {
        cwd: dir,
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      await once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) })
      return request(folder, { op: 'open' })
    })
    assert.deepEqual(s.turns, turns)
    const { workspaceId, epoch, modelGeneration } = s
    assert.deepEqual(s.extensions, [])
    const saved = await measure('save', () =>
      request(folder, { op: 'save', workspaceId, base: 0, id: 'save', goal: { text: '稳定输入' } }),
    )
    assert.equal(saved.receipt.revision, 1)
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).goal.text, '稳定输入')
    const cli = async (name, command, ...args) => {
      const run = await measure(name, () =>
        promisify(execFile)(
          process.execPath,
          [join(dir, 'dist/cli.js'), command, folder, ...args],
          { env, cwd: dir, maxBuffer: 16 * 1024 * 1024 },
        ),
      )
      return JSON.parse(run.stdout)
    }
    assert.deepEqual(
      (await cli('cliTools', 'tools')).map((t) => t.name),
      ['workspace_status'],
    )
    const status = await cli('cliCall', 'call', 'workspace_status', '{}')
    assert.deepEqual(status.result, { revision: 1, artifacts: 0 })
    assert.deepEqual((await cli('cliOpen', 'open')).turns, turns)
    const page = await measure('desktopOpen', async () => {
      app = await _electron.launch({
        args: [
          join(dir, 'dist/desktop/main.js'),
          folder,
          '--user-data-dir=' + join(home, 'profile'),
        ],
        cwd: dir,
        env,
      })
      const page = await app.firstWindow()
      page.setDefaultTimeout(20000)
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setFocusable(false),
      )
      await page.locator('.online').waitFor()
      return page
    })
    assert.equal(await page.locator('.threadRow').count(), count)
    const field = page.locator('.composer textarea')
    await field.fill('草稿')
    await field.focus()
    for (let i = 0; i < 5; i++)
      await measure('typing', async () => {
        await page.keyboard.press('a')
        assert.equal(await field.inputValue(), '草稿' + 'a'.repeat(i + 1))
      })
    if (pi) {
      const prev = requests
      await field.fill('固定问题')
      await measure('chat', async () => {
        await field.press('Enter')
        await page.locator('article:not(.streaming) .answer').getByText('受控回复').waitFor()
      })
      assert.equal(requests, prev + 1)
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).turns.at(-1).reply, '受控回复')
    } else await field.fill('')
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(manifest.artifacts, undefined)
    assert.deepEqual(manifest.turns.slice(0, count), turns)
    console.log({ label, count, round, epoch, modelGeneration })
  } finally {
    try {
      await app?.close()
    } finally {
      if (child && child.exitCode === null && !child.signalCode) {
        const done = once(child, 'exit')
        child.kill()
        await done
      }
      fs.writeFileSync(join(root, 'samples.json'), JSON.stringify(samples, null, 2))
    }
  }
}
try {
  for (let r = 0; r < Number(rounds); r++) {
    for (const n of [0, 1200]) {
      const pair = [
        ['base', before],
        ['candidate', after],
      ]
      for (const [label, dir] of r % 2 ? pair.reverse() : pair)
        await trial(resolve(dir), label, n, r)
    }
  }
  for (const n of [0, 1200])
    for (const name of new Set(samples.map((s) => s.name))) {
      const stats = (label) => {
        const times = samples
          .filter((s) => s.count === n && s.name === name && s.label === label)
          .map((s) => s.ms)
          .sort((a, b) => a - b)
        return {
          n: times.length,
          median:
            (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
          p95: times[Math.ceil(times.length * 0.95) - 1],
        }
      }
      const a = stats('base'),
        b = stats('candidate')
      console.log(JSON.stringify({ n, name, base: a, candidate: b, speedup: a.median / b.median }))
    }
} finally {
  model.closeAllConnections()
  model.close()
}
