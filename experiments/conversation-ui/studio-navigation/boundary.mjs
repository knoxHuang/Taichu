import { chromium } from 'playwright-core'
import { measure } from './measure.mjs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const url = pathToFileURL(resolve(process.argv[2])).href
const out = fs.mkdtempSync('/tmp/studio-boundary-')
console.log(out)
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
try {
  const p = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
  p.setDefaultTimeout(4000)
  await p.goto(url + '?variant=a')
  await p.locator('.vp-row').first().waitFor()
  await p.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
  await p.getByRole('button', { name: '定位镜头 3', exact: true }).click()
  const rows = []
  for (const mode of ['normal', 'raw']) {
    if (mode === 'raw')
      await p.evaluate(() => {
        document.querySelector('#experiment').remove()
        document.querySelector('.lab').hidden = true
      })
    for (const width of [
      775, 800, 850, 890, 900, 901, 920, 940, 950, 959, 960, 970, 979, 980, 981, 990, 999, 1000,
      1001, 1024, 1050, 1100, 1101, 1110, 1150, 1200, 1280, 1440, 1920,
    ]) {
      await p.setViewportSize({ width, height: 768 + (mode === 'normal' ? 48 : 0) })
      const m = await p.evaluate(measure)
      rows.push({ mode, width, ...m })
      console.log(mode, width, m.image, m.trackOverflow, m.overflow.join(','), m.transport)
      if (width === 775 || width === 980)
        await p.screenshot({ path: join(out, mode + width + '.png') })
    }
  }
  fs.writeFileSync(join(out, 'boundary.json'), JSON.stringify(rows, null, 2))
  const get = (mode, w) => rows.find((r) => r.mode === mode && r.width === w)
  assert(get('raw', 775).transport < 5)
  assert.equal(get('normal', 979).trackOverflow, 1)
  assert.equal(get('normal', 980).trackOverflow, 0)
  assert.deepEqual(
    rows.filter((r) => r.mode === 'normal' && (r.transport !== 5 || r.overflow.length)),
    [],
  )
} finally {
  await browser.close()
}
