import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { _electron } from 'playwright-core'
import { workspace } from '../../../src/core/store.ts'

if (!process.env.TAICHU_PI_DIR) throw Error('Set TAICHU_PI_DIR to the local Pi installation')
const out = mkdtempSync('/tmp/taichu-reply-')
console.log(out)
const dir = join(out, '雾谷手记')
mkdirSync(dir)
const w = workspace(dir, true)
const lines = ['开场先让观众看见山的轮廓。', '等雾散开，露出远处的灯火。', '收尾留给水面的倒影。']
for (let i = 1; i <= 40; i++)
  w.appendTurn({
    id: 'shot' + i,
    thread: 'story',
    text: '夜航分镜 · ' + i,
    reply: '**镜头 ' + i + '**\n\n' + lines.map((s) => '- ' + s).join('\n'),
    files: [],
  })
let requests = 0
const server = createServer(async (req, res) => {
  req.resume()
  const n = ++requests
  if (n === 2) {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end('{"error":{"message":"test"}}')
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const reply =
    n === 4
      ? Array.from(
          { length: 10 },
          (_, i) => '**第 ' + (i + 1) + ' 幕**\n\n' + lines.join('') + '\n\n',
        ).join('')
      : '镜头掠过薄雾，远处的山脊上亮起第一盏灯。\n\n**暮色入谷**\n\n' +
        lines.map((s) => '- ' + s).join('\n')
  const stream = reply.match(/[\s\S]{1,3}/gu)
  const timer = setInterval(
    () => {
      const content = stream.shift()
      if (!content) {
        clearInterval(timer)
        if (n !== 1) res.end('data: [DONE]\n\n')
        return
      }
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chat',
            object: 'chat.completion.chunk',
            model: 'default_model',
            choices: [
              {
                index: 0,
                delta: { role: 'assistant', content },
                finish_reason: stream.length || n === 1 ? null : 'stop',
              },
            ],
          }) +
          '\n\n',
      )
    },
    n === 4 ? 18 : 55,
  )
  res.on('close', () => clearInterval(timer))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const app = await _electron.launch({
  args: [
    'dist/desktop/main.js',
    dir,
    '--user-data-dir=' + join(out, 'profile'),
    ...(process.platform === 'darwin' ? ['-ApplePersistenceIgnoreState', 'YES'] : []),
  ],
  env: {
    ...process.env,
    TAICHU_PI_PORT: String(server.address().port),
    TAICHU_NODE: process.execPath,
    HOME: out,
  },
})
try {
  const p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  p.setDefaultTimeout(12000)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const input = p.locator('.composer textarea')
  const pause = (ms) => p.waitForTimeout(ms)
  const cdp = await p.context().newCDPSession(p)
  const frames = []
  if (process.argv.includes('--record')) {
    cdp.on('Page.screencastFrame', (e) => {
      cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {})
      const file = 'frame' + frames.length + '.jpg'
      frames.push({ file, t: e.metadata.timestamp })
      writeFileSync(join(out, file), Buffer.from(e.data, 'base64'))
    })
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 94,
      maxWidth: 1280,
      maxHeight: 800,
    })
  }
  const samples = {}
  const measurements = {}
  if (process.argv.includes('--reduce')) await p.emulateMedia({ reducedMotion: 'reduce' })
  async function shot(name) {
    if (['waiting', 'stopped', 'reading'].includes(name))
      samples[name] = await p.locator('.shell').evaluate((el) => el.outerHTML)
    await pause(170)
    measurements[name] = await p.evaluate(() => {
      const log = document.querySelector('.messages')
      return {
        focus: document.activeElement.tagName,
        tail: log && Math.round(log.scrollHeight - log.scrollTop - log.clientHeight),
        top: log?.scrollTop,
      }
    })
    console.log(name, measurements[name])
    await p.screenshot({ path: join(out, name + '.png'), scale: 'css' })
  }
  await p.locator('.online').waitFor()
  await btn('新对话').click()
  await input.fill('给山谷海报写一段开场旁白。')
  await shot('draft')
  await btn('发送消息').click()
  await shot('waiting')
  if (process.argv.includes('--reduce'))
    assert.equal(await p.evaluate(() => document.getAnimations().length), 0)
  await p
    .locator('.answer')
    .getByText(/镜头掠/)
    .waitFor()
  await shot('writing')
  await btn('停止回复').click()
  await p.getByText('已停止回复').waitFor()
  await shot('stopped')
  await btn('重试').click()
  await p.getByText(/本地 Pi 未配置或未返回有效结果/).waitFor()
  await shot('failed')
  await btn('重试').click()
  await p.getByText('1 轮', { exact: true }).waitFor()
  await shot('done')
  await btn('夜航分镜 · 1').click()
  await input.fill('按这个节奏展开十幕。')
  const log = p.locator('.messages')
  await log.evaluate((el) => (el.scrollTop -= 280))
  await shot('reading')
  await cdp.send('Performance.enable')
  const measure = async () =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]),
    )
  const start = await measure()
  await p.evaluate(() => {
    const frames = []
    window.frameGaps = frames
    let previous = performance.now()
    function tick(now) {
      if (!window.frameGaps) return
      if (now > previous) frames.push(now - previous)
      previous = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await input.press('Enter')
  await shot('sent')
  await log.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await p
    .locator('.answer')
    .getByText(/第 2 幕/)
    .waitFor()
  await log.evaluate((el) => (el.scrollTop -= 42))
  await shot('up')
  await p
    .locator('.answer')
    .getByText(/第 5 幕/)
    .waitFor()
  await shot('hold')
  await log.evaluate((el) => (el.scrollTop = el.scrollHeight))
  await p.getByText('41 轮', { exact: true }).waitFor()
  await shot('end')
  const finish = await measure()
  const gaps = await p.evaluate(() => {
    const gaps = window.frameGaps
    delete window.frameGaps
    return gaps.sort((a, b) => a - b)
  })
  console.log('rAF (ms)', {
    frames: gaps.length,
    median: gaps[Math.floor(gaps.length / 2)],
    p95: gaps[Math.floor(gaps.length * 0.95)],
    over50: gaps.filter((ms) => ms > 50).length,
  })
  console.log(
    '40 turns',
    Object.fromEntries(
      [
        'ScriptDuration',
        'LayoutDuration',
        'RecalcStyleDuration',
        'TaskDuration',
        'LayoutCount',
        'JSHeapUsedSize',
      ].map((k) => [k, finish[k] - start[k]]),
    ),
  )
  if (process.argv.includes('--lab')) {
    const css = await p.evaluate(() =>
      [...document.styleSheets]
        .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
        .join('\n'),
    )
    const template = readFileSync(new URL('reply-lab.html', import.meta.url), 'utf8')
    writeFileSync(
      join(out, 'reply.html'),
      template
        .replace('/* base */', () => css)
        .replace('/* samples */{}', () => JSON.stringify(samples)),
    )
  }
  if (!process.argv.includes('--lab')) {
    for (const key of ['stopped', 'failed', 'done'])
      assert.equal(measurements[key].focus, 'TEXTAREA')
    assert.ok(measurements.reading.tail > 200)
    assert.ok(Math.abs(measurements.sent.tail) <= 1)
    assert.ok(measurements.up.tail >= 40)
    assert.ok(measurements.hold.tail > measurements.up.tail)
    assert.equal(measurements.up.top, measurements.hold.top)
    assert.ok(Math.abs(measurements.end.tail) <= 1)
  }
  if (frames.length) {
    const end = Date.now() / 1000
    await cdp.send('Page.stopScreencast')
    writeFileSync(
      join(out, 'times.txt'),
      frames
        .map(
          ({ file, t }, i) =>
            'file ' +
            file +
            '\noption framerate 1000\nduration ' +
            Math.max(0.001, (frames[i + 1]?.t || end) - t).toFixed(5) +
            '\n',
        )
        .join('') +
        'file ' +
        frames.at(-1).file +
        '\noption framerate 1000\n',
    )
  }
} finally {
  await app.close()
  server.closeAllConnections()
  server.close()
}
