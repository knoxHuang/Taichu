const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'),
  assert = require('node:assert/strict'),
  { pathToFileURL } = require('node:url')
const path = require('node:path')
;(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      reducedMotion: 'reduce',
      offline: true,
    })
    const loc = (s) => page.locator(s),
      errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) errors.push(r.url())
    })
    await page.goto(
      pathToFileURL(path.resolve(process.argv[2], 'docs/Taichu-architecture-map.html')).href,
    )
    console.log(await page.title(), await page.evaluate(() => document.body.scrollWidth))
    const modules = loc('#current [data-id]')
    assert.equal(await modules.count(), 13)
    assert.equal(await loc('.choices button').count(), 4)
    for (const button of await loc('.choices button').all()) {
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert.ok(await loc('#walk [data-open]').count())
    }
    await modules.first().press('Enter')
    for (let i = 1; i <= 13; i++) {
      assert((await loc('#dialogTitle').innerText()).startsWith(String(i).padStart(2, '0')))
      const links = await loc('#info a').allTextContents()
      assert(links.length)
      for (const name of links)
        assert(require('node:fs').existsSync(path.resolve(process.argv[2], name)), name)
      await loc('#next').click()
    }
    await loc('#close').click()
    for (const mode of ['both', 'baseline', 'current']) {
      await loc('button[data-mode="' + mode + '"]').click()
      assert.equal(await loc('main').getAttribute('data-mode'), mode)
    }
    for (const width of [1280, 820, 390, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await page.evaluate(() => window.scrollTo(0, 0))
      const w = await page.evaluate(() => document.documentElement.scrollWidth)
      console.log('width', width, w)
      if (w > width) errors.push('overflow ' + width)
      if (width === 1280) await page.screenshot({ path: 'top.png' })
    }
    console.log('13 modules, 4 routes; errors', errors)
    assert.equal(errors.length, 0)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
