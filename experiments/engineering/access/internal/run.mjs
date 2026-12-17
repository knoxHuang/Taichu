import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { _electron } from 'playwright-core'
import { workspace } from '../../../../src/core/store.ts'

const [mode, out] = process.argv.slice(2)
assert.ok(['baseline', 'candidate'].includes(mode))
const before = mode === 'baseline'
const started = Date.now()
const key = randomUUID()
const input = '核对试片'
const home = fs.mkdtempSync(join(out, mode + '-'))
const profile = join(home, 'profile')
const dir = join(home, 'workspace')
const ai = join(home, '.taichu/local-ai')
fs.mkdirSync(ai, { recursive: true, mode: 0o700 })
fs.symlinkSync(process.env.PI_ROOT || join(homedir(), '.taichu/local-ai/pi'), join(ai, 'pi'))
fs.mkdirSync(dir)
workspace(dir, true)
const read = file => fs.readFileSync(file, 'utf8')
const manifest = () => read(join(dir, 'workspace.taichu.json'))
const profiles = () => read(join(profile, 'taichu-model.json'))
const trace = []
const step = name => trace.push({ ms: Date.now() - started, name })
let refuse = false
let chatCount = 0
const server = createServer(async (req, res) => {
  const log = { method: req.method, path: req.url, authenticated: req.headers['x-lab'] === key }
  trace.push(log)
  const json = (status, body) => {
    log.status = status
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
  }
  if (req.url === '/v1/chat/completions' && req.method === 'POST') {
    req.resume()
    log.status = 200
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    return res.end('data: {"model":"alpha","choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
  }
  if (!['/alt/engines', '/alt/answer'].includes(req.url)) return json(404, {})
  if (!log.authenticated || req.headers.authorization) return json(401, {})
  if (req.method === 'GET' && req.url === '/alt/engines') return json(200, { ids: ['beta'] })
  if (req.method !== 'POST' || req.url !== '/alt/answer') return json(405, {})
  let raw = ''
  for await (const chunk of req) raw += chunk
  const data = JSON.parse(raw)
  log.limit = data.limit
  log.shape = Object.keys(data).sort()
  log.roles = data.history?.map(m => m[0])
  log.contentTypes = data.history?.map(m => typeof m[1])
  log.chat = raw.includes(input)
  const valid = log.shape.join() === 'engine,history,limit' && data.engine === 'beta' &&
    Array.isArray(data.history) && data.history.every(m => Array.isArray(m) && m.length === 2 &&
      typeof m[1] === 'string') && data.history.at(-1)?.[0] === 'user' &&
    !raw.includes('taichu-agent-') && !raw.includes(key) &&
    Number.isInteger(data.limit) && data.limit > 0 &&
    (log.chat || raw.includes('Reply with the JSON object'))
  if (!valid) return json(422, {})
  if (log.chat) chatCount++
  if (refuse) return json(400, { fault: 'refused' })
  log.status = 200
  res.writeHead(200, { 'content-type': 'application/x-ndjson' })
  const first = Buffer.from('{"part":"已经"}\n')
  res.write(first.subarray(0, 10))
  await pause(10)
  res.write(first.subarray(10))
  await pause(log.chat ? 500 : 10)
  res.end('{"part":"核对"}\n{"end":true}\n')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
let app
try {
  app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + profile, '--disable-background-networking'],
    env: { HOME: home, PATH: process.env.PATH, TAICHU_NODE: process.execPath, NO_PROXY: '127.0.0.1' },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10000)
  const hit = name => page.getByRole('button', { name, exact: true }).click()
  const see = text => page.getByText(text, { exact: true }).waitFor()
  const add = async (provider, name, path) => {
    await hit('添加模型')
    await page.getByLabel('服务提供商').selectOption(provider)
    await page.getByLabel('Base URL').fill(base + path)
    await page.getByLabel('显示名称').fill(name)
  }
  const probe = () => page.locator('.modelDialog').getByText('检查连接').click()
  const use = async name => {
    await hit('切换到 ' + name)
    await page.getByText(new RegExp('已切换到 ' + name)).waitFor()
  }
  const open = async () => { await hit('设置'); await hit('模型') }
  await page.locator('.engine').waitFor()
  await open()
  await add(before ? 'OpenAI 兼容' : 'Lab', '试片', '/alt')
  await page.getByLabel('API Key').fill(key)
  await hit('获取列表')
  if (before) {
    await page.getByText(/未找到接口/).waitFor()
    await page.getByLabel('模型 ID').fill('beta')
    await probe()
    await page.getByText(/未找到接口/).waitFor()
    assert.deepEqual(trace.map(x => x.path), ['/alt/models', '/alt/chat/completions'])
    step('incompatible')
  } else {
    await page.getByLabel('选择服务模型').selectOption('beta')
    step('list')
    await probe()
    await page.locator('.modelDialog').getByText(/连接正常/).waitFor()
    step('probe')
    await hit('保存')
    await use('试片')
    await page.getByText(/Pi 1\.10\.0.*当前使用 试片/).waitFor()
    step('switch')
    refuse = true
    await hit('检查连接')
    await page.getByText(/HTTP 400/).waitFor()
    step('probe refused')
    refuse = false
    await hit('重新连接')
    await page.getByText(/连接正常/).waitFor()
    step('recover')
    await hit('返回工作台')
    const chat = page.getByRole('textbox', { name: '对话消息' })
    const initial = manifest()
    refuse = true
    await chat.fill(input)
    await chat.press('Enter')
    await see('重试')
    assert.equal(manifest(), initial)
    step('failed turn not persisted')
    refuse = false
    await hit('重试')
    await see('已经')
    step('partial')
    await see('已经核对')
    await see('1 轮')
    assert.equal(chatCount, 2)
    assert.equal(manifest().includes(key) || profiles().includes(key), false)
    assert.deepEqual(JSON.parse(manifest()).turns.map(t => [t.text, t.reply]), [[input, '已经核对']])
    step('reply persisted')
    await open()
    await add('OpenAI 兼容', '备用', '/v1')
    await page.getByLabel('模型 ID').fill('alpha')
    await hit('保存')
    await use('备用')
    await hit('移除 试片')
    await hit('确认移除')
    await page.getByText(/已移除 试片/).waitFor()
    assert.deepEqual(JSON.parse(profiles()).profiles.map(p => p.modelId), ['alpha'])
    step('switch back and remove')
  }
} catch (error) {
  const page = app?.windows()[0]
  if (page) console.error((await page.locator('body').innerText()).replaceAll(key, '[redacted]').slice(-400))
  console.error(String(error).replaceAll(key, '[redacted]').slice(0, 400))
  process.exitCode = 1
} finally {
  await app?.close()
  server.close()
  server.closeAllConnections()
  fs.rmSync(home, { recursive: true, force: true })
  console.log(JSON.stringify({ mode, passed: !process.exitCode, ms: Date.now() - started, trace }, null, 2))
}
