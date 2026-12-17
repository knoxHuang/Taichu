import { cpSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { _electron } from 'playwright-core'
import { control } from './control.mjs'
const root = mkdtempSync('/tmp/taichu-shot-')
console.log(root)
const dir = join(root, 'work')
cpSync(resolve(process.argv[2]), dir, {
  recursive: true,
  filter: (s) => !s.endsWith('.taichu.lock'),
})
let expected
await control(dir, async ({ read, call }) => {
  const before = await read()
  const target = before.versions.find((v) => v.current).id
  expected = structuredClone(before.project)
  expected.episodes[0].name = '第一集保留的新集名'
  const manual = structuredClone(expected)
  manual.episodes[1].shots[0].title = '第二集需要恢复的镜头'
  await call('save', manual)
  const app = await _electron.launch({
    args: ['dist/desktop/main.js', dir, '--user-data-dir=' + join(root, 'profile')],
    env: { ...process.env, TAICHU_NODE: process.execPath },
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setFocusable(false))
    await page.locator('.online').waitFor()
    await page.getByRole('button', { name: '短剧制作', exact: true }).click()
    await page.getByLabel('剧集', { exact: true }).selectOption({ index: 1 })
    await page.getByTitle('版本记录', { exact: true }).click()
    await page.getByLabel('保存版本', { exact: true }).selectOption(String(target))
    const restore = page.getByRole('button', { name: '只恢复当前镜头', exact: true })
    await restore.waitFor()
    await page.screenshot({ path: join(root, 'review.png'), scale: 'css' })
    page.once('dialog', async (d) => {
      assert(d.message().includes('只恢复'))
      await d.accept()
    })
    await restore.click()
    for (let i = 0; i < 100 && (await read()).revision === before.revision + 1; i++)
      await sleep(100)
    assert.deepEqual((await read()).project, expected)
    await page.screenshot({ path: join(root, 'restored.png'), scale: 'css' })
  } finally {
    await app.close()
  }
})
await control(dir, async ({ read }) => assert.deepEqual((await read()).project, expected))
console.log('PASS · restored only episode 2 shot 1, kept episode 1 and all audio/video references')
