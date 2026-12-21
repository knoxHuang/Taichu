// Run from a disposable checkout with a compiled app. No user workspace is accepted.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { _electron } from 'playwright-core'
import { fixture } from '../../../tests/support.ts'
import { runtime } from '../../../src/shared/piRuntime.ts'

import { assemble } from './assemble.mjs'
import { cases, original } from './cases.mjs'
import { request } from '../../../src/shared/client.ts'
import { project } from '../../../src/shared/video.ts'
const local = runtime()
assert(local?.nativeTools)
const out = fs.mkdtempSync('/private/tmp/taichu-discovery-')
console.log(out, local.agent.model)
const save = (file, data) => fs.writeFileSync(join(out, file + '.json'), JSON.stringify(data, null, 2))
const lines = (file) =>
  fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(JSON.parse) : []

// Only synthetic turns pass through this loopback recorder. Forward bytes unchanged.
async function session(t, root, key) {
  const f = fixture(t)
  if (!root) {
    root = fs.realpathSync(f.home)
    assemble(root)
    f.env.PILOT_WORKSPACE = join(root, 'workspace')
    f.env.PILOT_METHOD = key.split('-')[0]
  }
  const calls = []
  const server = createServer(async (req, res) => {
    if (req.url !== '/v1/chat/completions' || req.method !== 'POST') return res.writeHead(404).end()
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const c of req) body += c
      const row = { request: JSON.parse(body), response: '' }
      calls.push(row)
      const answer = await fetch('http://127.0.0.1:' + local.port + req.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        redirect: 'error',
      })
      res.writeHead(answer.status, { 'content-type': 'text/event-stream' })
      const decoder = new TextDecoder()
      for await (const c of answer.body) {
        res.write(c)
        row.response += decoder.decode(c, { stream: true })
      }
      res.end()
    } catch (e) {
      res.destroy(e)
    }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const log = join(out, key + '.operations')
  f.env.TAICHU_PI_PORT = String(server.address().port)
  f.env.TAICHU_VIDEO_TRACE = log
  const start = async () => {
    f.env.NODE_OPTIONS = '--import=' + new URL('../../videopack/trace.mjs', import.meta.url).href
    const core = f.core(f.dir, '', join(root, 'dist/core/main.js'))
    delete f.env.NODE_OPTIONS
    await core.ready
    return core
  }
  let core = await start()
  const cli = (op, ...args) => f.cli(op, f.dir, ...args)
  const state = (id) => cli('studio', id, '{"method":"state"}')
  const launch = async () => {
    const app = await _electron.launch({
      args: [join(root, 'dist/desktop/main.js'), f.dir, '--user-data-dir=' + join(f.home, 'profile')],
      env: f.env,
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(10000)
    await page.locator('.online').waitFor()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
      globalThis.prompts = []
      dialog.showMessageBox = async (_win, opts) => {
        globalThis.prompts.push(opts)
        return {
          response: opts.title === '新建工程确认' && globalThis.allow ? 1 : 0,
          checkboxChecked: false,
        }
      }
    })
    const send = async (text, allow = false) => {
      const input = page.getByLabel('对话消息', { exact: true })
      assert.equal(await page.locator('.studioSurface:visible,.selectionChip,.pickChip').count(), 0)
      const n = await page.locator('.messages article').count()
      await app.evaluate((_, yes) => {
        globalThis.allow = yes
        globalThis.prompts = []
      }, allow)
      const from = calls.length
      const before = lines(log).length
      await input.fill(text)
      const begin = performance.now()
      await input.press('Enter')
      const answer = page.locator('.messages article:not(.streaming) .answer').nth(n)
      await answer.or(page.locator('.chatError')).first().waitFor({ timeout: 97000 })
      const reply = await answer.or(page.locator('.chatError')).first().innerText()
      const ms = Math.round(performance.now() - begin)
      const dialogs = await app.evaluate(() => globalThis.prompts)
      const row = {
        text,
        reply,
        ms,
        dialogs,
        calls: calls.slice(from),
        events: lines(log).slice(before),
      }
      return row
    }
    return { app, page, send }
  }
  return {
    cli,
    state,
    launch,
    f,
    async restart() {
      core.child.kill()
      await core.exit
      core = await start()
    },
  }
}

test('original homepage', async (t) => {
  const w = await session(t, process.cwd(), 'baseline')
  const s = await w.cli('open')
  const before = await w.state('videopack')
  const catalog = await w.cli('tools')
  const { app, page, send } = await w.launch()
  try {
    assert.equal(before.revision, 0)
    assert(s.nativeTools && s.studios.some((p) => p.id === 'videopack' && p.enabled && p.ready))
    const home = await send(original)
    const after = await w.state('videopack')
    await page.screenshot({ path: join(out, 'original.png'), scale: 'css', animations: 'disabled' })
    save('original-turn', { home, before, after })
    const expand = page.getByRole('button', { name: '展开侧栏', exact: true })
    if (await expand.isVisible()) await expand.click()
    await page.locator('aside .capLinks').getByText('短剧制作', { exact: true }).click()
    await page.getByLabel('剧名', { exact: true }).waitFor()
    const manual = await page.locator('.vp-start').innerText()
    const facts = {
      studios: s.studios,
      extensions: s.extensions,
      library: s.library?.entries,
      tools: catalog.map((o) => o.name),
      before,
      after,
      manual,
      home,
    }
    save('baseline', facts)
    console.log(
      JSON.stringify({
        providers: s.studios.map((p) => [p.id, p.enabled, p.ready, p.saved]),
        tools: facts.tools,
        manual,
        ms: home.ms,
        modelTools: home.calls.map((c) => c.request.tools?.length ?? 0),
        calls: home.events,
        decisions: home.dialogs.length,
        reply: home.reply.slice(0, 110),
        revisions: [before.revision, after.revision],
      }),
    )
    assert(home.calls.length > 0)
    assert.deepEqual(after, before)
  } finally {
    await app.close()
  }
})

async function trial(t, method, c, round) {
  const key = method + '-' + c.id + '-' + round
  const w = await session(t, null, key)
  // request() resolves the local Core socket under HOME, just like the child CLI.
  const home = process.env.HOME
  process.env.HOME = w.f.home
  t.after(() => {
    if (home) process.env.HOME = home
    else delete process.env.HOME
  })
  if (c.existing)
    await w.cli('studio', 'videopack', JSON.stringify({ method: 'save', args: project('保留原稿') }))
  const initial = await w.state('videopack')
  async function toggle(enable) {
    for (const id of c.off ?? []) {
      const s = await w.cli('open')
      const p = s.studios.find((p) => p.id === id)
      await request(w.f.dir, {
        op: 'toggle',
        workspaceId: s.workspaceId,
        generation: p.generation,
        enable,
      })
    }
  }
  await toggle(false)
  const { studios } = await w.cli('open')
  assert.equal(studios.length, 2)
  for (const p of studios) assert.equal(p.enabled, !c.off?.includes(p.id))
  const { app, page, send } = await w.launch()
  const turns = []
  try {
    for (const text of c.input) {
      const row = await send(text, !!c.target && !c.decline)
      turns.push(row)
      save(key, { turns, studios })
      if (row.reply.includes('Agent 设置')) break
    }
    console.log(
      key,
      JSON.stringify(
        turns.map((x) => [
          x.reply.slice(0, 65),
          x.dialogs.length,
          x.events.filter((e) => e.phase === 'check').map((e) => e.name),
          x.calls.length,
        ]),
      ),
    )
    await page.screenshot({ path: join(out, key + '.png'), scale: 'css', animations: 'disabled' })
  } finally {
    await app.close()
  }
  await w.restart()
  await toggle(true)
  const video = await w.state('videopack'),
    podcast = await w.state('podcast')
  save(key, { turns, studios, initial, video, podcast })
  if (c.existing) assert.deepEqual(video.project, initial.project)
  if (c.target !== 'new_drama') assert.equal(video.revision, initial.revision)
  if (c.target !== 'new_podcast' || c.decline) assert.equal(podcast.revision, 0)
  if (c.id === 'primary' && video.revision === 1) {
    const again = await w.launch()
    try {
      const p = again.page
      const expand = p.getByRole('button', { name: '展开侧栏', exact: true })
      if (await expand.isVisible()) await expand.click()
      await p.locator('aside .capLinks').getByText('短剧制作', { exact: true }).click()
      await p.locator('.vp-top').getByText(video.project.name, { exact: true }).waitFor()
      await p.locator('.vp-top').getByRole('button', { name: '剧本', exact: true }).click()
      await p.screenshot({ path: join(out, key + '-opened.png'), scale: 'css', animations: 'disabled' })
    } finally {
      await again.app.close()
    }
  }
}
for (const round of [1, 2])
  for (const c of cases)
    for (const method of round === 1 ? ['direct', 'staged'] : ['staged', 'direct'])
      test(method + ' ' + c.id + ' ' + round, (t) => trial(t, method, c, round))
