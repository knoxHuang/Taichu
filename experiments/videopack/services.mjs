// Disposable loopback contract comparison. This checks dispatch and media ingestion, not model quality.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'
import { project } from '../../dist/shared/video.js'
const root = fs.mkdtempSync('/tmp/studio-service-probe-')
console.log(root)
const late = process.argv.includes('--late')
const disconnect = late || process.argv.includes('--drop')
let rotate
let rotated = false
const ids = new Set(),
  events = []
const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET') {
      const model = new URL(req.url, 'http://localhost').searchParams.get('model')
      return res.end(
        JSON.stringify({
          protocol: 'taichu.media/1',
          model,
          kind: model.split('-')[0],
          fee: model === 'video-paid' ? 1 : 0,
          maxFrames: 200,
          reference: true,
        }),
      )
    }
    if (req.url === '/v1/chat/completions') {
      let b = ''
      for await (const part of req) b += part
      const { messages, tools } = JSON.parse(b)
      const count = messages.filter((x) => x.role === 'tool').length
      const tool = count === 0 ? 'inspect_cut' : 'plan_story'
      const args = count
        ? { shots: 1, episodes: 1, style: '油画', score: 'none', speech: false }
        : {}
      const text = JSON.stringify({
        name: '受控片段',
        place: '海边',
        layout: '海面',
        shots: [['浪', '远景', '固定', '海浪起伏', '', '', '', 2, '海水', '海水', '', '']],
      })
      const chunk = (delta, finish_reason = null) =>
        res.write(
          'data: ' +
            JSON.stringify({
              object: 'chat.completion.chunk',
              id: 'fixture',
              model: 'default_model',
              choices: [{ index: 0, delta, finish_reason }],
            }) +
            '\n\n',
        )
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      chunk({ role: 'assistant' })
      if (tools && count < 2) {
        chunk({
          tool_calls: [
            {
              index: 0,
              id: 'test_' + count,
              type: 'function',
              function: { name: tool, arguments: JSON.stringify(args) },
            },
          ],
        })
        chunk({}, 'tool_calls')
      } else chunk({ content: tools ? '提案完成' : text }, 'stop')
      return res.end('data: [DONE]\n\n')
    }
    let b = ''
    for await (const part of req) b += part
    const x = JSON.parse(b)
    assert.equal(req.headers['idempotency-key'], x.id)
    assert(!ids.has(x.id))
    ids.add(x.id)
    assert.equal(x.maxFee, 0)
    events.push([x.model, x.kind])
    if (x.kind === 'review') {
      assert(
        x.images.length === 3 && Buffer.from(x.audio, 'base64').toString('ascii', 0, 4) === 'RIFF',
      )
      return res.end(
        JSON.stringify({ findings: [{ frame: 0, issue: '受控样例', evidence: '测试标记' }] }),
      )
    }
    if (x.kind === 'video') assert(Buffer.from(x.image, 'base64').length > 100)
    const file = join(root, x.id + (x.kind === 'video' ? '.mp4' : '.png'))
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=' + x.width + 'x' + x.height + ':rate=25',
      '-frames:v',
      String(x.frames),
      file,
    ])
    if (late && x.kind === 'video') {
      await rotate()
      rotated = true
    } else if (disconnect && x.kind === 'video') return res.destroy()
    res.end(fs.readFileSync(file))
  } catch (e) {
    console.error(e)
    res.writeHead(500).end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const port = server.address().port
process.env.TAICHU_PI_PORT = String(port)
try {
  await control(join(root, 'workspace'), async ({ dir, read, call, task, waitJob, scope }) => {
    const doc = project('服务测试')
    await call('save', doc)
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
      env: { ...process.env, TAICHU_NODE: process.execPath },
    })
    try {
      const page = await app.firstWindow()
      page.setDefaultTimeout(6800)
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false })
      })
      const hit = (name) => page.getByRole('button', { name, exact: true }).click()
      await hit('短剧制作')
      await hit('导演台')
      await hit('制作选项')
      await hit('管理媒体模型')
      const modal = page.locator('.dd-profiles[open]')
      for (const [i, name] of ['video-paid', 'video-a', 'image-a', 'review-a'].entries()) {
        const kind = name.split('-')[0]
        await modal.locator('select').first().selectOption('')
        await modal.locator('[name=kind]').selectOption(kind)
        for (const [field, value] of Object.entries({
          name,
          base: 'http://127.0.0.1:' + port,
          model: name,
        }))
          await modal.locator('[name=' + field + ']').fill(value)
        await hit('检查连接并保存')
        if (i === 0) {
          await modal.getByText(/不匹配/).waitFor()
          assert.equal(events.length, 0)
          continue
        }
        await modal.getByText(/探测成功/).waitFor()
        assert.equal(await modal.locator('select').first().locator('option').count(), i + 1)
      }
      // Replace just the provider while the original successful response is held back.
      if (late) rotate = async () => {
        const ok = await page.evaluate(async (scope) => {
          const state = (await window.taichu.studio(scope)).state
          const config = state.profiles.find((x) => x.model === 'video-a')
          const reply = await window.taichu.studio(scope, {
            command: crypto.randomUUID(),
            method: 'configureMedia',
            args: { ...config, model:'video-b', key:'' },
          })
          return !!reply.preview && reply.preview !== config.id
        }, scope)
        assert(ok)
      }
      await hit('关闭设置')
      await page.getByLabel('导演消息').fill('制作一镜短片')
      await hit('发送给导演')
      for (let i = 0; i < 180; i++) {
        const j = (await read()).jobs.find((x) => x.method === 'produce')
        if (j && ['ready', 'failed', 'unknown'].includes(j.phase)) {
          console.log(j.phase, j.detail, j.output?.report)
          if (disconnect) {
            const state = await read()
            const lost = state.jobs.find((x) => x.method === 'remoteVideo')
            if (late) assert(rotated)
            assert.equal(lost.phase, 'unknown')
            assert.equal(lost.media, undefined)
            assert.equal(lost.external, lost.id)
            assert.equal(lost.recipe.request.model, 'video-a')
            assert.equal(events.length, 2)
            const attempted = await call('produce', { job: j.id, mode: 'auto' })
            await assert.rejects(waitJob(attempted.job), /未知|核对/)
            assert.equal(events.length, 2)
            const imported = await task('import', {}, join(root, lost.id + '.mp4'))
            await assert.rejects(
              call('linkResult', { job: lost.id, media: imported.media, reason: '' }),
            )
            const linked = await task('linkResult', {
              job: lost.id,
              media: imported.media,
              reason: '按原号核对服务端文件',
            })
            assert.equal(linked.retryOf, lost.id)
            await assert.rejects(
              call('linkResult', { job: lost.id, media: imported.media, reason: '重复' }),
            )
            assert.equal((await read()).project.episodes[0].shots.length, 0)
            assert.equal(events.length, 2)
            console.log(late ? 'PASS old response ignored after rotation' : 'PASS accepted then disconnected',
              'no repost, manual link only')
            return
          }
          assert.equal(j.phase, 'ready')
          assert(j.output.report.some((s) => s.includes('测试标记')))
          break
        }
        await wait(180)
      }
      assert.deepEqual(
        events.map((x) => x[0]),
        ['image-a', 'video-a', 'review-a'],
      )
      await hit('采用此版')
      await page.getByText(/已采用 · R/).waitFor()
      const before = await read()
      await hit('制作选项')
      await hit('管理媒体模型')
      const options = modal.locator('select').first()
      await options.selectOption({ index: 1 })
      await modal.locator('[name=model]').fill('video-b')
      await hit('检查连接并保存')
      await modal.getByText(/探测成功/).waitFor()
      await hit('删除配置')
      await modal.getByText('配置已删除，媒体保留。').waitFor()
      const after = await read()
      assert.deepEqual(after.assets, before.assets)
      assert.deepEqual(after.project, before.project)
      const prior = after.jobs.find((j) => j.method === 'remoteVideo')
      assert.equal(prior.recipe.request.model, 'video-a')
      assert.equal(prior.recipe.request.recovery, 'manual')
      assert.equal(after.project.episodes[0].shots[0].take, prior.id)
      assert(!JSON.stringify(prior).includes('127.0.0.1'))
      assert.equal(events.length, 3)
      console.log('PASS', events)
    } catch (e) {
      console.log(await pageSummary(app))
      throw e
    } finally {
      await app.close()
    }
  })
  await control(join(root, 'workspace'), async ({ read, call }) => {
    const state = await read()
    const prior = state.jobs.find((j) => j.method === 'remoteVideo')
    const result = disconnect ? state.jobs.find((j) => j.method === 'linkResult') : prior
    assert.equal(result.phase, 'ready')
    assert.equal(result.recipe.request.model, 'video-a')
    await call('deliver', { id: result.media }, join(root, 'verified.mp4'))
    assert.deepEqual(
      fs.readFileSync(join(root, 'verified.mp4')),
      fs.readFileSync(join(root, prior.id + '.mp4')),
    )
    if (disconnect) {
      assert.equal(prior.phase, 'unknown')
      assert.equal(state.project.episodes[0].shots.length, 0)
    }
    assert.equal(events.filter((x) => x[0] === 'video-a').length, 1)
    console.log('PASS cold provenance, one POST, original bytes')
  })
} finally {
  server.closeAllConnections()
  server.close()
}
async function pageSummary(app) {
  const page = await app.firstWindow()
  return (await page.locator('body').innerText()).slice(-1100)
}
