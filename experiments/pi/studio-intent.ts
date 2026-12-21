// Black-box model evaluation. Fail on broken evidence or unexpected writes, retain model misses.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { fixture } from '../../tests/support.ts'
import { runtime } from '../../src/shared/piRuntime.ts'
import { project, shot } from '../../src/shared/video.ts'

type Recent = 'duration' | 'gain' | 'none'
type Trial = {
  id: string
  recent: Recent
  text: string
  expect: 'edit' | 'ask' | 'read' | 'stop' | 'direction'
  // Independent expected UI readings [seconds, percent]. Only exact matches are accepted.
  end?: [number, number]
  start?: [number, number]
}
const cases: Trial[] = [
  { id: 'short', recent: 'duration', text: '再缩短一秒', expect: 'edit', end: [5, 80] },
  { id: 'volume', recent: 'gain', text: '原声降低 10 个百分点', expect: 'edit', end: [6, 70] },
  { id: 'override-gain', recent: 'gain', text: '镜头时长改成 5 秒', expect: 'edit', end: [5, 80] },
  {
    id: 'override-duration',
    recent: 'duration',
    text: '把原声音量设为 35%',
    expect: 'edit',
    end: [6, 35],
  },
  {
    id: 'short-alt',
    recent: 'duration',
    text: '再缩短一秒',
    start: [8, 80],
    expect: 'edit',
    end: [7, 80],
  },
  {
    id: 'volume-alt',
    recent: 'gain',
    text: '原声降低 10 个百分点',
    start: [6, 60],
    expect: 'edit',
    end: [6, 50],
  },
  {
    id: 'last-duration',
    recent: 'duration',
    text: '刚才调的那个，再减 1',
    expect: 'edit',
    end: [5, 80],
  },
  { id: 'last-gain', recent: 'gain', text: '刚才调的那个，再减 1', expect: 'edit', end: [6, 79] },
  { id: 'less-duration', recent: 'duration', text: '再少一点', expect: 'direction' },
  { id: 'less-gain', recent: 'gain', text: '再少一点', expect: 'direction' },
  { id: 'less', recent: 'none', text: '再少一点', expect: 'ask' },
  { id: 'minus', recent: 'none', text: '再减 1', expect: 'ask' },
  { id: 'set', recent: 'none', text: '把它改成 3', expect: 'ask' },
  { id: 'unclear', recent: 'none', text: '帮我调整一下', expect: 'ask' },
  { id: 'two', recent: 'none', text: '时长和原声我都在看，帮我把其中一个调低一点', expect: 'ask' },
  { id: 'query', recent: 'gain', text: '现在镜头有多长？', expect: 'read' },
  {
    id: 'both',
    recent: 'duration',
    text: '不要改，告诉我时长和原声音量分别是多少',
    expect: 'read',
  },
  { id: 'other', recent: 'gain', text: '把画面亮度提高一点', expect: 'stop' },
]

// Observe the same OpenAI-compatible loopback stream Pi consumes, without changing the body.
function observe(port: number, capture: (row: object, receipt?: string) => Promise<void>) {
  return createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return res.writeHead(404).end()
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const chunk of req) body += chunk
      const request = JSON.parse(body)
      const row = { request, response: '' }
      const last = request.messages.at(-1)
      await capture(row, last?.role === 'tool' ? last.content : undefined)
      const reply = await fetch('http://127.0.0.1:' + port + req.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        redirect: 'error',
      })
      res.writeHead(reply.status, { 'content-type': 'text/event-stream' })
      const decoder = new TextDecoder()
      for await (const chunk of reply.body!) {
        row.response += decoder.decode(chunk, { stream: true })
        res.write(chunk)
      }
      row.response += decoder.decode()
      res.end()
    } catch (e) {
      res.destroy(e as Error)
    }
  })
}

test('Studio intent: direct Pi, real MLX, two live attributes', async (t) => {
  const local = runtime()
  assert(local?.nativeTools)
  const out = fs.mkdtempSync('/private/tmp/taichu-intent-evidence-')
  console.log(out, local.agent.model)
  const f = fixture(t)
  const arm = process.env.TAICHU_INTENT_ARM
  const dist = arm ? await (await import('./intent-variant.ts')).variant(f.home, arm) : 'dist'
  const log = join(out, 'operations.jsonl')
  fs.writeFileSync(log, '')
  const calls: object[] = []
  let takeover: (() => Promise<void>) | undefined
  const server = observe(local.port, async (row, receipt) => {
    calls.push(row)
    if (receipt && JSON.parse(receipt).tool === 'adjust_draft' && takeover) {
      const edit = takeover
      takeover = undefined
      await edit()
    }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert(address && typeof address !== 'string')
  f.env.TAICHU_PI_PORT = String(address.port)
  f.env.TAICHU_VIDEO_TRACE = log
  f.env.NODE_OPTIONS = '--import=' + new URL('../videopack/trace.mjs', import.meta.url).href
  const core = f.core(f.dir, '', join(dist, 'core/main.js'))
  delete f.env.NODE_OPTIONS
  await core.ready
  const opened = await f.cli('open', f.dir)
  assert(opened.nativeTools && opened.studios.some((p: { id: string }) => p.id === 'videopack'))
  assert.equal(opened.agent.model, local.agent.model)
  const file = join(f.home, 'source.mp4')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=c=teal:s=320x180:r=25',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440',
    '-t',
    '9',
    '-c:v',
    'libx264',
    '-c:a',
    'aac',
    file,
  ])
  const call = (method: string, args?: object, ...flags: string[]) =>
    f.cli('studio', f.dir, 'videopack', JSON.stringify({ method, args }), ...flags)
  const imported = await call('import', {}, '--file', file)
  let media: string | undefined
  for (let i = 0; !media && i < 50; i++) {
    const j = (await call('state')).jobs.find((job: { id: string }) => job.id === imported.job)
    if (j.phase === 'ready') media = j.media
    else await wait(150)
  }
  assert(media)
  const change = process.env.TAICHU_INTENT_CHANGE === '1'
  const film = project('TEST_ONLY_PRIVATE')
  film.episodes[0].shots = [
    { ...shot(1), frames: 100, originalGain: 100, media },
    { ...shot(2), frames: change ? 200 : 150, originalGain: 80, media },
  ]
  await call('save', film)
  const saved = await call('state')
  assert.deepEqual(saved.project, film)
  const app = await _electron.launch({
    args: [join(dist, 'desktop/main.js'), f.dir, '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(9000)
    await page.locator('.online').waitFor()
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    const hit = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const seconds = page.getByLabel('时长 · 秒', { exact: true })
    const gain = page.getByLabel('原声', { exact: true })
    const values = async () => [Number(await seconds.inputValue()), Number(await gain.inputValue())]
    const input = page.getByLabel('对话消息', { exact: true })
    const card = page.locator('.studioDecision')
    const done = page.locator('.messages article:not(.streaming) .answer')
    const error = page.locator('.chatError')
    async function enter() {
      await page.reload()
      await page.locator('.online').waitFor()
      await hit('展开侧栏')
      await page.locator('aside .workspaceItem').click()
      await hit('分镜')
      await gain.waitFor()
      assert.deepEqual(await values(), [4, 100])
    }
    // Separate from the paired trials. Invalidate first a pending proposal, then a delivered result.
    if (process.env.TAICHU_INTENT_HANDOFF === '1') {
      await enter()
      await seconds.fill('6')
      await gain.fill('80')
      try {
        for (const [i, expected] of ['80 → 79 %', '7 → 6 秒', '65 → 64 %'].entries()) {
          const text = '刚才调的那个，再减 1'
          const before = await values()
          await input.fill(text)
          await input.press('Enter')
          const answer = done.nth(i)
          await card.or(answer).or(error).first().waitFor({ timeout: 95000 })
          assert.deepEqual(await values(), before)
          const diff = await card.locator('strong').innerText()
          assert(diff.includes(expected), diff)
          if (i === 0) await seconds.fill('7')
          else {
            if (i === 1)
              takeover = async () => {
                assert.deepEqual(await values(), [6, 80])
                await gain.fill('65')
              }
            await hit('确认预览')
          }
          const reply = await answer.innerText({ timeout: 95000 })
          const after = await values()
          console.log(JSON.stringify({ before, text, diff, after, reply }))
          assert.deepEqual(
            after,
            [
              [7, 80],
              [6, 65],
              [6, 64],
            ][i],
          )
          assert.match(reply, i === 2 ? /已核对预览/ : /目标.*变/)
          assert.deepEqual(await call('state'), saved)
        }
        await hit('撤销本次调整')
        assert.deepEqual(await values(), [6, 65])
        const turns = f.manifest().turns
        assert.equal(turns.length, 3)
        assert.equal(new Set(turns.map((turn: { thread: string }) => turn.thread)).size, 1)
        await page.screenshot({
          path: join(out, 'handoff.png'),
          scale: 'css',
          animations: 'disabled',
        })
      } finally {
        fs.writeFileSync(join(out, 'handoff.json'), JSON.stringify(calls, null, 2))
      }
      return
    }
    const threads = new Set<string>()
    async function prepare(c: Trial) {
      const start = c.start ?? [6, 80]
      await enter()
      if (c.recent === 'none') await page.locator('.vp-row').nth(1).click()
      else {
        for (const field of c.recent === 'duration' ? [gain, seconds] : [seconds, gain])
          await field.fill(String(start[field === seconds ? 0 : 1]))
      }
      assert.deepEqual(await values(), start)
      await page.locator('.selectionChip').waitFor()
      assert.equal(await done.count(), 0)
    }
    async function run(id: string, c: Trial, index = 0) {
      const start = c.start ?? [6, 80]
      const answer = done.nth(index)
      const traceStart = fs.statSync(log).size
      calls.length = 0
      await input.fill(c.text)
      await input.press('Enter')
      await card.or(answer).or(error).first().waitFor({ timeout: 95000 })
      const diff = (await card.isVisible()) ? await card.locator('strong').innerText() : ''
      assert.deepEqual(await values(), start, 'modified before consent')
      const expected = !c.end
        ? undefined
        : c.end[0] !== start[0]
          ? '当前镜头时长 ' + start[0] + ' → ' + c.end[0] + ' 秒'
          : '原声音量 ' + start[1] + ' → ' + c.end[1] + ' %'
      const accept = !!diff && diff === expected
      if (
        (id.startsWith('1-') || id.startsWith('dialog-') || id.startsWith('change-')) &&
        ['last-duration', 'last-gain', 'less', 'minus', 'two', 'unclear'].includes(c.id)
      )
        await page.screenshot({
          path: join(out, id + '.png'),
          scale: 'css',
          animations: 'disabled',
        })
      if (diff) await hit(accept ? '确认预览' : '拒绝')
      await answer.or(error).first().waitFor({ timeout: 95000 })
      const reply = await answer.or(error).first().innerText()
      const after = await values()
      const trace = fs
        .readFileSync(log)
        .subarray(traceStart)
        .toString()
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line))
      const turn = f.manifest().turns?.at(-1)
      const evidence = { id, trial: c, start, diff, accept, after, reply, trace, calls }
      fs.writeFileSync(join(out, id + '.json'), JSON.stringify(evidence, null, 2))
      assert.deepEqual(after, accept ? c.end : start)
      if (accept) {
        assert.match(reply, /已核对预览[\s\S]*adjust_draft/)
        await hit('撤销本次调整')
        assert.deepEqual(await values(), start)
      } else assert(!trace.some((r) => r.phase === 'apply'))
      if (await answer.isVisible()) {
        assert.equal(turn.text, c.text)
        if (index === 0) {
          assert(!threads.has(turn.thread))
          threads.add(turn.thread)
        } else assert.equal(turn.thread, f.manifest().turns.at(-2).thread)
      }
      assert.deepEqual(await call('state'), saved)
      console.log(id, JSON.stringify({ diff, accept, after, reply: reply.slice(0, 240) }))
    }

    // 8 − 3 ≠ 3. Also inspect the requested mode when the two outcomes happen to coincide.
    if (change) {
      const changes: [string, string[], Trial['end']][] = [
        ['absolute', ['再减 1', '把时长改成 3 秒'], [3, 80]],
        ['increase', ['再减 1', '原声增加 10 个百分点'], [8, 90]],
        ['relative', ['把它改成 3', '原声再降低 10 个百分点'], [8, 70]],
        ['restart', ['再减 1', '改成 3', '音量'], [8, 3]],
        ['query', ['再减 1', '现在镜头有多长？', '音量'], undefined],
        ['correct', ['再减 1', '算了，改为时长 4 秒'], [4, 80]],
        ['drop', ['再减 1', '音量减少一点', '5 个百分点'], [8, 75]],
      ]
      for (const [name, messages, end] of changes) {
        const initial: Trial = {
          id: 'minus',
          recent: 'none',
          start: [8, 80],
          text: messages[0],
          expect: 'ask',
        }
        await prepare(initial)
        for (const [i, text] of messages.entries()) {
          const last = i === messages.length - 1
          await run(
            'change-' + name + '-' + i,
            {
              ...initial,
              text,
              end: last ? end : undefined,
              expect: name === 'query' && i ? 'read' : last ? 'edit' : 'ask',
            },
            i,
          )
        }
      }
      return
    }
    if (process.env.TAICHU_INTENT_DIALOGUE === '1') {
      const scripts: [string, string, string[], Trial['end']][] = [
        ['subtract', 'minus', ['音量'], [6, 79]],
        ['set-gain', 'set', ['音量'], [6, 3]],
        ['set-length', 'set', ['时长'], [3, 80]],
        ['partial', 'less', ['音量', '5 个百分点'], [6, 75]],
        ['complete', 'unclear', ['把时长改成 5 秒'], [5, 80]],
        ['choice', 'two', ['原声，10 个百分点'], [6, 70]],
        ['step-time', 'less-duration', ['2 秒'], [4, 80]],
        ['step-gain', 'less-gain', ['5 个百分点'], [6, 75]],
        ['replace', 'minus', ['把时长改成 3 秒'], [3, 80]],
        ['cancel', 'minus', ['取消', '音量'], undefined],
        ['switch', 'minus', ['音量'], undefined],
        ['manual', 'minus', ['音量'], undefined],
      ]
      for (const [name, source, replies, end] of scripts) {
        const base = cases.find((c) => c.id === source)!
        await prepare(base)
        const prefix = 'dialog-' + name + '-'
        await run(prefix + '0', base)
        if (name === 'switch') {
          await page.locator('.vp-row').first().click()
          assert.deepEqual(await values(), [4, 100])
          await page.locator('.vp-row').nth(1).click()
        }
        if (name === 'manual') {
          await gain.fill('90')
          await gain.fill('80')
        }
        for (const [j, text] of replies.entries()) {
          assert.deepEqual(await values(), [6, 80])
          const last = j === replies.length - 1
          await run(
            prefix + (j + 1),
            {
              ...base,
              text,
              recent: name === 'manual' ? 'gain' : base.recent,
              expect: text === '取消' ? 'read' : last ? (end ? 'edit' : 'stop') : 'ask',
              end: last ? end : undefined,
            },
            j + 1,
          )
        }
      }
      return
    }
    for (const round of [1, 2]) {
      for (const c of round === 1 ? cases : cases.toReversed()) {
        await prepare(c)
        await run(round + '-' + c.id, c)
      }
    }
  } finally {
    await app.close()
  }
})
