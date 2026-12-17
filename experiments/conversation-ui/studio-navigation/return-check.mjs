import { chromium } from 'playwright-core'
import { state, sizes } from './measure.mjs'
import { threads } from './sample.mjs'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const out = fs.mkdtempSync('/tmp/taichu-return-run-')
console.log(out)
const url = pathToFileURL(resolve(process.argv[2])).href
const b = await chromium.launch({
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const p = await b.newPage({ offline: true, reducedMotion: 'reduce' })
p.setDefaultTimeout(3100)
const errors = [],
  layout = [],
  routes = [],
  other = []
p.on('pageerror', (e) => errors.push(e.message))
const save = () =>
  fs.writeFileSync(
    join(out, 'results.json'),
    JSON.stringify({ layout, routes, other, errors }, null, 2),
  )
const q = (s) => p.locator(s)
const button = (name) => p.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const id = () => q('footer').getAttribute('data-thread')
const variant = (v) => q('.variants button').nth('abc'.indexOf(v)).click()
const screen = (w, h) =>
  p
    .setViewportSize({ width: w, height: h + 48 })
    .then(() =>
      p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      ),
    )
async function start(scene, v, home = false) {
  await p.goto(url + '?scene=' + scene + '&variant=' + v + (home ? '&start=home' : ''))
  await q(home ? '.composer textarea' : scene === 'empty' ? '.vp-start' : '.vp-picture').waitFor()
}
async function open(scene) {
  if (scene === 'empty') await click('短剧制作')
  else await q('.workspaceItem').first().click()
  await q(scene === 'empty' ? '.vp-start' : '.vp-picture').waitFor()
}
async function mode(kind) {
  if (await button('退出专注').isVisible()) await click('退出专注')
  if ((kind === 'full' || kind === 'focus-full') && (await button('展开侧栏').isVisible()))
    await click('展开侧栏')
  if (kind !== 'full' && kind !== 'focus-full' && (await button('收起侧栏').isVisible()))
    await click('收起侧栏')
  if (kind.startsWith('focus')) await click('专注模式')
  assert.equal(await q('.wordmark:visible').count(), Number(kind === 'full'))
  assert.equal(await q('.compactNav:visible').count(), Number(kind === 'compact'))
}
function read() {
  const pick = (sel) => document.querySelector(sel)
  const top = pick('.vp-top'),
    title = pick('.vp-top strong'),
    back = pick('.vp-top [title=返回工作台]'),
    episode = pick('.vp-top select')
  const box = (el) => el?.getBoundingClientRect()
  const buttons = [
    ...top.querySelectorAll(
      '.vp-tabs button,button[title=保存工程],button[title=版本记录],button[title=撤销],button[title=重做],select',
    ),
  ]
  const blocked = buttons
    .filter((el) => {
      const r = box(el),
        y = r.y + r.height / 2
      return [r.left + 2, r.right - 2].some((x) => !el.contains(document.elementFromPoint(x, y)))
    })
    .map((el) => el.title || el.innerText)
  return {
    returnWidth: back?.offsetWidth || 0,
    separator: !!pick('.vp-top>i'),
    offset: title ? Math.round(box(title).x - box(top).x) : null,
    titleWidth: title?.clientWidth,
    titleClipped: title ? title.scrollWidth > title.clientWidth : null,
    episodeWidth: episode?.clientWidth,
    controls: buttons.length,
    blocked,
    topHeight: top.offsetHeight,
    overflow: Math.max(0, top.scrollWidth - top.clientWidth),
    imageWidth: pick('.vp-picture')?.offsetWidth,
  }
}
const shot = async (name) => {
  await p.mouse.move(5, 5)
  await p.screenshot({ path: join(out, name + '.png') })
}
const expected = (v, kind) => v === 'a' || (v === 'c' && kind !== 'full')
const steps = []
async function step(label, fn = () => click(label)) {
  await fn()
  steps.push(label)
}
async function returnHome(v, kind) {
  steps.length = 0
  if (expected(v, kind))
    await step('返回工作台', () => p.getByTitle('返回工作台', { exact: true }).click())
  else {
    if (kind.startsWith('focus')) await step('退出专注')
    if (kind !== 'full' && kind !== 'focus-full') await step('展开侧栏')
    await step('首页')
  }
  await q('.composer textarea').waitFor()
  return steps.slice()
}
async function current() {
  return {
    id: await id(),
    draft: await q('.composer textarea').inputValue(),
    title: await q('.top strong').allInnerTexts(),
    home: await q('.welcome').isVisible(),
  }
}
try {
  for (const scene of ['chat', 'long']) {
    await start(scene, 'a')
    for (const [w, h] of sizes) {
      await screen(w, h)
      for (const kind of ['full', 'compact', 'focus']) {
        await mode(kind)
        for (const v of 'abc') {
          await variant(v)
          const r = await p.evaluate(read)
          assert.equal(r.returnWidth > 0, expected(v, kind))
          assert.equal(r.separator, v === 'a')
          assert.equal(r.controls, 10)
          assert.equal(r.overflow, 0)
          assert.deepEqual(r.blocked, [])
          layout.push({ scene, w, h, kind, v, ...r })
          if ([775, 1280].includes(w)) {
            const key = [scene, w, kind, v].join('-')
            await shot(key)
            await q('.vp-top').screenshot({ path: join(out, key + '-bar.png') })
          }
        }
      }
      console.log(scene, w, layout.length)
      save()
    }
  }
  await screen(1280, 800)
  for (const scene of ['chat', 'draft', 'empty']) {
    for (const kind of ['full', 'compact', 'focus', 'focus-full']) {
      for (const v of 'abc') {
        await start(scene, v, true)
        const field = q('.composer textarea')
        if (scene === 'chat') await field.fill('先保留这句')
        const before = await current()
        if (scene === 'chat') assert.deepEqual(before.title, [threads[0]])
        if (scene === 'draft') assert.equal(before.draft, '等列车停稳，再切到站台。')
        if (scene === 'empty') assert(before.home && !before.draft)
        await open(scene)
        const edit = p.getByLabel(scene === 'empty' ? '剧名' : '镜头名称', { exact: true })
        if (scene !== 'empty') {
          await p.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
          await click('定位镜头 3')
          await p.getByLabel('定位帧').press('PageUp')
        }
        await edit.fill('未保存示例')
        await edit.press('ArrowLeft')
        assert.equal(new URL(p.url()).searchParams.get('variant'), v)
        await mode(kind)
        const status = await p.evaluate(state)
        if (scene !== 'empty') {
          assert.equal(status.dirty, '未保存')
          assert.equal(status.frame, '12')
        }
        if (scene === 'empty') {
          await shot('empty-' + kind + '-' + v)
          if (kind === 'compact') {
            await click('查看对话')
            await p.getByText('当前工作区暂无对话').waitFor()
            await p.keyboard.press('Escape')
          }
        }
        if (kind.startsWith('focus')) {
          await p.keyboard.press('Escape')
          await q(kind === 'focus' ? '.compactNav' : '.wordmark').waitFor()
          assert.equal(await q('footer').getAttribute('data-page'), 'video')
          await click('专注模式')
        }
        const path = await returnHome(v, kind)
        assert.deepEqual(await current(), before)
        await open(scene)
        assert.equal(await edit.inputValue(), '未保存示例')
        assert.deepEqual(await p.evaluate(state), status)
        routes.push({ scene, kind, v, path, sameThread: true, draft: before.draft, edit: status })
        save()
      }
      console.log(scene, kind, routes.length)
    }
  }
  // Direct actions must keep their original meaning. Use a clean project to compare task costs.
  for (const v of 'abc')
    for (const kind of ['full', 'compact', 'focus']) {
      await start('chat', v)
      await mode(kind)
      const original = await id()
      async function leaveFocus() {
        steps.length = 0
        if (kind.startsWith('focus')) await step('退出专注')
      }
      await leaveFocus()
      if (kind !== 'full') await step('查看对话')
      await step(threads[1])
      await p.getByText('保留站台的冷色，用橙色车灯勾出轮廓。').waitFor()
      assert.notEqual(await id(), original)
      const conversation = steps.slice()
      await open('chat')
      await mode(kind)
      await leaveFocus()
      await step('素材')
      await p.getByText('当前工作区还没有已发布的产物。').waitFor()
      const assets = steps.slice()
      await open('chat')
      await mode(kind)
      await leaveFocus()
      await step('切换工作区')
      await step('一滴')
      await step('雨过天晴', () => q('.workspaceItem').getByText('雨过天晴').click())
      await q('.vp-top').getByText('雨过天晴').waitFor()
      other.push({ v, kind, conversation, assets, cross: steps.slice() })
      save()
    }
  await start('chat', 'b')
  await click('收起侧栏')
  const prior = await id()
  await click('新对话')
  await q('.welcome').waitFor()
  assert.notEqual(await id(), prior)
  await start('chat', 'c')
  await click('专注模式')
  await p.keyboard.press('Meta+k')
  await q('dialog input').fill('留灯')
  await q('dialog .result').first().click()
  await p.getByText(/从第二集第三镜开始/).waitFor()
  assert.equal(await id(), 'thread-0')
  await start('chat', 'c')
  await p.getByLabel('镜头名称', { exact: true }).fill('取消后保留')
  await click('切换工作区')
  p.once('dialog', (d) => d.dismiss())
  await click('一滴')
  assert.equal(await p.getByLabel('镜头名称', { exact: true }).inputValue(), '取消后保留')
  await p.keyboard.press('ArrowRight')
  assert.equal(new URL(p.url()).searchParams.get('variant'), 'a')
  await p.getByTitle('上一方案').click()
  assert.equal(new URL(p.url()).searchParams.get('variant'), 'c')
  await p.reload()
  await q('.vp-picture').waitFor()
  assert.equal(await q('footer').getAttribute('data-variant'), 'c')
  await p.getByTitle('重置当前场景').click()
  await q('.vp-picture').waitFor()
  assert.equal(await p.getByLabel('镜头名称', { exact: true }).inputValue(), '末班车进站')
  assert.deepEqual(errors, [])
  console.log('PASS', layout.length, routes.length, other.length)
} catch (e) {
  console.log(p.url(), errors, (await q('body').innerText()).slice(0, 450))
  await shot('failure')
  throw e
} finally {
  save()
  await b.close()
}
