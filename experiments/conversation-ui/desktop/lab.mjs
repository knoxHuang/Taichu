import fs from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const [asset, reference, empty] = process.argv.slice(2)
if (!reference || !empty) throw Error('node lab.mjs <PNG> <walk directory> <empty directory>')
const out = fs.mkdtempSync('/tmp/taichu-art-')
console.log(out)
const file = join(out, 'directions.html')
const png = (path) => 'data:image/png;base64,' + fs.readFileSync(path).toString('base64')
const sizes = [
  [775, 540],
  [1024, 768],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
]
const scenes = [
  'photo',
  'home',
  'chat',
  'studio',
  'assets',
  'models',
  'add',
  'general',
  'archive',
  'center',
]
const shots = {}
for (const name of scenes)
  for (const [width] of sizes) {
    const id = name + '-' + width
    shots[id] = png(join(reference, id + '.png'))
  }
for (const [width] of sizes)
  shots['empty-' + width] = png(join(empty, 'temporary-' + width + '.png'))
scenes.push('empty')
const bundle = await build({
  configFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    target: 'es2022',
    write: false,
    lib: {
      entry: fileURLToPath(new URL('./directions.jsx', import.meta.url)),
      formats: ['iife'],
      name: 'Taichu',
    },
  },
})
const code = (ext) => bundle[0].output.find((x) => x.fileName.endsWith(ext))
fs.writeFileSync(
  file,
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>太初 · 设计对照</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>${code('.css').source}</style><div id="root"></div><script>const sample=${JSON.stringify({ art: png(asset), shots })};${code('.js').code.replaceAll('</script', '<\\/script')}</script></html>`,
)
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(pathToFileURL(file).href)
  page.setDefaultTimeout(2400)
  const el = (s) => page.locator(s).first()
  const hit = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const choose = (name) => el('#scene').selectOption(name)
  const results = []
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height: height + 46 })
    for (const variant of ['a', 'b', 'c']) {
      await hit(variant.toUpperCase())
      for (const name of [...scenes, 'tile']) {
        await choose(name)
        await page.waitForTimeout(55)
        const data = await page.evaluate(() => {
          const panel = document.querySelector('.product')
          const image = panel.querySelector('.artwork')
          const log = panel.querySelector('.history')
          const box = image?.getBoundingClientRect()
          const clips = [
            ...panel.querySelectorAll(
              '.layout,.right,.composer,.parameters,.top,.toolbar,.listline,.form,.stage,.main,.tiles,.archiveRow,.field,.tools,.actionrow',
            ),
          ]
            .filter((x) => x.scrollWidth > x.clientWidth + 1)
            .map((x) => x.className)
          const obscured = [
            ...panel.querySelectorAll('.primary,.send,.parameters input,.modal input'),
          ]
            .filter((x) => {
              if (!x.offsetWidth || (panel.querySelector('.shade') && !x.closest('.shade')))
                return false
              const r = x.getBoundingClientRect()
              return !x.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
            })
            .map((x) => x.getAttribute('aria-label') || x.innerText)
          return {
            art: box && [Math.round(box.width), Math.round(box.height)],
            log: log?.clientHeight,
            clips,
            obscured,
          }
        })
        const row = { width, height, variant, name, ...data }
        results.push(row)
        if (data.clips.length || data.obscured.length || name === 'photo') console.log(row)
        if ([775, 1280].includes(width) || name === 'photo')
          await page.screenshot({
            path: join(out, name + '-' + variant + '-' + width + '.png'),
            clip: { x: 0, y: 0, width, height },
            animations: 'disabled',
          })
      }
    }
  }
  fs.writeFileSync(join(out, 'metrics.json'), JSON.stringify(results, null, 2))
  await page.setViewportSize({ width: 1280, height: 846 })
  await choose('photo')
  await hit('B')
  for (const kind of ['a', 'b', 'c']) {
    await hit(kind.toUpperCase())
    await hit('选择模型')
    await page.getByText('管理模型', { exact: true }).first().click()
    await choose('studio')
    await hit('文件压缩')
    await hit('亮度预览')
    await hit('生成提案')
    await hit('拒绝')
    await choose('photo')
  }
  await hit('B')
  await hit('单项对照')
  const single = []
  for (const axis of await page.locator('.labPanel .row').all()) {
    const opts = axis.locator('button')
    if ((await opts.count()) !== 3) continue
    for (const i of [0, 2, 1]) {
      await opts.nth(i).click()
      const values = await page.evaluate(() => {
        const q = (s) => document.querySelector(s),
          r = (s) => q(s).getBoundingClientRect()
        return [
          q('.product').className,
          Math.round(r('.artwork').width),
          Math.round(r('.history').height),
          getComputedStyle(q('.primary')).transitionDuration,
        ]
      })
      single.push(values)
    }
  }
  fs.writeFileSync(join(out, 'factors.json'), JSON.stringify(single, null, 2))
  await hit('完成')
  await el('.parameters input').press('ArrowRight')
  await hit('C')
  assert.equal(await el('.parameters input').inputValue(), '101')
  await hit('查看原图')
  assert.equal(await el('.parameters input').isDisabled(), true)
  await hit('返回调整')
  await hit('撤销')
  assert.equal(await el('.parameters input').inputValue(), '100')
  await choose('chat')
  await el('textarea').fill('测试草稿')
  await el('textarea').press('ArrowLeft')
  assert.match(page.url(), /variant=c/)
  await hit('A')
  assert.equal(await el('textarea').inputValue(), '测试草稿')
  await hit('发送')
  await el('.history').getByText('测试草稿').waitFor()
  await choose('add')
  await el('#url').fill('no')
  assert.equal(await el('.modal .primary').isDisabled(), true)
  await hit('取消')
  await hit('查看现版')
  await el('.baseline img').evaluate((img) => img.decode())
  await hit('返回方案')
  await hit('下一个方案')
  await page.reload()
  assert.match(page.url(), /variant=b/)
  await hit('重置演示')
  assert.deepEqual(errors, [])
  assert.deepEqual(
    results.filter((r) => r.clips.length || r.obscured.length),
    [],
  )
  console.log(results.length, 'views checked, interactions passed')
} finally {
  await browser.close()
}
