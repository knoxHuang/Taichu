import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const [design, run] = process.argv.slice(2)
if (!run) throw Error('node match.mjs <design folder> <walk output>')
const browser = await chromium.launch({ channel: 'chrome' })
const results = []
try {
  const page = await browser.newPage()
  for (const name of ['home', 'chat', 'photo', 'models', 'add', 'tile']) {
    const png = (path) => 'data:image/png;base64,' + readFileSync(path).toString('base64')
    const data = await page.evaluate(
      async (sources) => {
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true })
        const images = []
        for (const src of sources) {
          const img = new Image()
          img.src = src
          await img.decode()
          if (img.width !== 2560 || img.height !== 1600)
            throw Error('Expected 2560 × 1600, received ' + img.width + ' × ' + img.height)
          canvas.width = img.width
          canvas.height = img.height
          ctx.drawImage(img, 0, 0)
          images.push(ctx.getImageData(0, 0, img.width, img.height).data)
        }
        function region(left, top, right, bottom) {
          let different = 0,
            above10 = 0,
            above30 = 0,
            total = 0
          for (let y = 2 * top; y < bottom * 2; y++)
            for (let x = 2 * left; x < right * 2; x++) {
              const i = (y * canvas.width + x) * 4
              let max = 0
              for (let k = 0; k < 3; k++) {
                const d = Math.abs(images[0][i + k] - images[1][i + k])
                max = Math.max(max, d)
                total += d
              }
              if (max > 0) different++
              if (max > 10) above10++
              if (max > 30) above30++
            }
          const pixels = (right - left) * (bottom - top) * 4
          return {
            pixels,
            different,
            above10,
            above30,
            meanChannelError: +(total / (3 * pixels)).toFixed(3),
          }
        }
        return { full: region(0, 0, 1280, 800), content: region(0, 35, 1280, 800) }
      },
      [png(join(design, name + '@2x.png')), png(join(run, name + '@2x.png'))],
    )
    results.push({ name, ...data })
    console.log(name, data.full)
  }
  const metrics = readFileSync(join(run, 'metrics.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse)
  const at = (name) => metrics.find((m) => m.name === name && m.w === 1280 && m.h === 800).rects
  const expected = {
    home: { '.composer': [398, 404, 700, 106] },
    chat: { '.messages': [215, 70, 1065, 606], '.composer': [374, 686, 748, 102] },
    photo: {
      '.photoStage canvas': [78, 143, 825, 550],
      '.messages': [925, 266, 344, 416],
      '.composer': [937, 692, 320, 85],
    },
    models: { '.modelGroup': [356, 167, 784, 113] },
    add: { '.modelDialog[open]': [400, 179, 480, 442] },
  }
  writeFileSync(join(run, 'match.json'), JSON.stringify({ results, expected }, null, 2))
  for (const [scene, boxes] of Object.entries(expected))
    for (const [selector, box] of Object.entries(boxes)) {
      const actual = at(scene)[selector]
      assert.deepEqual(actual?.slice(0, 4), box, scene + ' ' + selector + ' received ' + actual)
    }
} finally {
  await browser.close()
}
