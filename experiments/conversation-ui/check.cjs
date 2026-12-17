// Run with node experiments/conversation-ui/check.cjs from the repository root.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    const p = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
    p.setDefaultTimeout(3200)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    const loc = (q) => p.locator(q),
      control = (a) => loc('[data-act="' + a + '"]').first(),
      click = (a) => control(a).click()
    const text = loc('textarea'),
      input = loc('.tools input[type=number]')
    const ask = async (msg) => {
      await text.fill(msg)
      await text.press('Enter')
    }
    const expectValue = async (v) => assert.equal(await input.inputValue(), String(v))
    const url = pathToFileURL(path.join(__dirname, 'index.html')).href
    // Measure only the portions within the scroll container, after the first proposal.
    for (const [width, height] of [
      [1366, 860],
      [1280, 720],
      [1024, 768],
    ]) {
      await p.setViewportSize({ width, height })
      for (const layout of 'abc') {
        await p.goto(url + '?variant=' + layout)
        const lineWidth = Math.round((await text.boundingBox()).width)
        const start = (await text.boundingBox()).x
        await click('three')
        await loc('.spin').waitFor()
        await loc('.review').waitFor()
        const metrics = await p.evaluate(() => {
          const rect = (q) => document.querySelector(q).getBoundingClientRect()
          const fullyVisible = (q, root) => {
            const a = rect(q),
              b = rect(root)
            return a.y >= b.y - 1 && a.bottom <= b.bottom + 1 && a.x >= b.x - 1 && a.right <= b.right + 1
          }
          const f = rect('.frame')
          return {
            preview: [Math.round(f.width), Math.round(f.height)],
            frame: fullyVisible('.frame', document.querySelector('.inline') ? '.scroll' : '.work'),
            request: fullyVisible('.mine', '.scroll'),
            approval: fullyVisible('[data-act=approve]', '.scroll'),
            overflow: [...document.querySelectorAll('#app,.scroll,.work,.composer,.review')].some(
              (el) => el.scrollWidth > el.clientWidth + 1,
            ),
          }
        })
        console.log(width, height, layout, {
          lineWidth,
          shift: Math.round((await text.boundingBox()).x - start),
          ...metrics,
        })
        assert(metrics.frame && metrics.approval && !metrics.overflow)
        assert(await control('freeze').isDisabled())
        if (width !== 1280) continue
        await click('raw')
        const pixels = await loc('.frame img').evaluateAll(async (imgs) =>
          Promise.all(
            imgs.map(async (img) => {
              await img.decode()
              const c = document.createElement('canvas')
              c.width = c.height = 16
              const ctx = c.getContext('2d')
              ctx.drawImage(img, 0, 0)
              return [...new Set(ctx.getImageData(0, 0, 16, 16).data.filter((_, i) => i % 4 === 0))]
            }),
          ),
        )
        assert.deepEqual(pixels, [[150], [50]])
        await click('raw')
        await loc('#compare').press('ArrowRight')
        assert.equal(await loc('#compare').inputValue(), '51')
        await click('approve')
        await expectValue(3)
        await ask('再亮一点')
        await loc('.review').waitFor()
        await expectValue(4)
        await click('cancel')
        await expectValue(3)
        await input.fill('2')
        await click('discard')
        await expectValue(3)
        await loc('.tools input[type=range]').press('ArrowLeft')
        await click('keep')
        await expectValue(2)
        await click('freeze')
        await click('gzip')
        await click('pack')
        await click('assets')
        assert.match(await loc('dialog').innerText(), /V1[\s\S]*亮度 2[\s\S]*6 级/)
        await click('dismiss')
        await click('focus')
        await p.keyboard.press('Escape')
        await expectValue(2)
      }
    }
    await p.goto(url)
    await text.fill('把亮度调到 3')
    await text.press('ArrowLeft')
    assert(p.url().endsWith('variant=c'))
    await click('next')
    assert.equal(await text.inputValue(), '把亮度调到 3')
    await p.keyboard.press('ArrowLeft')
    assert(p.url().endsWith('variant=c'))
    await click('save')
    await click('send')
    await click('cancel')
    await p.waitForTimeout(1200)
    assert.equal(await loc('.review').count(), 0)
    await expectValue(1)
    await ask('亮度 5')
    await loc('.spin').waitFor({ state: 'detached' })
    assert.match(await loc('.stream').innerText(), /1–4/)
    await ask('提亮一点')
    await loc('.review').waitFor()
    await click('prev')
    assert(await control('approve').isVisible())
    await ask('改为亮度 3')
    await loc('.review').waitFor()
    await expectValue(3)
    await click('assets')
    await loc('dialog [data-act=pick1]').click()
    assert.equal(await loc('.review').count(), 0)
    await expectValue(1)
    await ask('提亮一点')
    await loc('.review').waitFor()
    await click('remember')
    await expectValue(1)
    await click('reuse')
    await click('use')
    await expectValue(2)
    await click('settings')
    await click('switchpi')
    await click('dismiss')
    await ask('再亮一点')
    assert(await loc('dialog').isVisible())
    await click('dismiss')
    await input.fill('3')
    await click('keep')
    await expectValue(3)
    await click('reset')
    await click('resetYes')
    await expectValue(1)
    await p.reload()
    assert(p.url().endsWith('variant=b'))
    await p.clock.install()
    await ask('把亮度调到 3')
    await p.clock.fastForward(1300)
    await loc('.review').waitFor()
    await p.clock.fastForward(61000)
    assert.match(await loc('.stream').innerText(), /已过期/)
    assert.equal(await loc('.review').count(), 0)
    await expectValue(1)
    // Simulated farm scene. Check actual canvas changes and isolate two editable objects.
    await p.goto(url + '?variant=c')
    await p.setViewportSize({ width: 1280, height: 720 })
    await ask('做一个农场小游戏')
    const field = loc('#field')
    const pixels = () => field.evaluate((c) => c.toDataURL())
    await click('farmCrop0')
    assert.match(await loc('.fieldZone').innerText(), /1 \/ 6/)
    await click('farmA')
    await ask('喷水更自然')
    await click('farmStop')
    await p.clock.fastForward(1100)
    assert.equal(await loc('#fps').count(), 0)
    await click('farmMake')
    await p.clock.fastForward(1100)
    assert.equal(await loc('#fps').inputValue(), '12')
    await ask('第二个慢一点')
    await p.clock.fastForward(1100)
    assert.equal(await loc('#fps').inputValue(), '9')
    assert.match(await loc('.choices .on').innerText(), /跃动/)
    await loc('#fps').press('ArrowLeft')
    await click('farmPause')
    const edited = await pixels()
    await control('farmHold').hover()
    await p.mouse.down()
    await p.clock.fastForward(80)
    assert.notEqual(await pixels(), edited)
    await p.mouse.up()
    await p.clock.fastForward(80)
    assert.equal(await pixels(), edited)
    await click('farmBack')
    await click('farmB')
    assert.equal(await loc('#fps').count(), 0)
    await click('farmMake')
    await click('farmClear')
    await p.clock.fastForward(1100)
    await click('farmB')
    assert.equal(await loc('#fps').count(), 0)
    await click('farmBack')
    await click('farmA')
    await ask('调到 25 fps')
    assert.match(await loc('.stream').innerText(), /1–24/)
    for (const mode of ['v0', 'v1', 'v2']) {
      await click(mode)
      assert.equal(await loc('#fps').inputValue(), '8')
      assert.equal(await field.getAttribute('width'), '176')
    }
    await click('farmReview')
    assert.match(await loc('dialog').innerText(), /洒水器 A[\s\S]*8 fps/)
    await click('dismiss')
    await click('farmReview')
    await click('farmApply')
    assert.equal(await field.getAttribute('width'), '352')
    assert.match(await loc('.fieldZone').innerText(), /1 \/ 6/)
    await click('farmB')
    assert.equal(await loc('[data-act=farmUndo]').count(), 0)
    await click('farmBack')
    await click('farmA')
    await click('farmUndo')
    assert.match(await loc('.farmControls').innerText(), /原版/)
    await click('open')
    await expectValue(1)
    await click('farmOpen')
    assert.match(await loc('.fieldZone').innerText(), /1 \/ 6/)
    await click('reset')
    await click('resetYes')
    assert.equal(await field.count(), 0)

    assert.deepEqual(errors, [])
    console.log('Passed offline UI walkthrough and failure cases')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
