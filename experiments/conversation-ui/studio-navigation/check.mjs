import { chromium } from 'playwright-core'
import { sizes, measure, state } from './measure.mjs'
import { threads } from './sample.mjs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source = pathToFileURL(resolve(process.argv[2])).href
const out = fs.mkdtempSync('/tmp/studio-nav-check-')
console.log(out)
const b = await chromium.launch({
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const p = await b.newPage({ offline: true, reducedMotion: 'reduce' })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.setDefaultTimeout(3500)
const q = (s) => p.locator(s)
const button = (name) => p.getByRole('button', { name, exact: true })
const variant = (v) => q('.lab .options button').nth('abc'.indexOf(v)).click()
const title = (t) => p.getByTitle(t, { exact: true })
const select = () => p.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
const frame = p.getByLabel('定位帧')
const chat = threads[0]
const home = async () => {
  await button('返回工作台').click()
  await q('.composer textarea').waitFor()
}
const slim = () => q('.rail').count()
const shot = async (name) => {
  await p.mouse.move(8, 8)
  await p.screenshot({ path: join(out, name + '.png') })
}
const settle = () =>
  p.evaluate(async () => {
    await document.fonts.ready
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  })
const enter = async (v) => {
  await p.goto(source + '?variant=' + v)
  await q('.vp-top').waitFor()
  await select()
  await button('定位镜头 3').click()
  await settle()
}
const metrics = [],
  routes = [],
  withFooter = []
function record() {
  fs.writeFileSync(
    join(out, 'results.json'),
    JSON.stringify({ metrics, routes, withFooter, errors }, null, 2),
  )
}
async function collect(width, height, mode, aspect) {
  await settle()
  assert.deepEqual(
    await q('.layout').evaluate((el) => [
      el.clientWidth,
      el.clientHeight + document.querySelector('header').offsetHeight,
    ]),
    [width, height],
  )
  const m = await p.evaluate(measure)
  const r = { width, height, mode, aspect, ...m }
  metrics.push(r)
  console.log(
    width,
    mode,
    aspect,
    m.global,
    m.rail,
    m.stage,
    m.image,
    m.timeline,
    m.trackOverflow,
    m.overflow,
    m.transport,
  )
  await shot([width, mode, aspect].join('-'))
  record()
}
try {
  for (const aspect of ['portrait', 'wide']) {
    await p.goto(source + '?variant=a&aspect=' + aspect)
    await q('.vp-top').waitFor()
    await select()
    await button('定位镜头 3').click()
    for (const [width, height] of sizes) {
      // The experimental switcher sits below the measured app.
      await p.setViewportSize({ width, height: height + 48 })
      for (const v of 'abc') {
        await variant(v)
        await collect(width, height, v, aspect)
      }
      await title('专注模式').click()
      await collect(width, height, 'focus', aspect)
      await p.keyboard.press('Escape')
      await title('专注模式').waitFor()
    }
  }
  // Repeat at literal outer sizes, with the switcher taking space from the editor.
  await enter('a')
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height })
    for (const v of 'abc') {
      await variant(v)
      await settle()
      const m = await p.evaluate(measure)
      withFooter.push({ width, height, v, ...m })
      assert.deepEqual(m.overflow, [])
      assert.equal(m.transport, 5)
    }
  }
  for (const [width, height] of sizes) {
    await p.setViewportSize({ width, height: height + 48 })
    for (const v of 'abc') {
      await enter(v)
      const compact = await slim()
      assert.equal(compact, Number(v === 'b' || (v === 'c' && width === 775)))
      const link = q('.workspaceItem').getByText('末班车')
      const go = async () => {
        await link.click()
        await q('.vp-top').waitFor()
      }
      const rail = (k) => q('.vp-left .vp-tabs').getByText(k, { exact: true }).click()
      const input = p.getByLabel('镜头名称', { exact: true })
      await input.fill('修改未保存')
      await input.press('ArrowRight')
      assert.equal(new URL(p.url()).searchParams.get('variant'), v)
      await q('.vp-inspector .vp-tabs').getByText('对白').click()
      await rail('素材')
      await frame.press('Home')
      await frame.press('PageUp')
      await q('.vp-scroll').evaluate((el) => (el.scrollLeft = 18))
      const initial = await p.evaluate(state)
      if (width === 775) assert.equal(initial.scroll, 18)
      assert.equal(initial.frame, '12')
      const original = await q('.vp-monitor').elementHandle()
      const path = []
      const hit = async (n) => {
        await button(n).click()
        path.push(n)
      }
      if (compact) await hit('查看对话')
      await hit(chat)
      await p.getByText(/从第二集第三镜开始/).waitFor()
      await q('.composer textarea').fill('保留这句')
      await go()
      path.push('末班车')
      const resumed = await p.evaluate(state)
      assert.deepEqual(resumed, initial)
      assert(await original.evaluate((n) => n === document.querySelector('.vp-monitor')))
      await q(compact ? '.rail' : 'aside')
        .getByRole('button', { name: '素材', exact: true })
        .click()
      await p.getByText('当前工作区还没有已发布的产物。').waitFor()
      await go()
      assert.deepEqual(await p.evaluate(state), initial)
      await q('.vp-inspector .vp-tabs').getByText('镜头', { exact: true }).click()
      assert.equal(await input.inputValue(), '修改未保存')
      await title('播放本镜').click()
      await p.waitForFunction(() => +document.querySelector('[aria-label=定位帧]').value > 16)
      await home()
      assert.equal(await q('.composer textarea').inputValue(), '保留这句')
      await go()
      const paused = await p.evaluate(state)
      assert(!paused.playing && Number(paused.frame) > 16)
      if (v !== 'a') {
        await hit(compact ? '展开侧栏' : '收起侧栏')
        assert.equal(await slim(), 1 - compact)
        await hit(compact ? '收起侧栏' : '展开侧栏')
        assert.equal(await slim(), compact)
      }
      if (v === 'c') {
        await title('专注模式').click()
        assert.equal((await p.evaluate(measure)).global, 0)
        await title('退出专注').click()
        assert.equal(await slim(), compact)
      }
      await q('.vp-top .vp-tabs').getByText('剧本').click()
      await home()
      await go()
      assert.equal((await p.evaluate(state)).view, '剧本')
      await q('.vp-top .vp-tabs').getByText('分镜').click()
      const swap = async (accept) => {
        await button('切换工作区').click()
        await q('.picker').getByText('一滴', { exact: true }).waitFor()
        if (accept !== null) p.once('dialog', (d) => (accept ? d.accept() : d.dismiss()))
        await q('.picker').getByText('一滴', { exact: true }).click()
      }
      await swap(false)
      assert.equal(await input.inputValue(), '修改未保存')
      await swap(true)
      await q('.workspaceItem').getByText('雨过天晴').click()
      await q('.vp-top').getByText('雨过天晴').waitFor()
      await button('切换工作区').click()
      await q('.picker').getByText('留灯', { exact: true }).click()
      await go()
      const back = await p.evaluate(state)
      assert.equal(back.episode, 0)
      assert.equal(back.shot, '定位镜头 1')
      assert(!back.playing && back.dirty !== '未保存')
      await select()
      await button('定位镜头 3').click()
      assert.equal(await input.inputValue(), '末班车进站')
      routes.push({
        v,
        width,
        path: path.slice(0, compact ? 3 : 2),
        initial,
        resumed,
        paused,
        back,
      })
      record()
    }
  }
  await p.setViewportSize({ width: 1280, height: 848 })
  await p.goto(source)
  await q('.vp-top').waitFor()
  await settle()
  assert.equal((await p.evaluate(state)).shot, '定位镜头 3')
  await shot('opening')
  await p.goto(source + '?variant=c&start=home')
  await q('.workspaceItem').getByText('末班车').click()
  await q('.vp-row').first().waitFor()
  await button('能力').click()
  await q('.catalog h1').waitFor()
  await button('进入短剧制作').click()
  await q('.vp-top').waitFor()
  await button('设置').click()
  await button('返回工作台').click()
  await q('.vp-top').waitFor()
  await button('新对话').click()
  await q('.composer textarea').waitFor()
  await q('.workspaceItem').getByText('末班车').click()
  await q('.vp-top').waitFor()
  await button('搜索').click()
  await q('dialog[open] input').fill('雨声')
  await q('dialog .result').first().click()
  await p.getByText(/从第二集第三镜开始/).waitFor()
  await enter('c')
  await p.setViewportSize({ width: 979, height: 816 })
  await q('.rail').waitFor()
  await p.setViewportSize({ width: 980, height: 816 })
  await q('.workspaceItem').waitFor()
  await p.setViewportSize({ width: 1280, height: 848 })
  await enter('a')
  await p.keyboard.press('ArrowLeft')
  assert.equal(new URL(p.url()).searchParams.get('variant'), 'c')
  await p.reload()
  await title('专注模式').waitFor()
  await p.keyboard.press('ArrowRight')
  assert.equal(new URL(p.url()).searchParams.get('variant'), 'a')
  await variant('c')
  await title('收起侧栏').click()
  await p.setViewportSize({ width: 1440, height: 948 })
  assert.equal(await slim(), 1)
  await home()
  await q('.workspaceItem').getByText('末班车').click()
  await q('.vp-top').waitFor()
  assert.equal(await slim(), 1)
  await title('重置示例').click()
  await q('.vp-top').waitFor()
  await q('.vp-inspector .vp-tabs').getByText('生成').click()
  await button('生成 1 镜 · ¥0').click()
  await q('.vp-left .vp-take progress').waitFor()
  await home()
  await q('.workspaceItem').getByText('末班车').click()
  await q('.vp-left .vp-take')
    .getByText(/已完成/)
    .waitFor({ timeout: 14000 })
  assert.equal(await q('.vp-left .vp-take').count(), 1)
  assert.deepEqual(errors, [])
  assert.deepEqual(
    metrics.filter((m) => m.overflow.length || m.transport !== 5),
    [],
  )
  console.log('Layout and routes', metrics.length, routes.length)
} catch (e) {
  console.log(errors, p.url(), (await q('body').innerText()).slice(0, 800))
  await shot('failure')
  throw e
} finally {
  record()
  await b.close()
}
