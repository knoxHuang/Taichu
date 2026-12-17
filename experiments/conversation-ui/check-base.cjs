const { chromium } = require('playwright-core')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    const p = await browser.newPage({ offline: true })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    p.setDefaultTimeout(2200)
    const loc = (q) => p.locator(q),
      click = (a) =>
        loc('[data-do="' + a + '"]:visible')
          .first()
          .click()
    const txt = loc('textarea')
    await p.goto(pathToFileURL(resolve(process.argv[2])).href)
    for (const [width, height] of [
      [1586, 992],
      [1440, 900],
      [1280, 720],
      [1024, 660],
      [390, 844],
    ]) {
      await p.setViewportSize({ width, height })
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
      for (const q of ['#mode', 'textarea', '[data-do=submit]', '#actions [data-do=create]']) {
        const b = await loc(q).boundingBox()
        assert(b.x >= 0 && b.x + b.width <= width && b.y + b.height <= height)
      }
      console.log('layout', width, height)
    }
    await p.setViewportSize({ width: 1280, height: 720 })
    assert.doesNotMatch(await loc('body').innerText(), /游戏|视频|风景|农场|特写|Pi|时间线|画布|预览|素材/)
    await click('packs')
    assert.match(await loc('dialog').innerText(), /尚未接入能力包/)
    assert.doesNotMatch(await loc('dialog').innerText(), /@X/)
    await click('close')
    await click('records')
    assert.match(await loc('dialog').innerText(), /暂无保存记录/)
    await click('close')
    await click('spaces')
    assert.match(await loc('dialog').innerText(), /暂无工作区/)
    await click('close')
    await click('submit')
    assert.equal(await loc('.turn').count(), 0)
    await txt.fill('帮我生成一份作品')
    await txt.press('Enter')
    assert.match(await loc('#messages').innerText(), /未生成或修改/)
    await click('saveMsg')
    await loc('#name').fill('测试一')
    await loc('#name').press('Enter')
    await click('records')
    assert.equal(await loc('.saved').textContent(), '帮我生成一份作品')
    await click('close')
    await click('menu')
    await click('draft')
    await txt.fill('目标二')
    await txt.press('Meta+s')
    await click('records')
    assert.equal(await loc('.saved').textContent(), '目标二')
    assert.equal(await loc('dialog .item').count(), 2)
    await click('close')
    await click('spaces')
    await click('create')
    await loc('#name').fill('测试一')
    await loc('#name').press('Enter')
    assert.match(await loc('#invalid').innerText(), /同名/)
    await loc('#name').fill('测试二')
    await loc('#name').press('Enter')
    assert.equal(await txt.inputValue(), '')
    assert.equal(await loc('.turn').count(), 0)
    await click('spaces')
    await click('open')
    assert.equal(await txt.inputValue(), '目标二')
    await click('newChat')
    await click('confirmNew')
    await click('records')
    assert.equal(await loc('.saved').textContent(), '目标二')
    await click('close')
    await click('settings')
    await click('reset')
    await click('clear')
    await click('spaces')
    assert.match(await loc('dialog').innerText(), /暂无工作区/)
    await p.reload()
    assert.equal(await loc('#spaceName').innerText(), '未打开工作区')
    assert.deepEqual(errors, [])
    console.log('Offline empty workbench verified')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
