import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium } from 'playwright-core'

const dir = process.argv[2]
assert.ok(dir, 'Pass the temporary directory printed by run.mjs')
const pageUrl = new URL('../../docs/GamePack-map.html', import.meta.url).href
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
try {
  const page = await browser.newPage({ offline: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4000)
  for (const [width, height] of [
    [1320, 900],
    [850, 770],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await page.goto(pageUrl + '#map')
    await page.reload()
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    for (const panel of ['map', 'study', 'route', 'lab']) {
      await page.click('nav a[href="#' + panel + '"]')
      await page.waitForSelector('#view-' + panel + ':visible')
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
      await page.screenshot({ path: dir + '/' + panel + '-' + width + '.png' })
    }
    await page.click('nav a[href="#map"]')
    for (let i = 1; i <= 9; i++) {
      const tile = page.locator('#piece' + i)
      await tile.click()
      assert.equal(await tile.getAttribute('aria-pressed'), 'true')
      assert.equal(await page.textContent('#detail h2'), await tile.locator('.label').textContent())
    }
    await page.click('#next')
    assert.equal(await page.textContent('#detail h2'), '意图与约束')
    await page.press('#piece3', 'Enter')
    assert.equal(await page.textContent('#detail h2'), '候选改动')
    await page.click('nav a[href="#route"]')
    await page.click('[data-link="6"]')
    assert.equal(await page.textContent('#detail h2'), '结果核对')
    await page.click('nav a[href="#lab"]')
    await page.click('#end')
    await page.click('#play')
    await page.waitForFunction(() => Number(document.getElementById('time').value) < 80)
    await page.click('#play')
    await page.reload()
    await page.waitForSelector('#view-lab:visible')
    console.log(width, 'navigation, layout, tiles, playback OK')
  }
  const ids = ['base', 'weak', 'local', 'high', 'both', 'raw']
  for (let i = 0; i < ids.length; i++) {
    const result = JSON.parse(fs.readFileSync(dir + '/' + ids[i] + '.json', 'utf8'))
    await page.locator('#options button').nth(i).click()
    const frames = await page.evaluate(() =>
      Array.from({ length: 80 }, (_, i) => {
        const slider = document.querySelector('#time')
        slider.value = String(i + 1)
        slider.dispatchEvent(new Event('input'))
        const labels = [...document.querySelectorAll('#stage text')].map((t) => t.textContent)
        return labels
          .filter((s) => s.endsWith(' px') && !s.includes('峰值'))
          .map((s) => Number(s.slice(2, -3)))
      }),
    )
    assert.deepEqual(
      frames,
      result.frames.map((f) => [f['West/Pad'].height, f['East/Pad'].height]),
    )
    const eventText = await page.textContent('#events')
    const contacts = Object.values(result.summary).flatMap((s) => s.contacts.map((c) => c[1]))
    assert.deepEqual(
      Array.from(eventText.matchAll(/第 (\d+) 步/g), (m) => Number(m[1])),
      contacts,
    )
    assert.equal(
      (eventText.match(/得星/g) || []).length,
      Object.values(result.summary)
        .flatMap((s) => s.events)
        .filter((e) => e[0] === 'star').length,
    )
    assert.equal(await page.textContent('#pass'), [2, 2, 3, 2, 2, 2][i] + ' / 3 条符合')
  }
  assert.deepEqual(errors, [])
  console.log('6 samples × 80 steps × 2 tracks, contacts and verdicts OK')
} finally {
  await browser.close()
}
