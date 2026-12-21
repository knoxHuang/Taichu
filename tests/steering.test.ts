import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import fs from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture } from './support.ts'
import { configured } from '../src/shared/piRuntime.ts'

test(
  'steer the live Pi, keep turns separate, queue an isolated follow-up and protect drafts on stop',
  { skip: !configured(), timeout: 28000 },
  async (t) => {
    const f = fixture(t)
    const requests: string[] = []
    let release = () => {}
    const server = createServer(async (req, res) => {
      let raw = ''
      for await (const b of req) raw += b
      const data = JSON.parse(raw)
      assert.equal(data.tools?.length ?? 0, 0)
      requests.push(JSON.stringify(data.messages))
      const n = requests.length
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      const chunk = (content: string, done: boolean) =>
        'data: ' +
        JSON.stringify({
          id: 'demo',
          object: 'chat.completion.chunk',
          model: 'default_model',
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', content },
              finish_reason: done ? 'stop' : null,
            },
          ],
        }) +
        '\n\n'
      if (n === 5) return res.flushHeaders()
      if (n === 1 || n === 4 || n === 6 || n === 7) {
        res.write(chunk('正在写' + n, false))
        release = () => res.end(chunk('完成', true) + 'data: [DONE]\n\n')
      } else res.end(chunk('回复' + n, true) + 'data: [DONE]\n\n')
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => {
      server.closeAllConnections()
      server.close()
    })
    const addr = server.address()
    assert(addr && typeof addr !== 'string')
    f.env.TAICHU_PI_PORT = String(addr.port)
    await f.core(f.dir, 'steering').ready
    const app = await _electron.launch({
      args: ['dist/desktop/main.js', f.dir, '--user-data-dir=' + join(f.home, 'profile')],
      env: f.env as Record<string, string>,
    })
    try {
      const p = await app.firstWindow()
      p.setDefaultTimeout(5500)
      await app.evaluate(({ BrowserWindow, dialog }) => {
        BrowserWindow.getAllWindows()[0].setFocusable(false)
        dialog.showMessageBoxSync = () => 1
      })
      await p.locator('.online').waitFor()
      const input = p.getByLabel('对话消息')
      const send = async (text: string, key = 'Enter') => {
        await input.fill(text)
        await input.press(key)
      }
      const trace = () => fs.readFileSync(join(f.home, 'rpc.log'), 'utf8')
      const action = p.locator('.controls .send')
      const original = await action.elementHandle()
      await send('先写一个故事')
      await p.locator('.answer').getByText('正在写1').waitFor()
      assert(await input.isEditable())
      await input.fill('换成海边')
      assert.equal(await action.count(), 1)
      assert.equal(await original.evaluate((el) => el.getAttribute('aria-label')), '停止回复')
      await input.press('Enter')
      for (let n = 0; n < 100 && !trace().includes('steer queued'); n++) await sleep(20)
      assert.match(trace(), /steer queued/)
      await send('补一句结尾', 'Alt+Enter')
      await input.fill('未发送的新草稿')
      assert.equal(requests.length, 1)
      assert.equal(await p.locator('.followUps .line').count(), 2)
      release()
      await p.locator('.answer').getByText('回复3').waitFor()
      await p.getByText('3 轮', { exact: true }).waitFor()
      assert.equal(await original.evaluate((el) => el.getAttribute('aria-label')), '发送消息')
      assert.equal(await input.inputValue(), '未发送的新草稿')
      assert.deepEqual(
        f.manifest().turns.map((v: { text: string; reply: string }) => [v.text, v.reply]),
        [
          ['先写一个故事', '正在写1完成'],
          ['换成海边', '回复2'],
          ['补一句结尾', '回复3'],
        ],
      )
      assert.match(requests[1], /换成海边/)
      assert.match(requests[2], /补一句结尾/)
      assert(!requests.join('').includes('未发送'))
      await send('重新起草')
      await p.locator('.answer').getByText('正在写4').waitFor()
      await send('不应自动重发', 'Alt+Enter')
      await input.fill('另一个草稿')
      await input.press('Escape')
      await p.getByText('恢复草稿').first().waitFor()
      assert.equal(await input.inputValue(), '另一个草稿')
      assert.equal(requests.length, 4)
      assert.equal(f.manifest().turns.length, 4)
      assert.equal(f.manifest().turns[3].reply, '正在写4')
      assert.equal(f.manifest().turns[3].stopped, true)
      assert.equal(await p.getByText('恢复草稿').count(), 1)
      await send('尚无正文')
      for (let i = 0; i < 200 && requests.length < 5; i++) await sleep(20)
      assert.equal(requests.length, 5)
      assert.match(requests[4], /正在写4/)
      await action.click()
      await p.getByRole('status').filter({ hasText: '已停止回复' }).waitFor()
      assert.equal(await input.inputValue(), '尚无正文')
      assert.equal(f.manifest().turns.length, 4)
      await send('继续起草')
      await p.locator('.answer').getByText('正在写6').waitFor()
      await send('只写结尾')
      for (let i = 0; i < 100 && trace().split('steer queued').length < 3; i++) await sleep(20)
      assert.equal(trace().split('steer queued').length, 3)
      release()
      await p.locator('.answer').getByText('正在写7').waitFor()
      await action.click()
      await p.getByText('6 轮', { exact: true }).waitFor()
      assert.equal(await input.inputValue(), '')
      const turns = f.manifest().turns
      assert.equal(turns.length, 6)
      assert.equal(turns[4].reply, '正在写6完成')
      assert.equal(turns[4].stopped, undefined)
      assert.equal(turns[5].text, '只写结尾')
      assert.equal(turns[5].reply, '正在写7')
      assert.equal(turns[5].stopped, true)
    } finally {
      await app.close()
    }
  },
)
