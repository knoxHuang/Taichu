import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const out = fs.mkdtempSync('/tmp/taichu-workspace-ui-')
console.log(out)
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const p = await browser.newPage({ offline: true })
p.setDefaultTimeout(2500)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const q = (s) => p.locator(s)
const shot = (name) => p.screenshot({ path: join(out, name + '.png') })
const sample = (sc) => p.selectOption('footer select', sc)
const a = (id, root = '') => q(root + ' [data-act="' + id + '"]')
let clicks = []
const click = async (id, root = '') => {
  const b = a(id, root)
  const text = await b.innerText()
  const title = await b.getAttribute('title')
  await b.click()
  clicks.push(text || title || id)
}
const name = () => q('aside .wsline .cut').first().innerText()
const task = async (operation) => {
  clicks = []
  await operation()
  return clicks.slice()
}
const goto = (v, sc) =>
  p.goto(new URL('index.html?variant=' + v + '&sample=' + sc, import.meta.url).href)
const inFrame = (selector) =>
  q(selector).evaluateAll(
    (elements) =>
      elements.filter((el) => {
        const b = el.getBoundingClientRect()
        return [b.top + 1, b.bottom - 1].every((y) =>
          el.contains(document.elementFromPoint(b.x + b.width / 2, y)),
        )
      }).length,
  )
async function fit() {
  const failures = await q(
    'body,#app,.shell,header,main,aside,.scroller,.picker,.sheet,.workspaceArea,.wsline,.groupHead,.nodes,footer,.compare .columns',
  ).evaluateAll((el) =>
    el
      .filter(
        (n) =>
          n.scrollWidth > n.clientWidth + 1 ||
          (!n.closest('.scroller .nodes') &&
            (n.getBoundingClientRect().bottom > innerHeight + 1 ||
              n.getBoundingClientRect().top < -1)),
      )
      .map((n) => [n.className, n.scrollWidth - n.clientWidth]),
  )
  assert.deepEqual(failures, [])
}
const results = []
try {
  for (const [width, height] of [
    [775, 540],
    [1100, 720],
    [1280, 800],
  ]) {
    await p.setViewportSize({ width, height })
    for (const v of 'abc') {
      const change = v === 'c' ? 'pop:switch' : 'pop:all'
      const add = { a: 'pop:all', b: 'pop:manage', c: 'pop:add' }[v]
      const other = async (id) => {
        if (v !== 'b') await click(change, 'aside')
        await click('switch:' + id, v === 'b' ? 'aside' : '.picker')
      }
      const row = { width, height, v }
      console.log('Window', width, v)
      await goto(v, 'only')
      assert.equal(await name(), '留灯')
      assert.equal(await q('.nodes').innerText(), '短剧工程')
      assert.equal(await q('.nodes .noData').count(), 0)
      await shot(width + '-' + v + '-only')
      if (v === 'a') {
        await click('pop:all', 'aside')
        assert.doesNotMatch(await q('.picker').innerText(), /留灯/)
        await p.keyboard.press('Escape')
      }
      row.fold = await task(async () => {
        await click('toggle', 'aside')
        assert.equal(await q('aside .nodes').count(), 0)
        assert.match(await q('aside .noData').innerText(), /短剧工程/)
        assert.equal(await name(), '留灯')
        assert.equal(await q('.picker').count(), 0)
        await click('toggle', 'aside')
        assert.equal(await q('aside .nodes').innerText(), '短剧工程')
      })
      await click('video', '.nodes')
      assert.equal(await q('main h1').innerText(), '短剧工程')
      await click('nav:home', 'main')
      await sample('empty')
      if (v === 'c') {
        await click('sheet:compare')
        await shot(width + '-compare-empty')
        await p.keyboard.press('Escape')
      }
      assert.match(await q('aside').innerText(), /暂无对话或工程/)
      assert.equal(await q('aside .nodes, aside [data-act=toggle]:enabled').count(), 0)
      await shot(width + '-' + v + '-empty')
      await click('video', 'aside')
      assert.equal(await q('main h1').innerText(), '开始一部短剧')
      await click('nav:home', 'main')
      await q('.composer textarea').fill('本地草稿')
      assert.match(await q('.nodes').innerText(), /本地草稿/)
      await q('.composer textarea').fill('')
      assert.equal(await q('aside .nodes').count(), 0)
      await sample('chat')
      assert.equal(await q('.nodes button').count(), 3)
      assert.equal(await a('video', '.nodes').count(), 0)
      await click('nav:1', '.nodes')
      assert.equal(await q('main h2').innerText(), '车站的灯光与构图')
      await sample('mixed')
      row.project = await task(async () => {
        await click('video', '.nodes')
      })
      assert.equal(await q('main h1').innerText(), '末班车')
      assert.match(await q('main').innerText(), /音轨.wav/)
      await click('nav:home', 'main')
      await click('nav:assets', '.nodes')
      assert.match(await q('main').innerText(), /对白清单.txt/)
      assert.doesNotMatch(await q('main').innerText(), /音轨.wav/)
      await sample('unknown')
      assert.match(await q('aside').innerText(), /工程状态未知/)
      assert.doesNotMatch(await q('aside').innerText(), /暂无对话或工程/)
      await sample('many')
      if (v === 'c') {
        await click('sheet:compare')
        await fit()
        await shot(width + '-compare')
        await click('cancel')
      }
      await fit()
      // Run with and without the lab toolbar to isolate its effect on usable height.
      const productionHeight = async () => {
        await p
          .addStyleTag({ content: 'footer{display:none!important}' })
          .then((tag) => tag.evaluate((el) => (el.id = 'hideControls')))
        const actual = await q('#app').evaluate((el) => el.clientHeight)
        assert.equal(actual, height)
        const metrics = {
          content: await inFrame('aside .nodes button'),
          others: await inFrame('aside .moreRows button'),
          access: await inFrame(
            v === 'b'
              ? 'aside [data-act="switch:2"]'
              : v === 'a'
                ? 'aside .switcher'
                : 'aside [data-act="pop:switch"]',
          ),
        }
        await q('#hideControls').evaluate((el) => el.remove())
        return metrics
      }
      row.full = await productionHeight()
      row.visibleOther = await inFrame('aside .moreRows button')
      row.visibleContent = await inFrame('aside .nodes button')
      await shot(width + '-' + v + '-many')
      await q('textarea').fill('仅留在留灯')
      await q('textarea').press('ArrowLeft')
      assert.equal(new URL(p.url()).searchParams.get('variant'), v)
      row.roundtrip = await task(async () => {
        await other(2)
        assert.equal(await name(), '一滴')
        assert.equal(await q('textarea').inputValue(), '')
        assert.equal(await a('video', '.nodes').count(), 0)
        await other(1)
        assert.equal(await name(), '留灯')
        assert.equal(await q('textarea').inputValue(), '仅留在留灯')
      })
      assert.equal(await q('footer .count').innerText(), row.roundtrip.length + ' 次点击')
      const manage = { a: 'pop:all', b: 'pop:manage', c: 'pop:more' }[v]
      await click(manage, 'aside')
      await click('sheet:records', '.picker')
      assert.match(await q('.sheet').innerText(), /对白清单.txt/)
      await p.keyboard.press('Escape')
      await click('collapse')
      assert.equal(await q('aside').count(), 0)
      assert.match(await q('header').innerText(), /留灯/)
      await click('pop:all', 'header')
      assert.doesNotMatch(await q('.picker').innerText(), /留灯/)
      await q('.picker input').fill('找不到')
      assert(await q('.picker .none').isVisible())
      await q('.picker input').fill('一滴')
      await q('.picker input').press('ArrowRight')
      await click('switch:2', '.picker')
      assert.match(await q('header').innerText(), /一滴/)
      await click('collapse')
      assert.equal(await name(), '一滴')
      await other(1)
      if (v === 'c') {
        await click('pop:more')
        await shot(width + '-more')
        await p.keyboard.press('Escape')
      }
      row.create = await task(async () => {
        await click(add, 'aside')
        await fit()
        await click('sheet:new')
        await q('#newname').fill('山腰')
        await click('create')
      })
      assert.equal(await name(), '山腰')
      assert.match(await q('aside').innerText(), /暂无对话或工程/)
      await click(add, 'aside')
      await click('sheet:new')
      await click('create')
      assert.match(await q('.bad').innerText(), /有效/)
      await q('#newname').fill('留灯')
      await click('create')
      assert.match(await q('.bad').innerText(), /已存在/)
      await click('cancel', '.actions')
      assert.equal(await name(), '山腰')
      await click(add, 'aside')
      await click('sheet:local')
      await click('open:2')
      assert.match(await q('.bad').innerText(), /清单/)
      await click('cancel', '.actions')
      assert.equal(await name(), '山腰')
      row.local = await task(async () => {
        await click(add, 'aside')
        await click('sheet:local')
        await click('open:1')
      })
      assert.equal(await name(), '纸船')
      await click('video', '.nodes')
      await q('textarea').fill('未保存的台词')
      await click('nav:home', 'main')
      await other(1)
      await q('.sheet').getByText('切换工作区？').waitFor()
      await click('cancel', '.actions')
      assert.equal(await name(), '纸船')
      await click('video', '.nodes')
      assert.equal(await q('textarea').inputValue(), '未保存的台词')
      await click('nav:home', 'main')
      await other(1)
      await click('confirm')
      assert.equal(await name(), '留灯')
      await click('nav:manage', 'aside')
      await click('enable')
      assert(await a('video', '.nodes').isDisabled())
      await click('enable')
      assert(await a('video', '.nodes').isEnabled())
      await sample('long')
      await fit()
      row.fullLong = await productionHeight()
      row.longVisible = await inFrame('aside .nodes button')
      row.longOther = await inFrame('aside .moreRows button')
      await click('nav:29', '.nodes')
      assert.equal(await inFrame('aside .nodes .selected'), 1)
      assert.equal(await inFrame('aside .wsline .name'), 1)
      await shot(width + '-' + v + '-long')
      await fit()
      await click('collapse')
      await fit()
      await click('pop:all', 'header')
      await fit()
      await click('switch:0')
      assert.match(await q('header').innerText(), /临时对话/)
      await click('collapse')
      assert.equal(await a('video', 'aside').count(), 0)
      await click('reset')
      await p.keyboard.press('ArrowRight')
      assert.equal(new URL(p.url()).searchParams.get('variant'), 'abc'[('abc'.indexOf(v) + 1) % 3])
      await click('prev')
      await p.reload()
      assert.equal(new URL(p.url()).searchParams.get('variant'), v)
      assert.equal(await q('select').inputValue(), 'long')
      assert.equal(
        await q('.choices .selected')
          .innerText()
          .then((t) => t[0]),
        v.toUpperCase(),
      )
      results.push(row)
      fs.writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2))
    }
  }
  assert.deepEqual(errors, [])
  console.table(
    results.map((r) => ({
      width: r.width,
      v: r.v,
      content: r.visibleContent,
      other: r.visibleOther,
      long: r.longVisible,
      longOther: r.longOther,
      switch: r.roundtrip.length,
      create: r.create.length,
      open: r.local.length,
      full: r.full.content,
      otherFull: r.full.others,
      accessLong: r.fullLong.access,
    })),
  )
} catch (e) {
  console.log(errors, p.url(), await q('body').innerText())
  await shot('failure')
  throw e
} finally {
  await browser.close()
}
