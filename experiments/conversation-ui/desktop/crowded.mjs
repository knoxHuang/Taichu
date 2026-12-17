import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { workspace } from '../../../src/core/store.ts'
const out = mkdtempSync('/tmp/taichu-crowded-')
console.log(out)
const dir = join(out, '雾谷手记 · 冬日篇章 Moonlit Valley 2026 第二季')
mkdirSync(dir)
const w = workspace(dir, true)
for (let i = 0; i < 120; i++) {
  const id = 'story-' + i
  w.appendTurn({
    id,
    thread: id,
    text:
      '第 ' +
      (i + 1) +
      ' 镜 · ' +
      [
        '远山、林线与海面的色彩分镜',
        '日落时的镜头调度',
        '云雾穿过峡谷的开场旁白',
        '海报夜景 / Moodboard v3',
      ][i % 4],
    reply: '试着把远处的灯光移到画面右侧。',
    files: [],
  })
}
const env = { ...process.env, HOME: out, TAICHU_NODE: process.execPath }
const app = await _electron.launch({
  args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(out, 'profile')],
  env,
})
try {
  const p = await app.firstWindow()
  await app.evaluate(({ BrowserWindow, dialog }) => {
    BrowserWindow.getAllWindows()[0].setFocusable(false)
    dialog.showMessageBoxSync = () => 1
  })
  const hit = (name) => p.getByRole('button', { name, exact: true }).click()
  const input = p.locator('.composer textarea')
  p.setDefaultTimeout(6500)
  const cdp = await p.context().newCDPSession(p)
  async function shot(name, width = 775, height = 540) {
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
      [width, height],
    )
    await p.waitForTimeout(160)
    if (!(await p.evaluate(([w, h]) => innerWidth === w && innerHeight === h, [width, height])))
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      })
    await p.mouse.move(3, 3)
    await p.waitForTimeout(200)
    const metrics = await p.evaluate(() => {
      const session = document.querySelector('.sessions')?.getBoundingClientRect()
      const visible = [...document.querySelectorAll('.threadRow')].filter(
        (el) =>
          el.getBoundingClientRect().top >= session.top &&
          el.getBoundingClientRect().bottom <= session.bottom,
      )
      return {
        rows: visible.length,
        clipped: [
          ...document.querySelectorAll(
            '.top,.controls,.home,.tabs,.line,.dialogBody,.entry,.messages',
          ),
        ]
          .filter((el) => el.offsetWidth && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      }
    })
    console.log(name, width, metrics)
    await p.screenshot({ path: join(out, name + '-' + width + '.png'), scale: 'css' })
    assert.deepEqual(metrics.clipped, [])
    if (name === 'selected') {
      const visible = await p.evaluate(() => {
        const button = document.querySelector('.threadRow [aria-pressed=true]')
        const r = button.getBoundingClientRect()
        return (
          r.bottom <= innerHeight &&
          button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
      })
      assert.ok(visible, name + ' item out of view')
    }
    if (['many-menu', 'many-choice', 'picker'].includes(name)) {
      const popup = await p.locator('.popup').first().boundingBox()
      assert.ok(popup && popup.y >= 34 && popup.y + popup.height <= height)
    }
  }
  await p.locator('.online').waitFor()
  await shot('sessions')
  await hit('搜索')
  await shot('search')
  await p.locator('dialog[open] input').fill('第 92 镜')
  await p.locator('dialog[open] .result').first().click()
  await input.fill('给山谷中的灯火加一点暖色。'.repeat(100))
  await shot('draft')
  await p.keyboard.press('Meta+k')
  await p.locator('dialog[open] input').fill('第 1 镜')
  await p.locator('dialog[open] .result').first().click()
  await shot('selected')
  if (process.argv.includes('--attachments')) {
    await hit('切换工作区')
    await shot('picker')
    await p.keyboard.press('Escape')
    await hit('新对话')
    await input.fill('夜色中，一行人离开山谷。'.repeat(240))
    const [pick] = await Promise.all([p.waitForEvent('filechooser'), input.press('Meta+u')])
    await pick.setFiles(
      Array.from({ length: 5 }, (_, i) => ({
        name: '第' + i + '镜头 · ' + '参考资料'.repeat(7) + '.md',
        mimeType: 'text/markdown',
        buffer: Buffer.from('分镜'),
      })),
    )
    await shot('many')
    await hit('添加')
    await shot('many-menu')
    await p.keyboard.press('Escape')
    await p.locator('.engine').click()
    await shot('many-choice')
    await p.keyboard.press('Escape')
    await input.fill('长名称'.repeat(320))
    await hit('收起侧栏')
    await shot('collapsed')
  }
} finally {
  await app.close()
}
