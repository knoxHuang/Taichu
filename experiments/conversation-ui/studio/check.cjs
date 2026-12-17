const { chromium } = require('playwright-core')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    const p = await b.newPage({
      offline: true,
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    })
    const errors = []
    p.on('pageerror', (e) => {
      console.error(e)
      errors.push(e.message)
    })
    p.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    p.setDefaultTimeout(3200)
    const loc = (q) => p.locator(q),
      action = (a) => loc('[data-act="' + a + '"]').first(),
      hit = (a) => action(a).click()
    await p.goto(pathToFileURL(resolve(process.argv[2])).href)
    await p.waitForFunction(() =>
      document
        .querySelector('.graph canvas')
        ?.getContext('2d')
        .getImageData(0, 0, 480, 144)
        .data.some((x) => x),
    )
    for (const [width, height] of [
      [1586, 992],
      [1280, 720],
      [1024, 768],
      [1440, 900],
    ]) {
      await p.setViewportSize({ width, height })
      const bounds = await p.evaluate(() => {
        const ok = (selector) => {
          const element = document.querySelector(selector),
            r = element.getBoundingClientRect()
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return r.width > 0 && r.bottom < innerHeight && element.contains(top)
        }
        return [
          '.lens .tile',
          '#level',
          'textarea',
          '[data-act=send]',
          '[data-act=freeze]',
          '[data-act=take4]',
        ].filter((s) => !ok(s))
      })
      console.log(width, height, bounds)
      assert.deepEqual(bounds, [])
    }
    await hit('three')
    await hit('cancel')
    await p.waitForTimeout(1250)
    assert.equal(await loc('#number').inputValue(), '2')
    await loc('textarea').fill('把亮度调到 3')
    await hit('send')
    await action('approve').waitFor()
    await loc('#compare').press('ArrowRight')
    assert.equal(await loc('#compare').inputValue(), '51')
    await hit('approve')
    assert.equal(await loc('#number').inputValue(), '3')
    await hit('take1')
    await hit('discard')
    assert.equal(await loc('#number').inputValue(), '3')
    await loc('#level').press('ArrowLeft')
    await hit('keep')
    await hit('freeze')
    await action('ref0').waitFor()
    await hit('gzip')
    await hit('pack')
    await hit('assets')
    assert.match(await loc('dialog').innerText(), /6 级/)
    await hit('dismiss')
    await hit('tab1')
    await hit('grid')
    await hit('pick1')
    assert.match(await loc('.playbar').innerText(), /落日灯塔/)
    await hit('find')
    await loc('#query').fill('信使')
    assert.equal(await loc('dialog .art:visible').count(), 1)
    await loc('dialog [data-act=pick5]').click()
    assert.equal(await loc('#number').inputValue(), '2')
    await hit('focus')
    await p.keyboard.press('Escape')
    await hit('farmOpen')
    await hit('farmA')
    await hit('farmMake')
    await loc('#fps').waitFor()
    await hit('farm1')
    await hit('farmReview')
    await hit('farmApply')
    await hit('farmUndo')
    await hit('tab0')
    await hit('studioHome')
    await loc('.landing textarea').fill('把亮度调到 3')
    await loc('.landing textarea').press('Enter')
    await action('approve').waitFor()
    await hit('cancel')
    await hit('v0')
    await hit('take4')
    await hit('discard')
    await hit('v1')
    await p.reload()
    assert(p.url().endsWith('variant=b'))
    await hit('v2')
    await hit('settings')
    await hit('switchassist')
    await hit('dismiss')
    await hit('three')
    assert(await loc('dialog').isVisible())
    await hit('dismiss')
    await hit('reset')
    await hit('resetYes')
    assert.equal(await loc('#number').inputValue(), '2')
    assert.deepEqual(errors, [])
    console.log('Offline UI walkthrough completed')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
