import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { fixture } from '../../../tests/support.ts'

// Hold each reply until the next UI action. No external model traffic.
test('composer: plan, assistant follow-ups, receipts and cancellation', async (t) => {
  const f = fixture(t)
  const requests: string[] = []
  const replies: ServerResponse[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.stringify(JSON.parse(body).messages))
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    res.flushHeaders()
    replies.push(res)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const addr = server.address()
  assert(addr && typeof addr !== 'string')
  f.env.TAICHU_PI_PORT = String(addr.port)
  const complete = (index: number, content: string) => {
    const event = {
      id: 'local',
      model: 'default_model',
      object: 'chat.completion.chunk',
      usage: { prompt_tokens: 120, completion_tokens: 8, total_tokens: 128 },
      choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }],
    }
    replies[index].end('data: ' + JSON.stringify(event) + '\n\ndata: [DONE]\n\n')
  }
  const wait = async (until: () => boolean) => {
    for (let i = 0; i < 300 && !until(); i++) await new Promise((r) => setTimeout(r, 20))
    assert(until())
  }
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', '--user-data-dir=' + join(f.home, 'profile')],
    env: f.env as Record<string, string>,
  })
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(6000)
    await app.evaluate(({ BrowserWindow, dialog }) => {
      BrowserWindow.getAllWindows()[0].setFocusable(false)
      dialog.showMessageBoxSync = () => 1
    })
    const hit = (name: string) => p.getByRole('button', { name, exact: true }).click()
    await p.locator('.online').waitFor()
    await p.getByRole('button', { name: '展开侧栏', exact: true }).click()
    await p.locator('aside').getByRole('button', { name: '创建能力包' }).click()
    const prompt = p.getByLabel('需求描述')
    await prompt.fill('创建问答助手')
    await prompt.press('Enter')
    await wait(() => !!replies[0])
    await hit('停止回复')
    await wait(() => replies[0].destroyed)
    assert.equal(await prompt.inputValue(), '创建问答助手')
    await hit('生成方案')
    await wait(() => !!replies[1])
    complete(1, JSON.stringify({ name: '问答助手', kind: 'chat', parts: ['history'] }))
    await hit('先试用')
    const field = p.getByLabel('助手消息')
    const send = async (text: string) => {
      await field.fill(text)
      await field.press('Enter')
    }
    await send('第一问')
    await wait(() => !!replies[2])
    await send('第二问')
    await p.getByText('等待发送').waitFor()
    assert.equal(await p.locator('.controls .send').count(), 1)
    assert.equal(requests.length, 3)
    complete(2, '第一答')
    await wait(() => !!replies[3])
    assert.match(requests[3], /第一答.*第二问/)
    complete(3, '第二答')
    await p.getByText('第二答', { exact: true }).waitFor()
    await hit('查看上下文')
    assert.match(await p.locator('.contextSummary').innerText(), /128 Token/)
    await p.keyboard.press('Escape')
    await send('第三问')
    await wait(() => !!replies[4])
    await send('未发送的问题')
    await field.fill('保留草稿')
    await hit('停止回复')
    await wait(() => replies[4].destroyed)
    assert.equal(await field.inputValue(), '保留草稿')
    assert.equal(await p.getByText('恢复草稿').count(), 2)
    assert.equal(requests.length, 5)
  } finally {
    await app.close()
  }
})
