import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const out = fs.mkdtempSync('/tmp/taichu-game-layout-')
console.log(out)
const url = new URL('workbench.html', import.meta.url).href
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
try {
  const p = await browser.newPage({ offline: true })
  p.setDefaultTimeout(3500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (selector) => p.click(selector)
  const read = (selector) => p.textContent(selector)
  const act = (selector) => p.getAttribute(selector, 'aria-pressed')
  const layout = async (v) => {
    await click('[data-layout=' + v + ']')
    assert.equal(await act('[data-layout=' + v + ']'), 'true')
  }
  const fit = async () =>
    p.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const el = (s) => document.querySelector(s)
      const box = (s) => el(s).getBoundingClientRect()
      const bad = [
        'body',
        'header',
        'footer',
        '#game',
        '#chat',
        '#events',
        '.tools',
        '#deck',
        '#thread',
        '#caption',
        '.bar',
        '#composeWrap',
      ].filter((s) => el(s).scrollWidth > el(s).clientWidth + 1)
      return {
        w: Math.round(box('canvas').width),
        h: Math.round(box('canvas').height),
        chat: Math.round(box('#chat').width),
        nav: Math.round(box('aside').width),
        button: Math.round(box('#left').width),
        order: box('#game').x < box('#chat').x ? 'scene' : 'chat',
        bad,
      }
    })
  const data = []
  for (const [width, height] of [
    [775, 540],
    [1024, 768],
    [1280, 800],
    [1440, 900],
    [1920, 1080],
  ]) {
    await p.setViewportSize({ width, height })
    await p.goto(url + '?variant=a')
    const row = {}
    for (const v of ['a', 'b', 'c']) {
      await layout(v)
      const dims = await fit()
      row[v] = dims
      assert.equal(dims.order, v === 'b' ? 'chat' : 'scene')
      assert.deepEqual(dims.bad, [], width + ' ' + v + ' overflow ' + dims.bad)
      assert.ok(Math.abs(dims.w / dims.h - 16 / 9) < 0.02)
      await p.screenshot({ path: out + '/' + width + '-' + v + '.png' })
    }
    assert.equal(row.a.w, row.b.w)
    assert.equal(row.a.chat, row.b.chat)
    assert.ok(row.c.w < row.a.w)
    await layout('a')
    if (width >= 1100) {
      await click('#navToggle')
      row.slim = await fit()
    }
    await click('#focus')
    row.focus = await fit()
    assert.equal(row.focus.chat, 0)
    assert.ok(row.focus.w >= row.a.w)
    await p.keyboard.press('Escape')
    assert.equal(await act('#focus'), 'false')
    console.log(width, JSON.stringify(row))
    data.push({ width, height, ...row })
  }
  fs.writeFileSync(out + '/sizes.json', JSON.stringify(data))
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.goto(url + '?variant=b')
  await click('[data-time="19"]')
  await click('#right')
  await click('#attach')
  await p.fill('#draft', '看看这个弹板')
  await p.keyboard.press('ArrowLeft')
  assert.equal(await act('[data-layout=b]'), 'true')
  await click('#forward')
  assert.equal(await act('[data-layout=c]'), 'true')
  assert.match(await read('#chip'), /右侧弹板.*候选.*19/)
  assert.equal(await p.inputValue('#draft'), '看看这个弹板')
  await click('#showBell')
  assert.match(await read('#step'), /25/)
  assert.equal(await p.isVisible('#bell'), true)
  await click('#send')
  assert.match(await read('#more'), /19 步.*右侧.*360/)
  await p.fill('#draft', '  ')
  assert.ok(await p.isDisabled('#send'))
  await p.fill('#draft', '为什么')
  await click('#send')
  assert.match(await read('#more'), /请先暂停/)
  await click('#keep')
  await layout('b')
  assert.match(await read('#state'), /本页已保留/)
  await click('#keep')
  assert.match(await read('#state'), /未保存/)
  await click('#play')
  assert.ok(await p.isHidden('#left'))
  await p.waitForFunction(() => document.querySelector('#time').value === '80')
  await click('#replay')
  await click('#play')
  assert.ok(await p.isVisible('#left'))
  await click('#studyButton')
  assert.ok(await p.isVisible('dialog'))
  assert.equal(await p.locator('#thumbs img').count(), 3)
  const actual = await p
    .locator('#body table')
    .last()
    .locator('tbody tr')
    .evaluateAll((rows) => rows.map((row) => Array.from(row.cells, (c) => c.textContent)))
  assert.deepEqual(
    actual,
    data.map((d) => [d.width + '×' + d.height, ...[d.a, d.c, d.focus].map((v) => v.w + '×' + v.h)]),
  )
  await p.screenshot({ path: out + '/study.png' })
  await p.keyboard.press('Escape')
  await click('#back')
  await p.keyboard.press('ArrowLeft')
  assert.equal(await act('[data-layout=c]'), 'true')
  await p.reload()
  assert.equal(await act('[data-layout=c]'), 'true')
  const before = await fit()
  await p.press('.split', 'ArrowRight')
  assert.equal((await fit()).chat, before.chat - 16)
  await p.dblclick('.split')
  assert.equal((await fit()).chat, before.chat)
  await click('#reset')
  assert.equal(await act('[data-layout=a]'), 'true')
  assert.match(await read('#chip'), /左侧弹板.*28/)
  await p.setViewportSize({ width: 390, height: 760 })
  await p.reload()
  assert.deepEqual((await fit()).bad, [])
  await click('#mobileCompare')
  assert.equal(await p.locator('#thumbs img').count(), 3)
  await click('#close')
  await click('#attach')
  assert.ok(await p.isVisible('#draft'))
  await click('#showBase')
  assert.ok(await p.isVisible('canvas'))
  await click('#studyButton')
  assert.ok(await p.isVisible('#body'))
  await click('#close')
  await p.goto(new URL('../../docs/GamePack-map.html', import.meta.url).href)
  await click('[href="../experiments/gamepack/workbench.html"]')
  await p.waitForSelector('#screen')
  assert.deepEqual(errors, [])
  console.log('interaction, references, keyboard, replay, reopening, reset and mobile checks passed')
} finally {
  await browser.close()
}
